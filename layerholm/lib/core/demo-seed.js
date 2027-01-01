// The sample data itself (lib/core/demo.js loads and removes it): invented spools, printers, prints, projects and more, made through the
// app's own interface with the same checks as by hand. What appears follows the usage type (setting usage_type): who does not sell gets no
// invoices, who prints only for themselves gets no print wishes and no customers.
import { DEFAULT_SPOOL_G } from '../util/util.js';
import { MS_PER_DAY as DAY_MS, MS_PER_HOUR as HOUR_MS } from '../util/time-units.js';
import { vatAnswered } from '../billing/invoice-basics.js';
import { usageKindOut, isOn, isChosen, uiWithFeature } from './features.js';

/** The sample data reaches back this many days (about half a year) */
const DEMO_HISTORY_DAYS = 170;
/**
 * Switched on for the sample data, per usage type from its own level up; all of them only show, none switches or sends anything.
 * @type {Record<string, string[]>}
 */
const DEMO_FEATURES = { personal: ['board', 'next_print', 'printer_timeline', 'product_stock'], friends: ['wishes', 'per_person'],
  selling: ['customers', 'invoicing', 'dunning', 'yearly_list'] };
const DEMO_BUSINESS = { biz_name: 'Muster-Werkstatt (Beispiel)', biz_owner: 'Max Muster', biz_street: 'Musterstraße 1', biz_zip: '12345',
  biz_city: 'Musterstadt', biz_taxno: '11/111/11111', biz_email: 'rechnung@example.org', biz_footer: 'Beispieldaten, kein echtes Unternehmen.' };
// one of these filled in: the sender is the user's own, sample details (a made-up tax number) must not be mixed into it
const OWN_SENDER = [...Object.keys(DEMO_BUSINESS), 'biz_vatid'];
const DEMO_LOCATIONS = ['Box 1 (PLA)', 'Box 2 (PETG)', 'Trockenbox', 'Regal (Beispiel)'];
// Manufacturer, material, color, color code, price
const DEMO_SPOOLS = [
  ['Bambu Lab', 'PLA Basic', 'Schwarz', '#000000', 19.99], ['Bambu Lab', 'PLA Basic', 'Weiß', '#ffffff', 19.99], ['Bambu Lab', 'PLA Matte', 'Ash Grey', '#9b9ea0', 22.99],
  ['eSun', 'PLA+', 'Fire Engine Red', '#c8102e', 17.49], ['eSun', 'PETG', 'Solid Blue', '#1f4fa3', 18.99], ['SUNLU', 'PETG', 'Grau', '#8a8d8f', 15.99],
  ['Filament Unger', 'PLA+', 'Signalgelb', '#f9a800', 16.9], ['Polymaker', 'PolyLite ASA', 'Galaxy Black', '#1d1d24', 29.99],
  ['Prusament', 'PETG', 'Prusa Orange', '#fa6831', 29.99], ['Bambu Lab', 'TPU 95A', 'Schwarz', '#101010', 34.99], ['SUNLU', 'PLA Silk', 'Gold', '#d4af37', 18.49],
  ['Polymaker', 'PolyTerra PLA', 'Forest Green', '#2f5d3a', 21.99],
];
const DEMO_SHOPS = ['Bambu Store', 'Amazon', 'Filament Unger', '3DJake'];
const DEMO_PRINT_NAMES = ['Vereinsschild', 'Halter Spülmaschinenkorb', 'Kabelclip', 'Schneeflocke', 'Kalibrierwürfel', 'Pflanztopf', 'Werkzeughalter', 'Handyständer'];
const DEMO_PRINT_COUNT = 24;
const DEMO_EXPENSES = [['Ersatzteile', 'Hotend 0,4 mm (Beispiel)', 39.99], ['Zubehör', 'PEI-Platte texturiert (Beispiel)', 34.9],
  ['Verbrauchsmaterial', 'Isopropanol 1 l (Beispiel)', 8.49], ['Verbrauchsmaterial', 'Trockenmittel 1 kg (Beispiel)', 12.99]];
// Sample printers: without address and access code, never connected (lib/printers/sample-printer.js). Name, model, price
const DEMO_PRINTERS = [['Bambu X1C (Beispiel)', 'X1C', 1199], ['Bambu A1 mini (Beispiel)', 'A1M', 249], ['Prusa MK4 (Beispiel)', 'MK4', 799]];
/** Connection per model of the sample printers. @type {Record<string, string>} */
const DEMO_IFACES = { X1C: 'bambu', A1M: 'bambu', MK4: 'prusalink' };
// Print wishes: title, material, color, quantity
const DEMO_WISHES = [['Handyhalter fürs Auto (Beispiel)', 'PETG', 'Schwarz', 1], ['Namensschilder für den Verein (Beispiel)', 'PLA', 'Blau', 12],
  ['Ersatzknopf Backofen (Beispiel)', 'ASA', 'Weiß', 2]];
const DEMO_PARTS = [['Einschmelzmutter M3 (Beispiel)', 40, 50], ['Magnet 6×2 mm (Beispiel)', 120, 40]];
/** Rolls of the list above that lie in the multicolor unit of the first printer (indices of DEMO_SPOOLS). */
const DEMO_LOADED = [0, 1, 3, 4];
/** Queue: file name, hours, grams, filament type, color. @type {[string, number, number, string, string][]} */
const DEMO_QUEUE = [['Kabelclips Schreibtisch (Beispiel).gcode', 2, 34, 'PLA', '#000000'], ['Gießkanne Aufsatz (Beispiel).gcode', 3, 58, 'PETG', '#1f4fa3']];
/** A sample project is due in this many days; the sample costs lie this far back and apart */
const DUE_IN = 6, EXPENSE_FIRST = 150, EXPENSE_STEP = 30;
/** Days the overdue sample invoice lies back, and days it gave to pay */
const OVERDUE_BACK = 40;
const PAY_DAYS = 14;
/** Agreed prices of the sample projects with an invoice */
const PRICE = { club: 89, family: 15, delivered: 42 };
/** The finished sample job: started and ended this many hours ago */
const JOB_START = 3, JOB_END = 1;
/** Pieces on the shelf and the ones taken out again */
const PRODUCT_STOCK = 10, PRODUCT_OUT = 2;

/**
 * Date a few days ago.
 * @param {number} back days back (negative = in the future)
 * @returns {string} YYYY-MM-DD (UTC)
 */
const day = (back) => new Date(Date.now() - back * DAY_MS).toISOString().slice(0, 10);
/** Entry i of a list, in rotation. @param {any[]} list @param {number} i @returns {any} */
const pick = (list, i) => list[i % list.length];

/**
 * @typedef {(method: string, path: string, body?: any) => Promise<any>} DemoApi
 * Call of the own interface during the import; returns the response body or null (errors are collected).
 */

/**
 * What the seed needs.
 * @typedef {object} SeedContext
 * @property {DemoApi} api
 * @property {import('./types.js').Db} db
 * @property {(table: string, ids: unknown[]) => void} remember note rows as sample data right away (the rest is found afterwards)
 * @property {(buf: Buffer, name: string, opts: { projectId?: number|null }) => unknown} queueFile put a file into the queue
 * @property {() => void} syncPrinters
 * @property {'personal'|'friends'|'selling'} kind usage type, set by seedSample
 * @property {(key: string) => boolean} on is a feature on after the settings were made?
 */

/**
 * Sample sender details, only when the user has entered none; „Kleinunternehmer“ only while the tax question is open (p14c M2).
 * @param {Record<string, any>} settings current settings
 * @returns {Record<string, string>}
 */
function demoSender(settings) {
  const sender = OWN_SENDER.some((k) => settings[k]) ? {} : { ...DEMO_BUSINESS };
  return vatAnswered(settings) ? sender : { ...sender, biz_small: '1' };
}

/**
 * Switch on the features the samples need (never one the user has set) and, for sellers, a sample sender; returns usage type and features.
 * @param {DemoApi} api
 * @returns {Promise<Pick<SeedContext, 'kind'|'on'>>}
 */
async function seedSettings(api) {
  const settings = (await api('GET', 'settings')) || {};
  // nobody asked yet: show everything, so that every part can be tried; otherwise what the chosen usage type uses
  const kind = settings.usage_type ? usageKindOut(settings) : 'selling', levels = ['personal', 'friends', 'selling'];
  const wanted = levels.slice(0, levels.indexOf(kind) + 1).flatMap((k) => DEMO_FEATURES[k]);
  // isOn answers the preset too: only what the user never chose themselves gets switched on
  const ui = wanted.filter((k) => !isChosen(settings, k)).reduce(uiWithFeature, settings.ui || {});
  await api('PUT', 'settings', { ui, ...(kind === 'selling' ? demoSender(settings) : {}) });
  return { kind, on: (key) => isOn({ ui }, key) };
}

/** Create storage locations (shelf with two boxes, cellar with drying box). @param {DemoApi} api @returns {Promise<void>} */
async function seedLocations(api) {
  /** One place. */
  const addLocation = async (/** @type {string} */ name, /** @type {number|null} */ parent_id = null, is_dry = false) => api('POST', 'locations', { name, parent_id, is_dry });
  const regal = await addLocation('Regal (Beispiel)');
  await addLocation('Box 1 (PLA)', regal && regal.id); await addLocation('Box 2 (PETG)', regal && regal.id);
  const cellar = await addLocation('Keller (Beispiel)');
  await addLocation('Trockenbox', cellar && cellar.id, true);
}

/**
 * Create spool i of the sample list (copy-te copy, purchase date staggered).
 * @param {DemoApi} api
 * @param {number} i
 * @param {number} copy
 * @returns {Promise<any>}
 */
function seedSpool(api, i, copy) {
  const [manufacturer, material, color, color_hex, price] = DEMO_SPOOLS[i];
  return api('POST', 'spools', { manufacturer, material, color, color_hex, price, weight_g: DEFAULT_SPOOL_G,
    purchase_date: day(DEMO_HISTORY_DAYS - i * 9 - copy), shop: pick(DEMO_SHOPS, i),
    location: pick(DEMO_LOCATIONS, i + copy), notes: 'Beispiel' });
}

/**
 * Create spools; every fourth type twice, so there are several identical spools too.
 * @param {DemoApi} api
 * @returns {Promise<any[]>} created spools, with `sort` = index in DEMO_SPOOLS
 */
async function seedSpools(api) {
  const spools = [];
  for (let i = 0; i < DEMO_SPOOLS.length; i++) {
    const copies = i % 4 === 0 ? 2 : 1;
    for (let copy = 0; copy < copies; copy++) spools.push({ ...(await seedSpool(api, i, copy)), sort: i });
  }
  return spools.filter((s) => s.id);
}

/**
 * Create the three sample printers and note them at once: from then on they are never connected.
 * @param {SeedContext} ctx
 * @returns {Promise<any[]>} created printers
 */
async function seedPrinters({ api, remember, syncPrinters }) {
  const printers = [];
  for (const [name, model, price] of DEMO_PRINTERS) {
    const printer = await api('POST', 'printers', { name, price, purchase_date: day(DEMO_HISTORY_DAYS) });
    if (!printer?.id) continue;
    remember('printers', [printer.id]);
    // the table route knows no model: it is part of the connection data
    await api('PUT', 'printer/config', { id: printer.id, iface: DEMO_IFACES[model], model });
    printers.push(printer);
  }
  syncPrinters();
  return printers;
}

/** A multicolor unit on the first sample printer with four rolls in it. @param {SeedContext} ctx @param {any} printer @param {any[]} spools */
async function seedUnit({ api, remember }, printer, spools) {
  const unit = printer && await api('POST', 'ams_units', { name: 'AMS (Beispiel)', type: 'AMS 2 Pro', slots: 4, printer_id: printer.id });
  if (!unit?.id) return;
  remember('ams_units', [unit.id]);
  for (const [n, sort] of DEMO_LOADED.entries()) {
    const spool = spools.find((s) => s.sort === sort);
    if (spool) await api('POST', 'ams/load', { unit_id: unit.id, slot: n + 1, spool_id: spool.id });
  }
}

/** Create a project, then set its details. @param {DemoApi} api @param {string} name @param {any} [extra] @returns {Promise<any>} */
async function addProject(api, name, extra) {
  const project = await api('POST', 'projects', { name });
  if (project?.id && extra) await api('PUT', `projects/${project.id}`, { name, ...extra });
  return project;
}

/**
 * Create the projects in different states; customers only for sellers.
 * @param {SeedContext} ctx
 * @returns {Promise<any[]>} created projects
 */
async function seedProjects({ api, kind }) {
  const selling = kind === 'selling';
  const club = selling ? await api('POST', 'customers', { name: 'Musterverein e. V. (Beispiel)', email: 'vorstand@example.org', street: 'Vereinsweg 2',
    zip: '12345', city: 'Musterstadt', notes: 'Beispiel', customer_type: 'club' }) : null;
  const family = selling ? await api('POST', 'customers', { name: 'Familie Beispiel', street: 'Am Muster 7', zip: '12345', city: 'Musterstadt',
    email: 'familie@example.org' }) : null;
  const list = [
    await addProject(api, 'Vereinsschilder (Beispiel)', { stage: 'printing', due_date: day(-DUE_IN), ...(selling ? { customer_id: club?.id, price_agreed: PRICE.club } : {}) }),
    await addProject(api, 'Ersatzteile Spülmaschine (Beispiel)', { stage: 'finished', ...(selling ? { customer_id: family?.id, price_agreed: PRICE.family } : {}) }),
    await addProject(api, 'Weihnachtsdeko (Beispiel)', { stage: 'request' }),
  ];
  if (selling) list.push(await addProject(api, 'Pokalsockel (Beispiel)', { stage: 'delivered', customer_id: club?.id, price_agreed: PRICE.delivered }));
  return list.filter((p) => p?.id);
}

/**
 * Prints spread over half a year; weight, duration and failed prints follow a fixed pattern (repeatable, looks random).
 * @param {DemoApi} api
 * @param {any[]} spools sample spools
 * @param {any[]} projects sample projects
 * @param {any[]} printers sample printers
 * @returns {Promise<any[]>} created prints
 */
async function seedPrints(api, spools, projects, printers) {
  const made = [];
  for (let k = 0; k < DEMO_PRINT_COUNT && spools.length; k++) {
    const date = day(DEMO_HISTORY_DAYS - k * 7);
    const owned = spools.filter((s) => s.purchase_date <= date); // no roll is opened before it was bought
    const spool = owned[(k * 5) % owned.length];
    const grams = 12 + ((k * 37) % 140), failed = k % 9 === 4;
    const print = await api('POST', 'prints', { printer_id: printers.length ? pick(printers, k).id : null, name: `${pick(DEMO_PRINT_NAMES, k)} (Beispiel)`,
      date, duration_s: 1800 + ((k * 1373) % 14000), items: [{ spool_id: spool.id, grams }],
      result: failed ? 'failed' : 'good', fail_reason: failed ? pick(['Ablösung vom Bett', 'Spaghetti'], k) : undefined,
      project_id: k % 3 === 0 && projects.length ? projects[k % projects.length].id : null, notes: 'Beispiel' });
    if (print?.id) made.push(print);
  }
  return made;
}

/** The finished print on the first sample printer: with it the app proposes the next one. @param {SeedContext} ctx @param {any} printer @param {any[]} prints */
function seedJob({ db, remember }, printer, prints) {
  const print = prints[0]; // the first sample print ran on the first sample printer
  if (!print || !printer) return;
  /** A moment some hours back. */
  const ago = (/** @type {number} */ hours) => new Date(Date.now() - hours * HOUR_MS).toISOString();
  const { lastInsertRowid } = db.prepare(`INSERT INTO printer_jobs (task_key, name, state, percent, started_at, ended_at, print_id, printer_id)
    VALUES (?, ?, 'FINISH', 100, ?, ?, ?, ?)`).run(`sample:${printer.id}`, 'Kabelclip (Beispiel)', ago(JOB_START), ago(JOB_END), print.id, printer.id);
  remember('printer_jobs', [lastInsertRowid]);
}

/** Two sliced files in the queue; their filament lies in the sample printer. @param {SeedContext} ctx @param {any[]} projects */
function seedQueue({ queueFile }, projects) {
  for (const [n, [name, hours, grams, type, color]] of DEMO_QUEUE.entries()) {
    const gcode = `; generated by PrusaSlicer\n; estimated printing time (normal mode) = ${hours}h 5m 0s\n; filament used [g] = ${grams}\n`
      + `; filament_type = ${type}\n; filament_colour = ${color}\nG28\n`;
    queueFile(Buffer.from(gcode), name, { projectId: n ? null : projects[0]?.id ?? null });
  }
}

/**
 * Three invoices for the sample projects: open, overdue with a reminder, paid. Their numbers come from the own sample range.
 * @param {SeedContext} ctx
 * @param {any[]} projects the sample projects with a price
 */
async function seedInvoices({ api, db, remember }, projects) {
  remember('projects', projects.map((p) => p.id)); // the documents must be marked as samples from the start
  const [open, late, paid] = [projects[0], projects[1], projects[3]];
  if (open) await api('POST', `invoices/project/${open.id}`, {});
  const overdue = late && await api('POST', `invoices/project/${late.id}`, {});
  if (overdue?.id) {
    backdate(db, overdue.id, day(OVERDUE_BACK), day(OVERDUE_BACK - PAY_DAYS));
    await api('POST', `invoices/${overdue.id}/reminder`, { level: 1, fee: 0 });
  }
  const done = paid && await api('POST', `invoices/project/${paid.id}`, {});
  if (done?.id) await api('POST', `invoices/${done.id}/payment`, { amount: done.total, method: 'Überweisung' });
}

/** A sample invoice lies back. @param {import('./types.js').Db} db @param {number} id @param {string} date @param {string} due */
function backdate(db, id, date, due) {
  db.prepare(`UPDATE invoices SET date = ?1, due_date = ?2, data = json_set(data, '$.date', ?1, '$.service_date', ?1, '$.due_date', ?2) WHERE id = ?3`)
    .run(date, due, id);
}

/** Finished parts in stock, some taken out again. @param {SeedContext} ctx */
async function seedProduct({ api, on, kind }) {
  if (!on('product_stock')) return;
  const made = await api('POST', 'products', { name: 'Schlüsselanhänger (Beispiel)', note: 'Beispiel', variants: [{ name: 'Blau', color_hex: '#1f4fa3' }] });
  const list = made?.id ? await api('GET', 'products') : null;
  const variant = list?.products.find((/** @type {{ id: number }} */ p) => p.id === made.id)?.variants[0];
  if (!variant) return;
  await api('POST', `products/${made.id}/moves`, { variant_id: variant.id, kind: 'opening', qty: PRODUCT_STOCK, unit_cost: 0.4 });
  await api('POST', `products/${made.id}/moves`, { variant_id: variant.id, kind: kind === 'selling' ? 'sold' : 'own_use', qty: PRODUCT_OUT });
}

/** Wishes (for friends and sellers), costs, small parts and shopping list. @param {SeedContext} ctx */
async function seedExtras({ api, kind, on }) {
  if (kind !== 'personal' && on('wishes')) {
    for (const [title, material, color, qty] of DEMO_WISHES) await api('POST', 'wishes', { title, material, color, qty, note: 'Beispiel' });
  }
  for (let i = 0; i < DEMO_EXPENSES.length; i++) {
    const [category, description, price] = DEMO_EXPENSES[i];
    await api('POST', 'expenses', { date: day(EXPENSE_FIRST - i * EXPENSE_STEP), category, description, price, notes: 'Beispiel' });
  }
  for (const [name, stock, min] of DEMO_PARTS) await api('POST', 'parts', { name, unit: 'Stk', stock, min, category: 'Beispiel' });
  await api('POST', 'shopping', { kind: 'spool', manufacturer: 'Bambu Lab', material: 'PLA Basic', color: 'Schwarz', qty: 2, target_price: 16.99, wish: false });
  await api('POST', 'shopping', { kind: 'spool', manufacturer: 'Polymaker', material: 'PolyLite ASA', color: 'Weiß', qty: 1, target_price: 24.99, wish: true });
}

/**
 * Create all sample data.
 * @param {Omit<SeedContext, 'kind'|'on'>} base
 * @returns {Promise<{ spools: number, prints: number, projects: number, printers: number }>}
 */
export async function seedSample(base) {
  const { api } = base;
  const ctx = { ...base, ...(await seedSettings(api)) };
  await seedLocations(api);
  const spools = await seedSpools(api);
  const printers = await seedPrinters(ctx);
  await seedUnit(ctx, printers[0], spools);
  const projects = await seedProjects(ctx);
  const prints = await seedPrints(api, spools, projects, printers);
  seedJob(ctx, printers[0], prints);
  if (ctx.on('queue')) seedQueue(ctx, projects);
  if (ctx.kind === 'selling' && ctx.on('invoicing')) await seedInvoices(ctx, projects);
  await seedProduct(ctx);
  await seedExtras(ctx);
  return { spools: spools.length, prints: prints.length, projects: projects.length, printers: printers.length };
}
