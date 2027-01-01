// Counting and closing a market (lib/inventory/market.js): what the count means, booking stock and income once, taking it back.
import { productStock } from './product-stock.js';
import { freezeCost } from './product-costs.js';
import { settlePlaces } from './product-places.js';
import { whole } from './product-input.js';
import { nowIso, strictNumber } from '../core/input-values.js';
import { HttpError } from '../http/http-error.js';
import { vatRate } from '../billing/invoice-basics.js';
import { testActive } from '../billing/test-data.js';
import { round2 } from '../util/util.js';
import { MS_PER_DAY } from '../util/time-units.js';

/** @typedef {import('../core/types.js').Db} Db */
/** @typedef {import('../core/types.js').DbRow} DbRow */
/** @typedef {{ item: DbRow, rest: number, gifted: number, broken: number, sold: number }} Line */
/**
 * What the store lends to the closing.
 * @typedef {{ db: Db, transaction: (fn: () => any) => any, today: () => string, getSettings: () => Record<string, any>,
 *   marketOf: (id: number) => DbRow, openSeen: (id: number, body: Record<string, any>) => DbRow, itemsOf: (id: number) => DbRow[],
 *   variantThere: (id: unknown) => boolean, release: (id: number) => void, reserve: (id: number, market: string, items: DbRow[]) => void }} Store
 */

const MAX_MONEY = 1000000;
const CENTS = 100;
/** Booking kinds a closing makes, per field of a line. */
const BOOKED = /** @type {const} */ ([['sold', 'sold'], ['gifted', 'gift'], ['broken', 'scrap']]);

/** An amount of money, null if empty. @param {unknown} value @param {string} label @returns {number|null} */
export const money = (value, label) => {
  const n = strictNumber(value, label, { min: 0, max: MAX_MONEY });
  return n === null ? null : round2(n);
};

/** One counted line. @param {DbRow} item @param {Record<string, any>|undefined} row @returns {Line} */
function countedLine(item, row) {
  const rest = whole(row?.rest, 'Rest'), gifted = whole(row?.gifted, 'Verschenkt') ?? 0, broken = whole(row?.broken, 'Kaputt') ?? 0;
  if (rest === null) throw new HttpError(400, `Trag den Rest von „${item.name}“ ein, auch wenn es 0 ist`);
  const sold = Number(item.qty) - rest - gifted - broken;
  if (sold < 0) throw new HttpError(400, `„${item.name}“: Eingepackt waren nur ${item.qty}. Rest, verschenkt und kaputt sind zusammen mehr`);
  return { item, rest, gifted, broken, sold };
}

/**
 * What closing books: pieces and money. The income is the counted money (an empty field counts as 0); with both fields empty it is what the sold pieces should bring.
 * @param {DbRow[]} items
 * @param {Record<string, any>} body
 */
function settle(items, body) {
  const rows = new Map((Array.isArray(body.rows) ? body.rows : []).map((r) => [Number(r?.item_id), r]));
  const lines = items.map((item) => countedLine(item, rows.get(Number(item.id))));
  const cents = lines.reduce((sum, l) => sum + l.sold * Math.round(Number(l.item.price) * CENTS), 0);
  const cash = money(body.cash, 'Bargeld'), card = money(body.card, 'Kartenzahlungen');
  const expected = cents / CENTS, counted = cash === null && card === null ? null : round2((cash ?? 0) + (card ?? 0));
  return { lines, cash, card, expected_amount: expected, counted_amount: counted, diff_amount: counted === null ? null : round2(counted - expected),
    income_amount: counted ?? expected };
}

/**
 * Preview, close and take back.
 * @param {Store} store
 */
export function createMarketBooks({ db, transaction, today, getSettings, marketOf, openSeen, itemsOf, variantThere, release, reserve }) {
  /** @param {string} table @returns {number} */
  const topId = (table) => Number(db.prepare(`SELECT COALESCE(MAX(id), 0) AS n FROM ${table}`).get()?.n);

  /** The reservations still hold exactly what was packed (an older version of the app may have changed them). @param {number} id @param {DbRow[]} items */
  function checkReserved(id, items) {
    const sum = db.prepare("SELECT COALESCE(SUM(qty), 0) AS n FROM product_moves WHERE market_id = ? AND variant_id = ? AND kind = 'reserved'");
    const off = items.find((i) => variantThere(i.variant_id) && Number(sum.get(id, i.variant_id)?.n) !== i.qty);
    if (!off) return;
    throw new HttpError(409, `Für „${off.name}“ sind jetzt ${Number(sum.get(id, off.variant_id)?.n)} statt ${off.qty} Stück reserviert. `
      + 'Trag in der Kiste ein, was wirklich dabei ist (ohne schon Verkauftes), und speichere sie. Ist nichts mehr dabei, nimm das Teil heraus');
  }

  /** Book sold, given away and broken pieces. @param {DbRow} m @param {Line[]} lines @param {string} day @returns {void} */
  function bookLines(m, lines, day) {
    const insert = db.prepare(`INSERT INTO product_moves (variant_id, kind, qty, date, note, created_at, market_id) VALUES (?, ?, ?, ?, ?, ?, ?)`);
    for (const line of lines.filter((l) => variantThere(l.item.variant_id))) {
      for (const [field, kind] of BOOKED.filter(([f]) => line[f])) {
        freezeCost(db, Number(insert.run(line.item.variant_id, kind, line[field], day, `Markt: ${m.name}`, nowIso(), m.id).lastInsertRowid));
      }
      settlePlaces(db, productStock(db), Number(line.item.variant_id), day);
    }
  }

  /** The day the income counts: the day of the market, never later than today. @param {DbRow} m @returns {string} */
  const bookingDay = (m) => [String(m.date), today()].sort()[0];

  /** Entered later than the day after the market? @param {DbRow} m @returns {boolean} */
  const late = (m) => (Date.parse(today()) - Date.parse(String(m.date))) / MS_PER_DAY > 1;

  /** What closing would book. @param {number} id @param {Record<string, any>} body */
  function preview(id, body) {
    const result = settle(itemsOf(id), body), m = marketOf(id);
    const lines = result.lines.map(({ item, sold, rest, gifted, broken }) => ({ name: item.name, sold, rest, gifted, broken,
      gone: !variantThere(item.variant_id) }));
    return { ...result, lines, late: late(m) };
  }

  /** Book stock and income, exactly once. @param {number} id @param {Record<string, any>} body */
  function close(id, body) {
    const m = openSeen(id, body), items = itemsOf(id), result = settle(items, body);
    if (testActive(db)) throw new HttpError(409, 'Im Testmodus bleibt der Bestand, wie er ist.');
    checkReserved(id, items);
    const day = bookingDay(m), vat = vatRate({}, getSettings());
    transaction(() => {
      const movedFrom = topId('product_transfers');
      release(id);
      bookLines(m, result.lines, day);
      const counted = db.prepare('UPDATE market_items SET rest = ?, gifted = ?, broken = ? WHERE id = ?');
      for (const l of result.lines) counted.run(l.rest, l.gifted, l.broken, l.item.id);
      db.prepare(`UPDATE markets SET closed_at = ?, booked_on = ?, cash_amount = ?, card_amount = ?, income_amount = ?, vat_pct = ?, booked_top = ?,
        moved_from = ?, moved_top = ?, rev = rev + 1 WHERE id = ?`).run(nowIso(), day, result.cash, result.card, result.income_amount, vat,
        topId('product_moves'), movedFrom, topId('product_transfers'), id);
    });
    return preview(id, body);
  }

  /** Why a closing cannot be taken back; '' = it can. @param {DbRow} m @param {DbRow[]} items @returns {string} */
  function undoRefusal(m, items) {
    const gone = items.find((i) => !variantThere(i.variant_id));
    if (gone) return `„${gone.name}“ ist gelöscht. Hol es erst aus dem Papierkorb zurück`;
    const later = db.prepare(`SELECT 1 FROM product_moves WHERE variant_id = ?1 AND id > ?2 UNION ALL
      SELECT 1 FROM product_transfers WHERE variant_id = ?1 AND id > ?3 LIMIT 1`);
    const built = items.find((i) => later.get(Number(i.variant_id), Number(m.booked_top), Number(m.moved_top)));
    return built ? `Seit dem Abschluss wurde „${built.name}“ weiter gebucht. Zurücknehmen geht dann nicht mehr. Korrigiere mit einer Buchung` : '';
  }

  /** Take the closing back: the box is packed again. @param {number} id @returns {void} */
  function undo(id) {
    const m = marketOf(id), items = itemsOf(id);
    if (!m.closed_at) throw new HttpError(409, 'Dieser Markt ist nicht abgeschlossen');
    const why = undoRefusal(m, items);
    if (why) throw new HttpError(409, why);
    transaction(() => {
      db.prepare("DELETE FROM product_moves WHERE market_id = ? AND kind <> 'reserved'").run(id);
      const moved = db.prepare('DELETE FROM product_transfers WHERE variant_id = ? AND id > ? AND id <= ?');
      for (const i of items) moved.run(i.variant_id, m.moved_from, m.moved_top);
      db.prepare(`UPDATE markets SET closed_at = NULL, booked_on = NULL, cash_amount = NULL, card_amount = NULL, income_amount = NULL, vat_pct = NULL,
        booked_top = NULL, moved_from = NULL, moved_top = NULL, rev = rev + 1 WHERE id = ?`).run(id);
      db.prepare('UPDATE market_items SET rest = NULL, gifted = NULL, broken = NULL WHERE market_id = ?').run(id);
      reserve(id, String(m.name), items);
    });
  }

  return { preview, close, undo };
}
