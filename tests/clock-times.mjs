// Shared part of the time-of-day tests (clock-times-test.mjs, clock-times-utc-test.mjs): run the scripts below at a moved clock.
import { spawnSync } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { ok } from './helpers.mjs';

const here = path.dirname(fileURLToPath(import.meta.url));
const SCRIPTS = (process.env.LAYERHOLM_CLOCK_SCRIPTS || 'setup-code-test,rollback-bins-real-old-test,rollback-piece-texts-real-old-test,weigh-test,trash-backup-test').split(',');

/**
 * Why a script failed. A crash or a killed child (abort, time limit, too much output) leaves no error line of its own: then the way it ended and its
 * last lines, so that such a failed run can be told apart from a finding.
 * @param {import('node:child_process').SpawnSyncReturns<string>} r result of the child
 * @returns {string}
 */
function reason(r) {
  const lines = `${r.stdout}${r.stderr}`.split(/\r?\n/).filter(Boolean);
  const bad = lines.filter((l) => /^FEHLER|^FAIL/.test(l)).slice(0, 3);
  if (bad.length) return bad.join(' | ');
  const end = r.error ? String(/** @type {NodeJS.ErrnoException} */ (r.error).code) : r.signal || `exit ${r.status}`;
  return `no FEHLER line, ended with ${end}; last lines: ${lines.slice(-3).join(' | ') || '(no output)'}`;
}

/**
 * Run every script at every time.
 * @param {Array<[string, Date, string?]>} times label, moment and (optional) time zone of the child processes
 * @returns {void}
 */
export function runAtTimes(times) {
  for (const [label, at, zone] of times) {
    const offset = at.getTime() - Date.now();
    for (const script of SCRIPTS) {
      const env = { ...process.env, ...(zone ? { TZ: zone } : {}), LAYERHOLM_TEST_CLOCK_OFFSET_MS: String(offset),
        NODE_OPTIONS: `${process.env.NODE_OPTIONS || ''} --import=${pathToFileURL(path.join(here, 'fake-clock.mjs')).href}`.trim() };
      const r = spawnSync(process.execPath, [path.join(here, `${script}.mjs`)], { env, encoding: 'utf8', timeout: 600000, cwd: path.dirname(here) });
      ok(r.status === 0, `${script} at ${label} (clock ${at.toISOString()})${r.status === 0 ? '' : `: ${reason(r)}`}`);
    }
  }
}
