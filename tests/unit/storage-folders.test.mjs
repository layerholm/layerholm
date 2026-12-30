// Data folder: full storage, blocked folders, uploads, migration package and way back

import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { createStorage } from '../../layerholm/lib/db/storage.js';
import { IN_USE, createPackageReader, tarHeader, tarPad } from '../../layerholm/lib/core/package-info.js';
import { PHOTO_SIMPLE } from '../legacy/german-data.mjs';
import { tempDir } from '../../tools/temp-run.mjs';
import { spawnSync } from 'node:child_process';
import { startServer, tempDir as tempDirStart, APP } from '../helpers.mjs';
import { Readable } from 'node:stream';
import { requestInFile, PLACE_CHECK_ALL } from '../../layerholm/lib/http/routes-helper.js';
import { HttpError } from '../../layerholm/lib/http/http-error.js';
import { dataFoldersMigrate, filesUnknownTo, OLD_FOLDERS, OLD_FILES, DUAL_COPIES } from '../../layerholm/lib/core/data-names.js';
import { main } from '../../layerholm/lib/db/names-rollback.js';
import { writeFileDropOld, legacyNamesOf } from '../../layerholm/lib/library/library-legacy.js';
import { HttpError as StubHttpError } from './http-fakes.mjs';

// ---------- storage emergency ----------
// Storage guard with full storage (audit run 8, BT8-01) and hint in the start dialog (wish 01.12.): First to go are
// intermediate files, older "Stand vorher" (previous state), older media packages and older night backups – original photos last;
// with a media package the reference on the print stays. The start dialog hint comes only for admins, "Morgen erinnern" (remind tomorrow) per level and day.

const TAG_MS = 86400000;

/**
 * Create a file and set its age.
 * @param {string} file
 * @param {number} days age in days
 * @returns {void}
 */
function create(file, days) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, 'x'.repeat(100));
  const t = new Date(Date.now() - days * TAG_MS);
  fs.utimesSync(file, t, t);
}

/**
 * Data folder with backups, photos and print; storage counts as "full" (limit larger than any disk).
 * @param {Record<string, any>} [more] further settings
 * @param {{ total: number, free: number }} [plate] faked disk (default: huge and full, so the limit is reachable)
 * @returns {{ data: string, db: DatabaseSync, storage: ReturnType<typeof createStorage>, backups: string, fotos: string }}
 */
function environment(more = {}, plate = { total: 1e20, free: 1000 }) {
  const data = tempDir('lh-emergency-'), backups = path.join(data, 'backups'), fotos = path.join(data, 'photos');
  for (const [name, days] of [['.complete-1.db', 2], ['before-2026-11-01-101010.db', 30], ['before-2026-11-20-101010.db', 10],
    ['layerholm-media-2026-11-01.tar', 30], ['layerholm-media-2026-11-20.tar', 10]]) create(path.join(backups, name), days);
  for (let i = 1; i <= 5; i++) create(path.join(backups, `layerholm-2026-11-0${i}.tar`), 30 - i);
  create(path.join(fotos, PHOTO_SIMPLE), 400);
  create(path.join(fotos, 'print-2.jpg'), 400); // photo with the new prefix
  const db = new DatabaseSync(':memory:');
  db.exec(`CREATE TABLE printfile_archived (name TEXT PRIMARY KEY, size INTEGER, archived_at TEXT); CREATE TABLE prints (id INTEGER PRIMARY KEY, photo TEXT);
    CREATE TABLE alert_state (key TEXT PRIMARY KEY, value TEXT); INSERT INTO prints VALUES (1, '${PHOTO_SIMPLE}');`);
  const settings = { storage_min_free_mb: 1e12, storage_warn_free_mb: 2e12, ...more };
  const storage = createStorage({ db, DATA_DIR: data, PRINTFILES_DIR: path.join(data, 'printfiles'), getSettings: () => settings,
    notify: () => Promise.resolve(), today: () => '2026-12-01', measure: () => ({ ...plate }) });
  return { data, db, storage, backups, fotos };
}

test('voller Speicher: Zwischendateien, ältere Stände/Medienpakete/Nachtsicherungen weg, das Neueste bleibt, Foto zuletzt', async () => {
  const { data, db, storage, backups } = environment();
  await storage.cleanup(true);
  assert.deepEqual(fs.readdirSync(backups).sort(), ['before-2026-11-20-101010.db', 'layerholm-2026-11-03.tar', 'layerholm-2026-11-04.tar', 'layerholm-2026-11-05.tar',
    'layerholm-media-2026-11-20.tar']);
  assert.equal(fs.existsSync(path.join(data, 'photos', PHOTO_SIMPLE)), false, 'Foto (älter als 180 Tage) ist als Letztes weg');
  assert.equal(fs.existsSync(path.join(data, 'photos', 'print-2.jpg')), false, 'Foto mit dem neuen Vorsatz ebenso weg (Gegenprobe: das alte Vorsatzwort allein reichte nicht)');
  assert.equal(db.prepare('SELECT photo FROM prints WHERE id = 1').get().photo, PHOTO_SIMPLE, 'Verweis bleibt – das Foto steckt im Medienpaket');
  fs.rmSync(data, { recursive: true, force: true });
});

test('BT9c-05: voller Speicher räumt Reste abgebrochener Läufe schon nach einer Stunde, die gerade geschriebene Datei bleibt', async () => {
  const { data, storage, backups } = environment();
  create(path.join(backups, '.night-7.db.tmp'), 1 / 24);
  create(path.join(backups, '.night-7.db.tmp-journal'), 1 / 24);
  create(path.join(backups, '.night-8.db.tmp'), 0);
  await storage.cleanup(true);
  const rest = fs.readdirSync(backups);
  assert.ok(!rest.includes('.night-7.db.tmp') && !rest.includes('.night-7.db.tmp-journal'), `alte Reste weg (${rest.join(', ')})`);
  assert.ok(rest.includes('.night-8.db.tmp'), 'laufende Sicherung bleibt');
  fs.rmSync(data, { recursive: true, force: true });
});

test('BT9c-03: „Mindestens frei“ größer als die Platte (Tippfehler) löscht keine Sicherung und kein Foto', async () => {
  const GB = 1024 ** 3;
  const { data, storage, backups } = environment({ storage_min_free_mb: 999999999, storage_warn_free_mb: 1e9 }, { total: 10 * GB, free: 5 * GB });
  const before = fs.readdirSync(backups).filter((n) => !n.startsWith('.')).sort();
  await storage.cleanup(true);
  assert.deepEqual(fs.readdirSync(backups).filter((n) => !n.startsWith('.')).sort(), before, 'Nachtsicherungen, Stände, Medienpakete bleiben');
  assert.ok(fs.existsSync(path.join(data, 'photos', PHOTO_SIMPLE)), 'Foto bleibt');
  fs.rmSync(data, { recursive: true, force: true });
});

test('ohne Medienpaket wird der Verweis aufs gelöschte Foto geleert', async () => {
  const { data, db, storage, backups } = environment();
  for (const n of fs.readdirSync(backups).filter((x) => x.startsWith('layerholm-media-'))) fs.rmSync(path.join(backups, n));
  await storage.cleanup(true);
  assert.equal(db.prepare('SELECT photo FROM prints WHERE id = 1').get().photo, null);
  fs.rmSync(data, { recursive: true, force: true });
});

test('Startdialog: nur Admins sehen „Speicher voll“; „Morgen erinnern“ gilt je Stufe und Tag', () => {
  const { data, storage } = environment();
  assert.equal(storage.startHint({ role: 'workshop' }), null);
  assert.equal(storage.startHint(null), null);
  const h = storage.startHint({ role: 'admin' });
  assert.equal(h.level, 'full');
  assert.ok(Number.isFinite(h.free_mb) && h.min_mb === 1e12);
  assert.deepEqual(storage.hintLater({ role: 'workshop' }), { ok: false });
  assert.deepEqual(storage.hintLater({ role: 'admin' }), { ok: true });
  assert.equal(storage.startHint({ role: 'admin' }), null, 'heute weggeklickt');
  fs.rmSync(data, { recursive: true, force: true });
});

test('genug Platz: kein Hinweis', () => {
  const { data, storage } = environment({ storage_min_free_mb: 1, storage_warn_free_mb: 2 }, { total: 1e12, free: 1e11 });
  assert.equal(storage.startHint({ role: 'admin' }), null);
  fs.rmSync(data, { recursive: true, force: true });
});

test('BT9b-08: vor großen Sicherungen misst canWrite frisch – ein eben geschriebenes Paket zählt mit', () => {
  const plate = { total: 1e12, free: 1e11 };
  const { data, storage } = environment({ storage_min_free_mb: 1000, storage_warn_free_mb: 2000 }, plate);
  const LARGE = 5e10;
  assert.equal(storage.canWrite(LARGE), true, 'genug Platz (Wert wird gemerkt)');
  plate.free = 5.05e10; // night package written: hardly any space left
  assert.equal(storage.canWrite(LARGE), true, 'gemerkter Wert – sieht das Paket noch nicht');
  assert.equal(storage.canWrite(LARGE, true), false, 'frisch gemessen: Medienpaket würde die Grenze unterschreiten');
  fs.rmSync(data, { recursive: true, force: true });
});

test('BT9d-09: eine Sicherung, die gerade zurückgespielt wird, löscht der Notfall-Wächter nicht', async () => {
  const { data, storage, backups } = environment();
  IN_USE.add('layerholm-2026-11-01.tar');
  try { await storage.cleanup(true); } finally { IN_USE.clear(); }
  const rest = fs.readdirSync(backups);
  assert.ok(rest.includes('layerholm-2026-11-01.tar'), `älteste Nachtsicherung bleibt, solange sie gelesen wird (${rest.join(', ')})`);
  assert.ok(!rest.includes('layerholm-2026-11-02.tar'), 'die anderen älteren gehen wie bisher');
  fs.rmSync(data, { recursive: true, force: true });
});

test('BT9e-03: wird eine Sicherung erst während des Aufräumens zurückgespielt, bleibt sie trotzdem stehen', async () => {
  const { data, storage, backups } = environment();
  const run = storage.cleanup(true);
  // only lock when the list has been read and deleting is already under way (the older "Stand vorher" goes before the night backups)
  const before = path.join(backups, 'before-2026-11-01-101010.db');
  while (fs.existsSync(before)) await new Promise((r) => setImmediate(r));
  IN_USE.add('layerholm-2026-11-01.tar');
  try { await run; } finally { IN_USE.clear(); }
  const rest = fs.readdirSync(backups);
  assert.ok(rest.includes('layerholm-2026-11-01.tar'), `nachträglich gesperrte Sicherung bleibt (${rest.join(', ')})`);
  fs.rmSync(data, { recursive: true, force: true });
});

// ---------- start folders ----------
// A file where the app creates a folder at start used to end in a bare EEXIST/ENOTDIR with a stack trace. The real server and the real gateway are
// started here: every folder a normal start leaves behind is replaced by a file, one at a time, and the start has to go on or to say in German
// what is in the way.

const APP_MESSAGE = /FEHLER: Layerholm startet nicht, der Ordner „[^“]+“ lässt sich nicht anlegen\. „([^“]+)“ ist eine Datei\. Benenne sie um/;
const RAW = /EEXIST|ENOTDIR|\n\s+at /;

/** Folders below a data folder, relative, down to two levels. @param {string} root @param {string} [sub] @returns {string[]} */
function folders(root, sub = '') {
  const found = [];
  for (const e of fs.readdirSync(path.join(root, sub), { withFileTypes: true })) {
    const name = sub ? `${sub}/${e.name}` : e.name;
    if (e.isDirectory()) found.push(name, ...(sub ? [] : folders(root, name)));
  }
  return found;
}

/** Start with a file in the place of `target`; hand back what happened. @param {string} data @param {string} target @param {Record<string, string>} [env] */
async function startWith(data, target, env) {
  fs.mkdirSync(path.dirname(target), { recursive: true });
  fs.writeFileSync(target, 'x');
  const server = await startServer({ data, env, keepData: true });
  const result = { ready: server.isReady, log: server.log(), exit: server.srv.exitCode };
  await server.stop();
  return result;
}

/** The start has ended with the German sentence that names the file. @param {Awaited<ReturnType<typeof startWith>>} r @param {string} file @param {string} what */
function assertExplained(r, file, what) {
  assert.equal(r.ready, false, `${what}: the server must not come up`);
  assert.equal(r.exit, 1, `${what}: clean exit code 1\n${r.log}`);
  assert.equal(APP_MESSAGE.exec(r.log)?.[1], file, `${what}: the message names the file\n${r.log}`);
  assert.doesNotMatch(r.log, RAW, `${what}: no raw error, no stack trace`);
}

test('a file named "backups" or "printfiles" in the data folder stops the start with a German message', async () => {
  for (const sub of ['backups', 'printfiles']) {
    const data = tempDirStart('lh-folder-');
    const file = path.join(data, ...sub.split('/'));
    assertExplained(await startWith(data, file), file, sub);
  }
});

test('the data folder itself, a folder above it or the print folder of PRINTFILES_DIR being a file is explained too', async () => {
  const base = tempDirStart('lh-folder-');
  const own = path.join(base, 'own');
  assertExplained(await startWith(own, own), own, 'DATA_DIR is a file');
  const above = path.join(base, 'above');
  assertExplained(await startWith(path.join(above, 'data'), above), above, 'a folder above DATA_DIR is a file');
  const share = path.join(base, 'share');
  assertExplained(await startWith(tempDirStart('lh-folder-'), share, { PRINTFILES_DIR: share }), share, 'PRINTFILES_DIR is a file');
});

test('every folder a normal start creates: as a file it is either harmless or explained, never a stack trace', async () => {
  const first = await startServer({ keepData: true });
  assert.ok(first.isReady, first.log());
  const made = folders(first.data);
  await first.stop();
  assert.ok(made.includes('backups') && made.some((m) => m.startsWith('printfiles/')), `folders of a normal start: ${made.join(', ')}`);
  for (const sub of made) {
    const data = tempDirStart('lh-folder-');
    const file = path.join(data, ...sub.split('/'));
    const r = await startWith(data, file);
    if (!r.ready) assertExplained(r, file, sub);
  }
});

/** Run the gateway until it ends (or until the time runs out, which means it is running). @param {string} data @param {string[]} [args] */
function gateway(data, args = []) {
  const env = { ...process.env, GATEWAY_DATA_DIR: data, GATEWAY_ENABLED: '1', GATEWAY_FILES: '1', GATEWAY_PORT: '0', GATEWAY_SYNC_PORT: '0',
    GATEWAY_HOST: '127.0.0.1', GATEWAY_SYNC_HOST: '127.0.0.1' };
  const r = spawnSync(process.execPath, ['--disable-warning=ExperimentalWarning', 'server.js', ...args], { cwd: path.join(APP, 'gateway'), env, encoding: 'utf8', timeout: 20000 });
  return { status: r.status, out: `${r.stdout}${r.stderr}` };
}

test('gateway: a file in the place of the data folder or of files/tmp is named in German', () => {
  const data = path.join(tempDirStart('lh-folder-'), 'data');
  fs.writeFileSync(data, 'x');
  const first = gateway(data);
  assert.equal(first.status, 1, first.out);
  assert.match(first.out, /Der Ordner „[^“]+“ lässt sich nicht anlegen\. „[^“]+data“ ist eine Datei\. Benenne sie um/);
  assert.doesNotMatch(first.out, /Schlüsseldatei|EEXIST|ENOTDIR/);
  for (const sub of ['files', 'files/tmp']) {
    const folder = tempDirStart('lh-folder-');
    assert.equal(gateway(folder, ['--create-key']).status, 0);
    fs.mkdirSync(path.dirname(path.join(folder, sub)), { recursive: true });
    fs.writeFileSync(path.join(folder, sub), 'x');
    const r = gateway(folder);
    assert.equal(r.status, 1, `${sub}: ${r.out}`);
    assert.match(r.out, /„[^“]+“ ist eine Datei\. Benenne sie um oder verschiebe sie und starte den Gast-Zugang neu/, sub);
    assert.doesNotMatch(r.out, /EEXIST|ENOTDIR/, sub);
  }
});

// ---------- upload place ----------
// Unit test: uploads check the free space along the way (lib/http/routes-helper.js requestInFile). Audit run 9, BT9-06: only checked
// up front via Content-Length - without a length (chunked) up to 1 GB went through despite full storage.

const MB = 1024 * 1024;
/**
 * Request without a length: n pieces of 1 MB.
 * @param {number} n
 * @returns {Readable & { destroy: Function }}
 */
function request(n) {
  return Readable.from(pieces(n));
}
/**
 * n pieces of 1 MB.
 * @param {number} n
 * @returns {Generator<Buffer>}
 */
function* pieces(n) {
  for (let i = 0; i < n; i++) yield Buffer.alloc(MB);
}
const folder = tempDir('lh-upload-space-');
/** Remove the temp folder. @returns {void} */
const cleanup = () => fs.rmSync(folder, { recursive: true, force: true });
test.after(cleanup);

test('BT9-06: Speicher wird mitten im Upload knapp → 507, halbe Datei weg', async () => {
  const target = path.join(folder, 'full.part');
  let asked = 0;
  /** Space check: always full. @returns {boolean} */
  const place = () => { asked++; return false; };
  await assert.rejects(requestInFile(/** @type {any} */ (request(PLACE_CHECK_ALL / MB + 2)), target, 2 * PLACE_CHECK_ALL, HttpError, place),
    (e) => e.status === 507);
  assert.equal(asked, 1);
  assert.equal(fs.existsSync(target), false);
});

test('genug Platz: Upload läuft durch, Prüfung je Schritt einmal; ohne Prüfung wie bisher', async () => {
  let asked = 0;
  const target = path.join(folder, 'ok.part');
  await requestInFile(/** @type {any} */ (request(PLACE_CHECK_ALL / MB + 2)), target, 2 * PLACE_CHECK_ALL, HttpError, () => ++asked > 0);
  assert.equal(asked, 1);
  assert.equal(fs.statSync(target).size, PLACE_CHECK_ALL + 2 * MB);
  await requestInFile(/** @type {any} */ (request(3)), path.join(folder, 'without.part'), 10 * MB, HttpError);
  assert.equal(fs.statSync(path.join(folder, 'without.part')).size, 3 * MB);
});

test('BT9d-04: unterwegs wird frisch gemessen (canWrite(0, true)), nicht der bis zu 30 s alte Wert', async () => {
  /** @type {unknown[][]} */
  const callLog = [];
  /** Space check that records its arguments. @param {...unknown} a @returns {boolean} */
  const place = (...a) => { callLog.push(a); return true; };
  await requestInFile(/** @type {any} */ (request(PLACE_CHECK_ALL / MB + 1)), path.join(folder, 'fresh.part'), 2 * PLACE_CHECK_ALL, HttpError, place);
  assert.deepEqual(callLog, [[0, true]]);
});

// ---------- tar size ----------
// Audit round 9 (pass 4): a migration package with a negative or nonsensical size in the tar header made the reader jump
// backwards endlessly (A9d-01, server hung at 100 % CPU); a huge PAX/GNU name prefix was read entirely into
// memory (A9d-05). Now a 400 comes at once. Negative check (db8db73): timeout or no error.

const reader = createPackageReader({ HttpError: /** @type {any} */ (StubHttpError) });
const END = Buffer.alloc(1024);

/**
 * tar header with an arbitrary size field (checksum recalculated).
 * @param {string} name Entry name
 * @param {string} field Content of the size field
 * @param {string} [type] tar type
 * @returns {Buffer}
 */
function head(name, field, type = '0') {
  const h = tarHeader(name, 0, Date.now(), type);
  h.fill(0, 124, 136); h.write(field, 124, 'latin1');
  h.write('        ', 148);
  let sum = 0; for (let i = 0; i < 512; i++) sum += h[i];
  h.write(`${sum.toString(8).padStart(6, '0')}\0 `, 148, 'latin1');
  return h;
}
/** @param {string} name @param {string} content @returns {Buffer} */
const entry = (name, content) => Buffer.concat([tarHeader(name, content.length, Date.now()), Buffer.from(content), tarPad(content.length)]);

/**
 * Write a package and have it checked – at most 3 s, after that it counts as hanging.
 * @param {Buffer} content tar data
 * @returns {Promise<number|string>} HTTP status of the error, 'ok' or 'hangs'
 */
async function check(content) {
  const dir = tempDir('tar-size-');
  const file = path.join(dir, 'p.tar');
  fs.writeFileSync(file, content);
  /** @type {NodeJS.Timeout|undefined} */
  let clock;
  const time = new Promise((r) => { clock = setTimeout(() => r('hangs'), 3000); }); // upper limit only: a check that hangs
  try {
    return await Promise.race([reader.checkPackage(file, path.join(dir, 'out.db')).then(() => 'ok', (e) => e.status || e.message), time]);
  } finally { clearTimeout(clock); fs.rmSync(dir, { recursive: true, force: true }); }
}

const INFO = entry('layerholm-migration.json', '{"app":"Layerholm"}');

test('A9d-01: negative, non-octal or too large size in the tar header → 400 at once', async () => {
  for (const field of ['-000001000\0', '-1', '9999', '0x10', '77777777777777'.slice(0, 11) + '7']) {
    assert.equal(await check(Buffer.concat([INFO, head('x.txt', field), END])), 400, field);
  }
});

test('A9d-05: PAX and GNU name prefix over 64 KB → 400, without reading it', async () => {
  for (const type of ['x', 'L']) {
    assert.equal(await check(Buffer.concat([INFO, head('long', (1024 * 1024).toString(8), type), END])), 400, type);
  }
});

test('normal sizes continue (negative check: no error up to the missing database)', async () => {
  const r = await check(Buffer.concat([INFO, entry('fotos/a.txt', 'hello'), END]));
  assert.notEqual(r, 'hangs');
  assert.notEqual(r, 'ok'); // without layerholm.db
  assert.equal(r, 400);
});

// ---------- migration text ----------
// Unit test: after importing a migration package the current accounts stay (lib/backup/migration.js keepCredentials, as soon as there
// are accounts). The message afterwards still asked for "the account from the backup" – contradicting the dialog before
// (audit round 9, F9d-09). Negative check (4358371): old text.

// source guard: wording of the message after an import: what stays as it is now and sign in with the previous account, as the dialog before says
test('F9d-09: message after importing matches the dialog (existing account)', () => {
  const src = fs.readFileSync(new URL('../../layerholm/public/settings-events.js', import.meta.url), 'utf8');
  assert.ok(!src.includes('mit dem Konto aus der Sicherung anmelden'));
  assert.ok(src.includes('Konten, Passwörter, Zugangsschlüssel, Rechnungen, Papierkorb und Änderungsprotokoll bleiben wie jetzt'));
  assert.ok(src.includes('Melde dich mit deinem bisherigen Konto neu an'));
});

// ---------- data back fonts ----------
// Way back to a previous version: every data folder and file with a name that version does not know gets its old name again (fonts,
// library thumbnails). Producer (dataFoldersMigrate, the thumbnail writer) and reader (the previous version's names) are tested together.

/** Swallows log output. */
const quiet = () => {};

/** Temporary folder that is removed after the test. */
function rootMake(t) {
  const root = tempDir('lh-back-');
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  return root;
}

/** A data folder with one font in the fonts folder under the given name. */
function dataWithFont(root, folder) {
  const data = path.join(root, 'data');
  fs.mkdirSync(path.join(data, folder), { recursive: true });
  fs.writeFileSync(path.join(data, folder, 'a.ttf'), 'ttf');
  return data;
}

/** Previous version that knows every current name but fonts and the thumbnail name. */
function previousMake(root) {
  const previous = path.join(root, 'previous');
  fs.mkdirSync(path.join(previous, 'lib', 'core'), { recursive: true });
  fs.mkdirSync(path.join(previous, 'lib', 'db'), { recursive: true });
  const known = [...Object.values(OLD_FOLDERS), ...Object.values(OLD_FILES)].filter((n) => n !== 'fonts');
  fs.writeFileSync(path.join(previous, 'lib', 'core', 'data-names.js'), known.map((n) => `const x = '${n}';`).join('\n'));
  fs.writeFileSync(path.join(previous, 'lib', 'db', 'names-migration.js'), 'export const NAMES_VERSION = 99;\n');
  return previous;
}

test('the way back renames folders and thumbnails a previous version does not know, and only those', async (t) => {
  const root = rootMake(t), previous = previousMake(root);
  const [oldFonts] = Object.entries(OLD_FOLDERS).find(([, to]) => to === 'fonts');
  const [oldPreview] = legacyNamesOf('file', 'preview.png');
  const data = dataWithFont(root, oldFonts);
  fs.mkdirSync(path.join(data, 'library', '1'), { recursive: true });
  // the new version: start renames, a new thumbnail is written under the new name
  dataFoldersMigrate(data, { log: quiet, env: {} });
  await writeFileDropOld(path.join(data, 'library', '1'), 'preview.png', Buffer.from('png'));
  assert.ok(fs.existsSync(path.join(data, 'fonts', 'a.ttf')));
  assert.deepEqual(filesUnknownTo(previous), [oldFonts]);

  assert.equal(await main(['--data', data, '--previous', previous]), 0);
  assert.ok(fs.existsSync(path.join(data, oldFonts, 'a.ttf')), 'fonts folder has its old name');
  assert.ok(!fs.existsSync(path.join(data, 'fonts')));
  assert.ok(fs.existsSync(path.join(data, 'library', '1', oldPreview)), 'thumbnail has its old name');
  assert.ok(fs.existsSync(path.join(data, 'library')), 'a known folder keeps its name');
});

test('--values-back (install.sh and rollback-windows.ps1) does the same', async (t) => {
  const root = rootMake(t), previous = previousMake(root), data = dataWithFont(root, 'fonts');
  assert.equal(await main(['--data', data, '--previous', previous, '--values-back']), 0);
  assert.equal(fs.readdirSync(data).includes('fonts'), false);
});

test('--values-back with --names-version only (Docker) turns the fonts folder back below 20', async (t) => {
  const data = dataWithFont(rootMake(t), 'fonts');
  assert.equal(await main(['--data', data, '--names-version', '1', '--values-back']), 0);
  assert.equal(fs.readdirSync(data).includes('fonts'), false);
});

test('a previous version that knows a name keeps it; dual copies are untouched by this rule', (t) => {
  const previous = previousMake(rootMake(t));
  fs.writeFileSync(path.join(previous, 'lib', 'core', 'data-names.js'),
    [...Object.values(OLD_FOLDERS), ...Object.values(OLD_FILES), ...Object.values(DUAL_COPIES)].map((n) => `const x = '${n}';`).join('\n'));
  assert.deepEqual(filesUnknownTo(previous), []);
});
