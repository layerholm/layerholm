// p19a H1: a record can point to something deleted, emptied or retired. A select without that option shows its first entry, and an
// unchanged save would then write it. Every such window opens here with orphaned references: the select keeps the stored value, saving
// without a change leaves the records as they were.
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { client, ok, startServer } from './helpers.mjs';
import { APP_STARTED, edgeSession, requireEdge } from './edge-page.mjs';

requireEdge();
const app = await startServer({});
const call = client(app.H, { strictMode: true });
await call('POST', 'auth/setup', { name: 'chef', password: 'admin-password-1234' });
const FEATURES = ['customers', 'board', 'accessories', 'spare_parts', 'queue', 'maintenance_links', 'quotation', 'sales_channels'];
await call('PUT', 'settings', { ui: { features: Object.fromEntries(FEATURES.map((k) => [k, true])) },
  sales_channels: [{ name: 'Etsy', pct: 6, fixed: 0 }] });

const GONE = 9999;
/** The records, created through the app. @returns {Promise<Record<string, any>>} */
async function seed() {
  const printer = await call('POST', 'printers', { name: 'Werkstatt-Drucker' });
  await call('POST', 'printers', { name: 'Zweiter' });
  const spool = await call('POST', 'spools', { manufacturer: 'Alt', material: 'PLA', color: 'Rot', weight_g: 1000, price: 20, location: 'Regal' });
  await call('POST', 'spools', { manufacturer: 'Fremd', material: 'PETG', color: 'Blau', weight_g: 1000, price: 30 });
  const customer = await call('POST', 'customers', { name: 'Kunde' });
  await call('POST', 'customers', { name: 'Anderer' });
  const project = await call('POST', 'projects', { name: 'Auftrag', customer_id: customer.id });
  const plate = await call('POST', 'plates', { name: 'Platte', type: 'PEI', printer_id: printer.id });
  const hotend = await call('POST', 'hotends', { name: 'Hotend A', status: 'stock', printer_id: printer.id });
  const print = await call('POST', 'prints', { name: 'Teil', date: '2026-12-01', duration_s: 3600, printer_id: printer.id, plate_id: plate.id,
    project_id: project.id, hotend_ids: [hotend.id], items: [{ spool_id: spool.id, grams: 50 }] });
  const part = await call('POST', 'parts', { name: 'Schraube', stock: 10 });
  const task = await call('POST', 'maintenance', { title: 'Fetten', printer_id: printer.id, every_days: 30, part_id: part.id, part_qty: 1 });
  const gcode = '; estimated printing time (normal mode) = 1h 0m 0s\n; filament used [g] = 10\n; filament_type = PLA\nG28\n';
  const upload = await call('POST', 'planned/upload?name=model.gcode', gcode, 'a', 'application/octet-stream');
  const planned = { id: Number(upload.ids?.[0] ?? upload.id) };
  await call('PUT', `planned/${planned.id}/parts`, { items: [{ part_id: part.id, qty: 2 }] });
  const accessory = await call('POST', 'accessories', { description: 'Kamera', category: 'Zubehör', date: '2026-12-01', printer_id: printer.id, location: 'Regal', price: 5 });
  const shelf = await call('POST', 'locations', { name: 'Schrank' });
  const box = await call('POST', 'locations', { name: 'Kiste', parent_id: shelf.id });
  return { printer, spool, customer, project, plate, hotend, print, part, task, planned, accessory, box };
}

/** Point the records at things that are gone, as deleting them elsewhere leaves it. @param {Record<string, any>} r @returns {void} */
function orphan(r) {
  const db = new DatabaseSync(path.join(app.data, 'layerholm.db'));
  db.exec('PRAGMA busy_timeout = 5000; PRAGMA foreign_keys = OFF');
  /** Change one record. */
  const set = (sql, ...values) => ok(db.prepare(sql).run(...values).changes > 0, `orphaned: ${sql}`);
  set('UPDATE print_items SET spool_id = ? WHERE print_id = ?', GONE, r.print.id);
  set('UPDATE prints SET plate_id = ?, project_id = ?, hotend_ids = ? WHERE id = ?', GONE, GONE, `[${GONE}]`, r.print.id);
  set('UPDATE spools SET location = ?, reel_id = ?, on_reel = 1, tare_g = 200 WHERE id = ?', 'Abgebaut', GONE, r.spool.id);
  set('UPDATE projects SET customer_id = ?, quote_channel = ? WHERE id = ?', GONE, 'Weg-Kanal', r.project.id);
  set('UPDATE maint_tasks SET part_id = ? WHERE id = ?', GONE, r.task.id);
  set('UPDATE planned_parts SET part_id = ? WHERE planned_id = ?', GONE, r.planned.id);
  set('UPDATE accessory_stock SET printer_id = ?, location = ? WHERE expense_id = ?', GONE, 'Abgebaut', r.accessory.id);
  set('UPDATE locations SET parent_id = ? WHERE id = ?', GONE, r.box.id);
  db.close();
}

/** All rows of the tables the windows write. @returns {string} */
function snapshot() {
  const db = new DatabaseSync(path.join(app.data, 'layerholm.db'), { readOnly: true });
  const tables = ['prints', 'print_items', 'spools', 'projects', 'maint_tasks', 'planned_parts', 'accessory_stock', 'locations', 'parts', 'usage_log'];
  try { return Object.fromEntries(tables.map((t) => [t, db.prepare(`SELECT * FROM "${t}" ORDER BY rowid`).all()])); } finally { db.close(); }
}

const MODAL = "document.querySelector('#modal[open]')";
/** Value of every select of the open window by name. */
const SELECTS = `[...${MODAL}.querySelectorAll('select')].map((s) => [s.name || s.id || (s.dataset.piSpool ? 'spool' : s.dataset.pp !== undefined ? 'part' : ''), s.value])`;

/** Each window: opener (page code) and the selects that must show the stored value. @param {Record<string, any>} r @returns {any[]} */
const windows = (r) => [
  ['print', `printsPrintDetail((await api('GET', 'prints')).find((p) => p.id === ${r.print.id}), await api('GET', 'projects?fields=pick'), await api('GET', 'plates'))`,
    { spool: GONE, plate_id: GONE, project_id: GONE }],
  ['spool', `formEditRecord('spools', (await api('GET', 'spools')).find((s) => s.id === ${r.spool.id}), () => {})`, { location: 'Abgebaut' }],
  ['accessory stock row', `const it = (await api('GET', 'accessories')).items.find((a) => a.id === ${r.accessory.id}); accRowDialog(it, it.rows[0])`,
    { printer_id: GONE, location: 'Abgebaut' }],
  ['project', `projectOpen(${r.project.id}, () => {})`, { customer_id: GONE, quote_channel: 'Weg-Kanal' }],
  ['maintenance', `await maintenanceLoadParts(); const list = await api('GET', 'maintenance');
    maintenanceEditDialog(list.flatMap((x) => x.tasks).find((t) => t.id === ${r.task.id}), ${r.printer.id})`, { part_id: GONE }],
  ['location', `locationsEdit(state.locations.find((l) => l.id === ${r.box.id}), () => {})`, { parent_id: GONE }],
  // the server lists no deleted part among the own ones: nothing to choose, and saving must not remove the row
  ['queue parts', `queuePlannedPartsDialog(${r.planned.id})`, {}],
  ['empty spool under a sample', `spoolReelDialog((await api('GET', 'spools')).find((s) => s.id === ${r.spool.id}), () => {})`, { reel: GONE }],
];

/** Selects without a window of their own here: the helper that builds them, and the stored value it must keep. */
const HELPERS = [
  ['printer model', "`<select>${settingsModelOptionsHtml('bambu', 'ZZ9')}</select>`", 'ZZ9'],
  ['library folder', "`<select>${libraryFolderOptions([], 'Alt/Ordner')}</select>`", 'Alt/Ordner'],
  ['extra field', "xfFieldHtml({ key: 'a', label: 'A', type: 'select', options: ['x'] }, 'gone')", 'gone'],
  ['start page', "authUserStartPageFieldHtml({ 1: 'altseite' }, { id: 1, role: 'admin' })", 'altseite'],
  ['empty spool size', 'emptySpoolFormHtml({ id: 1, size_g: 333 })', '333'],
  ['time zone', "settingsZoneHtml({ time_zone: 'Mars/Base' })", 'Mars/Base'],
  ['storage place', "`<select>${locationOptions('Nirgends')}</select>`", 'Nirgends'],
];
/** Build each helper's select in the page and read what the browser shows. */
async function helpers(page) {
  await page.open('#stock', `${APP_STARTED} && document.querySelector('#add-single')`);
  for (const [name, html, stored] of HELPERS) {
    const seen = await page.inPage(`(() => { const box = document.createElement('div'); box.innerHTML = ${html}; return box.querySelector('select').value; })()`);
    ok(seen === stored, `${name}: shows the stored value ${stored} (${seen})`);
  }
}

/** Open one window, compare the selects, save unchanged, compare the records. */
async function walk(page, [name, opener, expected]) {
  await page.open('#stock', `${APP_STARTED} && document.querySelector('#add-single')`);
  await page.inPage(`(async () => { ${opener}; return true; })()`);
  await page.waitFor(Object.keys(expected).length ? `${MODAL} && ${MODAL}.querySelector('select')` : MODAL);
  await page.settled();
  const seen = Object.fromEntries(await page.inPage(SELECTS));
  for (const [field, stored] of Object.entries(expected)) ok(seen[field] === String(stored), `${name}: ${field} shows the stored value ${stored} (${JSON.stringify(seen)})`);
  const before = JSON.stringify(snapshot());
  await page.inPage(`${MODAL}.querySelector('button[type=submit]').click()`);
  ok(await page.waitFor(`!${MODAL}`), `${name}: the window closes on save`);
  await page.settled();
  const after = JSON.stringify(snapshot());
  ok(after === before, `${name}: saving without a change leaves the records alone ${diffOf(before, after)}`);
}

/** The first difference of two snapshots, for the message. @returns {string} */
function diffOf(a, b) {
  if (a === b) return '';
  let i = 0;
  while (a[i] === b[i]) i += 1;
  return `…${a.slice(Math.max(0, i - 80), i + 80)} ≠ …${b.slice(Math.max(0, i - 80), i + 80)}`;
}

/** Other grams for a filament line whose spool is gone: stored, the cost follows. @param {number} id of the print */
async function regram(id) {
  /** The filament line as stored now. */
  const line = async () => (await call('GET', 'prints')).find((p) => p.id === id).items[0];
  const before = await line();
  await call('PUT', `prints/${id}`, { items: [{ id: before.id, spool_id: GONE, grams: 25 }] }).catch((e) => ok(false, `regram: ${e.message}`));
  const after = await line();
  ok(after.grams === 25 && Math.abs(after.cost - before.cost / 2) < 0.01, `regram: 50 g → ${after.grams} g, cost ${before.cost} → ${after.cost}`);
}

const records = await seed();
orphan(records);
await edgeSession('edge-orphan-', app, call, async (page) => {
  for (const win of windows(records)) await walk(page, win);
  await helpers(page);
  await regram(records.print.id);
});
