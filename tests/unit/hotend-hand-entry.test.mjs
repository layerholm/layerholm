// A change entered by hand wins over the hotend detection while the printer still reports the hotend taken out (lib/printers/hotend-hold.js).
// Never two installed hotends on one place. Database in memory, invented printer messages, clock set by the test.

import test from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { setupSchema } from '../../layerholm/lib/db/schema.js';
import { createHotendSwap, claimSlot, doubledSlots } from '../../layerholm/lib/printers/hotend-place.js';
import { createHotendDetection, nozzlesWithNames } from '../../layerholm/lib/printers/hotend-detection.js';
import { hotendShort } from '../../layerholm/lib/printers/bambu-nozzles.js';

const MINUTE = 60 * 1000;
const ALT = 'ERFUNDENALT';
const LEFT = 1; // extruder number of the left nozzle on the H2C

/** What a test does with the world: printer reports, time, restart, "Wechseln". */
function controls(t, db, pid, old, next) {
  /** Run fn in one transaction. */
  const transaction = (fn) => { db.exec('BEGIN'); try { const r = fn(); db.exec('COMMIT'); return r; } catch (e) { db.exec('ROLLBACK'); throw e; } };
  let n = 0, detection = createHotendDetection({ db, functionAn: () => true });
  return {
    /** A hotend as stored. */
    row: (id) => db.prepare('SELECT * FROM hotends WHERE id = ?').get(id),
    /** The printer reports these [extruder or compartment id, serial number], one minute after the last time. @param {Array<[number, string]>} list */
    reports: (list) => {
      t.mock.timers.tick(MINUTE);
      const info = list.map(([id, sn]) => ({ id, sn, diameter: 0.4, type: 'HS01', p_t: n++ }));
      return detection.report(pid, 'H2C', { print: { device: { nozzle: { exist: info.reduce((m, x) => m + 2 ** x.id, 0), info } } } });
    },
    /** Let minutes pass. */
    wait: (min) => t.mock.timers.tick(min * MINUTE),
    /** The app starts anew on the same database. */
    restart: () => { detection = createHotendDetection({ db, functionAn: () => true }); },
    /** The current detection. */
    detection: () => detection,
    /** "Wechseln" in the app. */
    swap: (id = old, withId = next) => createHotendSwap({ db, transaction }).swap(id, { with: withId, old_to: 'stock' }),
  };
}

/** An H2C with "Alt" installed left and "Neu" (no serial number) in stock. @param {import('node:test').TestContext} t */
function world(t) {
  t.mock.timers.enable({ apis: ['Date'], now: Date.UTC(2026, 11, 25) });
  const db = new DatabaseSync(':memory:');
  setupSchema(db);
  db.prepare("INSERT INTO printers (name, model) VALUES ('H2C', 'H2C')").run();
  const pid = db.prepare('SELECT id FROM printers').get().id;
  const add = db.prepare('INSERT INTO hotends (name, size, serial, status, printer_id, tool_slot) VALUES (?, 0.4, ?, ?, ?, ?)');
  const old = Number(add.run('Alt', ALT, 'installed', pid, 0).lastInsertRowid);
  const next = Number(add.run('Neu', null, 'stock', null, null).lastInsertRowid);
  const w = { db, pid, old, next, ...controls(t, db, pid, old, next) };
  w.reports([[LEFT, ALT]]); // the app has seen the hotend before anyone touches it
  return w;
}

/** Old one in stock, new one installed. @param {ReturnType<typeof world>} w */
function swapped(w) {
  assert.deepEqual([w.row(w.old).status, w.row(w.next).status, w.row(w.next).tool_slot], ['stock', 'installed', 0]);
  assert.deepEqual(doubledSlots(w.db), []);
}

test('after "Wechseln" the printer still reports the old one: the entry stays, no question at first', (t) => {
  const w = world(t);
  w.swap();
  for (let i = 0; i < 3; i++) w.reports([[LEFT, ALT]]);
  swapped(w);
  assert.deepEqual(w.detection().questions(), []);
  assert.equal(w.row(w.next).missing, null, 'the new one is not called missing');
});

test('still the old one after ten minutes, also across a restart: the app asks and changes nothing', (t) => {
  const w = world(t);
  w.swap();
  w.reports([[LEFT, ALT]]);
  w.restart();
  w.wait(10);
  w.reports([[LEFT, ALT]]);
  swapped(w);
  assert.deepEqual(w.detection().questions(w.pid).map((h) => [h.id, h.missing]), [[w.old, 'reported']]);
});

test('still the old one after a new print: the app asks at once', (t) => {
  const w = world(t);
  w.swap();
  w.reports([[LEFT, ALT]]);
  w.db.prepare("INSERT INTO printer_jobs (task_key, name, state, started_at, printer_id) VALUES ('k1', 'x', 'RUNNING', '2026-12-25T00:00:00Z', ?)").run(w.pid);
  w.reports([[LEFT, ALT]]);
  assert.equal(w.row(w.old).missing, 'reported');
  swapped(w);
});

/** Swap, then wait until the app asks. @param {ReturnType<typeof world>} w */
function asked(w) {
  w.swap();
  w.reports([[LEFT, ALT]]);
  w.wait(10);
  w.reports([[LEFT, ALT]]);
}

test('answer "my entry is right": not asked again, also after a restart', (t) => {
  const w = world(t);
  asked(w);
  w.detection().answer(w.old, 'kept');
  w.restart();
  w.wait(60);
  w.reports([[LEFT, ALT]]);
  swapped(w);
  assert.deepEqual(w.detection().questions(), []);
});

test('answer "it is in there": the old one back, the other one to stock', (t) => {
  const w = world(t);
  asked(w);
  w.restart();
  w.detection().answer(w.old, 'inside');
  assert.deepEqual([w.row(w.old).status, w.row(w.old).tool_slot, w.row(w.next).status], ['installed', 0, 'stock']);
  assert.deepEqual(doubledSlots(w.db), []);
  w.reports([[LEFT, ALT]]);
  assert.deepEqual(w.detection().questions(), []);
});

test('the printer reports another serial number: the question is gone and the entry stays', (t) => {
  const w = world(t);
  asked(w);
  w.reports([[LEFT, 'ERFUNDEN9999']]);
  swapped(w);
  assert.deepEqual(w.detection().questions(), []);
  assert.equal(w.row(w.old).missing, null);
});

test('the old one really comes back: it moves in, the other one leaves the place and is asked about', (t) => {
  const w = world(t);
  w.swap();
  w.reports([[LEFT, 'ERFUNDEN9999']]);
  w.reports([[LEFT, ALT]]);
  assert.deepEqual([w.row(w.old).status, w.row(w.old).tool_slot], ['installed', 0]);
  assert.deepEqual([w.row(w.next).tool_slot, w.row(w.next).missing], [null, 'open']);
  assert.deepEqual(doubledSlots(w.db), []);
  assert.deepEqual(w.detection().questions(w.pid).map((h) => h.id), [w.next]);
});

test('"Rückgängig" after the swap: the old one is back at once, nothing to ask', (t) => {
  const w = world(t);
  const swaps = createHotendSwap({ db: w.db, transaction: (fn) => fn() });
  const { token } = swaps.swap(w.old, { with: w.next, old_to: 'stock' });
  swaps.undo(token);
  w.reports([[LEFT, ALT]]);
  w.wait(10);
  w.reports([[LEFT, ALT]]);
  assert.deepEqual([w.row(w.old).status, w.row(w.old).tool_slot, w.row(w.old).missing], ['installed', 0, null]);
  assert.deepEqual(w.detection().questions(), []);
});

test('taken out only, slot empty: the old one stays in stock', (t) => {
  const w = world(t);
  w.swap(w.old, null);
  w.reports([[LEFT, ALT]]);
  assert.deepEqual([w.row(w.old).status, w.row(w.old).tool_slot], ['stock', null]);
});

test('an edit that moves the hotend out (claimSlot, the table route) also holds', (t) => {
  const w = world(t);
  const before = w.row(w.old);
  claimSlot(w.db, { status: 'stock' }, before, null);
  w.db.prepare("UPDATE hotends SET status = 'stock', tool_slot = NULL, printer_id = NULL WHERE id = ?").run(w.old);
  w.reports([[LEFT, ALT]]);
  assert.equal(w.row(w.old).status, 'stock');
});

test('printer off: nothing changes and nothing is asked, however long', (t) => {
  const w = world(t);
  w.swap();
  w.wait(600); // simulated minutes (mocked clock), ten hours without a printer
  swapped(w);
  assert.deepEqual(w.detection().questions(), []);
});

test('both nozzles: the right one is left alone when the left one is changed', (t) => {
  const w = world(t);
  const right = Number(w.db.prepare("INSERT INTO hotends (name, size, serial, status) VALUES ('Right', 0.4, 'ERFUNDENRE', 'stock')").run().lastInsertRowid);
  w.reports([[LEFT, ALT], [0, 'ERFUNDENRE']]);
  w.swap();
  w.reports([[LEFT, ALT], [0, 'ERFUNDENRE']]);
  assert.deepEqual([w.row(right).status, w.row(right).tool_slot], ['installed', 1]);
  swapped(w);
});

test('a registered hotend moves in where another sat: never two on one place', (t) => {
  const w = world(t);
  const third = Number(w.db.prepare("INSERT INTO hotends (name, size, serial, status) VALUES ('Dritte', 0.4, 'ERFUNDENDRI', 'stock')").run().lastInsertRowid);
  w.reports([[LEFT, 'ERFUNDENDRI']]);
  assert.deepEqual([w.row(third).status, w.row(third).tool_slot], ['installed', 0]);
  assert.deepEqual([w.row(w.old).tool_slot, w.row(w.old).missing], [null, 'open']);
  assert.deepEqual(doubledSlots(w.db), []);
  assert.deepEqual(w.detection().questions(w.pid).map((h) => h.id), [w.old]);
});

test('answer "my entry is right" after the remembered state is gone: the next report still works', (t) => {
  const w = world(t);
  w.swap();
  w.db.prepare("UPDATE hotends SET missing = 'reported' WHERE id = ?").run(w.old);
  w.db.prepare("DELETE FROM settings WHERE key = 'hotend_holds'").run(); // e.g. an older backup of the settings
  w.detection().answer(w.old, 'kept');
  assert.equal(w.row(w.old).missing, null);
  w.reports([[LEFT, ALT]]);
  assert.equal(w.row(w.old).status, 'installed', 'the detection goes on working (an error would only be logged)');
  assert.deepEqual(doubledSlots(w.db), []);
});

test('while the printer still reports the old one, the live view gets the entered one instead', (t) => {
  const w = world(t);
  assert.deepEqual(w.detection().entered(w.pid), {}, 'nothing changed by hand');
  w.swap();
  assert.equal(w.detection().entered(w.pid)[ALT].name, 'Neu', 'at once, before the next report');
  w.reports([[LEFT, ALT]]);
  assert.equal(w.detection().entered(w.pid)[ALT].id, w.next);
  w.wait(10);
  w.reports([[LEFT, ALT]]);
  w.detection().answer(w.old, 'kept');
  assert.equal(w.detection().entered(w.pid)[ALT].id, w.next, 'also after "my entry is right"');
  w.reports([[LEFT, 'ERFUNDENNEU']]);
  assert.deepEqual(w.detection().entered(w.pid), {}, 'the printer reports another one: its report counts again');
});

test('taken out without a new one: the live view gets "none"', (t) => {
  const w = world(t);
  w.swap(w.old, null);
  assert.deepEqual(w.detection().entered(w.pid), { [ALT]: null });
});

test('"it is in there" brings the reported one back', (t) => {
  const w = world(t);
  w.swap();
  w.reports([[LEFT, ALT]]);
  w.wait(10);
  w.reports([[LEFT, ALT]]);
  w.detection().answer(w.old, 'inside');
  assert.deepEqual(w.detection().entered(w.pid), {});
});

test('"N/A" (nozzle without a chip) is no serial number: nothing is assigned by it and saving it leaves the field empty', (t) => {
  const w = world(t);
  w.db.prepare("UPDATE hotends SET serial = 'N/A' WHERE id = ?").run(w.old);
  w.reports([[LEFT, 'N/A']]);
  assert.deepEqual(w.detection().reported(), []);
  assert.deepEqual(w.detection().questions(), []);
  setupSchema(w.db);
  assert.equal(w.row(w.old).serial, null, 'an entry from before is cleared at the start');
  assert.equal(hotendShort({ diameter: 0.4, sn: ' n/a ' }).sn, null);
  assert.equal(hotendShort({ diameter: 0.4, sn: 'NOZZLE00000001' }).sn, 'NOZZLE00000001');
});

test('a nozzle without a chip has the name of the hotend entered at its place, on the changer head only while one compartment is empty', (t) => {
  const w = world(t), printer = { id: w.pid, model: 'H2C' };
  w.db.prepare("INSERT INTO hotends (name, size, status, printer_id, tool_slot, changer, slot_compartment) VALUES ('Slot 2', 0.4, 'installed', ?, 1, 1, 2)").run(w.pid);
  w.db.prepare("INSERT INTO hotends (name, size, status, printer_id, tool_slot, changer, slot_compartment) VALUES ('Slot 3', 0.4, 'installed', ?, 1, 1, 3)").run(w.pid);
  /** Names of the nozzles right (0) and left (1) for these compartments. @param {[number, boolean|null][]} list */
  const names = (list) => nozzlesWithNames(w.db, printer, [{ id: 0, hotend: { sn: null } }, { id: LEFT, hotend: { sn: null } }],
    list.map(([compartment, at_head]) => ({ compartment, at_head }))).map((z) => z.hotend.entered_name);
  assert.deepEqual(names([[1, false], [2, true], [3, false]]), ['Slot 2', 'Alt']);
  assert.deepEqual(names([[1, false], [2, null], [3, null]]), [undefined, 'Alt'], 'two empty compartments: no guess');
  assert.deepEqual(nozzlesWithNames(w.db, printer, [{ id: LEFT, hotend: { sn: 'CHIP' } }, { id: LEFT }]), [{ id: LEFT, hotend: { sn: 'CHIP' } }, { id: LEFT }]);
});

test('zeros instead of a serial number are cleared at the start, a number that only begins with zeros stays', (t) => {
  const w = world(t);
  for (const [stored, after] of [['00000000', null], ['n/a', null], ['00000001', '00000001'], ['0A0', '0A0']]) {
    w.db.prepare('UPDATE hotends SET serial = ? WHERE id = ?').run(stored, w.old);
    setupSchema(w.db);
    assert.equal(w.row(w.old).serial, after, stored);
  }
});
