// german-all: allow legacy names (this test uses old names as test data: aliases, old stored words and the way back)
// E1e: way back to the REAL previous version c739183e (NAMES_VERSION 3, German feature keys), extracted with git archive.
// 1. The previous app creates its database; we store the switches with the German keys (and other `ui` fields).
// 2. The new app starts (update): the switches have English keys, the values and all other `ui` fields stay, user_version 6.
// 3. `names-rollback.js --values-back --check`, then `--values-back` (what install.sh and the Windows script call): the German keys are back, user_version 3.
// 4. The previous app starts on it and leaves everything as it is. 5. The new app moves the keys again.
// Counter-check: the tool of the previous version itself leaves the English keys, which that version does not read.
// Run: node tests/rollback-feature-keys-real-old-test.mjs
import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { ok } from './helpers.mjs';
import { bootOnce, previousSetup, runRollback } from './legacy/old-commit.mjs';
import { NAMES_VERSION } from '../layerholm/lib/db/names-migration.js';

const PREVIOUS = 'c739183e';
const GERMAN = { wuensche: true, gastpforte: false, waage: true, inventur: false, raise3d: true };
const ENGLISH = { wishes: true, guest_gateway: false, scale: true, stocktake: false, raise3d: true };
const REST = { gfx: 'a', emoji: true };

/**
 * The switches and the other `ui` fields as stored.
 * @param {string} file database
 * @returns {{ features: string, rest: string, version: number }}
 */
function snapshot(file) {
  const db = new DatabaseSync(file, { readOnly: true });
  try {
    const ui = JSON.parse(String(db.prepare("SELECT value FROM settings WHERE key = 'ui'").get()?.value ?? '{}'));
    const { features, ...rest } = ui;
    const sorted = Object.fromEntries(Object.entries(features ?? {}).sort(([a], [b]) => a.localeCompare(b)));
    return { features: JSON.stringify(sorted), rest: JSON.stringify(rest), version: Number(db.prepare('PRAGMA user_version').get().user_version) };
  } finally { db.close(); }
}

/**
 * The same map, sorted by key, as text.
 * @param {Record<string, boolean>} map switches
 * @returns {string}
 */
function sortedText(map) {
  return JSON.stringify(Object.fromEntries(Object.entries(map).sort(([a], [b]) => a.localeCompare(b))));
}

const { oldApp, rollbackTool, data, dbFile } = previousSetup(PREVIOUS, 'lh-e1e-');

/**
 * Run the way-back tool of the new version on the data folder.
 * @param {...string} args tool arguments
 * @returns {{ code: number|null, text: string }}
 */
function tool(...args) {
  return runRollback(rollbackTool, data, oldApp, args);
}

/**
 * Start an app (the previous one with `dir`), check that it comes up and stop it again.
 * @param {string} label what is started
 * @param {string} [dir] app folder
 * @returns {Promise<void>}
 */
async function startsFine(label, dir) {
  const run = await bootOnce(data, dir);
  ok(run.ready, `${label} startet (${run.last})`);
}

// 1. the previous app creates the database, we store the switches with German keys
await startsFine('alte Fassung', oldApp);
const seed = new DatabaseSync(dbFile);
seed.prepare("INSERT OR REPLACE INTO settings (key, value) VALUES ('ui', ?)").run(JSON.stringify({ ...REST, features: GERMAN }));
seed.close();
const german = snapshot(dbFile);
ok(german.features === sortedText(GERMAN) && german.version === 3, 'Vorlage: deutsche Schalter, user_version 3');
fs.cpSync(data, `${data}-englisch`, { recursive: true });

// 2. the new app starts (update)
await startsFine('neue Fassung');
const english = snapshot(dbFile);
ok(english.features === sortedText(ENGLISH), `Update: Schalter mit englischen Schlüsseln, Werte gleich (${english.features})`);
ok(english.rest === german.rest && english.version === NAMES_VERSION, 'Update: übrige Felder von „ui“ unverändert, user_version = NAMES_VERSION');
fs.cpSync(data, `${data}-englisch`, { recursive: true });

// 3. the way back: the real sequence, first --check, then the run
const check = tool('--values-back', '--check');
ok(check.code === 0 && /zurücksetzen nötig/.test(check.text), `--values-back --check meldet: nötig (${check.text.trim()})`);
const back = tool('--values-back');
ok(back.code === 0 && /zurückgesetzt/.test(back.text), `--values-back (${back.text.trim().split('\n').pop()})`);
const after = snapshot(dbFile);
ok(after.features === german.features, `die alte Fassung findet ihre Schlüssel wieder (${after.features})`);
ok(after.rest === german.rest && after.version === 3, 'übrige Felder unverändert, user_version 3');
ok(/nichts zurückzusetzen/.test(tool('--values-back').text), 'ein zweiter Lauf tut nichts');

// 4. the previous app on it
await startsFine('alte Fassung auf dem zurückgesetzten Stand', oldApp);
ok(JSON.stringify(snapshot(dbFile)) === JSON.stringify(after), 'alte Fassung lässt Schalter und Version, wie sie sind');

// 5. the second update moves the keys again
await startsFine('neue Fassung zum zweiten Mal');
ok(JSON.stringify(snapshot(dbFile)) === JSON.stringify(english), 'erneutes Update: wieder derselbe englische Stand, user_version = NAMES_VERSION');

// counter-check: the tool of the previous version itself leaves the English keys
const stuck = `${data}-englisch`;
const res = runRollback(path.join(oldApp, 'lib', 'db', 'names-rollback.js'), stuck, oldApp, ['--values-back']);
const lastLine = res.text.trim().split('\n').pop();
ok(/kennt die neuen Werte|nicht nötig|nichts zurückzusetzen/.test(res.text), `Gegenprobe: das Werkzeug der alten Fassung hält nichts für nötig (${lastLine})`);
ok(snapshot(path.join(stuck, 'layerholm.db')).features === english.features, 'Gegenprobe: die englischen Schlüssel bleiben stehen (alte Fassung läse sie nicht)');
for (const d of [data, `${data}-englisch`]) fs.rmSync(d, { recursive: true, force: true });
