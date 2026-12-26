// Sample data to try things out, and to tidy up again.
// - Import: creates invented spools, prints, projects, customers, costs, small parts and shopping lists through the normal interface
//   (same checks as in the app). No printer connection, no messages, nothing leaves the system.
//   The app remembers which rows were created (table demo_rows), and also which settings changed.
// - Remove: deletes exactly these rows (and entries that only hang on them) and resets the settings,
//   unless you changed them yourself since. Your own entries stay.
// - Reset everything: deletes all data; accounts stay, settings optionally. The app creates a backup first.
//   Optionally factory state: accounts, printers and settings too. Setup then starts from scratch.
import { DEFAULT_SPOOL_G, errorText, plural, round2 } from '../util/util.js';
import { settingRawSet, settingDelete } from './setting-save.js';
import { MS_PER_DAY as DAY_MS } from '../util/time-units.js';
import { keyOutDatabase } from './package-info.js';
import { ownTestInvoices } from '../billing/test-data.js';
import { vatAnswered } from '../billing/invoice-basics.js';
import { stampTrash } from '../db/sample-marks.js';
import { cutText } from '../../shared/cut-text.js';

// never counted: accounts, sessions, settings, log, the own bookkeeping
const NEVER = new Set(['users', 'sessions', 'settings', 'demo_rows', 'demo_meta', 'app_log']);
// Reset everything with `Einstellungen behalten` (keep settings): devices and setup stay (printers with access, AMS, plates,
// maintenance plan, library folder, sensors, invoice logo, power meter reading)
const SETUP = new Set(['maint_tasks', 'loc_sensors', 'invoice_logos']);
// always stays: the devices themselves and the library (their files lie on the disk anyway)
const HARDWARE = new Set(['printers', 'plates', 'ams_units', 'lib_sources', 'models', 'power_meter']);
// Number ranges that reset everything never lowers (autoincrement of these tables and the counters in the settings)
const NUMBER_RANGE_TABLES = ['customers', 'invoices', 'payments', 'dunnings', 'wishes'];
/** stays on reset everything and `Beispieldaten entfernen` (remove sample data) always (only the factory state starts anew) */
const ASSIGNED_NUMBERS = 'invoice_numbers_issued';
const COUNTER_SETTINGS = "key LIKE 'invoice_seq_%' OR key = 'customer_seq' OR key = 'installation_id'";
// Tables the background writes to (printer polling, sensors, notifications, power measurement …): rows that
// arise there by chance during the import are not sample data and must not be removed along with it
const BACKGROUND = new Set([...HARDWARE, 'alert_state', 'printer_jobs', 'power_log', 'notify_queue', 'job_events', 'scale_log',
  'humidity_log', 'api_keys', 'webhooks', 'trash', 'ai_jobs', 'label_prints', 'printfile_archived', 'power_log_rev',
  // the sample data issues no invoice: one that appears during the import is a person's (lib/db/sample-marks.js)
  'invoices', 'payments', 'dunnings']);
// Column → table it points to (for entries that hang on removed rows)
const REF = { printer_id: 'printers', spool_id: 'spools', print_id: 'prints', project_id: 'projects', customer_id: 'customers', invoice_id: 'invoices',
  group_id: 'shop_groups', location_id: 'locations', part_id: 'parts', parent_id: 'locations' };
/** Error texts of single calls during the import are shortened to this length */
const FAIL_TEXT_MAX = 120;

// ---------- Sample data ----------
/** The sample data reaches back this many days (about half a year) */
const DEMO_HISTORY_DAYS = 170;
// switch on harmless features only (nothing that controls printers or sends messages)
const DEMO_FEATURES = ['board', 'customers', 'invoicing', 'per_person', 'yearly_list', 'wishes'];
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
// Dummy printers: without address and access code, the app connects to no device. Name, model, price
const DEMO_PRINTERS = [['Bambu X1C (Beispiel)', 'X1C', 1199], ['Bambu A1 mini (Beispiel)', 'A1M', 249], ['Prusa MK4 (Beispiel)', 'MK4', 799]];
/** Connection per model of the dummy printers. @type {Record<string, string>} */
const DEMO_IFACES = { X1C: 'bambu', A1M: 'bambu', MK4: 'prusalink' };
// Print wishes: title, material, color, quantity
const DEMO_WISHES = [['Handyhalter fürs Auto (Beispiel)', 'PETG', 'Schwarz', 1], ['Namensschilder für den Verein (Beispiel)', 'PLA', 'Blau', 12],
  ['Ersatzknopf Backofen (Beispiel)', 'ASA', 'Weiß', 2]];
const DEMO_PARTS = [['Einschmelzmutter M3 (Beispiel)', 40, 50], ['Magnet 6×2 mm (Beispiel)', 120, 40]];

/**
 * Date a few days ago.
 * @param {number} back days back (negative = in the future)
 * @returns {string} YYYY-MM-DD (UTC)
 */
const day = (back) => { const d = new Date(Date.now() - back * DAY_MS); return d.toISOString().slice(0, 10); };
/** Entry i of a list, in rotation. @param {any[]} list @param {number} i @returns {any} */
const pick = (list, i) => list[i % list.length];

/**
 * @typedef {(method: string, path: string, body?: any) => Promise<any>} DemoApi
 * Call of the own interface during the import; returns the response body or null (errors are collected).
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

/** Enter company details and harmless features; never overwrite own details. @param {DemoApi} api @returns {Promise<void>} */
async function seedSettings(api) {
  const settings = (await api('GET', 'settings')) || {};
  const ui = settings.ui || {};
  const businessFields = demoSender(settings);
  const newFeatures = Object.fromEntries(DEMO_FEATURES.filter((k) => !(ui.features && k in ui.features)).map((k) => [k, true]));
  await api('PUT', 'settings', { ui: { ...ui, features: { ...(ui.features || {}), ...newFeatures } }, ...businessFields });
}

/**
 * Create three dummy printers (without connection).
 * @param {DemoApi} api
 * @returns {Promise<any[]>} created printers
 */
async function seedPrinters(api) {
  const printers = [];
  for (const [name, model, price] of DEMO_PRINTERS) {
    const printer = await api('POST', 'printers', { name, price, purchase_date: day(DEMO_HISTORY_DAYS), notes: 'Beispiel, Attrappe ohne Verbindung' });
    // the table route knows no model: it is part of the connection data
    if (printer && printer.id) await api('PUT', 'printer/config', { id: printer.id, iface: DEMO_IFACES[model], model });
    printers.push(printer);
  }
  return printers.filter((p) => p && p.id);
}
/** Create print wishes (in the app only, without guest gateway). @param {DemoApi} api @returns {Promise<void>} */
async function seedWishes(api) {
  for (const [title, material, color, qty] of DEMO_WISHES) await api('POST', 'wishes', { title, material, color, qty, note: 'Beispiel' });
}

/** Create storage locations (shelf with two boxes, cellar with drying box). @param {DemoApi} api @returns {Promise<void>} */
async function seedLocations(api) {
  const addLocation = async (name, parent_id = null, is_dry = false) => api('POST', 'locations', { name, parent_id, is_dry });
  const regal = await addLocation('Regal (Beispiel)');
  await addLocation('Box 1 (PLA)', regal && regal.id); await addLocation('Box 2 (PETG)', regal && regal.id);
  const cellar = await addLocation('Keller (Beispiel)');
  await addLocation('Trockenbox', cellar && cellar.id, true);
}

/**
 * Create spools; every fourth type twice, so there are several identical spools too.
 * @param {DemoApi} api
 * @returns {Promise<any[]>} created spools
 */
async function seedSpools(api) {
  const spools = [];
  for (let i = 0; i < DEMO_SPOOLS.length; i++) {
    const copies = i % 4 === 0 ? 2 : 1;
    for (let copy = 0; copy < copies; copy++) spools.push(await seedSpool(api, i, copy));
  }
  return spools.filter((s) => s && s.id);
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
 * Create two customers and three projects in different states.
 * @param {DemoApi} api
 * @returns {Promise<any[]>} created projects
 */
async function seedProjects(api) {
  const club = await api('POST', 'customers', { name: 'Musterverein e. V. (Beispiel)', email: 'vorstand@example.org', street: 'Vereinsweg 2',
    zip: '12345', city: 'Musterstadt', notes: 'Beispiel', customer_type: 'club' });
  const family = await api('POST', 'customers', { name: 'Familie Beispiel', street: 'Am Muster 7', zip: '12345', city: 'Musterstadt',
    email: 'familie@example.org' });
  /** Create a project, then set customer, state, price, deadline. @param {string} name @param {any} extra @returns {Promise<any>} */
  const addProject = async (name, extra) => {
    const project = await api('POST', 'projects', { name });
    if (project && project.id && extra) await api('PUT', `projects/${project.id}`, { name, ...extra });
    return project;
  };
  return [
    await addProject('Vereinsschilder (Beispiel)', { customer_id: club && club.id, stage: 'printing', price_agreed: 89, due_date: day(-6) }),
    await addProject('Ersatzteile Spülmaschine (Beispiel)', { customer_id: family && family.id, stage: 'finished', price_agreed: 15 }),
    await addProject('Weihnachtsdeko (Beispiel)', { stage: 'request' }),
  ].filter(Boolean);
}

/**
 * Prints spread over half a year; weight, duration and failed prints follow a fixed pattern (repeatable, looks random).
 * @param {DemoApi} api
 * @param {any[]} spools sample spools
 * @param {any[]} projects sample projects
 * @param {any[]} printers dummy printers
 * @returns {Promise<number>} created prints
 */
async function seedPrints(api, spools, projects, printers) {
  let count = 0;
  for (let k = 0; k < DEMO_PRINT_COUNT && spools.length; k++) {
    const spool = spools[(k * 5) % spools.length];
    const grams = 12 + ((k * 37) % 140), failed = k % 9 === 4;
    const printer = printers.length ? pick(printers, k) : null;
    const print = await api('POST', 'prints', { printer_id: printer && printer.id, name: `${pick(DEMO_PRINT_NAMES, k)} (Beispiel)`, date: day(DEMO_HISTORY_DAYS - k * 7),
      duration_s: 1800 + ((k * 1373) % 14000),
      items: [{ spool_id: spool.id, grams }], result: failed ? 'failed' : 'good', fail_reason: failed ? pick(['Ablösung vom Bett', 'Spaghetti'], k) : undefined,
      project_id: k % 3 === 0 && projects.length ? projects[k % projects.length].id : null, notes: 'Beispiel' });
    if (print && print.id) count++;
  }
  return count;
}

/** Create costs, small parts and shopping lists. @param {DemoApi} api @returns {Promise<void>} */
async function seedExtras(api) {
  await seedWishes(api);
  for (let i = 0; i < DEMO_EXPENSES.length; i++) {
    const [category, description, price] = DEMO_EXPENSES[i];
    await api('POST', 'expenses', { date: day(150 - i * 30), category, description, price, notes: 'Beispiel' });
  }
  for (const [name, stock, min] of DEMO_PARTS) await api('POST', 'parts', { name, unit: 'Stk', stock, min, category: 'Beispiel' });
  await api('POST', 'shopping', { kind: 'spool', manufacturer: 'Bambu Lab', material: 'PLA Basic', color: 'Schwarz', qty: 2, target_price: 16.99, wish: false });
  await api('POST', 'shopping', { kind: 'spool', manufacturer: 'Polymaker', material: 'PolyLite ASA', color: 'Weiß', qty: 1, target_price: 24.99, wish: true });
}

/**
 * Remove sample data. Helpers: remembered rows per table, delete rows together with references, reset settings,
 * feature switches and invoice counters. Creates nothing (no tables, no timers).
 * @param {object} deps
 * @param {import('./types.js').Db} deps.db Database
 * @param {<T>(fn: () => T) => T} deps.transaction Run a function in a transaction
 * @param {() => string[]} deps.tables own tables (without NEVER)
 * @param {(table: string) => boolean} deps.has is there the table?
 * @returns {{ removeRows: (byTable: Record<string, any[]>) => number, demoRowsByTable: (rows: any[]) => Record<string, any[]>,
 *   revertSettings: Function, revertFeatureSwitches: Function, resetInvoiceCounters: (current: Record<string, string>) => void }}
 */
function createDemoRemove({ db, transaction, tables, has }) {
  /**
   * References to removed rows: required field → delete the entry (e.g. usage of a sample spool), otherwise clear the field.
   * @param {Record<string, any[]>} byTable removed rowids per table
   * @returns {number} additionally deleted rows
   */
  function clearReferences(byTable) {
    let removed = 0;
    for (const table of tables()) {
      for (const col of db.prepare(`PRAGMA table_info("${table}")`).all()) removed += clearColumnReferences(table, col, byTable);
    }
    return removed;
  }
  /**
   * One column: delete references to removed rows (required field) or clear them.
   * @param {string} table
   * @param {any} col column from PRAGMA table_info
   * @param {Record<string, any[]>} byTable
   * @returns {number} deleted rows
   */
  function clearColumnReferences(table, col, byTable) {
    const target = REF[col.name];
    if (!target || !byTable[target] || !byTable[target].length) return 0;
    // a table does not point to itself, except storage locations (`liegt in`)
    if (col.name === 'parent_id' ? table !== 'locations' : target === table) return 0;
    const ids = byTable[target];
    const placeholders = ids.map(() => '?').join(',');
    if (col.notnull) return Number(db.prepare(`DELETE FROM "${table}" WHERE "${col.name}" IN (${placeholders})`).run(...ids).changes);
    db.prepare(`UPDATE "${table}" SET "${col.name}" = NULL WHERE "${col.name}" IN (${placeholders})`).run(...ids);
    return 0;
  }

  /**
   * Own prints with a sample roll keep only the share of their own rolls: the position goes, grams and costs follow.
   * The failure markup keeps its old percentage, the other costs stay as booked.
   * @param {number[]} spoolIds removed sample rolls
   * @returns {void}
   */
  function dropSampleShares(spoolIds) {
    if (!spoolIds.length || !has('print_items')) return;
    const marks = spoolIds.map(() => '?').join(',');
    const shares = db.prepare(`SELECT print_id, SUM(grams) AS g, SUM(cost) AS c FROM print_items WHERE spool_id IN (${marks}) GROUP BY print_id`).all(...spoolIds);
    db.prepare(`DELETE FROM print_items WHERE spool_id IN (${marks})`).run(...spoolIds);
    for (const share of shares) lessMaterial(share);
  }
  /** Take removed grams and material cost off one print. @param {any} share print_id, g, c @returns {void} */
  function lessMaterial({ print_id: id, g, c }) {
    const p = db.prepare('SELECT grams, cost_material, cost_markup, cost_total FROM prints WHERE id = ?').get(id);
    if (!p) return;
    const before = p.cost_total - p.cost_markup, after = Math.max(0, before - c);
    const markup = before > 0 ? round2((p.cost_markup * after) / before) : 0;
    db.prepare('UPDATE prints SET grams = ?, cost_material = ?, cost_markup = ?, cost_total = ? WHERE id = ?').run(round2(Math.max(0, p.grams - g)),
      round2(Math.max(0, p.cost_material - c)), markup, round2(after + markup), id);
  }

  /**
   * Delete remembered rows and everything that hangs on them.
   * @param {Record<string, any[]>} byTable
   * @returns {number} deleted rows
   */
  function removeRows(byTable) {
    db.exec('PRAGMA foreign_keys = OFF');
    try {
      return transaction(() => {
        let removed = 0;
        for (const [table, ids] of Object.entries(byTable)) {
          if (!has(table)) continue;
          const deleteRow = db.prepare(`DELETE FROM "${table}" WHERE rowid = ?`);
          for (const id of ids) removed += Number(deleteRow.run(id).changes);
        }
        dropSampleShares(byTable.spools || []); // after the sample prints are gone: only own prints are left
        return removed + clearReferences(byTable);
      });
    } finally { db.exec('PRAGMA foreign_keys = ON'); }
  }

  /**
   * Remembered rows per table. Invoices for sample projects (issued while trying things out) belong to them (decision 01.12.),
   * but their numbers stay blocked (invoice_numbers_issued, lib/billing/invoice.js). An invoice to a sample customer without a
   * sample project is real, however (the customer kept being used): it stays, and the customer with it.
   * @param {any[]} rows Rows of the memory list (tbl, rid)
   * @returns {Record<string, any[]>}
   */
  function demoRowsByTable(rows) {
    const byTable = /** @type {Record<string, any[]>} */ ({});
    for (const r of rows) (byTable[r.tbl] ||= []).push(r.rid);
    if (!has('invoices')) return byTable;
    const projectIds = new Set(byTable.projects || []);
    const invoices = db.prepare('SELECT id, project_id, customer_id FROM invoices').all();
    const demoInvoices = new Set([...(byTable.invoices || []), ...invoices.filter((i) => projectIds.has(i.project_id)).map((i) => i.id)]);
    const customersStillBilled = new Set(invoices.filter((i) => !demoInvoices.has(i.id)).map((i) => i.customer_id));
    byTable.invoices = [...demoInvoices];
    if (byTable.customers) byTable.customers = byTable.customers.filter((id) => !customersStillBilled.has(id));
    return byTable;
  }

  /**
   * Reset settings if they are still as the sample data set them.
   * @param {Record<string, { before: string|null, after: string|null }>} changedSettings
   * @param {Record<string, string>} current
   * @returns {number} reset
   */
  function revertSettings(changedSettings, current) {
    let reverted = 0;
    for (const [k, v] of Object.entries(changedSettings)) {
      if (current[k] !== (v.after ?? undefined)) continue;
      if (v.before === null) settingDelete(db, k);
      else db.prepare('UPDATE settings SET value = ? WHERE key = ?').run(v.before, k);
      reverted++;
    }
    return reverted;
  }

  /**
   * Features that the sample data switched on, back to their initial state. If the setting `ui`
   * has changed since, only these switches (otherwise revertSettings has already reset `ui` as a whole).
   * @param {{ before: string|null, after: string|null }|undefined} ui remembered change of `ui`
   * @param {Record<string, string>} current
   * @returns {void}
   */
  function revertFeatureSwitches(ui, current) {
    if (!ui || current.ui === ui.after) return;
    try {
      const before = JSON.parse(ui.before || '{}'), after = JSON.parse(ui.after || '{}'), now = JSON.parse(current.ui || '{}');
      const beforeFeatures = before.features || {}, afterFeatures = after.features || {}, nowFeatures = now.features || {};
      const switchedOnByDemo = Object.keys(afterFeatures).filter((k) => !(k in beforeFeatures) && nowFeatures[k] === afterFeatures[k]);
      for (const k of switchedOnByDemo) delete nowFeatures[k];
      db.prepare("UPDATE settings SET value = ? WHERE key = 'ui'").run(JSON.stringify({ ...now, features: nowFeatures }));
    } catch { /* setting `ui` unreadable: better change nothing */ }
  }

  /**
   * Invoice numbers: counters per year stay at the state before removal, never back, even if undoing the
   * settings would have deleted them. A number is thus never issued twice (decision 01.12., F8-1).
   * @param {Record<string, string>} current settings before undoing
   * @returns {void}
   */
  function resetInvoiceCounters(current) {
    for (const k of Object.keys(current).filter((x) => /^invoice_seq_\d{4}$/.test(x))) {
      settingRawSet(db, k, current[k]);
    }
  }

  return { removeRows, demoRowsByTable, revertSettings, revertFeatureSwitches, resetInvoiceCounters };
}

/**
 * Settings are deleted too (factory state or `Einstellungen behalten` off): that would silently drop the backup encryption as well, and the next
 * packages would be in plain text. Only after explicit confirmation (audit run 10 D2, a2bd2-4).
 * @param {import('./types.js').Db} db
 * @param {import('./types.js').HttpErrorClass} HttpError
 * @param {boolean} factory factory state
 * @param {any} body form data (keep_settings, encryption_off)
 * @returns {boolean} factory
 */
function encryptionNotStill(db, HttpError, factory, body) {
  if (!(factory || body.keep_settings === false) || body.encryption_off === true || !keyOutDatabase(db)) return factory;
  throw new HttpError(409, 'Die Verschlüsselung der Sicherungen ist eingeschaltet. Wenn die Einstellungen mitgelöscht werden, wird sie ausgeschaltet. '
    + 'Danach entstehen alle Sicherungen unverschlüsselt (Kundendaten und Passwort-Hashes im Klartext). Setze zum Weitermachen den Haken '
    + '„Verschlüsselung der Sicherungen ausschalten“ oder wähle „Einstellungen behalten“.');
}
/**
 * May data be imported? No, if sample data already exists; with own entries only after explicit confirmation (body.mixed).
 * @param {{ active: boolean, own: Record<string, number> }} state State of the sample data
 * @param {{ mixed?: boolean }} body form data
 * @param {import('./types.js').HttpErrorClass} HttpError
 * @returns {void}
 */
function seedGuard(state, body, HttpError) {
  if (state.active) throw new HttpError(409, 'Beispieldaten sind schon eingespielt. Entferne sie zuerst');
  const own = Object.values(state.own).reduce((a, n) => a + n, 0);
  if (own && body.mixed !== true) {
    throw Object.assign(new HttpError(409, `Du hast schon ${plural(own, '1 eigenen Eintrag', `${own} eigene Einträge`)}. `
      + 'Die Beispiele würden sich dazwischen mischen. Bestätige das, wenn du es trotzdem willst'), { reason: 'own_entries' });
  }
}
/**
 * Remember dummy printers individually (the table belongs to the background tables, maxIds does not see it).
 * @param {import("./types.js").Db} db
 * @param {number[]} ids
 * @returns {void}
 */
function rememberPrinters(db, ids) {
  for (const id of ids) db.prepare('INSERT OR IGNORE INTO demo_rows (tbl, rid) VALUES (?, ?)').run('printers', id);
}
/**
 * Badge marks set while the sample data was there and not earned with own entries (the badges page marks those again).
 * @param {any} db
 * @param {string} [since] time the sample data came in
 */
function dropSampleBadgeMarks(db, since) {
  db.prepare("DELETE FROM alert_state WHERE key LIKE 'badge:%' AND value >= ? AND value NOT LIKE '% own'").run(since || '');
}
/**
 * Sample rows still there. Remembered rows that are gone meanwhile („Richtig starten“ deletes the sample customers) do not count.
 * @param {import('./types.js').Db} db
 * @param {(table: string) => boolean} has is there the table?
 * @returns {number}
 */
function existingDemoRows(db, has) {
  const tables = db.prepare('SELECT DISTINCT tbl FROM demo_rows').all().map((r) => String(r.tbl)).filter(has);
  return tables.reduce((n, tbl) => n + Number(db.prepare(`SELECT COUNT(*) AS n FROM "${tbl}" WHERE rowid IN (SELECT rid FROM demo_rows WHERE tbl = ?)`).get(tbl)?.n), 0);
}
/**
 * Import and remove sample data, and reset everything.
 * @param {object} deps
 * @param {import('./types.js').Db} deps.db
 * @param {import('./types.js').HttpErrorClass} deps.HttpError
 * @param {Function} deps.send
 * @param {Function} deps.readBody
 * @param {<T>(fn: () => T) => T} deps.transaction
 * @param {(me: any, method: string, path: string, body?: any) => Promise<any>} deps.call internal call of the own interface (as the signed-in user)
 * @param {(userId: number, password: string) => Promise<boolean>} deps.checkPassword
 * @param {() => Promise<any>} deps.makeBackup
 * @param {() => void} [deps.afterReset] after the reset (e.g. empty caches)
 * @returns {Record<string, Function>} Routes and helpers (see the return at the end)
 */
export function createDemo({ db, HttpError, send, readBody, transaction, call, checkPassword, makeBackup, afterReset }) {
  db.exec(`CREATE TABLE IF NOT EXISTS demo_rows (tbl TEXT NOT NULL, rid INTEGER NOT NULL, PRIMARY KEY (tbl, rid));
    CREATE TABLE IF NOT EXISTS demo_meta (key TEXT PRIMARY KEY, value TEXT)`);
  /** All own tables (without NEVER, plain names only). @returns {string[]} table names */
  const tables = () => db.prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%'").all().map((r) => r.name)
    .filter((t) => !NEVER.has(t) && /^\w+$/.test(t));
  /** Highest rowid per table (without background tables), to detect new rows. @returns {Record<string, number>} */
  const maxIds = () => Object.fromEntries(tables().filter((t) => !BACKGROUND.has(t))
    .map((t) => [t, Number(db.prepare(`SELECT COALESCE(MAX(rowid), 0) AS m FROM "${t}"`).get().m)]));
  /** All settings raw (key → JSON text). @returns {Record<string, string>} */
  const settingsMap = () => Object.fromEntries(db.prepare('SELECT key, value FROM settings').all().map((r) => [r.key, r.value]));
  /** Read a remembered value from demo_meta. @type {(key: string) => any} */
  const meta = (key) => {
    const row = db.prepare('SELECT value FROM demo_meta WHERE key = ?').get(key);
    try { return row ? JSON.parse(row.value) : null; } catch { return null; }
  };
  /** Remember a value in demo_meta. @type {(key: string, value: any) => any} */
  const setMeta = (key, value) => db.prepare('INSERT INTO demo_meta (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value')
    .run(key, JSON.stringify(value));
  /** Count the rows of a table. @type {(table: string) => number} */
  const count = (table) => Number(db.prepare(`SELECT COUNT(*) AS n FROM "${table}"`).get().n);
  /** Is there the table? @type {(table: string) => boolean} */
  const has = (table) => tables().includes(table);
  let busy = false;

  /** State: sample data imported? How many own entries are there? @returns {object} status for the UI */
  function status() {
    const info = meta('info');
    const demoRowCount = Number(db.prepare('SELECT COUNT(*) AS n FROM demo_rows').get()?.n), rows = existingDemoRows(db, has);
  /** Own (not sample) rows of a table. @type {(table: string) => number} */
    const own = (table) => (has(table) ? Number(db.prepare(`SELECT COUNT(*) AS n FROM "${table}"
      WHERE rowid NOT IN (SELECT rid FROM demo_rows WHERE tbl = ?)`).get(table).n) : 0);
    return { active: demoRowCount > 0, at: info && info.at, rows,
      own: { spools: own('spools'), prints: own('prints'), projects: own('projects'), customers: own('customers'), wishes: own('wishes') },
      own_invoices: own('invoices') - ownTestInvoices(db), encryption: !!keyOutDatabase(db), demo_invoices: has('invoices') ? count('invoices') - own('invoices') : 0 };
  }

  // ---------- Restore ----------
  /**
   * Create sample data through the own interface; errors of single calls are collected, not aborted.
   * @param {any} me
   * @returns {Promise<object>}
   */
  async function seed(me) {
    const fails = [];
    /**
     * Calls the own interface for the sample data (with the admin's rights).
     * @type {DemoApi}
     */
    const api = async (method, path, body) => {
      const result = await call(me, method, path, body);
      if (result.status < 400) return result.body;
      fails.push(`${method} ${path}: ${result.status} ${cutText(String(result.body && result.body.error || ''), FAIL_TEXT_MAX)}`);
      return null;
    };
    await seedSettings(api); await seedLocations(api);
    const spools = await seedSpools(api);
    const printers = await seedPrinters(api);
    const projects = await seedProjects(api);
    const prints = await seedPrints(api, spools, projects, printers);
    await seedExtras(api);
    return { spools: spools.length, prints, projects: projects.length, printers: printers.length, fails, printerIds: printers.map((p) => p.id) };
  }

  /**
   * Remember newly created rows and changed settings (for `Entfernen`).
   * @param {any} me
   * @param {Record<string, number>} before
   * @param {Record<string, number>} after highest rowid per table before/after
   * @param {Record<string, string>} setBefore
   * @param {Record<string, string>} setAfter settings before/after
   * @returns {void}
   */
  function recordDemoRows(me, before, after, setBefore, setAfter) {
    const insert = db.prepare('INSERT OR IGNORE INTO demo_rows (tbl, rid) VALUES (?, ?)');
    for (const [table, maxId] of Object.entries(after)) {
      if (maxId <= (before[table] || 0)) continue;
      for (const row of db.prepare(`SELECT rowid AS r FROM "${table}" WHERE rowid > ?`).all(before[table] || 0)) insert.run(table, row.r);
    }
    const changed = {};
    for (const k of new Set([...Object.keys(setBefore), ...Object.keys(setAfter)])) {
      if (setBefore[k] !== setAfter[k]) changed[k] = { before: setBefore[k] ?? null, after: setAfter[k] ?? null };
    }
    setMeta('info', { at: new Date().toISOString(), by: me.name, settings: changed });
  }

  /** Import and record what is created (only once at a time, only if none exist yet). @param {any} me @returns {Promise<object>} */
  async function seedTracked(me, body = {}) {
    if (busy) throw new HttpError(409, 'Läuft schon');
    seedGuard(status(), body, HttpError);
    busy = true;
    const before = maxIds(), setBefore = settingsMap();
    try {
      const { printerIds, ...result } = await seed(me);
      const after = maxIds(), setAfter = settingsMap();
      transaction(() => { recordDemoRows(me, before, after, setBefore, setAfter); rememberPrinters(db, printerIds); });
      return { ok: true, ...result, rows: status().rows };
    } finally { busy = false; }
  }

  // ---------- Remove (helpers in createDemoRemove) ----------
  const { removeRows, demoRowsByTable, revertSettings, revertFeatureSwitches, resetInvoiceCounters } = createDemoRemove({ db, transaction, tables, has });

  /** Remove exactly the imported sample data again. @returns {{ ok: boolean, removed: number, settings_reverted: number }} */
  function remove() {
    if (busy) throw new HttpError(409, 'Läuft gerade');
    const rows = db.prepare('SELECT tbl, rid FROM demo_rows').all();
    if (!rows.length) throw new HttpError(400, 'Es sind keine Beispieldaten eingespielt');
    const byTable = demoRowsByTable(rows);
    const info = meta('info') || {};
    stampTrash(db); const removed = removeRows(byTable); // an entry in the trash stays sample data when it comes back
    const current = settingsMap();
    let reverted = 0;
    transaction(() => {
      reverted = revertSettings(info.settings || {}, current);
      revertFeatureSwitches(info.settings && info.settings.ui, current);
      resetInvoiceCounters(current); dropSampleBadgeMarks(db, info.at);
      db.exec('DELETE FROM demo_rows; DELETE FROM demo_meta');
    });
    return { ok: true, removed, settings_reverted: reverted };
  }

  // ---------- Reset everything ----------
  /**
   * Check the reset-everything request: password, confirmation word, tick for own invoices and accounts.
   * @param {any} me
   * @param {any} body form data
   * @returns {boolean} true = factory state (also delete accounts)
   */
  function checkResetRequest(me, body) {
    if (busy) throw new HttpError(409, 'Läuft gerade');
    if (String(body.confirm || '').trim().toUpperCase() !== 'ZURÜCKSETZEN') throw new HttpError(400, 'Zur Bestätigung ZURÜCKSETZEN eintippen');
    const state = status();
    // real invoices: retention duty (usually 8 years), only with an explicit tick
    if (state.own_invoices && !body.delete_invoices) {
      throw new HttpError(409, `Es gibt ${state.own_invoices} eigene Rechnung(en). Rechnungen musst du in der Regel 8 Jahre aufbewahren. `
        + 'Setze zum Löschen den Haken „Rechnungen auch löschen“ (die Sicherung vorher enthält sie).');
    }
    // factory state: accounts, printers and all settings gone too, then setup starts over
    const factory = !!body.delete_accounts;
    if (factory && String(body.confirm_accounts || '').trim().toUpperCase() !== 'KONTEN LÖSCHEN') {
      throw new HttpError(400, 'Zum Löschen der Konten zusätzlich KONTEN LÖSCHEN eintippen');
    }
    return encryptionNotStill(db, HttpError, factory, body);
  }

  /**
   * Empty tables (call within a transaction).
   * @param {boolean} factory factory state: also accounts, devices, settings
   * @param {boolean} keepSettings keep settings and setup
   * @returns {void}
   */
  function wipeData(factory, keepSettings) {
    for (const t of tables()) if (factory || (!HARDWARE.has(t) && t !== ASSIGNED_NUMBERS && !(keepSettings && SETUP.has(t)))) db.exec(`DELETE FROM "${t}"`);
    if (factory) {
      db.exec('DELETE FROM sessions; DELETE FROM users; DELETE FROM settings');
      // access from outside off: otherwise someone could create the new admin account on the way
      db.prepare("INSERT INTO settings (key, value) VALUES ('external_access', ?)").run(JSON.stringify({ enabled: false }));
    } else if (!keepSettings) db.exec(`DELETE FROM settings WHERE key <> 'external_access' AND NOT (${COUNTER_SETTINGS})`);
    // Reset number counters, except accounts, log, devices and the number ranges of customers, invoices and wishes:
    // invoice numbers must never be issued twice, and the delete list recognizes customers/wishes by their number (audit run 7, F7-2).
    // The factory state starts completely anew (new installation ID, old entries of the delete list no longer apply).
    const keptSequences = ['users', 'sessions', 'app_log', ...HARDWARE, ...NUMBER_RANGE_TABLES].map((t) => `'${t}'`).join(', ');
    try {
      db.exec(factory ? "DELETE FROM sqlite_sequence WHERE name <> 'app_log'" : `DELETE FROM sqlite_sequence WHERE name NOT IN (${keptSequences})`);
    } catch { /* without counter table */ }
    db.exec('DELETE FROM demo_rows; DELETE FROM demo_meta');
  }

  /**
   * Delete all data (backup first).
   * @param {any} me
   * @param {any} body password, confirm, keep_settings, delete_invoices, delete_accounts, confirm_accounts
   * @returns {Promise<object>} result
   */
  async function resetAll(me, body) {
    if (!await checkPassword(me.id, body.password)) throw new HttpError(403, 'Passwort stimmt nicht'); // scrypt waits; from here until busy = true there is no pause
    const factory = checkResetRequest(me, body);
    busy = true;
    try {
      const backup = await makeBackup();
      const keepSettings = !factory && body.keep_settings !== false;
      db.exec('PRAGMA foreign_keys = OFF');
      try {
        transaction(() => wipeData(factory, keepSettings));
      } finally { db.exec('PRAGMA foreign_keys = ON'); }
      try { afterReset && afterReset(); } catch (e) { console.error('Nach dem Zurücksetzen:', errorText(e)); }
      if (factory) console.log(`Werkszustand: alle Daten und Konten gelöscht (durch „${me.name}“, Sicherung ${backup})`);
      return { ok: true, backup, keep_settings: keepSettings, factory };
    } finally { busy = false; }
  }

  /**
   * Routes /api/demo/… (admin only).
   * @param {any} req
   * @param {any} res
   * @param {string[]} parts path parts
   * @param {any} me
   * @returns {Promise<boolean>} handled?
   */
  async function handle(req, res, parts, me) {
    if (parts[0] !== 'demo') return false;
    if (!me || me.role !== 'admin') throw new HttpError(403, 'Nur für Admins');
    const method = req.method, action = parts[1] || '';
    if (!action && method === 'GET') { send(res, 200, status()); return true; }
    if (action === 'seed' && method === 'POST') { send(res, 200, await seedTracked(me, await readBody(req))); return true; }
    if (action === 'remove' && method === 'POST') { send(res, 200, remove()); return true; }
    if (action === 'reset' && method === 'POST') { send(res, 200, await resetAll(me, await readBody(req))); return true; }
    throw new HttpError(404, 'Unbekannt');
  }
  return { handle, status };
}
