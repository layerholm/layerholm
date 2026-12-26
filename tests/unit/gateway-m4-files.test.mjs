// Guest gateway M4, logic without network: upload (temp file and rename), check of name, extension and file header, instant scan (mock scanner), quotas in the
// database, ownership and state rules, attaching to wishes, result of the app, cleanup, schema 3 -> 4. Every claim has a counter-check in the same test.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { Readable } from 'node:stream';
import { rooms } from '../../layerholm/gateway/lib/cleanup.js';
import { createCommands } from '../../layerholm/gateway/lib/commands.js';
import { fileName, checkHead } from '../../layerholm/gateway/lib/file-check.js';
import { createFileSync } from '../../layerholm/gateway/lib/file-sync.js';
import { createFiles } from '../../layerholm/gateway/lib/files.js';
import { openDb } from '../../layerholm/gateway/lib/db.js';
import { inTransaction } from '../../layerholm/gateway/lib/helpers.js';
import { loadConfig } from '../../layerholm/gateway/lib/config.js';
import { RequestError } from '../../layerholm/gateway/lib/sync.js';
import { createWishes } from '../../layerholm/gateway/lib/wishes.js';
import { tempDir } from '../../tools/temp-run.mjs';
import { waitUntil } from '../helpers.mjs';
import { account } from './gateway-account.helpers.mjs';

const T0 = 1_800_000_000;
const TAG = 86400;
const MB = 1048576;

/** Binary STL with n triangles (header 80 bytes, count, 50 bytes each). */
const stlBinary = (n = 2) => { const b = Buffer.alloc(84 + 50 * n, 1); b.writeUInt32LE(n, 80); return b; };
/** Text-STL. */
const stlText = () => Buffer.from('solid test\nfacet normal 0 0 1\nouter loop\nvertex 0 0 0\nvertex 1 0 0\nvertex 0 1 0\nendloop\nendfacet\nendsolid test\n');
/** Mock 3MF: ZIP start, padding, end of the central directory. */
const threeMf = () => Buffer.concat([Buffer.from([0x50, 0x4b, 3, 4]), Buffer.alloc(100, 9), Buffer.from([0x50, 0x4b, 5, 6]), Buffer.alloc(18)]);

/** Request stub: a stream with headers, as createFiles.hochladen reads it. */
function request(buf, { length = buf.length, parts = 1 } = {}) {
  const pieces = Array.from({ length: parts }, (_, i) => buf.subarray(Math.floor((i * buf.length) / parts), Math.floor(((i + 1) * buf.length) / parts)));
  const r = Readable.from(pieces);
  const req = Object.assign(r, { headers: length === null ? {} : { 'content-length': String(length) }, setTimeout: () => req });
  return req;
}

/** Database, folder, clock and services; scanner and configuration adjustable. */
function layout({ scanner = null, env = {}, appAlive = true } = {}) {
  const db = openDb(':memory:');
  const data = tempDir('lh-gateway-m4-');
  const config = loadConfig({ GATEWAY_DATA_DIR: data, GATEWAY_FILES: '1', ...env });
  const clock = { atSec: T0 };
  /** Current time of the test clock in seconds. */
  const nowSec = () => clock.atSec;
  if (appAlive) db.prepare('INSERT INTO heartbeat (id, app_last, key_version) VALUES (1, ?, 1)').run(T0);
  const logLines = [];
  const files = createFiles({ db, config, nowSec, scanner, log: (kind, f) => logLines.push([kind, f]) });
  const w = createWishes({ db, nowSec, files: files });
  return { db, data, config, clockFn: clock, nowSec, files: files, w, logLineList: logLines, sync: createFileSync({ db, pathFrom: files.pathFrom, nowSec:
    nowSec }) };
}

/** Mock scanner with a fixed result; counts the calls. */
const scanner = (status, extra = {}) => { const s = { callLog: 0, scan: async () => { s.callLog += 1; return { status, ...extra }; } }; return s; };

/** Expect the error of an asynchronous call with a status; returns the error. */
async function errorAsync(f, status) {
  try { await f(); } catch (e) {
    assert.ok(e instanceof RequestError, `RequestError erwartet, bekam ${e}`);
    assert.equal(e.status, status, e.message);
    return e;
  }
  assert.fail(`Es hätte mit ${status} abbrechen müssen`);
  return null;
}

/** Expect the error of a call with a status. */
function error(f, status) {
  try { f(); } catch (e) {
    assert.ok(e instanceof RequestError, `RequestError erwartet, bekam ${e}`);
    assert.equal(e.status, status, e.message);
    return e;
  }
  assert.fail(`Es hätte mit ${status} abbrechen müssen`);
  return null;
}

/** Names of the files in the folder (without the tmp subfolder). */
const imFolder = (data) => fs.readdirSync(path.join(data, 'files')).filter((n) => n !== 'tmp').sort();
/** Names of the temp files. */
const imTmp = (data) => fs.readdirSync(path.join(data, 'files', 'tmp'));
/** Two accounts (Anna, Bert) and a loose file of Anna's; returns the accounts and the file number. */
async function annaBertLoose(s) {
  const anna = account(s.db, 'Anna', 11);
  const bert = account(s.db, 'Bert', 12);
  const loose = (await s.files.upload(anna, null, request(stlBinary()), 'a.stl')).file.id;
  return { anna, bert, loose };
}
/** A wish for the account. */
const wish = (s, k, extra = {}) => s.w.createWish(k, { title: 'Halter', ...extra }).ref;

test('Dateiname: nur der letzte Teil, ohne Steuerzeichen, Endung 3mf oder stl (Groß/Klein egal); alles andere ist ein 400', () => {
  assert.deepEqual(fileName('Halter.STL'), { name: 'Halter.STL', extension: 'stl' });
  assert.deepEqual(fileName('C:\\Users\\x\\Teil.3mf'), { name: 'Teil.3mf', extension: '3mf' });
  assert.deepEqual(fileName('../../etc/a.stl'), { name: 'a.stl', extension: 'stl' });
  assert.equal(fileName('a\u0000b\u202e.stl').name, 'ab.stl', 'Steuer- und Formatzeichen fallen weg');
  assert.equal(fileName(`${'x'.repeat(300)}.stl`).name.length, 120);
  for (const bad of ['a.exe', 'a.stl.exe', '.stl', 'stl', 'a.3mfx', 'a.obj', '', undefined, null, 42, '   .stl', '.3mf', 'a.stl/']) {
    assert.throws(() => fileName(bad), (e) => e instanceof RequestError && e.status === 400, String(bad));
  }
});

/** Helpers for the header check in a folder: 'pruefe' (writes and checks), bad (expects 400 with a message matching a pattern). */
function headHelpers(d) {
  /** Write a file and check its header. */
  const check = async (name, buf, suffix) => {
    const p = path.join(d, name);
    fs.writeFileSync(p, buf);
    return checkHead(p, suffix, buf.length);
  };
  /** Expects the check to abort with 400 and a message matching the pattern. */
  const bad = async (name, buf, suffix, pattern) => {
    /** Is it the expected error? */
    const fits = (e) => e instanceof RequestError && e.status === 400 && pattern.test(e.message);
    return assert.rejects(() => check(name, buf, suffix), fits, name);
  };
  return { verify: check, bad };
}

test('Dateikopf: STL binär und als Text, 3MF als ZIP; falscher Inhalt, abgeschnittenes ZIP und vertauschte Endung werden abgelehnt', async () => {
  const { verify: check, bad } = headHelpers(tempDir('lh-head-'));
  await check('a.stl', stlBinary(), 'stl');
  await check('b.stl', stlText(), 'stl');
  await check('c.3mf', threeMf(), '3mf');
  const solidBinary = stlBinary(3);
  solidBinary.write('solid x', 0);
  await check('d.stl', solidBinary, 'stl'); // counter-check: binary with "solid" in the header, but a matching size
  await bad('e.stl', Buffer.from('Hallo Welt, das ist kein Modell'), 'stl', /keine gültige STL/);
  await bad('f.stl', Buffer.alloc(200, 0), 'stl', /keine gültige STL/);
  const broken = stlBinary(2);
  broken.writeUInt32LE(5, 80);
  await bad('g.stl', broken, 'stl', /keine gültige STL/);
  await bad('h.3mf', threeMf().subarray(0, 60), '3mf', /unvollständig/);
  await bad('i.3mf', Buffer.from('<?xml version="1.0"?><model/>'), '3mf', /keine gültige 3MF/);
  await bad('j.stl', threeMf(), 'stl', /Endung passt nicht/);
  await bad('k.3mf', stlBinary(), '3mf', /keine gültige 3MF/);
  await bad('l.stl', Buffer.from('solid x\u0000binaer'), 'stl', /keine gültige STL/);
});

test('Upload: Temp-Datei, rename, Zeile mit SHA-256, event file_ready; die Sicht des Gasts zeigt „wird geprüft“ ohne Prüfwerte', async () => {
  const s = layout({ scanner: scanner('clean') });
  const anna = account(s.db, 'Anna', 11);
  const ref = wish(s, anna);
  const content = stlBinary(10);
  const erg = await s.files.upload(anna, ref, request(content, { parts: 7 }), 'Halter.stl');
  assert.equal(erg.file.status, 'checking');
  assert.equal(erg.file.text, 'Angekommen, wird geprüft');
  assert.deepEqual(Object.keys(erg.file).sort(), ['id', 'name', 'reason', 'size', 'status', 'text'], 'keine Prüfsumme, kein Pfad, keine Zeiten nach außen');
  const z = s.db.prepare('SELECT * FROM files').get();
  assert.equal(z.sha256, crypto.createHash('sha256').update(content).digest('hex'));
  assert.deepEqual([z.size, z.scan_status, z.app_status, z.wish_ref, z.original_name], [content.length, 'clean', 'open', ref, 'Halter.stl']);
  assert.deepEqual(imFolder(s.data), [`${z.id}.bin`]);
  assert.ok(fs.readFileSync(s.files.pathFrom(z.id)).equals(content));
  assert.deepEqual(imTmp(s.data), [], 'Temp-Datei ist weg');
  const ev = s.db.prepare("SELECT kind, wish_ref, payload FROM events WHERE kind = 'file_ready'").all();
  assert.equal(ev.length, 1);
  assert.deepEqual(JSON.parse(ev[0].payload), { account_id: anna.kid, ext_id: 11, ref, file_id: z.id });
  assert.equal(s.files.view(ref).id, z.id);
  assert.equal(s.w.fetchOne(anna, ref).file.status, 'checking', 'Gast-Sicht des Wunsches trägt die Datei');
  assert.equal(s.w.list(anna).wishes[0].file.name, 'Halter.stl');
});

test('Sofortscan: Fund = 422, nichts gespeichert, kein Rest im Ordner, event file_virus; sauber = gespeichert (Gegenprobe); scan_status zeigt es', async () => {
  const s = layout({ scanner: scanner('found', { signature: 'Eicar-Test-Signature' }) });
  const anna = account(s.db, 'Anna', 11);
  const ref = wish(s, anna);
  const e = await errorAsync(() => s.files.upload(anna, ref, request(stlBinary()), 'a.stl'), 422);
  assert.match(e.message, /Schadsoftware/);
  assert.equal(e.extra.virus, true);
  assert.equal(s.db.prepare('SELECT COUNT(*) AS n FROM files').get().n, 0);
  assert.deepEqual(imFolder(s.data), []);
  assert.deepEqual(imTmp(s.data), []);
  const v = s.db.prepare("SELECT payload FROM events WHERE kind = 'file_virus'").all();
  assert.deepEqual(v.map((x) => JSON.parse(x.payload)), [{ account_id: anna.kid, ext_id: 11, signature: 'Eicar-Test-Signature' }]);
  assert.equal(s.db.prepare("SELECT COUNT(*) AS n FROM events WHERE kind = 'file_ready'").get().n, 0, 'kein „bereit“ für die App');
  const clean = layout({ scanner: scanner('clean') });
  const bert = account(clean.db, 'Bert', 12);
  await clean.files.upload(bert, wish(clean, bert), request(stlBinary()), 'a.stl');
  assert.equal(clean.db.prepare('SELECT scan_status FROM files').get().scan_status, 'clean');
  const without = layout({});
  const cora = account(without.db, 'Cora', 13);
  await without.files.upload(cora, wish(without, cora), request(stlBinary()), 'a.stl');
  assert.equal(without.db.prepare('SELECT scan_status FROM files').get().scan_status, 'skipped', 'Sofortscan aus (E6): die App scannt');
  assert.equal(without.files.options().instant_scan, false);
  assert.equal(clean.files.options().instant_scan, true);
});

test('clamd gestört: ohne GATEWAY_CLAMD_STRICT geht die Datei weiter (scan_status „fehler“, die App scannt), mit Strenge 503 und nichts gespeichert', async () => {
  const loose = layout({ scanner: scanner('error', { reason: 'clamd nicht erreichbar' }), env: { GATEWAY_CLAMD_STRICT: '0' } });
  const anna = account(loose.db, 'Anna', 11);
  await loose.files.upload(anna, wish(loose, anna), request(stlBinary()), 'a.stl');
  assert.equal(loose.db.prepare('SELECT scan_status FROM files').get().scan_status, 'error');
  assert.deepEqual(loose.logLineList.at(-1), ['scan_error', { reason: 'clamd nicht erreichbar' }], 'steht im Protokoll');
  const strict = layout({ scanner: scanner('error', { reason: 'x' }), env: { GATEWAY_CLAMD_STRICT: '1' } });
  const bert = account(strict.db, 'Bert', 12);
  const e = await errorAsync(() => strict.files.upload(bert, wish(strict, bert), request(stlBinary()), 'a.stl'), 503);
  assert.match(e.message, /Virenprüfung/);
  assert.equal(strict.db.prepare('SELECT COUNT(*) AS n FROM files').get().n, 0);
  assert.deepEqual(imFolder(strict.data), []);
});

test('Größe: zu groß 413, ohne Längenangabe 411, leer 400; angekündigt ≠ gesendet 400 und Temp-Datei weg; Prüfung des Kopfs vor dem Eintragen', async () => {
  const s = layout({ env: { GATEWAY_FILE_MAX_MB: '1', GATEWAY_FILE_UPLOADS_PER_DAY: '50' } });
  const anna = account(s.db, 'Anna', 11);
  const ref = wish(s, anna);
  await errorAsync(() => s.files.upload(anna, ref, request(Buffer.alloc(10), { length: MB + 1 }), 'a.stl'), 413);
  await errorAsync(() => s.files.upload(anna, ref, request(stlBinary(), { length: null }), 'a.stl'), 411);
  await errorAsync(() => s.files.upload(anna, ref, request(stlBinary(), { length: 0 }), 'a.stl'), 400);
  await errorAsync(() => s.files.upload(anna, ref, request(stlBinary(), { length: 'abc' }), 'a.stl'), 400);
  const short = stlBinary(4);
  await errorAsync(() => s.files.upload(anna, ref, request(short, { length: short.length + 100 }), 'a.stl'), 400);
  await errorAsync(() => s.files.upload(anna, ref, request(short, { length: short.length - 10 }), 'a.stl'), 400);
  await errorAsync(() => s.files.upload(anna, ref, request(Buffer.from('kein Modell, nur Text'), {}), 'a.stl'), 400);
  assert.deepEqual(imTmp(s.data), [], 'nach jedem Fehler ist die Temp-Datei weg');
  assert.deepEqual(imFolder(s.data), []);
  assert.equal(s.db.prepare('SELECT COUNT(*) AS n FROM files').get().n, 0);
  const gut = await s.files.upload(anna, ref, request(stlBinary()), 'a.stl');
  assert.equal(gut.file.status, 'checking', 'Gegenprobe: eine passende Datei geht durch');
});

test('Kontingente in der Datenbank: 3 Uploads je Wunsch und Tag (auch abgelehnte zählen), '
  + 'ein neuer Dienst auf derselben Datenbank kennt den Stand, nächster Tag wieder frei', async () => {
  const s = layout({});
  const anna = account(s.db, 'Anna', 11);
  const ref = wish(s, anna);
  const other = wish(s, anna, { title: 'Zweiter' });
  await s.files.upload(anna, ref, request(stlBinary()), 'a.stl');
  await errorAsync(() => s.files.upload(anna, ref, request(Buffer.from('Text')), 'b.stl'), 400); // rejected, still counts
  await s.files.upload(anna, ref, request(stlBinary(3)), 'c.stl');
  const again = createFiles({ db: s.db, config: s.config, nowSec: s.nowSec });
  const e = await errorAsync(() => again.upload(anna, ref, request(stlBinary()), 'd.stl'), 429);
  assert.match(e.message, /höchstens 3 Uploads/, 'Neustart (neuer Dienst) setzt den Zähler nicht zurück');
  await s.files.upload(anna, other, request(stlBinary()), 'a.stl'); // counter-check: another wish has its own counter
  s.clockFn.atSec += TAG;
  s.db.prepare('UPDATE heartbeat SET app_last = ?').run(s.clockFn.atSec);
  await s.files.upload(anna, ref, request(stlBinary()), 'd.stl');
  assert.equal(s.db.prepare("SELECT COUNT(*) AS n FROM quota WHERE kind = 'upload_wish'").get().n, 3, 'zwei Tage, davon der erste mit zwei Wünschen');
});

test('Bytes je Konto und Tag: über der Grenze 429 (vorab, nach der Ankündigung), andere Konten unberührt, Zähler zählt empfangene Bytes', async () => {
  const s = layout({ env: { GATEWAY_FILE_DAY_MB: '1', GATEWAY_FILE_MAX_MB: '1' } });
  const anna = account(s.db, 'Anna', 11);
  const bert = account(s.db, 'Bert', 12);
  const large = stlBinary(12000); // 600084 Byte
  await s.files.upload(anna, wish(s, anna), request(large), 'a.stl');
  assert.equal(Number(s.db.prepare("SELECT value FROM quota WHERE kind = 'bytes_account' AND key = ?").get(anna.kid).value), large.length);
  const e = await errorAsync(() => s.files.upload(anna, wish(s, anna, { title: 'Zwei' }), request(large), 'b.stl'), 429);
  assert.match(e.message, /Kontingent/);
  await s.files.upload(bert, wish(s, bert), request(large), 'a.stl');
  assert.equal(s.db.prepare('SELECT COUNT(*) AS n FROM files').get().n, 2);
});

/** Space limit of the gateway: the second large file no longer fits (507), a small one still does. */
async function spaceLimit() {
  const full = layout({ env: { GATEWAY_FILES_SPACE_MB: '1' } });
  const anna = account(full.db, 'Anna', 11);
  const large = stlBinary(12000);
  await full.files.upload(anna, wish(full, anna), request(large), 'a.stl');
  const bert = account(full.db, 'Bert', 12);
  await errorAsync(() => full.files.upload(bert, wish(full, bert), request(large), 'b.stl'), 507);
  await full.files.upload(bert, wish(full, bert, { title: 'lower' }), request(stlBinary()), 'c.stl'); // still fits
}

/** The app has been silent for exactly 48 hours (still allowed), then one second longer (503). */
async function appStill() {
  const still = layout({});
  const cora = account(still.db, 'Cora', 13);
  const ref = wish(still, cora);
  still.clockFn.atSec = T0 + 48 * 3600;
  await still.files.upload(cora, ref, request(stlBinary()), 'a.stl'); // exactly 48 hours: still allowed
  still.clockFn.atSec = T0 + 48 * 3600 + 1;
  const e = await errorAsync(() => still.files.upload(cora, ref, request(stlBinary()), 'a.stl'), 503);
  assert.match(e.message, /Werkstatt ist gerade nicht erreichbar/);
}

/** The app was never there, or the files are switched off: 503, in the second case without a folder. */
async function appNeverOrOff() {
  const never = layout({ appAlive: false });
  const dora = account(never.db, 'Dora', 14);
  await errorAsync(() => never.files.upload(dora, wish(never, dora), request(stlBinary()), 'a.stl'), 503);
  const out = layout({ env: { GATEWAY_FILES: '0' } });
  const emil = account(out.db, 'Emil', 15);
  assert.equal(out.files.options().enabled, false);
  await errorAsync(() => out.files.upload(emil, wish(out, emil), request(stlBinary()), 'a.stl'), 503);
  assert.equal(fs.existsSync(path.join(out.data, 'files')), false, 'ausgeschaltet legt die Pforte nicht einmal den Ordner an');
}

test('Platzgrenze der Pforte und Lage der App: voll 507, App seit über 48 Stunden still (oder nie da gewesen) 503, '
  + 'Dateien aus 503; Gegenproben', async () => {
  await spaceLimit();
  await appStill();
  await appNeverOrOff();
});

test('Besitz und Stand: fremder Wunsch ist 404, angenommener Wunsch 409, ein Gast hat höchstens einen laufenden Upload', async () => {
  const s = layout({});
  const anna = account(s.db, 'Anna', 11);
  const bert = account(s.db, 'Bert', 12);
  const ref = wish(s, anna);
  await errorAsync(() => s.files.upload(bert, ref, request(stlBinary()), 'a.stl'), 404);
  await errorAsync(() => s.files.upload(bert, 'aaaaaaaaaaaa', request(stlBinary()), 'a.stl'), 404);
  s.db.prepare("UPDATE wishes SET state = 'accepted' WHERE ref = ?").run(ref);
  await errorAsync(() => s.files.upload(anna, ref, request(stlBinary()), 'a.stl'), 409);
  s.db.prepare("UPDATE wishes SET state = 'query' WHERE ref = ?").run(ref);
  await s.files.upload(anna, ref, request(stlBinary()), 'a.stl'); // counter-check: in the query state it works
  // second upload at the same time: the first hangs, the second is rejected
  const hangs = new Readable({ read: () => undefined });
  const req = Object.assign(hangs, { headers: { 'content-length': '134' }, setTimeout: () => req });
  const first = s.files.upload(anna, ref, req, 'b.stl').catch((e) => e);
  await new Promise((r) => { setTimeout(r, 50); });
  await errorAsync(() => s.files.upload(anna, ref, request(stlBinary()), 'c.stl'), 429);
  hangs.destroy();
  assert.ok((await first) instanceof RequestError, 'abgebrochener Upload endet mit Fehler');
  assert.deepEqual(imTmp(s.data), [], 'abgebrochen: Temp-Datei weg');
  await s.files.upload(anna, ref, request(stlBinary()), 'd.stl'); // free again afterwards
});

test('ein Wunsch hat höchstens eine Datei: der neue Upload ersetzt die alte samt Bytes; lose Dateien ersetzen sich je Konto', async () => {
  const s = layout({});
  const anna = account(s.db, 'Anna', 11);
  const ref = wish(s, anna);
  const a = (await s.files.upload(anna, ref, request(stlBinary(2)), 'one.stl')).file.id;
  const b = (await s.files.upload(anna, ref, request(stlBinary(3)), 'two.stl')).file.id;
  assert.notEqual(a, b);
  assert.deepEqual(s.db.prepare('SELECT id FROM files').all().map((z) => z.id), [b]);
  assert.deepEqual(imFolder(s.data), [`${b}.bin`], 'alte Bytes gelöscht');
  const l1 = (await s.files.upload(anna, null, request(stlBinary()), 'lose1.stl')).file.id;
  const l2 = (await s.files.upload(anna, null, request(stlBinary(5)), 'lose2.stl')).file.id;
  assert.deepEqual(s.db.prepare('SELECT id FROM files WHERE wish_ref IS NULL').all().map((z) => z.id), [l2]);
  assert.ok(!fs.existsSync(s.files.pathFrom(l1)));
  assert.equal(s.db.prepare("SELECT COUNT(*) AS n FROM events WHERE kind = 'file_ready'").get().n, 2, 'für lose Dateien gibt es kein Ereignis');
});

test('lose Datei beim Absenden anhängen: Ereignis nach wish_new, Besitz geprüft, fremde oder fehlende Nummer 400, Zähler des Wunsches steigt', async () => {
  const s = layout({});
  const { anna, bert, loose } = await annaBertLoose(s);
  assert.equal(s.w.fetchOne(anna, wish(s, anna)).file, null, 'ohne Anhängen keine Datei am Wunsch');
  error(() => s.w.createWish(bert, { title: 'Klau', file_id: loose }), 400);
  error(() => s.w.createWish(anna, { title: 'X', file_id: 'ZZZ' }), 400);
  error(() => s.w.createWish(anna, { title: 'X', file_id: '0123456789abcdef' }), 400);
  assert.equal(s.db.prepare('SELECT COUNT(*) AS n FROM wishes WHERE title IN (?, ?)').get('Klau', 'X').n, 0,
    'ein Fehler beim Anhängen legt auch den Wunsch nicht an');
  const { ref } = s.w.createWish(anna, { title: 'Mit Datei', file_id: loose });
  const kinds = s.db.prepare('SELECT kind FROM events WHERE wish_ref = ? ORDER BY seq').all(ref).map((e) => e.kind);
  assert.deepEqual(kinds, ['wish_new', 'file_ready']);
  assert.equal(s.w.fetchOne(anna, ref).file.id, loose);
  error(() => s.w.createWish(anna, { title: 'Noch einmal', file_id: loose }), 400); // already taken
  const today = s.db.prepare("SELECT value FROM quota WHERE kind = 'upload_wish' AND key = ?").get(ref);
  assert.equal(Number(today.value), 1);
});

test('Gast löscht seine Datei: lose per Nummer, am Wunsch per Wunsch; fremde 404; nach der Prüfung der App 409', async () => {
  const s = layout({});
  const { anna, bert, loose } = await annaBertLoose(s);
  error(() => s.files.remove(bert, null, loose), 404);
  assert.deepEqual(s.files.remove(anna, null, loose), { ok: true });
  assert.deepEqual(imFolder(s.data), []);
  const ref = wish(s, anna);
  const id = (await s.files.upload(anna, ref, request(stlBinary()), 'b.stl')).file.id;
  error(() => s.files.remove(bert, ref, null), 404);
  s.sync.result(id, { app_status: 'checked' });
  const e = error(() => s.files.remove(anna, ref, null), 409);
  assert.match(e.message, /schon bei der Werkstatt/);
  const ref2 = wish(s, anna, { title: 'Zwei' });
  await s.files.upload(anna, ref2, request(stlBinary()), 'c.stl');
  assert.deepEqual(s.files.remove(anna, ref2, null), { ok: true }, 'Gegenprobe: noch nicht abgeholt, geht');
  assert.equal(s.files.view(ref2), null);
});

/** File list for the app without paths; bad input (400) and unknown files (404) for the result. */
async function syncListAndInputs(s) {
  const anna = account(s.db, 'Anna', 11);
  const ref = wish(s, anna);
  const id = (await s.files.upload(anna, ref, request(stlBinary(4)), 'Teil.stl')).file.id;
  const list = s.sync.list(ref);
  assert.equal(list.length, 1);
  assert.deepEqual(Object.keys(list[0]).sort(), ['app_status', 'id', 'name', 'reason', 'scan_status', 'sha256', 'size_bytes']);
  assert.equal(list[0].app_status, 'open');
  assert.ok(fs.existsSync(s.files.pathFrom(id)));
  const bad = [{}, { app_status: 'open' }, { app_status: 'checked', x: 1 }, { app_status: 'checked', reason: 5 }, null, [], 'checked'];
  for (const badValue of bad) error(() => s.sync.result(id, badValue), 400);
  error(() => s.sync.result('0123456789abcdef', { app_status: 'checked' }), 404);
  error(() => s.sync.result('../etc', { app_status: 'checked' }), 404);
  return { anna, ref, id };
}

test('Sync für die App: Dateiliste ohne Pfade, Ergebnis löscht die Bytes und merkt Stand und Grund; unbekannt 404; '
  + 'schlechte Eingaben 400; Wiederholung wirkungslos', async () => {
  const s = layout({});
  const { anna, ref, id } = await syncListAndInputs(s);
  s.clockFn.atSec += 5;
  s.sync.result(id, { app_status: 'rejected', reason: `Beschädigt${String.fromCharCode(10)}und leer` });
  const z = s.db.prepare('SELECT * FROM files WHERE id = ?').get(id);
  assert.deepEqual([z.app_status, z.app_reason, z.collected_at], ['rejected', 'Beschädigt und leer', T0 + 5]);
  assert.equal(fs.existsSync(s.files.pathFrom(id)), false, 'Bytes nach dem Ergebnis gelöscht');
  assert.equal(s.files.view(ref).text, 'Abgelehnt: Beschädigt und leer');
  assert.equal(s.files.view(ref).status, 'rejected');
  s.clockFn.atSec += 5;
  s.sync.result(id, { app_status: 'rejected', reason: 'Beschädigt und leer' });
  assert.equal(s.db.prepare('SELECT collected_at FROM files WHERE id = ?').get(id).collected_at, T0 + 5, 'abgeholt_am bleibt der erste Zeitpunkt');
  s.sync.result(id, { app_status: 'checked' });
  assert.equal(s.files.view(ref).status, 'checked');
  assert.equal(s.files.view(ref).text, 'In der Werkstatt angekommen');
  // the app does not know loose files
  const loose = (await s.files.upload(anna, null, request(stlBinary()), 'lose.stl')).file.id;
  error(() => s.sync.result(loose, { app_status: 'checked' }), 404);
});

/** Setup for cleanup: loose file, file attached to a wish and a collected file, plus orphaned and temp files (old and young). */
async function cleanupLayout() {
  const s = layout({});
  const anna = account(s.db, 'Anna', 11);
  const ref = wish(s, anna);
  const loose = (await s.files.upload(anna, null, request(stlBinary()), 'lose.stl')).file.id;
  const onWish = (await s.files.upload(anna, ref, request(stlBinary(3)), 'onwish.stl')).file.id;
  const ref2 = wish(s, anna, { title: 'Abgeholt' });
  const collected = (await s.files.upload(anna, ref2, request(stlBinary(4)), 'ab.stl')).file.id;
  s.sync.result(collected, { app_status: 'checked' });
  const orphaned = path.join(s.data, 'files', `${'a'.repeat(16)}.bin`);
  const tmp = path.join(s.data, 'files', 'tmp', 'old.part');
  const youngTmp = path.join(s.data, 'files', 'tmp', 'young.part');
  for (const f of [orphaned, tmp, youngTmp]) fs.writeFileSync(f, 'x');
  const old = new Date((T0 - 2 * 3600) * 1000);
  fs.utimesSync(orphaned, old, old);
  fs.utimesSync(tmp, old, old);
  const young = new Date((T0 + 23 * 3600 - 60) * 1000);
  fs.utimesSync(youngTmp, young, young);
  return { s, loose, onWish, collected, youngTmpFile: youngTmp };
}

test('Aufräumen: lose Dateien nach 24 Stunden, nicht abgeholte nach 7 Tagen, Verwaistes und alte Temp-Dateien nach einer Stunde, '
  + 'alte Zähler; Junges bleibt', async () => {
  const { s, loose, onWish, collected, youngTmpFile: youngTmp } = await cleanupLayout();
  const near = rooms(s.db, T0 + 23 * 3600, s.config.filesFolder);
  assert.equal(near.files, 2, 'nach 23 Stunden: nur das Verwaiste und die alte Temp-Datei');
  assert.equal(s.db.prepare('SELECT COUNT(*) AS n FROM files').get().n, 3);
  assert.ok(fs.existsSync(youngTmp), 'junge Temp-Datei bleibt (könnte ein laufender Upload sein)');
  const e1 = rooms(s.db, T0 + 25 * 3600, s.config.filesFolder);
  assert.equal(e1.files >= 1, true);
  assert.equal(s.db.prepare('SELECT id FROM files WHERE id = ?').get(loose), undefined, 'lose Datei nach 24 Stunden weg');
  assert.ok(s.db.prepare('SELECT id FROM files WHERE id = ?').get(onWish), 'die am Wunsch bleibt');
  const e2 = rooms(s.db, T0 + 7 * TAG + 1, s.config.filesFolder);
  assert.equal(s.db.prepare('SELECT id FROM files WHERE id = ?').get(onWish), undefined, 'nicht abgeholt nach 7 Tagen weg');
  assert.ok(s.db.prepare('SELECT id FROM files WHERE id = ?').get(collected), 'abgeholte Zeile (Stand und Grund) bleibt bis der Wunsch aufgeräumt wird');
  assert.equal(e2.files, 1);
  assert.deepEqual(imFolder(s.data), [], 'keine Bytes mehr');
  assert.equal(s.db.prepare('SELECT COUNT(*) AS n FROM quota').get().n, 0, 'Zähler vergangener Tage sind weg');
  assert.equal(rooms(s.db, T0 + 7 * TAG + 2).files, 0, 'ohne Ordner bleiben Dateien unberührt');
});

test('Wunsch oder Konto löschen (Befehle der App) entfernt auch die Bytes; ein anderer Wunsch bleibt', async () => {
  const s = layout({});
  const commands = createCommands({ db: s.db, nowSec: s.nowSec, filesFolder: s.config.filesFolder });
  const anna = account(s.db, 'Anna', 11);
  const refA = wish(s, anna);
  const refB = wish(s, anna, { title: 'B' });
  const a = (await s.files.upload(anna, refA, request(stlBinary()), 'a.stl')).file.id;
  const b = (await s.files.upload(anna, refB, request(stlBinary(3)), 'b.stl')).file.id;
  commands.runCommand({ command_id: 'command-0001', kind: 'wish_delete', ref: refA });
  assert.deepEqual(imFolder(s.data), [`${b}.bin`], `Bytes von ${a} weg, die andere Datei bleibt`);
  assert.equal(s.db.prepare('SELECT COUNT(*) AS n FROM files').get().n, 1);
  commands.runCommand({ command_id: 'command-0002', kind: 'account_delete', ext_id: 11 });
  assert.deepEqual(imFolder(s.data), []);
  assert.equal(s.db.prepare('SELECT COUNT(*) AS n FROM files').get().n, 0);
});

/** Sum of the upload bytes counted today for the account. */
const countedBytes = (s, accountId) => Number(s.db.prepare("SELECT COALESCE(SUM(value), 0) AS b FROM quota WHERE kind = 'bytes_account' AND key = ?").get(accountId).b);

test('Abgebrochene Uploads zählen ihre angekommenen Bytes zum Tageskontingent (Gegenprobe: ein ganzer Upload zählt wie bisher)', async () => {
  const s = layout({ env: { GATEWAY_FILE_DAY_MB: '1' } });
  const anna = account(s.db, 'Anna', 11);
  const ref = wish(s, anna);
  const part = stlBinary(2);
  const hangs = new Readable({ read: () => undefined });
  const req = Object.assign(hangs, { headers: { 'content-length': String(MB / 2) }, setTimeout: () => req });
  const run = s.files.upload(anna, ref, req, 'a.stl').catch((e) => e);
  hangs.push(part);
  await waitUntil(() => countedBytes(s, anna.kid) === part.length); // the part has arrived and is counted (file writes are slow on a busy machine)
  hangs.destroy();
  assert.ok((await run) instanceof RequestError);
  assert.equal(countedBytes(s, anna.kid), part.length, 'die angekommenen Bytes des Abbruchs sind gezählt');
  await s.files.upload(anna, ref, request(stlBinary(3)), 'b.stl');
  assert.equal(countedBytes(s, anna.kid), part.length + stlBinary(3).length, 'ein vollständiger Upload zählt einmal, nicht doppelt');
});

test('Anhängen: ersetzte Bytes gehen erst nach dem Commit weg; bei einem Rollback bleiben Zeile und Datei (Gegenprobe: nach Commit sind sie weg)', async () => {
  const s = layout({});
  const anna = account(s.db, 'Anna', 11);
  const old = (await s.files.upload(anna, null, request(stlBinary(2)), 'alt.stl')).file.id;
  const { ref } = s.w.createWish(anna, { title: 'Mit Datei', file_id: old });
  const fresh = (await s.files.upload(anna, null, request(stlBinary(3)), 'new.stl')).file.id;
  assert.throws(() => inTransaction(s.db, () => {
    s.files.attach(anna.kid, ref, fresh, T0);
    throw new Error('Warteschlange voll');
  }), /Warteschlange voll/);
  s.files.cleanOrphans();
  assert.ok(fs.existsSync(s.files.pathFrom(old)), 'Rollback: die Bytes der alten Datei sind noch da');
  assert.ok(s.db.prepare('SELECT 1 FROM files WHERE id = ?').get(old), 'Rollback: die Zeile der alten Datei ist noch da');
  s.w.update(anna, ref, { title: 'Mit Datei', file_id: fresh });
  assert.ok(!fs.existsSync(s.files.pathFrom(old)) && fs.existsSync(s.files.pathFrom(fresh)), 'nach dem Commit sind die alten Bytes weg, die neuen da');
});
