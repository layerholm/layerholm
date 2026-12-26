// german-all: allow legacy names (this test uses old names as test data: aliases, old stored words and the way back)
// R32 E1c-a: English parameter names of the PowerShell scripts, the old ones as aliases (valid until the version after next).
// The parameters are read from the script (Get-Command) without running it. Control check: without the aliases the old names are missing.
// The autostart entry of start-windows.ps1 keeps the old spelling (the way back to an older version understands it).
// Run: node --test tests/unit/windows-ps-names-legacy.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { PS } from './shell-probe.helpers.mjs';

const ROOT = path.join(import.meta.dirname, '..', '..');
const OPT = { skip: !PS && 'kein PowerShell' };

/**
 * Read the parameters of a script with their aliases.
 * @param {string} file path of the script
 * @returns {Record<string, string[]>} Name → Aliase
 */
function parameters(file) {
  const cmd = `$p = (Get-Command -Name '${file}' -CommandType ExternalScript).Parameters; $o = @{}; `
    + 'foreach ($k in $p.Keys) { $o[$k] = @($p[$k].Aliases) }; $o | ConvertTo-Json -Compress';
  const r = spawnSync('powershell.exe', ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-Command', cmd], { timeout: 300000, encoding: 'utf8' });
  assert.equal(r.status, 0, r.stderr);
  const raw = JSON.parse(r.stdout);
  return Object.fromEntries(Object.entries(raw).map(([k, v]) => [k, Array.isArray(v) ? v : v ? [v] : []]));
}

const EXPECT = {
  'tools/windows/rollback-windows.ps1': {
    Program: 'Programm', Data: 'Daten', ServiceExe: 'DienstExe', GatewayExe: 'PforteExe', GatewayExeOld: 'PforteExeAlt', Yes: 'Ja', Check: 'Pruefen',
    NoPrompt: 'KeineFrage', NoHealthTest: 'KeinGesundTest',
  },
  // start-windows.ps1 and uninstall-windows.ps1: the old switches are no [Alias] any more, they come from legacy/aliases-p1.tsv (tests/unit/script-legacy-p1.test.mjs)
};

for (const [rel, names] of Object.entries(EXPECT)) {
  test(`${rel}: englische Parameter, die deutschen Namen als Alias`, OPT, () => {
    const p = parameters(path.join(ROOT, rel));
    for (const [neu, alt] of Object.entries(names)) {
      assert.ok(neu in p, `${neu} fehlt`);
      assert.ok(p[neu].includes(alt), `${neu}: Alias ${alt} fehlt (${p[neu]})`);
      assert.ok(!(alt in p), `${alt} ist kein eigener Parameter mehr`);
    }
  });
}

// source guard: the autostart entry is written by a script that changes the Windows startup list; its wording must stay readable for the old version
test('start-windows.ps1: der gespeicherte Autostart-Eintrag nennt die alte Schreibweise (läuft auch nach einem Rückweg), Hinweise nennen die neue', () => {
  const text = fs.readFileSync(path.join(ROOT, 'layerholm/start-windows.ps1'), 'utf8');
  assert.match(text, /-File `"\$PSCommandPath`" \$\(Get-OldName 'flag' '-NoBrowser'\) \$\(Get-OldName 'flag' '-NoDialog'\)"/);
  assert.match(text, /Entfernen mit: start-windows\.cmd -NoAutostart/);
  assert.doesNotMatch(text, /\$(?:KeinBrowser|KeinDialog|KeinAutostart|Einrichten|Daten|Bibliothek)\b/, 'im Skript selbst nur die neuen Variablen');
});

// source guard: uninstall-windows.ps1 deletes an installation and is not run here; it has to read the data folder switch under both names
test('uninstall-windows.ps1 erkennt den Datenordner im Autostart-Eintrag unter altem und neuem Namen', () => {
  const text = fs.readFileSync(path.join(ROOT, 'layerholm/uninstall-windows.ps1'), 'utf8');
  assert.match(text, /Get-OldName 'flag' '-Data'/);
});

// source guard: Inno Setup code cannot be built or run here; it has to call the way-back script with the current switch names
test('layerholm.iss ruft das Rückweg-Skript mit den neuen Namen auf', () => {
  const iss = fs.readFileSync(path.join(ROOT, 'tools/windows/layerholm.iss'), 'utf8');
  assert.match(iss, /-Auto' \+ Question \+ ' -Data "'/);
  assert.match(iss, /Question := ' -NoPrompt'/);
  assert.doesNotMatch(iss, /KeineFrage' |' -Daten/);
});
