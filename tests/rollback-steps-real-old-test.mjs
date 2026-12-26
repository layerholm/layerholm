// german-all: allow legacy names (this test uses old names as test data: aliases, old stored words and the way back)
// P0a: way back by steps to the REAL previous version c739183e (NAMES_VERSION 3), extracted with git archive.
// The real steps of the later versions are not all there yet, so a further step is simulated: the test starts from a copy of the way-back tool of this version
// whose rename tables carry one probe entry of NAMES_VERSION 14 (D1 is 5, D2 6, D3 7, D4 8, K1 9, J1 10, logarten 11, appspeicher 12, namen2 13, the real steps come along on the
// way back): a table, a column and a
// setting key; the copy is a patched names-migration.js, nothing in the repository changes.
// 1. The previous app creates its database. 2. The new app starts (update, user_version 10). 3. The probe step is applied by hand (names of version 11, user_version 11).
// 4. The real sequence of install.sh and rollback-windows.ps1: `--check` says "nothing to restore" (3), then `--values-back --check` (0) and `--values-back`:
//    the probe names are back, the data stays, the German feature keys of version 3 are back too, user_version 3. A second run does nothing.
// 5. The previous app starts on it and leaves it alone. 6. The patched new tool moves the probe names again after the next update (forward).
// Counter-check: the tool of the previous version itself ("nichts zurückzusetzen") leaves the version-5 names, which a version-3 app does not know.
// Run: node tests/rollback-steps-real-old-test.mjs
import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { ok, tempDir, APP } from './helpers.mjs';
import { bootOnce, previousSetup, runRollback } from './legacy/old-commit.mjs';
import { NAMES_VERSION } from '../layerholm/lib/db/names-migration.js';

const PREVIOUS = 'c739183e';
const { oldApp, data, dbFile } = previousSetup(PREVIOUS, 'lh-p0a-');

/** The patch point of names-migration.js: the version number (the probe entries come as a names file of a probe package, see below) */
const PATCHES = [[/export const NAMES_VERSION = \d+;/, 'export const NAMES_VERSION = 14;']];
/** The probe package: a names file of a package with the step number 14 in the copy of the legacy folder (the way the English-names packages add steps) */
const PROBE = {
  step: 'p9', settings: { legacy_probe_key: 'probe_key' },
  tables: { legacy_probe_table: 'probe_table' },
  columns: { probe_steps: { legacy_col: 'new_col' } },
};

/**
 * Copy of the way-back tool with a probe step of NAMES_VERSION 5 in its rename tables.
 * @returns {string} path of the patched names-rollback.js
 */
function patchedTool() {
  const dir = tempDir('lh-p0a-tool-');
  for (const d of ['lib', 'shared', 'legacy']) fs.cpSync(path.join(APP, d), path.join(dir, d), { recursive: true });
  fs.copyFileSync(path.join(APP, 'package.json'), path.join(dir, 'package.json'));
  const file = path.join(dir, 'lib', 'db', 'names-migration.js');
  let text = fs.readFileSync(file, 'utf8');
  for (const [from, to] of PATCHES) {
    if (!(typeof from === 'string' ? text.includes(from) : from.test(text))) throw new Error(`patch point missing: ${from}`);
    text = text.replace(from, String(to));
  }
  fs.writeFileSync(file, text);
  const steps = JSON.parse(fs.readFileSync(path.join(dir, 'legacy', 'steps.json'), 'utf8'));
  steps.packages.p9 = { step: 14 };
  fs.writeFileSync(path.join(dir, 'legacy', 'steps.json'), JSON.stringify(steps));
  fs.writeFileSync(path.join(dir, 'legacy', 'names-p9.json'), JSON.stringify(PROBE));
  return path.join(dir, 'lib', 'db', 'names-rollback.js');
}

const tool = patchedTool();
/**
 * Run the patched way-back tool on the data folder.
 * @param {...string} args tool arguments
 * @returns {{ code: number|null, text: string }}
 */
const run = (...args) => runRollback(tool, data, oldApp, args);

/**
 * Probe names and rows as stored.
 * @returns {{ columns: string[], tables: string[], keys: string[], value: string, rows: string, version: number, features: string }}
 */
function snapshot() {
  const db = new DatabaseSync(dbFile, { readOnly: true });
  try {
    const table = db.prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name LIKE '%probe%' ORDER BY name").all().map((t) => t.name);
    const probe = table.find((n) => n.endsWith('steps'));
    const keys = db.prepare("SELECT key FROM settings WHERE key LIKE '%probe%' ORDER BY key").all().map((r) => r.key);
    const ui = JSON.parse(String(db.prepare("SELECT value FROM settings WHERE key = 'ui'").get()?.value ?? '{}'));
    return {
      columns: probe ? db.prepare(`PRAGMA table_info("${probe}")`).all().map((c) => c.name) : [], tables: table, keys,
      value: String(db.prepare('SELECT value FROM settings WHERE key IN (?, ?)').get('probe_key', 'legacy_probe_key')?.value),
      rows: probe ? JSON.stringify(db.prepare(`SELECT * FROM "${probe}"`).all().map((r) => Object.values(r))) : '',
      version: Number(db.prepare('PRAGMA user_version').get().user_version),
      features: JSON.stringify(Object.keys(ui.features ?? {}).sort()),
    };
  } finally { db.close(); }
}

/**
 * Start an app (the previous one with `dir`), check that it comes up and stop it again.
 * @param {string} label what is started
 * @param {string} [dir] app folder
 * @returns {Promise<void>}
 */
async function startsFine(label, dir) {
  const boot = await bootOnce(data, dir);
  ok(boot.ready, `${label} startet (${boot.last})`);
}

// 1. the previous app creates the database; German feature keys stand in `ui`
await startsFine('alte Fassung', oldApp);
const seed = new DatabaseSync(dbFile);
seed.prepare("INSERT OR REPLACE INTO settings (key, value) VALUES ('ui', ?)").run(JSON.stringify({ features: { 'wuensche': true, 'waage': false } }));
seed.close();
// 2. the new app starts (update): English feature keys, user_version 4
await startsFine('neue Fassung');
ok(snapshot().version === NAMES_VERSION && snapshot().features === JSON.stringify(['scale', 'wishes']), 'Update: aktuelle NAMES_VERSION, englische Schalter');

// 3. the probe step of version 5, as the update of a later version would have made it
const step = new DatabaseSync(dbFile);
step.exec("CREATE TABLE probe_steps (id INTEGER PRIMARY KEY AUTOINCREMENT, new_col TEXT, note TEXT)");
step.exec("INSERT INTO probe_steps (new_col, note) VALUES ('a', 'x'), ('b', 'y')");
step.exec('CREATE TABLE probe_table (id INTEGER PRIMARY KEY, label TEXT)');
step.exec("INSERT INTO settings (key, value) VALUES ('probe_key', 'P')");
step.exec('PRAGMA user_version = 14');
step.close();
const stepped = snapshot();
fs.cpSync(data, `${data}-stepped`, { recursive: true });

// 4. the sequence of install.sh: first --check (no copy to restore), then --values-back --check, then --values-back
const plain = run('--check');
ok(plain.code === 3 && /kein Zurückspielen nötig/.test(plain.text), `--check: kein Zurückspielen (3) (${plain.text.trim().split('\n').pop()})`);
ok(/56 Namen \(Spalten, Tabellen, Einstellungen\)/.test(plain.text), 'der Hinweis nennt die Namen, die --values-back zurückbenennt');
const check = run('--values-back', '--check');
ok(check.code === 0 && /zurücksetzen nötig/.test(check.text), `--values-back --check: nötig (${check.text.trim()})`);
const back = run('--values-back');
ok(back.code === 0 && /Namen zurückbenannt \(51 Spalten, 2 Tabellen, 3 Einstellungen\)/.test(back.text), `--values-back (${back.text.trim().split('\n').pop()})`);
const after = snapshot();
ok(JSON.stringify(after.columns) === JSON.stringify(['id', 'legacy_col', 'note']), `Spalte heißt wieder wie in Fassung 3 (${after.columns})`);
ok(after.tables.includes('legacy_probe_table') && !after.tables.includes('probe_table'), 'Tabelle heißt wieder wie in Fassung 3');
ok(after.keys.join() === 'legacy_probe_key' && after.value === 'P', 'Einstellung heißt wieder wie in Fassung 3, Wert gleich');
ok(after.rows === stepped.rows, 'die Zeilen sind unverändert');
ok(after.features === JSON.stringify(['waage', 'wuensche']) && after.version === 3, 'deutsche Schalter zurück, user_version 3');
ok(/nichts zurückzusetzen/.test(run('--values-back').text), 'ein zweiter Lauf tut nichts');
ok(fs.readdirSync(path.join(data, 'backups')).some((f) => /^vorher-rueckweg-.*\.db$/.test(f)), 'vorher wurde der laufende Stand gesichert');

// 5. the previous app on it
await startsFine('alte Fassung auf dem zurückgesetzten Stand', oldApp);
const old = snapshot();
ok(old.rows === after.rows && old.columns.join() === after.columns.join() && old.version === 3, 'alte Fassung lässt Spalte, Zeilen und Version, wie sie sind');

// 6. the next update of the (patched) new version moves the probe names forward again
const forward = new DatabaseSync(dbFile);
const { namesMigrate } = await import(new URL(`file://${path.join(path.dirname(tool), 'names-migration.js').replace(/\\/g, '/')}`).href);
namesMigrate(forward);
forward.close();
const again = snapshot();
const sameAgain = again.columns.join() === 'id,new_col,note' && again.keys.join() === 'probe_key' && again.rows === stepped.rows;
ok(sameAgain && again.version === 14, 'erneutes Update: wieder derselbe Stand, user_version 14');

// counter-check: the tool of the previous version itself leaves the names of version 14 (it does not know them)
const oldTool = path.join(oldApp, 'lib', 'db', 'names-rollback.js'), steppedData = `${data}-stepped`;
const oldRun = runRollback(oldTool, steppedData, oldApp, ['--values-back']);
const oldSays = oldRun.text.trim().split('\n').pop();
ok(/kennt die neuen Werte|nicht nötig|nichts zurückzusetzen/.test(oldRun.text), `Gegenprobe: das Werkzeug der alten Fassung hält nichts für nötig (${oldSays})`);
const db = new DatabaseSync(path.join(steppedData, 'layerholm.db'), { readOnly: true });
const stays = db.prepare('PRAGMA table_info("probe_steps")').all().some((c) => c.name === 'new_col');
ok(stays, 'Gegenprobe: die Namen von Fassung 14 bleiben stehen (Fassung 3 läse sie nicht)');
db.close();
for (const d of [data, `${data}-stepped`, path.resolve(path.dirname(tool), '..', '..')]) fs.rmSync(d, { recursive: true, force: true });
