// What the tests of the sending queues share: a clock that can be moved, the error lines of the app, a receiver on this computer and a
// database with the two queue tables. Used by tests/unit/send-retry.test.mjs and tests/unit/send-refused.test.mjs.
import http from 'node:http';
import { DatabaseSync } from 'node:sqlite';

const MINUTE = 60_000;

/** Move the clock of the app forward. @param {import('node:test').TestContext} t */
export function clock(t) {
  const real = Date.now;
  let ahead = 0;
  t.mock.method(Date, 'now', () => real.call(Date) + ahead);
  return (/** @type {number} */ minutes) => { ahead += minutes * MINUTE; };
}

/** Collect the error lines of the app. @param {import('node:test').TestContext} t */
export function logOf(t) {
  const lines = /** @type {string[]} */ ([]);
  t.mock.method(console, 'error', (...args) => { lines.push(args.join(' ')); });
  return lines;
}

/**
 * Receiver: `mode` is the status it answers (200 = takes it), `answer(title)` gives [status, headers, body] instead if set;
 * `got` holds what arrived, `taken` what it took.
 * @param {import('node:test').TestContext} t
 */
export async function receiver(t) {
  const r = { mode: 200, got: /** @type {string[]} */ ([]), taken: /** @type {string[]} */ ([]), url: '', base: '',
    answer: /** @type {((title: string) => [number, Record<string, string>?, string?])|null} */ (null) };
  const srv = http.createServer((q, res) => {
    let body = '';
    q.on('data', (d) => { body += d; });
    q.on('end', () => {
      const title = JSON.parse(body).title.replace(/^(🌙 )?\d{1,2}:\d{2} · /, '');
      r.got.push(title);
      const [status, headers = {}, text = '{}'] = r.answer ? r.answer(title) : [r.mode];
      if (status === 200) r.taken.push(title);
      res.writeHead(status, headers).end(text);
    });
  });
  await new Promise((ok) => srv.listen(0, '127.0.0.1', () => ok(null)));
  t.after(() => { srv.closeAllConnections(); srv.close(); });
  r.base = `http://127.0.0.1:${/** @type {any} */ (srv.address()).port}`;
  r.url = `${r.base}/hook`;
  return r;
}

/** Database with the tables of the queues. */
export function database() {
  const db = new DatabaseSync(':memory:');
  db.exec('CREATE TABLE alert_state (key TEXT PRIMARY KEY, value TEXT); CREATE TABLE notify_queue (id INTEGER PRIMARY KEY, ts TEXT, type TEXT, msg TEXT)');
  return db;
}

/** What the webhooks need besides database and switches: nothing to send or read over the web, one message kind. */
export const WEB = {
  /** No answer goes out. */
  send: () => {},
  /** No request body. */
  readBody: async () => ({}),
  /** No event log. */
  logEvent: () => {},
  /** One message kind. */
  notifyTypes: () => ({ printer: 'Drucker' }),
  /** Address for links. */
  appUrl: () => 'http://app',
};
