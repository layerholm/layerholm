// Run 13 (f13b-5): a message that is sent late carries the moon only if quiet hours held it back, not after a failed sending.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { createNotifications } from '../../layerholm/lib/mail/notifications.js';
import { database } from '../send-harness.mjs';
import { pauseOver } from '../pause-over.mjs';

/** ntfy stand-in that keeps the titles exactly as they arrive. @param {import('node:test').TestContext} t */
async function phoneServer(t) {
  const r = { mode: 200, titles: /** @type {string[]} */ ([]), url: '' };
  const srv = http.createServer((q, res) => {
    let body = '';
    q.on('data', (d) => { body += d; });
    q.on('end', () => {
      if (r.mode === 200) r.titles.push(JSON.parse(body).title);
      res.writeHead(r.mode).end('{}');
    });
  });
  await new Promise((done) => srv.listen(0, '127.0.0.1', () => done(null)));
  t.after(() => { srv.closeAllConnections(); srv.close(); });
  r.url = `http://127.0.0.1:${/** @type {any} */ (srv.address()).port}`;
  return r;
}

/** The notifications with settings the test may change. @param {Record<string, any>} settings */
function app(settings) {
  const db = database();
  /** Short helper or stand-in for the test. */
  const notifications = createNotifications(/** @type {any} */ ({ db, featOn: () => true, getInterface: () => null, eventFromNotify: () => {},
    getSettings: () => settings }));
  return { db, notifications };
}

test('collected during quiet hours: moon and time', async (t) => {
  const server = await phoneServer(t);
  const hour = new Date().getHours();
  const settings = { notify_channel: 'ntfy', ntfy_server: server.url, ntfy_topic: 'moon', notify_quiet_from: hour, notify_quiet_to: (hour + 2) % 24 };
  const { notifications } = app(settings);
  await notifications.notify('print', null, { title: 'Druck fertig', text: '' });
  assert.deepEqual(server.titles, [], 'held back');
  Object.assign(settings, { notify_quiet_from: null, notify_quiet_to: null });
  await notifications.flushQuiet();
  assert.match(server.titles[0], /^🌙 \d{2}:\d{2} · Druck fertig$/);
});

test('sent again after a failure: time only, no moon', async (t) => {
  const server = await phoneServer(t);
  t.mock.method(console, 'error', () => {});
  const { db, notifications } = app({ notify_channel: 'ntfy', ntfy_server: server.url, ntfy_topic: 'moon' });
  server.mode = 500;
  await notifications.notify('print', null, { title: 'Druck fertig', text: '' });
  server.mode = 200;
  pauseOver(db);
  await notifications.flushQuiet();
  assert.match(server.titles[0], /^\d{2}:\d{2} · Druck fertig$/);
});
