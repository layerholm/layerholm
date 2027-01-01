// Shop orders from a file (feature `shop_orders`): preview, create one project per chosen order, undo.
// Nothing is created without a click; nothing is printed, invoiced or taken from stock. The file is not stored.
// Buyer data goes only into a customer record, and only when the person ticks the box: there access requests and deletion find it.
import crypto from 'node:crypto';
import { cutText } from '../../shared/cut-text.js';
import { readRawLimited, MB } from '../http/routes-helper.js';
import { TEXT_SHORT_MAX, TEXT_LONG_MAX } from '../http/text-limits.js';
import { isOn } from '../core/features.js';
import { settingSet } from '../core/setting-save.js';
import { productStock } from '../inventory/product-stock.js';
import { germanDay, round2, currencyCode } from './util.js';
import { readAmount } from './shop-values.js';
import { shopTable, findHeader } from './shop-read.js';
import { typedText } from './shop-wishes.js';
import { orderState, shopKey, trashedProjects } from './shop-known.js';
import { createDrafts, draftOrders, columnQuestion, headerSignature, formatLabel } from './shop-preview.js';

const SHOP_MAX_BYTES = 20 * MB;
/** Setting: columns a person assigned, per kind of file */
const COLUMNS_SETTING = 'shop_column_maps';
/** Setting: the shop name last used, per kind of shop */
const NAMES_SETTING = 'shop_names';
/** the hint in place of text a buyer typed */
const WISH_HINT = 'Der Käufer hat einen Wunschtext angegeben, sieh im Shop nach';
/** most kinds of files the app remembers */
const COLUMNS_KEPT = 20;
/** characters of a record fingerprint and of a channel name */
const MARK_CHARS = 16, CHANNEL_MAX = 40;

/** Tables of the shop import. Only added: an older version of the app ignores them. @param {import('../core/types.js').Db} db */
export function createShopTables(db) {
  db.exec(`CREATE TABLE IF NOT EXISTS shop_orders (id INTEGER PRIMARY KEY, channel TEXT NOT NULL, order_no TEXT NOT NULL, order_date TEXT,
    order_total REAL, project_id INTEGER, project_at TEXT, mark TEXT, customer_id INTEGER, customer_mark TEXT, batch TEXT NOT NULL,
    created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP);
    CREATE INDEX IF NOT EXISTS shop_orders_no ON shop_orders(order_no);
    CREATE TABLE IF NOT EXISTS shop_item_map (channel TEXT NOT NULL, item TEXT NOT NULL, variant_id INTEGER NOT NULL, PRIMARY KEY(channel, item))`);
}

/** Start value of the fingerprints. Never change it: the stored ones would no longer fit and no import could be taken back. */
const MARK_START = '01e510e94311daa65b3f6ca7ef4270ccd0c16c69a98e54c25d28f16a0e34393e';
/** Fingerprint of a record, to see later whether anybody changed it. @param {any} row @returns {string} */
const markOf = (row) => crypto.createHash('sha256').update(MARK_START).update(JSON.stringify(row ?? null)).digest('hex').slice(0, MARK_CHARS);

/** Finished parts an article can stand for. @param {import('../core/types.js').Db} db @returns {Array<{ id: number, label: string, free: number }>} */
function variantList(db) {
  return productStock(db).flatMap((p) => p.variants.map((/** @type {any} */ v) => ({ id: Number(v.id), label: v.name ? `${p.name}, ${v.name}` : p.name, free: v.free })));
}

/** An order as the browser may see it: no buyer data, no typed text. @param {any} core @param {any} where shop @param {any} order @returns {any} */
function visibleOrder(core, where, { buyer, note, ...order }) {
  const remembered = core.db.prepare('SELECT variant_id FROM shop_item_map WHERE channel = ? AND item = ?');
  const state = orderState(core.db, where, order);
  return { ...order, state, preselect: state === 'new' && !order.flags.length,
    items: order.items.map((/** @type {any} */ { full, ...i }) => ({ ...i, variant_id: remembered.get(where.channel, i.key)?.variant_id ?? null })) };
}

/** The shop name of a draft: typed, else as last time for this kind of shop. @param {any} core @param {any} draft @param {string} channel */
const shopName = (core, draft, channel) => String(draft.shop ?? core.getSettings()[NAMES_SETTING]?.[channel] ?? '');

/** The answer of the preview. @param {any} core @param {string} token @param {any} draft */
function previewOf(core, token, draft) {
  const read = draftOrders(draft);
  if (!read) return { token, needColumns: true, ...columnQuestion(draft.files[0], core.getSettings()[COLUMNS_SETTING] || {}) };
  const channel = read.channel || draft.channel || 'Andere';
  const currency = draft.currency || (read.currencies.length === 1 ? read.currencies[0] : '');
  const customers = isOn(core.getSettings(), 'customers');
  // "Andere Datei" has its own name field, it is the channel
  const shop = read.format === 'other' ? '' : shopName(core, draft, channel);
  const where = { channel, shop, trashed: trashedProjects(core.db) };
  const orders = read.orders.map((o) => visibleOrder(core, where, o));
  // nothing left to create: no question about the amounts has to be answered
  const open = orders.some((o) => o.state !== 'exists');
  return { token, format: read.format, formatLabel: formatLabel(read.format), channel, shop, currency, fileCurrencies: read.currencies,
    needCurrency: open && !currency, needDecimal: open && read.unclear, decimal: draft.decimal, skipped: read.skipped, customers,
    orders, products: variantList(core.db) };
}

/**
 * Lines of the project note: what was ordered, without amounts (accounts without prices read it, the job slip prints it).
 * Text the buyer typed only with `typed` (the order is linked to a customer record, where access
 * requests and deletion find it).
 */
function noteOf(/** @type {any} */ order, /** @type {Map<number, string>} */ products, /** @type {boolean} */ typed) {
  /** The variant of an article as it may be written. */
  const variant = (/** @type {any} */ i) => (typed ? i.full : i.variant);
  /** What the buyer typed at each article; the window of the texts per piece offers these lines (public/piece-texts.js). */
  const wishes = () => order.items.filter((/** @type {any} */ i) => typedText(i.full)).map((/** @type {any} */ i) => `Wunschtext (${i.title}): ${typedText(i.full)}`);
  const wish = !order.wish ? [] : !typed ? [WISH_HINT] : [...(order.note ? [`Nachricht des Käufers: ${order.note}`] : []), ...wishes()];
  /** "Label: value", nothing for an empty value. */
  const line = (/** @type {string} */ label, /** @type {string} */ value) => (value ? [`${label}: ${value}`] : []);
  const items = order.items.map((/** @type {any} */ i) => `${i.qty} × ${i.title}${variant(i) ? ` (${variant(i)})` : ''}${
    products.has(i.product) ? ` [Fertige Teile: ${products.get(i.product)}]` : ''}`);
  const state = order.flags.map((/** @type {string} */ f) => ({ cancelled: 'storniert', refunded: 'erstattet', unpaid: 'unbezahlt',
    broken: 'Zeile unvollständig' })[f]).join(', ');
  return cutText([...wish, ...(items.length ? items : [`${order.count} Stück (die Datei nennt keine Artikel)`]), ...line('Bestellt am', germanDay(order.date)),
    ...line('Land', order.country), ...line('Stand im Shop', state)].join('\n'), TEXT_LONG_MAX);
}

/** The customer with this name and address, or a new one. @param {any} core @param {Record<string, string>} buyer */
function customerFor(core, buyer) {
  if (!buyer.name) return null;
  const same = core.db.prepare(`SELECT id FROM customers WHERE lower(name) = lower(?) AND lower(COALESCE(zip,'')) = lower(?)
    AND lower(COALESCE(street,'')) = lower(?)`).get(buyer.name, buyer.zip, buyer.street);
  if (same) return { id: Number(same.id), created: false };
  const rec = Object.fromEntries(Object.entries(buyer).filter(([, v]) => v));
  return { id: Number(newCustomer(core, rec).id), created: true };
}

/** A country or mail address the app does not accept is left out instead of refusing the whole order. @param {any} core @param {Record<string, string>} rec */
function newCustomer(core, rec) {
  for (const drop of [[], ['country'], ['email']]) {
    const part = Object.fromEntries(Object.entries(rec).filter(([k]) => !drop.includes(k)));
    try { return core.ctx.createRecord('customers', part); } catch { /* try without the field below */ }
  }
  return core.ctx.createRecord('customers', Object.fromEntries(Object.entries(rec).filter(([k]) => k !== 'country' && k !== 'email')));
}

/** Fields of the project for one order. @param {any} order @param {any} run @returns {Record<string, any>} */
function projectOf(order, { label: channel, shop, currency, eur, products }, typedText) {
  const typed = readAmount(eur?.[order.no], ',');
  const price = currency === 'EUR' ? order.revenue : typeof typed === 'number' && typed >= 0 ? typed : null;
  // an empty price is left out: the app would store 0
  const title = `${shop ? `${channel} (${shop})` : channel} ${order.no}`;
  return { name: cutText(title, TEXT_SHORT_MAX), notes: noteOf(order, products, typedText), quote_channel: cutText(channel, TEXT_SHORT_MAX),
    quote_qty: order.count || null, ...(price === null || price < 0 ? {} : { price_agreed: round2(price) }), paid: order.paid && price !== null,
    ...(order.shipped ? { stage: 'delivered', handover: 'shipped' } : {}) };
}

/** Create project (and customer) of one order and note where it came from. @param {any} core @param {any} order @param {any} run */
function createOrder(core, order, run) {
  const { db } = core, customer = run.buyers ? customerFor(core, order.buyer) : null;
  const rec = projectOf(order, run, !!customer);
  const id = Number(core.ctx.createRecord('projects', { ...rec, ...(customer ? { customer_id: customer.id } : {}) }).id);
  if (rec.paid && order.paidDate) db.prepare('UPDATE projects SET paid_at = ? WHERE id = ?').run(order.paidDate, id);
  const row = /** @type {any} */ (db.prepare('SELECT * FROM projects WHERE id = ?').get(id));
  const made = customer?.created ? db.prepare('SELECT * FROM customers WHERE id = ?').get(customer.id) : null;
  // an earlier row of this order whose project is gone is replaced
  db.prepare(`DELETE FROM shop_orders WHERE channel = ? AND order_no = ? AND NOT EXISTS
    (SELECT 1 FROM projects p WHERE p.id = shop_orders.project_id AND p.created_at = shop_orders.project_at)`)
    .run(shopKey(run.channel, run.shop), order.no);
  db.prepare(`INSERT INTO shop_orders (channel, order_no, order_date, order_total, project_id, project_at, mark, customer_id, customer_mark, batch)
    VALUES (?,?,?,?,?,?,?,?,?,?)`).run(shopKey(run.channel, run.shop), order.no, order.date, order.total, id, row.created_at, markOf(row),
    made ? customer?.id : null, made ? markOf(made) : null, run.batch);
  return { customer: !!made };
}

/** Put the chosen finished parts on the articles and remember them. @param {any} core @param {any[]} orders @param {any} run */
function assignProducts(core, orders, { channel, assign, products }) {
  const set = core.db.prepare('INSERT OR REPLACE INTO shop_item_map (channel, item, variant_id) VALUES (?,?,?)');
  const del = core.db.prepare('DELETE FROM shop_item_map WHERE channel = ? AND item = ?');
  for (const item of orders.flatMap((o) => o.items)) {
    const chosen = assign && Object.hasOwn(assign, item.key) ? Number(assign[item.key]) : null;
    if (chosen === 0) del.run(channel, item.key);
    if (chosen && products.has(chosen)) set.run(channel, item.key, chosen);
    item.product = Number(core.db.prepare('SELECT variant_id FROM shop_item_map WHERE channel = ? AND item = ?').get(channel, item.key)?.variant_id || 0);
  }
}

/** The channel name as the person wrote it in "Verkaufskanäle", else the name of the shop. @param {any} settings @param {string} channel */
function channelName(settings, channel) {
  const list = Array.isArray(settings.sales_channels) ? settings.sales_channels : [];
  return list.find((/** @type {any} */ c) => String(c?.name).toLowerCase() === channel.toLowerCase())?.name || channel;
}

/** What "Anlegen" needs of the draft, or why it cannot go on. @param {any} core @param {any} body @param {any} draft */
function runInput(core, body, draft) {
  if (!draft) throw new core.HttpError(400, 'Die Vorschau ist abgelaufen. Wähle die Datei noch einmal.');
  const read = draftOrders(draft);
  if (!read) throw new core.HttpError(400, 'Ordne erst die Spalten zu.');
  if (read.unclear) throw new core.HttpError(400, 'Wähle erst das Dezimalzeichen der Datei.');
  const currency = draft.currency || (read.currencies.length === 1 ? read.currencies[0] : '');
  if (!currency) throw new core.HttpError(400, 'Wähle erst die Währung der Datei.');
  const chosen = new Set(Array.isArray(body.orders) ? body.orders.map(String) : []);
  const channel = read.channel || draft.channel || 'Andere';
  const shop = read.format === 'other' ? '' : shopName(core, draft, channel), where = { channel, shop, trashed: trashedProjects(core.db) };
  const orders = read.orders.filter((o) => chosen.has(o.no) && orderState(core.db, where, o) !== 'exists');
  if (!orders.length) throw new core.HttpError(400, 'Keine neue Bestellung ausgewählt.');
  return { orders, currency, channel, shop };
}

/** Create the chosen orders. @param {any} core @param {any} body @param {any} draft */
function runImport(core, body, draft) {
  const { orders, currency, channel, shop } = runInput(core, body, draft);
  const products = new Map(variantList(core.db).map((v) => [v.id, v.label]));
  const run = { channel, shop, currency, eur: body.eur, assign: body.assign, products, batch: crypto.randomUUID(),
    buyers: body.buyers === true && isOn(core.getSettings(), 'customers') };
  return core.transaction(() => {
    if (body.orders.length) rememberName(core, channel, shop);
    assignProducts(core, orders, run);
    // the key for "already there" is the shop (channel), the project shows the spelling of the sales channel (label)
    const made = orders.map((o) => createOrder(core, o, { ...run, label: channelName(core.getSettings(), channel) }));
    return { count: made.length, customers: made.filter((m) => m.customer).length };
  });
}

/** Remember the shop name for the next file of this kind. @param {any} core @param {string} channel @param {string} shop */
const rememberName = (core, channel, shop) => settingSet(core.db, NAMES_SETTING, { ...core.getSettings()[NAMES_SETTING], [channel]: shop });

/** Does any record hang on this one? @param {any} db @param {string} column @param {number} id @returns {boolean} */
function referenced(db, column, id) {
  const tables = db.prepare(`SELECT m.name FROM sqlite_master m JOIN pragma_table_info(m.name) c ON c.name = ? WHERE m.type = 'table'
    AND m.name <> 'shop_orders'`).all(column);
  return tables.some((/** @type {any} */ t) => db.prepare(`SELECT 1 FROM "${t.name}" WHERE "${column}" = ? LIMIT 1`).get(id));
}

/** Take one imported order back if nobody touched it. @param {any} db @param {any} row shop_orders row @returns {boolean} false = kept */
function undoOrder(db, row) {
  const project = db.prepare('SELECT * FROM projects WHERE id = ? AND created_at = ?').get(row.project_id, row.project_at);
  if (project && (markOf(project) !== row.mark || referenced(db, 'project_id', row.project_id))) return false;
  if (project) db.prepare('DELETE FROM projects WHERE id = ?').run(row.project_id);
  db.prepare('DELETE FROM shop_orders WHERE id = ?').run(row.id);
  return true;
}

/** Customers the import created and nobody uses or changed. @param {any} db @param {any[]} rows */
function undoCustomers(db, rows) {
  for (const row of rows.filter((r) => r.customer_mark)) {
    const customer = db.prepare('SELECT * FROM customers WHERE id = ?').get(row.customer_id);
    if (customer && markOf(customer) === row.customer_mark && !referenced(db, 'customer_id', row.customer_id)) {
      db.prepare('DELETE FROM customers WHERE id = ?').run(row.customer_id);
    }
  }
}

/** The rows of the newest import. @param {any} db @returns {any[]} */
const lastBatch = (db) => db.prepare('SELECT * FROM shop_orders WHERE batch = (SELECT batch FROM shop_orders ORDER BY id DESC LIMIT 1)').all();

/** Undo the newest import. @param {any} core */
function undoImport(core) {
  const rows = lastBatch(core.db);
  if (!rows.length) throw new core.HttpError(400, 'Nichts zum Zurücknehmen.');
  return core.transaction(() => {
    const removed = rows.filter((r) => undoOrder(core.db, r));
    undoCustomers(core.db, removed);
    return { removed: removed.length, kept: rows.length - removed.length };
  });
}

/** Read the uploaded file into a new draft, or add the second Etsy file to one. @param {any} core @param {any} drafts @param {any} req @param {URL} url */
async function upload(core, drafts, req, url) {
  const name = cutText(url.searchParams.get('name') || 'orders.csv', TEXT_SHORT_MAX);
  const buf = await readRawLimited(req, SHOP_MAX_BYTES, 'Datei zu groß (höchstens 20 MB)', core.HttpError);
  const before = drafts.get(url.searchParams.get('with'));
  return refused(core, () => {
    const file = /** @type {import('./shop-preview.js').ShopFile} */ ({ rows: shopTable(buf, name), mapping: null });
    const draft = { files: before ? [...before.files.slice(0, 1), file] : [file], decimal: '', currency: '', channel: '', at: Date.now() };
    const token = drafts.add(draft);
    try { return previewOf(core, token, draft); } catch (e) { drafts.drop(token); throw e; }
  });
}

/** A problem with the file is a 400 with its text. @template T @param {any} core @param {() => T} fn @returns {T} */
function refused(core, fn) {
  try { return fn(); } catch (e) {
    if (e instanceof core.HttpError) throw e;
    throw new core.HttpError(400, /** @type {Error} */ (e).message);
  }
}

/** Remember the columns a person assigned. @param {any} core @param {any} file @param {string} channel */
function rememberColumns(core, file, channel) {
  const all = core.getSettings()[COLUMNS_SETTING] || {};
  const signature = headerSignature(file.rows[findHeader(file.rows).at]);
  const rest = Object.entries(all).filter(([k]) => k !== signature).slice(1 - COLUMNS_KEPT);
  settingSet(core.db, COLUMNS_SETTING, Object.fromEntries([...rest, [signature, { mapping: file.mapping, channel }]]));
}

/** Read the draft again with the answers of the person (columns, decimal separator, currency). @param {any} core @param {any} drafts @param {any} body */
function reread(core, drafts, body) {
  const draft = drafts.get(body.token);
  if (!draft) throw new core.HttpError(400, 'Die Vorschau ist abgelaufen. Wähle die Datei noch einmal.');
  if (body.decimal === ',' || body.decimal === '.') draft.decimal = body.decimal;
  if (body.currency !== undefined) draft.currency = /^[A-Z]{3}$/.test(currencyCode(body.currency) || '') ? String(currencyCode(body.currency)) : '';
  // "|" separates the name from the kind of shop in the table
  if (typeof body.shop === 'string') draft.shop = cutText(body.shop.replaceAll('|', ' ').trim(), CHANNEL_MAX);
  if (body.mapping) {
    if (!Number.isInteger(body.mapping.no) || !Number.isInteger(body.mapping.item)) throw new core.HttpError(400, 'Ordne Bestellnummer und Artikel zu.');
    draft.files[0].mapping = body.mapping;
    draft.channel = cutText(String(body.channel || '').trim(), CHANNEL_MAX);
    rememberColumns(core, draft.files[0], draft.channel);
  }
  return refused(core, () => previewOf(core, body.token, draft));
}

/**
 * @typedef {object} CoreShopRoutes
 * @property {import('../core/types.js').RouteTable} SHOP_ROUTES
 */
/** Create, then forget the draft: a second click finds nothing to create twice. @param {any} core @param {any} drafts @param {any} body */
function runOnce(core, drafts, body) {
  const done = runImport(core, body, drafts.get(body.token));
  drafts.drop(body.token);
  return done;
}

/** The API of the shop import. All routes are POST: the role "view only" gets none of them. @param {any} core */
export function createShopRoutes(core) {
  const { db, reply, readBody } = core, drafts = createDrafts();
  createShopTables(db);
  /** @type {import('../core/types.js').RouteTable} */
  const SHOP_ROUTES = {
    preview: { POST: async ({ req, res, url }) => reply(res, 200, await upload(core, drafts, req, url)) },
    reread: { POST: async ({ req, res }) => reply(res, 200, reread(core, drafts, await readBody(req))) },
    run: { POST: async ({ req, res }) => reply(res, 200, runOnce(core, drafts, await readBody(req))) },
    last: { POST: ({ res }) => reply(res, 200, { count: lastBatch(db).length }) },
    undo: { POST: ({ res }) => reply(res, 200, undoImport(core)) },
  };
  Object.assign(core, { SHOP_ROUTES });
}
