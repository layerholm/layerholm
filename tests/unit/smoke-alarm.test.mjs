// Smoke detector from Home Assistant: on an alarm the printer and dryer outlets go off once (other outlets stay), the message says what
// really happened, quiet detectors arm it again, and an unreachable Home Assistant switches nothing.
import { test, mock } from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { createSecurity } from '../../layerholm/lib/auth/security.js';

/** Let the polling round run to its end. */
const settle = async () => { for (let i = 0; i < 20; i++) await new Promise((r) => setImmediate(r)); };

/**
 * Security part with stand-ins for Home Assistant, outlets and notifications.
 * @param {Record<string, any>} [more] settings and switches
 */
function world(more = {}, db = new DatabaseSync(':memory:')) {
  db.exec('CREATE TABLE IF NOT EXISTS settings (key TEXT PRIMARY KEY, value TEXT); CREATE TABLE IF NOT EXISTS printers (id INTEGER PRIMARY KEY, name TEXT, active INTEGER)');
  /** The settings the app has stored. */
  const stored = () => Object.fromEntries(db.prepare('SELECT key, value FROM settings').all().map((r) => [r.key, JSON.parse(r.value)]));
  const w = { sensors: { 'binary_sensor.smoke': 'off' }, switched: [], sent: [], asked: 0, broken: [], on: true, map: { a: 'printer:1', b: 'dryer', c: 'light' },
    settings: { smoke_entities: ['binary_sensor.smoke'], ha_url: 'http://127.0.0.1:9', ha_token: 'x', ...more } };
  /** Home Assistant stand-in: the state of the asked detector. */
  w.fetch = async (url) => {
    w.asked++;
    const entity = decodeURIComponent(String(url).split('/').pop() || '');
    if (!(entity in w.sensors)) return new Response('', { status: 404 });
    return new Response(JSON.stringify({ state: w.sensors[entity], attributes: { friendly_name: 'Melder Werkstatt' } }));
  };
  w.security = createSecurity(/** @type {any} */ ({
    db, getSettings: () => ({ ...w.settings, ...stored() }), notify: (kind, key, msg) => w.sent.push({ kind, ...msg }),
      featOn: (name) => name !== 'emergency_stop' && (name !== 'smoke_alarm' || w.on), // the emergency BUTTON is hidden in all cases
    powerConfig: () => ({ map: w.map }), outlets: new Map(), today: () => '2026-12-23', getRow: () => undefined,
    /** An error with an HTTP status. */
    HttpError: class extends Error { constructor(s, m) { super(m); this.status = s; } },
    /** Switch an outlet of the stand-in. */
    powerSwitch: async (key, on) => { if (w.broken.includes(key)) throw new Error('Steckdose antwortet nicht'); w.switched.push(`${key}:${on}`); },
  }));
  Object.assign(w, { db, stored });
  return w;
}

/**
 * Fake clock and fetch around a world built inside (the interval must be created under the fake clock).
 * @param {(w: any, tick: () => Promise<void>) => Promise<void>} body
 * @param {Record<string, any>} [more] settings
 */
async function withWorld(body, more) {
  mock.timers.enable({ apis: ['setInterval'] });
  const real = globalThis.fetch;
  try {
    const w = world(more);
    globalThis.fetch = /** @type {any} */ ((url) => w.fetch(url));
    await body(w, async () => { mock.timers.tick(20000); await settle(); });
  } finally { globalThis.fetch = real; mock.timers.reset(); }
}

test('switched off: nothing is asked and nothing switched', () => withWorld(async (w, tick) => {
  w.on = false;
  w.sensors['binary_sensor.smoke'] = 'on';
  await tick();
  assert.equal(w.asked, 0);
  assert.deepEqual(w.switched, []);
}));

test('alarm switches printer and dryer off once, quiet arms it again', () => withWorld(async (w, tick) => {
  await tick();
  assert.deepEqual([w.switched, w.sent], [[], []]);
  w.sensors['binary_sensor.smoke'] = 'on';
  await tick();
  assert.deepEqual(w.switched.sort(), ['a:false', 'b:false']);
  const alarm = w.sent.find((m) => m.title === '🔥 Melder schlägt an');
  assert.ok(alarm && alarm.urgent && /Melder Werkstatt \(on\): 2 Steckdose/.test(alarm.text), alarm?.text);
  assert.equal(w.security.status().smoke.alarm, true);
  await tick();
  assert.equal(w.switched.length, 2, 'no second switching while the alarm lasts');
  w.sensors['binary_sensor.smoke'] = 'off';
  await tick();
  assert.equal(w.security.status().smoke.alarm, false);
  w.sensors['binary_sensor.smoke'] = 'smoke';
  await tick();
  assert.equal(w.switched.length, 4);
}));

test('an outlet that does not answer is named in the alarm', () => withWorld(async (w, tick) => {
  w.broken.push('a');
  w.sensors['binary_sensor.smoke'] = 'on';
  await tick();
  const alarm = w.sent.find((m) => m.title === '🔥 Melder schlägt an');
  assert.ok(/NICHT aus: a: Steckdose antwortet nicht\. Von Hand ausschalten!/.test(alarm?.text), alarm?.text);
}));

test('no outlet assigned: the message says that switching off failed', () => withWorld(async (w, tick) => {
  w.map = { c: 'light' };
  w.sensors['binary_sensor.smoke'] = 'on';
  await tick();
  assert.deepEqual(w.switched, []);
  assert.ok(w.sent.some((m) => m.title === '🔥 Melder schlägt an, Abschalten fehlgeschlagen!' && m.urgent && /Sofort von Hand/.test(m.text)));
}));

test('Home Assistant unreachable or unknown detector: nothing switched, the error shows in the status', () => withWorld(async (w, tick) => {
  w.sensors = {};
  await tick();
  assert.deepEqual([w.switched, w.sent], [[], []]);
  assert.match(w.security.status().smoke.error, /binary_sensor\.smoke gibt es nicht/);
}));

test('only detectors and sensors are accepted as entities', async () => {
  const answers = [];
  /** Stand-in for the notification. */
  const send = (res, status, body) => answers.push(body);
  const security = createSecurity(/** @type {any} */ ({ db: new DatabaseSync(':memory:'), getSettings: () => ({}), powerConfig: () => ({ map: {} }), send,
    /** An error with an HTTP status, as the app throws it. */
    readBody: async () => ({ entities: 'lock.haustuer' }), HttpError: class extends Error { constructor(s, m) { super(m); this.status = s; } } }));
  await assert.rejects(security.handle('smoke', undefined, 'PUT', {}, {}, null), (e) => /** @type {any} */ (e).status === 400 && /lock\.haustuer/.test(e.message));
  assert.equal(answers.length, 0);
});

test('switched off or without a detector during an alarm: watching again switches off again', () => withWorld(async (w, tick) => {
  w.sensors['binary_sensor.smoke'] = 'on';
  await tick();
  assert.equal(w.switched.length, 2);
  w.on = false;
  await tick();
  assert.equal(w.security.status().smoke.alarm, false);
  w.on = true;
  await tick();
  assert.equal(w.switched.length, 4, 'the outlets were switched on again in between');
  w.settings.smoke_entities = [];
  await tick();
  assert.equal(w.security.status().smoke.alarm, false);
  w.settings.smoke_entities = ['binary_sensor.smoke'];
  await tick();
  assert.equal(w.switched.length, 6);
}));

/** Titles of the messages so far. */
const titles = (w) => w.sent.map((m) => m.title);
const TWO = { smoke_entities: ['binary_sensor.smoke', 'binary_sensor.second'] };

test('an outlet that did not answer is switched off as soon as it does, and that is reported once', () => withWorld(async (w, tick) => {
  w.broken = ['a'];
  w.sensors['binary_sensor.smoke'] = 'on';
  await tick();
  assert.match(w.sent[0].text, /NICHT aus[\s\S]*versucht es weiter/);
  await tick();
  assert.equal(w.sent.length, 1, 'as long as it does not answer, nothing new is said');
  w.broken = [];
  await tick();
  await tick();
  assert.deepEqual(w.switched, ['b:false', 'a:false']);
  assert.deepEqual(titles(w), ['🔥 Melder schlägt an', '🔥 Jetzt auch ausgeschaltet']);
}));

test('an outlet that has switched off is left alone while the same alarm runs', () => withWorld(async (w, tick) => {
  w.sensors['binary_sensor.smoke'] = 'on';
  await tick();
  await tick();
  assert.deepEqual(w.switched, ['a:false', 'b:false']);
}));

test('an outlet assigned to a printer during the alarm is switched off too', () => withWorld(async (w, tick) => {
  w.sensors['binary_sensor.smoke'] = 'on';
  await tick();
  w.map = { ...w.map, c: 'printer:2' };
  await tick();
  assert.deepEqual(w.switched, ['a:false', 'b:false', 'c:false']);
}));

test('once the alarm is over nothing is tried any more', () => withWorld(async (w, tick) => {
  w.broken = ['a'];
  w.sensors['binary_sensor.smoke'] = 'on';
  await tick();
  w.sensors['binary_sensor.smoke'] = 'off';
  await tick();
  w.broken = [];
  await tick();
  assert.deepEqual(w.switched, ['b:false']);
}));

test('a second detector during a running alarm switches off and reports again', () => withWorld(async (w, tick) => {
  w.sensors['binary_sensor.smoke'] = 'on';
  w.sensors['binary_sensor.second'] = 'off';
  await tick();
  w.sensors['binary_sensor.second'] = 'on';
  await tick();
  await tick();
  assert.deepEqual(w.switched, ['a:false', 'b:false', 'a:false', 'b:false']);
  assert.deepEqual(titles(w), ['🔥 Melder schlägt an', '🔥 Melder schlägt an']);
}, TWO));

test('two detectors at once are one alarm; a detector taken off the list does not keep it running', () => withWorld(async (w, tick) => {
  w.sensors['binary_sensor.smoke'] = 'on';
  w.sensors['binary_sensor.second'] = 'on';
  await tick();
  assert.equal(w.sent.length, 1);
  w.settings.smoke_entities = ['binary_sensor.smoke'];
  w.sensors['binary_sensor.smoke'] = 'off';
  await tick();
  assert.equal(w.security.status().smoke.alarm, false);
}, TWO));

test('the dryer outlet that did not answer is tried again and the drying run ends', () => withWorld(async (w, tick) => {
  w.broken = ['b'];
  w.sensors['binary_sensor.smoke'] = 'on';
  await tick();
  const before = w.sent.filter((m) => m.kind === 'dry').length;
  w.broken = [];
  await tick();
  assert.ok(w.switched.includes('b:false'));
  assert.equal(before, 0);
  assert.equal(w.sent.filter((m) => m.kind === 'dry').length, 1);
}, { dryer_run: { key: 'b', spool_ids: [], start: '2026-12-23T10:00:00Z', until: '2099-01-01T00:00:00Z' } }));

test('a power strip: every printer socket goes off, the others stay, and only the one that did not switch is tried again', () => withWorld(async (w, tick) => {
  w.map = { '127.0.0.1#0': 'printer:1', '127.0.0.1#1': 'printer:2', '127.0.0.1#2': 'light', '127.0.0.1#3': 'dryer' };
  w.broken = ['127.0.0.1#1'];
  w.sensors['binary_sensor.smoke'] = 'on';
  await tick();
  w.broken = [];
  await tick();
  assert.deepEqual(w.switched, ['127.0.0.1#0:false', '127.0.0.1#3:false', '127.0.0.1#1:false']);
}));

/** A second app on the same settings: what a restart leaves. @param {any} w @returns {any} */
function restarted(w) {
  const again = world(w.settings, w.db);
  again.sensors = w.sensors;
  return again;
}
test('after a restart during the alarm a socket somebody turned on again stays on, one that did not answer is tried again', () => withWorld(async (w, tick) => {
  w.broken = ['a'];
  w.sensors['binary_sensor.smoke'] = 'on';
  await tick();
  assert.deepEqual(w.switched, ['b:false']);
  const again = restarted(w);
  globalThis.fetch = /** @type {any} */ ((url) => again.fetch(url));
  await tick();
  assert.deepEqual(again.switched, ['a:false'], 'b is not switched a second time');
}));

test('the detector of the alarm stops answering: retries go on, for 24 hours at the most', () => withWorld(async (w, tick) => {
  const real = Date.now;
  let ahead = 0;
  Date.now = () => real() + ahead;
  try {
    w.broken = ['a', 'b'];
    w.sensors['binary_sensor.smoke'] = 'on';
    await tick();
    w.sensors['binary_sensor.smoke'] = 'unavailable';
    await tick();
    ahead = 23 * 3600000;
    w.broken = ['b'];
    await tick();
    assert.deepEqual(w.switched, ['a:false']);
    assert.equal(w.security.status().smoke.alarm, true);
    ahead = 25 * 3600000;
    w.broken = [];
    await tick();
    assert.deepEqual(w.switched, ['a:false']);
    assert.equal(w.security.status().smoke.alarm, false);
    assert.equal(w.stored().smoke_running, undefined);
  } finally { Date.now = real; }
}));

/** What the guard answers: null = go ahead. @param {any} w @param {object} [user] @param {object} [body] @returns {{message: string, alarm: boolean}|null} */
function guard(w, user, body) {
  let refusal = null;
  try { w.security.alarmGuard(user, body); } catch (e) { refusal = e; }
  return refusal;
}

test('while the alarm runs: a person is asked and may go ahead, bot and interface are refused, over means free at once', () => withWorld(async (w, tick) => {
  const person = { name: 'chef' };
  assert.equal(guard(w), null);
  w.sensors['binary_sensor.smoke'] = 'on';
  await tick();
  assert.match(guard(w, person, {}).message, /Trotzdem einschalten\?/);
  assert.equal(guard(w, person, {}).alarm, true);
  assert.equal(guard(w, person, { despite_alarm: true }), null);
  for (const user of [undefined, { name: 'API: ha', api: true }]) {
    assert.equal(guard(w, user, { despite_alarm: true }).alarm, false);
  }
  w.sensors['binary_sensor.smoke'] = 'unavailable';
  await tick();
  assert.ok(guard(w), 'nobody knows that it is over');
  w.sensors['binary_sensor.smoke'] = 'off';
  await tick();
  assert.equal(guard(w), null);
}));

/** The detector is out for so long and comes back with its alarm, with or without a restart of the app in between. @param {number} minutes @param {boolean} restart */
const backAfter = (minutes, restart) => withWorld(async (w, tick) => {
  const real = Date.now;
  let ahead = 0;
  Date.now = () => real() + ahead;
  try {
    w.sensors['binary_sensor.smoke'] = 'on';
    await tick();
    w.sensors['binary_sensor.smoke'] = 'unavailable';
    await tick();
    let app = w;
    if (restart) {
      app = restarted(w);
      globalThis.fetch = /** @type {any} */ ((url) => app.fetch(url));
    }
    ahead = minutes * 60000;
    app.sensors['binary_sensor.smoke'] = 'on';
    app.switched.length = 0;
    app.sent.length = 0;
    await tick();
    const anew = minutes > 10;
    assert.deepEqual(app.switched, anew ? ['a:false', 'b:false'] : [], `${minutes} min, restart ${restart}`);
    assert.equal(app.sent.filter((m) => m.title === '🔥 Melder schlägt an').length, anew ? 1 : 0);
  } finally { Date.now = real; }
});

test('a detector back with its alarm after more than 10 minutes is a new alarm: everything off again', () => backAfter(11, false));
test('the same when the app was restarted during the outage', () => backAfter(11, true));
test('back after a short outage it is the same alarm, what was turned on again stays on', () => backAfter(9, false));
