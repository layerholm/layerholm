// Which orders were read in before. An order is the same one when shop, shop name, number and date (and amount) agree.

/** @typedef {'new'|'exists'|'trash'|'deleted'|'other'} ShopState other = same number, but another date or amount */

/** Key of the shop in the table: the kind of shop, with the name the person gave it. @param {string} channel @param {string} shop @returns {string} */
export const shopKey = (channel, shop) => (shop ? `${channel}|${shop}` : channel);

/** Projects in the trash as "id|created_at". @param {import('../core/types.js').Db} db @returns {Set<string>} */
export function trashedProjects(db) {
  const rows = /** @type {any[]} */ (db.prepare("SELECT data FROM trash WHERE restored_at IS NULL AND data LIKE '%\"projects\"%'").all());
  return new Set(rows.flatMap((r) => JSON.parse(r.data).rows?.projects || []).map((p) => `${p.id}|${p.created_at}`));
}

/**
 * Do the date and the amount of a stored order fit? A missing value says nothing. Etsy numbers are not repeated between shops and its two files
 * add up differently, so there only the date counts.
 */
function fits(/** @type {any} */ row, /** @type {any} */ order, /** @type {string} */ channel) {
  const dateOk = !row.order_date || !order.date || row.order_date === order.date;
  const totalOk = channel === 'Etsy' || row.order_total === null || order.total === null || row.order_total === order.total;
  return dateOk && totalOk;
}

/**
 * The state of one order of a file.
 * @param {import('../core/types.js').Db} db
 * @param {{ channel: string, shop: string, trashed: Set<string> }} where
 * @param {{ no: string, date: string, total: number|null }} order
 * @returns {ShopState}
 */
export function orderState(db, { channel, shop, trashed }, order) {
  const all = /** @type {any[]} */ (db.prepare('SELECT * FROM shop_orders WHERE order_no = ?').all(order.no));
  // without a name every shop of this kind counts; with a name only this one and what was read in without a name
  const near = all.filter((r) => r.channel === shopKey(channel, shop) || r.channel === channel || (!shop && r.channel.startsWith(`${channel}|`)));
  const there = db.prepare('SELECT 1 FROM projects WHERE id = ? AND created_at = ?');
  /** Where the project of a row is now. */
  const place = (/** @type {any} */ r) => (there.get(r.project_id, r.project_at) ? 'exists'
    : trashed.has(`${r.project_id}|${r.project_at}`) ? 'trash' : 'deleted');
  const same = near.filter((r) => fits(r, order, channel)).map(place);
  const best = /** @type {ShopState|undefined} */ (['exists', 'trash', 'deleted'].find((s) => same.includes(/** @type {any} */ (s))));
  if (best) return best;
  return near.some((r) => place(r) !== 'deleted') ? 'other' : 'new';
}
