// The webhook queue (lib/core/webhook-queue.js, interface.js) against many random but repeatable sequences: outages and returns of each
// receiver, urgent and normal messages, restarts in the middle, simultaneous messages and a queue run during a send.
// Real module; the two receivers are stand-ins. See queue-sequences.helpers.mjs. Run: node --test tests/unit/
import { test } from 'node:test';
import { tempDir } from '../helpers.mjs';
import { runSequences, webhookApp, world } from './queue-sequences.helpers.mjs';

const realFetch = globalThis.fetch;
let w = world();
/** The receivers: the path names the hook and the process. @param {any} url @param {any} options @returns {Promise<Response>} */
function receive(url, options) {
  const [, gen, dest] = /gen(\d+)\/(\w+)/.exec(String(url)) ?? [];
  const id = String(JSON.parse(String(options.body)).title);
  return w.request(dest, id, Number(gen), (ok) => new Response('', { status: ok ? 200 : 500 }));
}
globalThis.fetch = receive;
test.after(() => { globalThis.fetch = realFetch; });
/** The failed sends are expected: nothing is printed. */
console.error = () => {};

const HOOKS = ['first', 'second'];

/** The app of a new process, with both webhooks pointing at it. @param {any} s the sequence */
function create(s) {
  const app = webhookApp(s.db);
  const set = s.db.prepare('INSERT OR REPLACE INTO webhooks (id, name, url, secret) VALUES (?, ?, ?, ?)');
  HOOKS.forEach((h, i) => set.run(i + 1, h, `http://stand-in.invalid/gen${s.w.state.gen}/${h}`, 's'));
  return app;
}

/** @type {import('./queue-sequences.helpers.mjs').Side} */
const side = {
  dests: HOOKS,
  schema: 'CREATE TABLE IF NOT EXISTS alert_state (key TEXT PRIMARY KEY, value TEXT)',
  waiting: "SELECT 1 FROM alert_state WHERE key GLOB 'hook:*'",
  create,
  /** One run of the queue. */
  run: (s) => s.app.flush(),
  /** A new message. */
  send: (s, id, key, urgent) => s.app.fire('wish', key, { title: id, text: 'x', urgent }),
};

const SEEDS = 300, STEPS = 40;

test(`${SEEDS} random sequences: every message reaches every webhook exactly once and in order`,
  () => runSequences(side, { seeds: SEEDS, steps: STEPS, dir: tempDir('webhook-seq-'), use }));

/** The stand-in answers for this world. @param {ReturnType<typeof world>} next */
function use(next) { w = next; }
