// Choice of a spool from a long list: the spools in this printer first, the rest below, and one search for every list of spools.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { loadScripts } from './browser-source.mjs';

const UNITS = [{ id: 11, name: 'AMS B', printer_id: 1, slots: 4 }, { id: 12, name: 'AMS A', printer_id: 1, slots: 4 }, { id: 13, name: 'Extern', printer_id: 1, slots: 1 },
  { id: 21, name: 'AMS A', printer_id: 2, slots: 4 }];
/** @param {number} id @param {object} rec */
const spool = (id, rec) => ({ id, manufacturer: 'Bambu Lab', material: 'PLA', color: `Farbe ${id}`, ...rec });
const SPOOLS = [spool(1, { ams_unit_id: 11, ams_slot: 2 }), spool(2, { ams_unit_id: 12, ams_slot: 3 }), spool(3, { ams_unit_id: 21, ams_slot: 1 }),
  spool(4, { location: 'Shelf 7', manufacturer: 'Polymaker', material: 'ASA' }), spool(5, { ams_unit_id: 13, cap_no: 907 })];

/** The picker with two printers. */
const page = () => loadScripts(['search-words.js', 'spool-picker.js'], {
  state: { amsUnits: UNITS, printers: [{ id: 1, name: 'H2D', main: 1 }, { id: 2, name: 'P1S' }] }, printersShown: (/** @type {any[]} */ list) => list,
  sortAZ: (/** @type {string} */ a, /** @type {string} */ b) => a.localeCompare(b), esc: String, dot: () => '', spoolDot: () => '',
  stockSpoolTitle: (/** @type {any} */ s) => `${s.manufacturer} ${s.material} ${s.color}`, binsOf: () => 0,
  /** The shown place. @param {any} s */
  stockPlaceName: (s) => s.location || '',
  pfSpoolPlace: (/** @type {any} */ s) => (s.ams_unit_id ? UNITS.find((u) => u.id === s.ams_unit_id).name : s.location),
  pfSpoolWhere: (/** @type {any} */ s) => s.location || 'im AMS',
});
/** A select as the list reads it. @param {number[]} ids */
const select = (ids) => ({ options: [{ value: '', textContent: 'Rolle wählen' }, ...ids.map((id) => ({ value: String(id), textContent: `Rolle ${id}` }))] });
/** The values of the lines, in order. @param {string} html */
const values = (html) => [...html.matchAll(/data-pick-value="(\d*)"/g)].map((m) => m[1]);

test('the spools in this printer (units and external holder) stand on top, by unit and slot', () => {
  const ctx = page();
  const html = ctx.spoolPickListHtml(select([1, 2, 3, 4, 5]), SPOOLS, 1, '');
  assert.deepEqual(values(html), ['', '2', '1', '5', '3', '4']);
  assert.ok(html.indexOf('In diesem Drucker') < html.indexOf('data-pick-value="2"') && html.indexOf('Andere Rollen') < html.indexOf('data-pick-value="3"'));
  assert.ok(!ctx.spoolPickListHtml(select([1, 4]), SPOOLS, null, '').includes('In diesem Drucker'), 'two printers and none named');
  assert.ok(html.includes('Keine Rolle') && !html.includes('Rolle wählen'), 'the empty choice does not look like a second heading');
});

test('a short number means exactly this shelf: neither the other shelf nor the year', () => {
  const ctx = page();
  const places = ['Regal 1 / Fach 02', 'Regal 2 / Fach 02', 'Regal 2 / Fach 12', 'Regal 02 / Fach 1', 'Kiste 03'];
  const list = places.map((location, i) => spool(500 + i, { location, color: 'Rot', manufacturer: 'Lager 2026' }));
  /** Places of the spools found. @param {string} q */
  const found = (q) => list.filter((s) => ctx.spoolPickHit(s, q)).map((s) => s.location);
  assert.deepEqual(found('Regal 2 / Fach 02'), ['Regal 2 / Fach 02']);
  assert.deepEqual(found('regal 2'), ['Regal 2 / Fach 02', 'Regal 2 / Fach 12', 'Regal 02 / Fach 1']);
  assert.deepEqual(found('kiste 3'), ['Kiste 03']);
  assert.deepEqual(found('(regal) 1'), [], 'brackets are searched as typed and break nothing');
  assert.equal(found('lager 202').length, 5, 'a longer number may be typed half');
});

test('the search finds maker, material, place, lid number and number, with several words', () => {
  const ctx = page();
  const found = (/** @type {string} */ q) => SPOOLS.filter((s) => ctx.spoolPickHit(s, q)).map((s) => s.id);
  assert.deepEqual(found('polymaker asa'), [4]);
  assert.deepEqual(found('shelf 7'), [4]);
  assert.deepEqual(found('907'), [5]);
  assert.deepEqual(found('#3'), [3]);
  assert.deepEqual(found('rolle 3'), [3]);
  assert.ok(!ctx.spoolPickHit(spool(103, { location: 'Kiste 01', color: 'Rot' }), 'kiste 03'), 'a part of the number is not the number');
  assert.ok(ctx.spoolPickHit(SPOOLS[0], 'kellershop', 'Kellershop'), 'further texts of a list count');
  assert.ok(ctx.spoolPickHit(spool(6, { color: 'Groß' }), 'gross') && ctx.spoolPickHit(spool(7, { color: 'Gross' }), 'groß'), 'ß and ss are the same');
  assert.deepEqual(found('extern'), [5], 'the name of the unit counts');
  assert.deepEqual(values(ctx.spoolPickListHtml(select([1, 2, 4]), SPOOLS, 1, 'asa')), ['4'], 'the placeholder leaves while searching');
  assert.match(ctx.spoolPickListHtml(select([1]), SPOOLS, 1, 'nylon'), /Keine passende Rolle/);
});
