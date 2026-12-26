// Shared source readers of the Windows setup checks (windows-gateway.test.mjs and windows-gateway-legacy.test.mjs).
import fs from 'node:fs';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

/**
 * Read a file of the project (line endings normalized).
 * @param {string} p Path relative to the project
 * @returns {string}
 */
export function read(p) {
  return fs.readFileSync(fileURLToPath(new URL(`../../${p}`, import.meta.url)), 'utf8').replace(/\r\n/g, '\n');
}
export const ISS = read('tools/windows/layerholm.iss');
/** Lines without comments */
export const CODE = ISS.split('\n').filter((z) => !/^\s*(;|\/\/)/.test(z)).join('\n');

export const PS = process.platform === 'win32' && spawnSync('powershell.exe', ['-NoProfile', '-Command', 'echo ok'], { timeout: 300000, encoding: 'utf8' }).stdout?.trim() === 'ok';
export const PS_SKIP = { skip: !PS && 'kein Windows PowerShell' };

const RUN = CODE.slice(CODE.indexOf('[Run]'), CODE.indexOf('[UninstallRun]'));

/**
 * Run one of the PowerShell steps of the [Run] section on a folder of this test.
 * @param {string} mark text only this step contains
 * @param {string} folder stands for {code:GetGatewayDir}
 */
export function step(mark, folder) {
  const line = RUN.split('\n').find((z) => z.includes('powershell.exe') && z.includes(mark)) ?? '';
  const command = line.match(/-Command ""(.*)"""; Flags:/)?.[1];
  assert.ok(command, `no PowerShell step with ${mark}`); // source guard: the command to run is cut out of the Inno script
  const script = command.replaceAll('""', '"').replaceAll('{code:GetGatewayDir}', folder).replaceAll('{{', '{');
  const r = spawnSync('powershell.exe', ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-Command', script], { timeout: 300000, encoding: 'utf8' });
  assert.equal(r.status, 0, r.stderr);
}
/** Would the step trust this owner? @param {string} file */
export function trusted(file) {
  const r = spawnSync('powershell.exe', ['-NoProfile', '-Command', `(Get-Acl -LiteralPath '${file}').GetOwner([System.Security.Principal.SecurityIdentifier]).Value`],
    { timeout: 300000, encoding: 'utf8' });
  return /^S-1-5-(18|32-544)$/.test(r.stdout.trim());
}
