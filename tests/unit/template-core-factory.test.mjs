// Template: test a core factory (lib/core/core.js, part with parameter core) with an in-memory database – without a server.
// Example: createPrintCosts → computeCost. This is how to proceed:
//   1. Create the in-memory database and the real schema on it (setupSchema from lib/db/schema.js).
//   2. Build a small core object that contains exactly the names the factory reads (at the top of the factory:
//      const { getRow, db, … } = core). What is missing here is undefined – the test then fails clearly.
//   3. Call the factory; it enters its functions into core (Object.assign) – then test these functions.
// TRAP: on first start setupSchema creates a printer "Drucker" with price 0 (insertDefaults in lib/db/schema.js).
// Without its own price the depreciation is therefore 0 – for tests change the printer first (see below).
// Work out expected values by hand and write them down as a comment. Run: node --test tests/unit/
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { setupSchema } from '../../layerholm/lib/db/schema.js';
import { createPrintCosts } from '../../layerholm/lib/printing/print-costs.js';
import { spoolLabel } from '../../layerholm/lib/util/util.js';
import { zoneSqlRegister } from '../../layerholm/lib/core/time-zone.js';

/**
 * Core with an in-memory database and fixed settings (only what createPrintCosts reads).
 * @param {Record<string, any>} settings values instead of the settings table
 * @returns {Record<string, any>} core object after createPrintCosts (with costRates, computeCost)
 */
function coreForTest(settings) {
  const db = new DatabaseSync(':memory:');
  zoneSqlRegister(db); // the app registers the SQL function local_offset() on its connection (server.js)
  setupSchema(db);
  const core = {
    db,
    getRow: (table, id) => db.prepare(`SELECT * FROM ${table} WHERE id = ?`).get(id),
    parseNumber: (v) => (v === null || v === undefined || v === '' ? null : Number(String(v).replace(',', '.'))),
    spoolLabel,
    getSettings: () => settings,
    pv: { cost: (wh) => (wh / 1000) * Number(settings.power_price || 0) }, // without a PV system: everything at the electricity price
  };
  createPrintCosts(core);
  return core;
}

const WITHOUT_EXTRA_COSTS = { power_price: 0, consumables_default_per_h: 0, failure_markup_pct: 0 };

test('Falle: ohne Drucker gibt es keinen Preis → keine Abschreibung', () => {
  const core = coreForTest(WITHOUT_EXTRA_COSTS);
  const r = core.computeCost({ duration_s: 7200, items: [] });
  assert.equal(r.depreciation, 0);
});

test('Material und Abschreibung eines zweistündigen Drucks', () => {
  const core = coreForTest(WITHOUT_EXTRA_COSTS);
  core.db.prepare("INSERT INTO printers (name, price, lifetime_hours) VALUES ('P1S', 500, 5000)").run(); // 500 € / 5000 h = 0,10 €/h
  const spool = core.db.prepare("INSERT INTO spools (manufacturer, material, color, price, weight_g, status) VALUES ('Test', 'PLA', 'Rot', 20, 1000, 'new')")
    .run().lastInsertRowid;
  const r = core.computeCost({ duration_s: 7200, items: [{ spool_id: Number(spool), grams: 50 }] });
  assert.equal(r.material, 1);        // 50 g × 20 € / 1000 g = 1,00 €
  assert.equal(r.depreciation, 0.2);  // 2 h × 0,10 €/h = 0,20 €
  assert.equal(r.total, 1.2);         // without electricity, consumables and surcharge
  assert.equal(r.items[0].label, 'Test PLA Rot');
});
