// german-all: allow legacy names (rollback to the old Windows service 'LayerholmPforte', old folder 'pforte', old data folder 'Layerholm-Pforte', old script name)
// R32 E1a/E2: the setup still knows the old names so that update and rollback work between the versions. The source text of tools/windows is read
// (no Windows service in the test); the PowerShell cleanup step is run. Usage: node --test tests/unit/
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { tempDir } from '../../tools/temp-run.mjs';
import { CODE, ISS, read, PS_SKIP, step, trusted } from './windows-gateway.helpers.mjs';

// R32 E1a: service LayerholmPforte -> LayerholmGateway. Only source text checked (no Windows service in the test).
// Counter-check: without the cleanup lines for the old name in GatewayServiceRemove or without the choice by folder in GatewayServiceReinstall they are red.
// source guard: old service names must stay in the cleanup code of the setup; Pascal code, runs only inside a built setup
test('E1a Update: Update aus einer Installation mit dem alten Dienst: beide Namen werden abgeräumt, die alte Hülle bleibt für den Rückweg liegen', () => {
  const fn = ISS.slice(ISS.indexOf('procedure GatewayServiceRemove'), ISS.indexOf('procedure GatewayServiceReinstall'));
  assert.match(fn, /GatewayShellRemove\(Folder \+ '\\layerholm-gateway-service\.exe', 'LayerholmGateway'\)/);
  assert.match(fn, /GatewayShellRemove\(Folder \+ '\\layerholm-pforte-dienst\.exe', 'LayerholmPforte'\)/);
  const helper = ISS.slice(ISS.indexOf('procedure GatewayShellRemove'), ISS.indexOf('procedure GatewayServiceRemove'));
  assert.match(helper, /'stop ' \+ Id[\s\S]*'delete ' \+ Id/, 'ohne Hülle räumt sc.exe den Dienst ab');
  assert.doesNotMatch(ISS.slice(ISS.indexOf('[Files]'), ISS.indexOf('[INI]')), /layerholm-pforte-dienst/, 'die neue Fassung bringt die alte Hülle nicht mehr mit');
  const un = ISS.slice(ISS.indexOf('[UninstallRun]'), ISS.indexOf('[UninstallDelete]'));
  assert.match(un, /layerholm-pforte-dienst\.exe"; Parameters: "uninstall"[^\n]*Check: GatewayExeOldExists/, 'Deinstallation entfernt auch den alten Dienst');
  const del = ISS.slice(ISS.indexOf('[UninstallDelete]'), ISS.indexOf('[Code]'));
  for (const f of ['layerholm-pforte-dienst.exe', 'layerholm-pforte-dienst.xml', 'logs-pforte']) assert.ok(del.includes(f), `${f} wird beim Deinstallieren gelöscht`);
});

// source guard: choice of service and account by the folder of the previous version; Pascal code, runs only inside a built setup
test('E1a Rückweg: GatewayServiceReinstall wählt Dienst, Hülle und Konto nach dem Ordner der bisherigen Fassung (gateway oder pforte)', () => {
  const fn = ISS.slice(ISS.indexOf('procedure GatewayServiceReinstall'), ISS.indexOf('// ---- Ende Gast-Pforte'));
  assert.match(fn, /gateway\\server\.js'\) then begin\s*Service := Root \+ '\\layerholm-gateway-service\.exe'; Id := 'LayerholmGateway'/);
  assert.match(fn, /pforte\\server\.js'\) then begin\s*Service := Root \+ '\\layerholm-pforte-dienst\.exe'; Id := 'LayerholmPforte'/);
  assert.match(fn, /'config ' \+ Id \+ ' obj= "NT SERVICE\\' \+ Id/);
  assert.match(fn, /icacls\.exe'\), '"' \+ P \+ '" \/grant "NT SERVICE\\' \+ Id/, 'das Konto des alten Dienstes bekommt seine Rechte zurück');
});

// source guard: table of old and new service names in the rollback script and the file the setup still installs; services need a real installation
test('E1a Rückweg-Skript: rollback-windows.ps1 führt beide Dienstnamen, zurueck-windows.ps1 leitet weiter', () => {
  const ps = read('tools/windows/rollback-windows.ps1');
  assert.match(ps, /Id = 'LayerholmGateway'/);
  assert.match(ps, /Id = 'LayerholmPforte'/);
  assert.match(ps, /Folder = 'gateway'[\s\S]*Folder = 'pforte'/);
  // that the old script forwards switches and exit code is run in tests/unit/windows-rollback.test.mjs
  assert.match(ISS, /^Source: "legacy\\zurueck-windows\.ps1"; DestDir: "\{app\}"; Flags: ignoreversion$/m, 'das Setup legt den alten Namen weiter an');
});

// not tested on real Windows: the old folder is renamed after the program files are saved, else it stays in use
// source guard: folder rename and way back in the Pascal code of the setup; runs only inside a built setup, tried on the Windows test VM
test('E2-Rest: Datenordner Layerholm-Gateway, Umbenennen nach dem Sichern, Rückroll gibt ihn zurück', () => {
  const dir = CODE.slice(CODE.indexOf('function GetGatewayDir'), CODE.indexOf('function GatewayReady'));
  const OLD_DIR = String.raw`ExpandConstant\('\{commonappdata\}\\Layerholm-Pforte'\)`;
  assert.match(dir, new RegExp(String.raw`if \(not DirExists\(Result\)\) and DirExists\(${OLD_DIR}\) then Result := ${OLD_DIR}`), 'Rückfall auf den alten Ordner');
  assert.match(dir, /procedure GatewayDirMove[\s\S]*RenameFile\(OldDir, NewDir\)/);
  assert.match(dir, /if DirExists\(NewDir\) then begin Log\([^\n]*exit; end;/, 'beide da: nichts mischen');
  assert.match(dir, /procedure GatewayDirBack\(Folder: String\);[\s\S]*pforte\\server\.js[\s\S]*RenameFile\(NewDir, OldDir\)/);
  const prep = CODE.slice(CODE.indexOf('function PrepareToInstall'), CODE.indexOf('procedure WriteServiceXml'));
  assert.ok(prep.indexOf('BackupOldProgramFiles') < prep.indexOf('GatewayDirMove()'), 'erst sichern, dann umbenennen');
  assert.match(prep, /else GatewayDirMove\(\);/, 'nur wenn das Sichern gelang');
  const back = CODE.slice(CODE.indexOf('function VersionRollBack'), CODE.indexOf('procedure CurStepChanged'));
  assert.ok(back.indexOf('GatewayDirBack(Folder)') < back.indexOf('GatewayServiceReinstall(Folder)'), 'Ordner zurück, bevor die alte Pforte startet');
  assert.doesNotMatch(CODE.replace(dir, ''), /Layerholm-Pforte/, 'sonst nennt keine Zeile den alten Namen');
});

test('Pforten-Ordner: vorab angelegte Dateien mit den alten Namen werden auch verworfen', PS_SKIP, () => {
  const dir = tempDir('lh-gwold-');
  const planted = ['sync-schluessel.json', 'pforte.db', 'pforte.db-wal', 'pforte.db-shm', 'trennung.json', 'pforte.env'];
  for (const f of [...planted, 'other.txt']) fs.writeFileSync(path.join(dir, f), 'x');
  const keep = trusted(path.join(dir, 'other.txt'));
  step('sync-key.json', dir);
  assert.deepEqual(fs.readdirSync(dir).sort(), [...(keep ? planted : []), 'other.txt'].sort());
});
