// Scale stage 2 (lib/scale/scale-level2.js, lib/util/device-routes.js): device paths one by one with method, size and name limits,
// printer state (W6), deadline (W1) and expiry of the weighing job. Run: node --test tests/unit/
import { followDate } from './pass-time.mjs';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { nameKeyRegister } from '../../layerholm/lib/util/name-key.js';
import { createScaleLevel2, short, ANSWER_MAX_BYTE } from '../../layerholm/lib/scale/scale-level2.js';
import { DEVICE_PATHS, isDevicesWay } from '../../layerholm/lib/util/device-routes.js';

/** Database with the tables that stage 2 reads. @returns {any} */
function testDb() {
  const db = new DatabaseSync(':memory:');
  nameKeyRegister(db); // like the server's own connection
  db.exec(`CREATE TABLE spools (id INTEGER PRIMARY KEY, manufacturer TEXT, material TEXT, color TEXT, color_hex TEXT, weight_g INTEGER DEFAULT 1000,
      status TEXT DEFAULT 'opened',
      cap_no INTEGER, ams_unit_id INTEGER, tare_g INTEGER);
    CREATE TABLE scale_log (id INTEGER PRIMARY KEY, ts TEXT, grams REAL, uid TEXT, url TEXT, spool_id INTEGER,
      booked INTEGER DEFAULT 0, note TEXT, net INTEGER);
    CREATE TABLE ams_units (id INTEGER PRIMARY KEY, printer_id INTEGER);
    CREATE TABLE spool_tare (manufacturer TEXT PRIMARY KEY, grams INTEGER);
    CREATE TABLE spool_tare_size (manufacturer TEXT, weight_g INTEGER, grams INTEGER);`);
  return db;
}
/** Version with test database. @param {any} db @param {object} [extra] @param {object} [setting] @returns {ReturnType<typeof createScaleLevel2>} */
function version(db, extra = {}, setting = { scale_level2: 1, scale_stock: 1 }) {
  return createScaleLevel2(/** @type {any} */ ({ db, getRow: (/** @type {string} */ t, /** @type {number} */ id) => db.prepare(`SELECT * FROM ${t} WHERE id = ?`).get(id) || null,
    getSettings: () => setting,
    /** Set the fields of a row. */
    updateRecord: (/** @type {string} */ t, /** @type {number} */ id, /** @type {any} */ f) => {
      for (const [k, v] of Object.entries(f)) db.prepare(`UPDATE ${t} SET ${k} = ? WHERE id = ?`).run(v, id);
    },
    spoolLabel: (/** @type {any} */ s) => [s.manufacturer, s.material, s.color].filter(Boolean).join(' '), ...extra }));
}

test('Geräte-Wege: jeder einzeln mit seiner Methode, Stufe-2-Wege nur mit Schalter', () => {
  for (const w of DEVICE_PATHS) assert.equal(w.method, 'POST', 'jeder Weg nur POST');
  assert.equal(isDevicesWay('POST', '/api/scale', false), true);
  assert.equal(isDevicesWay('POST', '/api/spooltag/raw', false), true);
  for (const p of ['/api/scale/recent', '/api/scale/pending', '/api/scale/12/book']) {
    assert.equal(isDevicesWay('POST', p, false), false, `${p} ohne Schalter zu`);
    assert.equal(isDevicesWay('POST', p, true), true, `${p} mit Schalter offen`);
    for (const m of ['GET', 'PUT', 'DELETE', 'PATCH', 'HEAD']) assert.equal(isDevicesWay(m, p, true), false, `${m} ${p} zu`);
  }
  assert.equal(isDevicesWay('POST', '/api/scale/pending', false, true), true, '„Rest wiegen“ öffnet die Abfrage nach dem Auftrag');
  for (const [m, p] of [['GET', '/api/scale/pending'], ['POST', '/api/scale/recent'], ['POST', '/api/scale/12/book'], ['POST', '/api/scale/rest']])
    assert.equal(isDevicesWay(m, p, false, true), false, `${m} ${p} bleibt mit „Rest wiegen“ allein zu`);
  for (const p of ['/api/scale/config', '/api/scale/log', '/api/scale/wait', '/api/scale/x/book', '/api/scale/1/book/x', '/api/scale/1/unbook', '/api/scale/', '/api/spools',
    '/api/customers', '/api/settings', '/api/scale/recent/x', '/api/scale/-1/book', '/api/scale/1234567890/book', '/api/scale/recent?x=1'])
    assert.equal(isDevicesWay('POST', p, true), false, `${p} bleibt zu`);
});

test('kurz: höchstens n Zeichen, Umlaute und Emoji zählen als ein Zeichen', () => {
  assert.equal(short('abc'), 'abc');
  assert.equal([...short('ä'.repeat(40))].length, 32);
  assert.equal([...short('😀'.repeat(40))].length, 32);
  assert.ok(short('x'.repeat(40)).endsWith('…'));
  assert.equal(short(null), '');
});

test('Auswahl: höchstens 8, höchstens 1 KB, keine leeren Rollen, zuletzt gewogene zuerst', () => {
  const db = testDb();
  const insert = db.prepare('INSERT INTO spools (manufacturer, material, color, color_hex, status) VALUES (?, ?, ?, ?, ?)');
  for (let i = 1; i <= 30; i++) insert.run('H'.repeat(60) + i, 'PETG-CF', 'Dunkelblau', '#112233', i === 3 ? 'empty' : 'opened');
  const w = version(db);
  const a = /** @type {any} */ (w.selection());
  assert.ok(a.rolls.length <= 8 && a.rolls.length > 0);
  assert.ok(Buffer.byteLength(JSON.stringify(a)) <= ANSWER_MAX_BYTE);
  assert.ok(a.rolls.every((/** @type {any} */ r) => [...r.label].length <= 36 && r.id !== 3));
  db.prepare("INSERT INTO scale_log (ts, grams, spool_id) VALUES ('2026-12-01T10:00:00Z', 500, 5)").run();
  assert.equal(/** @type {any} */ (w.selection()).rolls[0].id, 5);
  const withBase = version(db, {}, { scale_level2: 1, qr_base: 'http://layerholm.home/' });
  assert.equal(/** @type {any} */ (withBase.selection()).rolls[0].url, 'http://layerholm.home/S/5');
});

test('W6: Drucker druckt, Rolle steckt im AMS dieses Druckers → printing; sonst nicht', () => {
  const db = testDb();
  db.prepare('INSERT INTO ams_units (id, printer_id) VALUES (1, 7), (2, 8)').run();
  db.prepare(`INSERT INTO spools (id, manufacturer, material, color, ams_unit_id) VALUES (1, 'A', 'PLA', 'rot', 1), (2, 'B', 'PLA', 'blau', 2),
    (3, 'C', 'PLA', 'grün', NULL)`).run();
  const w = version(db, { activePrints: () => [{ pid: 7, name: 'Drucker mit einem sehr langen Namen, der nicht passt', pct: 42 }] });
  const a = w.printerState({ id: 1, ams_unit_id: 1 });
  assert.ok(a && a.pct === 42 && [...a.printer].length <= 32);
  assert.equal(w.printerState({ id: 2, ams_unit_id: 2 }), null, 'anderer Drucker druckt nicht');
  assert.equal(w.printerState({ id: 3, ams_unit_id: null }), null, 'Rolle nicht im AMS');
  assert.equal(version(db).printerState({ id: 1, ams_unit_id: 1 }), null, 'ohne Drucker-Quelle nichts');
});

test('W4: letzte gebuchte Restmenge, nur gebuchte zählen', () => {
  const db = testDb();
  db.prepare("INSERT INTO scale_log (ts, grams, spool_id, booked, net) VALUES ('2026-12-01T10:00:00Z', 700, 1, 1, 500), ('2026-12-02T10:00:00Z', 650, 1, 0, 450)").run();
  const w = version(db);
  assert.deepEqual(w.before(1, 200), { prev_net: 500, prev_ts: '2026-12-01T10:00:00Z' });
  assert.deepEqual(w.before(2, 200), { prev_net: null, prev_ts: null });
  db.prepare("INSERT INTO scale_log (ts, grams, spool_id, booked) VALUES ('2026-12-03T10:00:00Z', 600, 3, 1)").run(); // old row without net
  assert.equal(w.before(3, 200).prev_net, 400);
  assert.equal(w.before(3, null).prev_net, null);
});

test('W1: Frist für die Waage 10 Minuten', () => {
  const w = version(testDb());
  /** Point in time this many minutes ago. @param {number} min @returns {string} */
  const before = (min) => new Date(Date.now() - min * 60000).toISOString();
  assert.equal(w.freshEnough(before(1)), true);
  assert.equal(w.freshEnough(before(9)), true);
  assert.equal(w.freshEnough(before(11)), false);
  assert.equal(w.freshEnough('broken'), false);
  assert.equal(w.freshEnough(new Date(Date.now() + 3600000).toISOString()), false, 'Zeit in der Zukunft gilt nicht');
});

test('Lager-Wiegen: Auftrag verfällt nach 15 Minuten; Schalter aus = nichts', () => {
  const db = testDb();
  db.prepare("INSERT INTO spools (id, manufacturer, material, color) VALUES (1, 'A', 'PLA', 'rot')").run();
  const w = version(db);
  assert.equal(/** @type {any} */ (w.waitSet({ spool_id: 1, place: 'Regal' })).wait.id, 1);
  assert.ok(w.waitFor(1));
  assert.equal(w.waitFor(2), null);
  const real = Date.now, time = followDate();
  try {
    Date.now = () => real() + 16 * 60000;
    assert.equal(w.waitFor(1), null);
    assert.equal(/** @type {any} */ (w.waitDisplay()).wait, null);
  } finally { Date.now = real; time.stop(); }
  w.waitSet({ spool_id: 1 });
  w.waitSet({});
  assert.equal(w.waitFor(1), null, 'löschen');
  assert.equal(version(db, {}, {}).enabled(), false);
  assert.equal(version(db, {}, {}).stockOn(), false);
  assert.equal(version(db, {}, { scale_stock: 1 }).stockOn(), false, 'Lager-Wiegen gilt nur zusammen mit Stufe 2');
});

test('Antwort bleibt unter 1 KB, auch mit langen Namen und allen Zusätzen', () => {
  const db = testDb();
  for (let i = 0; i < 6; i++) db.prepare('INSERT INTO spool_tare (manufacturer, grams) VALUES (?, ?)').run(`${'M'.repeat(50)}${i}`, 100 + i * 10);
  db.prepare("INSERT INTO spools (id, manufacturer, material, color, ams_unit_id) VALUES (1, ?, 'PETG-CF', 'very long color name dark blue', 1)").run('H'.repeat(80));
  db.prepare('INSERT INTO ams_units (id, printer_id) VALUES (1, 7)').run();
  const w = version(db, { activePrints: () => [{ pid: 7, name: 'P'.repeat(80), pct: 99 }] });
  const spool = db.prepare('SELECT * FROM spools WHERE id = 1').get();
  const answer = { id: 123456, ok: true, known: true, booked: false, spool_id: 1, label: 'x'.repeat(200), grams: 1234, tare: null, net: null, pct: null, color: '#112233',
    line1: 'y'.repeat(100), line2: 'z'.repeat(100) };
  const prev = { prev_net: 999, prev_ts: '2026-12-08T10:00:00.000Z' };
  const wait = { id: 2, label: 'w'.repeat(32), color: '#ffffff', place: 'p'.repeat(32), min: 15 };
  const done = w.add(answer, spool, { prev, wait, place: 'p'.repeat(32) });
  assert.ok(Buffer.byteLength(JSON.stringify(done)) <= ANSWER_MAX_BYTE, `${Buffer.byteLength(JSON.stringify(done))} Byte`);
  assert.ok(done.tare_options.length <= 6 && done.tare_options.every((/** @type {any} */ o) => [...o.name].length <= 32));
  assert.ok([...done.label].length <= 32);
});

test('W3: tare_g nur ohne bekanntes Leergewicht und nur 1–1000 g', () => {
  const db = testDb();
  db.prepare("INSERT INTO spools (id, manufacturer, material, color) VALUES (1, 'A', 'PLA', 'rot')").run();
  const w = version(db);
  /** Read spool 1 again. @returns {any} */
  const s = () => db.prepare('SELECT * FROM spools WHERE id = 1').get();
  for (const f of [0, -1, 1001, 'abc', NaN, Infinity]) { w.tareChoose(s(), { tare_g: f }, false); assert.equal(s().tare_g, null, `${f}`); }
  w.tareChoose(s(), { tare_g: 212.4 }, true);
  assert.equal(s().tare_g, null, 'bekannt: nicht überschreiben');
  assert.equal(w.tareChoose(s(), { tare_g: 212.4 }, false).tare_g, 212);
  assert.equal(s().tare_g, 212);
});

/**
 * Create n spools: the first `angebrochen` opened, the rest new; name ascending (R001, R002 …).
 * @param {any} db
 * @param {number} n
 * @param {number} opened
 * @param {string} [pfx]
 */
function spools(db, n, opened, pfx = 'R') {
  const ins = db.prepare('INSERT INTO spools (manufacturer, material, color, color_hex, status) VALUES (?, ?, ?, ?, ?)');
  for (let i = 1; i <= n; i++) ins.run(`${pfx}${String(i).padStart(3, '0')}`, 'PLA', 'Rot', '#aa0000', i <= opened ? 'opened' : 'new');
}
/** Read all pages, paging on with `next`. @param {any} w @returns {{ ids: number[], pageList: any[] }} */
function browse(w) {
  const ids = [], pages = [];
  for (let off = 0, n = 0; n < 500; n++) {
    const a = /** @type {any} */ (w.selection(off));
    pages.push(a); ids.push(...a.rolls.map((/** @type {any} */ r) => r.id));
    if (!a.more) break;
    off = a.next;
  }
  return { ids, pageList: pages };
}

test('W9: 0, 7, 8, 9 und 30 Rollen – more, next und total stimmen, jede Rolle genau einmal', () => {
  for (const [n, pages] of [[0, 1], [7, 1], [8, 1], [9, 2], [30, 4]]) {
    const db = testDb();
    spools(db, n, Math.floor(n / 2));
    const { ids, pageList: s } = browse(version(db));
    assert.equal(ids.length, n, `${n} Rollen: alle da`);
    assert.equal(new Set(ids).size, n, `${n} Rollen: keine doppelt`);
    assert.equal(s.length, pages, `${n} Rollen: ${pages} Seite(n)`);
    assert.equal(s.at(-1).more, false);
    assert.equal(s[0].total, n);
    for (const x of s.slice(0, -1)) assert.equal(x.more, true);
  }
});

test('W9: Sortierung – zuletzt gewogene angebrochene, übrige angebrochene nach Name, dann neue nach Name; leere fehlen; new nur bei neuen', () => {
  const db = testDb();
  spools(db, 12, 6); // 1–6 opened, 7–12 new
  db.prepare("INSERT INTO spools (manufacturer, material, color, status) VALUES ('A-empty', 'PLA', 'x', 'empty')").run();
  db.prepare("INSERT INTO scale_log (ts, grams, spool_id) VALUES ('2026-12-01T10:00:00Z', 500, 5), ('2026-12-02T10:00:00Z', 500, 3), ('2026-12-03T10:00:00Z', 500, 9)").run();
  const { ids, pageList: pages } = browse(version(db));
  // 9 is new and weighed: belongs to the new ones (name), not to the top
  assert.deepEqual(ids, [3, 5, 1, 2, 4, 6, 7, 8, 9, 10, 11, 12]);
  const all = pages.flatMap((x) => x.rolls);
  assert.ok(all.every((/** @type {any} */ r) => (r.id <= 6) === (r.new === undefined) && (r.new === undefined || r.new === true)));
  assert.ok(!all.some((/** @type {any} */ r) => r.id === 13), 'leere Rolle fehlt');
});

test('W9: ohne offset gilt Seite 1 (alte Firmware); ungültiger offset → Fehler', () => {
  const db = testDb();
  spools(db, 20, 20);
  const w = version(db);
  assert.deepEqual(/** @type {any} */ (w.selection()).rolls, /** @type {any} */ (w.selection(0)).rolls);
  assert.deepEqual(/** @type {any} */ (w.selection(undefined)).rolls, /** @type {any} */ (w.selection(null)).rolls);
  assert.equal(/** @type {any} */ (w.selection()).rolls.length, 8);
  for (const bad of ['8', -1, 1.5, NaN, 2e6, {}, true]) assert.throws(() => w.selection(bad), /offset/, `offset ${String(bad)} abgelehnt`);
  const back = /** @type {any} */ (w.selection(500));
  assert.deepEqual([back.rolls.length, back.more, back.next], [0, false, 20]);
});

test('W9: lange Namen und lange Links – je Seite ≤ 1000 Byte, next zählt lückenlos weiter, nichts geht verloren', () => {
  const db = testDb();
  const ins = db.prepare('INSERT INTO spools (manufacturer, material, color, color_hex, status) VALUES (?, ?, ?, ?, ?)');
  for (let i = 0; i < 40; i++) ins.run('Ä'.repeat(20) + i, '😀'.repeat(10), 'ö'.repeat(10), '#112233', i % 3 ? 'new' : 'opened');
  const long = 'http://layerholm.example.lan/' + 'x'.repeat(60);
  const w = version(db, {}, { scale_level2: 1, qr_base: long });
  const { ids, pageList: pages } = browse(w);
  assert.equal(ids.length, 40);
  assert.equal(new Set(ids).size, 40, 'jede Rolle genau einmal');
  assert.ok(pages.every((x) => Buffer.byteLength(JSON.stringify(x)) <= ANSWER_MAX_BYTE), 'jede Seite ≤ 1000 Byte');
  assert.ok(pages.some((x) => x.rolls.length < 8), 'durch die Grenze kamen Seiten mit weniger als 8 Rollen vor');
  // control check: anyone who stubbornly pages in steps of eight would lose spools – hence next
  const stubborn = new Set();
  for (let off = 0; off < 40; off += 8) for (const r of /** @type {any} */ (w.selection(off)).rolls) stubborn.add(r.id);
  assert.ok(stubborn.size < 40, 'Gegenprobe: feste Schritte von 8 ließen Rollen aus');
  // even a link that does not fit on its own: page stays valid and moves forward
  const huge = version(db, {}, { scale_level2: 1, qr_base: 'http://h/' + 'y'.repeat(2000) });
  const a = /** @type {any} */ (huge.selection(0));
  assert.equal(a.rolls.length, 1);
  assert.ok(Buffer.byteLength(JSON.stringify(a)) <= ANSWER_MAX_BYTE && a.next === 1);
});

test('W9: rolleWaehlen nimmt jede nicht leere Rolle, auch von Seite 3; leere und unbekannte nicht', () => {
  const db = testDb();
  spools(db, 30, 10);
  db.prepare("INSERT INTO spools (manufacturer, material, color, status) VALUES ('empty', 'PLA', 'x', 'empty')").run();
  const w = version(db);
  const page3 = /** @type {any} */ (w.selection(16)).rolls;
  assert.ok(page3.length > 0);
  for (const r of page3) assert.equal(/** @type {any} */ (w.spoolChoose(r.id)).id, r.id);
  assert.equal(w.spoolChoose(31), null, 'leere Rolle abgelehnt');
  assert.equal(w.spoolChoose(999), null, 'unbekannte Rolle abgelehnt');
  assert.equal(w.spoolChoose('5'), null, 'nur als Zahl');
  assert.equal(w.spoolChoose(0), null);
  // with a waiting storage weighing, an empty one may also be addressed (previous behavior)
  assert.equal(version(db, {}, { scale_level2: 0 }).spoolChoose(31), null, 'ohne Lager-Wiegen bleibt die leere zu');
});
