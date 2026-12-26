// german-all: allow legacy names (rollback to the old version: old service files, old variable names, old data names are the test data)
// Windows way back (owner 15.12.2026, run 12 l12-win): tools/windows/rollback-windows.ps1 swaps app and app.old like install.sh --rollback.
// If app.old does not know the new names (no lib/db/names-migration.js), the data state from before the update is restored first (names-rollback.js),
// the old variable names go back into the service files, and without password / copy nothing is swapped. The script runs here against dummy
// folders (app, app.old, data folder) with the real names-rollback.js; the service executable is a .cmd that only logs its calls.
// NOT TESTED ON REAL WINDOWS SERVICES (WinSW, icacls): only the logic. Counter-check: without rollback-windows.ps1 every test here is red.
// Run: node --test tests/unit/windows-rollback.test.mjs
import { fileURLToPath } from 'node:url';
import { OLD_FOLDER_SUFFIXES } from '../legacy/german-data.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { DatabaseSync } from 'node:sqlite';
import { PASSWORD, dataAfterUpdate, versionFolders, look, addEnglishRows, words } from './rollback-fixture.mjs';
import { NAMES_VERSION } from '../../layerholm/lib/db/names-migration.js';
import { openDb } from '../../layerholm/gateway/lib/db.js';
import { tempDir } from '../../tools/temp-run.mjs';
import { PS } from './shell-probe.helpers.mjs';

const SCRIPT = path.join(import.meta.dirname, '..', '..', 'tools', 'windows', 'rollback-windows.ps1');
const ALIASES = fileURLToPath(new URL('../../layerholm/legacy/aliases-p1.tsv', import.meta.url));
const SERVICE_XML = '<service>\n  <env name="PORT" value="3000"/>\n  <env name="DATA_DIR" value="__DATA__"/>\n'
  + '  <env name="GATEWAY_URL" value="http://127.0.0.1:3101"/>\n  <env name="GATEWAY_KEY_FILE" value="k.json"/>\n</service>';

/**
 * State after the update: new version in app (real lib), previous version in app.old, migrated data folder, stub service executable.
 * @param {{ encrypted?: boolean, previousKnows?: boolean|number }} opt previousKnows: a number is the NAMES_VERSION of app.old
 * @returns {Promise<{ root: string, data: string, live: string, log: string }>}
 */
async function setup({ encrypted = false, previousKnows = false } = {}) {
  const root = tempDir('lh-win-'), data = path.join(root, 'data'), app = path.join(root, 'app'), alt = path.join(root, 'app.old');
  for (const d of [data, app, alt]) fs.mkdirSync(d, { recursive: true });
  versionFolders(app, alt, previousKnows);
  fs.writeFileSync(path.join(root, 'layerholm-service.xml'), SERVICE_XML.replace('__DATA__', data));
  fs.writeFileSync(path.join(root, 'dienst.cmd'), '@echo %* >> "%~dp0dienst.log"\r\n');
  const live = await dataAfterUpdate(data, encrypted);
  return { root, data, live, log: path.join(root, 'dienst.log') };
}

/**
 * Run the script against the dummy install folder.
 * @param {Awaited<ReturnType<typeof setup>>} s state
 * @param {string[]} flags switches, e.g. ['-Yes']
 * @param {{ password?: boolean, input?: string }} [opt] password in the environment, text for stdin
 * @param {string} [script] script to start (default: the way-back script)
 * @returns {{ status: number|null, out: string }}
 */
function run(s, flags, { password = false, input = '' } = {}, script = SCRIPT) {
  const own = ['-Program', s.root, '-Node', process.execPath, '-ServiceExe', path.join(s.root, 'dienst.cmd'), '-NoHealthTest'];
  const args = ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', script, ...own, ...flags];
  const env = { ...process.env, LAYERHOLM_BACKUP_PASSWORD: password ? PASSWORD : '' };
  const r = spawnSync('powershell.exe', args, { timeout: 300000, encoding: 'utf8', env, input });
  return { status: r.status, out: `${r.stdout}${r.stderr}` };
}

/** @param {string} root install folder @param {string} file file inside @returns {string} content */
const read = (root, file) => fs.readFileSync(path.join(root, file), 'utf8');
const OPT = { skip: !PS && 'kein PowerShell' };

test('-Check: warnt mit Zeitpunkt, ändert nichts, hält keinen Dienst an', OPT, async () => {
  const s = await setup();
  const before = fs.readFileSync(s.live);
  const r = run(s, ['-Check']);
  assert.equal(r.status, 0, r.out);
  assert.match(r.out, /ACHTUNG: .*gesichert am \d{2}\.\d{2}\.\d{4} \d{2}:\d{2}\)/);
  assert.ok(!/veraltet/.test(r.out), 'the script sends a current tool the current switch names');
  assert.ok(before.equals(fs.readFileSync(s.live)));
  assert.equal(read(s.root, 'app/VERSION'), 'neu');
  assert.ok(!fs.existsSync(s.log));
});

test('-Yes mit verschlüsselter Kopie und Passwort: alter Datenstand, alte Ordner, alte Namen in den Dienstdateien, Fassungen getauscht', OPT, async () => {
  const s = await setup({ encrypted: true });
  const r = run(s, ['-Yes'], { password: true });
  assert.equal(r.status, 0, r.out);
  assert.deepEqual(look(s.live), { version: 0, guests: true, encryptionKey: true }, 'Stand vor dem Update, Verschlüsselung an, Pforten-Gäste da');
  assert.ok(fs.existsSync(path.join(s.data, 'druckdateien', 'x.txt')) && !fs.existsSync(path.join(s.data, 'printfiles')));
  assert.equal(read(s.root, 'app/VERSION'), 'alt');
  assert.equal(read(s.root, 'app.old/VERSION'), 'neu');
  assert.ok(!fs.existsSync(path.join(s.root, 'app.swap')));
  const xml = read(s.root, 'layerholm-service.xml');
  assert.match(xml, /<env name="PFORTE_URL" value="http:\/\/127\.0\.0\.1:3101"\/>/);
  assert.match(xml, /<env name="PFORTE_SCHLUESSEL"/);
  assert.doesNotMatch(xml, /GATEWAY_/);
  assert.match(xml, /<env name="PORT" value="3000"\/>/, 'Namen ohne Umstieg bleiben');
  assert.ok(fs.existsSync(path.join(s.root, 'layerholm-service.xml.before-rollback')), 'Kopie vor dem Umschreiben');
  assert.ok(fs.readdirSync(path.join(s.data, 'backups')).some((f) => /^vorher-rueckweg-.*\.db$/.test(f)), 'laufender Stand liegt beiseite');
  assert.deepEqual(read(s.root, 'dienst.log').trim().split(/\r?\n/).map((z) => z.trim()), ['stop', 'start']);
});

test('-Yes mit verschlüsselter Kopie ohne Passwort: nichts getauscht, Datenbank unberührt, neue Fassung läuft wieder', OPT, async () => {
  const s = await setup({ encrypted: true });
  const before = fs.readFileSync(s.live);
  const r = run(s, ['-Yes']);
  assert.equal(r.status, 5, r.out);
  assert.match(r.out, /Es wurde nichts getauscht/);
  assert.ok(before.equals(fs.readFileSync(s.live)));
  assert.equal(read(s.root, 'app/VERSION'), 'neu');
  assert.equal(read(s.root, 'app.old/VERSION'), 'alt');
  assert.ok(!fs.existsSync(path.join(s.root, 'app.swap')));
  assert.match(read(s.root, 'layerholm-service.xml'), /GATEWAY_URL/, 'Dienstdatei unverändert');
  assert.deepEqual(read(s.root, 'dienst.log').trim().split(/\r?\n/).map((z) => z.trim()), ['stop', 'start'], 'Dienst angehalten und wieder gestartet');
});

test('ohne -Yes und ohne Bestätigung: nichts geändert (Rückgabe 2)', OPT, async () => {
  const s = await setup();
  const before = fs.readFileSync(s.live);
  const r = run(s, [], { input: 'nein\r\n' });
  assert.equal(r.status, 2, r.out);
  assert.ok(before.equals(fs.readFileSync(s.live)));
  assert.equal(read(s.root, 'app/VERSION'), 'neu');
  assert.ok(!fs.existsSync(s.log));
});

test('Gegenprobe: kennt app.old die neuen Namen, wird nur getauscht, Datenbank und Dienstdatei bleiben', OPT, async () => {
  const s = await setup({ previousKnows: true });
  const before = fs.readFileSync(s.live);
  const r = run(s, ['-Yes']);
  assert.equal(r.status, 0, r.out);
  assert.ok(before.equals(fs.readFileSync(s.live)), 'nichts zurückgespielt');
  assert.ok(fs.existsSync(path.join(s.data, 'printfiles')));
  assert.equal(read(s.root, 'app/VERSION'), 'alt');
  assert.match(read(s.root, 'layerholm-service.xml'), /GATEWAY_URL/);
});

test('-Auto (Setup nach fehlgeschlagenem Update): Daten zurück, Rückgabe 20, kein Tausch, kein Dienstaufruf', OPT, async () => {
  const s = await setup({ encrypted: true });
  const r = run(s, ['-Auto'], { password: true });
  assert.equal(r.status, 20, r.out);
  assert.equal(look(s.live).version, 0);
  assert.equal(read(s.root, 'app/VERSION'), 'neu', 'den Tausch macht das Setup');
  assert.doesNotMatch(read(s.root, 'layerholm-service.xml'), /GATEWAY_URL/);
  assert.ok(!fs.existsSync(s.log));
});

test('-Auto ohne Passwort: Rückgabe 5, nichts geändert; kennt app.old die Namen: Rückgabe 0', OPT, async () => {
  const s = await setup({ encrypted: true });
  const before = fs.readFileSync(s.live);
  const r = run(s, ['-Auto']);
  assert.equal(r.status, 5, r.out);
  assert.ok(before.equals(fs.readFileSync(s.live)));
  const k = await setup({ previousKnows: true });
  assert.equal(run(k, ['-Auto']).status, 0);
});

test('a previous version under the folder name of an older setup is used, and the version put aside gets the new name', OPT, async () => {
  const s = await setup({ previousKnows: true });
  const before = path.join(s.root, `app${OLD_FOLDER_SUFFIXES['.old']}`);
  fs.renameSync(path.join(s.root, 'app.old'), before);
  fs.mkdirSync(path.join(s.root, 'app', 'legacy'), { recursive: true });
  fs.copyFileSync(ALIASES, path.join(s.root, 'app', 'legacy', 'aliases-p1.tsv'));
  fs.mkdirSync(path.join(s.root, 'app.old'));
  fs.writeFileSync(path.join(s.root, 'app.old', 'server.js'), '// stale');
  const r = run(s, ['-Yes']);
  assert.equal(r.status, 0, r.out);
  assert.equal(read(s.root, 'app/VERSION'), 'alt');
  assert.equal(read(s.root, 'app.old/VERSION'), 'neu');
  assert.ok(!fs.existsSync(before));
});

test('ohne app.old: Fehler, nichts geändert', OPT, async () => {
  const s = await setup();
  fs.rmSync(path.join(s.root, 'app.old'), { recursive: true });
  const r = run(s, ['-Yes']);
  assert.equal(r.status, 1, r.out);
  assert.match(r.out, /keine vorige Fassung/);
  assert.equal(read(s.root, 'app/VERSION'), 'neu');
});

test('-Auto -NoPrompt (silent setup) without password: exit 5, nothing changed', OPT, async () => {
  const s = await setup({ encrypted: true });
  const before = fs.readFileSync(s.live);
  const r = run(s, ['-Auto', '-NoPrompt']);
  assert.equal(r.status, 5, r.out);
  assert.ok(before.equals(fs.readFileSync(s.live)));
});

test('E1a: der alte Name zurueck-windows.ps1 leitet an rollback-windows.ps1 weiter (Schalter und Rückgabewert kommen an)', OPT, async () => {
  const s = await setup();
  const r = run(s, ['-Check'], {}, path.join(import.meta.dirname, '..', '..', 'tools', 'windows', 'legacy', 'zurueck-windows.ps1'));
  assert.equal(r.status, 0, r.out);
  assert.match(r.out, /ACHTUNG: .*gesichert am/, 'dieselbe Warnung wie beim neuen Namen');
  assert.equal(read(s.root, 'app/VERSION'), 'neu', 'nichts getauscht');
});

/**
 * Like run(), but with the old German parameter names (before R32 E1c-a).
 * @param {Awaited<ReturnType<typeof setup>>} s state
 * @param {string[]} flags old switches, e.g. ['-Pruefen']
 * @param {string} [script] script to start
 * @returns {{ status: number|null, out: string }}
 */
function runOld(s, flags, script = SCRIPT) {
  const own = ['-Programm', s.root, '-Node', process.execPath, '-DienstExe', path.join(s.root, 'dienst.cmd'), '-KeinGesundTest'];
  const r = spawnSync('powershell.exe', ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', script, ...own, ...flags], { timeout: 300000, encoding: 'utf8' });
  return { status: r.status, out: `${r.stdout}${r.stderr}` };
}

test('E1c-a: die alten Schalter (-Programm, -DienstExe, -KeinGesundTest, -Pruefen) gelten weiter, mit Hinweis und Vermerk für Mehr › Status', OPT, async () => {
  const s = await setup();
  const r = runOld(s, ['-Pruefen']);
  assert.equal(r.status, 0, r.out);
  assert.match(r.out, /ACHTUNG: .*gesichert am/, 'dieselbe Warnung wie mit -Check');
  assert.match(r.out, /Der Schalter -Pruefen ist veraltet, bitte -Check verwenden/);
  assert.match(r.out, /Der Schalter -Programm ist veraltet, bitte -Program verwenden/);
  const rows = read(s.data, 'legacy-names.tsv').trim().split('\n').map((z) => z.split('\t'));
  assert.deepEqual(rows.map((z) => z.slice(1)).sort(), [['-DienstExe', '-ServiceExe'], ['-KeinGesundTest', '-NoHealthTest'], ['-Programm', '-Program'], ['-Pruefen', '-Check']]);
  assert.match(rows[0][0], /^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\dZ$/);
  assert.equal(read(s.root, 'app/VERSION'), 'neu', 'nichts getauscht');
});

test('E1c-a Gegenprobe: mit den neuen Namen kein Hinweis und kein Vermerk; ohne die Aliase scheitert der alte Name', OPT, async () => {
  const s = await setup();
  const fresh = run(s, ['-Check']);
  assert.equal(fresh.status, 0, fresh.out);
  assert.doesNotMatch(fresh.out, /veraltet/);
  assert.ok(!fs.existsSync(path.join(s.data, 'legacy-names.tsv')));
  const bare = path.join(s.root, 'rollback-ohne-alias.ps1');
  fs.writeFileSync(bare, fs.readFileSync(SCRIPT, 'utf8').replace(/\[Alias\('[^']+'\)\]/g, ''));
  const r = runOld(s, ['-Pruefen'], bare);
  assert.notEqual(r.status, 0, 'ohne Alias ist -Programm ein unbekannter Parameter');
});

test('R32 E1c-b: das Werkzeug einer älteren Fassung kennt nur --vorige/--pruefen/--ja: das Skript liest es und schickt diese Namen', OPT, async () => {
  const s = await setup();
  const tool = path.join(s.root, 'app', 'lib', 'db', 'names-rollback.js');
  const modern = fs.readFileSync(tool, 'utf8');
  // an older tool: German switches only, no translation of old names
  const older = modern.replace(/^  args = legacyFlagsTranslate\(.*\n/m, '').replaceAll('--previous', '--vorige')
    .replaceAll("'--check'", "'--pruefen'").replaceAll("'--yes'", "'--ja'").replaceAll('--yes anhängen', '--ja anhängen');
  // source guard: false hit. Checks the older tool this test has just built; the script is then run against it
  assert.ok(!older.includes('--previous') && older.includes("'--vorige'"));
  fs.writeFileSync(tool, older);
  const direct = spawnSync(process.execPath, [tool, '--data', s.data, '--previous', path.join(s.root, 'app.old'), '--check'], { timeout: 300000, encoding: 'utf8' });
  assert.equal(direct.status, 1, 'Gegenprobe: neue Namen an das ältere Werkzeug sind ein Aufruffehler');
  const r = run(s, ['-Yes']);
  assert.equal(r.status, 0, r.out);
  assert.equal(read(s.root, 'app/VERSION'), 'alt');
  assert.deepEqual(look(s.live), { version: 0, guests: true, encryptionKey: true }, 'Datenstand von vor dem Update zurückgespielt (alte Namen, Pforten-Gäste da)');
});

// ---- rbfix: app.old knows the English table names but not the English values (NAMES_VERSION 1), and the gateway database is schema 6 ----
// The way back turns the stored values back in place and, with the NEW program, the gateway database to schema 5 (gateway\\server.js --names-back-for).
// NOT TESTED ON REAL WINDOWS SERVICES (the service executables are stubs): the logic and the real tools run.

test('rbfix: -Yes turns the values back in place when app.old knows only the table names; German words, user_version 1, versions swapped', OPT, async () => {
  const s = await setup({ previousKnows: 1 });
  addEnglishRows(s.live);
  const r = run(s, ['-Yes']);
  assert.equal(r.status, 0, r.out);
  const w = words(s.live);
  assert.ok(w.roles.includes('werkstatt') && w.roles.includes('ansicht') && !w.roles.includes('workshop'), `German role words (${w.roles})`);
  assert.deepEqual(w.spools, ['angebrochen']);
  assert.equal(w.version, 1);
  assert.equal(read(s.root, 'app/VERSION'), 'alt');
  assert.equal(read(s.root, 'app.old/VERSION'), 'neu');
  assert.ok(fs.existsSync(path.join(s.data, 'printfiles')), 'the previous version reads the new folder names');
  assert.deepEqual(read(s.root, 'dienst.log').trim().split(/\r?\n/).map((z) => z.trim()), ['stop', 'start']);
});

test('rbfix: -Auto (setup after a failed update) does the value step, exit 0, no swap', OPT, async () => {
  const s = await setup({ previousKnows: 1 });
  addEnglishRows(s.live);
  const r = run(s, ['-Auto']);
  assert.equal(r.status, 0, r.out);
  assert.deepEqual(words(s.live).spools, ['angebrochen']);
  assert.equal(read(s.root, 'app/VERSION'), 'neu', 'the setup swaps');
});

test('rbfix: counter-check: app.old that knows the values (the current NAMES_VERSION) keeps the English words', OPT, async () => {
  const s = await setup({ previousKnows: true });
  addEnglishRows(s.live);
  assert.equal(run(s, ['-Yes']).status, 0);
  assert.deepEqual(words(s.live).spools, ['opened']);
  assert.equal(words(s.live).version, NAMES_VERSION);
});

test('rbfix: -Check says that the values must be turned back, and changes nothing', OPT, async () => {
  const s = await setup({ previousKnows: 1 });
  addEnglishRows(s.live);
  const r = run(s, ['-Check']);
  assert.equal(r.status, 0, r.out);
  assert.match(r.out, /Werte: zurücksetzen nötig/);
  assert.deepEqual(words(s.live).spools, ['opened']);
});

/**
 * Gateway on top of setup(): new program in app/gateway (real code), app.old/gateway with the given schema, English database in the data folder named in the service file.
 * @param {number} previousSchema schema the previous gateway reads
 * @returns {Promise<Awaited<ReturnType<typeof setup>> & { dir: string }>}
 */
async function setupGateway(previousSchema) {
  const s = await setup({ previousKnows: 1 });
  const dir = path.join(s.root, 'pforte-daten');
  fs.mkdirSync(dir, { recursive: true });
  const db = openDb(path.join(dir, 'gateway.db'));
  db.exec("INSERT INTO accounts (id, ext_id, name, name_lower, pass_hash, status, created_at) VALUES ('k1', 7, 'Anna', 'anna', 'h', 'active', 100)");
  db.exec("INSERT INTO wishes (ref, account_id, title, state, created_at, updated_at) VALUES ('w1', 'k1', 'Vase', 'query', 1, 2)");
  db.exec('PRAGMA wal_checkpoint(TRUNCATE)');
  db.close();
  fs.cpSync(path.join(import.meta.dirname, '..', '..', 'layerholm', 'gateway'), path.join(s.root, 'app', 'gateway'), { recursive: true });
  fs.mkdirSync(path.join(s.root, 'app.old', 'gateway', 'lib'), { recursive: true });
  fs.writeFileSync(path.join(s.root, 'app.old', 'gateway', 'server.js'), '// alt\n');
  fs.writeFileSync(path.join(s.root, 'app.old', 'gateway', 'lib', 'db.js'), `const SCHEMA_VERSION = ${previousSchema};\n`);
  fs.writeFileSync(path.join(s.root, 'layerholm-gateway-service.xml'), `<service>\n  <env name="GATEWAY_DATA_DIR" value="${dir}"/>\n</service>`);
  return { ...s, dir };
}

/**
 * Schema number and the state word of the one wish in a gateway database.
 * @param {string} dir gateway data folder
 * @returns {{ schema: number, wish: string }}
 */
function gatewayState(dir) {
  const file = ['pforte.db', 'gateway.db'].map((n) => path.join(dir, n)).find((f) => fs.existsSync(f)) ?? '';
  const db = new DatabaseSync(file, { readOnly: true });
  try {
    const schema = Number(db.prepare('PRAGMA user_version').get().user_version);
    const row = db.prepare(schema >= 6 ? 'SELECT state AS v FROM wishes' : 'SELECT stand AS v FROM wuensche').get();
    return { schema, wish: String(row?.v) };
  } finally { db.close(); }
}

test('rbfix: -Yes brings the Pforte database back to schema 5 before the previous Pforte comes (all data stays)', OPT, async () => {
  const s = await setupGateway(5);
  const r = run(s, ['-Yes']);
  assert.equal(r.status, 0, r.out);
  assert.deepEqual(gatewayState(s.dir), { schema: 5, wish: 'rueckfrage' });
  assert.match(r.out, /zurück auf die deutschen Namen/);
  assert.equal(read(s.root, 'app/VERSION'), 'alt');
});

test('rbfix: -Auto brings the Pforte database back too', OPT, async () => {
  const s = await setupGateway(5);
  const r = run(s, ['-Auto']);
  assert.equal(r.status, 0, r.out);
  assert.equal(gatewayState(s.dir).schema, 5);
});

test('rbfix: counter-check: a previous Pforte that reads schema 6 keeps the database', OPT, async () => {
  const s = await setupGateway(6);
  assert.equal(run(s, ['-Yes']).status, 0);
  assert.deepEqual(gatewayState(s.dir), { schema: 6, wish: 'query' });
});

test('rbfix: a failing Pforte step swaps nothing and the new version runs on', OPT, async () => {
  const s = await setupGateway(5);
  fs.writeFileSync(path.join(s.dir, 'gateway.db'), 'this is not a database');
  const r = run(s, ['-Yes']);
  assert.equal(r.status, 1, r.out);
  assert.match(r.out, /Es wurde nichts getauscht/);
  assert.equal(read(s.root, 'app/VERSION'), 'neu');
  assert.deepEqual(read(s.root, 'dienst.log').trim().split(/\r?\n/).map((z) => z.trim()), ['stop', 'start']);
});

/**
 * E2 remainder: gateway data folder names. app (new) has gateway/, app.old has the given folder; both service files name their folder.
 * @param {'pforte'|'gateway'} previousFolder program folder of the previous version
 * @returns {Promise<Awaited<ReturnType<typeof setup>> & { gw: string, pf: string }>}
 */
async function setupFolderNames(previousFolder) {
  const s = await setup({ previousKnows: true });
  const [gw, pf] = [path.join(s.root, 'Layerholm-Gateway'), path.join(s.root, 'Layerholm-Pforte')];
  fs.mkdirSync(gw); fs.writeFileSync(path.join(gw, 'daten.txt'), 'Gäste');
  fs.mkdirSync(path.join(s.root, 'app', 'gateway')); fs.writeFileSync(path.join(s.root, 'app', 'gateway', 'server.js'), '// neu\n');
  fs.mkdirSync(path.join(s.root, 'app.old', previousFolder)); fs.writeFileSync(path.join(s.root, 'app.old', previousFolder, 'server.js'), '// alt\n');
  fs.writeFileSync(path.join(s.root, 'layerholm-gateway-service.xml'), `<service>\n  <env name="GATEWAY_DATA_DIR" value="${gw}"/>\n</service>`);
  fs.writeFileSync(path.join(s.root, 'layerholm-pforte-dienst.xml'), `<service>\n  <env name="PFORTE_DATA_DIR" value="${pf}"/>\n</service>`);
  return { ...s, gw, pf };
}

// not tested on real Windows
test('E2-Rest: Rückweg zur alten Pforte nennt den Datenordner Layerholm-Pforte, erneutes Tauschen wieder Layerholm-Gateway', OPT, async () => {
  const s = await setupFolderNames('pforte');
  let r = run(s, ['-Yes']);
  assert.equal(r.status, 0, r.out);
  assert.equal(read(s.root, 'app/VERSION'), 'alt');
  assert.equal(fs.readFileSync(path.join(s.pf, 'daten.txt'), 'utf8'), 'Gäste', 'Daten im Ordner mit dem alten Namen');
  assert.ok(!fs.existsSync(s.gw));
  assert.match(r.out, /Datenordner hei.t jetzt Layerholm-Pforte/);
  r = run(s, ['-Yes']); // back to the new version again
  assert.equal(r.status, 0, r.out);
  assert.equal(read(s.root, 'app/VERSION'), 'neu');
  assert.equal(fs.readFileSync(path.join(s.gw, 'daten.txt'), 'utf8'), 'Gäste');
  assert.ok(!fs.existsSync(s.pf));
});

test('E2-Rest Gegenprobe: vorige Fassung kennt Layerholm-Gateway, Ordner bleibt; liegen beide da, wird nichts gemischt', OPT, async () => {
  const s = await setupFolderNames('gateway');
  assert.equal(run(s, ['-Yes']).status, 0);
  assert.ok(fs.existsSync(path.join(s.gw, 'daten.txt')) && !fs.existsSync(s.pf));
  const t = await setupFolderNames('pforte');
  fs.mkdirSync(t.pf); fs.writeFileSync(path.join(t.pf, 'andere.txt'), 'x');
  assert.equal(run(t, ['-Yes']).status, 0);
  assert.ok(fs.existsSync(path.join(t.gw, 'daten.txt')) && fs.existsSync(path.join(t.pf, 'andere.txt')), 'beide bleiben unberührt');
});

// rel-win (17.12.2026): on the Windows test VM the window of the way back showed the umlauts and sharp s of names-rollback.js as garbage characters:
// node writes UTF-8, the German console reads code page 850. The script now sets UTF-8 for a real console (not for redirected output).
// Source text only (a code page needs a real console window); the real check was a run in the logged-in session of the Windows test machine.
// source guard: the console code page only takes effect in a real console window, which a test run does not have (its output is redirected)
test('way back: a real console gets UTF-8, redirected output is left alone', () => {
  const text = fs.readFileSync(SCRIPT, 'utf8');
  assert.match(text, /if \(-not \[Console\]::IsOutputRedirected\) \{ \[Console\]::OutputEncoding = New-Object Text\.UTF8Encoding\(\$false\) \}/);
  assert.ok(text.indexOf('OutputEncoding') < text.indexOf('names-rollback.js', text.indexOf('$AppDir')), 'set before the tool runs');
});
