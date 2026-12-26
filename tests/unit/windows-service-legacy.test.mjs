// german-all: allow legacy names (tests the update from the Windows setup that still shipped layerholm-dienst.exe and LIZENZEN-WINDOWS.txt)
// Service shell rename (22.12.2026): layerholm-dienst.exe -> layerholm-service.exe, LIZENZEN-WINDOWS.txt -> LICENSES-WINDOWS.txt.
// The service id stays "Layerholm". The update removes the service with the old shell, deletes the old files and installs the service with the new one.
// Counter-check: with the old layerholm.iss / build.ps1 / rollback-windows.ps1 every test here is red.
// The real behaviour (service removed, new one running) is proved on the Windows test VM; here the script text and the way-back script are checked.
// Run: node --test tests/unit/windows-service-legacy.test.mjs
// source guard (file): the Inno script and build script cannot be built or run here; these names decide which service an update stops and installs
// (the way-back script is run for real in the last test)
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { tempDir } from '../../tools/temp-run.mjs';
import { PS } from './shell-probe.helpers.mjs';

const ROOT = fileURLToPath(new URL('../..', import.meta.url));
/**
 * Text file of the repository.
 * @param {string} rel path from the repository root
 * @returns {string} content
 */
function read(rel) { return fs.readFileSync(path.join(ROOT, rel), 'utf8'); }
const ISS = read('tools/windows/layerholm.iss');
/**
 * Lines of one section of layerholm.iss without comment lines.
 * @param {string} name section name without brackets
 * @returns {string[]} lines
 */
function SECTION(name) {
  const start = ISS.indexOf(`[${name}]`);
  const next = ISS.indexOf('\n[', start + 1);
  return ISS.slice(start, next === -1 ? undefined : next).split(/\r?\n/).filter((z) => !z.startsWith(';'));
}

test('setup and build ship layerholm-service.exe and LICENSES-WINDOWS.txt', () => {
  const files = SECTION('Files').join('\n');
  assert.match(files, /Source: "\{#Stage\}\\layerholm-service\.exe"; DestDir: "\{app\}"; Flags: ignoreversion; AfterInstall: WriteServiceXml/);
  assert.match(files, /Source: "\{#Stage\}\\LICENSES-WINDOWS\.txt"/);
  assert.doesNotMatch(files, /layerholm-dienst|LIZENZEN-WINDOWS/);
  const build = read('tools/windows/build.ps1');
  assert.match(build, /\$Stage\\layerholm-service\.exe/);
  assert.match(build, /\$Stage\\LICENSES-WINDOWS\.txt/);
  assert.doesNotMatch(build, /layerholm-dienst|LIZENZEN-WINDOWS/);
  assert.match(ISS, /SaveStringsToUTF8File\(ExpandConstant\('\{app\}\\layerholm-service\.xml'\)/);
});

test('[Run] installs and starts the service with the new shell, never with the old one', () => {
  const run = SECTION('Run').join('\n');
  assert.match(run, /Filename: "\{app\}\\layerholm-service\.exe"; Parameters: "install"/);
  assert.match(run, /Filename: "\{app\}\\layerholm-service\.exe"; Parameters: "start"/);
  assert.doesNotMatch(run, /layerholm-dienst/);
});

test('[InstallDelete] removes the old shell, its description, copies and the old licence file', () => {
  const del = SECTION('InstallDelete').join('\n');
  for (const f of ['layerholm-dienst.exe', 'layerholm-dienst.xml', 'layerholm-dienst.xml.before-rollback', 'layerholm-dienst.xml.vor-rueckweg', 'LIZENZEN-WINDOWS.txt']) {
    assert.ok(del.includes(`Type: files; Name: "{app}\\${f}"`), f);
  }
});

test('the update removes the service with whichever shell is there (new name first, old name as fallback)', () => {
  assert.match(ISS, /function ServiceShell\(Folder: String\): String;/);
  const fn = ISS.slice(ISS.indexOf('function ServiceShell'), ISS.indexOf('// Checks for [UninstallRun]'));
  assert.ok(fn.indexOf('layerholm-service.exe') < fn.indexOf('layerholm-dienst.exe'), 'new name is looked for first');
  const remove = ISS.slice(ISS.indexOf('procedure ServiceRemove'), ISS.indexOf('function PrepareToInstall'));
  assert.match(remove, /Shell := ServiceShell\(Folder\);/);
  assert.match(remove, /Exec\(Shell, 'stop'/);
  assert.match(remove, /Exec\(Shell, 'uninstall'/);
  assert.doesNotMatch(remove, /layerholm-dienst/);
});

test('the uninstaller stops and removes the service with the new shell, and with the old one only if that is what is there', () => {
  const un = SECTION('UninstallRun').join('\n');
  assert.match(un, /layerholm-service\.exe"; Parameters: "uninstall"[^\n]*Check: ServiceExeExists/);
  assert.match(un, /layerholm-dienst\.exe"; Parameters: "uninstall"[^\n]*Check: ServiceExeOldExists/);
  assert.match(SECTION('UninstallDelete').join('\n'), /Name: "\{app\}\\layerholm-service\.xml"/);
});

test('rollback-windows.ps1 uses layerholm-service.xml, and the old layerholm-dienst.xml of an installation not updated yet', { skip: !PS && 'no PowerShell' }, () => {
  const SCRIPT = path.join(ROOT, 'tools', 'windows', 'rollback-windows.ps1');
  for (const [xmlName, expectOld] of [['layerholm-service.xml', false], ['layerholm-dienst.xml', true]]) {
    const root = tempDir('lh-svcname-');
    try {
      const data = path.join(root, 'data');
      fs.mkdirSync(path.join(root, 'app', 'legacy'), { recursive: true });
      fs.mkdirSync(data, { recursive: true });
      fs.copyFileSync(path.join(ROOT, 'layerholm', 'legacy', 'aliases-p1.tsv'), path.join(root, 'app', 'legacy', 'aliases-p1.tsv'));
      fs.writeFileSync(path.join(root, xmlName), `<service>\n  <env name="DATA_DIR" value="${data}"/>\n</service>`);
      // -Check only reads: the script names the data folder it found in the service description, or stops with the "unknown data folder" error
      const args = ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', SCRIPT, '-Program', root, '-Node', process.execPath, '-Check'];
      const r = spawnSync('powershell.exe', args, { timeout: 300000, encoding: 'utf8' });
      const out = `${r.stdout}${r.stderr}`;
      assert.doesNotMatch(out, /Den Datenordner kenne ich nicht/, `${xmlName}${expectOld ? ' (old name)' : ''}: ${out}`);
    } finally { fs.rmSync(root, { recursive: true, force: true }); }
  }
});
