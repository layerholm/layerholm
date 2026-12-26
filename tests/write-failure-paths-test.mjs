// Failed writes (full disk ENOSPC, missing permission EACCES, faulty drive EIO): nothing is lost, no half file counts as good, older backups stay,
// the app names the cause in German and works again once writing succeeds. Fault injection: tests/write-fault-preload.mjs, no disk is filled.
// Ways: nightly package ("back up now"), media package, copy to a folder target, restore, uploads (library, print files), library move, photos of
// wishes, the state before the move to the English names, the move itself at startup, the Home Assistant copy.
// Run: node tests/write-failure-paths-test.mjs
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { DatabaseSync } from 'node:sqlite';
import { ok, startServer, client, setFeatures, tempDir, waitUntil, TESTS } from './helpers.mjs';

const control = path.join(tempDir('lh-fault-'), 'fault');
process.env.WRITE_FAULT_FILE = control;
/** Make writes to matching paths fail. @param {string} code @param {string} part @returns {void} */
const breakWrites = (code, part) => fs.writeFileSync(control, `${code} ${part}`);
/** Space is there again. @returns {void} */
const heal = () => fs.rmSync(control, { force: true });
const PRELOAD = pathToFileURL(path.join(TESTS, 'write-fault-preload.mjs')).href;
await import(PRELOAD);
const { photoSave } = await import('../layerholm/lib/guests/wish-photo.js');
const { createPhotoStorage } = await import('../layerholm/lib/gateway/gateway-pickup.js');
const { beforeUpdateTryEncrypted } = await import('../layerholm/lib/core/package-info.js');
const { databaseOpen } = await import('../layerholm/lib/db/database-start.js');
const { nightRun } = await import('../layerholm/lib/backup/backups.js');
const { HA_COPY } = await import('../layerholm/lib/backup/ha-backup.js');

/** Every file below a folder (relative names). @param {string} dir @returns {string[]} */
const files = (dir) => (fs.existsSync(dir) ? fs.readdirSync(dir, { recursive: true, withFileTypes: true }).filter((e) => e.isFile())
  .map((e) => path.relative(dir, path.join(e.parentPath, e.name)).replace(/\\/g, '/')).sort() : []);
/** Content hash of a file. @param {string} file @returns {string} */
const hash = (file) => crypto.createHash('sha256').update(fs.readFileSync(file)).digest('hex');
/** The error code a call throws ('' = none). @param {() => unknown} run @returns {Promise<string>} */
const codeOf = async (run) => { try { await run(); return ''; } catch (e) { return String(/** @type {any} */ (e).code || /** @type {any} */ (e).message); } };
/** A database with the two tables the photo functions write. @returns {any} */
function wishDb() {
  const db = new DatabaseSync(':memory:');
  db.exec('CREATE TABLE wishes (id INTEGER PRIMARY KEY, photo TEXT, finished_photo TEXT); INSERT INTO wishes (id) VALUES (1)');
  return db;
}

/** Photos of a wish: the earlier one survives a failed replacement. */
async function photos() {
  const dir = tempDir('lh-photo-'), db = wishDb(), folder = path.join(dir, 'wish-photos');
  photoSave(db, dir, 1, { buf: Buffer.from('guest photo, first'), ext: 'jpg' });
  const finished = createPhotoStorage({ db, dataDir: dir });
  finished.save(1, { buf: Buffer.from('finished print, first'), ext: 'jpg' });
  const before = files(folder).map((f) => `${f}:${hash(path.join(folder, f))}`).join();
  breakWrites('ENOSPC', 'wish-photos');
  const codes = [await codeOf(() => photoSave(db, dir, 1, { buf: Buffer.from('second'), ext: 'jpg' })),
    await codeOf(() => finished.save(1, { buf: Buffer.from('second'), ext: 'png' }))];
  heal();
  ok(codes.join() === 'ENOSPC,ENOSPC', `Fotos: Schreibfehler kommt beim Aufrufer an (${codes.join()})`);
  ok(files(folder).map((f) => `${f}:${hash(path.join(folder, f))}`).join() === before, `Fotos: die bisherigen bleiben ganz, keine halbe Datei (${files(folder).join()})`);
  ok(db.prepare('SELECT finished_photo AS f FROM wishes').get().f.endsWith('.jpg'), 'Fotos: der Wunsch zeigt weiter auf das bisherige Foto');
}

/** The state before the move to the English names: no copy without its markers. */
async function stateBefore() {
  const dir = tempDir('lh-state-'), backups = path.join(dir, 'backups'), db = new DatabaseSync(path.join(dir, 'layerholm.db'));
  db.exec("CREATE TABLE settings (key TEXT PRIMARY KEY, value TEXT); INSERT INTO settings VALUES ('last_version', '\"0.9.0\"')");
  /** Try to save the state. @returns {Promise<boolean>} */
  const save = () => beforeUpdateTryEncrypted(db, backups, () => '2026-12-23', '1.0.0', { names: true });
  breakWrites('ENOSPC', '.names');
  const failed = await save(), left = files(backups);
  heal();
  ok(failed === false && !left.length, `Stand vor dem Umstieg: ohne Markierung bleibt keine Kopie liegen (${failed}, ${left.length} Dateien ${left.join()})`);
  const again = await save();
  ok(again === true && files(backups).some((f) => f.includes('names')), `Stand vor dem Umstieg: nach freiem Platz mit Markierung (${files(backups).join()})`);
  db.close();
}

/** The database from the Home Assistant copy: a half copy must not become the database. */
async function haCopy() {
  const dir = tempDir('lh-ha-'), file = path.join(dir, 'layerholm.db');
  const source = new DatabaseSync(path.join(dir, HA_COPY));
  source.exec('CREATE TABLE keep (x); INSERT INTO keep VALUES (42)');
  source.close();
  breakWrites('ENOSPC', 'layerholm.db');
  const code = await codeOf(() => databaseOpen(file));
  heal();
  ok(code === 'ENOSPC' && !fs.existsSync(file), `HA-Kopie: keine halbe Datenbank (${code}, ${files(dir).join()})`);
  const opened = databaseOpen(file);
  ok(opened.outHaCopy && opened.db.prepare('SELECT x FROM keep').get()?.x === 42, 'HA-Kopie: nach freiem Platz vollständig übernommen');
  opened.db.close();
}

/** The notification of a failed night names the cause in German. */
async function night() {
  /** @type {string[]} */ const reasons = [];
  const full = Object.assign(new Error('ENOSPC: no space left on device, write'), { code: 'ENOSPC' });
  await nightRun({ runBackup: () => Promise.reject(full), offsite: { run: () => Promise.resolve() }, todaysBackupExists: () => false,
    report: (r) => reasons.push(r) });
  ok(/der Speicher ist voll/.test(reasons.join()), `Nacht: Meldung nennt die Ursache auf Deutsch (${reasons.join()})`);
}

/**
 * Backups, restore, copy to a folder target and uploads against a running server.
 * @param {any} call API caller
 * @param {string} data data folder
 * @returns {Promise<void>}
 */
async function backups(call, data) {
  const dir = path.join(data, 'backups');
  ok((await call('POST', 'backups')).status === 201, 'Sicherung angelegt');
  /** Names and contents of everything in the backup folder. @returns {string} */
  const state = () => files(dir).map((f) => `${f}:${hash(path.join(dir, f))}`).join();
  const good = state();
  for (const [code, text] of [['ENOSPC', 'der Speicher ist voll'], ['EACCES', 'Schreibberechtigung'], ['EIO', 'Datenträger']]) {
    breakWrites(code, '.tar.tmp');
    const r = await call('POST', 'backups');
    heal();
    ok((r.status === 507 || r.status === 503) && r.body.error.includes(text), `Jetzt sichern, ${code}: Ursache auf Deutsch (${r.status} ${r.body.error})`);
    ok(state() === good, `Jetzt sichern, ${code}: die guten Sicherungen stehen unverändert da, nichts Halbes dazu (${files(dir).join()})`);
  }
  ok((await call('POST', 'backups')).status === 201, 'Jetzt sichern: nach freiem Platz wieder gut');
  breakWrites('ENOSPC', 'layerholm-media');
  fs.rmSync(path.join(dir, files(dir).find((f) => f.startsWith('layerholm-media')) || 'none'), { force: true });
  const made = await call('POST', 'backups');
  heal();
  const plan = await call('GET', 'backup-plan');
  ok(made.status === 201 && !files(dir).some((f) => f.startsWith('layerholm-media')), `Medienpaket: fehlt, Sicherung selbst gelungen (${made.status})`);
  ok(/Fotos und Clips sind seit/.test(JSON.stringify(plan.body)), 'Medienpaket: die Übersicht sagt, dass Fotos und Clips fehlen');
}

/**
 * Restore with a full disk changes nothing.
 * @param {any} call
 * @param {string} data
 * @returns {Promise<void>}
 */
async function restore(call, data) {
  const list = (await call('GET', 'backups')).body, name = list.find((/** @type {any} */ b) => !b.media).name;
  ok((await call('POST', 'projects', { name: 'Nach der Sicherung' })).status < 300, 'Projekt nach der Sicherung angelegt');
  for (const [code, part] of [['ENOSPC', '.restore-'], ['SQL', 'VACUUM INTO']]) {
    breakWrites(code, part);
    const r = await call('POST', `backups/${encodeURIComponent(name)}/restore`, {});
    heal();
    const kept = JSON.stringify((await call('GET', 'projects')).body).includes('Nach der Sicherung');
    ok(r.status !== 200 && r.status !== 500 && kept, `Zurückspielen (${part}): abgebrochen, Daten unverändert (${r.status} ${r.body.error})`);
  }
  ok(!files(path.join(data, 'backups')).some((f) => f.startsWith('.restore-')), 'Zurückspielen: keine Arbeitsdateien übrig');
  ok((await call('POST', `backups/${encodeURIComponent(name)}/restore`, {})).status === 200, 'Zurückspielen: nach freiem Platz gelungen');
}

/**
 * Copy to a folder as network target.
 * @param {any} call
 * @returns {Promise<void>}
 */
async function copyTarget(call) {
  const target = tempDir('lh-nas-');
  const set = await call('PUT', 'offsite', { enabled: true, target });
  ok(set.status === 200, `Ziel-Ordner eingetragen (${set.status} ${set.body.error || ''})`);
  ok((await call('POST', 'offsite/run')).status === 200, 'Kopie gelungen');
  const name = files(target).find((f) => f.endsWith('.tar')) || '', good = name && hash(path.join(target, name));
  for (const [code, text] of [['ENOSPC', 'der Speicher ist voll'], ['EIO', 'Datenträger']]) {
    breakWrites(code, path.basename(target));
    const r = await call('POST', 'offsite/run');
    heal();
    const status = (await call('GET', 'offsite')).body.status;
    ok(r.status === 400 && status.ok === false && status.error.includes(text), `Kopie, ${code}: Status nennt die Ursache (${status.error})`);
    ok(hash(path.join(target, name)) === good && !files(target).some((f) => f.endsWith('.part')), `Kopie, ${code}: die alte Kopie bleibt ganz (${files(target).join()})`);
  }
  ok((await call('POST', 'offsite/run')).status === 200 && (await call('GET', 'offsite')).body.status.ok === true, 'Kopie: erholt sich');
}

/**
 * Uploads of print files and models, and moving the library.
 * @param {any} call
 * @param {string} data
 * @returns {Promise<void>}
 */
async function uploads(call, data) {
  const stl = Buffer.from('solid t\nendsolid t\n'), raw = 'application/octet-stream';
  for (const route of ['library/upload?name=Holder.stl', 'printfiles/upload?name=part.gcode']) {
    breakWrites('ENOSPC', route.startsWith('library') ? 'library' : 'printfiles');
    const r = await call('POST', route, stl, 'a', raw);
    heal();
    ok(r.status === 507 && r.body.error.includes('der Speicher ist voll'), `${route}: Ursache auf Deutsch (${r.status} ${r.body.error})`);
    const again = await call('POST', route, stl, 'a', raw);
    ok(again.status === 201, `${route}: nach freiem Platz gespeichert (${again.status})`);
  }
  ok(!files(path.join(data, 'library')).some((f) => f.endsWith('.part')), 'Uploads: keine halben Dateien');
  await move(call, data);
}

/**
 * A move of the library that fails can be repeated.
 * @param {any} call
 * @param {string} data
 * @returns {Promise<void>}
 */
async function move(call, data) {
  const target = tempDir('lh-lib-');
  /** Wait for the end of the running job. @returns {Promise<any>} */
  const done = async () => {
    let job;
    await waitUntil(async () => !(job = (await call('GET', 'library/job')).body.job)?.running);
    return job;
  };
  const model = fs.readdirSync(path.join(data, 'library')).find((n) => /^\d+$/.test(n));
  breakWrites('ENOSPC', `${path.basename(target)}/${model}`); // not the writability check of the folder, only the copy
  await call('POST', 'library/relocate', { path: target });
  const failed = await done();
  heal();
  ok(/der Speicher ist voll/.test(JSON.stringify(failed)) && !files(target).length, `Umzug: Ursache genannt, halbe Kopie weg (${JSON.stringify(failed).slice(0, 160)})`);
  const second = await call('POST', 'library/relocate', { path: target });
  await done();
  ok(second.status === 200 && files(target).some((f) => f.endsWith('Holder.stl')), `Umzug: zweiter Versuch gelingt (${second.status})`);
}

/** The move to the English names at startup fails: German message, database and folders as before, next start fine. */
async function startSwitch() {
  const data = tempDir('lh-switch-');
  fs.copyFileSync(path.join(TESTS, 'fixtures', 'old-state', 'names-old.db'), path.join(data, 'layerholm.db'));
  /** Names of all tables of the database. @returns {string} */
  const tables = () => {
    const db = new DatabaseSync(path.join(data, 'layerholm.db'));
    try { return String(db.prepare("SELECT group_concat(name) AS n FROM sqlite_master WHERE type = 'table'").get()?.n); } finally { db.close(); }
  };
  const before = tables(), env = { NODE_OPTIONS: `--import=${PRELOAD}`, WRITE_FAULT_FILE: control };
  breakWrites('SQL', 'PRAGMA user_version');
  const s = await startServer({ data, env, keepData: true });
  heal();
  const log = s.log();
  await s.stop();
  ok(!s.isReady && /konnte beim Start nicht angepasst werden \(der Speicher ist voll/.test(log), `Start: Meldung auf Deutsch (${log.trim().split('\n').pop()?.slice(0, 200)})`);
  ok(tables() === before, 'Start: die Datenbank ist wie vorher');
  const next = await startServer({ data, env, keepData: true });
  ok(next.isReady && tables() !== before, 'Start: nach freiem Platz läuft der Umstieg');
  await next.stop();
}

try {
  for (const part of [photos, stateBefore, haCopy, night]) await part();
  const s = await startServer({ env: { NODE_OPTIONS: `--import=${PRELOAD}`, WRITE_FAULT_FILE: control } });
  try {
    const call = client(s.H);
    const account = { name: 'chef', password: crypto.randomBytes(9).toString('hex') };
    await call('POST', 'auth/setup', account);
    await setFeatures(call, { library: true });
    await backups(call, s.data);
    await restore(call, s.data);
    await call('POST', 'auth/login', account); // a restore signs everyone out
    await copyTarget(call);
    await uploads(call, s.data);
  } finally { await s.stop(); }
  await startSwitch();
} catch (err) {
  ok(false, `Abbruch: ${err.stack || err.message}`);
} finally { heal(); }
