// Suggestion and slot history: which spool fits, which one the printer really used, and how a chain of spools shares a print (pure functions).
import test from 'node:test';
import assert from 'node:assert/strict';
import { rankSpools, pickSpools, sameSort, unsureSpool } from '../../layerholm/lib/printing/spool-pick.js';
import { onlySpool, plateOfJob, readHistory, shares, takeovers, wholePrint, wrongSpools, twinOrder } from '../../layerholm/lib/printing/tray-usage.js';
import { chosenTrays, mergeBambu } from '../../layerholm/lib/printers/printer-state.js';

const want = { color: '#ff0000', word: 'red' };
/** @param {number} id @param {object} [extra] */
const spool = (id, extra = {}) => ({ id, material: 'PLA', color: 'Red', color_hex: '#ff0000', weight_g: 1000, ...extra });
/** @param {any} s @param {number} remaining @param {object} [extra] */
const rated = (s, remaining, extra = {}) => ({ spool: s, score: 9, remaining, slot: true, ...extra });
/** @param {any[]} list @param {Set<number>} [reported] */
const best = (list, reported = new Set()) => pickSpools([{ ranked: rankSpools(list, want, reported, 6), want }], reported, 6)[0];

test('B6: a sample waits behind a roll that fits, unless the printer prints from it', () => {
  const sample = rated(spool(1, { is_sample: 1, weight_g: 50 }), 50), roll = rated(spool(2), 800);
  assert.equal(best([sample, roll]).best, 2);
  assert.equal(best([sample, roll], new Set([1])).best, 1);
  assert.equal(best([rated(spool(1, { weight_g: 40 }), 40), roll]).best, 2, 'a small roll is a sample too');
  const white = rated(spool(3, { color: 'White', color_hex: '#ffffff' }), 700, { score: 8 });
  assert.equal(best([sample, white]).best, 1, 'only the sample fits in colour');
});

test('B2: two filaments of one colour take two slots, a shelf spool is not one', () => {
  const list = [rated(spool(1), 300), rated(spool(2), 900), rated(spool(3), 100, { slot: false, score: 6 })];
  const plate = [0, 1].map(() => ({ ranked: rankSpools(list, want, new Set(), 6), want }));
  assert.deepEqual(pickSpools(plate, new Set(), 6).map((p) => p.best), [1, 2]);
  const one = [rated(spool(1), 300), rated(spool(3), 100, { slot: false, score: 6 })];
  assert.deepEqual(pickSpools([0, 1].map(() => ({ ranked: rankSpools(one, want, new Set(), 6), want })), new Set(), 6).map((p) => p.best), [1, 1]);
});

test('B1: equal slots without a report are a guess, a report settles it', () => {
  const list = [rated(spool(1), 900), rated(spool(2), 300)];
  assert.deepEqual(best(list), { best: 2, guess: true });
  assert.deepEqual(best(list, new Set([1])), { best: 1, guess: false });
  assert.equal(sameSort(spool(1), spool(2, { material: 'PETG' })), false);
});

/** Spools 1 to 4, all of one sort except 4 (other colour). */
const spools = new Map([1, 2, 3].map((id) => [id, spool(id)]).concat([[4, spool(4, { color: 'Blue', color_hex: '#0000ff' })]]));
/** @param {Array<[number, number, number?]>} steps [percent, spool, slot] */
const log = (steps) => JSON.stringify(steps.map(([pct, id, slot = id]) => [pct, `0:0:${slot}`, id]));
/** @param {number} id @param {number} grams @param {number|null} [f] */
const item = (spoolId, grams, f = 0, id = spoolId) => ({ id, spool_id: spoolId, grams, f });

test('the history: shares of the print per spool, without what was still loaded from before', () => {
  const h = readHistory(log([[0, 4], [0, 1], [25, 2], [75, 1]]), 100);
  assert.deepEqual([...h.used.keys()], [1, 2]);
  assert.equal(h.used.get(1).weight, 50);
  assert.equal(h.used.get(2).weight, 50);
  assert.equal(readHistory('broken', 100).used.size, 0);
});

test('a booked spool the printer never used moves to the one it used', () => {
  assert.deepEqual(wrongSpools([item(2, 100)], readHistory(log([[0, 1]]), 100), spools), [{ from: 2, to: 1 }]);
  assert.deepEqual(wrongSpools([item(1, 200), item(2, 50)], readHistory(log([[0, 1]]), 100), spools), [], 'no free spool to move to');
  assert.deepEqual(wrongSpools([item(1, 200, 0), item(4, 50, 1)], readHistory(log([[0, 1]]), 100), spools), [], 'another colour stays');
});

test('filaments of one sort: the bigger amount belongs to the slot printed from longer', () => {
  const h = readHistory(log([[0, 2], [30, 1]]), 100);
  assert.deepEqual(twinOrder([item(2, 200, 0), item(1, 50, 1)], h, spools), [{ item: 2, to: 1 }, { item: 1, to: 2 }]);
});

test('takeover: same sort or same slot, chained over three spools; an empty first spool gives what it had', () => {
  const h = readHistory(log([[0, 1], [40, 2], [60, 3]]), 100);
  const [chain] = takeovers([item(1, 100)], h, spools);
  assert.deepEqual(chain, { booked: 1, members: [1, 2, 3] });
  const got = shares(chain.members, 100, (id) => ({ 1: 30, 2: Infinity, 3: null }[id]), h);
  assert.deepEqual(got.map((s) => s.grams), [30, 23.3, 46.7]);
  assert.equal(got[0].ranOut, true);
  assert.equal(got[1].ranOut, false);
  const swapped = readHistory(log([[0, 1, 1], [50, 4, 1]]), 100);
  assert.deepEqual(takeovers([item(1, 100)], swapped, spools), [{ booked: 1, members: [1, 4] }], 'another colour in the same slot');
  assert.deepEqual(takeovers([item(1, 100)], readHistory(log([[0, 1], [50, 4]]), 100), spools), [], 'another colour in another slot is its own filament');
});

/** A spool in the unit or holder of another printer. @param {number} id @param {number} remaining */
const away = (id, remaining) => rated(spool(id, { ams_unit_id: 9 }), remaining, { slot: false, away: true, score: 10 });
/** A spool on the shelf. @param {number} id @param {number} remaining */
const shelf = (id, remaining) => rated(spool(id), remaining, { slot: false, score: 9 });

test('a spool in another printer is never picked; with exactly one other fitting spool that one is', () => {
  assert.equal(best([away(1, 100), shelf(2, 900)]).best, 2, 'the higher points of the foreign one do not count');
  assert.equal(best([away(1, 100)]).best, null, 'only the foreign one fits');
  assert.equal(best([away(1, 100), shelf(2, 900), shelf(3, 500)]).best, null, 'several others: not certain');
  assert.equal(best([away(1, 100), rated(spool(2), 900, { score: 12 }), shelf(3, 500)]).best, 2, 'a slot of the printing printer stays certain');
  assert.equal(rankSpools([away(1, 100), shelf(2, 900)], want, new Set(), 6)[1].spool.id, 1, 'listed behind, still there to choose by hand');
});

test('an empty roll comes behind all others, unless the printer prints from it', () => {
  const empty = rated(spool(1), 0), full = rated(spool(2), 1000, { score: 7 });
  assert.equal(best([empty, full]).best, 2);
  assert.equal(best([empty, full], new Set([1])).best, 1);
  assert.equal(rankSpools([empty, away(3, 500), shelf(2, 900)], want, new Set(), 6).at(-1).spool.id, 1);
});

const BLUE = { color: '#0000ff', word: '' };
/** @param {any[]} list @param {any} [wanted] @param {Set<number>} [reported] */
const pickFor = (list, wanted = BLUE, reported = new Set()) => pickSpools([{ ranked: rankSpools(list, wanted, reported, 6), want: wanted }], reported, 6)[0].best;

test('a spool of another known colour is never picked, unless the printer names it', () => {
  const red = rated(spool(1), 800);
  assert.equal(pickFor([red]), null);
  assert.equal(pickFor([red], BLUE, new Set([1])), 1);
  const named = rated(spool(2, { color: 'Rot', color_hex: null }), 800);
  assert.equal(pickFor([named]), null, 'the name alone says the colour');
  const blue = rated(spool(3, { color: 'Blau', color_hex: '#0000ff' }), 800, { slot: false, score: 6 });
  assert.equal(pickFor([red, blue]), 3, 'the fitting one is picked although it has fewer points');
  assert.equal(pickFor([rated(spool(4, { color: 'Fantasie', color_hex: null }), 800)]), 4, 'unknown colour: a suggestion as before');
  assert.equal(pickFor([rated(spool(5, { color: '', color_hex: null }), 800)]), 5, 'no colour at all: as before');
});

test('two filaments that nothing fits in colour: a named spool is neither of them for certain', () => {
  const reported = new Set([1]);
  const plate = [BLUE, { color: '#00ff00', word: '' }].map((w) => ({ ranked: rankSpools([rated(spool(1), 800)], w, reported, 6), want: w }));
  assert.deepEqual(pickSpools(plate, reported, 6).map((p) => p.best), [null, null]);
});

test('the reason for an unsure spool never names one of another colour', () => {
  const list = [{ label: 'Rot', other_color: true }];
  assert.deepEqual(unsureSpool(list), { here: [], away: 0, detail: '' });
});

test('the slots chosen when sending: AMS HT, external holder, unused filaments, printers without the field', () => {
  assert.deepEqual(chosenTrays({ mapping: [0x8000, 0xffff, 0x0102, 0xfe00] }),
    [{ ams: 128, slot: 1, ext: false }, null, { ams: 1, slot: 3, ext: false }, { ams: 254, slot: 1, ext: true }]);
  for (const mapping of [undefined, 'x', {}, Array(65).fill(0)]) assert.deepEqual(chosenTrays({ mapping }), []);
  const state = mergeBambu({ print: { mapping: [1] } }, { print: { mapping: [] } });
  assert.deepEqual(state.print.mapping, [], 'an empty list takes the choice of the print before away');
  const job = { tray_log: JSON.stringify([[0, 'chosen', null, [0, 7]], [0, '0:0:1', 3]]) };
  const { plate, reported } = plateOfJob({ filaments: [{ id: 2 }] }, job);
  assert.deepEqual([plate.filaments[0].chosen, [...reported]], [7, [7]], 'the project filament of the plate names its slot');
  assert.deepEqual([...plateOfJob({ filaments: [{ id: 1 }] }, job).reported], [3], 'nothing chosen for it: the slot printed from');
});

test('a trace of another filament does not keep a print on the wrong spool', () => {
  const grey = spool(5, { color: 'Grey', color_hex: '#888888' }), petg = spool(6, { material: 'PETG', color: 'Black', color_hex: '#000000' });
  const all = new Map([...spools, [5, grey], [6, petg]]);
  /** History of a print whose slots held these spools. @param {any[]} entries */
  const only = (entries) => onlySpool(JSON.stringify(entries));
  const whole = [[0, '0:0:1', 5]], traces = [item(1, 17.5, 0), item(6, 0.5, 1)];
  const { to, grams, main } = wholePrint(traces, only(whole), all);
  assert.deepEqual([to, grams, main.spool_id], [5, 18, 1]);
  assert.equal(wholePrint([item(1, 17.5, 0), item(5, 0.5, 1)], only(whole), all)?.to, 5, 'the trace already stands on the spool used');
  assert.equal(wholePrint([item(5, 17.5, 0), item(6, 0.5, 1)], only(whole), all)?.grams, 18, 'the main filament is right: only the trace moves');
  assert.equal(wholePrint([item(1, 17.5, 0), item(6, 6, 1)], only(whole), all), null, 'a real second filament stays');
  assert.equal(wholePrint([item(6, 17.5, 0), item(1, 0.5, 1)], only(whole), all), null, 'another material stays');
  assert.equal(only([...whole, [40, 'unseen', null]]), null, 'not watched all the time');
  assert.equal(only([...whole, [40, '0:0:2', null]]), null, 'an unknown spool took part');
  assert.equal(only([...whole, [40, '0:0:2', 1]]), null, 'two spools took part');
});
