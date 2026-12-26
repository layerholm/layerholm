// german-all: allow legacy names (rollback test: the previous app stores German deletion kinds)
// logarten: the kinds of the deletion queue and the deletion log of the app, and the REAL previous version ed597c97 (NAMES_VERSION 10, German kinds), extracted with git archive.
// This version stores English kinds (NAMES_VERSION 11): gateway_deletion.kind and gateway_deletion_log.kind ('admin_konto' → admin_account, 'selbst' → self,
// 'abgelaufen' → expired, 'liste' → list, 'verwaist' → orphaned, 'app_gaeste' → app_guests, 'alte_wuensche' → old_wishes; admin stays).
// A. The previous app creates the database; the rows of a deletion queue and a deletion log with all German kinds are put in (the app writes them in operation; the real flow is
//    in the CT test). Update (new app, started twice): English kinds, the = NAMES_VERSION,
//    the page of the deletion log (API) shows every line, a second start changes nothing.
// B. The way back in the order of install.sh and rollback-windows.ps1: `--check` (3), `--values-back --check` (0), `--values-back`: the German kinds are back, user_version 10, the
//    previous app starts and reads the lines (API). A second run does nothing. The next update moves the kinds again.
// C. The previous app on the new database WITHOUT the way back: it starts and the deletion log still lists the lines (unknown words shown readable),
//    the new app takes over.
// D. An old backup (German kinds, made by the previous app) is restored with the new app: English kinds.
// E. The status of the way back counts old and new words (`--values-back --check`: needed with English kinds, not needed with German ones).
// Counter-check (Gegenprobe): without the way back step C leaves the English kinds in the database that the previous app reads as unknown words (shown in B).
// Run: node tests/rollback-logarten-real-old-test.mjs
import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { ok as expect, setFeatures } from './helpers.mjs';
import { previousSetup, runRollback, appRun } from './legacy/old-commit.mjs';
import { NAMES_VERSION } from '../layerholm/lib/db/names-migration.js';

const { oldApp, rollbackTool, data, dbFile } = previousSetup('ed597c97', 'lh-logarten-');
const PW = 'Konto-Passwort-fuer-Logarten-Test';
const GERMAN = ['admin', 'admin_konto', 'selbst', 'abgelaufen', 'liste', 'verwaist', 'app_gaeste', 'alte_wuensche'];
const ENGLISH = ['admin', 'admin_account', 'self', 'expired', 'list', 'orphaned', 'app_guests', 'old_wishes'];
/** @type {string[]} */
const seen = [];

/**
 * The kinds of both tables and user_version.
 * @param {string} file database file
 * @returns {{ queue: string[], log: string[], version: number }}
 */
function snapshot(file) {
  const db = new DatabaseSync(file, { readOnly: true });
  try {
    return { queue: db.prepare('SELECT kind FROM gateway_deletion ORDER BY ext_id').all().map((r) => String(r.kind)),
      log: db.prepare('SELECT kind FROM gateway_deletion_log ORDER BY id').all().map((r) => String(r.kind)),
      version: Number(/** @type {any} */ (db.prepare('PRAGMA user_version').get()).user_version) };
  } finally { db.close(); }
}

/**
 * Put one queue row and one log line per kind into the database (the app is stopped).
 * @param {string} file database file
 * @returns {void}
 */
function seed(file) {
  const db = new DatabaseSync(file);
  try {
    GERMAN.forEach((kind, i) => {
      db.prepare('INSERT INTO gateway_deletion (ext_id, kind, app_part, since) VALUES (?, ?, 1, ?)').run(900 + i, kind, '2026-12-17T10:00:00.000Z');
      db.prepare('INSERT INTO gateway_deletion_log (time, kind, account_no, listed, notice) VALUES (?, ?, ?, 1, ?)')
        .run('2026-12-17T10:00:00.000Z', kind, 900 + i, `Zeile ${kind}`);
    });
  } finally { db.close(); }
}

/**
 * What the page of the deletion log gets from the API.
 * @param {Awaited<ReturnType<typeof import('./helpers.mjs').client>>} call client
 * @returns {Promise<string[]>} kinds in the answer
 */
async function logApi(call) {
  const answer = await call('GET', 'gateway/deletion-log?alle=1');
  seen.push(answer.text);
  expect(answer.status === 200, `GET gateway/deletion-log gibt 200 (${answer.status} ${answer.text.slice(0, 80)})`);
  return (answer.body.entries ?? []).map((/** @type {{ kind: string }} */ e) => e.kind).sort();
}

/**
 * Run a block against an app on a folder (the admin of the folder) with the guest gateway switched on.
 * @param {string} label name
 * @param {string|undefined} dir app folder (undefined: this version)
 * @param {string} folder data folder
 * @param {(call: any) => Promise<any>} work block
 * @returns {Promise<any>}
 */
function withApp(label, dir, folder, work) {
  const login = { name: 'chef', password: PW };
  /** @param {any} call client @returns {Promise<any>} */
  async function inner(call) {
    await setFeatures(call, { guest_gateway: true });
    return work(call);
  }
  return appRun({ label, dir, folder, login, seen, work: inner });
}

/**
 * Make a backup and return its file name.
 * @param {any} call client
 * @returns {Promise<string>}
 */
async function backupName(call) {
  const made = await call('POST', 'backups', {});
  return String(made.body[0].name);
}

/**
 * The way-back tool of this version.
 * @param {string} folder data folder
 * @param {...string} args tool arguments
 * @returns {{ code: number|null, text: string }}
 */
function wayBack(folder, ...args) {
  const run = runRollback(rollbackTool, folder, oldApp, args);
  seen.push(run.text);
  return run;
}

// ---- A. previous app, then update
await appRun({ label: 'alte Fassung (Einrichtung)', dir: oldApp, folder: data, login: { name: 'chef', password: PW }, entry: 'auth/setup', seen, work: () => Promise.resolve() });
expect(snapshot(dbFile).version === 10, 'alte Fassung: user_version 10');
seed(dbFile);
const sortedGerman = [...GERMAN].sort();
const sortedEnglish = [...ENGLISH].sort();
const oldView = await withApp('alte Fassung (Löschprotokoll)', oldApp, data, logApi);
expect(JSON.stringify(oldView) === JSON.stringify(sortedGerman), `alte Fassung: die Seite listet alle acht Zeilen mit deutschen Arten (${oldView})`);
fs.cpSync(data, `${data}-alt`, { recursive: true });
for (const label of ['neue Fassung (Update)', 'neue Fassung (zweiter Start)']) {
  const view = await withApp(label, undefined, data, logApi);
  expect(JSON.stringify(view) === JSON.stringify(sortedEnglish), `${label}: die Seite listet alle acht Zeilen mit englischen Arten (${view})`);
}
const NEW = snapshot(dbFile);
expect(NEW.version === NAMES_VERSION && JSON.stringify(NEW.queue) === JSON.stringify(ENGLISH) && JSON.stringify(NEW.log) === JSON.stringify(ENGLISH),
  `Update: user_version ${NAMES_VERSION}, Warteschlange und Protokoll englisch, gleiche Reihenfolge und Zahl (${NEW.queue})`);
fs.cpSync(data, `${data}-neu`, { recursive: true });

// ---- B. way back in the order of install.sh and rollback-windows.ps1
const probe = wayBack(data, '--values-back', '--check');
expect(probe.code === 0 && /zurücksetzen nötig/.test(probe.text), `E: der Status zählt die neuen Wörter (${probe.text.trim()})`);
const back = wayBack(data, '--values-back');
expect(back.code === 0, `--values-back (${back.text.trim().split('\n').pop()})`);
const returned = snapshot(dbFile);
expect(returned.version === 10 && JSON.stringify(returned.queue) === JSON.stringify(GERMAN) && JSON.stringify(returned.log) === JSON.stringify(GERMAN),
  `Rückweg: user_version 10, alle deutschen Arten zurück in Warteschlange und Protokoll (${returned.log})`);
const twice = wayBack(data, '--values-back');
expect(/nichts zurückzusetzen/.test(twice.text), `zweiter Lauf: nichts mehr zu tun (${twice.text.trim().split('\n').pop()})`);
const none = wayBack(data, '--values-back', '--check');
expect(none.code === 3, `E: nach dem Rückweg zählt der Status nichts mehr (${none.code})`);
const previous = await withApp('alte Fassung nach dem Rückweg', oldApp, data, logApi);
expect(JSON.stringify(previous) === JSON.stringify(sortedGerman), 'alte Fassung nach dem Rückweg: alle acht Zeilen, deutsche Arten');
const again = await withApp('neue Fassung nach dem Rückweg', undefined, data, logApi);
expect(JSON.stringify(again) === JSON.stringify(sortedEnglish) && snapshot(dbFile).version === NAMES_VERSION, 'erneutes Update: wieder englisch, user_version = NAMES_VERSION');

// ---- C. previous app on the new database, without the way back
const withoutBack = `${data}-neu`;
const view = await withApp('alte Fassung auf der Datenbank der neuen Fassung (ohne Rückweg)', oldApp, withoutBack, logApi);
expect(view.length === 8, `C: die alte Fassung listet die Zeilen weiter (acht), die Arten kennt sie nicht (${view})`);
expect(JSON.stringify(snapshot(path.join(withoutBack, 'layerholm.db')).log) === JSON.stringify(ENGLISH), 'C: sie ändert die englischen Arten nicht');
const cAfter = await withApp('neue Fassung nach der alten ohne Rückweg', undefined, withoutBack, logApi);
expect(JSON.stringify(cAfter) === JSON.stringify(sortedEnglish), 'C: danach liest die neue Fassung alles wie vorher, nichts ging verloren');

// ---- D. an old backup with the new app
const oldBackup = await withApp('alte Fassung (Sicherung)', oldApp, `${data}-alt`, backupName);
fs.copyFileSync(path.join(`${data}-alt`, 'backups', oldBackup), path.join(`${data}-neu`, 'backups', oldBackup));
await withApp('neue Fassung (alte Sicherung zurückspielen)', undefined, `${data}-neu`, async (call) => {
  const answer = await call('POST', `backups/${encodeURIComponent(oldBackup)}/restore`, {});
  expect(answer.status === 200, `D: alte Sicherung mit deutschen Arten lässt sich zurückspielen (${answer.status})`);
  await call('POST', 'auth/login', { name: 'chef', password: PW }); // the restore ends the session
  const view2 = await logApi(call);
  expect(JSON.stringify(view2) === JSON.stringify(sortedEnglish), `D: die Arten aus der Sicherung kommen englisch an (${view2})`);
});
const restored = snapshot(path.join(`${data}-neu`, 'layerholm.db'));
expect(JSON.stringify(restored.log) === JSON.stringify(ENGLISH) && JSON.stringify(restored.queue) === JSON.stringify(ENGLISH), 'D: in der Datenbank steht keine deutsche Art');

for (const d of [data, `${data}-alt`, `${data}-neu`]) fs.rmSync(d, { recursive: true, force: true });
