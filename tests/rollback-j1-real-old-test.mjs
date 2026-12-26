// german-all: allow legacy names (this test uses old names as test data: aliases, old stored words and the way back)
// J1: the setting keys of the scale and the device id, and the REAL previous version 67002280 (NAMES_VERSION 9), extracted with git archive.
// This version renames five setting keys (NAMES_VERSION 10): scale_geraete → scale_devices, scale_lager → scale_stock, scale_leser_key → scale_reader_key,
// scale_stufe2 → scale_level2, geraet_kennung → device_id; and the field `zuletzt` in every entry of scale_devices → last_seen. What the scale firmware
// sends and reads does not change (device ways, checked here with the real device key and the reader key).
// A. The previous app switches stage 2, stock weighing and the own reader key on, two scales report in. Update (new app, started twice): new keys, same values,
//    the scales have last_seen, user_version = NAMES_VERSION, the reader key works as before (a wrong key and the shared key on the reader way get 401).
// B. The real sequence of install.sh and rollback-windows.ps1: `--check` (3), `--values-back --check` (0), `--values-back`: the old keys are back with the very
//    same text, user_version 9. The previous app starts and sees its scales, stage 2, stock weighing and the reader key unchanged (reader way works). A second
//    run does nothing. The next update moves the names again.
// C. The previous app on the new database WITHOUT the way back: it starts, does not touch the new keys, and the new app takes over afterwards (nothing lost).
// D. An old backup (old keys, made by the previous app) is restored with the new app: the keys carry the new names, the list of scales has last_seen; the reader key
//    of the running installation stays (access settings are kept), the stage-2 switch comes from the backup like every other setting.
// Secrecy: the reader key appears in no log, no status, no setting answer, no way-back text, no export, also not under the old key name. Counter-probe: the database
//    file and the configuration page of the admin (scale/config, by design) do show it.
// Counter-check (Gegenprobe): the test needs the change: on the previous version it does not run (its database has no such new keys).
// Run: node tests/rollback-j1-real-old-test.mjs
import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { ok as expect, startServer, client, setFeatures } from './helpers.mjs';
import { previousSetup, runRollback, appRun } from './legacy/old-commit.mjs';
import { NAMES_VERSION } from '../layerholm/lib/db/names-migration.js';

const { oldApp, rollbackTool, data, dbFile } = previousSetup('67002280', 'lh-j1-');
const PW = 'Konto-Passwort-fuer-J1-Test';
const OLD_KEYS = ['scale_geraete', 'scale_lager', 'scale_leser_key', 'scale_stufe2', 'geraet_kennung'];
const NEW_KEYS = ['scale_devices', 'scale_stock', 'scale_reader_key', 'scale_level2', 'device_id'];
/** @type {string[]} texts the checks of secrecy look through (logs, answers, tool output) */
const seen = [];

/**
 * The five settings (old or new keys) and user_version.
 * @param {string} file database file
 * @param {string[]} keys keys to read
 * @returns {{ rows: Record<string, string>, version: number, all: string[] }}
 */
function snapshot(file, keys) {
  const db = new DatabaseSync(file, { readOnly: true });
  try {
    const stored = /** @type {{ key: string, value: string }[]} */ (db.prepare('SELECT key, value FROM settings').all());
    const rows = Object.fromEntries(stored.filter((r) => keys.includes(r.key)).map((r) => [r.key, r.value]));
    return { rows, version: Number(/** @type {any} */ (db.prepare('PRAGMA user_version').get()).user_version), all: stored.map((r) => r.key) };
  } finally { db.close(); }
}

/**
 * Run a block against a running app on a data folder, logged in as the admin.
 * @param {string} label name for the check
 * @param {string|undefined} dir app folder (undefined: this version)
 * @param {string} folder data folder
 * @param {(call: ReturnType<typeof client>, s: Awaited<ReturnType<typeof startServer>>) => Promise<any>} work the block
 * @returns {Promise<any>} result of the block
 */
function withApp(label, dir, folder, work) {
  return appRun({ label, dir, folder, login: { name: 'chef', password: PW }, seen, work });
}

/**
 * A device call with a key (the way the firmware sends it).
 * @param {{ B: string }} s server
 * @param {string} key value of X-Scale-Key
 * @param {string} way path below /api/
 * @param {any} body JSON body
 * @returns {Promise<number>} status
 */
async function device(s, key, way, body) {
  const r = await fetch(`${s.B}${way}`, { method: 'POST', body: JSON.stringify(body), headers: { 'x-scale-key': key, 'content-type': 'application/json' } });
  seen.push(await r.text());
  return r.status;
}

/**
 * What the app shows about the scale: switches, reader key, the scales it knows (read from scale/config and scale/rest) and what the keys open.
 * @param {ReturnType<typeof client>} call client
 * @param {Awaited<ReturnType<typeof startServer>>} s server
 * @param {{ key: string, reader: string }} keys shared key and reader key of the installation
 * @returns {Promise<Record<string, any>>}
 */
async function behaviour(call, s, keys) {
  const config = (await call('GET', 'scale/config')).body;
  const rest = await call('GET', 'scale/rest');
  seen.push(rest.text);
  return {
    level2: config.level2, stock: config.stock, readerKey: config.reader_key, key: config.key,
    scales: (rest.body.scales ?? rest.body.waagen ?? []).map((/** @type {{ name: string }} */ w) => w.name).sort().join('|'),
    readerOk: await device(s, keys.reader, 'spooltag/raw', { uid: '04aabbccdd' }),
    readerWrong: await device(s, 'ffffffffffffffffffffffff', 'spooltag/raw', { uid: '04aabbccdd' }),
    sharedOnReader: await device(s, keys.key, 'spooltag/raw', { uid: '04aabbccdd' }),
    readerOnScale: await device(s, keys.reader, 'scale', { grams: 500, scale: 'Werkstatt' }),
    sharedOnScale: await device(s, keys.key, 'scale/recent', { offset: 0 }),
  };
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

// ---- A. the previous app sets the scale up
const KEYS = { key: '', reader: '' };
/**
 * What the previous app does on a new installation: switch the scale on, stage 2, stock weighing and the reader key, let two scales report in.
 * @param {ReturnType<typeof client>} call client
 * @param {Awaited<ReturnType<typeof startServer>>} s server
 * @returns {Promise<Record<string, any>>} behaviour afterwards
 */
async function scaleSetup(call, s) {
  await setFeatures(call, { scale: true });
  const config = (await call('PUT', 'scale/config', { level2: true, stock: true, reader: true })).body;
  KEYS.key = config.key; KEYS.reader = config.reader_key;
  await device(s, KEYS.key, 'scale', { grams: 1000, scale: 'Werkstatt' });
  await device(s, KEYS.key, 'scale', { grams: 1000, scale: 'Lager' });
  return behaviour(call, s, KEYS);
}
const before = await appRun({ label: 'alte Fassung (Einrichtung)', dir: oldApp, folder: data, login: { name: 'chef', password: PW }, entry: 'auth/setup', seen, work: scaleSetup });
const GERMAN = snapshot(dbFile, OLD_KEYS);
expect(!!KEYS.reader && KEYS.reader !== KEYS.key, 'alte Fassung: eigener Leser-Schlüssel und Waagenschlüssel sind verschieden');
expect(GERMAN.version === 9 && OLD_KEYS.every((k) => k in GERMAN.rows),
  `alte Fassung: alle fünf alten Schlüssel stehen in der Datenbank, user_version 9 (${Object.keys(GERMAN.rows)})`);
const GERMAN_DEVICES = JSON.parse(GERMAN.rows['scale_geraete']);
expect(GERMAN_DEVICES.length === 2 && GERMAN_DEVICES.every((/** @type {any} */ e) => typeof e['zuletzt'] === 'string' && !('last_seen' in e)),
  'alte Fassung: zwei Waagen mit dem Feld zuletzt');
expect(before.level2 === true && before.stock === true && before.readerOk === 200 && before.readerWrong === 401 && before.sharedOnReader === 401 && before.readerOnScale === 401
  && before.sharedOnScale === 200, `alte Fassung: Leserweg nur mit Leser-Schlüssel, Waagenweg nur mit Waagenschlüssel (${JSON.stringify(before)})`);
fs.cpSync(data, `${data}-alt`, { recursive: true }); // the state of the previous version, for the old backup and for C

// ---- A.2 update, started twice
/** @type {Record<string, any>[]} */
const afterUpdate = [];
for (const label of ['neue Fassung (Update)', 'neue Fassung (zweiter Start)']) {
  afterUpdate.push(await withApp(label, undefined, data, (call, s) => behaviour(call, s, KEYS)));
}
const NEW = snapshot(dbFile, NEW_KEYS);
expect(NEW.version === NAMES_VERSION && NEW_KEYS.every((k) => k in NEW.rows) && OLD_KEYS.every((k) => !NEW.all.includes(k)),
  `Update: user_version ${NAMES_VERSION}, die fünf neuen Schlüssel stehen da, kein alter bleibt (${NEW.all.filter((k) => /scale|device|geraet/.test(k))})`);
expect(['scale_stock', 'scale_reader_key', 'scale_level2'].every((n, i) => NEW.rows[n] === GERMAN.rows[['scale_lager', 'scale_leser_key', 'scale_stufe2'][i]]),
  'Update: Werte von Stufe 2, Lager-Wiegen und Leser-Schlüssel unverändert');
const NEW_DEVICES = JSON.parse(NEW.rows['scale_devices']);
expect(NEW_DEVICES.length === 2 && NEW_DEVICES.every((/** @type {any} */ e, /** @type {number} */ i) => e.last_seen === GERMAN_DEVICES[i]['zuletzt']
  && e.name === GERMAN_DEVICES[i].name && !('zuletzt' in e)), `Update: die Waagenliste trägt last_seen statt zuletzt, Namen und Zeiten gleich (${NEW.rows['scale_devices']})`);
expect(JSON.stringify(afterUpdate[0]) === JSON.stringify(before) && JSON.stringify(afterUpdate[1]) === JSON.stringify(before),
  `Update: die App verhält sich wie vorher (Schalter, Waagen, Leser-Schlüssel, Statuscodes der Geräte-Wege), auch beim zweiten Start (${JSON.stringify(afterUpdate[0])})`);
expect(NEW.rows['device_id'] === GERMAN.rows['geraet_kennung'], 'Update: dieselbe Geräte-Kennung unter dem neuen Namen');
fs.cpSync(data, `${data}-neu`, { recursive: true }); // the new state, for C and D

// ---- B. way back in the order of install.sh and rollback-windows.ps1
const hint = wayBack(data, '--check');
expect(hint.code === 3 && /Namen \(Spalten, Tabellen, Einstellungen\)/.test(hint.text),
  `--check: kein Zurückspielen (3), Hinweis auf die Namen (${hint.text.trim().split('\n').pop()})`);
const probe = wayBack(data, '--values-back', '--check');
expect(probe.code === 0 && /zurücksetzen nötig/.test(probe.text), `Vorprüfung des Rückwegs: nötig (${probe.text.trim()})`);
const back = wayBack(data, '--values-back');
expect(back.code === 0 && /6 Einstellungen/.test(back.text), `--values-back (${back.text.trim().split('\n').pop()})`);
const returned = snapshot(dbFile, OLD_KEYS);
expect(returned.version === 9 && JSON.stringify(returned.rows) === JSON.stringify(GERMAN.rows),
  'Rückweg: user_version 9, alle fünf alten Schlüssel mit genau demselben Text wie vorher');
expect(NEW_KEYS.every((k) => !returned.all.includes(k)), 'Rückweg: kein neuer Schlüssel bleibt daneben stehen');
expect(fs.readdirSync(path.join(data, 'backups')).some((f) => /^vorher-rueckweg-.*\.db$/.test(f)), 'der Stand von vorher liegt beiseite');
const twice = wayBack(data, '--values-back');
expect(/nichts zurückzusetzen/.test(twice.text), 'zweiter Lauf des Rückwegs: nichts mehr zu tun');
const previous = await withApp('alte Fassung auf dem zurückgesetzten Stand', oldApp, data, (call, s) => behaviour(call, s, KEYS));
expect(JSON.stringify(previous) === JSON.stringify(before),
  `alte Fassung nach dem Rückweg: Waagen, Lager, Stufe 2 und Leser-Schlüssel wie vorher, Geräte-Wege wie vorher (${JSON.stringify(previous)})`);
const afterOld = snapshot(dbFile, OLD_KEYS);
expect(afterOld.version === 9 && JSON.parse(afterOld.rows['scale_geraete']).length === 2 && afterOld.rows['scale_leser_key'] === GERMAN.rows['scale_leser_key'],
  'die alte Fassung ändert dabei nichts am Leser-Schlüssel und an der Liste');
const again = await withApp('neue Fassung nach dem Rückweg', undefined, data, (call, s) => behaviour(call, s, KEYS));
const AGAIN = snapshot(dbFile, NEW_KEYS);
expect(AGAIN.version === NAMES_VERSION && NEW_KEYS.every((k) => k in AGAIN.rows) && JSON.stringify(again) === JSON.stringify(before)
  && AGAIN.rows['scale_devices'] === NEW.rows['scale_devices'] && AGAIN.rows['scale_reader_key'] === NEW.rows['scale_reader_key'],
  'erneutes Update: wieder die neuen Schlüssel, derselbe Stand, user_version = NAMES_VERSION');

// ---- C. previous app on the new database, without the way back
const withoutBack = `${data}-neu`;
const C = await withApp('alte Fassung auf der Datenbank der neuen Fassung (ohne Rückweg)', oldApp, withoutBack, async (call, s) => {
  const config = (await call('GET', 'scale/config')).body;
  const sharedOnReader = await device(s, KEYS.key, 'spooltag/raw', { uid: '04aabbccdd' });
  const readerOnReader = await device(s, KEYS.reader, 'spooltag/raw', { uid: '04aabbccdd' });
  return { level2: config.level2, readerKey: config.reader_key, sharedOnReader, readerOnReader };
});
expect(snapshot(path.join(withoutBack, 'layerholm.db'), NEW_KEYS).rows['scale_reader_key'] === NEW.rows['scale_reader_key'],
  'C: die alte Fassung ohne Rückweg lässt den Leser-Schlüssel der neuen Fassung stehen (sie sieht ihn nicht, ändert ihn aber nicht)');
expect(C.readerKey === null && C.readerOnReader === 401,
  `C: sie sieht keinen Leser-Schlüssel und weist den Leser laut ab (401), statt ihn zu übergehen (${JSON.stringify(C)})`);
const cAfter = await withApp('neue Fassung nach der alten ohne Rückweg', undefined, withoutBack, (call, s) => behaviour(call, s, KEYS));
expect(cAfter.readerKey === KEYS.reader && cAfter.level2 === true && cAfter.readerOk === 200 && cAfter.sharedOnReader === 401,
  `C: danach gilt wieder der Leser-Schlüssel der neuen Fassung, nichts ging verloren (${JSON.stringify(cAfter)})`);

// ---- D. an old backup with the new app
const oldBackup = await appRun({ label: 'alte Fassung (Sicherung)', dir: oldApp, folder: `${data}-alt`, login: { name: 'chef', password: PW }, seen,
  work: async (call) => String((await call('POST', 'backups', {})).body[0].name) });
const bakBytes = fs.readFileSync(path.join(`${data}-alt`, 'backups', oldBackup));
expect(OLD_KEYS.every((k) => bakBytes.includes(Buffer.from(k))) && !bakBytes.includes(Buffer.from('scale_reader_key')),
  `Vorlage D: die alte Sicherung trägt die fünf alten Schlüssel und keinen neuen (${oldBackup})`);
fs.copyFileSync(path.join(`${data}-alt`, 'backups', oldBackup), path.join(`${data}-neu`, 'backups', oldBackup));
let readerNow = '';
await withApp('neue Fassung (alte Sicherung zurückspielen)', undefined, `${data}-neu`, async (call, s) => {
  readerNow = (await call('PUT', 'scale/config', { reader: true, renew_reader: true })).body.reader_key;
  await call('PUT', 'scale/config', { level2: false });
  expect(!!readerNow && readerNow !== KEYS.reader, 'D: Leser-Schlüssel der laufenden Installation erneuert');
  const restored = await call('POST', `backups/${encodeURIComponent(oldBackup)}/restore`, {});
  expect(restored.status === 200, `D: alte Sicherung mit den alten Schlüsseln lässt sich zurückspielen (${restored.status} ${restored.text.slice(0, 120)})`);
  await call('POST', 'auth/login', { name: 'chef', password: PW });
  const config = (await call('GET', 'scale/config')).body;
  const rest = await call('GET', 'scale/rest');
  expect(config.level2 === true && config.stock === true, 'D: Stufe 2 und Lager-Wiegen kommen aus der Sicherung');
  expect(config.reader_key === readerNow, 'D: der Leser-Schlüssel der laufenden Installation bleibt (Zugänge bleiben aktuell)');
  expect(rest.body.scales.length === 2 && rest.body.scales.every((/** @type {any} */ w) => typeof w.last_seen === 'string' && !('zuletzt' in w)),
    `D: die Waagenliste der alten Sicherung kommt mit last_seen an (${JSON.stringify(rest.body.scales)})`);
});
const restored = snapshot(path.join(`${data}-neu`, 'layerholm.db'), NEW_KEYS);
expect(OLD_KEYS.every((k) => !restored.all.includes(k)) && JSON.parse(restored.rows['scale_reader_key']) === readerNow,
  'D: danach steht kein alter Schlüssel in der Datenbank, der Leser-Schlüssel ist der aktuelle');

// ---- secrecy
const readings = [];
let fresh = '';
await withApp('neue Fassung (Geheimhaltung)', undefined, data, async (call) => {
  await setFeatures(call, { export: true });
  fresh = (await call('PUT', 'scale/config', { renew_reader: true })).body.reader_key; // a key made by this version: its code must not log it either
  for (const way of ['settings', 'status', 'log?level=info', 'backup-plan', 'scale/rest']) {
    const reply = await call('GET', way);
    readings.push(reply.text);
    expect(reply.status === 200, `GET ${way} gibt 200`);
  }
  const probe = await call('PUT', 'settings', { 'scale_leser_key': 'ein-neuer-schluessel-0000' });
  const probeNew = await call('PUT', 'settings', { scale_reader_key: 'ein-neuer-schluessel-0000' });
  readings.push(probe.text, probeNew.text);
  expect(probe.status === 400 && probeNew.status === 400, 'PUT settings nimmt den Leser-Schlüssel weder unter dem alten noch unter dem neuen Namen an');
  const zip = await call('GET', 'comfort/all.zip');
  expect(zip.status === 200 && zip.buf.length > 0, `Datenexport läuft (${zip.status})`);
  readings.push(zip.buf.toString('latin1'));
  const admin = (await call('GET', 'scale/config')).text;
  expect(admin.includes(fresh), 'Gegenprobe der Suche: die Einrichtungsseite des Admins (scale/config) zeigt den Leser-Schlüssel (so gewollt)');
  const settings = (await call('GET', 'settings')).body;
  const hidden = ['scale_reader_key', 'scale_leser_key', 'device_id', 'geraet_kennung'];
  expect(hidden.every((k) => !(k in settings)) && settings.scale_reader_key_set === true,
    'GET settings: der Schlüssel fehlt, nur „gesetzt“ steht da, die Geräte-Kennung auch nicht');
});
const haystack = [...seen, ...readings].join('\n');
for (const [name, value] of Object.entries({ 'alter Leser-Schlüssel': KEYS.reader, 'neu erzeugter Leser-Schlüssel': fresh, 'erneuerter Leser-Schlüssel (D)': readerNow })) {
  expect(value.length === 24 && !haystack.includes(value), `${name} steht in keinem Log, Status, Setting-Antwort, Fehlertext, Rückweg-Text oder Export`);
}
const dbBytes = Buffer.concat([dbFile, `${dbFile}-wal`].filter((f) => fs.existsSync(f)).map((f) => fs.readFileSync(f)));
expect(dbBytes.includes(Buffer.from(fresh)), 'Gegenprobe der Suche: in der Datenbank (Datei und Journal) steht der Leser-Schlüssel (dort gehört er hin)');

for (const d of [data, `${data}-alt`, `${data}-neu`]) fs.rmSync(d, { recursive: true, force: true });
