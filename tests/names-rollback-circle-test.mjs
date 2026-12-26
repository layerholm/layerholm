// german-all: allow legacy names (this test uses old names as test data: aliases, old stored words and the way back)
// Circle test for the way back (audit run 12): old version (state 4b16453, without the names switch) → new version (switch) → way back → old version runs
// with encryption on and gate guests → new version → no row lost. Control check: without the way back the old version destroys encryption/guests
// on the migrated data. Needs git and the commit 4b16453 (otherwise skipped). Run: node tests/names-rollback-circle-test.mjs
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { DatabaseSync } from 'node:sqlite';
import { ok, skip, startServer, tempDir, TESTS, APP, APP_URL } from './helpers.mjs';
import { NAMES_VERSION } from '../layerholm/lib/db/names-migration.js';

const OLD_COMMIT = '4b16453';
const FIX = path.join(TESTS, 'fixtures', 'old-state', 'names-old.db');
const PASSWORD = 'ein-langes-Testpasswort';
const REPO = path.resolve(APP, '..');
const { TABLE_RENAMES } = await import(`${APP_URL}/lib/db/names-migration.js`);
const { rollbackRun } = await import(`${APP_URL}/lib/db/names-rollback.js`);
const { keyCreate } = await import(`${APP_URL}/lib/auth/encryption.js`);

/**
 * Unpack the old version from git into a folder.
 * @returns {string|null} Folder (with layerholm/server.js) or null if git/commit is missing
 */
function oldAppExtract() {
  if (spawnSync('git', ['-c', 'safe.directory=*', '-C', REPO, 'cat-file', '-e', `${OLD_COMMIT}^{commit}`], { timeout: 300000 }).status !== 0) return null;
  const dir = tempDir('lh-old-app-');
  const tar = path.join(dir, 'alt.tar');
  if (spawnSync('git', ['-c', 'safe.directory=*', '-C', REPO, 'archive', '-o', tar, OLD_COMMIT], { timeout: 300000 }).status !== 0) return null;
  fs.mkdirSync(path.join(dir, 'x'));
  if (spawnSync('tar', ['-xf', 'alt.tar', '-C', 'x'], { timeout: 300000, cwd: dir }).status !== 0) return null;
  return path.join(dir, 'x');
}

/** startServer: stop() leaves the data folder in place (the test reads it afterwards). */
const KEEP_DATA = JSON.parse('{"keepData":true}');

/**
 * Let the old version run briefly on a data folder, then stop it.
 * @param {string} root unpacked old version
 * @param {string} data data folder
 * @returns {Promise<string>} Output of the old version
 */
async function oldRun(root, data) {
  // startServer picks the port and reports ready only with the start line of its own process (the old version prints the same line)
  const s = await startServer({ data, ...KEEP_DATA, dir: path.join(root, 'layerholm') });
  await s.stop();
  return /läuft auf http/.test(s.log()) ? s.log() : `${s.log()}\n[alte Fassung nicht bereit]`;
}

/**
 * State of the database for the comparison.
 * @param {string} file database
 * @param {boolean} old true = as the old version sees it (old names), false = new names
 * @returns {{ guests: number, enc: boolean, version: number, rows: Record<string, number> }}
 */
function state(file, old) {
  const db = new DatabaseSync(file, { readOnly: true });
  try {
    const names = new Set(db.prepare("SELECT name FROM sqlite_master WHERE type = 'table'").all().map((r) => String(r.name)));
    /**
     * Rows of a table (0 if it does not exist).
     * @param {string} t table
     * @returns {number}
     */
    function count(t) { return names.has(t) ? Number(db.prepare(`SELECT COUNT(*) AS n FROM "${t}"`).get()?.n) : 0; }
    const keyRow = db.prepare('SELECT value FROM settings WHERE key = ?').get(old ? 'sicherung_verschluesselung' : 'backup_encryption');
    const rows = Object.fromEntries(Object.entries(TABLE_RENAMES).filter(([o]) => !['ki_jobs'].includes(o)).map(([o, n]) => [o, count(o) + count(n)]));
    return { guests: count(old ? 'pforte_gaeste' : 'gateway_guests'), enc: !!keyRow && JSON.parse(String(keyRow.value)).an === true,
      version: Number(db.prepare('PRAGMA user_version').get()?.user_version), rows };
  } finally { db.close(); }
}

/**
 * Data folder with the old fixture, encryption switched on and a gate guest.
 * @returns {Promise<string>}
 */
async function dataMake() {
  const data = tempDir('lh-circle-');
  fs.copyFileSync(FIX, path.join(data, 'layerholm.db'));
  const db = new DatabaseSync(path.join(data, 'layerholm.db'));
  const value = JSON.stringify({ an: true, schluessel: await keyCreate(PASSWORD) });
  db.prepare('INSERT OR REPLACE INTO settings (key, value) VALUES (?, ?)').run('sicherung_verschluesselung', value);
  db.close();
  for (const d of ['kaufbelege', 'fotos', 'archiv']) { fs.mkdirSync(path.join(data, d)); fs.writeFileSync(path.join(data, d, 'probe.txt'), d); }
  return data;
}

/**
 * Discard messages of the way back.
 * @returns {void}
 */
function log() { /* the test does not need the output of the way back */ }

const root = oldAppExtract();
if (!root) { skip(`git oder Commit ${OLD_COMMIT} fehlt: Kreis-Test übersprungen`); process.exit(0); }
const data = await dataMake();
const dbFile = path.join(data, 'layerholm.db');
const start = state(dbFile, true);
ok(start.enc && start.guests > 0 && start.version === 0, `Ausgangslage: alter Stand, Verschlüsselung an, ${start.guests} Pforten-Gäste`);
const env = { DRUCKORDNER_PRIVAT: '0' };
const s1 = await startServer({ data, keepData: true, env });
await s1.stop();
const migrated = state(dbFile, false);
ok(migrated.version === NAMES_VERSION && migrated.enc && migrated.guests === start.guests, 'neue Fassung: Umstieg gelaufen, Verschlüsselung noch an');
const saved = fs.readdirSync(path.join(data, 'backups'));
ok(saved.some((f) => /^before-update-.*\.db$/.test(f)) && saved.some((f) => /\.db\.names$/.test(f)), `Kopie vor dem Umstieg liegt da, mit Merkdatei (${saved.join(', ')})`);

// Control check: without the way back the old version does damage on the migrated data
const broken = tempDir('lh-circle-gegen-');
fs.cpSync(data, broken, { recursive: true });
await oldRun(root, broken);
const damage = state(path.join(broken, 'layerholm.db'), true);
ok(!damage.enc || damage.guests < start.guests, `Gegenprobe: alte Fassung ohne Rückweg verliert Verschlüsselung oder Gäste (an=${damage.enc}, Gäste=${damage.guests})`);
fs.rmSync(broken, { recursive: true, force: true });

// way back, old version, new version
const previous = path.join(root, 'layerholm'); // the old version has no names-migration.js
await rollbackRun({ dataDir: data, previousDir: previous, secret: PASSWORD, log });
const back = state(dbFile, true);
ok(back.version === 0 && back.enc && back.guests === start.guests, `nach dem Rückweg: Stand vor dem Update (Verschlüsselung an, ${back.guests} Gäste)`);
ok(fs.existsSync(path.join(data, 'kaufbelege', 'probe.txt')) && !fs.existsSync(path.join(data, 'purchase-receipts')), 'Ordner heißen wieder wie vorher');
ok(fs.readdirSync(path.join(data, 'backups')).some((f) => /^vorher-rueckweg-.*\.db$/.test(f)), 'der Stand von vor dem Rückweg liegt als vorher-rueckweg-….db');
const out = await oldRun(root, data);
ok(!/\[alte Fassung nicht bereit\]/.test(out), 'alte Fassung startet auf dem zurückgespielten Stand');
const old = state(dbFile, true);
ok(old.enc && old.guests === start.guests, `alte Fassung: Verschlüsselung an, Gäste da (${old.guests})`);
const s2 = await startServer({ data, keepData: true, env });
await s2.stop();
const again = state(dbFile, false);
ok(again.version === NAMES_VERSION && again.enc && again.guests === start.guests, 'neue Fassung wieder: Verschlüsselung an, Gäste da');
const lost = Object.keys(start.rows).filter((t) => again.rows[t] !== start.rows[t]);
ok(lost.length === 0, `keine Zeile verloren (${lost.map((t) => `${t}: ${start.rows[t]} → ${again.rows[t]}`).join(', ') || 'alle Tabellen gleich'})`);
fs.rmSync(data, { recursive: true, force: true });
fs.rmSync(path.dirname(root), { recursive: true, force: true });
console.log(os.EOL + 'Kreis-Test Rückweg: ok');
