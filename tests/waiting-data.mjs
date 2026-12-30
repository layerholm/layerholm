// Shared set-up of the two tests of „Wartet auf dich“ (waiting-list-test.mjs, waiting-list-edge-test.mjs): a server with an MQTT stub instead of
// a printer, and one made-up case per source. All data is invented; nothing leaves 127.0.0.1.
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { startServer, client, setFeatures, waitUntil, invoiceSetup } from './helpers.mjs';
import { mqttStub, stubEnter, spoolCreate } from './mqtt-stub.mjs';

const ALL_ON = { waiting_list: true, printing: true, ams_import: true, maintenance: true, wishes: true, shopping: true, lent: true, humidity: true,
  dunning: true, overview: true, api_keys: true };
const PUT_SETTING = 'INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value';

/**
 * Start stub and server, sign up the owner, switch everything on.
 * @param {string} series serial number of the stub printer
 * @param {string} password of the owner
 */
export async function waitingBench(series, password) {
  const state = { gcode: 'IDLE' };
  /** Report: printer state and an empty AMS. */
  const message = () => ({ print: { gcode_state: state.gcode, ams: { ams: [{ id: '0', humidity: '4', tray: [{ id: '0' }, { id: '1' }, { id: '2' }, { id: '3' }] }] } } });
  const stub = await mqttStub(series, message);
  const server = await startServer({ env: { BAMBU_PLAIN: String(stub.port), RFID_SYNC_MS: '500', AMS_OUT_MS: '500' } });
  const api = client(server.H);
  const unit = await stubEnter(api, series, password, waitUntil);
  await setFeatures(api, ALL_ON);
  const db = new DatabaseSync(path.join(server.data, 'layerholm.db'));
  /** Run SQL on the server's database. @param {string} text @param {...any} values */
  const sql = (text, ...values) => db.prepare(text).run(...values);
  /** Id of the row a query finds. @param {string} text @returns {any} */
  const idOf = (text, ...values) => db.prepare(text).get(...values).id;
  /** Entries of the list that lead to an address starting like this. @param {string} start @param {string} [who] @returns {Promise<any[]>} */
  const entries = async (start, who) => (await api('GET', 'waiting', undefined, who)).body.items.filter((x) => x.link.startsWith(start));
  return { state, stub, server, api, unit, db, sql, idOf, entries, printerId: idOf('SELECT id FROM printers ORDER BY id DESC LIMIT 1') };
}
/** @typedef {Awaited<ReturnType<typeof waitingBench>>} Bench */

/** A spool the app has in slot 2 while the printer reports the slot empty. @param {Bench} b */
export async function slotCase(b) {
  const spool = await spoolCreate(b.api, { manufacturer: 'Sunlu' });
  await b.api('POST', 'ams/load', { unit_id: b.unit, slot: 2, spool_id: spool.id, old_action: 'stock' });
  await waitUntil(async () => (await b.entries('#printer?t=live&ask=')).length === 1, 15000);
  const [entry] = await b.entries('#printer?t=live&ask=');
  const key = decodeURIComponent(entry?.link.split('ask=')[1] ?? '');
  return { entry, settle: () => b.api('POST', 'printer/ams-open', { key, action: 'empty' }) };
}

/** A finished job nobody has recorded; the job of the stub's own states is put aside. @param {Bench} b */
export function jobCase(b) {
  b.sql('UPDATE printer_jobs SET dismissed = 1');
  b.sql("INSERT INTO printer_jobs (task_key, name, state, started_at, ended_at) VALUES ('w11', ?, 'FINISH', '2026-01-01 10:00:00', '2026-01-01 11:00:00')", 'Halter');
  const id = b.idOf("SELECT id FROM printer_jobs WHERE task_key = 'w11'");
  return { id, settle: () => b.sql('UPDATE printer_jobs SET dismissed = 1') };
}

/** A booked print that waits for a rating. @param {Bench} b */
export function ratingCase(b) {
  b.sql("INSERT INTO prints (name, date, review) VALUES ('Vase', '2026-01-02', 1)");
  const id = b.idOf("SELECT id FROM prints WHERE name = 'Vase'");
  return { id, settle: () => b.sql('UPDATE prints SET review = 0') };
}

/** One due maintenance task. @param {Bench} b */
export async function maintenanceCase(b) {
  await b.api('POST', 'maintenance', { printer_id: b.printerId, title: 'Schmieren', every_days: 30 });
  const id = b.idOf('SELECT id FROM maint_tasks WHERE title = ?', 'Schmieren');
  b.sql('DELETE FROM maint_tasks WHERE id <> ?', id);
  b.sql("UPDATE maint_tasks SET hms_due = ?, hms_at = '2026-01-03' WHERE id = ?", 'Bitte schmieren', id);
  return { id, settle: () => b.api('POST', `maintenance/${id}/done`, {}) };
}

/** A new print wish. @param {Bench} b */
export async function wishCase(b) {
  await b.api('POST', 'wishes', { title: 'Vasenhalter' });
  b.sql("UPDATE wishes SET status = 'new' WHERE title = 'Vasenhalter'");
  const id = b.idOf("SELECT id FROM wishes WHERE title = 'Vasenhalter'");
  return { id, settle: () => b.sql("UPDATE wishes SET status = 'accepted', seen = 1") };
}

/** A lent spool past its date. @param {Bench} b */
export async function lentCase(b) {
  const spool = await spoolCreate(b.api, { manufacturer: 'eSun', color: 'Gelb' });
  b.sql("UPDATE spools SET lent_to = 'Kim', lent_until = '2026-01-04' WHERE id = ?", spool.id);
  return { id: spool.id, settle: () => b.sql("UPDATE spools SET lent_to = '', lent_until = NULL") };
}

/** A storage place above its limit. @param {Bench} b */
export function humidityCase(b) {
  const read = 'INSERT INTO humidity_log (location, ts, rh, temp) VALUES (?, ?, ?, 21)';
  b.sql("INSERT INTO loc_sensors (location, entity, max_rh) VALUES ('Regal 1', 'sensor.r', 30)");
  b.sql(read, 'Regal 1', '2026-01-05T08:00:00.000Z', 45);
  return { settle: () => b.sql(read, 'Regal 1', '2026-01-05T09:00:00.000Z', 25) };
}

/** A variety below its minimum stock. @param {Bench} b */
export async function reorderCase(b) {
  const sort = { manufacturer: 'Extrudr', material: 'ASA', color: 'Weiß' };
  await b.api('POST', 'spools', { ...sort, weight_g: 1000, status: 'opened', remaining_g: 20, price: 30 });
  await b.api('PUT', 'sorts', { ...sort, min_stock: 2 });
  return { settle: () => b.api('POST', 'shopping', { kind: 'spool', ...sort, qty: 3 }) };
}

/** An overdue invoice. @param {Bench} b */
export async function dunningCase(b) {
  /** A call, its answer only. @param {string} m @param {string} p @param {any} [data] @returns {Promise<any>} */
  const body = async (m, p, data) => (await b.api(m, p, data)).body;
  await invoiceSetup(body);
  await setFeatures(b.api, { dunning: true });
  const customer = await body('POST', 'customers', { name: 'Kundin Test', street: 'Weg 2', zip: '12345', city: 'Stadt' });
  const project = await body('POST', 'projects', { name: 'Auftrag' });
  await body('PUT', `projects/${project.id}`, { name: 'Auftrag', customer_id: customer.id, price_agreed: 100 });
  const invoice = await body('POST', `invoices/project/${project.id}`, {});
  b.sql("UPDATE invoices SET due_date = '2026-01-06' WHERE id = ?", invoice.id);
  /** Pay what is open. */
  const settle = async () => body('POST', `invoices/${invoice.id}/payment`, { amount: (await body('GET', `invoices/${invoice.id}`)).state.open });
  return { settle };
}

/** A failed backup copy, stored as the copy run does it; a save through the app makes the server read the settings anew. @param {Bench} b */
export async function backupCase(b) {
  /** @param {object} status */
  const copied = async (status) => {
    b.sql(PUT_SETTING, 'offsite_status', JSON.stringify(status));
    await b.api('PUT', 'settings', { biz_name: 'Muster 3D' });
  };
  b.sql(PUT_SETTING, 'offsite', JSON.stringify({ enabled: true, target: b.server.data }));
  await copied({ ok: false, at: '2026-03-05T00:00:00.000Z', error: 'x' });
  return { settle: () => copied({ ok: true, at: '2026-03-06T00:00:00.000Z' }) };
}
