// Forms send only what was changed (since 24.12.2026), so every PUT route that accepts a part of a record has to keep the rest.
// For each route: change every field ALONE, read all fields again - the changed one is new, all others stay (p16h high 1 and its class).
import crypto from 'node:crypto';
import { ok, startServer, client, setFeatures, tempDir } from './helpers.mjs';

const app = await startServer(), call = client(app.H);
/** The body of a request that has to succeed. @param {string} method @param {string} route @param {any} [sent] @returns {Promise<any>} */
const must = async (method, route, sent) => {
  const { status, body } = await call(method, route, sent);
  if (status < 400) return body;
  throw new Error(`${method} ${route}: ${status} ${JSON.stringify(body)}`);
};

/**
 * Change one field after the other and compare the whole record.
 * @param {string} label route in words
 * @param {() => Promise<Record<string, any>>} read all fields of the record
 * @param {(body: Record<string, any>) => Promise<any>} send PUT with exactly this body
 * @param {Record<string, any>} changes field -> new value, or [value sent, fields expected to differ afterwards]
 */
async function eachAlone(label, read, send, changes) {
  for (const [field, change] of Object.entries(changes)) {
    const [value, expected] = Array.isArray(change) && change[1] && typeof change[1] === 'object' ? change : [change, { [field]: change }];
    const before = await read();
    try { await send({ [field]: value }); } catch (e) { ok(false, `${label}: ${field} allein: ${e.message}`); continue; }
    const after = await read(), want = { ...before, ...expected };
    const wrong = Object.keys(want).filter((key) => JSON.stringify(after[key]) !== JSON.stringify(want[key]));
    ok(!wrong.length, `${label}: nur ${field} geändert${wrong.map((k) => ` | ${k}: ${JSON.stringify(after[k])} statt ${JSON.stringify(want[k])}`).join('')}`);
  }
}
/** Only these fields of an object. @param {Record<string, any>} row @param {string[]} keys */
const pick = (row, keys) => Object.fromEntries(keys.map((key) => [key, row?.[key]]));
/** One part of the test; a failure is reported and the next one runs. @param {string} title @param {() => Promise<void>} run */
async function part(title, run) {
  try { await run(); } catch (e) { ok(false, `${title}: ${e.message}`); }
}

/** A record of one of the plain tables. @param {string} table @param {Record<string, any>} start @param {Record<string, any>} changes */
async function table(table, start, changes) {
  const { id } = await must('POST', table, start);
  const keys = [...new Set([...Object.keys(start), ...Object.keys(changes)])];
  /** The record as the app lists it. */
  const read = async () => {
    const answer = await must('GET', table);
    return pick((answer.items || answer).find((x) => x.id === id), keys);
  };
  await eachAlone(table, read, (body) => must('PUT', `${table}/${id}`, body), changes);
  return id;
}

/** Parts 1 of the run: records with their own PUT route. */
async function prints() {
  const spool = await must('POST', 'spools', { manufacturer: 'T', material: 'PLA', color: 'Rot', weight_g: 1000, price: 20 });
  const { id } = await must('POST', 'prints', { name: 'Teile', date: '2026-01-05', duration_s: 3600, result: 'partial', fail_reason: 'Warping',
    parts_ok: 1, parts_total: 4, items: [{ spool_id: spool.id, grams: 100 }] });
  const keys = ['name', 'date', 'duration_s', 'success', 'flawed', 'waste_pct', 'parts_ok', 'parts_total', 'fail_reason', 'notes', 'person', 'sale', 'rating', 'grams'];
  /** The stored print. */
  const read = async () => pick((await must('GET', `prints?id=${id}`))[0], keys);
  /** PUT of the print. */
  const send = (body) => must('PUT', `prints/${id}`, body);
  await eachAlone('Druck, teilweise gut', read, send, {
    parts_ok: [3, { parts_ok: 3, waste_pct: 25 }], parts_total: [5, { parts_total: 5, waste_pct: 40 }], fail_reason: 'Haftung', notes: 'Notiz',
    name: 'Neu', date: '2026-01-06', duration_s: 7200, person: 'Kim', sale: 1, rating: 4,
  });
  await eachAlone('Druck, Ergebnis allein', read, send, {
    result: ['failed', { waste_pct: 100, parts_ok: null, parts_total: null }],
  });
  await eachAlone('Druck, Grund allein beim Fehldruck', read, send, { fail_reason: 'Stringing' });
  await eachAlone('Druck, ausdrücklich leer', read, send, { fail_reason: ['', { fail_reason: null }] });
  await send({ fail_reason: 'Warping' });
  await eachAlone('Druck, Wechsel auf Gut leert den Grund', read, send, { result: ['good', { success: 1, waste_pct: 0, fail_reason: null }] });
  await send({ result: 'partial', parts_ok: 0, parts_total: 2, fail_reason: 'Warping' });
  await eachAlone('Druck, 0 von 2 gut bleibt teilweise', read, send, { parts_ok: [1, { parts_ok: 1, waste_pct: 50 }] });
  const empty = await call('PUT', `prints/${id}`, { parts_total: '' });
  ok(empty.status === 400, `Druck: ausdrücklich leere Teilezahl bei „Teilweise gut“ wird abgelehnt (${empty.status})`);
}

/** Records of the plain tables, printers and plates. */
async function tables() {
  await table('spools', { manufacturer: 'T', material: 'PETG', color: 'Blau', weight_g: 1000, price: 20, shop: 'Laden', location: 'Regal', notes: 'a', lot: '1' },
    { manufacturer: 'U', material: 'ABS', color: 'Grün', weight_g: 750, price: 25, shop: 'Markt', location: 'Kiste', notes: 'b', lot: '2' });
  await table('hotends', { name: 'H', manufacturer: 'M', nozzle_type: 'Stahl', size: 0.4, price: 10, shop: 'S', location: 'Box', notes: 'a' },
    { name: 'H2', manufacturer: 'N', nozzle_type: 'Messing', size: 0.6, price: 11, shop: 'T', location: 'Fach', notes: 'b' });
  await table('expenses', { date: '2026-01-05', category: 'Zubehör', description: 'Kleber', price: 5, shop: 'S', notes: 'a', order_no: '1' },
    { date: '2026-01-06', category: 'Werkzeug', description: 'Spachtel', price: 6, shop: 'T', notes: 'b', order_no: '2' });
  await table('shop_groups', { name: 'G', prio: 2, notes: 'a' }, { name: 'G2', prio: 4, notes: 'b' });
  await table('shopping', { kind: 'spool', manufacturer: 'M', material: 'PLA', color: 'Rot', qty: 2, price: 20, notes: 'a', prio: 2, url: 'https://a.example/1' },
    { manufacturer: 'N', material: 'PETG', color: 'Blau', qty: 3, price: 21, notes: 'b', prio: 4, url: 'https://a.example/2' });
  await table('locations', { name: 'Ort', is_dry: 1, capacity: 5, only_status: 'new', materials: 'PLA' }, { name: 'Ort 2', is_dry: -1, capacity: 6, materials: 'PETG' });
  await setFeatures(call, { customers: true });
  await table('customers', { name: 'K', email: 'k@example.org', phone: '1', notes: 'a' }, { name: 'K2', email: 'l@example.org', phone: '2', notes: 'b' });
  await table('projects', { name: 'P', notes: 'a', quote_qty: 2, person: 'Kim', due_date: '2026-03-01' },
    { name: 'P2', notes: 'b', quote_qty: 3, person: 'Alex', due_date: '2026-03-02' });
  await table('printers', { name: 'D1', price: 100, lifetime_hours: 4000, power_w: 120, notes: 'a' }, { name: 'D2', price: 200, lifetime_hours: 4500, power_w: 130, notes: 'b' });
}

/** A default plate that moves to another printer stays the only default there. */
async function plates() {
  await setFeatures(call, { plates: true });
  const first = (await must('POST', 'printers', { name: 'Platte A', active: true })).id, second = (await must('POST', 'printers', { name: 'Platte B', active: true })).id;
  const own = (await must('POST', 'plates', { name: 'A', printer_id: first, is_default: 1, type: 'PEI', price: 20, shop: 'S', notes: 'a' })).id;
  const other = (await must('POST', 'plates', { name: 'B', printer_id: second, is_default: 1 })).id;
  /** The first plate, and whether the other one still is a default. */
  const read = async () => {
    const answer = await must('GET', 'plates'), list = answer.items || answer;
    return { ...pick(list.find((x) => x.id === own), ['name', 'type', 'price', 'shop', 'notes', 'printer_id', 'is_default']), other: list.find((x) => x.id === other).is_default };
  };
  await eachAlone('Druckplatte', read, (body) => must('PUT', `plates/${own}`, body),
    { name: 'A2', type: 'Glas', price: 21, shop: 'T', notes: 'b', printer_id: [second, { printer_id: second, other: 0 }] });
}

/** Repairs, maintenance, small parts, accessories, empty spools. */
async function workbench() {
  await setFeatures(call, { small_parts: true, maintenance: true });
  const printer = (await must('GET', 'printers'))[0]?.id || (await must('POST', 'printers', { name: 'W', active: true })).id;
  const bolt = await must('POST', 'parts', { name: 'Schraube', category: 'C', unit: 'Stk', stock: 7, min: 2, location: 'L', price: 0.5, note: 'a', url: 'https://a.example/1' });
  const partKeys = ['name', 'category', 'unit', 'stock', 'min', 'location', 'price', 'note', 'url'];
  await eachAlone('Kleinteil', async () => pick((await must('GET', 'parts')).items.find((x) => x.id === bolt.id), partKeys), (body) => must('PUT', `parts/${bolt.id}`, body),
    { name: 'Mutter', category: 'D', unit: 'g', stock: 9, min: 3, location: 'M', price: 0.6, note: 'b', url: 'https://a.example/2' });

  const task = await must('POST', 'maintenance', { printer_id: printer, title: 'Ölen', every_hours: 100, every_days: 30, notes: 'a', link: 'https://a.example/1',
    part_id: bolt.id, part_qty: 2 });
  const taskKeys = ['title', 'every_hours', 'every_days', 'every_prints', 'notes', 'link', 'part_id', 'part_qty'];
  /** The task in the overview, wherever it is listed. */
  const readTask = async () => pick((await must('GET', 'maintenance')).flatMap((of) => of.tasks).find((x) => x.id === task.id), taskKeys);
  await eachAlone('Wartung', readTask, (body) => must('PUT', `maintenance/${task.id}`, body),
    { title: 'Fetten', every_hours: 200, every_days: 60, every_prints: 5, notes: 'b', link: 'https://a.example/2', part_qty: 3 });

}

/** Empty spools and the stock of the accessories. */
async function reelsAndAccessories() {
  await setFeatures(call, { accessories: true });
  const reels = await must('POST', 'emptyspools', { manufacturer: 'M', name: 'Pappe', size_g: 1000, reusable: 0, location: 'L', count: 4, auto_count: 0, notes: 'a' });
  const reelKeys = ['manufacturer', 'name', 'size_g', 'reusable', 'location', 'count', 'auto_count', 'notes'];
  await eachAlone('Leerspule', async () => pick((await must('GET', 'emptyspools')).items.find((x) => x.id === reels.id), reelKeys),
    (body) => must('PUT', `emptyspools/${reels.id}`, body),
    { manufacturer: 'N', name: 'Kunststoff', size_g: 750, reusable: [true, { reusable: 1 }], location: 'M', count: 5, auto_count: [true, { auto_count: 1 }], notes: 'b' });

  const item = await must('POST', 'accessories', { date: '2026-01-05', category: 'Zubehör', description: 'Düsen', price: 10, pack_qty: 5, location: 'Kasten' });
  const line = item.rows[0].id;
  /** The first stock row. */
  const row = async () => pick((await must('GET', 'accessories')).items.find((x) => x.id === item.id).rows.find((x) => x.id === line),
    ['qty', 'state', 'location', 'printer_id', 'note']);
  await eachAlone('Zubehör-Bestand', row, (body) => must('PUT', `accessories/${item.id}/stock/${line}`, body), { note: 'b', location: 'Schublade', qty: 4 });
}

/** Device data of the receipts, sensors, profile and calibration. */
async function assorted() {
  await setFeatures(call, { purchase_receipts: true, humidity: true, print_plus: true, calibration: true });
  const printer = (await must('POST', 'printers', { name: 'Beleg', active: true })).id;
  await must('PUT', `purchase-receipts/printer/${printer}`, { purchase_date: '2026-01-05', receipt_no: 'R1', shop: 'S', warranty_months: 36, price: 500 });
  const device = ['purchase_date', 'receipt_no', 'shop', 'price', 'total'];
  await eachAlone('Kaufbeleg am Gerät', async () => pick(await must('GET', `purchase-receipts/printer/${printer}`), device),
    (body) => must('PUT', `purchase-receipts/printer/${printer}`, body),
    { receipt_no: 'R2', shop: 'T', purchase_date: '2026-01-06', price: [600, { price: 600, total: 600 }] });

  await must('PUT', 'humidity/sensors', { location: 'Box', entity: 'sensor.box', max_rh: 30 });
  /** The sensor of the location. */
  const sensor = async () => {
    const view = await must('GET', 'humidity');
    return pick((view.sensors || view.items || []).find((x) => x.location === 'Box'), ['location', 'entity', 'max_rh']);
  };
  await eachAlone('Feuchtesensor', sensor, (body) => must('PUT', 'humidity/sensors', { location: 'Box', ...body }), { max_rh: 40, entity: 'sensor.box_2' });

  const profileKeys = ['sort', 'plate', 'nozzle_temp', 'bed_temp', 'notes'];
  /** PUT of the model profile. */
  const profile = (body) => must('PUT', 'printplus/profile', { name: 'Modell', ...body });
  await profile({ sort: 'PLA', plate: 'PEI', nozzle_temp: '210', bed_temp: '60', notes: 'a' });
  await eachAlone('Druckprofil', async () => pick(await profile({}), profileKeys), profile, { sort: 'PETG', plate: 'Glas', nozzle_temp: '230', bed_temp: '70', notes: 'b' });

}

/** Calibration of one spool. */
async function calibration() {
  const spool = (await must('POST', 'spools', { manufacturer: 'Cal', material: 'PLA', color: 'Rot' })).id;
  /** PUT of the calibration of this spool. */
  const calib = (body) => must('PUT', 'calib', { kind: 'spool', spool_id: spool, ...body });
  await calib({ k: 0.02, flow: 0.98, temp: 215, bed: 60, speed: 100, note: 'a' });
  const calibKeys = ['k', 'flow', 'temp', 'bed', 'speed', 'note'];
  /** The stored values. */
  const calibRead = async () => pick((await calib({})).spool[0], calibKeys);
  await eachAlone('Kalibrierung', calibRead, calib, { k: 0.03, flow: 0.99, temp: 220, bed: 65, speed: 90, note: 'b' });
}

/** A wish: the reason of a refusal alone. */
async function wishes() {
  await setFeatures(call, { wishes: true });
  const made = await must('POST', 'wishes', { title: 'Haken', qty: 1 });
  const id = made.id || made.wish?.id;
  await must('PUT', `wishes/${id}`, { status: 'rejected', reason: 'zu groß', answer: 'leider' });
  /** The wish in the list. */
  const read = async () => {
    const answer = await must('GET', 'wishes');
    return pick((answer.items || answer.wishes || answer).find((x) => x.id === id), ['status', 'reject_reason', 'answer']);
  };
  await eachAlone('Druckwunsch', read, (body) => must('PUT', `wishes/${id}`, body), { reason: ['zu klein', { reject_reason: 'zu klein' }], answer: 'doch' });
}

/** Every setting alone, the notification kinds and the separate settings pages. */
async function settings() {
  const keys = ['power_price', 'quote_vat_pct', 'biz_small', 'biz_name', 'biz_iban', 'time_zone'];
  await must('PUT', 'settings', { power_price: 0.3, quote_vat_pct: 19, biz_small: true, biz_name: 'A', biz_iban: '', time_zone: '' });
  /** Fields read for the comparison (read). */
  const read = async () => pick(await must('GET', 'settings'), [...keys, 'vat_zero_chosen']);
  await eachAlone('Einstellungen', read, (body) => must('PUT', 'settings', body), { power_price: 0.4, biz_name: 'B', quote_vat_pct: 0 });

  await must('PUT', 'notify/config', { types: { stock: false, print: false } });
  /** The kinds of notifications. */
  const types = async () => (await must('GET', 'notify/config')).types;
  await eachAlone('Meldungsarten', types, (body) => must('PUT', 'notify/config', { types: body }), { idle: false, stock: true });
}

/** Settings pages with a route of their own. */
async function services() {
  await setFeatures(call, { smoke: true, spoolman: true, homeassistant: true, offsite: true, receipt_archive: true, power: true });
  /** Fields read for the comparison (smoke). */
  const smoke = async () => pick((await must('GET', 'safety/status')).smoke, ['entities', 'states']);
  await must('PUT', 'safety/smoke', { entities: 'binary_sensor.a', states: 'on' });
  await eachAlone('Rauchmelder', smoke, (body) => must('PUT', 'safety/smoke', body), { states: 'on,alarm' });

  await must('PUT', 'spoolmanapi', { enabled: true, allow: '192.168.178.60' });
  await eachAlone('Spoolman-Schnittstelle', async () => pick(await must('GET', 'spoolmanapi'), ['enabled', 'allow']), (body) => must('PUT', 'spoolmanapi', body),
    { allow: [['192.168.178.61'], { allow: ['192.168.178.61'] }], enabled: false });

  await must('PUT', 'homeassistant', { enabled: true, mode: 'mqtt', host: '127.0.0.1', port: 1, tls: true, user: 'u', prefix: 'p', interval: 60 });
  /** Fields read for the comparison (ha). */
  const ha = async () => pick(await must('GET', 'homeassistant'), ['enabled', 'mode', 'host', 'port', 'tls', 'user', 'prefix', 'interval']);
  await eachAlone('Home Assistant', ha, (body) => must('PUT', 'homeassistant', body), { interval: 90, user: 'v', prefix: 'q', port: 2, tls: false, enabled: false });

}

/** Both copy targets and the outlets. */
async function copiesAndOutlets() {
  const folder = tempDir('lh-offsite-');
  await must('PUT', 'offsite', { enabled: true, target: folder, keep: 5 });
  /** Fields read for the comparison (offsite). */
  const offsite = async () => pick(await must('GET', 'offsite'), ['enabled', 'target', 'user', 'keep']);
  await eachAlone('Kopie auf NAS', offsite, (body) => must('PUT', 'offsite', body), { keep: 6, user: 'u', enabled: false });

  await must('PUT', 'receipt-archive', { destination: 'own', target: folder });
  /** Fields read for the comparison (archive). */
  const archive = async () => pick(await must('GET', 'receipt-archive'), ['destination', 'target', 'user']);
  await eachAlone('Belegarchiv', archive, (body) => must('PUT', 'receipt-archive', body), { user: 'u' });

  await must('PUT', 'power/config', { strips: ['127.0.0.1'], map: { '127.0.0.1#0': 'dryer' } });
  /** Fields read for the comparison (power). */
  const power = async () => pick(await must('GET', 'power/config'), ['strips', 'map']);
  await eachAlone('Steckdosen', power, (body) => must('PUT', 'power/config', body), { map: [{ '127.0.0.1#0': 'other' }, { map: { '127.0.0.1#0': 'other' } }] });
  await eachAlone('Steckdosen, nichts geschickt', power, (body) => must('PUT', 'power/config', body), { unused: [1, {}] });
}

try {
  await must('POST', 'auth/setup', { name: 'chef', password: crypto.randomBytes(9).toString('hex') });
  const parts = { prints, tables, plates, workbench, reelsAndAccessories, assorted, calibration, wishes, settings, services, copiesAndOutlets };
  for (const [title, run] of Object.entries(parts)) await part(title, run);
} finally { await app.stop(); }
