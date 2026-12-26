// german-all: allow legacy names (this test uses old names as test data: aliases, old stored words and the way back)
// Corrections after test run 12, pass 2 (rueck2): way back and set-aside copies.
// k12d2-1 guests deleted after the update stay deleted after the way back (delete list applied before the swap),
// f12d2-5 way back closes the transition (.pending/.names gone), a12bd2-2 a symlink at the temp file is never followed,
// a12bd2-3 message names sessions/API keys/passwords, bt12d2-3 rights of the set-aside copy, k12d2-5 set-aside tables expire after 90 days.
// Counter-check: with the state before the changes these tests are red (see report l12-rueck2-bericht.md).
// Run: node --test tests/unit/names-rollback-fix2.test.mjs
import { localDay } from '../local-day.mjs';
import test from 'node:test';
import { OLD_MARK } from '../legacy/german-data.mjs';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { namesMigrate, namesAsideExpire, namesAsideList } from '../../layerholm/lib/db/names-migration.js';
import { beforeUpdateTryEncrypted } from '../../layerholm/lib/core/package-info.js';
import { rollbackRun, rollbackPlan, rollbackWarning } from '../../layerholm/lib/db/names-rollback.js';
import { createDeleteList } from '../../layerholm/lib/db/delete-list.js';
import { guestDataRemove } from '../../layerholm/lib/guests/guest-data.js';
import { beforeOld } from '../../layerholm/lib/core/package-names.js';
import { tempDir } from '../../tools/temp-run.mjs';

const FIXTURE = path.join(import.meta.dirname, '..', 'fixtures', 'old-state', 'names-old.db');
const GUEST = 900;

/** No log output in the test. @returns {void} */
function quiet() { /* nothing */ }

/**
 * Data folder after the update: old-names fixture plus a guest with a wish, copy before the update, migrated.
 * @returns {Promise<{ dataDir: string, previousDir: string, live: string }>}
 */
async function afterUpdate() {
  const dataDir = tempDir('lh-rb2-');
  const previousDir = tempDir('lh-rb2-prev-');
  const live = path.join(dataDir, 'layerholm.db');
  fs.copyFileSync(FIXTURE, live);
  const db = new DatabaseSync(live);
  db.exec(`INSERT INTO users (id, name, pass, role) VALUES (${GUEST}, 'Karla Probe', 'x', 'gast')`);
  db.exec(`INSERT INTO pforte_gaeste (user_id, einladung_bis, angelegt_am) VALUES (${GUEST}, 0, 'x')`);
  db.exec(`INSERT INTO wishes (user_id, user_name, title, created_at, updated_at) VALUES (${GUEST}, 'Karla Probe', 'Vase', 'x', 'x')`);
  db.exec(`INSERT INTO sessions (token, user_id, created_at, last_seen) VALUES ('tok-alt', ${GUEST}, 'x', 'x')`);
  assert.ok(await beforeUpdateTryEncrypted(db, path.join(dataDir, 'backups'), () => '2026-12-15', 'V-alt', { names: true }));
  namesMigrate(db);
  db.close();
  return { dataDir, previousDir, live };
}

/**
 * The guest is deleted in the new version the way the app does it: delete list entry, wish data, account, gateway row.
 * @param {string} dataDir data folder
 * @param {string} live live database
 * @returns {void}
 */
function guestDelete(dataDir, live) {
  const db = /** @type {any} */ (new DatabaseSync(live));
  const list = createDeleteList({ db, DATA_DIR: dataDir, transaction: (fn) => fn(), deleteGuestData: (id) => guestDataRemove(db, dataDir, id) });
  list.rememberGuest(GUEST, 'Karla Probe');
  guestDataRemove(db, dataDir, GUEST);
  db.prepare('DELETE FROM sessions WHERE user_id = ?').run(GUEST);
  db.prepare('DELETE FROM users WHERE id = ?').run(GUEST);
  db.prepare('DELETE FROM gateway_guests WHERE user_id = ?').run(GUEST);
  db.close();
}

/**
 * Count of rows for a query.
 * @param {string} file database file
 * @param {string} sql SELECT COUNT(*) AS n ...
 * @returns {number}
 */
function count(file, sql) {
  const db = new DatabaseSync(file, { readOnly: true });
  try { return Number(db.prepare(sql).get().n); } finally { db.close(); }
}

test('k12d2-1: Gast, der nach dem Update gelöscht wurde, bleibt nach dem Rückweg gelöscht (Konto, Wünsche, Pforten-Zeile)', async () => {
  const { dataDir, previousDir, live } = await afterUpdate();
  guestDelete(dataDir, live);
  assert.equal(count(live, `SELECT COUNT(*) AS n FROM users WHERE id = ${GUEST}`), 0, 'in der neuen Fassung ist er weg');
  const copy = path.join(dataDir, 'backups', fs.readdirSync(path.join(dataDir, 'backups')).find((f) => /^before-update-.*\.db$/.test(f)));
  assert.equal(count(copy, `SELECT COUNT(*) AS n FROM users WHERE id = ${GUEST}`), 1, 'Gegenprobe: die Kopie vor dem Update hat ihn noch');
  /** @type {string[]} */
  const lines = [];
  await rollbackRun({ dataDir, previousDir, log: (l) => lines.push(l) });
  assert.equal(count(live, `SELECT COUNT(*) AS n FROM users WHERE id = ${GUEST}`), 0, 'Konto bleibt gelöscht');
  assert.equal(count(live, `SELECT COUNT(*) AS n FROM wishes WHERE user_id = ${GUEST}`), 0, 'Wünsche bleiben gelöscht');
  assert.equal(count(live, `SELECT COUNT(*) AS n FROM sessions WHERE user_id = ${GUEST}`), 0, 'Sitzungen bleiben gelöscht');
  assert.equal(count(live, `SELECT COUNT(*) AS n FROM pforte_gaeste WHERE user_id = ${GUEST}`), 0, 'Pforten-Zeile (alter Name) bleibt gelöscht');
  assert.equal(count(live, 'SELECT COUNT(*) AS n FROM users'), 1, 'andere Konten unberührt');
  assert.equal(count(live, 'SELECT COUNT(*) AS n FROM pforte_gaeste'), 1, 'andere Pforten-Zeilen unberührt');
  assert.match(lines.join('\n'), /Löschliste: 1 seit dem Update gelöschte/);
});

test('k12d2-1: unlesbare Löschliste: der Rückweg ändert nichts', async () => {
  const { dataDir, previousDir, live } = await afterUpdate();
  guestDelete(dataDir, live);
  fs.writeFileSync(path.join(dataDir, 'delete-list.json'), '{kaputt');
  fs.rmSync(path.join(dataDir, 'delete-list.before.json'), { force: true });
  fs.rmSync(path.join(dataDir, 'delete-list.log'), { force: true });
  fs.writeFileSync(path.join(dataDir, 'delete-list.before.json'), '{auch kaputt');
  const before = fs.readFileSync(live);
  await assert.rejects(rollbackRun({ dataDir, previousDir, log: quiet }), /Löschliste/);
  assert.ok(before.equals(fs.readFileSync(live)), 'Datenbank unverändert');
  assert.deepEqual(fs.readdirSync(path.join(dataDir, 'backups')).filter((f) => /rueckweg/.test(f)), [], 'nichts beiseitegelegt');
});

test('f12d2-5: der Rückweg schließt den Übergang ab (.pending und .names der Kopie fallen weg)', async () => {
  const { dataDir, previousDir } = await afterUpdate();
  const backups = path.join(dataDir, 'backups');
  const copy = fs.readdirSync(backups).find((f) => /^before-update-.*\.db$/.test(f));
  assert.ok(fs.existsSync(path.join(backups, `${copy}.pending`)) && fs.existsSync(path.join(backups, `${copy}.names`)), 'Gegenprobe: vorher beide da');
  // a copy of an earlier version carries the old markers: they fall away too
  for (const end of Object.values(OLD_MARK)) fs.writeFileSync(path.join(backups, `${copy}${end}`), '{}');
  await rollbackRun({ dataDir, previousDir, log: quiet });
  for (const end of ['.pending', '.names', ...Object.values(OLD_MARK)]) assert.equal(fs.existsSync(path.join(backups, `${copy}${end}`)), false, end);
  assert.ok(fs.existsSync(path.join(backups, beforeOld(copy))), 'die Kopie selbst bleibt bis zur Frist, mit dem Namen der vorigen Fassung');
});

test('a12bd2-2: ein Link an der Zwischendatei wird nicht verfolgt', async (t) => {
  const { dataDir, previousDir } = await afterUpdate();
  const victim = path.join(dataDir, 'fremd.txt');
  fs.writeFileSync(victim, 'unberührt');
  try { fs.symlinkSync(victim, path.join(dataDir, 'layerholm.db.rollback.tmp')); } catch { t.skip('Links nicht erlaubt'); return; }
  await rollbackRun({ dataDir, previousDir, log: quiet });
  assert.equal(fs.readFileSync(victim, 'utf8'), 'unberührt', 'die Zieldatei des Links bleibt, wie sie war');
  assert.equal(fs.existsSync(path.join(dataDir, 'layerholm.db.rollback.tmp')), false);
  assert.equal(rollbackPlan({ dataDir, previousDir }).needed, false, 'Rückweg ist durchgelaufen');
});

const NO_UNIX = { skip: process.platform === 'win32' && 'keine Unix-Rechte' };
test('bt12d2-3: die beiseitegelegte Kopie hat Rechte 0640, Besitzer und Gruppe wie der Ordner backups', NO_UNIX, async () => {
  const { dataDir, previousDir } = await afterUpdate();
  const r = await rollbackRun({ dataDir, previousDir, log: quiet });
  const st = fs.statSync(/** @type {string} */ (r.asideFile)), dir = fs.statSync(path.join(dataDir, 'backups'));
  assert.equal(st.mode & 0o777, 0o640);
  assert.deepEqual([st.uid, st.gid], [dir.uid, dir.gid]);
});

test('a12bd2-3: Warnung und Ausgabe nennen Sitzungen, API-Schlüssel und Passwörter', async () => {
  const { dataDir, previousDir } = await afterUpdate();
  const plan = rollbackPlan({ dataDir, previousDir });
  assert.match(rollbackWarning(plan), /Sitzungen, API-Schlüssel und Passwörter/);
  /** @type {string[]} */
  const lines = [];
  await rollbackRun({ dataDir, previousDir, log: (l) => lines.push(l) });
  assert.match(lines.join('\n'), /Zugänge: Sitzungen, API-Schlüssel und Passwörter/);
});

/**
 * Day JJJJ-MM-TT, some days ago.
 * @param {number} ago days
 * @returns {string}
 */
function day(ago) { return localDay(-ago); }

/**
 * Database with one set-aside table (old table with its own rows next to the new one), dated `at`.
 * @param {string} at day JJJJ-MM-TT
 * @returns {{ db: any, to: string }}
 */
function withAside(at) {
  const file = path.join(tempDir('lh-aside-'), 'layerholm.db');
  fs.copyFileSync(FIXTURE, file);
  const db = new DatabaseSync(file);
  namesMigrate(db);
  db.exec("CREATE TABLE pforte_loesch_wartend (ext_id INTEGER, name TEXT); INSERT INTO pforte_loesch_wartend VALUES (2, 'Klara Klarname')");
  const [entry] = namesMigrate(db).aside; // the old version ran on migrated data: both tables exist, the old one has its own rows
  assert.ok(entry, 'Tabelle wurde beiseitegelegt');
  const to = `pforte_loesch_wartend_aside_${at.replace(/-/g, '')}`;
  db.exec(`ALTER TABLE "${entry.to}" RENAME TO "${to}"`);
  db.prepare("UPDATE settings SET value = ? WHERE key = 'names_aside'").run(JSON.stringify([{ ...entry, to, at }]));
  return { db, to };
}

test('k12d2-5: beiseitegelegte Tabellen werden nach 90 Tagen gelöscht, vorher nicht', () => {
  const young = withAside(day(89));
  assert.deepEqual(namesAsideExpire(young.db), [], 'nach 89 Tagen bleibt sie');
  assert.equal(namesAsideList(young.db).length, 1);
  const old = withAside(day(91));
  assert.deepEqual(namesAsideExpire(old.db), [old.to], 'nach 91 Tagen ist sie weg');
  assert.equal(namesAsideList(old.db).length, 0);
  assert.equal(old.db.prepare("SELECT COUNT(*) AS n FROM settings WHERE key = 'names_aside'").get().n, 0, 'Hinweis in den Einstellungen entfällt');
  assert.equal(old.db.prepare("SELECT COUNT(*) AS n FROM sqlite_master WHERE name = 'gateway_delete_pending'").get().n, 1, 'neue Tabelle unberührt');
  assert.deepEqual(namesAsideExpire(old.db), [], 'zweiter Lauf: nichts mehr');
});

test('k12d2-5: die Frist gilt auch, wenn die Einstellung fehlt (Name der Tabelle trägt das Datum)', () => {
  const old = withAside(day(100));
  old.db.exec("DELETE FROM settings WHERE key = 'names_aside'");
  assert.deepEqual(namesAsideExpire(old.db), [old.to]);
});

test('k12d2-5: fremde Tabellen mit „_aside_“ im Namen bleiben unberührt', () => {
  const { db } = withAside('2020-01-01');
  db.exec('CREATE TABLE meine_aside_20200101 (x INTEGER)');
  namesAsideExpire(db);
  assert.equal(db.prepare("SELECT COUNT(*) AS n FROM sqlite_master WHERE name = 'meine_aside_20200101'").get().n, 1);
});
