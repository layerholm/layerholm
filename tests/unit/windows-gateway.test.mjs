// M5: Windows setup installs the guest gateway as a second service "LayerholmGateway" (task "pforte", off by default).
// NOT TESTED ON REAL WINDOWS unless noted otherwise in the report (m5-bericht.md): most of these tests read
// tools/windows/layerholm.iss and build.ps1 as configuration (no ISCC on the test machine); the PowerShell steps of the [Run] section
// are run. Counter-checks: without the "deny" line -> test "Datenordner" red;
// Check: GatewayReady removed at "start" -> the never-as-LocalSystem test red; gateway in the app XML without a task -> the task-off test red.
// Usage: node --test tests/unit/
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { tempDir } from '../../tools/temp-run.mjs';
import { CODE, ISS, read, PS_SKIP, step, trusted } from './windows-gateway.helpers.mjs';

const RUN = CODE.slice(CODE.indexOf('[Run]'), CODE.indexOf('[UninstallRun]'));
const GATEWAY_LINES = RUN.split('\n').filter((z) => /LayerholmGateway|gateway-service|Gast-Pforte|GetGatewayDir|pforte-schluessel/.test(z));

// source guard: which lines of the Inno script hang on the optional task; runs only inside a built setup, the installer is tried on the Windows test VM
test('Aufgabe aus: die Pforte ist ab Werk nicht gewählt, jede Pforten-Zeile hängt an der Aufgabe', () => {
  assert.match(CODE, /^Name: "pforte"; Description: "Gast-Zugang einrichten[^"]*"; Flags: unchecked$/m);
  assert.ok(GATEWAY_LINES.length >= 10);
  for (const z of GATEWAY_LINES) assert.match(z, /Tasks: pforte/, `ohne Aufgabe: ${z}`);
  assert.match(CODE, /layerholm-gateway-service\.exe"; DestDir: "\{app\}"; Flags: ignoreversion; Tasks: pforte; AfterInstall: WriteGatewayXml/);
});

// source guard: service account and order of the setup steps in the Inno script; installing a service needs the Windows test VM
test('Dienst: eigene Hülle, virtuelles Konto, nie als LocalSystem gestartet', () => {
  assert.match(CODE, /<id>LayerholmGateway<\/id>/);
  assert.match(CODE, /sc\.exe'\), 'config LayerholmGateway obj= "NT SERVICE\\LayerholmGateway"'/);
  assert.match(CODE, /sidtype LayerholmGateway unrestricted/);
  const start = GATEWAY_LINES.filter((z) => /Parameters: "start"/.test(z));
  assert.equal(start.length, 1);
  assert.match(start[0], /Check: GatewayReady$/, 'gestartet wird nur nach erfolgreichem Kontowechsel');
  const ready = CODE.slice(CODE.indexOf('function GatewayReady'), CODE.indexOf('function GatewayKeyExists'));
  assert.match(ready, /GatewayState := -1;[\s\S]*?Exec\(Service, 'uninstall'/, 'scheitert das Konto, wird der Dienst wieder entfernt');
  const order = RUN.indexOf('layerholm-gateway-service.exe"; Parameters: "install"');
  assert.ok(order >= 0 && order < RUN.indexOf('Check: GatewayReady'), 'erst einrichten, dann Konto prüfen');
  assert.ok(RUN.indexOf('Gast-Zugang starten') < RUN.indexOf('Layerholm starten'), 'Pforte startet vor der App (Update-Fenster)');
});

// source guard: the service definition the setup writes: permissions and variables; the Pascal code cannot run without ISCC
test('Start: node --permission, nur Programm und Pforten-Ordner, kein Sofortscan (kein clamd)', () => {
  const xml = CODE.slice(CODE.indexOf('procedure WriteGatewayXml'), CODE.indexOf('function GatewayAppEnv'));
  assert.match(xml, /--permission "--allow-fs-read=%BASE%\\app\\gateway" "--allow-fs-read=' \+ XmlEsc\(P\)/);
  assert.match(xml, /--allow-fs-write=' \+ XmlEsc\(P\)/);
  assert.match(xml, /GATEWAY_ENABLED" value="1"/);
  assert.match(xml, /GATEWAY_APP_DATA/);
  assert.doesNotMatch(xml, /GATEWAY_CLAMD/, 'unter Windows gibt es keinen Sofortscan (E5)');
  assert.doesNotMatch(xml, /serviceaccount/, 'das Konto setzt „sc config“, nicht die Hülle');
});

// source guard: access rights the setup grants with icacls; the virtual account exists only with the installed service
test('Datenordner: Pforten-Ordner nur Administratoren, SYSTEM und Dienstkonto; App-Ordner sperrt das Dienstkonto aus', () => {
  assert.match(RUN, /GetGatewayDir\}"" \/setowner \*S-1-5-32-544/);
  assert.match(RUN, /GetGatewayDir\}"" \/inheritance:r \/grant:r \*S-1-5-18:\(OI\)\(CI\)F \*S-1-5-32-544:\(OI\)\(CI\)F ""NT SERVICE\\LayerholmGateway:\(OI\)\(CI\)M""/);
  assert.match(RUN, /GetDataDir\}"" \/deny ""NT SERVICE\\LayerholmGateway:\(OI\)\(CI\)F""/);
  assert.match(CODE, /GetGatewayDir\(Param: String\): String;\s*begin\s*Result := ExpandConstant\('\{commonappdata\}\\Layerholm-Gateway'\)/);
});

// source guard: Pascal code of the setup that handles the key files; runs only inside a built setup
test('Schlüssel: nur anlegen, wenn er fehlt; Kopie für die App; App bekommt GATEWAY_URL (nur lokal) und GATEWAY_KEY_FILE', () => {
  const sk = CODE.slice(CODE.indexOf('function GatewayKeyReady'), CODE.indexOf('procedure WriteGatewayXml'));
  assert.match(sk, /if not FileExists\(Source\) then begin/);
  assert.match(sk, /--create-key/);
  assert.match(sk, /FileCopy\(Source, GetDataDir\(''\) \+ '\\gateway-key\.json', False\)/);
  assert.match(sk, /sync-schluessel\.json/, 'Ordner aus der Zeit vor R32 E1b: alter Schlüsselname gilt weiter');
  const env = CODE.slice(CODE.indexOf('function GatewayAppEnv'), CODE.indexOf('procedure GatewayServiceRemove'));
  assert.match(env, /if GatewayChosen\(\) then/, 'ohne Aufgabe bekommt die App nichts');
  assert.match(env, /GATEWAY_URL" value="http:\/\/127\.0\.0\.1:3101"/);
  assert.match(env, /GATEWAY_KEY_FILE/);
  assert.match(CODE, /\n\s+GatewayAppEnv\(\) \+\n\s+'  <env name="PYTHONDONTWRITEBYTECODE"/);
  assert.match(RUN, /gateway-key\.json"" \/inheritance:r \/grant:r \*S-1-5-18:F \*S-1-5-32-544:F ""NT SERVICE\\Layerholm:R""/);
});

// source guard: the firewall rule the setup creates: which port, which networks; adding rules changes the machine
test('Firewall: nur Gäste-Port 3100, nur privates Netz und eigenes Subnetz; der interne Port 3101 bekommt keine Regel', () => {
  const fw = RUN.split('\n').filter((z) => /netsh/.test(z) && /Gast-Pforte/.test(z) && /add rule/.test(z));
  assert.equal(fw.length, 1);
  assert.match(fw[0], /localport=3100 profile=private remoteip=localsubnet/);
  assert.doesNotMatch(CODE, /localport=3101/);
});

// source guard: order of stop, delete and reinstall in the Pascal code of the setup; runs only inside a built setup
test('Update und Rückroll: Pforten-Dienst wird mit angehalten, danach wieder eingerichtet; Deinstallation entfernt ihn', () => {
  assert.match(CODE, /procedure ServiceRemove\(Folder: String\);\s*var Code: Integer; Shell: String;\s*begin\s*GatewayServiceRemove\(Folder\);/);
  const back = CODE.slice(CODE.indexOf('function VersionRollBack'), CODE.indexOf('procedure CurStepChanged'));
  assert.ok(back.indexOf('GatewayServiceRemove') < back.indexOf('DelTree(Folder'), 'erst anhalten, dann die Dateien löschen');
  assert.match(back, /GatewayServiceReinstall\(Folder\)/);
  const un = CODE.slice(CODE.indexOf('[UninstallRun]'), CODE.indexOf('[UninstallDelete]'));
  assert.match(un, /layerholm-gateway-service\.exe"; Parameters: "uninstall"[^\n]*Check: GatewayExeExists/);
  assert.match(un, /delete rule name=""Layerholm Gast-Pforte""/);
});

// source guard: which address the setup checks after the start; Pascal code, runs only inside a built setup
test('Gesundheit: die Pforte wird nach dem Start geprüft, ein Fehler rollt die App nicht zurück', () => {
  const step = CODE.slice(CODE.indexOf('procedure CurStepChanged'));
  assert.match(step, /GatewayChosen\(\) then begin[\s\S]*HealthCheckOn\('http:\/\/127\.0\.0\.1:3100\/health'\)/);
  assert.match(CODE, /function ServiceHealthy\(\): Boolean;\s*begin\s*Result := HealthCheckOn\('http:\/\/127\.0\.0\.1:' \+ GetPort\(''\) \+ '\/health'\)/);
});

// source guard: the build script downloads tools and calls ISCC, so its copy steps are read
test('Bauen: zweite Kopie der Dienst-Hülle liegt im Setup, die Pforte steckt in app\\pforte', () => {
  const ps = read('tools/windows/build.ps1');
  assert.match(ps, /Copy-Item \$WinSW "\$Stage\\layerholm-gateway-service\.exe"/);
  assert.match(ps, /package-contents\.mjs'\) copy windows/);
});

// Counter-checks: without the ban on "bibliothek", without the reset of the folder, without the owner check or without the "sc delete" fallback the respective test is red.
// source guard: access rights the setup sets on the library and the print folder; the service account does not exist here
for (const folder of ['library', 'printfiles']) test(`Verbot auch direkt auf ${folder}: eine direkte Erlaubnis für Benutzer schlägt sonst das geerbte Verbot`, () => {
  const rules = RUN.replaceAll(`GetDataDir}\\${folder}""`, 'FOLDER');
  assert.match(rules, /FOLDER \/grant \*S-1-5-32-545[^\n]*Check: AccessLibraryOpen/, 'Voraussetzung: die direkte Erlaubnis gibt es');
  assert.equal(rules.match(/FOLDER \/remove:g \*S-1-5-32-545/g)?.length, 2, 'die anderen beiden Wahlen nehmen sie zurück');
  assert.match(rules, /FOLDER \/deny ""NT SERVICE\\LayerholmGateway:\(OI\)\(CI\)F""[^\n]*Tasks: pforte; Check: GatewayReady/);
});

// source guard: order of the lines in the [Run] section of the Inno script; runs only inside a built setup, the two PowerShell steps themselves run below
test('Vorab angelegter Pforten-Ordner: erst verwerfen, dann Besitz und Rechte rekursiv neu setzen, dann vergeben', () => {
  const lines = RUN.split('\n');
  /** Line of the first match. @param {RegExp} re @returns {number} */
  function pos(re) { return lines.findIndex((z) => re.test(z)); }
  const check = pos(/powershell\.exe[^\n]*GetOwner[^\n]*LinkType[^\n]*Remove-Item/);
  const possession = pos(/-Mode reset -Path ""\{code:GetGatewayDir\}""/);
  const reset = pos(/GetGatewayDir\}"" \/reset \/L"/);
  const assignment = pos(/GetGatewayDir\}"" \/inheritance:r \/grant:r[^\n]*LayerholmGateway/);
  assert.ok(check >= 0 && possession > check && reset > possession && assignment > reset, `Reihenfolge ${check}/${possession}/${reset}/${assignment}`);
});

/**
 * Every PowerShell command the setup hands to powershell.exe, as it arrives there. Inno turns "{{" into "{" and leaves "}" as it is; in [Run] a
 * doubled quote stands for one, in [Code] a doubled apostrophe and ''' + name + ''' is a value put in between.
 * @param {string} iss script text
 * @returns {string[]}
 */
function powershellCommands(iss) {
  const run = [...iss.matchAll(/-Command ""(.*)"""; Flags:/g)].map((m) => m[1].replaceAll('""', '"').replace(/\{code:\w+\}/g, 'C:\\x').replaceAll('{{', '{'));
  const code = [...iss.matchAll(/-Command "([^"\n]+)"'/g)].map((m) => m[1].replace(/''' \+ \w+ \+ '''/g, "'C:\\x'").replaceAll("''", "'"));
  return [...run, ...code];
}

test('jeder PowerShell-Befehl des Setups ist gültiges PowerShell (sonst läuft der Schritt still nicht)', PS_SKIP, () => {
  const commands = powershellCommands(CODE);
  assert.ok(commands.length >= 3, `commands found: ${commands.length}`); // source guard: the parser run below needs the commands of the Inno script
  const file = path.join(tempDir('lh-gwps-'), 'commands.json');
  fs.writeFileSync(file, JSON.stringify(commands));
  const parse = `$i=0; foreach ($c in (Get-Content -Raw -LiteralPath '${file}' | ConvertFrom-Json)) { $e=$null; $t=$null; `
    + '[void][System.Management.Automation.Language.Parser]::ParseInput($c,[ref]$t,[ref]$e); foreach ($x in $e) { "$i $($x.ErrorId)" }; $i++ }';
  const r = spawnSync('powershell.exe', ['-NoProfile', '-Command', parse], { timeout: 300000, encoding: 'utf8' });
  assert.equal(r.status, 0, r.stderr);
  assert.equal(r.stdout.trim(), '', 'command number and parser error');
});

test('Pforten-Ordner: ein Link wird entfernt ohne sein Ziel anzurühren, ein fremder Ordner beiseitegelegt, ein neuer angelegt', PS_SKIP, () => {
  const tmp = tempDir('lh-gwdir-');
  const target = path.join(tmp, 'target'), dir = path.join(tmp, 'Layerholm-Gateway');
  fs.mkdirSync(target);
  fs.writeFileSync(path.join(target, 'keep.txt'), 'x');
  fs.symlinkSync(target, dir, 'junction');
  step('Rename-Item', dir);
  assert.ok(!fs.lstatSync(dir).isSymbolicLink() && fs.readdirSync(dir).length === 0, 'the link is replaced by an empty folder');
  assert.deepEqual(fs.readdirSync(target), ['keep.txt']);
  fs.writeFileSync(path.join(dir, 'planted'), 'x');
  const keep = trusted(dir);
  step('Rename-Item', dir);
  assert.equal(fs.existsSync(path.join(dir, 'planted')), keep, 'a folder of administrators stays, any other one is set aside');
  assert.equal(fs.readdirSync(tmp).filter((n) => n.startsWith('Layerholm-Gateway.fremd-')).length, keep ? 0 : 1);
});

test('Pforten-Ordner: vorab angelegte Schlüssel, Datenbanken und Links darin werden verworfen', PS_SKIP, () => {
  const tmp = tempDir('lh-gwfiles-');
  const target = path.join(tmp, 'target'), dir = path.join(tmp, 'Layerholm-Gateway');
  for (const d of [target, dir]) fs.mkdirSync(d);
  fs.writeFileSync(path.join(target, 'keep.txt'), 'x');
  const planted = ['sync-key.json', 'gateway.db-wal', 'gateway.db-shm', 'separation.json'];
  for (const f of [...planted, 'other.txt']) fs.writeFileSync(path.join(dir, f), 'x');
  fs.symlinkSync(target, path.join(dir, 'gateway.db'), 'junction');
  const keep = trusted(path.join(dir, 'sync-key.json'));
  step('sync-key.json', dir);
  assert.deepEqual(fs.readdirSync(dir).sort(), [...(keep ? planted : []), 'other.txt'].sort(), 'only files of administrators survive, links never');
  assert.deepEqual(fs.readdirSync(target), ['keep.txt'], 'the target of the link is untouched');
});

// source guard: fallback in the Pascal code of the setup that must never be dropped; runs only inside a built setup
test('GatewayReady: scheitert „uninstall“, entfernt sc delete den Dienst – kein LocalSystem-Dienst mit Autostart bleibt liegen', () => {
  const fn = ISS.slice(ISS.indexOf('function GatewayReady'), ISS.indexOf('end;\n\n// Schlüssel der Pforte anlegen'));
  assert.match(fn, /not Exec\(Service, 'uninstall'[^\n]*or \(Code <> 0\) then\n\s+Exec\([^\n]*'delete LayerholmGateway'/);
});

// mwin case 2 (real Windows): without the removal every update added one more identical deny entry (1, 2, 3 in the ACL of the data folder).
// source guard: order of two icacls lines in the Inno script; the service account does not exist here
test('Verbot wird vor dem Setzen entfernt, damit Updates keine doppelten Einträge anlegen', () => {
  for (const folder of ['GetDataDir\\}', 'GetDataDir\\}\\\\library']) {
    const remove = RUN.search(new RegExp(`${folder}"" /remove:d ""NT SERVICE\\\\LayerholmGateway""[^\\n]*Check: GatewayReady`));
    const deny = RUN.search(new RegExp(`${folder}"" /deny ""NT SERVICE\\\\LayerholmGateway:\\(OI\\)\\(CI\\)F""`));
    assert.ok(remove >= 0 && deny > remove, `${folder}: /remove:d vor /deny`);
  }
});
