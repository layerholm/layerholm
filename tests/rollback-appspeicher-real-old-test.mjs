// german-all: allow legacy names (this test uses old names as test data: aliases, old stored words and the way back)
// appspeicher: the setting of the update check (update_stand → update_state, fields geprueft_ms/geprueft/fehler → checked_ms/checked_at/error, NAMES_VERSION 12)
// against the REAL previous version ed597c97 (NAMES_VERSION 10, German names), extracted with git archive.
// A. The previous app creates the database; the setting with German fields is put in. Update (new app, started twice): English key and fields,
// the newest = NAMES_VERSION, nothing
// else changes.
// B. The way back in the order of install.sh and rollback-windows.ps1: `--values-back --check` (0), `--values-back`: the old key and the old text byte for byte, user_version 10,
//    the previous app starts. A second run does nothing, the status counts nothing afterwards. The next update moves the setting again.
// C. The previous app on the new database WITHOUT the way back: it starts and leaves the setting alone; the new app takes over.
// D. An old backup (German key and fields) is restored with the new app: English key and fields.
// Counter-check (Gegenprobe): without the way back (C) the English setting is still there under the name the previous app does not know.
// Run: node tests/rollback-appspeicher-real-old-test.mjs
import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { ok as expect } from './helpers.mjs';
import { previousSetup, runRollback, appRun } from './legacy/old-commit.mjs';
import { NAMES_VERSION } from '../layerholm/lib/db/names-migration.js';

const { oldApp, rollbackTool, data, dbFile } = previousSetup('ed597c97', 'lh-appspeicher-');
const PW = 'Konto-Passwort-fuer-Speicher-Test';
const OLD_KEY = 'update_stand', NEW_KEY = 'update_state';
const OLD_TEXT = '{"geprueft_ms":1766000000000,"geprueft":"2026-12-17T20:53:20.000Z","fehler":"","tag":"v2026.12.17","url":"https://x/r","setup":""}';
const NEW_TEXT = '{"checked_ms":1766000000000,"checked_at":"2026-12-17T20:53:20.000Z","error":"","tag":"v2026.12.17","url":"https://x/r","setup":""}';
/** @type {string[]} */
const seen = [];

/**
 * The settings of the update check and user_version.
 * @param {string} file path of the database file
 * @returns {{ rows: Record<string, string>, version: number }}
 */
function snapshot(file) {
  const lite = new DatabaseSync(file, { readOnly: true });
  try {
    const rows = lite.prepare("SELECT key, value FROM settings WHERE key IN ('update_stand', 'update_state')").all();
    const pairs = rows.map((r) => [String(r.key), String(r.value)]);
    return { rows: Object.fromEntries(pairs), version: Number(/** @type {any} */ (lite.prepare('PRAGMA user_version').get()).user_version) };
  } finally { lite.close(); }
}

/**
 * Put the setting into the database (the app is stopped).
 * @param {string} file path of the database file
 * @returns {void}
 */
function seed(file) {
  const lite = new DatabaseSync(file);
  try { lite.prepare('INSERT OR REPLACE INTO settings (key, value) VALUES (?, ?)').run(OLD_KEY, OLD_TEXT); } finally { lite.close(); }
}

/** Start an app (dir undefined = this version) on a folder, run a block, default: ask for the backup list. */
const withApp = (label, dir, folder, work = async (call) => (await call('GET', 'backups')).status) =>
  appRun({ label, dir, folder, login: { name: 'chef', password: PW }, seen, work });
/** Copy the data folder to a sibling with the suffix. */
const copyData = (suffix) => fs.cpSync(data, data + suffix, { recursive: true });
/** Run the way-back tool of this version on a folder. */
const wayBack = (folder, ...args) => { const run = runRollback(rollbackTool, folder, oldApp, args); seen.push(run.text); return run; };

// == A: previous app, then update
await appRun({ label: 'alte Fassung (Einrichtung)', dir: oldApp, folder: data, login: { name: 'chef', password: PW }, entry: 'auth/setup', seen,
  work: async () => undefined });
expect(snapshot(dbFile).version === 10, 'alte Fassung: user_version ist 10');
seed(dbFile);
expect(await withApp('alte Fassung (mit dem Eintrag)', oldApp, data) === 200, 'alte Fassung läuft mit dem Eintrag');
copyData(`-alt`);
for (const label of ['neue Fassung (Update)', 'neue Fassung (zweiter Start)']) await withApp(label, undefined, data);
const UPDATED = snapshot(dbFile);
expect(UPDATED.version === NAMES_VERSION && JSON.stringify(UPDATED.rows) === JSON.stringify({ [NEW_KEY]: NEW_TEXT }),
  `Update: user_version ${NAMES_VERSION}, Schlüssel und Felder englisch, sonst gleich (${JSON.stringify(UPDATED.rows)})`);
copyData(`-neu`);

// == B: way back, in the order of install.sh and rollback-windows.ps1
const counted = wayBack(data, '--values-back', '--check');
expect(counted.code === 0 && /zurücksetzen nötig/.test(counted.text), `Status zählt den neuen Eintrag (${counted.text.trim()})`);
const reverted = wayBack(data, '--values-back');
expect(reverted.code === 0, `--values-back (${reverted.text.trim().split('\n').pop()})`);
const afterBack = snapshot(dbFile);
expect(afterBack.version === 10 && JSON.stringify(afterBack.rows) === JSON.stringify({ [OLD_KEY]: OLD_TEXT }),
  `Rückweg: user_version 10, alter Schlüssel, alter Text Byte für Byte (${JSON.stringify(afterBack.rows)})`);
expect(/nichts zurückzusetzen/.test(wayBack(data, '--values-back').text), 'zweiter Lauf: nichts mehr zu tun');
expect(wayBack(data, '--values-back', '--check').code === 3, 'nach dem Rückweg zählt der Status nichts mehr');
expect(await withApp('alte Fassung nach dem Rückweg', oldApp, data) === 200, 'alte Fassung nach dem Rückweg läuft');
expect(snapshot(dbFile).rows[OLD_KEY] === OLD_TEXT, 'alte Fassung nach dem Rückweg: Eintrag unverändert');
await withApp('neue Fassung nach dem Rückweg', undefined, data);
const second = snapshot(dbFile);
expect(second.version === NAMES_VERSION && JSON.stringify(second.rows) === JSON.stringify({ [NEW_KEY]: NEW_TEXT }),
  'erneutes Update: wieder derselbe englische Stand, neueste = NAMES_VERSION');

// == C: previous app on the new database, no way back
const plainCopy = `${data}-neu`;
expect(await withApp('alte Fassung auf der Datenbank der neuen Fassung (ohne Rückweg)', oldApp, plainCopy) === 200, 'C: die alte Fassung startet trotzdem');
const cRows = snapshot(path.join(plainCopy, 'layerholm.db')).rows;
expect(JSON.stringify(cRows) === JSON.stringify({ [NEW_KEY]: NEW_TEXT }) && !(OLD_KEY in cRows),
  'C: Gegenprobe: ohne Rückweg bleibt der englische Eintrag stehen, die alte Fassung kennt ihn nicht');
await withApp('neue Fassung nach der alten ohne Rückweg', undefined, plainCopy);
expect(JSON.stringify(snapshot(path.join(plainCopy, 'layerholm.db')).rows) === JSON.stringify({ [NEW_KEY]: NEW_TEXT }), 'C: danach liest die neue Fassung alles wie vorher');

// == D: old backup, new app
const oldBackup = await withApp('alte Fassung (Sicherung)', oldApp, `${data}-alt`, async (call) => String((await call('POST', 'backups', {})).body[0].name));
fs.copyFileSync(path.join(data + '-alt', 'backups', oldBackup), path.join(data + '-neu', 'backups', oldBackup));
await withApp('neue Fassung (alte Sicherung zurückspielen)', undefined, `${data}-neu`, async (call) => {
  const restore = await call('POST', `backups/${encodeURIComponent(oldBackup)}/restore`, {});
  expect(restore.status === 200, `D: alte Sicherung mit deutschem Eintrag lässt sich zurückspielen (${restore.status})`);
});
await withApp('neue Fassung (nach dem Zurückspielen)', undefined, `${data}-neu`);
expect(JSON.stringify(snapshot(path.join(`${data}-neu`, 'layerholm.db')).rows) === JSON.stringify({ [NEW_KEY]: NEW_TEXT }), 'D: aus der Sicherung kommt der Eintrag englisch an');

['', '-alt', '-neu'].forEach((suffix) => fs.rmSync(data + suffix, { recursive: true, force: true }));
