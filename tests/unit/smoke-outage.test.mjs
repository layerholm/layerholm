// A smoke detector that cannot be read: one urgent message after 10 minutes, one when it is back, nothing on a short wobble or after a
// restart, and nothing is ever switched off by it. A smoke alarm sends one message.
import { test, mock } from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { createSecurity } from '../../layerholm/lib/auth/security.js';

const ENTITY = 'binary_sensor.smoke';
/** Let the polling round run to its end. */
const settle = async () => { for (let i = 0; i < 30; i++) await new Promise((r) => setImmediate(r)); };

/** The app's database with Home Assistant, outlets and messages as stand-ins; restart() is the app started again. @returns {any} */
function world() {
  const db = new DatabaseSync(':memory:');
  db.exec('CREATE TABLE settings (key TEXT PRIMARY KEY, value TEXT); CREATE TABLE printers (id INTEGER PRIMARY KEY, name TEXT, active INTEGER)');
  const w = { db, state: 'off', status: 200, sent: [], switched: [] };
  /** Home Assistant stand-in. */
  w.fetch = async () => {
    if (w.status === 0) throw Object.assign(new TypeError('fetch failed'), { cause: { code: 'ECONNREFUSED' } });
    return new Response(JSON.stringify({ state: w.state, attributes: { friendly_name: 'Melder Werkstatt' } }), { status: w.status });
  };
  /** The settings as the app stores them. */
  const settings = () => Object.fromEntries(db.prepare('SELECT key, value FROM settings').all().map((r) => [r.key, JSON.parse(r.value)]));
  /** The app is started (again) on the same database. */
  w.restart = () => {
    w.security = createSecurity(/** @type {any} */ ({ db, getSettings: () => ({ smoke_entities: [ENTITY], ha_url: 'http://127.0.0.1:9', ha_token: 'x', ...settings() }),
      notify: (kind, key, msg) => w.sent.push(msg), featOn: (name) => name === 'smoke_alarm', powerConfig: () => ({ map: { a: 'printer:1' } }), outlets: new Map(),
      today: () => '2026-12-25', getRow: () => undefined,
      /** Note the switching. */
      powerSwitch: async (key, on) => { w.switched.push(`${key}:${on}`); } }));
  };
  return w;
}

/** Fake clock and fetch around a world; minutes(n) lets the app poll for so long. @param {(w: any, minutes: (n: number) => Promise<void>) => Promise<void>} body */
async function withWorld(body) {
  mock.timers.enable({ apis: ['setInterval', 'Date'], now: Date.parse('2026-12-25T10:00:00Z') });
  const real = globalThis.fetch;
  try {
    const w = world();
    w.restart();
    globalThis.fetch = /** @type {any} */ ((url) => w.fetch(url));
    await body(w, async (n) => { for (let i = 0; i < n * 3; i++) { mock.timers.tick(20000); await settle(); } });
  } finally { globalThis.fetch = real; mock.timers.reset(); }
}
/** Titles of the messages sent. */
const titles = (w) => w.sent.map((m) => m.title);

/** What the stand-in answers during each kind of outage (status 0 = no connection) */
const OUTAGES = { unavailable: { state: 'unavailable' }, unknown: { state: 'unknown' }, 'HTTP 500': { status: 500 }, 'a missing entity': { status: 404 },
  'no Home Assistant': { status: 0 } };

for (const [what, outage] of Object.entries(OUTAGES)) {
  test(`${what}: one urgent message after 10 minutes, one when it is back, nothing switched`, () => withWorld(async (w, minutes) => {
    await minutes(1);
    Object.assign(w, outage);
    await minutes(9);
    assert.deepEqual(w.sent, []);
    assert.equal(w.security.status().smoke.outages.length, 1, 'shown on the page right away');
    await minutes(30);
    assert.deepEqual(titles(w), ['⚠ Melder ausgefallen']);
    assert.ok(w.sent[0].urgent && w.security.status().smoke.outages[0].long);
    w.state = 'off'; w.status = 200;
    await minutes(5);
    assert.deepEqual(titles(w), ['⚠ Melder ausgefallen', '✅ Melder wieder da']);
    assert.deepEqual([w.switched, w.security.status().smoke.outages], [[], []]);
  }));
}

test('a short wobble says nothing, and a flaky detector does not start a new outage each time', () => withWorld(async (w, minutes) => {
  for (let i = 0; i < 3; i++) { w.state = 'unavailable'; await minutes(3); w.state = 'off'; await minutes(3); }
  assert.deepEqual(w.sent, []);
  for (let i = 0; i < 12; i++) { w.state = 'unavailable'; await minutes(1); w.state = 'off'; await minutes(1 / 3); }
  assert.deepEqual(titles(w), ['⚠ Melder ausgefallen'], 'out most of the time: told once');
}));

test('after a restart of the app the message is not repeated', () => withWorld(async (w, minutes) => {
  w.state = 'unavailable';
  await minutes(12);
  const now = Date.now();
  mock.timers.reset(); // the timers of the stopped app are gone
  mock.timers.enable({ apis: ['setInterval', 'Date'], now });
  w.restart();
  await minutes(12);
  assert.deepEqual(titles(w), ['⚠ Melder ausgefallen']);
  w.state = 'off';
  await minutes(3);
  assert.deepEqual(titles(w), ['⚠ Melder ausgefallen', '✅ Melder wieder da']);
}));

test('a smoke alarm: one message with the detector and what was switched off', () => withWorld(async (w, minutes) => {
  w.state = 'on';
  await minutes(1);
  w.state = 'unavailable';
  await minutes(1);
  w.state = 'on';
  await minutes(1);
  assert.deepEqual(titles(w), ['🔥 Melder schlägt an']);
  assert.ok(w.sent[0].urgent && /Melder Werkstatt \(on\): 1 Steckdose/.test(w.sent[0].text), w.sent[0].text);
  assert.deepEqual(w.switched, ['a:false']);
}));

test('a state configured as alarm never counts when the detector is out', () => withWorld(async (w, minutes) => {
  w.db.prepare("INSERT INTO settings VALUES ('smoke_states', '\"on, unavailable\"')").run();
  w.state = 'unavailable';
  await minutes(1);
  assert.deepEqual(w.switched, []);
}));

test('a clock set back does not put off the message about a detector that is out', () => withWorld(async (w, minutes) => {
  w.state = 'unavailable';
  await minutes(1);
  const now = Date.now;
  Date.now = () => now() - 3 * 60 * 60 * 1000; // the clock is set back; the timers run on
  try { await minutes(12); } finally { Date.now = now; }
  assert.deepEqual(titles(w), ['⚠ Melder ausgefallen']);
}));
