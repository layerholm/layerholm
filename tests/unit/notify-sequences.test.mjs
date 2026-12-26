// The notification queue (lib/mail/notifications.js, notify-queue.js) against many random but repeatable sequences: outages and returns of
// each destination, quiet hours, urgent and normal messages, restarts in the middle, simultaneous messages and a queue run during a send.
// Real module and real senders; Telegram (own chat and group) is a stand-in. See queue-sequences.helpers.mjs. Run: node --test tests/unit/
import { test } from 'node:test';
import { tempDir } from '../helpers.mjs';
import { createNotifications } from '../../layerholm/lib/mail/notifications.js';
import { runSequences, world } from './queue-sequences.helpers.mjs';

const OWN = '42', GROUP = '-100';
const realFetch = globalThis.fetch;
let w = world();
/** Telegram: token names the process, the chat the destination. @param {any} url @param {any} options @returns {Promise<Response>} */
function receive(url, options) {
  const gen = Number(/gen(\d+)/.exec(String(url))?.[1]);
  const body = JSON.parse(String(options.body));
  const id = /id(\d+)/.exec(String(body.text ?? body.caption))?.[0] ?? '?';
  return w.request(String(body.chat_id) === OWN ? 'main' : 'group', id, gen,
    (ok) => (ok ? Response.json({ ok: true, result: {} }) : Response.json({ ok: false, error_code: 500, description: 'down' }, { status: 500 })));
}
globalThis.fetch = receive;
test.after(() => { globalThis.fetch = realFetch; });
/** The failed sends are expected: nothing is printed. */
console.error = () => {};

/** Every feature is on. @returns {boolean} */
function yes() { return true; }
/** No webhooks, no job log. @returns {null} */
function nothing() { return null; }

/** The app of a new process. @param {any} s the sequence */
function create(s) {
  const gen = s.w.state.gen;
  /** The settings; quiet hours around the current hour. */
  const getSettings = () => {
    const hour = new Date().getHours();
    return { notify_channel: 'telegram', tg_token: `1:gen${gen}`, tg_chat: OWN, tg_group: GROUP, tg_group_types: ['print'],
      ...(s.quiet ? { notify_quiet_from: hour, notify_quiet_to: (hour + 2) % 24 } : {}) };
  };
  return createNotifications(/** @type {any} */ ({ db: s.db, getSettings, featOn: yes, getInterface: nothing, eventFromNotify: nothing }));
}

/** @type {import('./queue-sequences.helpers.mjs').Side} */
const side = {
  dests: ['main', 'group'],
  schema: 'CREATE TABLE IF NOT EXISTS notify_queue (id INTEGER PRIMARY KEY, ts TEXT, type TEXT, msg TEXT); '
    + 'CREATE TABLE IF NOT EXISTS alert_state (key TEXT PRIMARY KEY, value TEXT)',
  waiting: "SELECT 1 FROM notify_queue UNION ALL SELECT 1 FROM alert_state WHERE key GLOB 'resend:*'",
  create,
  /** One run of the queue. */
  run: (s) => s.app.flushQuiet(),
  /** A new message. */
  send: (s, id, key, urgent) => s.app.notify('print', key, { title: id, text: 'x', urgent }),
  /** The quiet hours begin or end. */
  quiet: (s) => { s.quiet = !s.quiet; },
};

const SEEDS = 300, STEPS = 40;

test(`${SEEDS} random sequences: every message reaches every destination exactly once and in order`,
  () => runSequences(side, { seeds: SEEDS, steps: STEPS, dir: tempDir('notify-seq-'), use }));

/** The stand-in answers for this world. @param {ReturnType<typeof world>} next */
function use(next) { w = next; }
