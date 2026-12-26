// german-all: allow legacy names (this test uses old names as test data: aliases, old stored names and the way back)
// Way back to the old names in database and files

import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { namesMigrate, NAMES_VERSION, TABLE_RENAMES } from '../../layerholm/lib/db/names-migration.js';
import { beforeUpdateTryEncrypted, keyOutDatabase } from '../../layerholm/lib/core/package-info.js';
import { keyCreate, isEncrypted } from '../../layerholm/lib/auth/encryption.js';
import { rollbackRun, rollbackPlan, main, copyFind, copyNoLink } from '../../layerholm/lib/db/names-rollback.js';
import { tempDir } from '../../tools/temp-run.mjs';
import { markRead, NAMES_MARK } from '../../layerholm/lib/db/names-before.js';
import { stepsBack } from '../../layerholm/lib/db/names-steps.js';
import { valuesRename, valuesMigrationNeeded } from '../../layerholm/lib/db/values-migration.js';
import { legacySteps } from '../../layerholm/shared/legacy-files.js';
import { p2FilesBack } from '../../layerholm/lib/db/names-p2-step.js';
import { capsuleDecrypt, capsuleEncrypt } from '../../layerholm/lib/gateway/gateway-client.js';

// ---------- names rollback ----------
// Way back (bt12-1, bt12-3, bt12-7 database part, f12-2, a12b-2): The way back restores the state from before the update, restores the old folder names,
// sets the running database aside encrypted and keeps the encryption of the backups. With a wrong or missing password
// it changes nothing. Control check: without the way back (program swap only) the database carries the new names and user_version 1 (test "Gegenprobe").

const FIXTURE = path.join(import.meta.dirname, '..', 'fixtures', 'old-state', 'names-old.db');
const PASSWORD = 'ein-langes-Testpasswort';

/** Discard the log line. @returns {void} */
function quiet() { /* no log in the test */ }

/**
 * Data folder in the state after the update: fixture (old) → copy before the switch → migrated, folder renamed, new row.
 * @param {{ encrypted: boolean }} opt Encryption of the backups on
 * @returns {Promise<{ dataDir: string, previousDir: string, live: string }>}
 */
async function afterUpdate({ encrypted }) {
  const dataDir = tempDir('lh-rb-');
  const previousDir = tempDir('lh-rb-prev-');
  const live = path.join(dataDir, 'layerholm.db');
  fs.copyFileSync(FIXTURE, live);
  const db = new DatabaseSync(live);
  if (encrypted) {
    const value = JSON.stringify({ an: true, schluessel: await keyCreate(PASSWORD) });
    db.prepare('INSERT OR REPLACE INTO settings (key, value) VALUES (?, ?)').run('sicherung_verschluesselung', value);
  }
  assert.ok(await beforeUpdateTryEncrypted(db, path.join(dataDir, 'backups'), () => '2026-12-15', 'V-alt', { names: true }));
  namesMigrate(db);
  db.exec("INSERT INTO invoice_numbers_issued (no, issued_at) VALUES ('NEU-1', '2026-12-16')");
  db.close();
  for (const d of ['printfiles', 'purchase-receipts']) { fs.mkdirSync(path.join(dataDir, d)); fs.writeFileSync(path.join(dataDir, d, 'probe.txt'), d); }
  return { dataDir, previousDir, live };
}

/**
 * Tables and settings of the database.
 * @param {string} file database file
 * @returns {{ tables: Set<string>, version: number, rows: Record<string, number>, settings: Map<string, string> }}
 */
function snapshot(file) {
  const db = new DatabaseSync(file, { readOnly: true });
  try {
    const tables = new Set();
    for (const r of db.prepare("SELECT name FROM sqlite_master WHERE type = 'table'").all()) tables.add(String(r.name));
    const settings = new Map();
    for (const r of db.prepare('SELECT key, value FROM settings').all()) settings.set(String(r.key), String(r.value));
    return { tables, version: Number(db.prepare('PRAGMA user_version').get().user_version), rows: rowCounts(db, tables), settings };
  } finally { db.close(); }
}

/**
 * Rows per renamed table (old and new name, as far as present).
 * @param {DatabaseSync} db database
 * @param {Set<string>} tables existing tables
 * @returns {Record<string, number>}
 */
function rowCounts(db, tables) {
  /** @type {Record<string, number>} */
  const rows = {};
  for (const t of [...Object.keys(TABLE_RENAMES), ...Object.values(TABLE_RENAMES)]) {
    if (tables.has(t)) rows[t] = Number(db.prepare(`SELECT COUNT(*) AS n FROM "${t}"`).get().n);
  }
  return rows;
}

test('Rückweg ohne Verschlüsselung: alter Stand, alte Ordner, laufender Stand beiseite', async () => {
  const { dataDir, previousDir, live } = await afterUpdate({ encrypted: false });
  const orig = snapshot(FIXTURE);
  const control = snapshot(live);
  assert.equal(control.version, NAMES_VERSION, 'Gegenprobe: ohne Rückweg trägt die Datenbank die neuen Namen');
  assert.ok(!control.tables.has('pforte_gaeste') && control.tables.has('gateway_guests'));
  const r = await rollbackRun({ dataDir, previousDir, log: quiet });
  assert.equal(r.done, true);
  const now = snapshot(live);
  assert.equal(now.version, 0);
  // f12d3-2: a number issued after the update stays blocked (receipts are carried over), everything else is as before the update
  assert.deepEqual({ ...now.rows, rechnungsnummern_vergeben: now.rows.rechnungsnummern_vergeben - 1 }, orig.rows,
    'alle Zeilen wie vor dem Update, unter den alten Namen (Pforten-Gäste …); die nach dem Update vergebene Rechnungsnummer bleibt gesperrt');
  assert.ok(now.tables.has('pforte_gaeste') && !now.tables.has('gateway_guests'));
  assert.ok(now.settings.has('gast_kunden') && !now.settings.has('guest_customers'), 'alte Einstellungsschlüssel');
  assert.ok(fs.existsSync(path.join(dataDir, 'druckdateien', 'probe.txt')) && fs.existsSync(path.join(dataDir, 'kaufbelege', 'probe.txt')), 'Ordner zurückbenannt');
  const aside = fs.readdirSync(path.join(dataDir, 'backups')).find((f) => /^vorher-rueckweg-/.test(f));
  assert.ok(aside, 'laufender Stand liegt beiseite');
  assert.equal(snapshot(path.join(dataDir, 'backups', aside)).rows.invoice_numbers_issued, 2, 'beiseite liegt der Stand mit der neuen Zeile');
  assert.equal(fs.existsSync(`${live}.rollback.tmp`), false);
});

test('Rückweg mit Verschlüsselung: bleibt an, Beiseite-Stand verschlüsselt, ohne Passwort nichts geändert', async () => {
  const { dataDir, previousDir, live } = await afterUpdate({ encrypted: true });
  const copy = fs.readdirSync(path.join(dataDir, 'backups')).find((f) => /^before-update-.*\.db$/.test(f));
  assert.ok(isEncrypted(path.join(dataDir, 'backups', copy)), 'Kopie vor dem Umstieg ist verschlüsselt');
  const before = fs.readFileSync(live);
  await assert.rejects(rollbackRun({ dataDir, previousDir, log: quiet }), /verschlüsselt/);
  await assert.rejects(rollbackRun({ dataDir, previousDir, secret: 'falsches-Passwort-123', log: quiet }), /passt nicht/);
  assert.ok(before.equals(fs.readFileSync(live)), 'Datenbank unverändert');
  assert.deepEqual(fs.readdirSync(path.join(dataDir, 'backups')).filter((f) => /rueckweg|rollback/.test(f)), [], 'nichts beiseitegelegt');
  assert.ok(fs.existsSync(path.join(dataDir, 'printfiles')), 'Ordner unverändert');
  assert.equal((await rollbackRun({ dataDir, previousDir, secret: PASSWORD, log: quiet })).done, true);
  const now = snapshot(live);
  const value = JSON.parse(now.settings.get('sicherung_verschluesselung') ?? 'null');
  assert.equal(value?.an, true, 'Verschlüsselung der Sicherungen bleibt an (bt12-1)');
  const db = new DatabaseSync(live, { readOnly: true });
  assert.ok(keyOutDatabase(db), 'die vorige Fassung findet den Schlüssel unter dem alten Namen');
  db.close();
  const aside = fs.readdirSync(path.join(dataDir, 'backups')).find((f) => /^vorher-rueckweg-/.test(f));
  assert.ok(isEncrypted(path.join(dataDir, 'backups', aside)), 'laufender Stand beiseite ist verschlüsselt');
});

test('vorige Fassung kennt die Namen, keine Datenbank oder alte Namen: nichts zu tun; ohne Kopie: Fehler', async () => {
  const { dataDir, previousDir } = await afterUpdate({ encrypted: false });
  const knows = tempDir('lh-rb-knows-');
  fs.mkdirSync(path.join(knows, 'lib', 'db'), { recursive: true });
  fs.writeFileSync(path.join(knows, 'lib', 'db', 'names-migration.js'), `export const NAMES_VERSION = ${NAMES_VERSION};\n`);
  assert.equal((await rollbackRun({ dataDir, previousDir: knows })).done, false);
  assert.equal(await main(['--data', dataDir, '--previous', knows, '--check']), 3);
  for (const f of fs.readdirSync(path.join(dataDir, 'backups'))) if (/\.names$/.test(f)) fs.rmSync(path.join(dataDir, 'backups', f));
  assert.equal(rollbackPlan({ dataDir, previousDir }).copy, null);
  await assert.rejects(rollbackRun({ dataDir, previousDir }), /Kopie fehlt/);
  assert.equal(await main(['--data', dataDir, '--previous', previousDir, '--yes']), 4);
});

test('Befehlszeile: ohne --yes ändert sie nichts, --check meldet 0, mit --yes läuft der Rückweg', async () => {
  const { dataDir, previousDir, live } = await afterUpdate({ encrypted: false });
  const before = fs.readFileSync(live);
  assert.equal(await main(['--data', dataDir, '--previous', previousDir]), 2);
  assert.equal(await main(['--data', dataDir, '--previous', previousDir, '--check']), 0);
  assert.ok(before.equals(fs.readFileSync(live)));
  assert.equal(await main(['--data', dataDir, '--previous', previousDir, '--yes']), 0);
  assert.equal(snapshot(live).version, 0);
  assert.equal(await main(['--data', dataDir, '--previous', previousDir, '--yes']), 0, 'zweiter Aufruf: nichts mehr nötig');
});

// ---------- names rollback sicher2 ----------
// 'sicher2-F7': the way back (runs as root) takes only a real copy from before the update: regular files (no links), name before-update-….db,
// strict marker file, real Layerholm database. A planted link or a foreign marker file is rejected.
// Control check: before the change copyFind took everything ending in .db.namen and rollbackRun restored any SQLite file with old names.

/**
 * Data folder after the update (copy before the update with marker file, database migrated).
 * @returns {Promise<{ dataDir: string, previousDir: string, backups: string, copy: string }>}
 */
async function afterUpdateSicher2() {
  const dataDir = tempDir('lh-s2f7-');
  const previousDir = tempDir('lh-s2f7-prev-');
  const live = path.join(dataDir, 'layerholm.db');
  fs.copyFileSync(FIXTURE, live);
  const db = new DatabaseSync(live);
  assert.ok(await beforeUpdateTryEncrypted(db, path.join(dataDir, 'backups'), () => '2026-12-18', 'V-alt', { names: true }));
  namesMigrate(db);
  db.close();
  const backups = path.join(dataDir, 'backups');
  return { dataDir, previousDir, backups, copy: path.join(backups, fs.readdirSync(backups).find((f) => /^before-update-.*\.db$/.test(f)) || '') };
}
/** Create a link; if the system cannot (Windows without permission), the function reports false. @param {string} target @param {string} link @returns {boolean} */
function link(target, link) {
  try { fs.symlinkSync(target, link); return true; } catch { return false; /* Windows without permission for links */ }
}
/** No output in the test. @returns {void} */
function quietSicher2() { /* nothing */ }

test('F7: die echte Kopie wird gefunden (Gegenprobe), eine Merkdatei mit fremdem Inhalt nicht', async () => {
  const { backups, copy } = await afterUpdateSicher2();
  assert.equal(copyFind(backups)?.file, copy);
  const mark = `${copy}${NAMES_MARK}`, good = fs.readFileSync(mark, 'utf8');
  const at = '2026-12-18T10:00:00.000Z';
  const bad1 = '{"kind":"names","savedAt":"gestern","fromVersion":"a","toVersion":"b"}';
  const bad2 = `{"kind":"names","savedAt":"${at}","fromVersion":"../../etc/x\u0000","toVersion":"b"}`;
  const bad3 = `{"kind":"names","savedAt":"${at}","fromVersion":{"a":1},"toVersion":"b"}`;
  const bad4 = `{"kind":"names","savedAt":"${at}","fromVersion":"${'x'.repeat(5000)}","toVersion":"b"}`;
  for (const bad of [bad1, bad2, bad3, bad4]) {
    fs.writeFileSync(mark, bad);
    assert.equal(markRead(copy), null, bad.slice(0, 60));
    assert.equal(copyFind(backups), null);
  }
  fs.writeFileSync(mark, good);
  assert.ok(copyFind(backups), 'Gegenprobe: die echte Merkdatei gilt wieder');
});

test('F7: Kopie oder Merkdatei als Link zählen nicht', async (t) => {
  const { dataDir, backups, copy } = await afterUpdateSicher2();
  const other = path.join(dataDir, 'fremd.db');
  fs.renameSync(copy, other);
  if (!link(other, copy)) { t.skip('Links nicht möglich'); return; }
  assert.equal(copyFind(backups), null, 'Kopie ist ein Link');
  fs.rmSync(copy); fs.renameSync(other, copy);
  assert.ok(copyFind(backups), 'Gegenprobe: wieder echt');
  const mark = `${copy}${NAMES_MARK}`, real = path.join(dataDir, 'merk.json');
  fs.renameSync(mark, real); link(real, mark);
  assert.equal(copyFind(backups), null, 'Merkdatei ist ein Link');
});

test('F7: Merkdatei zu einer Datei mit fremdem Namen zählt nicht, der Ordner backups als Link auch nicht', async (t) => {
  const { dataDir, backups, copy } = await afterUpdateSicher2();
  fs.copyFileSync(copy, path.join(backups, 'beliebig.db'));
  fs.copyFileSync(`${copy}${NAMES_MARK}`, path.join(backups, `beliebig.db${NAMES_MARK}`));
  fs.rmSync(`${copy}${NAMES_MARK}`);
  assert.equal(copyFind(backups), null, 'nur before-update-….db gilt');
  fs.copyFileSync(path.join(backups, `beliebig.db${NAMES_MARK}`), `${copy}${NAMES_MARK}`);
  assert.ok(copyFind(backups), 'Gegenprobe');
  const moved = `${backups}-echt`;
  fs.renameSync(backups, moved);
  if (!link(moved, backups)) { t.skip('Links nicht möglich'); return; }
  assert.equal(copyFind(backups), null, 'backups ist ein Link');
  assert.ok(dataDir);
});

test('F7: eine Kopie, die keine Layerholm-Datenbank ist, wird nicht eingespielt, die laufende Datenbank bleibt', async () => {
  const { dataDir, previousDir, copy } = await afterUpdateSicher2();
  const foreign = new DatabaseSync(copy.replace(/\.db$/, '.x.db'));
  foreign.exec('CREATE TABLE zufall (a INTEGER)'); foreign.close();
  fs.copyFileSync(copy.replace(/\.db$/, '.x.db'), copy);
  const before = fs.readFileSync(path.join(dataDir, 'layerholm.db'));
  await assert.rejects(() => rollbackRun({ dataDir, previousDir, log: quietSicher2 }), /keine Layerholm-Datenbank/);
  assert.ok(before.equals(fs.readFileSync(path.join(dataDir, 'layerholm.db'))), 'laufende Datenbank unverändert');
  fs.writeFileSync(copy, 'kein SQLite, nur Text');
  await assert.rejects(() => rollbackRun({ dataDir, previousDir, log: quietSicher2 }), /keine Layerholm-Datenbank|beschädigt|nicht/);
});

test('F7: copyNoLink kopiert eine echte Datei und weist einen Link ab, auch wenn er erst nach der Prüfung gesetzt wird', (t) => {
  const dir = tempDir('lh-s2f7-nl-');
  const real = path.join(dir, 'echt.db'), lnk = path.join(dir, 'link.db'), out = path.join(dir, 'aus.db');
  fs.writeFileSync(real, 'Inhalt');
  copyNoLink(real, out);
  assert.equal(fs.readFileSync(out, 'utf8'), 'Inhalt', 'echte Datei wird kopiert');
  if (!link(real, lnk)) { t.skip('Links nicht möglich'); return; }
  assert.throws(() => copyNoLink(lnk, path.join(dir, 'aus2.db')), /gewöhnliche Datei/, 'Link vor der Prüfung');
  if (!fs.constants.O_NOFOLLOW) { t.skip('kein O_NOFOLLOW (Windows): der Wettlauf ist dort nicht schließbar'); return; }
  // Race: lstat reports "regular file" as if the link had been set only afterwards. Only O_NOFOLLOW catches it.
  const real_lstat = fs.lstatSync;
  fs.lstatSync = /** @type {any} */ ((/** @type {string} */ p, /** @type {any} */ o) => real_lstat(p === lnk ? real : p, o));
  try { assert.throws(() => copyNoLink(lnk, path.join(dir, 'aus3.db')), /gewöhnliche Datei/, 'Link nach der Prüfung'); } finally { fs.lstatSync = real_lstat; }
  assert.ok(!fs.existsSync(path.join(dir, 'aus3.db')), 'nichts geschrieben');
});

// ---------- names p2 rollback ----------
// Step p2 (NAMES_VERSION 14): stored forms of the gateway part. A real old database (tests/fixtures/old-state/names-old.db) is moved forward and back:
// settings keys, the JSON counters of the deletion log and queue, the rebuild report, wishes.gateway_sent, the prefix of a rejected image, the protection level,
// the file states, the column wish_messages.art -> kind. Counter-checks are named in each test.

const LEGACY = path.join(import.meta.dirname, '..', '..', 'layerholm', 'legacy');
const REPORT = '{"zeit":1,"konten":{"angelegt":2,"vorhanden":1},"abweichungen":["x"],"frei":5}';
const SENT = '{"stand":"accepted","rev":2,"teile_fertig":1}';
const CATALOG = '{"fragen":[{"id":"q","text":"T","antworten":[{"id":"a","punkte":{"PLA":1},"ausschluss":[],"rueckfrage":false}]}]}';

/**
 * The real old database with the stored forms of the gateway part filled in (old names, old words).
 * @returns {DatabaseSync}
 */
function oldState() {
  const file = path.join(tempDir('lh-p2-'), 'layerholm.db');
  fs.copyFileSync(FIXTURE, file);
  const db = new DatabaseSync(file);
  db.exec('ALTER TABLE wishes ADD COLUMN pforte_gesendet TEXT; ALTER TABLE wishes ADD COLUMN foto_fertig_gesendet TEXT; ALTER TABLE wish_messages ADD COLUMN art TEXT');
  db.exec('CREATE TABLE pforte_dateien (datei_id TEXT PRIMARY KEY, ergebnis TEXT)');
  db.prepare("UPDATE wishes SET pforte_gesendet = ?, foto_fertig_gesendet = 'abgelehnt:abc', file_state = 'sauber'").run(SENT);
  db.exec("INSERT INTO wish_messages (wish_id, von, text, created_at, art) VALUES (1, 'gast', 't', '2026-12-01', 'frage')");
  db.exec("INSERT INTO pforte_dateien (datei_id, ergebnis) VALUES ('f1', 'geprueft'), ('f2', 'abgelehnt'), ('f3', NULL)");
  db.prepare("UPDATE pforte_loeschprotokoll SET pforte = ?, app = ?").run('{"konten":1,"wuensche":2,"frei":9}', '{"konto":1,"sitzungen":2,"wuensche_geloescht":3}');
  db.prepare('UPDATE pforte_loesch_wartend SET zaehler = ?').run('{"konten":1}');
  db.prepare('UPDATE pforte_loeschung SET pforte_zaehler = ?').run('{"dateien":4}');
  const set = db.prepare('INSERT OR REPLACE INTO settings (key, value) VALUES (?, ?)');
  for (const [key, value] of [['pforte_neuaufbau_bericht', REPORT], ['pforte_katalog', CATALOG], ['pforte_absicherung', '"zwei_faktor"'], ['pforte_notfall', '1'],
    ['pforte_db_id', '"abc"']]) set.run(key, value);
  return db;
}

/**
 * One value of a setting, as stored text.
 * @param {DatabaseSync} db
 * @param {string} key
 * @returns {string|undefined}
 */
const setting = (db, key) => /** @type {any} */ (db.prepare('SELECT value FROM settings WHERE key = ?').get(key))?.value;

test('forward: the stored forms of the gateway part carry English words (Gegenprobe: an unmoved database keeps every German key)', () => {
  assert.ok(NAMES_VERSION >= legacySteps(LEGACY).packages.p2.step, 'NAMES_VERSION is at least the step of p2');
  const db = oldState();
  namesMigrate(db);
  assert.equal(setting(db, 'gateway_rebuild_report'), '{"time":1,"accounts":{"created":2,"existing":1},"deviations":["x"],"frei":5}', 'report keys, free key stays');
  assert.equal(setting(db, 'gateway_protection'), '"two_factor"');
  assert.equal(setting(db, 'gateway_emergency'), '1');
  assert.equal(setting(db, 'gateway_db_id'), '"abc"');
  assert.match(String(setting(db, 'gateway_catalog')), /"questions"/, 'the catalog keys are moved under the new setting key');
  assert.equal(setting(db, 'pforte_neuaufbau_bericht'), undefined, 'the old key is gone');
  const log = /** @type {any} */ (db.prepare('SELECT gateway, app FROM gateway_deletion_log').get());
  assert.equal(log.gateway, '{"accounts":1,"wishes":2,"frei":9}');
  assert.equal(log.app, '{"account":1,"sessions":2,"wishes_deleted":3}');
  assert.equal(/** @type {any} */ (db.prepare('SELECT counters FROM gateway_delete_pending').get()).counters, '{"accounts":1}');
  assert.equal(/** @type {any} */ (db.prepare('SELECT gateway_counter FROM gateway_deletion').get()).gateway_counter, '{"files":4}');
  const wish = /** @type {any} */ (db.prepare('SELECT gateway_sent, finished_photo_sent, file_state FROM wishes').get());
  assert.equal(wish.gateway_sent, '{"state":"accepted","rev":2,"parts_done":1}');
  assert.equal(wish.finished_photo_sent, 'rejected:abc');
  assert.equal(wish.file_state, 'clean');
  const message = /** @type {any} */ (db.prepare('SELECT sender, kind FROM wish_messages').get());
  assert.deepEqual({ ...message }, { sender: 'guest', kind: 'question' });
  assert.deepEqual(db.prepare('SELECT result FROM gateway_files ORDER BY file_id').all().map((r) => r.result), ['checked', 'rejected', null]);
  assert.equal(valuesMigrationNeeded(db), false, 'nothing is left to move');
});

test('rollback: the way back writes the German forms again, byte for byte (Gegenprobe: a version that knows step 14 keeps the English forms)', () => {
  const db = oldState();
  namesMigrate(db);
  valuesRename(db, undefined, true, NAMES_VERSION);
  stepsBack(db, NAMES_VERSION);
  assert.equal(setting(db, 'gateway_rebuild_report'), '{"time":1,"accounts":{"created":2,"existing":1},"deviations":["x"],"frei":5}', 'version 14 reads these: nothing moves back');
  valuesRename(db, undefined, true, 13);
  stepsBack(db, 13);
  assert.equal(setting(db, 'pforte_neuaufbau_bericht'), REPORT);
  assert.equal(setting(db, 'gateway_protection'), '"zwei_faktor"', 'version 13 knows gateway_protection: the key stays, the word goes back');
  assert.equal(setting(db, 'pforte_db_id'), '"abc"', 'the p2 key goes back');
  assert.equal(/** @type {any} */ (db.prepare('SELECT counters FROM gateway_delete_pending').get()).counters, '{"konten":1}');
  assert.equal(/** @type {any} */ (db.prepare('SELECT gateway, app FROM gateway_deletion_log').get()).app, '{"konto":1,"sitzungen":2,"wuensche_geloescht":3}');
  const wish = /** @type {any} */ (db.prepare('SELECT gateway_sent, finished_photo_sent, file_state FROM wishes').get());
  assert.deepEqual({ ...wish }, { gateway_sent: SENT, finished_photo_sent: 'abgelehnt:abc', file_state: 'sauber' });
  assert.equal(/** @type {any} */ (db.prepare('SELECT art FROM wish_messages').get()).art, 'question', 'the column is called art again, its word stays English (since step 2)');
  assert.deepEqual(db.prepare('SELECT result FROM gateway_files ORDER BY file_id').all().map((r) => r.result), ['geprueft', 'abgelehnt', null]);
});

test('rollback of the files: the capsule file and the rebuild reservation get the old form (Gegenprobe: a version that knows step 14 keeps them)', () => {
  const dir = tempDir('lh-p2-files-');
  const key = Buffer.alloc(32, 7);
  fs.writeFileSync(path.join(dir, 'gateway-capsule.key'), key.toString('hex'));
  const capsules = { 'acc-1': { ext_id: 3, name: 'Anna', capsule: capsuleEncrypt({ pass_hash: 'h', password_strong: true }, key) } };
  const reservation = { reason: 'moved', time: 5, accounts: { created: 1 } };
  fs.writeFileSync(path.join(dir, 'gateway-capsules.json'), JSON.stringify(capsules));
  fs.writeFileSync(path.join(dir, 'gateway-rebuild.pending'), JSON.stringify(reservation));
  assert.equal(p2FilesBack(dir, 14), 0, 'version 14 knows the new forms');
  assert.deepEqual(JSON.parse(fs.readFileSync(path.join(dir, 'gateway-capsules.json'), 'utf8')), capsules);
  assert.equal(p2FilesBack(dir, 13), 2);
  const back = JSON.parse(fs.readFileSync(path.join(dir, 'gateway-capsules.json'), 'utf8'));
  assert.equal(back['acc-1'].capsule, undefined, 'the field has the old name');
  assert.deepEqual(capsuleDecrypt(back['acc-1'].kapsel, key), { pass_hash: 'h', kennwort_stark: true }, 'the content carries the German wire keys');
  assert.deepEqual(JSON.parse(fs.readFileSync(path.join(dir, 'gateway-rebuild.pending'), 'utf8')), { grund: 'moved', zeit: 5, konten: { angelegt: 1 } });
  assert.equal(p2FilesBack(dir, 13), 0, 'a second run finds nothing to move');
});
