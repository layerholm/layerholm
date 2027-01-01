// Weighing with the scale: route, button, spool name and checks

import test from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { createScaleRest, scaleName, REST_DEADLINE_S, REST_RESULT_MIN } from '../../layerholm/lib/scale/scale-rest.js';
import { HttpError } from '../../layerholm/lib/http/http-error.js';
import vm from 'node:vm';
import { source, cut, iconHtml } from './browser-source.mjs';
import { bookReason } from '../../layerholm/lib/scale/scale-empty-spool.js';
import { createLog } from '../../layerholm/lib/util/log.js';
import { spoolListName, SPOOL_NAME_MAX } from '../../layerholm/lib/scale/scale-text.js';

// ---------- scale rest ----------
// "Weigh with scale" (lib/scale/scale-rest.js) with its own clock: time limit of 2 minutes, expiry of the result, names of the scales.

/** Does nothing (chip never known, no log, no answer). @returns {null} */
function nothing() { return null; }
/**
 * Returns the value (or a field of the value) anew on every call.
 * @param {any} value
 * @param {string} [field]
 * @returns {() => any}
 */
function take(value, field) { return function getter() { return field ? value[field] : value; }; }
/** Test database with two rolls and an old measurement. @returns {any} */
function testDb() {
  const db = new DatabaseSync(':memory:');
  db.exec(`CREATE TABLE spools (id INTEGER PRIMARY KEY, manufacturer TEXT, material TEXT, color TEXT, color_hex TEXT, weight_g INTEGER DEFAULT 1000,
      status TEXT DEFAULT 'opened', remaining_g REAL, tare_g INTEGER);
    CREATE TABLE scale_log (id INTEGER PRIMARY KEY, ts TEXT, grams REAL, uid TEXT, url TEXT, spool_id INTEGER, booked INTEGER DEFAULT 0, note TEXT, net INTEGER);`);
  db.exec("INSERT INTO spools (id, manufacturer, material, color, tare_g, remaining_g) VALUES (1, 'A', 'PLA', 'rot', 200, 800), (2, 'B', 'PLA', 'blau', 250, 700)");
  db.exec("INSERT INTO scale_log (ts, grams) VALUES ('2026-12-01T10:00:00Z', 1000)");
  return db;
}
/**
 * What the app gives the scale-remainder feature: read rows, set remainder, names.
 * @param {any} db
 * @param {any[]} booked every booking ends up here
 * @param {any} e settings
 * @returns {object}
 */
function supports(db, booked, e) {
  return {
    /** Read a row. */
    getRow(/** @type {string} */ t, /** @type {number} */ id) { return db.prepare(`SELECT * FROM ${t} WHERE id = ?`).get(id) || null; },
    /** Remember a setting. */
    setSetting(/** @type {string} */ k, /** @type {any} */ v) { e[k] = v; },
    /** Set the remainder (and remember it). */
    updateRecord(/** @type {string} */ t, /** @type {number} */ id, /** @type {any} */ f) {
      booked.push(f);
      db.prepare(`UPDATE ${t} SET remaining_g = ? WHERE id = ?`).run(f.remaining_g, id);
    },
    /** Short name. */
    spoolLabel(/** @type {any} */ s) { return `${s.manufacturer} ${s.color}`; },
    /** Empty weight. */
    tareOf(/** @type {any} */ s) { return s.tare_g; },
    /** Read body. */
    async readBody() { return {}; },
  };
}
/**
 * Variant with test database and own clock.
 * @param {object} [setting] settings
 * @returns {{ r: any, clockFn: { t: number }, db: any, bookedList: any[], settingsFn: any }}
 */
function version(setting = {}) {
  const db = testDb();
  const clock = { t: 1_800_000_000_000 };
  const booked = /** @type {any[]} */ ([]);
  const e = /** @type {any} */ (setting);
  const r = createScaleRest(/** @type {any} */ ({ db, HttpError, getSettings: take(e), resolve: nothing, entry: nothing, send: nothing, now: take(clock, 't'),
    ...supports(db, booked, e) }));
  return { r, clockFn: clock, db, bookedList: booked, settingsFn: e };
}

test('Zeitlimit: nach 2 Minuten ohne stabiles Gewicht ist der Auftrag abgelaufen, mit klarer Meldung und ohne Buchung', () => {
  const { r, clockFn: clock, bookedList: booked } = version();
  r.start({ spool_id: 1 });
  clock.t += (REST_DEADLINE_S - 1) * 1000;
  assert.equal(r.status().job.state, 'waiting', 'knapp vor Ablauf wartet die App noch');
  assert.ok(r.measurement({ grams: 700, uid: null, url: null, scale: 'Waage' }), 'Gegenprobe: knapp vor Ablauf wird noch zugeordnet');
  const { r: r2, clockFn: clock2 } = version();
  r2.start({ spool_id: 1 });
  clock2.t += (REST_DEADLINE_S + 1) * 1000;
  const a = r2.status().job;
  assert.equal(a.state, 'expired');
  assert.match(a.message, /Kein stabiles Gewicht innerhalb von 2 Minuten/);
  assert.equal(r2.measurement({ grams: 700, uid: null, url: null, scale: 'Waage' }), null, 'nach Ablauf wird keine Messung mehr zugeordnet');
  assert.throws(() => r2.confirm({ nr: 1 }), /kein Ergebnis/);
  assert.equal(booked.length, 0);
});

test('Ergebnis verfällt nach 10 Minuten und lässt sich dann nicht mehr speichern', () => {
  const { r, clockFn: clock, bookedList: booked } = version();
  r.start({ spool_id: 1 });
  const nr = r.status() && r.measurement({ grams: 700, uid: null, url: null, scale: 'Waage' }) && r.status().job.result.nr;
  clock.t += (REST_RESULT_MIN * 60 - 1) * 1000;
  assert.equal(r.status().job.state, 'ready');
  clock.t += 2000;
  assert.equal(r.status().job.state, 'expired');
  assert.match(r.status().job.message, /zu alt/);
  assert.throws(() => r.confirm({ nr }), /zu alt/);
  assert.equal(booked.length, 0);
});

test('Schalter aus: Starten und Bestätigen gehen nicht, Messungen werden nicht zugeordnet', () => {
  const { r } = version({ scale_rest: 0 });
  assert.equal(r.status().enabled, false);
  assert.throws(() => r.start({ spool_id: 1 }), /ausgeschaltet/);
  assert.equal(r.measurement({ grams: 700, uid: null, url: null, scale: 'Waage' }), null);
  assert.throws(() => r.confirm({ nr: 1 }), /ausgeschaltet/);
});

test('Bestätigen bucht genau einmal und nur das Ergebnis, das die App gesehen hat', () => {
  const { r, bookedList: booked, db } = version();
  r.start({ spool_id: 1 });
  r.measurement({ grams: 700, uid: null, url: null, scale: 'Waage' });
  const old = r.status().job.result.nr;
  r.measurement({ grams: 600, uid: null, url: null, scale: 'Waage' });
  assert.throws(() => r.confirm({ nr: old }), /geändert/, 'Nummer des ersetzten Ergebnisses gilt nicht');
  assert.equal(booked.length, 0);
  assert.deepEqual(r.confirm({ nr: r.status().job.result.nr }), { ok: true, spool_id: 1, net: 400 });
  assert.equal(booked.length, 1);
  assert.throws(() => r.confirm({ nr: old + 1 }), /kein Ergebnis/);
  assert.equal(db.prepare('SELECT remaining_g AS g FROM spools WHERE id = 1').get().g, 400);
});

test('Namen der Waagen: leer = „Waage“, Steuerzeichen raus, höchstens 32 Zeichen', () => {
  assert.equal(scaleName(undefined), 'Waage');
  assert.equal(scaleName('   '), 'Waage');
  assert.equal(scaleName(5), 'Waage');
  assert.equal(scaleName('Werk\nstatt\u0000'), 'Werk statt');
  assert.equal([...scaleName('x'.repeat(80))].length, 32);
});

test('Waagen: ältere Installation mit Messungen zählt als eine Waage, ohne Messungen gibt es keine', () => {
  assert.deepEqual(version().r.scales().map((/** @type {any} */ w) => w.name), ['Waage']);
  const empty = version();
  empty.db.exec('DELETE FROM scale_log');
  assert.equal(empty.r.scales().length, 0);
  assert.throws(() => empty.r.start({ spool_id: 1 }), /keine Waage/);
});

// ---------- scale rest browser ----------
// The weigh-with-scale button in the UI (public/scale-remaining.js, public/ams.js): it appears only with the scale feature, switch and at least one scale;
// the save-as-remaining button is enabled only for a bookable result; the lid hint appears before confirming. The functions come from the source text.

const w = source('scale-remaining.js'), a = source('ams.js');
/**
 * Environment like the browser with a stub for feat and api.
 * @param {{ scale: boolean, answer?: any, failing?: boolean }} o
 * @returns {any}
 */
function environment(o) {
  const k = { fmtPct: (n) => `${n} %`, iconHtml, esc: (/** @type {any} */ s) => String(s), fmtNum: (/** @type {number} */ n) => String(n), dot: () => '', spoolDot: () => '',
    stockSpoolTitle: () => 'Rolle', $: () => null,
    byRole: (/** @type {string} */ admin) => admin,
    stockRemainingInfo: () => null, stockRemainingBar: () => '', fmtEur: () => '', fmtItemPrice: () => '', fmtDate: () => '', amsSameSortSp: () => false, feat: () => o.scale,
    /** Response of the app. */
    async api() { if (o.failing) throw new Error('x'); return o.answer; } };
  vm.runInNewContext([source('legacy/old-names.js'), w.match(/^const SCALE_SEC = .*;$/m)[0], cut(w, 'async function scaleRemainingInfo'),
    w.match(/^const scaleRemainingButtonHtml = .*;$/m)[0],
    cut(w, 'function scaleRemainingResultHtml'), cut(w, 'function scaleRemainingWaitHtml'), cut(w, 'function scaleRemainingStateHtml'), cut(a, 'function amsSlotMenuHtml'),
    'this.f = { scaleRemainingInfo, scaleRemainingButtonHtml, scaleRemainingStateHtml, amsSlotMenuHtml };'].join('\n'), k);
  return k.f;
}
const SPOOL = { id: 1, color: 'Rot', color_hex: '#ff0000', price: 1, purchase_date: null };
const ONE = { enabled: true, scales: [{ name: 'Waage' }] };

test('Knopf „Mit Waage wiegen“ steht im AMS-Menü, wenn Funktion, Schalter und Waage da sind', async () => {
  const f = environment({ scale: true, answer: ONE });
  const info = await f.scaleRemainingInfo();
  assert.ok(info);
  assert.match(f.amsSlotMenuHtml(SPOOL, [], info), /data-m="weigh"><svg[^>]*><\/svg> Mit Waage wiegen/);
  assert.match(f.amsSlotMenuHtml(SPOOL, [], info), /data-m="rest"><svg[^>]*><\/svg> Restgewicht anpassen/, 'der bisherige Knopf bleibt');
});

test('Gegenprobe: ohne Waage-Funktion, mit Schalter aus, ohne Waage oder bei Fehler fehlt der Knopf', async () => {
  for (const o of [{ scale: false, answer: ONE }, { scale: true, answer: { enabled: false, scales: [{ name: 'Waage' }] } }, { scale: true, answer: { enabled: true, scales: [] } },
    { scale: true, failing: true }]) {
    const f = environment(o);
    const info = await f.scaleRemainingInfo();
    assert.equal(info, null, JSON.stringify(o));
    assert.doesNotMatch(f.amsSlotMenuHtml(SPOOL, [], info), /Mit Waage wiegen/);
    assert.match(f.amsSlotMenuHtml(SPOOL, [], info), /Restgewicht anpassen/);
  }
});

test('Anzeige: Warten, Ergebnis mit Deckel-Hinweis, abgelaufen, beendet', () => {
  const f = environment({ scale: true, answer: ONE });
  const waiting = f.scaleRemainingStateHtml({ state: 'waiting', rest_s: 95 });
  assert.match(waiting, /noch 1:35\. Du musst die Zeit nicht abwarten/, 'die Uhr ist eine Frist');
  assert.match(waiting, /vor Version 2\.8[\s\S]*„Rolle wählen“ und wähle dieselbe Rolle[\s\S]*Stufe 2/, 'was bei älterer Firmware zu tun ist');
  const ready = { state: 'ready', message: '', result: { nr: 3, grams: 700, tare: 200, net: 500, pct: 50, target_label: 'B Rot', bookable: true,
    hint: 'Deckel gehört zu Rolle 2 (B Rot), ich buche auf Rolle 2.' } };
  const html = f.scaleRemainingStateHtml(ready);
  assert.match(html, /Deckel gehört zu Rolle 2/);
  assert.match(html, /Rest: <b>500 g<\/b>/);
  const expired = { state: 'expired', message: 'Kein stabiles Gewicht innerhalb von 2 Minuten. Abgebrochen, nichts gespeichert.' };
  assert.match(f.scaleRemainingStateHtml(expired), /Kein stabiles Gewicht/);
  assert.match(f.scaleRemainingStateHtml(null), /beendet/);
});

// ---------- scale d2 ----------
// Scale and log, audit run 10 pass 2: plausibility when booking (lib/scale/scale-empty-spool.js) and share per account in the change log (lib/util/log.js).

test('bookReason: Spule fehlt oder Rest über dem Nenngewicht → kein Buchen', () => {
  const spool = { weight_g: 1000 };
  assert.equal(bookReason(700, 200, spool), null);
  assert.equal(bookReason(200, 200, spool), null, 'leere Rolle auf der Waage ist buchbar (Rest 0)');
  assert.equal(bookReason(180, 200, spool), null, 'Rauschen der Wägezelle bis 30 g unter dem Leergewicht');
  assert.match(String(bookReason(0, 200, spool)), /Spule fehlt/);
  assert.match(String(bookReason(20000, 200, spool)), /Nenngewicht/);
  assert.equal(bookReason(1299, 200, spool), null, 'bis 110 % des Nenngewichts');
  assert.notEqual(bookReason(1301, 200, spool), null);
  assert.equal(bookReason(3200, 200, { weight_g: 3000 }), null, 'Rollen mit 3 kg haben ihre eigene Grenze');
  assert.notEqual(bookReason(1500, 200, { weight_g: null }), null, 'ohne Nenngewicht gilt 1 kg');
});

test('Änderungsprotokoll: ein Konto verdrängt mit vielen Einträgen nicht die der anderen (a2cd2-04)', () => {
  const db = new DatabaseSync(':memory:');
  const log = createLog({ db });
  const inside = db.prepare("INSERT INTO app_log (ts, level, area, text, user) VALUES (?, 'change', 'Spool', ?, ?)");
  const ts = new Date().toISOString();
  db.exec('BEGIN');
  inside.run(ts, 'angelegt: spools', 'admin');
  for (let i = 0; i < 110000; i++) inside.run(ts, `angelegt: scale ${i}`, 'workshop-user');
  db.exec('COMMIT');
  log.prune();
  const n = db.prepare("SELECT COUNT(*) AS n FROM app_log WHERE level = 'change'").get().n;
  assert.ok(n <= 100000, `höchstens 100000 Änderungen (${n})`);
  assert.equal(db.prepare("SELECT COUNT(*) AS n FROM app_log WHERE user = 'admin'").get().n, 1, 'der Eintrag des Admins bleibt');
  assert.ok(db.prepare("SELECT COUNT(*) AS n FROM app_log WHERE user = 'workshop-user'").get().n >= 25000, 'das Konto behält mindestens seinen Anteil');
  assert.equal(db.prepare("SELECT MIN(id) AS m FROM app_log WHERE user = 'workshop-user'").get().m > 1, true, 'bei ihm fallen die ältesten weg');
});

// ---------- scale spool name ----------
// Spool name at the scale: "Material Color · Manufacturer", at most 36 characters, umlauts and emoji count as one.

test('Material und Farbe stehen vorn, der Hersteller folgt nach dem Mittelpunkt', () => {
  assert.equal(spoolListName({ manufacturer: 'Sunlu', material: 'PLA', color: 'Rot' }), 'PLA Rot · Sunlu');
});

test('Ohne Hersteller oder ohne Farbe bleibt kein loser Trenner übrig', () => {
  assert.equal(spoolListName({ manufacturer: '', material: 'PETG', color: 'Weiß' }), 'PETG Weiß');
  assert.equal(spoolListName({ manufacturer: 'eSun', material: 'PLA+', color: '' }), 'PLA+ · eSun');
  assert.equal(spoolListName({ manufacturer: null, material: null, color: null }), '');
});

test('Lange Namen: höchstens 36 Zeichen, Material und Farbe bleiben lesbar', () => {
  const name = spoolListName({ manufacturer: 'Sehr langer Herstellername GmbH', material: 'PETG-CF', color: 'Dunkelblau' });
  assert.ok([...name].length <= SPOOL_NAME_MAX && SPOOL_NAME_MAX === 36, `${name} (${[...name].length})`);
  assert.ok(name.startsWith('PETG-CF Dunkelblau · Sehr'), name);
  assert.ok(name.endsWith('…'), name);
  assert.equal([...spoolListName({ manufacturer: 'Ä'.repeat(50), material: '😀'.repeat(10), color: 'x' })].length, 36);
});

test('Genau 36 Zeichen bleiben unverkürzt', () => {
  const exact = spoolListName({ manufacturer: 'H'.repeat(26), material: 'PLA', color: 'Rot' }); // "PLA Rot · " is 10 characters, plus 26 = 36
  assert.equal([...exact].length, 36);
  assert.ok(!exact.endsWith('…'));
});

// ---------- scale hook ----------
// Scale page: all checkboxes (also "accept remainder immediately") have text and explanation in one block, the explanation sits below (at 375 px not beside it).

const wHook = source('scale.js');
const k = { fmtPct: (n) => `${n} %`, iconHtml, esc: (s) => String(s), location: { origin: 'http://x' }, TERMS_UNCHECKED_SCALE_CHIP: '' };
vm.runInNewContext([wHook.match(/^const SCALE_LEVEL2_HINT = [\s\S]*?;\n/m)[0], cut(wHook, 'function scaleCheckHtml'), cut(wHook, 'function scaleReaderHtml'),
  cut(wHook, 'function scaleSettingsHtml'), 'this.html = scaleSettingsHtml();'].join(String.fromCharCode(10)), k);
const html = /** @type {string} */ (k.html);
/**
 * The checkbox with this id including its label.
 * @param {string} id
 * @returns {string}
 */
function hook(id) {
  const start = html.indexOf(`<label class="check full"><input type="checkbox" id="${id}">`);
  return start < 0 ? '' : html.slice(start, html.indexOf('</label>', start) + '</label>'.length);
}

test('„Rest sofort übernehmen“ steht im Stil der anderen Haken: Erklärung unter dem Text', () => {
  const old = hook('sc-auto');
  assert.match(old, /<span>Rest sofort übernehmen<br><small class="muted">\(?/, old);
});

test('Gegenprobe: alle Haken der Seite haben dieselbe Form', () => {
  for (const id of ['sc-reader', 'sc-auto', 'sc-level2', 'sc-stock', 'sc-rest']) assert.match(hook(id), /<\/span><\/label>$/, `${id}: ${hook(id)}`);
});
