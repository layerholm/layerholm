// Shared by the tests of the read-only printer types that no real device has seen yet (tests/elegoo-test.mjs, tests/flashforge-test.mjs):
// watching one connection, and one print through the real app (switch, printer card, job list).
import crypto from 'node:crypto';
import { ok, waitUntil, startServer, client, setFeatures } from './helpers.mjs';

/** A logger that says nothing. */
export const quiet = { error: Function.prototype, log: Function.prototype, warn: Function.prototype };

/**
 * Keeps the last report of a connection and waits for a state.
 * @returns {{ last: any, remember: (r: any) => void, shows: (conn: any, state: string) => Promise<boolean> }}
 */
export function watcher() {
  const w = {
    last: /** @type {any} */ (null),
    /** @param {any} r report of the connection */
    remember(r) { w.last = r; },
    /** Wait until the connected printer reports this state. @param {any} conn @param {string} state @returns {Promise<boolean>} */
    shows: (conn, state) => waitUntil(() => w.last?.print.gcode_state === state && conn.live().status === 'connected', 8000, 20),
  };
  return w;
}

/**
 * One print through the app: refused while the feature is off, then added, running, finished, exactly one job.
 * @param {{ feature: string, card: object, start: () => void, finish: () => void, after?: (call: any, server: any) => Promise<void> }} run
 *   card = body of PUT printer/config, after() also gets the running server; start and finish drive the mock (the file is called Halter.gcode)
 * @returns {Promise<void>}
 */
export async function printThroughApp({ feature, card, start, finish, after }) {
  const S = await startServer({ noPrinter: true });
  const call = client(S.H, { strictMode: true });
  try {
    await call('POST', 'auth/setup', { name: 'test', password: crypto.randomBytes(9).toString('hex') });
    let refused = '';
    try { await call('PUT', 'printer/config', card); } catch (e) { refused = /** @type {Error} */ (e).message; }
    ok(/abgeschaltet|400/.test(refused), `refused without the feature (${refused.slice(0, 80)})`);
    await setFeatures(call, { [feature]: true });
    start();
    await call('PUT', 'printer/config', card);
    /** Jobs of the app for the file of this test. @returns {Promise<any[]>} */
    const jobs = async () => (await call('GET', 'printer/jobs')).filter((j) => /Halter/.test(j.name));
    ok(await waitUntil(async () => (await jobs()).length === 1, 20000), 'the running print is in the app');
    await after?.(call, S);
    finish();
    ok(await waitUntil(async () => (await jobs())[0]?.state === 'FINISH', 20000), `end recognised: ${(await jobs())[0]?.state}`);
    ok((await jobs()).length === 1, 'exactly one job');
  } finally { await S.stop(); }
}
