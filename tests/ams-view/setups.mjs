// Invented AMS setups (types, one or two nozzles, with and without switch) for tests/unit/ams-routes.test.mjs and the Edge test of the AMS view
// (tests/ams-view-edge-test.mjs, page tests/ams-view/harness.html). No real data.
export const COLORS = ['#e53935', '#1e88e5', '#43a047', '#fdd835', '#8e24aa', '#fb8c00', '#00acc1', '#ffffff', '#212121', '#6d4c41', '#c0ca33', '#f06292'];
/** Unit with 4 slots. @param {number} id @param {number} ex nozzle @param {string} [type] */
export const quad = (id, ex, type = 'AMS 2 Pro') => ({ id, name: `AMS ${id + 1}`, extruder: ex, temp: 24, humidity: 18,
  appU: { id: id + 1, name: `AMS ${id + 1}`, type, slot_list: [] },
  trays: [0, 1, 2, 3].map((s) => ({ slot: s + 1, id: s, type: 'PLA', name: 'PLA', color: COLORS[(id * 4 + s) % 12], empty: false, remain: 80 })) });
/** AMS HT with 1 slot. @param {number} id @param {number} ex */
export const single = (id, ex) => ({ id: 128 + id, name: `HT ${id + 1}`, ht: true, extruder: ex, humidity: 12, temp: 30,
  appU: { id: 50 + id, name: `AMS HT ${id + 1}`, type: 'AMS HT', slot_list: [] },
  trays: [{ slot: 1, id: 0, type: 'PA-CF', name: 'PA-CF', color: '#444444', empty: false, remain: 55 }] });
/** External spool. @param {number} ex nozzle */
export const external = (ex) => ({ id: 'ext', name: 'Extern', ext: true, extruder: ex, appU: null,
  trays: [{ slot: 1, id: 0, type: 'PLA', name: 'PLA', color: '#ff7043', empty: false, remain: 40 }] });
/** Two external spools (H2 series: one per nozzle), the second one empty. @param {number} ex nozzle */
export const externalPair = (ex) => ({ ...external(ex), appU: { id: 90, name: 'Externe Spule', type: 'Extern', slot_list: [] },
  trays: [...external(ex).trays, { slot: 2, id: 1, type: '', name: '', color: null, empty: true, remain: null }] });
export const NOZZLES = [{ id: 1, col: '#e53935', on: false }, { id: 0, col: '#43a047', on: false }];
export const ONE = [{ id: 0, col: '#1e88e5', on: false }];
/** Setups only the Edge test draws (the unit test measures the others). */
export const EXTRA_SETUPS = {
  'P1: 1 nozzle, 2 lite + external': () => ({ blocks: [quad(0, 0, 'AMS lite'), quad(1, 0, 'AMS lite'), external(0)], noz: ONE, sw: false }),
  'H2C: with switch, AMS + 2 external': () => ({ blocks: [quad(0, 0), externalPair(1)], noz: NOZZLES, sw: true }),
  'H2C: with switch, 4 AMS mixed + external': () => ({ blocks: [quad(0, 1), quad(1, 0), quad(2, 1), quad(3, 0), single(0, 0), external(1)], noz: NOZZLES, sw: true }),
};
/** name → { blocks, noz, sw } */
export const SETUPS = {
  'P1: 1 nozzle, AMS + lite': () => ({ blocks: [quad(0, 0, 'AMS'), quad(1, 0, 'AMS lite')], noz: ONE, sw: false }),
  'X1: 1 nozzle, 3 AMS + 2 HT': () => ({ blocks: [quad(0, 0, 'AMS'), quad(1, 0, 'AMS'), quad(2, 0), single(0, 0), single(1, 0)], noz: ONE, sw: false }),
  'H2D: 2 nozzles with switch, 2 AMS': () => ({ blocks: [quad(0, 1), quad(1, 0)], noz: NOZZLES, sw: true }),
  'H2D: with switch, 2 AMS + 2 HT': () => ({ blocks: [quad(0, 1), quad(1, 0), single(0, 0), single(1, 1)], noz: NOZZLES, sw: true }),
  'H2C: with switch, 3 AMS + 2 HT': () => ({ blocks: [quad(0, 1), quad(1, 0), quad(2, 0), single(0, 0), single(1, 0)], noz: NOZZLES, sw: true }),
  'H2C: with switch, 4 AMS mixed': () => ({ blocks: [quad(0, 1), quad(1, 0), quad(2, 1), quad(3, 0), single(0, 0)], noz: NOZZLES, sw: true }),
  '2 nozzles without switch, 3 AMS + HT': () => ({ blocks: [quad(0, 1), quad(1, 0), quad(2, 0), single(0, 1)], noz: NOZZLES, sw: false }),
  '2 nozzles without switch, 2 AMS': () => ({ blocks: [quad(0, 1), quad(1, 0)], noz: NOZZLES, sw: false }),
  'CFS: 1 nozzle, 4 units': () => ({ blocks: [quad(0, 0, 'CFS'), quad(1, 0, 'CFS'), quad(2, 0, 'CFS'), quad(3, 0, 'CFS')], noz: ONE, sw: false }),
};

/** Slot data with the given loads: loads[k] = [unit, slot] for the k-th nozzle or null. @param {any[]} blocks @param {number[]} ids @param {any[]} loads */
export const trays = (blocks, ids, loads) => blocks.flatMap((b) => b.trays.map((t, i) => {
  const k = loads.findIndex((l) => l && l[0] === b && l[1] === i);
  return { b, i, t, col: t.color, pct: t.remain, run: false, warn: '', pTxt: `${t.remain} %`, gTxt: '', zid: k < 0 ? null : ids[k] };
}));
