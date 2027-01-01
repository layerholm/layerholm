// Sending to a Bambu printer: with the same colour in two AMS slots the roll that is enough is taken, and every place names that slot.
import test from 'node:test';
import assert from 'node:assert/strict';
import { amsMapping } from '../../layerholm/lib/printers/bambu-send.js';
import { slotPlan, picksSlots } from '../../layerholm/lib/printing/ams-plan.js';

/** Live state with one AMS; a slot is [colour, type]. @param {...[string, string?]} slots @returns {any} */
const live = (...slots) => ({ ams: [{ id: 0, ht: false, name: 'AMS 1', trays: slots.map(([color, type = 'PLA'], i) => ({ slot: i + 1, type, color, empty: false })) }] });
/** Rest per slot: a number, null (unknown) or undefined (no roll entered); a sample as ['s', grams]. @param {any[]} rests @returns {any} */
const rests = (...rests) => (tray) => {
  const r = rests[tray.slot - 1];
  return r === undefined ? null : { g: Array.isArray(r) ? r[1] : r, sample: Array.isArray(r), spool: { id: tray.slot } };
};
const red = { id: 1, type: 'PLA', color: '#ff0000', used_g: 60 };
/** Slot the only filament gets. @param {any} state @param {any} restOf @returns {number} */
const slot = (state, restOf) => amsMapping([red], state, restOf).mapping[0] + 1;

test('the roll that is enough, among several the one with less left', () => {
  const two = live(['#ff0000'], ['#ff0000']);
  assert.equal(slot(two, rests(40, 900)), 2);
  assert.equal(slot(live(['#ff0000'], ['#ff0000'], ['#ff0000']), rests(40, 900, 100)), 3, 'the started roll first');
  assert.equal(slot(two, rests(900, 100)), 2);
  assert.equal(slot(two, rests(40, ['s', 70])), 2, 'a sample that is the only one to be enough');
  assert.equal(slot(live(['#ff0000'], ['#ff0000'], ['#ff0000']), rests(40, ['s', 70], 900)), 3, 'a sample last');
});

test('nothing gets worse: none enough, unknown rest, another colour or material', () => {
  const two = live(['#ff0000'], ['#ff0000']);
  assert.equal(slot(two, rests(40, 50)), 1, 'none enough: as before, and marked short');
  assert.equal(amsMapping([red], two, rests(40, 50)).picks[0]['short'], true);
  assert.equal(slot(two, rests(null, 900)), 1, 'an unknown rest keeps its place');
  assert.equal(slot(two, rests(undefined, 900)), 1, 'no roll entered counts as unknown');
  assert.equal(slot(live(['#ff0000'], ['#ee0000']), rests(40, 900)), 1, 'never another colour');
  assert.equal(slot(live(['#ff0000'], ['#ff0000', 'PLA-CF']), rests(40, 900)), 1, 'never another material');
});

test('two filaments of one file never share a slot', () => {
  const picks = amsMapping([red, { ...red, id: 2 }], live(['#ff0000'], ['#ff0000']), rests(40, 900)).mapping;
  assert.deepEqual([...picks].sort(), [0, 1]);
});

test('the plan the pages show is the mapping of the start command', () => {
  const state = live(['#ff0000'], ['#ff0000']);
  const spools = { 1: { id: 1, remaining_g: 40 }, 2: { id: 2, remaining_g: 900 } };
  const core = /** @type {any} */ ({ amsToApp: () => new Map([[0, { id: 7 }]]), db: { prepare: () => ({ get: (_unit, at) => spools[at] }) },
    effRemaining: (s) => s.remaining_g, spoolLabel: (s) => `R${s.id}`, featOn: () => true });
  const [pick] = slotPlan(core, [red], 1, state);
  assert.deepEqual([pick['slot'], pick.label, pick['rem_g']], [2, 'R2', 900]);
  assert.equal(picksSlots(core.featOn, { iface: 'bambu', file: 'a.gcode.3mf', live: state }), true);
  assert.equal(picksSlots(core.featOn, { iface: 'bambu', file: 'a.gcode', live: state }), false);
  assert.equal(picksSlots(core.featOn, { iface: 'bambu', file: 'a.gcode.3mf', live: { ...state, nozzles: [{}, {}] } }), false);
});
