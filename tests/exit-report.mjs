// A test script that ends red says why and what it did last. Without this a script could end with a bare exit code 1: an exit() without
// text, a wait that can never end (Node ends with 13). Imported by tests/helpers.mjs. A script that ends without any report at all was
// ended from outside (taskkill, TerminateProcess): nothing can run then, tests/all.mjs says so.
import { inspect } from 'node:util';

const KEPT_STEPS = 8, KEPT_CHECKS = 3, STEP_CHARS = 120, UNSETTLED_EXIT = 13;
/** @type {string[]} */
const steps = [];
/** @type {string[]} the checks alone: what a script had reached when something stops answering */
const checks = [];
let reason = '', named = false;

/** Remember what the script is doing. @param {string} what */
export function step(what) {
  steps.push(String(what).slice(0, STEP_CHARS));
  if (steps.length > KEPT_STEPS) steps.shift();
}
/** Remember a check. @param {string} what */
export function checked(what) {
  checks.push(String(what).slice(0, STEP_CHARS));
  if (checks.length > KEPT_CHECKS) checks.shift();
  step(what);
}
/** The last checks of this script. @returns {string[]} */
export const lastChecks = () => [...checks];
/** A failed check has named itself: no report needed for it. */
export function failureNamed() { named = true; }

/** Why it ended, as far as this process knows. @param {number} code @returns {string} */
const why = (code) => reason
  || (code === UNSETTLED_EXIT ? 'it waited for something that can never happen (unsettled await)' : 'no error was thrown outside a test (a failed node:test stands above)');

process.on('uncaughtExceptionMonitor', (err, origin) => { reason = `${origin}: ${inspect(err)}`; });
process.on('exit', (code) => {
  if (!code || (named && !reason)) return;
  console.log(`FEHLER  the script ends with exit code ${code}: ${why(code)}\nFEHLER  last steps: ${steps.join(' · ') || '(none)'}`);
});
