// Images of the newer functions of the manual (step-*.jpg): spool history, stock filters, batch start, operator view, layer preview,
// rights per area, passkeys, subpoints of the function list, shop import, month review, prints without grams. Run by
// tools/guide-images.mjs as the last group: the data and switches added here change no earlier image. Only invented sample data.
// `node tools/guide-images.mjs step-` makes only the step images.
import crypto from 'node:crypto';
import path from 'node:path';
import { step } from './guide-images-steps.mjs';
import { showpiece } from '../tests/layer-files.mjs';
import { SHOPIFY } from '../tests/shop-orders-files.mjs';
import { zipBuild } from '../tests/zip-build.mjs';

const MS_PER_DAY = 86400000;
const DATE_CHARS = 10;
/** Date some days back, as the app stores it. @param {number} back days @returns {string} */
const day = (back) => new Date(Date.now() - back * MS_PER_DAY).toISOString().slice(0, DATE_CHARS);

/** Switches the images of this group need. */
const FEATURES = ['queue', 'batch_start', 'operator_view', 'tablet', 'qr', 'layer_preview', 'shop_orders', 'projects', 'customers', 'bambu_send',
  'live_control', 'month_review', 'year_review', 'empty_forecast'];
/** A third printer, so that "Mehrere starten" has two idle ones: the H2C prints and has two nozzles. */
const SERIES_A1 = '03900A000000003';
/** Compartments of its AMS: [material, name, color code, remaining %, manufacturer, color name] */
const A1_TRAYS = [['PLA', 'PLA Matte', 'D3C5A0', 81, 'Bambu Lab', 'Desert Tan'], ['PLA', 'PLA Basic', '0A2989', 64, 'Bambu Lab', 'Dunkelblau']];
/** Sample prints of the queue: [name, material, color code, grams, print time in minutes, printer model]; each fits one idle printer */
const QUEUE = [['Blumentopf klein', 'PETG', '8A8D8F', 86, 195, 'P1S'], ['Stiftehalter', 'PLA', 'D3C5A0', 54, 128, 'A1']];
/** Spool of the history image and its bookings: [days ago, grams, name] */
const HISTORY_SPOOL = { manufacturer: 'Polymaker', material: 'PolyTerra PLA', color: 'Sapphire Blue', color_hex: '#1f4e9c', price: 19.99,
  status: 'opened', notes: 'Beispiel' };
const HISTORY_WEIGHT_G = 1000;
const OLD_BOOKINGS = [[52, 46, 'Kabelclips 10er'], [44, 118, 'Vogelhaus Boden'], [37, 62, 'Namensschild'], [29, 95, 'Kapselhalter']];
const NEW_BOOKINGS = [[21, 38, 'Haken 4er'], [13, 134, 'Blumentopf'], [6, 71, 'Stiftehalter'], [2, 55, 'Kabelclips 10er']];
const BOOKINGS = [...OLD_BOOKINGS, ...NEW_BOOKINGS];
/** Prints the app could not book: [name, days ago] */
const NO_GRAMS = [['Ersatzknopf Herd', 1], ['Halter Gartenschlauch', 3]];
/** Sample passkeys of the account: [name, added days ago] */
const PASSKEYS = [['Handy (Beispiel)', 40], ['Laptop (Beispiel)', 12]];
const BOOKING_HOUR_S = 3600;
const LAYERS = 60;
const SECONDS_PER_MINUTE = 60;
/** Height of the phone image of the operator view in CSS pixels */
const OPERATOR_HEIGHT = 900;
/** What the third printer reports: layers of the finished print, nozzle and bed temperature, percent */
const DONE = { percent: 100, layers: 90, nozzle: 31, bed: 28 };
/** The export of the tests, without the line that only tries a formula as an item name */
const SHOP_FILE = SHOPIFY.replace('"=HYPERLINK(""x"")"', 'Untersetzer');

/** Report of the third printer: idle after a finished print, AMS with two spools. @param {(list: any[]) => any[]} trays @returns {object} */
const reportA1 = (trays) => ({ print: { gcode_state: 'FINISH', mc_percent: DONE.percent, mc_remaining_time: 0, layer_num: DONE.layers, total_layer_num: DONE.layers,
  subtask_name: 'Haken 4er', gcode_file: 'Haken 4er.3mf', print_error: 0, hms: [], nozzle_temper: DONE.nozzle, nozzle_target_temper: 0, bed_temper: DONE.bed,
  bed_target_temper: 0, nozzle_diameter: '0.4', ams: { ams_exist_bits: '1', tray_now: '255', ams: [{ id: '0', humidity: '3', humidity_raw: '24',
    temp: '23.0', tray: trays(A1_TRAYS) }] } } });

/** A sliced 3MF with one filament. @param {any[]} row of QUEUE */
function slicedFile([, type, hex, grams, min, model]) {
  const info = `<config><plate><metadata key="index" value="1"/><metadata key="prediction" value="${min * SECONDS_PER_MINUTE}"/><metadata key="weight" value="${grams}"/>`
    + `<metadata key="printer_model_id" value="${model}"/><filament id="1" type="${type}" color="#${hex}" used_g="${grams}"/></plate></config>`;
  return zipBuild([['Metadata/slice_info.config', info], ['Metadata/plate_1.gcode', showpiece(LAYERS)]]);
}

/**
 * The third printer with its spools.
 * @param {Record<string, any>} h helpers of guide-images.mjs
 * @returns {Promise<number>} printer id
 */
async function seedThirdPrinter({ api, reports, trays, fillCompartments, pause }) {
  reports[SERIES_A1] = () => reportA1(trays);
  const printer = await api('POST', 'printers', { name: 'A1 Büro' });
  await api('PUT', 'printer/config', { id: printer.id, enabled: true, iface: 'bambu', ip: '127.0.0.1', serial: SERIES_A1, code: 'example', model: 'A1' });
  await pause(); // the app creates the AMS from the first reports
  const unit = ((await api('GET', 'ams')) || []).find((u) => u.printer_id === printer.id);
  if (unit) await fillCompartments(unit, A1_TRAYS);
  return printer.id;
}
/** The repair of the P1S is done: a printer reported defective takes no start. @param {(...a: any[]) => Promise<any>} api @returns {Promise<void>} */
async function closeRepairs(api) {
  for (const r of (await api('GET', 'repairs')).items || []) await api('PUT', `repairs/${r.id}`, { status: 'ok' });
}
/** A spool with a history of bookings, and prints without grams. @param {Record<string, any>} h @returns {Promise<number>} spool id */
async function seedHistory({ api, dataDir }) {
  const spool = await api('POST', 'spools', { ...HISTORY_SPOOL, weight_g: HISTORY_WEIGHT_G, purchase_date: day(BOOKINGS[0][0] + 1) });
  await api('PUT', `spools/${spool.id}`, { remaining_g: HISTORY_WEIGHT_G }); // a known rest: otherwise the chart stays empty
  for (const [back, grams, name] of BOOKINGS) {
    await api('POST', 'prints', { name, date: day(back), duration_s: BOOKING_HOUR_S, items: [{ spool_id: spool.id, grams }] });
  }
  for (const [name, back] of NO_GRAMS) await api('POST', 'prints', { name, date: day(back), duration_s: BOOKING_HOUR_S, items: [] });
  await backdateRest(dataDir, spool.id);
  return spool.id;
}
/** The entry „rest is 1000 g“ belongs before the first booking, not to today. @param {string} dataDir @param {number} id spool */
async function backdateRest(dataDir, id) {
  const { DatabaseSync } = await import('node:sqlite');
  const db = new DatabaseSync(path.join(dataDir, 'layerholm.db'));
  db.prepare('UPDATE usage_log SET date = ? WHERE spool_id = ? AND print_id IS NULL').run(day(BOOKINGS[0][0] + 1), id);
  db.close();
}
/** Two sliced files at the top of the queue, one for each idle printer. @param {Record<string, any>} h @returns {Promise<void>} */
async function seedQueueFiles({ api, upload }) {
  for (const row of QUEUE) {
    const added = await upload(`planned/upload?name=${encodeURIComponent(`${row[0]}.gcode.3mf`)}`, slicedFile(row));
    for (const id of added?.ids || []) await api('PUT', `planned/${id}`, { priority: 2 });
  }
}
/**
 * Invented passkeys in the database: a real one needs a device with a fingerprint reader.
 * @param {string} dataDir
 * @returns {Promise<void>}
 */
async function seedPasskeys(dataDir) {
  const { DatabaseSync } = await import('node:sqlite');
  const db = new DatabaseSync(path.join(dataDir, 'layerholm.db'));
  const user = db.prepare("SELECT id, pass FROM users WHERE name = 'Alex'").get();
  const mark = crypto.createHash('sha256').update(String(user?.pass)).digest('base64url');
  const add = db.prepare('INSERT INTO passkeys (user_id, credential_id, public_key, alg, sign_count, name, rp_id, created_at, pass_mark)'
    + " VALUES (?, ?, 'sample', -7, 0, ?, 'localhost', ?, ?)");
  for (const [name, back] of PASSKEYS) add.run(Number(user?.id), `sample-${back}`, String(name), `${day(Number(back))}T09:00:00.000Z`, mark);
  db.close();
}
/** Switch functions on. @param {(...a: any[]) => Promise<any>} api @param {string[]} keys @returns {Promise<void>} */
export async function switchOn(api, keys) {
  const st = await api('GET', 'settings');
  const features = { ...(st.ui?.features || {}), ...Object.fromEntries(keys.map((key) => [key, true])) };
  await api('PUT', 'settings', { ui: { ...(st.ui || {}), features } });
}
/**
 * Switches and data of this group.
 * @param {Record<string, any>} h helpers of guide-images.mjs: api, upload, dataDir, reports, trays, fillCompartments, pause
 * @returns {Promise<{ spool: number }>}
 */
export async function seedFeatureData(h) {
  await switchOn(h.api, FEATURES);
  await seedThirdPrinter(h);
  await closeRepairs(h.api);
  const spool = await seedHistory(h);
  await seedQueueFiles(h);
  await seedPasskeys(h.dataDir);
  return { spool };
}

/** Pauses in ms: after a click that only redraws, one that loads. */
const REDRAW = 600;
const LOAD = 2000;
const TABLET_MS = 3500;
/** Script: mark the element as #shot, the excerpt of the image; report it if missing. @param {string} find expression @param {string} what */
const mark = (find, what) => `{ const e = ${find}; if (e) e.id = 'shot';
  else (window.__missing ||= []).push(${JSON.stringify(what)}); }`;
/** Stock, spool card and history. @param {Record<string, any>} h helpers @returns {any[]} */
function stockShots({ pause }) {
  return [
    step('stock-filters', '/#stock', { clipD: '#view', size: '1400/815',
      js: `${pause(LOAD)} const more = document.querySelector('#f-more'); if (more) more.open = true; else (window.__missing ||= []).push('Mehr Filter');
        document.querySelector('[data-sf="st:opened"], [data-sflt]')?.click(); ${pause(REDRAW)} const m = document.querySelector('#f-more'); if (m) m.open = true;` }),
    step('spool-history', (I) => `/#spool?id=${I.features.spool}`, { clipD: '#modal', keepModal: true, size: '1300/900', js: pause(LOAD) }),
    step('nograms', '/#printer?t=history&f=nograms', { clipD: '#view', size: '1100/660', js: pause(LOAD) }),
  ];
}
/** Queue: batch start, operator view, layer preview. @param {Record<string, any>} h helpers @returns {any[]} */
function queueShots({ pause }) {
  return [
    step('batch-start', '/#printer?t=queue', { clipD: '#modal', keepModal: true, size: '1300',
      js: `${pause(LOAD)} document.querySelector('[data-batch-open]')?.click(); ${pause(LOAD)}
        if (!document.querySelector('[data-batch-printer]')) (window.__missing ||= []).push('batch window');` }),
    step('operator', (I) => `/#tablet?p=${I.p1s.id}`, { dev: ['mob'], jsD: '', mh: OPERATOR_HEIGHT, wait: TABLET_MS }),
    step('layers', '/#printer?t=queue', { clipD: '#layers-win', keepModal: true, size: '900',
      js: `${pause(LOAD)} document.querySelector('[data-layers]')?.click(); ${pause(LOAD)}
        const r = document.querySelector('#layers-range'); if (r) { r.value = '${LAYERS / 2}'; r.dispatchEvent(new Event('input', { bubbles: true })); }
        else (window.__missing ||= []).push('layer slider'); ${pause(LOAD)}` }),
  ];
}
/** Accounts, function list, shop import, month review. @param {Record<string, any>} h helpers @returns {any[]} */
function pageShots({ pause }) {
  const node = `document.querySelector('[data-fnode="wishes"]')`;
  return [
    step('rights', '/#settings?g=account', { clipD: '#modal', keepModal: true, size: '1400',
      js: `${pause(LOAD)} [...document.querySelectorAll('[data-uedit2]')][1]?.click(); ${pause(LOAD)}
        const d = document.querySelector('#modal #usr-rights'); if (d) d.open = true; else (window.__missing ||= []).push('rights of an account');
        for (const n of ['right_buying', 'right_prices']) { const s = document.querySelector('#modal [name=' + n + ']'); if (s) s.value = 'no'; }` }),
    step('passkeys', '/#settings?g=account', { localName: true, clipD: '#acc-passkeys', size: '2200', js: `${pause(LOAD)}
      for (let d = document.querySelector('#acc-passkeys')?.closest('details'); d; d = d.parentElement.closest('details')) d.open = true; ${pause(LOAD)}` }),
    step('subpoints', '/#settings?g=features', { clipD: '#shot', size: '2400/760',
      js: `${pause(LOAD)} const grp = ${node}?.closest('details'); if (grp) grp.open = true; ${node}?.querySelector('.feat-more')?.click(); ${pause(REDRAW)}
        ${mark(node, 'subpoints of the wishes')}` }),
    step('shop-orders', '/#shop-orders', { clipD: '#view', size: '1500/900',
      js: `${pause(LOAD)} const f = document.querySelector('#shimp-file'); if (f) { const t = new DataTransfer();
          t.items.add(new File([${JSON.stringify(SHOP_FILE)}], 'bestellungen-beispiel.csv')); f.files = t.files; f.dispatchEvent(new Event('change', { bubbles: true })); }
        else (window.__missing ||= []).push('file field of the shop import'); ${pause(LOAD)}` }),
    step('month-review', '/#monthreview', { clipD: '#view', size: '1600/1150', js: pause(LOAD) }),
  ];
}
/**
 * All images of this group.
 * @param {Record<string, any>} h helpers of guide-images.mjs: pause (script), api
 * @returns {any[]}
 */
export function featureShots(h) {
  return [...stockShots(h), ...queueShots(h), ...pageShots(h)];
}
