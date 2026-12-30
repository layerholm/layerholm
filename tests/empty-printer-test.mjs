// The record "Drucker" that installations before 29.12.2026 started with is in no list of printers, until something was set up on it. Prints
// recorded with it stay. No printer, no network. Run: node tests/empty-printer-test.mjs
import crypto from 'node:crypto';
import { ok, startServer, client, setFeatures, printersAsBefore } from './helpers.mjs';

const S = await startServer(), api = client(S.H);
/** Names of the printers each list names. @returns {Promise<Record<string, string[]>>} */
async function lists() {
  /** The answer of one route. @param {string} path */
  const get = async (path) => (await api('GET', path)).body;
  const [all, maint, glance, status, costs] = await Promise.all(['printer/list', 'maintenance', 'glance', 'status', 'what-costs/options'].map(get));
  const tile = glance.tiles?.printers;
  return { list: all.filter((p) => !p.empty).map((p) => p.name), maintenance: maint.map((m) => m.printer.name),
    glance: (tile?.printers || tile?.items || (Array.isArray(tile) ? tile : [])).map((p) => p.name),
    status: status.items.filter((i) => i.group === 'Drucker' && i.text !== 'noch keiner eingerichtet').map((i) => i.name),
    costs: (costs.printers || []).map((p) => p.name) };
}
/** Every list names exactly these. @param {string[]} names @param {string} what */
async function each(names, what) {
  const got = await lists();
  for (const [list, shown] of Object.entries(got)) ok(String(shown) === String(names), `${what}: ${list} [${shown}]`);
}
try {
  await api('POST', 'auth/setup', { name: 'chef', password: crypto.randomBytes(9).toString('hex') });
  await setFeatures(api, { what_costs: true });
  await printersAsBefore(S.data); // the helper's printer stands for the old record
  await each([], 'nur der Alt-Eintrag');
  const print = await api('POST', 'prints', { name: 'Dose', date: '2026-12-01', result: 'good', items: [], printer_id: 1 });
  await each(['Drucker'], 'mit einem Druck und ohne anderen Drucker ist er der Drucker');
  await api('POST', 'printers', { name: 'P1S Werkstatt' });
  const flag = (await api('GET', 'printer/list')).body[0];
  ok(flag.empty && flag.printed && print.body.id > 0, 'der Druck bleibt beim Eintrag');
  await each(['P1S Werkstatt'], 'mit einem zweiten Drucker');
  // the calculations leave it out as the lists do
  const own = (await api('GET', 'printer/list')).body.find((p) => p.name === 'P1S Werkstatt');
  await api('PUT', `printers/${own.id}`, { price: 1000, lifetime_hours: 1000, power_w: 400 });
  const rates = (await api('GET', 'costrates')).body;
  ok(rates.printer.id === own.id && rates.depreciation_per_h === 1 && rates.per_printer.length === 0, `Kostensätze vom eigenen Drucker (${rates.printer.name})`);
  const calendar = (await api('GET', 'sales/calendar?from=2026-12-01&to=2026-12-31')).body;
  ok(calendar.limits.printers === 1, `der Kalender zählt einen Drucker (${calendar.limits.printers})`);
  const loose = await api('POST', 'prints', { name: 'Deckel', date: '2026-12-02', result: 'good', items: [], duration_s: 3600 });
  const kept = (await api('GET', 'prints')).body;
  ok((kept.items || kept).find((p) => p.id === loose.body.id)?.printer_id === own.id, 'ein Druck ohne Angabe gehört zum eigenen Drucker');
  await setFeatures(api, { repairs: true, power_meter: true });
  /** Names of a list. @param {any[]} list */
  const names = (list) => String((list || []).map((p) => p.name));
  const repairs = (await api('GET', 'repairs')).body.devices.filter((d) => d.kind === 'printer');
  ok(names(repairs) === 'P1S Werkstatt', `Reparatur bietet nur den eigenen Drucker an [${names(repairs)}]`);
  const outletRoles = (await api('GET', 'power/config')).body.printers;
  ok(names(outletRoles) === 'P1S Werkstatt', `Steckdosen bieten nur den eigenen Drucker an [${names(outletRoles)}]`);
  await api('POST', 'ams_units', { name: 'AMS', type: 'AMS 2 Pro', slots: 4, printer_id: 1 });
  await each(['Drucker', 'P1S Werkstatt'], 'mit einer Mehrfarbeinheit am Alt-Eintrag');
} finally {
  await S.stop();
}
