// What the finished pieces cost (feature `product_stock`): a moving average per variant, in the order of the bookings. Nothing is stored as a sum:
// the prints assigned to a variant and the bookings by hand are replayed. Only a booking that takes pieces out keeps its cost (frozen), so a later
// print never changes what a project has paid for.
//   print          its stored cost (cost_total) divided by the good pieces; several products on one plate split it by grams if every row has a
//                  weight per piece, else by pieces. A print without a cost, and opening stock without a price, give pieces of unknown cost (never 0).
//   failed plate   no pieces, so no cost (the surcharge for failed prints is part of cost_total of the good ones, once)
//   taking out     a project takes its own pieces first (their cost is with its prints), then free pieces, then those of other projects; within
//                  each of these, pieces of unknown cost leave first, then pieces at the average
//   parts          a finished product costs the sum of its parts
import { goodPieces, grouped, printRows, OUT_KINDS } from './product-stock.js';
import { keptUntilChange } from '../util/change-cache.js';

/** @typedef {import('../core/types.js').Db} Db */
/** @typedef {import('../core/types.js').DbRow} DbRow record as SQLite returns it */
/** @typedef {Map<number, number>} Sources value by project that has the cost already with its prints (0 for pieces of unknown cost) */
/** @typedef {{ k: number, v: number, u: number, by: Sources }} Lot known pieces with value and unknown pieces of the same projects */
/** @typedef {{ lots: Map<string, Lot>, debt: number }} Pool lots by project (free pieces under ''), pieces missing */
/**
 * One booking to replay: the pieces of a print (`part`, `n`, `value`, `by`) or a booking by hand (`move`).
 * @typedef {{ key: string, move?: DbRow, part?: any, n?: any, value?: number|null, by?: Sources, basis?: string|null, print?: number }} Booking
 */
/** @typedef {{ known: number, unknown: number, value: number, by: Sources }} Taken */

/** @returns {Pool} */
const newPool = () => ({ lots: new Map(), debt: 0 });

/** Sum of a figure over lots. @param {Iterable<Lot>} lots @param {'k'|'v'|'u'} field @returns {number} */
const total = (lots, field) => [...lots].reduce((sum, lot) => sum + lot[field], 0);

/** Precision of piece counts; shares of lots would leave dust behind. */
const PRECISION = 1e6;

/** A number of pieces without the dust of the shares. @param {number} n @returns {number} */
const exact = (n) => Math.round(n * PRECISION) / PRECISION;

/** Order in which lots are taken: with a cost of the project, free ones, those of other projects. */
const OWN = 0, FREE = 1, OTHERS = 2;

/** Add part of the sources of another map. @param {Sources} into @param {Sources} from @param {number} share @returns {void} */
const addSources = (into, from, share) => { for (const [id, value] of from) into.set(id, (into.get(id) || 0) + value * share); };

/**
 * Put pieces into a pool; they first make up for pieces that are missing.
 * @param {Pool} pool
 * @param {number} n
 * @param {number|null} value
 * @param {Sources} [by]
 * @returns {void}
 */
function put(pool, n, value, by = new Map()) {
  const fill = Math.min(pool.debt, n), left = n - fill;
  pool.debt -= fill;
  if (!left) return;
  const owners = [...by.keys()].sort((a, b) => a - b).join(',');
  const lot = /** @type {Lot} */ (pool.lots.get(owners) || pool.lots.set(owners, { k: 0, v: 0, u: 0, by: new Map() }).get(owners));
  addSources(lot.by, by, value === null ? 0 : left / n);
  if (value === null) { lot.u += left; return; }
  lot.k += left;
  lot.v += value * (left / n);
}

/** Take up to `left` pieces from lots of the same rank, unknown ones first. @param {Lot[]} lots @param {number} left @param {Taken} got @returns {number} still open */
function takeFrom(lots, left, got) {
  for (const lot of lots) {
    const unknown = Math.min(lot.u, left);
    lot.u -= unknown;
    got.unknown += unknown;
    left -= unknown;
  }
  const have = exact(total(lots, 'k')), known = Math.min(have, left), share = have ? known / have : 0;
  for (const lot of lots) {
    const by = new Map();
    addSources(by, lot.by, share);
    addSources(lot.by, by, -1);
    addSources(got.by, by, 1);
    got.value += lot.v * share;
    lot.v -= lot.v * share;
    lot.k = exact(lot.k - lot.k * share);
  }
  got.known += known;
  return exact(left - known);
}

/**
 * Take pieces: those of the project first, then free ones, then those of other projects; what is missing becomes a debt.
 * @param {Pool} pool
 * @param {number} n
 * @param {unknown} [projectId] the project the pieces are for
 * @returns {Taken}
 */
function take(pool, n, projectId) {
  const got = { known: 0, unknown: 0, value: 0, by: new Map() }, own = Number(projectId) || 0;
  /** The place of a lot in the order. @param {Lot} lot */
  const rank = (lot) => { if (own && lot.by.has(own)) return OWN; return lot.by.size ? OTHERS : FREE; };
  let left = n;
  for (const at of [OWN, FREE, OTHERS]) left = takeFrom([...pool.lots.values()].filter((lot) => rank(lot) === at), left, got);
  for (const [owners, lot] of pool.lots) if (!lot.k && !lot.u) pool.lots.delete(owners);
  pool.debt += left;
  got.unknown += left;
  return got;
}

/** Cost of one piece, null without any known piece. @param {Pool} pool @returns {number|null} */
const average = (pool) => {
  const known = total(pool.lots.values(), 'k');
  return known ? total(pool.lots.values(), 'v') / known : null;
};

/** Pieces a pool holds. @param {Pool|undefined} pool @returns {number} */
const held = (pool) => (pool ? exact(total(pool.lots.values(), 'k') + total(pool.lots.values(), 'u')) : 0);

/**
 * One finished product from its parts, its cost unknown if that of one part is.
 * @param {Pool} done
 * @param {DbRow[]} parts
 * @param {Map<number, Pool>} stock
 * @param {number|undefined} owner project whose pieces go in first
 * @returns {void}
 */
function assembleOne(done, parts, stock, owner) {
  const by = new Map();
  let value = 0, unknown = false;
  for (const p of parts) {
    const got = take(/** @type {Pool} */ (stock.get(Number(p.id))), Number(p.per_product), owner);
    value += got.value;
    unknown = unknown || got.unknown > 0;
    addSources(by, got.by, 1);
  }
  put(done, 1, unknown ? null : value, by);
}

/**
 * Turn parts into finished products as soon as every part is there.
 * @param {Pool} done
 * @param {DbRow[]} parts
 * @param {Map<number, Pool>} stock
 * @param {number|undefined} owner
 * @returns {void}
 */
function assemble(done, parts, stock, owner) {
  const sets = Math.min(...parts.map((p) => Math.floor(held(stock.get(Number(p.id))) / Number(p.per_product))));
  for (let i = 0; i < sets; i++) assembleOne(done, parts, stock, owner);
}

/** Good pieces of an assignment and the weight that splits the cost of its plate. @param {Record<string, any>} row @returns {{ n: number, w: number }} */
function weigh(row) {
  const { count, waiting } = goodPieces(/** @type {any} */ (row));
  return { n: count, w: waiting ? Number(row.qty) : count };
}

/** The share of every assignment in the cost of its print, by grams when all rows of the plate have a weight. @param {Record<string, any>[]} rows
 * @returns {{ basis: 'grams'|'pieces', values: (number|null)[] }} */
function splitPlate(rows) {
  const weighed = rows.map(weigh), grams = rows.every((r) => Number(r.piece_g) > 0);
  const weights = weighed.map((x, i) => (grams ? x.w * Number(rows[i].piece_g) : x.w));
  const total = weights.reduce((sum, w) => sum + w, 0), cost = Number(rows[0].cost_total) || 0;
  return { basis: grams ? 'grams' : 'pieces', values: weights.map((w) => (cost > 0 && total > 0 ? (cost * w) / total : null)) };
}

/** Rows of every print with cost, project, booking time and weight per piece. @param {Db} db @returns {Map<number, Record<string, any>[]>} */
function plates(db) {
  const extra = `p.cost_total, p.project_id, p.created_at,
    CASE WHEN pp.product_part_id = 0 THEN (SELECT x.piece_g FROM products x JOIN product_variants v ON v.product_id = x.id WHERE v.id = pp.variant_id)
      ELSE (SELECT t.piece_g FROM product_parts t WHERE t.id = pp.product_part_id) END AS piece_g`;
  const map = new Map();
  for (const row of printRows(db, '1', [], extra)) map.set(Number(row.print_id), [...(map.get(Number(row.print_id)) || []), row]);
  return map;
}

/** Cost per good piece of every assignment with a known cost, by the number of the assignment. @param {Db} db @returns {Map<number, number>} */
export function printCostPerPiece(db) {
  const out = new Map();
  for (const rows of plates(db).values()) {
    const { values } = splitPlate(rows);
    rows.forEach((row, i) => {
      const { n } = weigh(row);
      if (n && values[i] !== null) out.set(Number(row.id), /** @type {number} */ (values[i]) / n);
    });
  }
  return out;
}

/** Sort key of a booking: day, then the moment it was entered. @param {unknown} date @param {unknown} created @param {number} rank @returns {string} */
const sortKey = (date, created, rank) => `${String(date).slice(0, 10)} ${String(created || '').replace('T', ' ')} ${rank}`;

/** Sort key of a booking by hand: after the prints of the same moment. @param {Record<string, any>} m @returns {string} */
const moveKey = (m) => sortKey(m.date, m.created_at, 1);

/** The print events of all variants. @param {Db} db @returns {Map<number, Record<string, any>[]>} variant -> events */
function printEvents(db) {
  const byVariant = new Map();
  for (const rows of plates(db).values()) {
    const split = splitPlate(rows);
    rows.forEach((row, i) => {
      const variant = Number(row.variant_id), list = byVariant.get(variant) || byVariant.set(variant, []).get(variant);
      const { n, w } = weigh(row);
      if (!n) return;
      const value = split.values[i] === null ? null : split.values[i] * (n / w);
      list.push({ key: sortKey(row.date, row.created_at, 0), print: Number(row.print_id), part: Number(row.product_part_id), n, value,
        by: row.project_id ? new Map([[Number(row.project_id), value ?? 0]]) : new Map(), basis: rows.length > 1 ? split.basis : null });
    });
  }
  return byVariant;
}

/** Apply one booking by hand to the finished products. @param {Pool} done @param {Record<string, any>} m @returns {void} */
function applyMove(done, m) {
  const qty = Number(m.qty);
  if (m.kind === 'opening') put(done, qty, m.unit_cost === null ? null : qty * Number(m.unit_cost));
  else if (m.kind === 'correction' && qty > 0) put(done, qty, average(done) === null ? null : qty * Number(average(done)));
  else if (m.kind === 'correction') take(done, -qty);
  else if (OUT_KINDS.includes(m.kind)) take(done, qty, m.project_id);
}

/**
 * Replay the bookings of one variant.
 * @param {DbRow[]} parts parts of the product
 * @param {Record<string, any>[]} prints print events of the variant
 * @param {DbRow[]} moves bookings of the variant
 * @param {(done: Pool, key: string) => boolean} [stop] asked before each booking: is the state wanted reached?
 * @returns {Pool} the finished products at the end, or where `stop` ended the replay
 */
function replay(parts, prints, moves, stop = () => false) {
  const done = newPool(), stock = new Map();
  /** @type {Booking[]} */
  const events = [.../** @type {Booking[]} */ (prints), ...moves.map((m) => ({ key: moveKey(m), move: m }))].sort((a, b) => a.key.localeCompare(b.key));
  /** Put the pieces of a print or of a taken-over part into the right pool. @param {number} part @param {number} n @param {number|null} value @param {Sources} by */
  const add = (part, n, value, by) => {
    if (!part) { put(done, n, value, by); return; }
    put(stock.get(part) || stock.set(part, newPool()).get(part), n, value, by);
    if (parts.length) assemble(done, parts, stock, by.keys().next().value);
  };
  for (const e of events) {
    if (stop(done, e.key)) break;
    const m = e.move;
    if (!m) add(e.part, e.n, /** @type {number|null} */ (e.value), /** @type {Sources} */ (e.by));
    else if (m.kind === 'opening' && Number(m.product_part_id)) add(Number(m.product_part_id), Number(m.qty), m.unit_cost === null ? null : m.qty * m.unit_cost, new Map());
    else applyMove(done, m);
  }
  return done;
}

/**
 * Where a replay for the cost of one booking ends: at its place by date. As long as fewer pieces are there than it takes, it goes on, because
 * pieces that were entered later make up for the missing ones.
 * @param {DbRow} m the booking
 * @returns {(done: Pool, key: string) => boolean}
 */
const reached = (m) => (done, key) => key.localeCompare(moveKey(m)) > 0 && held(done) >= Number(m.qty);

/**
 * The inputs of the replay, loaded once.
 * @param {Db} db
 * @returns {(variant: { id: unknown, product_id: unknown }, before?: DbRow) => { pool: Pool, prints: Record<string, any>[] }} `before`: only as far
 *   as this booking, without it
 */
function replayer(db) {
  const prints = printEvents(db), moves = grouped(db.prepare('SELECT * FROM product_moves ORDER BY id').all(), 'variant_id');
  const parts = grouped(db.prepare('SELECT * FROM product_parts ORDER BY id').all(), 'product_id');
  return (variant, before) => {
    const own = prints.get(Number(variant.id)) || [];
    const booked = (moves.get(Number(variant.id)) || []).filter((m) => m.id !== before?.id);
    return { pool: replay(parts.get(Number(variant.product_id)) || [], own, booked, before && reached(before)), prints: own };
  };
}

/** Cost per good piece for the smallest and the largest number of pieces printed of one thing, if they differ. @param {Record<string, any>[]} prints
 * @returns {{ pieces: number, per_piece: number }[]} */
function plateSizes(prints) {
  const sizes = new Map();
  for (const e of prints.filter((x) => x.value !== null && x.basis === null)) {
    const at = sizes.get(e.n) || { value: 0, n: 0 };
    sizes.set(e.n, { value: at.value + e.value, n: at.n + e.n });
  }
  if (sizes.size < 2) return [];
  return [Math.max(...sizes.keys()), Math.min(...sizes.keys())].map((pieces) => ({ pieces, per_piece: sizes.get(pieces).value / sizes.get(pieces).n }));
}

/** The kind of split on shared plates, null without one. @param {Record<string, any>[]} prints @returns {'grams'|'pieces'|null} */
function shareBasis(prints) {
  if (prints.some((e) => e.basis === 'pieces')) return 'pieces';
  return prints.some((e) => e.basis === 'grams') ? 'grams' : null;
}

/**
 * Replaying every booking for every question about a project would slow down with each booking: the result is kept per database until something changes.
 * @template T
 * @param {(db: Db) => T} compute
 * @returns {(db: Db) => T} callers share the result and only read it
 */
function keptPerDb(compute) {
  /** @type {WeakMap<Db, () => T>} */
  const kept = new WeakMap();
  return (db) => {
    const known = kept.get(db) || keptUntilChange(db, () => '', () => compute(db));
    kept.set(db, known);
    return known();
  };
}

/** The cost figures of every variant. */
export const variantCosts = keptPerDb(computeVariantCosts);
/** What the reserved pieces would cost if handed over now. */
export const reservedCosts = keptPerDb(computeReservedCosts);

/**
 * The calculation behind variantCosts.
 * @param {Db} db
 * @returns {Map<number, { unit_cost: number|null, value: number, unknown_cost: number, plates: { pieces: number, per_piece: number }[],
 *   share_basis: 'grams'|'pieces'|null }>}
 */
function computeVariantCosts(db) {
  const run = replayer(db), out = new Map();
  for (const v of db.prepare('SELECT id, product_id FROM product_variants').all()) {
    const { pool, prints } = run(/** @type {any} */ (v));
    const lots = [...pool.lots.values()], value = Math.round(total(lots, 'v') * CENTS) / CENTS;
    out.set(Number(v.id), { unit_cost: average(pool), value, unknown_cost: total(lots, 'u'),
      plates: plateSizes(prints), share_basis: shareBasis(prints) });
  }
  return out;
}

const CENTS = 100;

/**
 * Keep the cost of a booking: the average at its place among the others, so that a booking changed or entered later costs the same as one entered
 * in time. A booking that takes nothing out has no frozen cost (the price of
 * opening stock stays as entered).
 * @param {Db} db
 * @param {number} moveId
 * @returns {void}
 */
export function freezeCost(db, moveId) {
  const m = db.prepare('SELECT * FROM product_moves WHERE id = ?').get(moveId);
  if (!m) return;
  if (!OUT_KINDS.includes(String(m.kind))) { keepCost(db, moveId, { per: /** @type {any} */ (m.kind === 'opening' ? m.unit_cost : null) }); return; }
  keepCost(db, moveId, costInPlace(db, m));
}

/** Store the figures of a booking. @param {Db} db @param {unknown} id @param {Record<string, number|null|undefined>} c @returns {void} */
const keepCost = (db, id, { per = null, unknown = null, own = null, elsewhere = null }) => {
  db.prepare('UPDATE product_moves SET unit_cost = ?, cost_unknown = ?, cost_own = ?, cost_elsewhere = ? WHERE id = ?')
    .run(per, unknown, own, elsewhere, /** @type {number} */ (id));
};

/** What a booking that takes out costs at its place among the others. @param {Db} db @param {DbRow} m @returns {ReturnType<typeof priced>} */
const costInPlace = (db, m) => priced(take(replayer(db)(variantOf(db, m.variant_id), m).pool, Number(m.qty), m.project_id), m.project_id);

/** Two cost figures of a booking are the same up to the dust of the shares. @param {object} a @param {object} b @returns {boolean} */
const sameCost = (a, b) => Object.entries(a).every(([key, value]) => Math.abs(Number(value) - Number(b[/** @type {keyof typeof b} */ (key)])) < 1 / PRECISION);

/**
 * A print moves to another project. Whose pieces are whose changes with it, so every booking that took pieces of its variants and now costs
 * something else gets the new figures. Project and stock keep adding up. Invoices are not touched: they never read these figures.
 * @param {Db} db
 * @param {number} printId
 * @param {() => void} move changes the project of the print
 * @returns {void}
 */
export function recostAround(db, printId, move) {
  const booked = db.prepare(`SELECT * FROM product_moves WHERE kind IN (${OUT_KINDS.map(() => '?').join(',')})
    AND variant_id IN (SELECT variant_id FROM print_products WHERE print_id = ?) ORDER BY id`).all(...OUT_KINDS, printId);
  const before = booked.map((m) => costInPlace(db, m));
  move();
  booked.forEach((m, i) => {
    const now = costInPlace(db, m);
    if (!sameCost(now, before[i])) keepCost(db, m.id, now);
  });
}

/** The variant of a booking; a booking always has its variant. @param {Db} db @param {unknown} id @returns {any} */
const variantOf = (db, id) => db.prepare('SELECT id, product_id FROM product_variants WHERE id = ?').get(/** @type {number} */ (id));

/**
 * What taken pieces cost a project: the cost that project already has with its prints is left out, so it is not counted twice.
 * @param {{ known: number, unknown: number, value: number, by: Sources }} got
 * @param {unknown} projectId
 * @returns {{ per: number|null, unknown: number, own: number, elsewhere: number }}
 */
function priced(got, projectId) {
  const own = projectId ? got.by.get(Number(projectId)) || 0 : 0;
  const elsewhere = [...got.by].filter(([id]) => projectId && id !== Number(projectId)).reduce((sum, [, value]) => sum + value, 0);
  return { per: got.known ? (got.value - own) / got.known : null, unknown: got.unknown, own, elsewhere };
}

/**
 * What the reserved pieces would cost if handed over now, in the order of the reservations. Nothing is stored.
 * @param {Db} db
 * @returns {Map<number, ReturnType<typeof priced>>} by the number of the booking
 */
function computeReservedCosts(db) {
  const run = replayer(db), pools = new Map(), out = new Map();
  for (const m of db.prepare("SELECT * FROM product_moves WHERE kind = 'reserved' ORDER BY id").all()) {
    const variant = Number(m.variant_id);
    if (!pools.has(variant)) pools.set(variant, run(variantOf(db, variant)).pool);
    out.set(Number(m.id), priced(take(pools.get(variant), Number(m.qty), m.project_id), m.project_id));
  }
  return out;
}
