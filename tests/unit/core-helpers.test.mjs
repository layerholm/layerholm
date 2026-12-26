// Shared helper functions of the core

import test from 'node:test';
import assert from 'node:assert/strict';
import {
  round2, parseAmount, jsonOr, median, groupBy, sameConstantTime, quietReport, bracketPairs, withoutBrackets, errorText,
  percentLimited,
} from '../../layerholm/lib/util/util.js';
import { DatabaseSync } from 'node:sqlite';
import { settingSet, settingDelete, settingRawSet, settingInstruction } from '../../layerholm/lib/core/setting-save.js';
import { serverFilesWith } from './source-code.mjs';
import { mustExist, HttpError } from '../../layerholm/lib/http/http-error.js';
import fs from 'node:fs';
import path from 'node:path';
import { Readable } from 'node:stream';
import { requestInFile } from '../../layerholm/lib/http/routes-helper.js';
import { tempDir } from '../../tools/temp-run.mjs';
import { jobTitle } from '../../layerholm/lib/printers/printer-state.js';
import { parseLs } from '../../layerholm/lib/backup/network-target-smb.js';
import { createLineThrottle } from '../../layerholm/lib/http/log-throttle.js';
import { createLog } from '../../layerholm/gateway/lib/log.js';
import net from 'node:net';
import { fileURLToPath } from 'node:url';

// ---------- util ----------
// Unit tests: round2 and parseAmount (lib/util/util.js).

test('round2: kaufmännisch auf Cent', () => {
  assert.equal(round2(2.985), 2.99);    // 2.985 × 100 = 298.49999… in the computer – toPrecision(15) turns it into 298.5 → 299
  assert.equal(round2(1.005), 1.01);    // likewise 100.49999… → 100.5 → 101
  assert.equal(round2(0.1 + 0.2), 0.3); // 0,30000000000000004
  assert.equal(round2(1234567.125), 1234567.13);  // also for large amounts
  assert.equal(round2(2.344), 2.34);
  assert.equal(round2('12.345'), 12.35); // text is read as a number
  assert.equal(round2(-2.5), -2.5);
  assert.equal(round2(-1.234), -1.23);
});

test('round2: negative Beträge spiegelbildlich (kaufmännisch)', () => {
  // −0.125 → −0.13 and 0.125 → 0.13: round2(−x) = −round2(x); −0 becomes 0
  assert.equal(round2(-0.125), -0.13);
  assert.equal(round2(0.125), 0.13);
  assert.equal(round2(-2.985), -2.99);
  assert.ok(Object.is(round2(-0.001), 0));
});

test('percentLimited: a percentage stays between 0 and 100, rubbish counts as 0', () => {
  assert.deepEqual([-5, 0, 55, 100, 250, 'x'].map((value) => percentLimited(value)), [0, 0, 55, 100, 100, 0]);
});

test('parseAmount: wie Menschen tippen', () => {
  assert.equal(parseAmount('1.234,56'), 1234.56);
  assert.equal(parseAmount('1234,56'), 1234.56);
  assert.equal(parseAmount('1,234.56'), 1234.56);  // the trailing separator is the decimal separator
  assert.equal(parseAmount('12.50'), 12.5);
  assert.equal(parseAmount('12'), 12);
  assert.equal(parseAmount('1.234'), 1234);        // only groups of three with a dot = thousands
  assert.equal(parseAmount('1.23'), 1.23);         // two decimal places = decimal point
  assert.equal(parseAmount('12,5 €'), 12.5);       // spaces and € are ignored
  assert.equal(parseAmount('1 234,56'), 1234.56);
  assert.equal(parseAmount('-3,5'), -3.5);
  assert.equal(parseAmount(1.234), 1.234);         // already a number (JSON): stays 1.234
});

test('parseAmount: keine Zahl → NaN', () => {
  assert.ok(Number.isNaN(parseAmount('abc')));
  assert.ok(Number.isNaN(parseAmount('')));
  assert.ok(Number.isNaN(parseAmount(null)));
  assert.ok(Number.isNaN(parseAmount('12a')));
});

test('errorText: Programmfehler mit Stacktrace, erwartbare Fehler nur mit Meldung', async () => {
  const { errorText: errorText } = await import('../../layerholm/lib/util/util.js');
  let bug;
  try { /** @type {any} */ (undefined).x; } catch (e) { bug = e; }
  const text = errorText(bug);
  assert.match(text, /TypeError/);
  assert.match(text, /core-helpers\.test\.mjs:\d+/); // file and line appear in the log
  assert.equal(errorText(new Error('Drucker nicht erreichbar')), 'Drucker nicht erreichbar');
  assert.equal(errorText('Text'), 'Text');
});

test('round2 statt eigenem Runden: x,xx5 wird aufgerundet (Mahngebühr, Strom, Kaufpreis)', () => {
  assert.equal(Math.round(1.005 * 100) / 100, 1); // the earlier custom rounding was off by one cent here
  assert.equal(round2(1.005), 1.01);
});

// ---------- shared helper ----------
// Unit test: shared helpers instead of duplicated logic (audit run 9, J9-10) - jsonOr (lib/util/util.js) for stored JSON fields
// and settingDelete (lib/core/setting-save.js) instead of DELETE FROM settings in many places.

test('jsonOr: gültiges JSON gelesen, kaputtes/leeres → Vorgabe', () => {
  assert.deepEqual(jsonOr('[1,2]', []), [1, 2]);
  assert.deepEqual(jsonOr('{kaputt', []), []);
  assert.equal(jsonOr('', null), null);
  assert.equal(jsonOr(undefined, 'v'), 'v');
  assert.equal(jsonOr('null', 'v'), null, 'gültiges „null“ bleibt null');
});

test('settingDelete: einer oder mehrere Schlüssel, andere bleiben', () => {
  const db = new DatabaseSync(':memory:');
  db.exec('CREATE TABLE settings (key TEXT PRIMARY KEY, value TEXT)');
  for (const k of ['a', 'b', 'c']) settingSet(db, k, 1);
  settingDelete(db, 'a');
  settingDelete(db, 'b', 'missing');
  settingDelete(db);
  assert.deepEqual(db.prepare('SELECT key FROM settings').all().map((r) => r.key), ['c']);
  db.close();
});

// ---------- shared helpers ----------
// Unit tests: merged helpers in lib/util/util.js - median (before, one each in print-statistics.js and print-time-factor.js) and
// groupBy (before, one each in stock-tools.js and sales.js).

test('median: leer null, ungerade Mitte, gerade Mittel der beiden mittleren, Eingabe bleibt unsortiert', () => {
  assert.equal(median([]), null);
  const values = [3, 1, 2];
  assert.equal(median(values), 2);
  assert.deepEqual(values, [3, 1, 2]);
  assert.equal(median([4, 1, 3, 2]), 2.5);
  assert.equal(median([10, 2]), 6);
});

test('groupBy: Gruppen in der Reihenfolge des ersten Auftretens, Zeilen in ihrer Reihenfolge', () => {
  const g = groupBy([{ k: 'b', n: 1 }, { k: 'a', n: 2 }, { k: 'b', n: 3 }], (r) => r.k);
  assert.deepEqual([...g.keys()], ['b', 'a']);
  assert.deepEqual(g.get('b')?.map((r) => r.n), [1, 3]);
  assert.equal(groupBy([], (r) => r).size, 0);
});

// ---------- same constant time ----------
// sameConstantTime (lib/util/util.js, concept 01.12., stage 3): one version for password hash, keys, signatures.
// Same character count but different byte length (umlaut) gives "false" instead of an error - before, migration.js and
// queue.js compared the character count and handed timingSafeEqual buffers of unequal length (RangeError → 500).

test('gleich, ungleich, Puffer und Text', () => {
  assert.equal(sameConstantTime('secret', 'secret'), true);
  assert.equal(sameConstantTime('secret', 'secreT'), false);
  assert.equal(sameConstantTime(Buffer.from('ab'), 'ab'), true);
  assert.equal(sameConstantTime('short', 'länger'), false);
});

test('gleiche Zeichenzahl, andere Byte-Länge (Umlaut): falsch statt Fehler', () => {
  assert.equal('abcä'.length, 'abcd'.length);
  assert.doesNotThrow(() => sameConstantTime('abcä', 'abcd'));
  assert.equal(sameConstantTime('abcä', 'abcd'), false);
});

test('kein eigener timingSafeEqual-Aufruf mehr außerhalb von util.js', () => {
  assert.deepEqual(serverFilesWith(/timingSafeEqual\(/, 'util.js'), []);
});

// ---------- must da ----------
// mustExist (lib/http/http-error.js, concept 01.12., stage 3): missing value → HttpError 404 with the message, otherwise the value itself.

test('vorhandener Wert kommt unverändert zurück', () => {
  const line = { id: 3 };
  assert.equal(mustExist(line, 'Rolle nicht gefunden'), line);
  assert.equal(mustExist('x', 'egal'), 'x');
});

test('fehlender Wert → 404 mit Meldung', () => {
  for (const empty of [undefined, null]) {
    assert.throws(() => mustExist(empty, 'Rolle nicht gefunden'), (e) => e instanceof HttpError && e.status === 404 && e.message === 'Rolle nicht gefunden');
  }
});

// ---------- quiet report ----------
// quietReport (lib/util/util.js, concept 01.12., stage 3): send a message without a send error disturbing the flow -
// even if notify throws immediately (the old "Promise.resolve(notify(...)).catch(...)" let this case through).

/** Silence console.error while fn runs and count the calls. @param {() => Promise<void>} fn @returns {Promise<string[]>} */
async function log(fn) {
  const old = console.error, lines = [];
  /** Record a line instead of printing it. @param {...unknown} a */
  console.error = (...a) => { lines.push(a.join(' ')); };
  try { await fn(); } finally { console.error = old; }
  return lines;
}

test('reicht die Meldung durch', async () => {
  const sent = [];
  await quietReport((...a) => { sent.push(a); }, 'print', 'k1', { title: 'T', text: 'x' });
  assert.deepEqual(sent, [['print', 'k1', { title: 'T', text: 'x' }]]);
});

test('abgelehnter Versand und sofortiger Wurf stören nicht, stehen aber im Protokoll', async () => {
  const lines = await log(async () => {
    await quietReport(() => Promise.reject(new Error('Telegram nicht erreichbar')), 'backup', null, { title: 'T', text: 'x' });
    await quietReport(() => { throw new Error('broken'); }, 'maint', null, { title: 'T', text: 'x' });
  });
  assert.equal(lines.length, 2);
  assert.match(lines[0], /backup.*Telegram nicht erreichbar/);
  assert.match(lines[1], /maint.*broken/);
});

// ---------- request in file ----------
// requestInFile (lib/http/routes-helper.js, concept 01.12., stage 3): one version for print files, queue and library -
// writes the data stream to a file, aborts with 413 above the limit and then leaves no half-written file behind.

/** Request stand-in: data stream made of pieces. @param {number[]} sizes bytes per piece @returns {any} */
const request = (sizes) => Readable.from(sizes.map((n) => Buffer.alloc(n, 7)), { objectMode: false });

test('schreibt die ganze Datei', async () => {
  const dir = tempDir('upl-');
  const target = path.join(dir, 'a.part');
  await requestInFile(request([1000, 1000]), target, 5000, HttpError);
  assert.equal(fs.statSync(target).size, 2000);
  fs.rmSync(dir, { recursive: true, force: true });
});

test('über der Grenze: 413 und keine halbe Datei', async () => {
  const dir = tempDir('upl-');
  const target = path.join(dir, 'b.part');
  await assert.rejects(requestInFile(request([4000, 4000, 4000]), target, 5000, HttpError), (e) => e instanceof HttpError && e.status === 413);
  assert.equal(fs.existsSync(target), false, 'Zwischendatei gelöscht');
  await new Promise((ok) => setTimeout(ok, 200)); // even a late opening of the write stream must not create it again
  assert.equal(fs.existsSync(target), false, 'Zwischendatei bleibt weg');
  fs.rmSync(dir, { recursive: true, force: true });
});

// ---------- setting save ----------
// Saving settings through one version (lib/core/setting-save.js, concept 01.12., stage 3): create new, overwrite,
// raw text unchanged – and no further copy of the upsert in lib/ or server.js.

test('anlegen, überschreiben, roh und vorbereitet', () => {
  const db = new DatabaseSync(':memory:');
  db.exec('CREATE TABLE settings (key TEXT PRIMARY KEY, value TEXT)');
  /** Read the stored text of a setting. @param {string} k @returns {string} */
  const read = (k) => /** @type {{ value: string }} */ (db.prepare('SELECT value FROM settings WHERE key = ?').get(k)).value;
  settingSet(/** @type {any} */ (db), 'a', { x: 1 });
  settingSet(/** @type {any} */ (db), 'a', [1, 2]);
  assert.equal(read('a'), '[1,2]');
  settingRawSet(/** @type {any} */ (db), 'b', '"schon JSON"');
  assert.equal(read('b'), '"schon JSON"');
  settingInstruction(/** @type {any} */ (db)).run('c', JSON.stringify(true));
  assert.equal(read('c'), 'true');
  assert.equal(Number(/** @type {{ n: number }} */ (db.prepare('SELECT COUNT(*) AS n FROM settings').get()).n), 3);
});

test('keine eigene Kopie des Settings-Upserts mehr außerhalb von lib/core/setting-save.js', () => {
  assert.deepEqual(serverFilesWith(/INSERT INTO settings[^;]*ON CONFLICT/, 'setting-save.js'), []);
});

// ---------- linear pattern ----------
// Unit tests: patterns that must stay linear on long external input (spoofed printer, colour names) -
// Bambu job name (jobTitle), bracket helpers (bracketPairs/withoutBrackets), maintenance suggestion from printer messages.

test('Kalibrierläufe werden übersetzt, eigene Dateien bleiben', () => {
  assert.equal(jobTitle('calib_flow_coarse.3mf'), 'Fluss-Kalibrierung (grob)');
  assert.equal(jobTitle('Fine_Flow_Calib.gcode'), 'Fluss-Kalibrierung (fein)');
  assert.equal(jobTitle('calib_flow.3mf'), 'Fluss-Kalibrierung');
  assert.equal(jobTitle('calib_pa_line.3mf'), 'Druckausgleich-Kalibrierung (K-Wert)');
  assert.equal(jobTitle('calib_max_vol.3mf'), 'Kalibrierung max. Volumenstrom');
  assert.equal(jobTitle('calib_xyz'), 'Kalibrierung (calib_xyz)');
  assert.equal(jobTitle('mein_temp_tower.3mf'), 'mein_temp_tower.3mf', 'ohne „calib“ unverändert');
});

test('langer Name mit „calib“ und vielen „flow“ bleibt schnell', () => {
  const long = `calib${'flow'.repeat(64000)}`;
  const t = performance.now();
  for (let i = 0; i < 20; i++) jobTitle(long);
  assert.ok(performance.now() - t < 200, 'früher ~950 ms je Aufruf bei 64 000 Zeichen');
  assert.equal(jobTitle(long), long, 'zu lang für einen Kalibrierlauf – unverändert');
});

test('Klammer-Hilfen verhalten sich wie /\(.*?\)/g und bleiben linear', () => {
  for (const s of ['Rot (matt)', 'a(b)c(d)e', '((x)', '(a\nb)c(d)', '(offen', 'x)(y', '()', 'Grün (PLA) (1kg', '(((a)))']) {
    assert.equal(withoutBrackets(s, ' '), s.replace(/\(.*?\)/g, ' '), s);
    assert.deepEqual(bracketPairs(s).map(([a, z]) => s.slice(a + 1, z)), [...s.matchAll(/\((.*?)\)/g)].map((m) => m[1]), s);
  }
  const t = performance.now();
  withoutBrackets('('.repeat(200000));
  assert.ok(performance.now() - t < 100, 'viele „(“ ohne „)“');
});

test('smbclient-Liste: Einträge wie bisher, Zeilen aus Leerraum bleiben schnell', () => {
  const out = `  .                    D        0  Sun Nov 22 10:00:00 2026
  backup.tar        A  1234567  Sun Nov 22 10:00:00 2026
  folder with space      D        0  Mon Nov  2 09:05:01 2026
  my FILE 2            A      123  Tue Dec  1 01:02:03 2026
  ABC                         77  Tue Dec  1 01:02:03 2026\r

                50331648 blocks of size 4096. 1234 blocks available
`;
  assert.deepEqual(parseLs(out), [{ name: 'backup.tar', dir: false, size: 1234567 }, { name: 'folder with space', dir: true, size: 0 },
    { name: 'my FILE 2', dir: false, size: 123 }, { name: 'ABC', dir: false, size: 77 }]);
  const t = performance.now();
  parseLs(`${' '.repeat(2000)}\n${('  ' + ' a'.repeat(500) + '\n').repeat(1000)}`);
  assert.ok(performance.now() - t < 500, 'früher 4,7 s für eine Zeile mit 2000 Leerzeichen');
});

// ---------- log throttle ----------
// Audit run 12 round 2, s12d2-4: log lines that an outsider can trigger with every request appear once per kind and minute,
// the following line names the number of skipped ones. Counter-check: without the throttle the gateway writes 300 lines for 300 blocked logins.

test('App: je Art eine Zeile je Minute, danach die Zahl der übergangenen', () => {
  let t = 1000;
  const throttle = createLineThrottle({ everyMs: 60000, now: () => t });
  assert.equal(throttle('a'), 0);
  for (let i = 0; i < 299; i++) assert.equal(throttle('a'), null);
  assert.equal(throttle('b'), 0, 'andere Art zählt für sich');
  t += 59999;
  assert.equal(throttle('a'), null, 'Fenster läuft noch');
  t += 1;
  assert.equal(throttle('a'), 300, 'nächste Zeile nennt 299 + 1 übergangene');
  assert.equal(throttle('a'), null);
});

test('Pforte: gesperrte Anmeldungen, Einladungen und Ablehnungen ohne HTTPS stehen je Art einmal je Minute im Protokoll', () => {
  let t = Date.UTC(2026, 11, 15, 12, 0, 0);
  /** @type {string[]} */ const lines = [];
  /** @type {unknown[]} */ const stored = [];
  const log = createLog({ write: (z) => lines.push(z), nowMs: () => t, sink: (kind) => stored.push(kind) });
  for (let i = 0; i < 300; i++) log('login_blocked', { address: '203.0.113.7' });
  for (let i = 0; i < 20; i++) log('invitation_blocked', { address: '203.0.113.7' });
  for (let i = 0; i < 20; i++) log('unencrypted_rejected', { address: '203.0.113.7', path: '/api/auth/login' });
  assert.equal(lines.length, 3);
  assert.equal(stored.length, 340, 'die Ablage in der Datenbank sieht weiter jedes Ereignis (sie hat eine eigene Grenze)');
  t += 61000;
  log('login_blocked', { address: '203.0.113.7' });
  assert.equal(lines.length, 4);
  assert.match(lines[3], /login_blocked address=203\.0\.113\.0 more=299/);
});

test('Pforte: andere Ereignisse werden nicht gedrosselt', () => {
  /** @type {string[]} */ const lines = [];
  const log = createLog({ write: (z) => lines.push(z), nowMs: () => 1 });
  for (let i = 0; i < 5; i++) log('login_failed', { address: '203.0.113.7' });
  assert.equal(lines.length, 5);
});

// ---------- error text log ----------
// Background errors reach the log through errorText (lib/util/util.js): program errors with file and line.
// Checks that no console.* call in lib/ logs only e.message any more (printer integrations excluded - according to the code rules
// they only get readability changes).

const LIB = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..', 'layerholm', 'lib');

/**
 * All .js files under lib/ without printer-adapters.
 * @param {string} dir
 * @returns {string[]}
 */
const files = (dir) => fs.readdirSync(dir, { withFileTypes: true }).flatMap((d) => {
  const p = path.join(dir, d.name);
  if (d.isDirectory()) return d.name === 'printer-adapters' ? [] : files(p);
  return d.name.endsWith('.js') ? [p] : [];
});

test('kein console.*(… e.message) mehr in lib/', () => {
  const hit = files(LIB).flatMap((f) => fs.readFileSync(f, 'utf8').split('\n')
    .map((l, i) => (/console\.(error|warn|log)\(.*\b(e|err|error)\.message\b/.test(l) ? `${path.relative(LIB, f)}:${i + 1}` : null)).filter(Boolean));
  assert.deepEqual(hit, []);
});

test('errorText: Programmfehler mit Fundstelle, erwartbare Fehler kurz', () => {
  let type;
  try { /** @type {any} */ (undefined).x(); } catch (e) { type = e; }
  assert.match(errorText(type), /TypeError[\s\S]*core-helpers\.test\.mjs/);
  assert.equal(errorText(new Error('Drucker nicht erreichbar')), 'Drucker nicht erreichbar');
});

test('errorText: „fetch failed“ (Netz nicht erreichbar) ist kein Programmfehler – Grund statt Stacktrace', async () => {
  // a port of this machine that was just released is closed: real response from fetch, no imitation
  const srv = net.createServer();
  await new Promise((ok) => srv.listen(0, '127.0.0.1', ok));
  const { port } = /** @type {net.AddressInfo} */ (srv.address());
  await new Promise((ok) => srv.close(ok));
  const error = await fetch(`http://127.0.0.1:${port}/hms-off`).then(() => null, (e) => e);
  assert.ok(error instanceof TypeError, 'fetch wirft einen TypeError');
  const text = errorText(error);
  assert.doesNotMatch(text, /TypeError|\n\s+at /, `kein Stacktrace im Protokoll: ${text}`);
  assert.match(text, /^fetch failed \(ECONNREFUSED\)$/);
  // a real program error of the same kind keeps its stack trace
  assert.match(errorText(new TypeError('anderer Fehler')), /TypeError[\s\S]*\n\s+at /);
});
