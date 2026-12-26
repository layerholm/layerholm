// Invented stock for the tests that look at the list addresses with many entries: spools (samples, lent, empty, new), planned prints,
// shopping list, expenses, sorts, usage, hotends, printers without a connection. The same seed gives the same data.
import { DatabaseSync } from 'node:sqlite';
import path from 'node:path';

const MAKERS = ['Bambu', 'Prusament', 'Überfilament', 'Ärger & Co', 'Öko-Garn', 'Sunlu', 'bambu lab'];
const MATERIALS = ['PLA', 'PETG', 'PLA+', 'ABS', 'TPU'];
const COLORS = [['Schwarz', '#000000'], ['Weiß', '#ffffff'], ['Grün', '#00aa33'], ['Ärmelblau', null], ['Rot', '#cc0000'], ['Gelb', '#ffdd00'], ['', null],
  ['Fantasiefarbe', null], ['Blau', '#1133cc']];
const DAY = 86400000;

/** Small seeded random source. @param {number} seed @returns {(n: number) => number} whole number from 0 to n - 1 */
function random(seed) {
  let a = seed >>> 0;
  return (n) => {
    a = (a + 0x6D2B79F5) >>> 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) % n;
  };
}

/** Day before today as YYYY-MM-DD. @param {number} days @returns {string} */
const ago = (days) => new Date(Date.now() - days * DAY).toISOString().slice(0, 10);
/** One element. @template T @param {(n: number) => number} r @param {T[]} list @returns {T} */
const pick = (r, list) => list[r(list.length)];
/** Insert rows of one table. @param {DatabaseSync} db @param {string} table @param {Record<string, any>[]} rows */
function insert(db, table, rows) {
  if (!rows.length) return;
  const names = Object.keys(rows[0]);
  const stmt = db.prepare(`INSERT INTO ${table} (${names.join(',')}) VALUES (${names.map(() => '?').join(',')})`);
  for (const row of rows) stmt.run(...names.map((n) => row[n]));
}

/** One invented spool. @param {(n: number) => number} r @param {number} i @param {number[]} units */
function spool(r, i, units) {
  const [color, hex] = pick(r, COLORS), status = pick(r, ['new', 'new', 'opened', 'opened', 'opened', 'empty']);
  return { manufacturer: pick(r, MAKERS), material: pick(r, MATERIALS), color: i % 17 ? color : null, color_hex: r(4) ? hex : null,
    weight_g: pick(r, [1000, 1000, 750, 50, 200]), price: pick(r, [0, 15.99, 19.9, 24.5]), purchase_date: ago(r(400)), shop: pick(r, ['Shop A', 'Shop B', null]),
    location: pick(r, ['Regal 1', 'Regal 2', null]), status, remaining_g: status === 'new' || !r(5) ? null : r(1000), is_sample: r(30) ? 0 : 1,
    lent_to: r(25) ? null : 'Jörg', list_price: r(3) ? null : 27.9, ams_unit_id: i < units.length * 4 ? units[i % units.length] : null,
    ams_slot: i < units.length * 4 ? Math.floor(i / units.length) + 1 : null };
}

/** Planned print with 1 to 3 filaments. @param {(n: number) => number} r @param {number} i @param {number[]} projects */
function planned(r, i, projects) {
  const filaments = Array.from({ length: 1 + r(3) }, (_, n) => {
    const [name, hex] = pick(r, COLORS), type = pick(r, MATERIALS), vendor = pick(r, MAKERS);
    return { vendor, type, color: hex || '#777777', profile: `${vendor} ${type} ${name} @BBL`, used_g: r(200), nozzle_diameter: 0.4, tool: n % 2 };
  });
  return { project_id: projects.length && r(3) ? pick(r, projects) : null, name: `Teil Ö ${i} · Platte 1`, plate: 1, duration_s: 600 + r(9000),
    filaments: JSON.stringify(filaments), qty: 1 + r(4), created_at: ago(r(30)), done: r(8) ? 0 : 1, priority: r(3), position: i };
}

/** Entry of the shopping list: spool or accessory. @param {(n: number) => number} r @param {number} i */
function wanted(r, i) {
  const [color] = pick(r, COLORS), kind = r(4) ? 'spool' : 'other';
  return { kind, manufacturer: kind === 'spool' ? pick(r, MAKERS) : null, material: kind === 'spool' ? pick(r, MATERIALS) : null, color: kind === 'spool' ? color : null,
    description: kind === 'other' ? `Düse ${i % 40}` : null, qty: 1 + r(6), url: r(3) ? null : `https://shop${r(5)}.example/p${i}`, shop_price: r(3) ? 18 : null,
    shop_available: r(2), price: r(5) ? null : 17.5, target_price: r(4) ? null : 20, wish: r(10) ? 0 : 1, pack_qty: pick(r, [1, 1, 1, 4]), refill: 0 };
}

/** Purchases of accessories, partly with a number of pieces in the text. @param {(n: number) => number} r @param {number} i */
const expense = (r, i) => ({ date: ago(r(300)), category: 'Ersatzteile', description: i % 3 ? `Düse ${i % 40}` : `Düse ${i % 40} (4 Stück)`, price: r(3) ? 8 + r(20) : 0,
  shop: pick(r, ['Shop A', 'Shop B']), pack_qty: i % 7 ? 1 : 2, warranty_until: i % 9 ? null : ago(-r(40)) });

/** Printers without a connection (their runtimes exist) with a unit each. @param {DatabaseSync} db @param {number} count @returns {number[]} unit ids */
function printersWithUnits(db, count) {
  const units = [];
  for (let i = 0; i < count; i++) {
    const id = Number(db.prepare("INSERT INTO printers (name, price, lifetime_hours, power_w, active, created_at, model, ip, iface, live) VALUES "
      + "(?, 0, 3000, 100, 1, ?, 'VORON', '127.0.0.1:9', 'moonraker', 1)").run(`Drücker ${i}`, ago(100)).lastInsertRowid);
    units.push(Number(db.prepare("INSERT INTO ams_units (name, type, slots, sort, printer_id, created_at) VALUES (?, 'AMS', 4, ?, ?, ?)")
      .run(`AMS ${i}`, i, id, ago(100)).lastInsertRowid));
  }
  return units;
}

/** Spool stock, sorts, usage and purchases. @param {DatabaseSync} db @param {(n: number) => number} r @param {Record<string, number>} size @param {number[]} units */
function stockFill(db, r, size, units) {
  insert(db, 'spools', Array.from({ length: size.spools }, (_, i) => spool(r, i, units)));
  insert(db, 'sorts', MAKERS.flatMap((m) => MATERIALS.map((t, i) => ({ manufacturer: m, material: t, color: COLORS[i][0], min_stock: r(3) * 5 }))));
  const ids = db.prepare('SELECT id FROM spools LIMIT 400').all().map((x) => x.id);
  insert(db, 'usage_log', ids.map((id, i) => ({ spool_id: id, date: ago(2 + (i % 120)), delta_g: -10 - r(100), source: 'print', created_at: ago(1) })));
  insert(db, 'expenses', Array.from({ length: size.expenses }, (_, i) => expense(r, i)));
}

/** Projects and planned prints. @param {DatabaseSync} db @param {(n: number) => number} r @param {Record<string, number>} size */
function plansFill(db, r, size) {
  insert(db, 'projects', Array.from({ length: size.projects }, (_, i) => ({ name: `Projekt Ä${i}`, margin_pct: 10, created_at: ago(i), stage: 'inquiry' })));
  const projects = db.prepare('SELECT id FROM projects').all().map((x) => x.id);
  insert(db, 'planned_prints', Array.from({ length: size.planned }, (_, i) => planned(r, i, projects)));
}

/** Shopping list with shop links and price history. @param {DatabaseSync} db @param {(n: number) => number} r @param {Record<string, number>} size */
function shoppingFill(db, r, size) {
  insert(db, 'shopping', Array.from({ length: size.shopping }, (_, i) => wanted(r, i)));
  const ids = db.prepare('SELECT id FROM shopping').all().map((x) => x.id);
  insert(db, 'shop_links', ids.filter((_, i) => i % 3 === 0).map((id) => ({ shopping_id: id, url: `https://link.example/${id}`, price: 15 + r(10), available: 1 })));
  insert(db, 'price_history', ids.flatMap((id) => [1, 5, 40].map((d) => ({ shopping_id: id, link: 1, date: ago(d), price: 15 + r(10) }))));
  insert(db, 'shop_shipping', [{ host: 'link.example', cost: 3.9, free_from: 50, source: 'user', updated_at: ago(1) }]);
}

/** Customers, prints with their spools, invoices with payments. @param {DatabaseSync} db @param {(n: number) => number} r @param {number} count */
function officeFill(db, r, count) {
  insert(db, 'customers', Array.from({ length: count }, (_, i) => ({ name: `Kunde Ö ${i}`, created_at: ago(i), customer_no: `K${i}` })));
  const projects = db.prepare('SELECT id FROM projects').all().map((x) => x.id), spools = db.prepare('SELECT id FROM spools LIMIT 50').all().map((x) => x.id);
  insert(db, 'prints', Array.from({ length: count }, (_, i) => ({ name: `Teil Ö ${i} · Platte 1`, date: ago(i), duration_s: 3600, success: i % 9 ? 1 : 0,
    project_id: projects.length ? pick(r, projects) : null, printer_id: 1, grams: 20, cost_total: 1.5, created_at: ago(i) })));
  insert(db, 'print_items', db.prepare('SELECT id FROM prints').all().flatMap((p) => (spools.length ? [{ print_id: p.id, spool_id: pick(r, spools), grams: 20, cost: 1 }] : [])));
  insert(db, 'invoices', Array.from({ length: count }, (_, i) => ({ no: `R-${i}`, type: 'invoice', customer_id: 1, project_id: projects[i % projects.length] ?? null,
    date: ago(i), total: 10, data: '{}', created_at: ago(i), due_date: ago(i - 14) })));
  insert(db, 'payments', db.prepare('SELECT id FROM invoices').all().filter((_, i) => i % 2).map((v) => ({ invoice_id: v.id, date: ago(1), amount: 10, created_at: ago(1) })));
}

/** Wishes, models, repairs, small parts, maintenance. @param {DatabaseSync} db @param {(n: number) => number} r @param {number} count */
function repairsAndWishesFill(db, r, count) {
  const projects = db.prepare('SELECT id FROM projects').all().map((x) => x.id);
  insert(db, 'wishes', Array.from({ length: count }, (_, i) => ({ title: `Wunsch Ä ${i}`, status: pick(r, ['new', 'accepted', 'printed']), color: 'Rot',
    color_hex: '#cc0000', material: 'PLA',
    project_id: i % 2 || !projects.length ? null : pick(r, projects), created_at: ago(i), updated_at: ago(i) })));
  insert(db, 'models', Array.from({ length: count }, (_, i) => ({ name: `Modell ${i}`, file: `m${i}.stl`, kind: 'stl', size: 100, created_at: ago(i) })));
  insert(db, 'repairs', Array.from({ length: count }, (_, i) => ({ device_kind: 'printer', device_id: 1, device_name: 'Drucker', title: `Fall ${i}`, status: pick(r,
    ['open', 'ok']),
    opened_at: ago(i) })));
  insert(db, 'parts', Array.from({ length: count }, (_, i) => ({ name: `Schraube ${i}`, stock: 5, min: r(10), created_at: ago(i), updated_at: ago(i) })));
  insert(db, 'maint_tasks', Array.from({ length: count }, (_, i) => ({ printer_id: 1 + r(3), title: `Wartung ${i}`, every_hours: 100, active: 1, created_at: ago(i) })));
  insert(db, 'locations', Array.from({ length: count }, (_, i) => ({ name: `Fach Ü ${i}`, sort: i, created_at: ago(i) })));
}

/**
 * Fill the database of a stopped test instance.
 * @param {string} dataDir data folder of the instance
 * @param {{ spools: number, planned: number, shopping: number, projects: number, expenses: number, printers: number, office?: number }} size
 *   office = number of customers, prints, invoices, wishes, models, repairs, parts, maintenance tasks and storage places
 * @param {number} [seed]
 */
export function listDataFill(dataDir, size, seed = 1) {
  const db = new DatabaseSync(path.join(dataDir, 'layerholm.db'));
  const r = random(seed);
  db.exec('BEGIN');
  const units = printersWithUnits(db, size.printers);
  stockFill(db, r, size, units);
  insert(db, 'hotends', Array.from({ length: 4 }, (_, i) => ({ name: `Düse ${i}`, size: 0.4, flow: 'standard', status: 'installed', tool_slot: i % 2 })));
  insert(db, 'plates', [{ name: 'Platte Ö', type: 'PEI', is_default: 1, retired: 0 }]);
  plansFill(db, r, size);
  shoppingFill(db, r, size);
  officeFill(db, r, size.office ?? 0);
  repairsAndWishesFill(db, r, size.office ?? 0);
  db.exec('COMMIT');
  db.close();
}
