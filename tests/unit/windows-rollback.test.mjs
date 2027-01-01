// german-all: allow legacy names (old switch names and old script names are the test data)
// Windows way back (owner 15.12.2026, run 12 l12-win): tools/windows/rollback-windows.ps1 swaps app and app.old like install.sh --rollback. A previous version
// since v2026.12.26 finds the database, the folders and the service files as they are. The script runs here against dummy folders (app, app.old, data folder)
// with the real names-rollback.js; the service executable is a .cmd that only logs its calls.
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
import { dataNow, versionFolders } from './rollback-fixture.mjs';
import { openDb } from '../../layerholm/gateway/lib/db.js';
import { tempDir } from '../../tools/temp-run.mjs';
import { PS } from './shell-probe.helpers.mjs';

const SCRIPT = path.join(import.meta.dirname, '..', '..', 'tools', 'windows', 'rollback-windows.ps1');
const ALIASES = fileURLToPath(new URL('../../layerholm/legacy/aliases-p1.tsv', import.meta.url));
const SERVICE_XML = '<service>\n  <env name="PORT" value="3000"/>\n  <env name="DATA_DIR" value="__DATA__"/>\n'
  + '  <env name="GATEWAY_URL" value="http://127.0.0.1:3101"/>\n  <env name="GATEWAY_KEY_FILE" value="k.json"/>\n</service>';

/**
 * State after the update: new version in app (real lib), previous version in app.old, data folder, stub service executable.
 * @returns {{ root: string, data: string, live: string, log: string }}
 */
function setup() {
  const root = tempDir('lh-win-'), data = path.join(root, 'data'), app = path.join(root, 'app'), alt = path.join(root, 'app.old');
  for (const d of [data, app, alt]) fs.mkdirSync(d, { recursive: true });
  versionFolders(app, alt);
  fs.writeFileSync(path.join(root, 'layerholm-service.xml'), SERVICE_XML.replace('__DATA__', data));
  fs.writeFileSync(path.join(root, 'dienst.cmd'), '@echo %* >> "%~dp0dienst.log"\r\n');
  const live = dataNow(data);
  return { root, data, live, log: path.join(root, 'dienst.log') };
}

/**
 * Run the script against the dummy install folder.
 * @param {ReturnType<typeof setup>} s state
 * @param {string[]} flags switches, e.g. ['-Yes']
 * @param {{ input?: string }} [opt] text for stdin
 * @param {string} [script] script to start (default: the way-back script)
 * @returns {{ status: number|null, out: string }}
 */
function run(s, flags, { input = '' } = {}, script = SCRIPT) {
  const own = ['-Program', s.root, '-Node', process.execPath, '-ServiceExe', path.join(s.root, 'dienst.cmd'), '-NoHealthTest'];
  const args = ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', script, ...own, ...flags];
  const r = spawnSync('powershell.exe', args, { timeout: 300000, encoding: 'utf8', input });
  return { status: r.status, out: `${r.stdout}${r.stderr}` };
}

/** @param {string} root install folder @param {string} file file inside @returns {string} content */
const read = (root, file) => fs.readFileSync(path.join(root, file), 'utf8');
const OPT = { skip: !PS && 'kein PowerShell' };

test('Gegenprobe: kennt app.old die neuen Namen, wird nur getauscht, Datenbank und Dienstdatei bleiben', OPT, async () => {
  const s = setup();
  const before = fs.readFileSync(s.live);
  const r = run(s, ['-Yes']);
  assert.equal(r.status, 0, r.out);
  assert.ok(before.equals(fs.readFileSync(s.live)), 'nichts zurückgespielt');
  assert.ok(fs.existsSync(path.join(s.data, 'printfiles')));
  assert.equal(read(s.root, 'app/VERSION'), 'alt');
  assert.match(read(s.root, 'layerholm-service.xml'), /GATEWAY_URL/);
});

test('a previous version under the folder name of an older setup is used, and the version put aside gets the new name', OPT, async () => {
  const s = setup();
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
  const s = setup();
  fs.rmSync(path.join(s.root, 'app.old'), { recursive: true });
  const r = run(s, ['-Yes']);
  assert.equal(r.status, 1, r.out);
  assert.match(r.out, /keine vorige Fassung/);
  assert.equal(read(s.root, 'app/VERSION'), 'neu');
});

test('E1a: der alte Name zurueck-windows.ps1 leitet an rollback-windows.ps1 weiter (Schalter und Rückgabewert kommen an)', OPT, async () => {
  const s = setup();
  const r = run(s, ['-Check'], {}, path.join(import.meta.dirname, '..', '..', 'tools', 'windows', 'legacy', 'zurueck-windows.ps1'));
  assert.equal(r.status, 0, r.out);
  assert.match(r.out, /nichts zu tun/, 'dieselbe Meldung wie beim neuen Namen');
  assert.equal(read(s.root, 'app/VERSION'), 'neu', 'nichts getauscht');
});

/**
 * Like run(), but with the old German parameter names (before R32 E1c-a).
 * @param {ReturnType<typeof setup>} s state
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
  const s = setup();
  const r = runOld(s, ['-Pruefen']);
  assert.equal(r.status, 0, r.out);
  assert.match(r.out, /nichts zu tun/, 'dieselbe Warnung wie mit -Check');
  assert.match(r.out, /Der Schalter -Pruefen ist veraltet, bitte -Check verwenden/);
  assert.match(r.out, /Der Schalter -Programm ist veraltet, bitte -Program verwenden/);
  const rows = read(s.data, 'legacy-names.tsv').trim().split('\n').map((z) => z.split('\t'));
  assert.deepEqual(rows.map((z) => z.slice(1)).sort(), [['-DienstExe', '-ServiceExe'], ['-KeinGesundTest', '-NoHealthTest'], ['-Programm', '-Program'], ['-Pruefen', '-Check']]);
  assert.match(rows[0][0], /^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\dZ$/);
  assert.equal(read(s.root, 'app/VERSION'), 'neu', 'nichts getauscht');
});

test('E1c-a Gegenprobe: mit den neuen Namen kein Hinweis und kein Vermerk; ohne die Aliase scheitert der alte Name', OPT, async () => {
  const s = setup();
  const fresh = run(s, ['-Check']);
  assert.equal(fresh.status, 0, fresh.out);
  assert.doesNotMatch(fresh.out, /veraltet/);
  assert.ok(!fs.existsSync(path.join(s.data, 'legacy-names.tsv')));
  const bare = path.join(s.root, 'rollback-ohne-alias.ps1');
  fs.writeFileSync(bare, fs.readFileSync(SCRIPT, 'utf8').replace(/\[Alias\('[^']+'\)\]/g, ''));
  const r = runOld(s, ['-Pruefen'], bare);
  assert.notEqual(r.status, 0, 'ohne Alias ist -Programm ein unbekannter Parameter');
});

for (const flags of [['-Yes'], ['-Auto'], ['-Check']]) {
  test(`${flags[0]} refuses a previous version from before the beta: nothing swapped, nothing changed`, OPT, async () => {
    const s = setup();
    fs.rmSync(path.join(s.root, 'app.old', 'lib', 'db', 'names-migration.js'));
    const before = fs.readFileSync(s.live);
    const r = run(s, flags);
    assert.equal(r.status, 1, r.out);
    assert.match(r.out, /26\.12\.2026[\s\S]*v2026\.12\.29/);
    assert.equal(read(s.root, 'app/VERSION'), 'neu');
    assert.ok(before.equals(fs.readFileSync(s.live)));
    assert.ok(!fs.existsSync(s.log), 'no service was stopped');
  });
}

// ---- rbfix: the gateway database has a newer schema than app.old reads ----
// The way back turns it, with the NEW program, to that schema (gateway\\server.js --names-back-for).
// NOT TESTED ON REAL WINDOWS SERVICES (the service executables are stubs): the logic and the real tools run.

/**
 * Gateway on top of setup(): new program in app/gateway (real code), app.old/gateway with the given schema, database at schema 7 in the data folder named in the service file.
 * @param {number} previousSchema schema the previous gateway reads
 * @returns {Promise<ReturnType<typeof setup> & { dir: string }>}
 */
async function setupGateway(previousSchema) {
  const s = setup();
  const dir = path.join(s.root, 'pforte-daten');
  fs.mkdirSync(dir, { recursive: true });
  const db = openDb(path.join(dir, 'gateway.db'));
  db.exec("INSERT INTO accounts (id, ext_id, name, name_lower, pass_hash, status, created_at) VALUES ('k1', 7, 'Anna', 'anna', 'h', 'active', 100)");
  db.exec("INSERT INTO wishes (ref, account_id, title, state, created_at, updated_at) VALUES ('w1', 'k1', 'Vase', 'query', 1, 2)");
  db.exec('PRAGMA user_version = 7; PRAGMA wal_checkpoint(TRUNCATE)');
  db.close();
  fs.cpSync(path.join(import.meta.dirname, '..', '..', 'layerholm', 'gateway'), path.join(s.root, 'app', 'gateway'), { recursive: true });
  fs.mkdirSync(path.join(s.root, 'app.old', 'gateway', 'lib'), { recursive: true });
  fs.writeFileSync(path.join(s.root, 'app.old', 'gateway', 'server.js'), '// alt\n');
  const versions = `export const SCHEMA_VERSION = ${previousSchema};\nexport const VALUES_VERSION = 3;\n`;
  fs.writeFileSync(path.join(s.root, 'app.old', 'gateway', 'lib', 'db-schema.js'), versions);
  fs.writeFileSync(path.join(s.root, 'layerholm-gateway-service.xml'), `<service>\n  <env name="GATEWAY_DATA_DIR" value="${dir}"/>\n</service>`);
  return { ...s, dir };
}

/** @param {string} dir gateway data folder @returns {number} schema number of the database */
function gatewaySchema(dir) {
  const db = new DatabaseSync(path.join(dir, 'gateway.db'), { readOnly: true });
  try { return Number(db.prepare('PRAGMA user_version').get().user_version); } finally { db.close(); }
}

for (const flag of ['-Yes', '-Auto']) {
  test(`rbfix: ${flag} brings the Pforte database to the schema of the previous Pforte (all data stays)`, OPT, async () => {
    const s = await setupGateway(6);
    const r = run(s, [flag]);
    assert.equal(r.status, 0, r.out);
    assert.equal(gatewaySchema(s.dir), 6);
    assert.equal(read(s.root, 'app/VERSION'), flag === '-Yes' ? 'alt' : 'neu');
  });
}

test('rbfix: counter-check: a previous Pforte that reads the schema keeps the database', OPT, async () => {
  const s = await setupGateway(7);
  assert.equal(run(s, ['-Yes']).status, 0);
  assert.equal(gatewaySchema(s.dir), 7);
});

test('rbfix: a failing Pforte step swaps nothing and the new version runs on', OPT, async () => {
  const s = await setupGateway(6);
  fs.writeFileSync(path.join(s.dir, 'gateway.db'), 'this is not a database');
  const r = run(s, ['-Yes']);
  assert.equal(r.status, 1, r.out);
  assert.match(r.out, /Es wurde nichts getauscht/);
  assert.equal(read(s.root, 'app/VERSION'), 'neu');
  assert.deepEqual(read(s.root, 'dienst.log').trim().split(/\r?\n/).map((z) => z.trim()), ['stop', 'start']);
});

// rel-win (17.12.2026): on the Windows test VM the window of the way back showed the umlauts and sharp s of names-rollback.js as garbage characters:
// node writes UTF-8, the German console reads code page 850. The script now sets UTF-8 for a real console (not for redirected output).
// Source text only (a code page needs a real console window); the real check was a run in the logged-in session of the Windows test machine.
// source guard: the console code page only takes effect in a real console window, which a test run does not have (its output is redirected)
test('way back: a real console gets UTF-8, redirected output is left alone', () => {
  const text = fs.readFileSync(SCRIPT, 'utf8');
  assert.match(text, /if \(-not \[Console\]::IsOutputRedirected\) \{ \[Console\]::OutputEncoding = New-Object Text\.UTF8Encoding\(\$false\) \}/);
  assert.ok(text.indexOf('OutputEncoding') < text.indexOf('--names-back-for', text.indexOf('$AppDir =')), 'set before the tool runs');
});
