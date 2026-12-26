// Whether this machine has a shell the script tests need; a test without it is skipped. No assertions.
import { spawnSync } from 'node:child_process';

export const BASH = spawnSync('bash', ['-c', 'echo ok'], { timeout: 300000, encoding: 'utf8' }).stdout?.trim() === 'ok';
export const PS = spawnSync('powershell.exe', ['-NoProfile', '-Command', 'echo ok'], { timeout: 300000, encoding: 'utf8' }).stdout?.trim() === 'ok';
