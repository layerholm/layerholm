// Stock: dry places, drying hint, low limit and fallback spool

import test from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { nameKeyRegister } from '../../layerholm/lib/util/name-key.js';
import { createFallbackRole } from '../../layerholm/lib/core/fallback-role.js';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';
import { dryingRulesScript } from '../../layerholm/lib/inventory/drying-rules.js';
import { dryPlaceNames } from '../../layerholm/lib/inventory/drying-advice.js';
import { source, cut } from './browser-source.mjs';
import { createStockHumidity } from '../../layerholm/lib/inventory/stock-humidity.js';
import { setupSchema } from '../../layerholm/lib/db/schema.js';
import { createNotifications } from '../../layerholm/lib/mail/notifications.js';
import { lowLimit, isSampleSize } from '../../layerholm/lib/util/util.js';
import { createLabelPhoto } from '../../layerholm/lib/labels/label-photo.js';
import { tempDir } from '../../tools/temp-run.mjs';

// ---------- fallback role ----------
// Unit test: switch to a fallback spool in the middle of a print (lib/core/fallback-role.js applyBackupSplit). Case from 27.11.2026:
// In the slot history there is an entry without a spool between the old spool and the fallback spool (slot 254 = just unloaded) –
// the switch was overlooked, the fallback spool stayed at 1000 g.

/**
 * Small database with two identical PETG spools, one print (everything booked to spool 1) and the slot history.
 * @param {string} trayLog slot history as JSON
 * @returns {DatabaseSync}
 */
function testDb(trayLog) {
  const db = new DatabaseSync(':memory:');
  nameKeyRegister(db); // like the server's own connection
  db.exec(`CREATE TABLE spools (id INTEGER PRIMARY KEY, material TEXT, color TEXT, color_hex TEXT, remaining_g REAL, status TEXT, price REAL,
      weight_g REAL, opened_at TEXT);
    CREATE TABLE printer_jobs (id INTEGER PRIMARY KEY, name TEXT, state TEXT, percent REAL, tray_log TEXT);
    CREATE TABLE prints (id INTEGER PRIMARY KEY, date TEXT, grams REAL, cost_material REAL);
    CREATE TABLE print_items (id INTEGER PRIMARY KEY, print_id INTEGER, spool_id INTEGER, label TEXT, grams REAL, cost REAL, deducted_g REAL);
    CREATE TABLE usage_log (id INTEGER PRIMARY KEY, spool_id INTEGER, print_id INTEGER, source TEXT, delta_g REAL, remaining_after REAL);`);
  db.prepare("INSERT INTO spools VALUES (55, 'PETG', 'White', '#ffffff', 0, 'opened', 20, 1000, NULL)").run();
  db.prepare("INSERT INTO spools VALUES (94, 'PETG', 'White', '#ffffff', 1000, 'new', 20, 1000, NULL)").run();
  db.prepare("INSERT INTO printer_jobs VALUES (26, 'Shoe Organizer', 'FINISH', 100, ?)").run(trayLog);
  db.prepare("INSERT INTO prints VALUES (1, '2026-11-27', 136.7, 2.73)").run();
  db.prepare("INSERT INTO print_items VALUES (1, 1, 55, 'PETG White', 136.7, 2.73, 60)").run();
  db.prepare("INSERT INTO usage_log (id, spool_id, source, remaining_after) VALUES (1, 55, 'manual', 60)").run();
  return db;
}

/**
 * Fallback spool with simple helpers instead of the whole core.
 * @param {DatabaseSync} db
 * @returns {{ applyBackupSplit: (jobId: number, printId: number) => object[] }}
 */
function replacement(db) {
  const getRow = (table, id) => db.prepare(`SELECT * FROM ${table} WHERE id = ?`).get(id);
  return createFallbackRole({
    db, getRow, transaction: (fn) => fn(), round2: (n) => Math.round(n * 100) / 100, norm: (s) => String(s || '').toLowerCase().trim(),
    effRemaining: (s) => (s.remaining_g == null ? null : Number(s.remaining_g)), spoolLabel: (s) => `${s.material} ${s.color}`,
    deductedNow: (before, after, g) => g, logUsage: () => {}, costsNewCompute: () => ({}), jobEvent: () => {},
    rebookPrintItems: (print, items) => items.forEach((it) => db.prepare('UPDATE print_items SET grams = ? WHERE id = ?').run(it.grams, it.id)),
  });
}

test('Ersatzrolle: Wechsel wird erkannt, auch wenn dazwischen „kein Fach“ steht', () => {
  const db = testDb('[[0,"1:254:1",null],[0,"1:2:4",55],[49,"1:254:1",null],[51,"1:2:1",94],[100,"1:254:1",null]]');
  const done = replacement(db).applyBackupSplit(26, 1);
  assert.equal(done.length, 1);
  const items = db.prepare('SELECT spool_id, grams FROM print_items WHERE print_id = 1 ORDER BY spool_id').all();
  assert.deepEqual(items.map((i) => i.spool_id), [55, 94], 'beide Rollen stehen im Druck');
  assert.equal(Math.round(items[0].grams + items[1].grams), 137, 'Summe bleibt der ganze Druck');
  const backup = db.prepare('SELECT remaining_g, status FROM spools WHERE id = 94').get();
  assert.ok(backup.remaining_g < 1000, 'Ersatzrolle ist belastet');
  assert.equal(backup.status, 'opened');
});

test('Ersatzrolle: an overfilled spool gets its grams back without losing the extra filament', () => {
  const db = testDb('[[0,"1:254:1",null],[0,"1:2:4",55],[49,"1:254:1",null],[51,"1:2:1",94],[100,"1:254:1",null]]');
  db.prepare('UPDATE spools SET remaining_g = 1400 WHERE id = 55').run(); // two part spools merged, then 136.7 g printed
  db.prepare('UPDATE print_items SET deducted_g = 136.7').run();
  db.prepare("INSERT INTO usage_log (spool_id, print_id, source, delta_g, remaining_after) VALUES (55, 1, 'print', -136.7, 1400)").run();
  replacement(db).applyBackupSplit(26, 1);
  const { remaining_g: left } = db.prepare('SELECT remaining_g FROM spools WHERE id = 55').get();
  assert.ok(left > 1400 && left < 1536.7, `1536.7 g before the print, minus its share: ${left}`);
});

test('Ersatzrolle: ohne Wechsel bleibt alles, wie es ist', () => {
  const db = testDb('[[0,"1:254:1",null],[0,"1:2:4",55],[100,"1:254:1",null]]');
  assert.equal(replacement(db).applyBackupSplit(26, 1).length, 0);
  assert.equal(db.prepare('SELECT remaining_g FROM spools WHERE id = 94').get().remaining_g, 1000);
});

test('Ersatzrolle: bekannter Rest der ersten Rolle zählt, nicht der Fortschritt (F8-2: 40 g Rest, Wechsel bei 56 %)', () => {
  const db = testDb('[[0,"1:2:4",55],[56,"1:2:1",94],[100,"1:254:1",null]]');
  db.prepare('UPDATE prints SET grams = 100 WHERE id = 1').run();
  db.prepare('UPDATE print_items SET grams = 100, deducted_g = 40 WHERE id = 1').run(); // when booking: only 40 g were still left
  db.prepare('DELETE FROM usage_log').run(); // no earlier log entry (rest entered by hand)
  replacement(db).applyBackupSplit(26, 1);
  const items = db.prepare('SELECT spool_id, grams FROM print_items WHERE print_id = 1 ORDER BY spool_id').all();
  assert.deepEqual(items.map((i) => [i.spool_id, i.grams]), [[55, 40], [94, 60]], 'erste Rolle 40 g, Ersatzrolle 60 g (früher 56/44)');
  assert.equal(db.prepare('SELECT remaining_g FROM spools WHERE id = 94').get().remaining_g, 940, 'Ersatzrolle: 1000 − 60');
});

// ---------- drying days ----------
// Unit test: drying hint in stock (public/stock.js stockNeedsDrying) counts whole calendar days like the server message
// (lib/inventory/drying-advice.js daysOpen). Check run 9, F9-04: the browser calculated with fractions from 12:00 of the reference day and
// showed "dry" in the evening already on the last allowed day – up to one day earlier than the message.

const PUBLIC = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', '..', 'layerholm', 'public');
const TODAY = '2026-12-02';
/** Device clock: today 23:30 local time. */
class Clock extends Date {
  /** @param {...any} a */
  constructor(...a) { super(...(a.length ? a : [`${TODAY}T23:30:00`])); }
  /** @returns {number} */
  static now() { return Date.parse(`${TODAY}T23:30:00`); }
}
/** Empty callback for browser parts the test does not need. @returns {null} */
const nothing = () => null;
/** store.get: always the default. @param {string} _k @param {any} v @returns {any} */
const defaults = (_k, v) => v;
/** Today according to the server. @returns {string} */
const today = () => TODAY;
const ctx = vm.createContext({
  Date: Clock, Math, String, Number, Array, Set, Map, Object, JSON, MS_PER_DAY: 86400000,
  state: { settings: { drying_weeks: 4, hygroscopic: 'PETG', ui: {} }, locations: [] }, store: { get: defaults }, feat: nothing, today: today,
  document: { addEventListener: nothing, querySelector: nothing }, window: { addEventListener: nothing },
});
vm.runInContext(dryingRulesScript(), ctx, { filename: 'gen/rules.js' });
vm.runInContext(fs.readFileSync(path.join(PUBLIC, 'legacy', 'old-names.js'), 'utf8'), ctx, { filename: 'old-names.js' });
// stock.js asks whether a place is dry (inherited from its parent place)
const basics = fs.readFileSync(path.join(PUBLIC, 'stock-basics.js'), 'utf8');
vm.runInContext(`var locById = () => null;\n${basics.slice(basics.indexOf('const locationIsDry'), basics.indexOf('/** Value to store'))}`, ctx);
vm.runInContext(fs.readFileSync(path.join(PUBLIC, 'stock.js'), 'utf8'), ctx, { filename: 'stock.js' });
/** Get the name from the script. @param {string} name */
const g = (name) => vm.runInContext(name, ctx);
const stockNeedsDrying = g('stockNeedsDrying');

/** Date n days before TODAY. @param {number} n */
const before = (n) => new Date(Date.parse(`${TODAY}T12:00:00Z`) - n * 86400000).toISOString().slice(0, 10);
/** PETG spool, opened on the reference day. @param {string} opened */
const spool = (opened) => ({ status: 'opened', material: 'PETG', opened_at: opened });

test('F9-04: am letzten erlaubten Tag (abends) noch kein Hinweis – wie der Server', () => {
  const weeks = g('matWeeks')('petg', 4);
  assert.equal(stockNeedsDrying(spool(before(weeks * 7))), false, `${weeks * 7} Tage = Grenze, Server meldet erst danach`);
});

test('F9-04: einen Tag später ist der Hinweis da', () => {
  const weeks = g('matWeeks')('petg', 4);
  assert.equal(stockNeedsDrying(spool(before(weeks * 7 + 1))), true);
});

// ---------- dry places ----------
// A compartment takes over "trocken" from the place it lies in; an own statement wins. Server (drying advice) and browser
// (stock page) judge the same places alike. Also: a sample coming back from the AMS is offered the sample slot. Control: before,
// only the own tick counted and the suggestion forgot the sample.

const basicsDryPlaces = source('stock-basics.js'), ams = source('ams.js');
const PLACES = [{ id: 1, name: 'Schrank', parent_id: null, is_dry: 1 }, { id: 2, name: 'Fach', parent_id: 1, is_dry: 0 },
  { id: 3, name: 'Box im Fach', parent_id: 2, is_dry: 0 }, { id: 4, name: 'Offen', parent_id: 1, is_dry: -1 },
  { id: 5, name: 'Regal', parent_id: null, is_dry: 0 }, { id: 6, name: 'Dose', parent_id: 5, is_dry: 1 }];
/** Part of the browser script from a constant up to its end. @param {string} name @returns {string} */
const constant = (name) => basicsDryPlaces.slice(basicsDryPlaces.indexOf(`const ${name} =`), basicsDryPlaces.indexOf('\n};', basicsDryPlaces.indexOf(`const ${name} =`)) + 3);

test('server and browser: inherited, own statement first', () => {
  const ctx = vm.createContext({ locById: (id) => PLACES.find((p) => p.id === id) || null, PLACES });
  vm.runInContext(`${constant('locationIsDry')}\n${constant('locationDryValue')}\nglobalThis.browser = PLACES.filter((p) => locationIsDry(p)).map((p) => p.name);
    globalThis.values = [locationDryValue(true, 1), locationDryValue(false, 1), locationDryValue(true, 5), locationDryValue(false, null)];`, ctx);
  const expected = ['Schrank', 'Fach', 'Box im Fach', 'Dose'];
  assert.deepEqual([...dryPlaceNames(PLACES)], expected);
  assert.deepEqual([...ctx.browser], expected);
  assert.deepEqual([...ctx.values], [0, -1, 1, 0]);
});

test('dialog "where does the spool go?": a sample is suggested as a sample', () => {
  const asked = [];
  /** Stands in for the storage suggestion. */
  const locationsSuggestions = (...args) => { asked.push(args[3]); return []; };
  const ctx = vm.createContext({ locationsSuggestions, locationsPreselect: String, locationsSuggestionHtml: String, locationOptions: String,
    locPickWrap: String, dot: String, spoolDot: String, esc: String,
    stockSpoolTitle: String });
  vm.runInContext(cut(ams, 'function amsAskOldHtml'), ctx);
  ctx.amsAskOldHtml({ material: 'PLA', is_sample: 1 }, false, false);
  assert.equal(asked[0]?.probe, true);
});

// ---------- location dry view ----------
// The humidity view hands out whether a place counts as dry, not the stored value: -1 ("not dry" although the place around it is dry)
// is truthy, and a place with 0 takes over from the place it lies in.

test('GET humidity: is_dry is 0 or 1 and follows the place around it', async () => {
  const db = new DatabaseSync(':memory:');
  nameKeyRegister(db); // like the server's own connection
  db.exec(`CREATE TABLE locations (id INTEGER PRIMARY KEY, name TEXT, sort INTEGER, parent_id INTEGER, is_dry INTEGER, position INTEGER);
    CREATE TABLE loc_sensors (location TEXT, entity TEXT, max_rh REAL); CREATE TABLE humidity_log (ts TEXT, location TEXT, rh REAL);
    INSERT INTO locations (id, name, sort, parent_id, is_dry) VALUES (1, 'Schrank', 1, NULL, 1), (2, 'Fach', 2, 1, 0), (3, 'Offenes Fach', 3, 1, -1), (4, 'Regal', 4, NULL, 0)`);
  let seen;
  /** Keep the answer. @param {unknown} _res @param {number} _status @param {any} body */
  const send = (_res, _status, body) => { seen = body; };
  const deps = { db, getSettings: Object, HttpError: Error, send, readBody: null, featOn: Boolean, notifyQuietly: String };
  const humidity = createStockHumidity(/** @type {any} */ (deps));
  await humidity.handleRoutes({ method: 'GET' }, {}, undefined);
  assert.deepEqual(seen.locations.map((l) => l.is_dry), [1, 0, 0, 1]); // the places come by name, not in the order of creation
});

// ---------- low limit ----------
// "Almost empty" is the set limit, but at most a quarter of the roll (50 g: 12 g). The phone notification is checked with 50, 250 and 1000 g
// against a stand-in for ntfy, and every place in the program that compares with the set limit has to go through lowLimit().

const LIB = new URL('../../layerholm/lib/', import.meta.url);
const folder = tempDir('lh-low-');
test.after(function () { fs.rmSync(folder, { recursive: true, force: true }); });

/** Put the real fetch back after the test. @param {import('node:test').TestContext} t @returns {void} */
function keepFetch(t) {
  const real = globalThis.fetch;
  t.after(function () { globalThis.fetch = real; });
}

test('limit: at most a quarter of the roll', () => {
  assert.deepEqual([50, 250, 1000, 3000, null].map((w) => lowLimit(w, 100)), [12, 62, 100, 100, 100]);
  assert.equal(lowLimit(1000, 300), 250, 'a high setting is capped too');
  assert.deepEqual([0, 40, 50, 51, null].map(isSampleSize), [false, true, true, false, false]);
});

test('phone notification: one roll just at the limit is reported, one gram above is not, for 50, 250 and 1000 g', async (t) => {
  const db = new DatabaseSync(path.join(folder, 'low.db')); nameKeyRegister(db); // like the server's own connection
  t.after(function () { db.close(); });
  setupSchema(db);
  const unit = Number(db.prepare("INSERT INTO ams_units (name, slots) VALUES ('AMS', 6)").run().lastInsertRowid);
  const add = db.prepare("INSERT INTO spools (manufacturer, material, color, weight_g, remaining_g, status, ams_unit_id, ams_slot) VALUES ('M', 'PLA', ?, ?, ?, 'opened', ?, ?)");
  [[50, 12], [250, 62], [1000, 100]].forEach(([weight, limit], i) => {
    add.run(`at-${weight}`, weight, limit, unit, 2 * i + 1);
    add.run(`over-${weight}`, weight, limit + 1, unit, 2 * i + 2);
  });
  const sent = [];
  keepFetch(t);
  /** Stand-in for ntfy: remember what was sent. */
  globalThis.fetch = async (url, options) => { sent.push(String(options.body)); return new Response('{}'); };
  const settings = { notify_channel: 'ntfy', ntfy_server: 'http://127.0.0.1:9', ntfy_topic: 'test' };
  /** Stand-ins for what the notifications need. */
  const deps = { db, getSettings: () => settings, featOn: () => false, effRemaining: (s) => s.remaining_g, spoolLabel: (s) => s.color,
    /** Nothing to do for these in this test. */
    today: () => '2026-12-22', getInterface: () => null, eventFromNotify: () => {}, setSettingValue: () => {}, listShopping: () => [], HttpError: Error,
    getRow: () => undefined, readBody: async () => ({}), reply: () => true, queryId: () => 0, buildJobDoneMsg: () => ({}) };
  const notifications = createNotifications(deps);
  await notifications.stockTick();
  const reported = [...sent.join('\n').matchAll(/(at|over)-(\d+)/g)].map((m) => m[0]).sort();
  assert.deepEqual(reported, ['at-1000', 'at-250', 'at-50']);
});

test('family: no place compares a remainder with the set limit directly', () => {
  const found = [];
  for (const name of fs.readdirSync(LIB, { recursive: true })) {
    if (!String(name).endsWith('.js')) continue;
    const lines = fs.readFileSync(new URL(String(name).replaceAll('\\', '/'), LIB), 'utf8').split('\n');
    lines.forEach((line, i) => {
      if (/(<=?|>=?)\s*(config\.low_g|lowG\b)/.test(line)) found.push(`${name}:${i + 1}`);
    });
  }
  assert.deepEqual(found, []);
});

test('label photo: the AI may answer 50 g (stand-in for the AI)', async (t) => {
  keepFetch(t);
  const answer = '{"weight_g":50}';
  /** Stand-in for the AI: always the same answer. */
  globalThis.fetch = async () => new Response(JSON.stringify({ message: { content: answer }, response: answer, done: true }), { headers: { 'content-type': 'application/json' } });
  let sent;
  /** Stand-ins for the label photo route. */
  const { handleLabelPhoto } = createLabelPhoto({ HttpError: Error, send: (res, code, body) => { sent = body; }, featOn: () => true,
    readBody: async () => ({ image: 'data:image/jpeg;base64,QUJD' }), kiConfig: () => ({ provider: 'ollama', url: 'http://127.0.0.1:9', model: 'x' }) });
  await handleLabelPhoto({}, {});
  assert.equal(sent.weight_g, 50);
});

test('sample size: browser and server draw the same line', () => {
  const lines = source('basics.js').split('\n').filter((line) => /^const (SAMPLE_MAX_G|isSampleSize) /.test(line));
  const ctx = vm.createContext({});
  vm.runInContext(`${lines.join('\n')}\nglobalThis.browser = isSampleSize;`, ctx);
  for (const weight of [0, 1, 49, 50, 51, 250, null, 'x']) assert.equal(ctx.browser(weight), isSampleSize(weight), `weight ${weight}`);
});
