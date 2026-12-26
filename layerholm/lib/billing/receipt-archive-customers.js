// Receipt archive, customer data part: customers, orders with customer and the outgoing invoice book as CSV in
// <target>/Kundendaten/<date_time>/. Only a configurable number of snapshots is kept (GDPR: do not keep them indefinitely).
// Only our own snapshots are deleted: folders with exactly this name pattern that contain only our files.
// Also the housekeeping: earlier targets and rows of anonymized customers in all snapshots. Part of lib/billing/receipt-archive.js.
import { targetLabel } from '../backup/network-target.js';
import { isAside } from '../backup/network-target-smb.js';
import { round2, csvCell, germanDay } from '../util/util.js';
import { stageName } from './sales.js';
import { zonedNow } from '../util/local-time.js';
import { CUSTOMERS_FILE, ORDERS_FILE, LEDGER_FILE, CUSTOMERS_FOLDER } from '../util/user-file-names.js';
import { realCustomerData } from './test-data.js';

const STATE_RE = /^\d{4}-\d{2}-\d{2}_\d{2}-\d{2}-\d{2}$/; // own customer data snapshot
const CUSTOMERS_FILES = [CUSTOMERS_FILE, ORDERS_FILE, LEDGER_FILE];
const CSV_BOM = '﻿'; // otherwise Excel does not detect UTF-8
// Temporary file of an aborted upload inside a snapshot (network-target.js) – it is ours and may be removed with it
const OWN_PART_RE = new RegExp(`^\\.(${CUSTOMERS_FILES.map((f) => f.replace('.', '\\.')).join('|')})\\.[0-9a-f]+\\.part$`);
// Where, and in which column (customer no.), the rows of an anonymized customer are found in the snapshots.
// The outgoing invoice book stays unchanged – like the receipts themselves (retention duty § 147 AO, § 14b UStG).
/** @type {Array<[string, number]>} file and column */
const PURGE_COLUMNS = [[CUSTOMERS_FILE, 0], [ORDERS_FILE, 2]];
const STATE_TARGETS_KEY = 'receipt_archive_targets'; // targets where we have ever stored customer data snapshots
const PURGE_KEY = 'receipt_archive_delete'; // customer numbers whose rows still have to be removed from the snapshots
const SECOND_MS = 1000;

/**
 * Split a CSV (semicolon, CRLF) into rows – line breaks inside quotes (notes) belong to the row.
 * @param {string} text
 * @returns {string[]} rows in the original text
 */
function splitCsvRows(text) {
  const rows = [];
  let start = 0, quoted = false;
  for (let i = 0; i < text.length; i++) {
    if (text[i] === '"') quoted = !quoted;
    else if (!quoted && text[i] === '\r' && text[i + 1] === '\n') { rows.push(text.slice(start, i)); start = i + 2; i++; }
  }
  rows.push(text.slice(start));
  return rows;
}
/**
 * One field of a CSV row (quotes resolved, formula protection "'" from csvCell removed).
 * @param {string} row
 * @param {number} col
 * @returns {string}
 */
function csvField(row, col) {
  const cells = [];
  let cur = '', quoted = false;
  for (let i = 0; i < row.length; i++) {
    const ch = row[i];
    if (quoted && ch === '"' && row[i + 1] === '"') { cur += '"'; i++; } else if (ch === '"') quoted = !quoted;
    else if (ch === ';' && !quoted) { cells.push(cur); cur = ''; } else cur += ch;
  }
  cells.push(cur);
  return String(cells[col] ?? '').replace(/^'/, '');
}
/**
 * Remove rows with one of the customer numbers from a CSV (the header row stays).
 * @param {Buffer} buf CSV as written by csv()
 * @param {number} col column with the customer number
 * @param {Set<string>} nos customer numbers
 * @returns {Buffer|null} new content, null = nothing to remove
 */
export function dropCsvRows(buf, col, nos) {
  const text = buf.toString('utf8');
  const bom = text.startsWith(CSV_BOM) ? CSV_BOM : '';
  const rows = splitCsvRows(text.slice(bom.length));
  const kept = rows.filter((r, i) => i === 0 || !nos.has(csvField(r, col)));
  return kept.length === rows.length ? null : Buffer.from(bom + kept.join('\r\n'), 'utf8');
}
/**
 * Clear what a cut off replacement left in a snapshot: a file that is missing comes back from its old content (without the rows to remove), then
 * the temporary files go. They still hold the rows of the deleted customer.
 * @param {import('../backup/network-target.js').NetworkTargetApi} net
 * @param {import('../core/types.js').NetworkAccess} a
 * @param {string[]} sub snapshot folder
 * @param {Set<string>} nos customer numbers to remove
 * @returns {Promise<number>} files brought back
 */
async function clearLeftovers(net, a, sub, nos) {
  const names = ((await net.list(a, sub)) || []).map((e) => e.name);
  let back = 0;
  for (const [file, col] of PURGE_COLUMNS) {
    const old = names.includes(file) ? undefined : names.find((n) => isAside(n, file));
    if (!old) continue;
    const content = await net.read(a, sub, old);
    await net.writeNew(a, sub, file, dropCsvRows(content, col, nos) ?? content);
    back++;
  }
  for (const n of names.filter((x) => OWN_PART_RE.test(x))) await net.remove(a, sub, n);
  return back;
}
/**
 * Returns "YYYY-MM-DD_HH-MM-SS" (local time)
 * @param {Date} d
 * @returns {string} "YYYY-MM-DD_HH-MM-SS" (local time)
 */
const stateName = (d) => {
  const p = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}_${p(d.getHours())}-${p(d.getMinutes())}-${p(d.getSeconds())}`;
};
/**
 * Returns the amount with a decimal comma.
 * @param {number|null|undefined} v
 * @returns {string} amount with a decimal comma
 */
const euro = (v) => (v == null ? '' : round2(v).toFixed(2).replace('.', ',')); // round2 as in the invoice book (toFixed rounds 1.005 down)
/**
 * Returns CSV (semicolon, CRLF, BOM) with formula protection.
 * @param {any[][]} rows first row = header
 * @returns {Buffer} CSV (semicolon, CRLF, BOM) with formula protection
 */
const csv = (rows) => Buffer.from(CSV_BOM + rows.map((r) => r.map(csvCell).join(';')).join('\r\n'), 'utf8');

const CUSTOMERS_HEADER = ['Kundennr.', 'Name', 'Ansprechpartner', 'Straße', 'PLZ', 'Ort', 'Land', 'E-Mail', 'Telefon', 'USt-IdNr.', 'Käuferreferenz', 'Notiz', 'angelegt'];
const ORDERS_HEADER = ['Projekt-Nr.', 'Projekt', 'Kundennr.', 'Kunde', 'Stand', 'vereinbarter Preis €', 'bezahlt', 'Rechnung', 'Rechnungsdatum', 'Liefertermin',
  'abgeschlossen', 'angelegt'];
/** Local day of a stored UTC time stamp ("YYYY-MM-DD HH:MM:SS") as TT.MM.JJJJ. @param {string|null} stamp @returns {string} */
const createdDay = (stamp) => (stamp ? germanDay(zonedNow(new Date(`${stamp.replace(' ', 'T')}Z`)).ymd) : '');
/**
 * Returns a row for kunden.csv.
 * @param {any} c row from customers
 * @returns {any[]} row for kunden.csv
 */
const customersRow = (c) => [c.customer_no, c.name, c.contact_person, c.street, c.zip, c.city, c.country, c.email, c.phone, c.vat_id, c.buyer_ref, c.notes,
  createdDay(c.created_at)];
/**
 * Returns a row for auftraege.csv.
 * @param {any} p project with customer
 * @returns {any[]} row for auftraege.csv
 */
const orderRow = (p) => [p.id, p.name, p.c_no, p.c_name, stageName(p), euro(p.price_agreed), p.paid ? 'ja' : 'nein', p.invoice_no, germanDay(p.invoice_date),
  germanDay(p.due_date), p.closed ? 'ja' : 'nein', createdDay(p.created_at)];

/**
 * Customer data snapshots.
 * @param {object} ctx
 * @param {import('../core/types.js').Db} ctx.db
 * @param {import('../backup/network-target.js').NetworkTargetApi} ctx.net
 * @param {import('../core/types.js').GetSettingsFn} ctx.getSettings
 * @param {() => { target: string, user: string, pass: string, domain: string, customers: { keep?: number } }} ctx.cfg settings of the receipt archive
 * @param {() => import('../core/types.js').NetworkAccess} ctx.access effective target
 * @param {() => import('../core/types.js').NetworkAccess} ctx.needAccess effective target, throws without a target
 * @param {{ access: () => import('../core/types.js').NetworkAccess }} ctx.offsite NAS copy (its target)
 * @param {(key: string, value: any) => void} ctx.setKey save a setting
 * @param {Record<string, any>} ctx.invoiceMod lib/billing/invoice.js (bookCsv)
 * @param {(part: 'purge', value: Record<string, any>) => void} ctx.setStatus
 * @param {(key: string, title: string, text: string) => void} ctx.sendAlert
 * @param {<T>(fn: () => Promise<T>) => Promise<T>} ctx.serial runs one after another
 * @returns {{ saveCustomers: Function, housekeeping: () => Promise<void>, purgeCustomer: (customerNo: string) => void, stateTargets: () => string[],
 *   oldTargets: () => string[], pendingPurges: () => string[] }}
 */
export function createCustomersStates({ db, net, getSettings, cfg, access, needAccess, offsite, setKey, invoiceMod, setStatus, sendAlert, serial }) {
  /**
   * Returns file name and content.
   * @returns {Array<[string, Buffer]>} file name and content
   */
  function customersFiles() {
    const { customers, projects } = realCustomerData(db); // without test records
    return [
      [CUSTOMERS_FILE, csv([CUSTOMERS_HEADER, ...customers.map(customersRow)])],
      [ORDERS_FILE, csv([ORDERS_HEADER, ...projects.map(orderRow)])],
      [LEDGER_FILE, Buffer.from(invoiceMod.bookCsv({ real: true }), 'utf8')],
    ];
  }
  /**
   * Free name for the new snapshot (two runs in the same second: one second later).
   * @param {import('../backup/network-target.js').NetworkEntry[]} entries
   * @returns {string}
   */
  function freeStateName(entries) {
    const taken = new Set(entries.map((e) => e.name));
    let t = Date.now();
    while (taken.has(stateName(new Date(t)))) t += SECOND_MS;
    return stateName(new Date(t));
  }
  /**
   * Delete an old snapshot – only if it contains nothing but our files.
   * @param {import('../core/types.js').NetworkAccess} a
   * @param {string} name folder name
   * @returns {Promise<string|null>} note if it stays
   */
  async function removeState(a, name) {
    const inside = (await net.list(a, [CUSTOMERS_FOLDER, name])) || [];
    const foreign = inside.filter((e) => e.dir || !(CUSTOMERS_FILES.includes(e.name) || OWN_PART_RE.test(e.name)));
    if (foreign.length) return `${CUSTOMERS_FOLDER}/${name} enthält fremde Dateien, nicht gelöscht`;
    for (const e of inside) await net.remove(a, [CUSTOMERS_FOLDER, name], e.name);
    await net.removeDir(a, [CUSTOMERS_FOLDER], name);
    return null;
  }
  /**
   * Own snapshots at a target (only folders with exactly our name pattern), oldest first.
   * @param {import('../core/types.js').NetworkAccess} a
   * @returns {Promise<string[]|null>} null = the target has no customer folder
   */
  async function standsAt(a) {
    const entries = await net.list(a, [CUSTOMERS_FOLDER]);
    return entries ? entries.filter((e) => e.dir && STATE_RE.test(e.name)).map((e) => e.name).sort() : null;
  }
  /**
   * Keep only the configured number of snapshots (GDPR) – regardless of whether a new snapshot has just succeeded.
   * @param {import('../core/types.js').NetworkAccess} a
   * @returns {Promise<{ removed: number, warnings: string[] }>}
   */
  async function rotateStands(a) {
    const stands = (await standsAt(a)) || [];
    const warnings = [];
    let removed = 0;
    for (const old of stands.slice(0, Math.max(0, stands.length - cfg().customers.keep))) {
      const w = await removeState(a, old);
      if (w) warnings.push(w); else removed++;
    }
    return { removed, warnings };
  }
  /**
   * Returns targets where we have ever stored snapshots.
   * @returns {string[]} targets where we have ever stored snapshots
   */
  const stateTargets = () => { const v = getSettings()[STATE_TARGETS_KEY]; return Array.isArray(v) ? v.filter((t) => typeof t === 'string') : []; };
  /**
   * Remember the target (for rotation and deletions even after a target change).
   * @param {string} target
   * @returns {void}
   */
  const rememberStateTarget = (target) => { if (!stateTargets().includes(target)) setKey(STATE_TARGETS_KEY, [...stateTargets(), target]); };
  /**
   * Stores a new customer data snapshot and removes old snapshots.
   * @returns {Promise<{ folder: string, files: number, removed: number, warnings: string[] }>} store the new snapshot, rotate the old ones
   */
  async function saveCustomers() {
    const a = needAccess();
    await net.ensureDir(a, [CUSTOMERS_FOLDER]);
    rememberStateTarget(a.target);
    const folder = freeStateName((await net.list(a, [CUSTOMERS_FOLDER])) || []);
    const files = customersFiles();
    let error = null;
    try {
      await net.ensureDir(a, [CUSTOMERS_FOLDER, folder]);
      for (const [name, content] of files) await net.writeNew(a, [CUSTOMERS_FOLDER, folder], name, content);
    } catch (e) {
      error = e;
      await removeState(a, folder).catch(() => null); // a half-written snapshot must not displace a complete one
    }
    const rot = await rotateStands(a).catch((e) => ({ removed: 0, warnings: [`Alte Stände nicht aufgeräumt: ${e.message}`] }));
    if (error) throw error;
    return { folder, files: files.length, ...rot };
  }

  // ---------- Housekeeping: earlier targets, deletions after anonymizing ----------
  /**
   * Known targets with customer data snapshots for which credentials are available.
   * @returns {import('../core/types.js').NetworkAccess[]} known targets with snapshots for which credentials are available
   */
  function stateAccesses() {
    const known = stateTargets(), c = cfg(), out = [];
    const candidates = [access(), { target: c.target, user: c.user, pass: c.pass, domain: c.domain }, offsite.access()];
    for (const a of candidates) if (a.target && known.includes(a.target) && !out.some((o) => o.target === a.target)) out.push(a);
    return out;
  }
  /**
   * Returns earlier targets with snapshots (not the current one) – without credentials, only for reporting.
   * @returns {string[]} earlier targets with snapshots (not the current one) – without credentials, only for reporting
   */
  const oldTargets = () => stateTargets().filter((t) => t !== access().target);
  /**
   * Returns customer numbers whose rows still have to be removed from the snapshots.
   * @returns {string[]} customer numbers whose rows still have to be removed from the snapshots
   */
  const pendingPurges = () => { const v = getSettings()[PURGE_KEY]; return Array.isArray(v) ? v.filter((n) => typeof n === 'string') : []; };
  /**
   * Remove the rows of the customer numbers from a snapshot (rewrite the affected files).
   * @param {import('../core/types.js').NetworkAccess} a
   * @param {string} name snapshot folder
   * @param {Set<string>} nos
   * @returns {Promise<number>} changed files
   */
  async function purgeState(a, name, nos) {
    const sub = [CUSTOMERS_FOLDER, name];
    let changed = await clearLeftovers(net, a, sub, nos);
    const present = new Set(((await net.list(a, sub)) || []).map((e) => e.name));
    for (const [file, col] of PURGE_COLUMNS) {
      const fresh = present.has(file) ? dropCsvRows(await net.read(a, sub, file), col, nos) : null;
      if (fresh) { await net.replace(a, sub, file, fresh); changed++; }
    }
    return changed;
  }
  /**
   * Clean up one target: rotation and pending deletions; forget earlier targets that have become empty.
   * @param {import('../core/types.js').NetworkAccess} a
   * @param {Set<string>} nos pending customer numbers
   * @returns {Promise<number>} changed files
   */
  async function cleanTarget(a, nos) {
    await rotateStands(a);
    const listed = await standsAt(a), stands = listed || [];
    let changed = 0;
    for (const name of nos.size ? stands : []) changed += await purgeState(a, name, nos);
    // forget an earlier target without own snapshots – but only if the folder is readable (not if the mount
    // is missing, since the snapshots may still be there)
    if (listed && !listed.length && a.target !== access().target) setKey(STATE_TARGETS_KEY, stateTargets().filter((t) => t !== a.target));
    return changed;
  }
  const alertedOld = new Set();
  /** Clean up all known targets; on error the deletions stay "pending" and are caught up later. @returns {Promise<void>} */
  async function housekeeping() {
    const nos = new Set(pendingPurges()), errors = [];
    let changed = 0;
    // each target on its own: an unreachable one must not hold up the reachable ones
    for (const a of stateAccesses()) {
      try { changed += await cleanTarget(a, nos); } catch (e) { errors.push(`${targetLabel(a.target)}: ${e.message}`); }
    }
    // only "done" once all were reachable; numbers added in the meantime stay anyway
    if (!errors.length) setKey(PURGE_KEY, pendingPurges().filter((n) => !nos.has(n)));
    if (nos.size) {
      setStatus('purge', errors.length ? { ok: false, error: errors[0], failed_at: new Date().toISOString() } : { ok: true, error: null, done: nos.size, files: changed });
    }
    if (errors.length) console.error('Belegarchiv (Aufräumen):', errors.join(' · '));
    alertOldTargets();
  }
  /**
   * Notice about customer data at earlier targets – once per target per program start (otherwise webhooks would fire
   * hourly despite "report only once").
   * @returns {void}
   */
  function alertOldTargets() {
    for (const t of oldTargets().filter((x) => !alertedOld.has(x))) {
      alertedOld.add(t);
      sendAlert(`receipt-archive:old-target:${t}`, '🗄️ Belegarchiv: Kundendaten am früheren Ziel',
        `Unter ${targetLabel(t, [CUSTOMERS_FOLDER])} liegen noch Kundendaten-Stände von früher. Prüfe sie dort und lösche sie bei Bedarf (DSGVO).`);
    }
  }
  /**
   * After anonymizing (lib/billing/sales.js): remove the customer's rows from all existing snapshots. If the
   * target is not reachable, it stays "pending" and is caught up in the hourly housekeeping.
   * @param {string} customerNo customer number (kept when anonymizing)
   * @returns {void}
   */
  function purgeCustomer(customerNo) {
    if (!customerNo || !stateTargets().length) return; // never stored snapshots – nothing to do
    if (!pendingPurges().includes(customerNo)) setKey(PURGE_KEY, [...pendingPurges(), String(customerNo)]);
    serial(housekeeping).catch(() => { /* housekeeping catches errors itself */ });
  }
  return { saveCustomers, housekeeping, purgeCustomer, stateTargets, oldTargets, pendingPurges };
}
