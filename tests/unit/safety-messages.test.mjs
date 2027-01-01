// Danger messages (kind "safety"): no box and no feature switches them off, quiet hours do not hold them, they go to every way that is set up
// with the highest priority and to every webhook. Also: webhooks get price and stock alerts with the channel off, a webhook that chose the former
// kind keeps its messages, and an outlet is read again right after switching. ntfy, Telegram, mail server, webhook and Tasmota are stand-ins here.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { DatabaseSync } from 'node:sqlite';
import { createNotifications } from '../../layerholm/lib/mail/notifications.js';
import { createInterface } from '../../layerholm/lib/core/interface.js';
import { createPower } from '../../layerholm/lib/power/power.js';
import { smtpFake } from './notify-smtp.mjs';

const phone = [], hooked = [], mails = [];
let relayOn = true;
const smtp = await smtpFake((text) => { mails.push(text); }, () => false);
/** Webhook and Tasmota stand-in in one server. */
const server = http.createServer(async (req, res) => {
  const chunks = [];
  for await (const chunk of req) chunks.push(chunk);
  const url = new URL(String(req.url), 'http://x');
  if (url.pathname === '/hook') { hooked.push(JSON.parse(Buffer.concat(chunks).toString())); res.end(); return; }
  const command = url.searchParams.get('cmnd') || '';
  if (/^Power1? (Off|0)$/i.test(command)) relayOn = false;
  res.setHeader('Content-Type', 'application/json');
  res.end(JSON.stringify(command === 'Status 0' || command === 'Status 10' || !/power/i.test(command)
    ? { Status: { FriendlyName: ['x'] }, StatusSTS: { POWER: relayOn ? 'ON' : 'OFF' }, StatusSNS: { ENERGY: { Power: relayOn ? 300 : 0, Total: 1 } } }
    : { POWER: relayOn ? 'ON' : 'OFF' }));
});
await new Promise((resolve) => { server.listen(0, '127.0.0.1', () => resolve(undefined)); });
const HOST = `127.0.0.1:${/** @type {any} */ (server.address()).port}`;
const realFetch = globalThis.fetch;
/** ntfy and Telegram answer here; everything else goes to the server above. @param {any} url @param {any} options @returns {Promise<Response>} */
globalThis.fetch = async (url, options) => {
  const to = String(url);
  if (to.startsWith(`http://${HOST}`)) return realFetch(url, options);
  assert.ok(to.startsWith('http://127.0.0.1:9') || to.startsWith('https://api.telegram.org/'), `no network in this test: ${to}`);
  phone.push({ to, ...JSON.parse(String(options.body)) });
  return Response.json({ id: 'x', ok: true, result: {} });
};
test.after(() => { globalThis.fetch = realFetch; server.close(); smtp.close(); });

/** Wait until the list has this many entries (webhooks are sent in the background). @param {any[]} list @param {number} n */
const until = async (list, n) => { for (let i = 0; i < 500 && list.length < n; i++) await new Promise((r) => { setTimeout(r, 10); }); };

/**
 * Notification module with the real webhook module.
 * @param {Record<string, any>} settings
 * @param {string[]} [off] features that are switched off
 * @param {object} [more] further dependencies
 */
function world(settings, off = [], more = {}) {
  const db = new DatabaseSync(':memory:');
  db.exec('CREATE TABLE alert_state (key TEXT PRIMARY KEY, value TEXT); CREATE TABLE notify_queue (id INTEGER PRIMARY KEY, ts TEXT, type TEXT, msg TEXT)');
  const all = { ui: { features: Object.fromEntries(off.map((f) => [f, false])) }, ...settings };
  let iface = null;
  /** The webhooks, once created. */
  const getInterface = () => iface;
  /** No job events. */
  const eventFromNotify = () => {};
  /** A feature is on unless it is in the list. */
  const featOn = (key) => !off.includes(key);
  const n = createNotifications(/** @type {any} */ ({ db, HttpError: Refused, getSettings: () => all, featOn, getInterface, eventFromNotify, ...more }));
  /** Kinds of the webhook selection. */
  const notifyTypes = () => n.NOTIFY_TYPES;
  /** Nothing is logged or linked here. */
  const silent = () => '';
  iface = createInterface(/** @type {any} */ ({ db, HttpError: Error, featOn, logEvent: silent, notifyTypes, appUrl: silent }));
  /** A webhook on the stand-in that chose these kinds. @param {string[]} events */
  const hook = (events) => db.prepare("INSERT INTO webhooks (name, url, events, secret) VALUES ('h', ?, ?, 's')").run(`http://${HOST}/hook`, JSON.stringify(events));
  phone.length = 0; hooked.length = 0; mails.length = 0;
  return { n, db, hook };
}

/** Keeps status and words of a refused request. */
class Refused extends Error {
  /** @param {number} status @param {string} words */
  constructor(status, words) { super(words); this.status = status; }
}

/** Quiet hours around now. */
function quietNow() {
  const hour = Number(new Date().toLocaleString('en-US', { timeZone: 'Europe/Berlin', hour: 'numeric', hourCycle: 'h23' }));
  return { notify_quiet_from: (hour + 23) % 24, notify_quiet_to: (hour + 2) % 24 };
}
const NTFY = { notify_channel: 'ntfy', ntfy_server: 'http://127.0.0.1:9', ntfy_topic: 'topic' };
const ALARM = { title: 'Alarm', text: 'x' };

test('safety: sent although the box was unticked, in quiet hours, with the feature off, with priority 5', async () => {
  const w = world({ ...NTFY, ...quietNow(), notify_types: { safety: false, hms: false } }, ['notify']);
  assert.equal(await w.n.notify('safety', null, ALARM), true);
  assert.deepEqual(phone.map((p) => [p.title, p.priority]), [['Alarm', 5]]);
});

test('safety: the settings keep it on, whatever a client sends', async () => {
  const stored = [];
  const w = world(NTFY);
  const db = w.db;
  db.exec('CREATE TABLE settings (key TEXT PRIMARY KEY, value TEXT)');
  /** Reads the body and remembers the answer. */
  const routes = world(NTFY, [], { db, readBody: async () => ({ types: { safety: false, hms: false } }), reply: (_res, _code, body) => stored.push(body) });
  await routes.n.notifyRoutes({ req: { headers: {} }, res: {}, url: new URL('http://x'), method: 'PUT', action: 'config' });
  assert.equal(JSON.parse(String(db.prepare("SELECT value FROM settings WHERE key = 'notify_types'").get()?.value)).safety, true);
});

test('safety: chat, group (no choice, feature off) and additional mail (feature off), mail marked as important', async () => {
  const w = world({ notify_channel: 'telegram', tg_token: '1:token', tg_chat: '42', tg_group: '-100', tg_group_types: [], notify_email_extra: true,
    smtp_host: '127.0.0.1', smtp_port: smtp.port, smtp_secure: 'none', smtp_from: 'w@example.org' }, ['tg_group', 'email', 'notify']);
  assert.equal(await w.n.notify('safety', null, ALARM), true);
  assert.deepEqual(phone.map((p) => p.chat_id), ['42', '-100']);
  assert.equal(mails.length, 1);
  assert.match(mails[0], /^Importance: high$/m);
});

test('safety: the channel "email" with the email feature off still gets the alarm', async () => {
  const w = world({ notify_channel: 'email', smtp_host: '127.0.0.1', smtp_port: smtp.port, smtp_secure: 'none', smtp_from: 'w@example.org' }, ['email']);
  assert.equal(await w.n.notify('safety', null, ALARM), true);
  assert.equal(mails.length, 1);
  assert.equal(await w.n.notify('print', null, ALARM), false, 'other kinds keep following the feature');
});

test('safety: every webhook gets it, under the event name of before and marked', async () => {
  const w = world({ notify_channel: 'off' });
  for (const events of [['hms'], ['price'], ['*'], ['safety']]) w.hook(events);
  await w.n.notify('safety', 'k', ALARM);
  await until(hooked, 4);
  assert.deepEqual(hooked.map((h) => [h.event, h.safety]), [['hms', true], ['hms', true], ['hms', true], ['hms', true]]);
});

test('a webhook that chose the former kind keeps its message, one that chose the new kind gets that name', async () => {
  const w = world({ notify_channel: 'off' });
  w.hook(['dryrec']); w.hook(['dry']); w.hook(['*']); w.hook(['price']);
  await w.n.notify('dry', 'done', { title: 'Trockner fertig', formerly: 'dryrec' });
  await until(hooked, 3);
  await new Promise((r) => { setTimeout(r, 50); });
  assert.deepEqual(hooked.map((h) => h.event).sort(), ['dry', 'dry', 'dryrec']);
});

test('channel off: price alerts, minimum stock and an almost empty spool still reach the webhook', async () => {
  const spool = { id: 1, manufacturer: 'M', material: 'PLA', color: 'rot', ams_unit_id: 1, ams_slot: 1, weight_g: 1000, status: 'open' };
  const item = { id: 7, kind: 'other', description: 'Düse', effective_price: 5, target_price: 6, target_hit: true };
  const w = world({ notify_channel: 'off' }, [], { effRemaining: () => 20, spoolLabel: () => 'Rolle', listShopping: () => [item], today: () => '2026-12-25' });
  w.db.exec(`CREATE TABLE ams_units (id INTEGER, name TEXT, printer_id INTEGER); CREATE TABLE IF NOT EXISTS settings (key TEXT PRIMARY KEY, value TEXT);
    CREATE TABLE sorts (manufacturer TEXT, material TEXT, color TEXT, min_stock INTEGER);
    CREATE TABLE printers (id INTEGER PRIMARY KEY, name TEXT, ip TEXT, active INTEGER DEFAULT 1);
    CREATE TABLE spools (id INTEGER, manufacturer TEXT, material TEXT, color TEXT, ams_unit_id INTEGER, ams_slot INTEGER, weight_g REAL, status TEXT);
    INSERT INTO sorts VALUES ('M', 'PETG', 'blau', 2)`);
  w.db.prepare('INSERT INTO spools VALUES (?, ?, ?, ?, ?, ?, ?, ?)').run(...Object.values(spool));
  w.hook(['*']);
  await w.n.checkPriceAlerts();
  await w.n.stockTick();
  await until(hooked, 3);
  assert.deepEqual(hooked.map((h) => h.event).sort(), ['low', 'price', 'stock']);
});

test('the test message without a channel names all three', async () => {
  const w = world({ notify_channel: 'off' });
  await assert.rejects(w.n.notifyRoutes({ req: {}, res: {}, url: new URL('http://x'), method: 'POST', action: 'test' }), /ntfy, Telegram oder E-Mail/);
});

test('the settings say whether an alarm would reach anybody', async () => {
  /** What GET /api/notify/config answers. @param {any} w */
  const reach = async (w) => {
    const answers = [];
    await w.n.notifyRoutes({ req: { me: { role: 'admin' } }, res: {}, url: new URL('http://x'), method: 'GET', action: 'config' });
    return answers;
  };
  const got = [];
  /** Keeps the answer. */
  const reply = (_res, _code, body) => got.push(body.safety_reach);
  for (const settings of [{}, { notify_channel: 'ntfy' }, NTFY, { notify_channel: 'telegram', tg_token: '1:t' }]) await reach(world(settings, [], { reply }));
  const hooks = world({}, [], { reply });
  hooks.hook(['price']);
  await reach(hooks);
  assert.deepEqual(got, [false, false, true, false, true]);
});

test('an outlet is read again after switching, so that no old power reading stays', async () => {
  const db = new DatabaseSync(':memory:');
  db.exec('CREATE TABLE power_meter (key TEXT PRIMARY KEY, wh REAL)');
  relayOn = true;
  /** No PV system to ask. */
  const noPv = async () => {};
  const power = createPower(/** @type {any} */ ({ db, HttpError: Error, getSettings: () => ({ power_strips: [`tasmota:${HOST}`] }),
    pv: { poll: noPv } }));
  const key = `tasmota:${HOST}#0`;
  power.outlets.set(key, { ip: `tasmota:${HOST}`, ch: 0, w: 300, wh: 1, on: true, ts: Date.now(), mono: 0 });
  await power.powerSwitch(key, false);
  // shorter than the first regular query after the start, which would read the outlet anyway
  for (const end = Date.now() + 800; Date.now() < end && power.outlets.get(key)?.w !== 0;) await new Promise((r) => { setTimeout(r, 10); });
  assert.equal(power.outlets.get(key)?.w, 0);
});
