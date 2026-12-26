// Material for the queue: small parts that a planned print needs (heat-set inserts, magnets …).
// Per entry: parts from the bill of materials of the library model (per print) + own parts (per print), times the entry's count.
// From that: demand of all open entries against stock, missing items onto the shopping list, book off consumption.
import { readNumber, nowIso, strictNumber } from '../core/input-values.js';
import { mustExist } from '../http/http-error.js';
import { putPartOnList } from '../inventory/small-part-list.js';

/** at most this many own parts per entry */
const MAX_OWN_PARTS = 100;
const MAX_PART_QTY = 100000;
/** Most prints one booking can cover */
const MAX_PRINTS = 999;
/** Amounts in the demand list to two decimal places */
const ROUND_FACTOR = 100;

/** Round demand/shortfall to two decimal places. @param {number} value @returns {number} */
const round = (value) => Math.round(value * ROUND_FACTOR) / ROUND_FACTOR;

/** Own parts of all queue entries, read once. @param {import('../core/types.js').Db} db @returns {Map<number, any[]>} entry → rows */
function ownByEntry(db) {
  const own = new Map();
  for (const l of db.prepare('SELECT pp.planned_id, pp.part_id, pp.qty, x.name, x.unit, x.stock FROM planned_parts pp JOIN parts x ON x.id = pp.part_id').all()) {
    const list = own.get(l.planned_id);
    if (list) list.push(l); else own.set(l.planned_id, [l]);
  }
  return own;
}

/**
 * Material of the queue and routes /api/planned/…/parts.
 * @param {import('../inventory/stock-workshop.js').StockWorkbenchContext} ctx
 * @param {{ partMove: (id: number, delta: unknown, reason: unknown) => object, bomOf: (modelId: number) => any[] }} parts
 * @returns {{ handleRoutes: (req: any, res: any, action: string, sub: string, id: number|null) => Promise<boolean> }}
 */
export function createQueuesMaterial({ db, transaction, HttpError, send, readBody }, { partMove, bomOf }) {
  /** Own parts of an entry (in addition to the model's bill of materials). @param {number} plannedId @returns {any[]} */
  const ownParts = (plannedId) => db.prepare(`SELECT pp.part_id, pp.qty, x.name, x.unit, x.stock FROM planned_parts pp JOIN parts x ON x.id = pp.part_id
    WHERE pp.planned_id = ? ORDER BY sortkey(x.name)`).all(plannedId);

  /**
   * Material of an entry: model with bill of materials, own parts, times = number of prints of the entry, those already ticked off
   * included (qty is what is still open, the last copy stays in qty when the entry is done). used_at = last booking.
   * @param {number} plannedId
   * @returns {{ id: number, name: string, times: number, printed: number, open: number, used_at: string|null, model: object|null, own: any[] }}
   */
  function plannedParts(plannedId) {
    const p = mustExist(db.prepare('SELECT id, name, qty, ticked_qty, model_id, done, parts_used_at FROM planned_prints WHERE id = ?').get(plannedId),
      'Eintrag nicht gefunden');
    const model = p.model_id ? db.prepare('SELECT id, name FROM models WHERE id = ?').get(p.model_id) : null;
    const own = ownParts(plannedId);
    const open = p.done ? 0 : p.qty || 1, printed = (p.ticked_qty || 0) + (p.done ? p.qty || 1 : 0);
    return { id: p.id, name: p.name, times: printed + open, printed, open, used_at: p.parts_used_at,
      model: model ? { id: model.id, name: model.name, parts: bomOf(model.id) } : null, own };
  }

  /**
   * Replace an entry's own parts (unknown parts and amounts ≤ 0 are dropped).
   * @param {number} plannedId
   * @param {unknown} items [{ part_id, qty }]
   * @returns {object} material like plannedParts
   */
  function plannedPartsSave(plannedId, items) {
    if (!db.prepare('SELECT 1 FROM planned_prints WHERE id = ?').get(plannedId)) throw new HttpError(404, 'Eintrag nicht gefunden');
    transaction(() => {
      db.prepare('DELETE FROM planned_parts WHERE planned_id = ?').run(plannedId);
      for (const item of (Array.isArray(items) ? items : []).slice(0, MAX_OWN_PARTS)) {
        const partId = readNumber(item.part_id, 1), qty = strictNumber(item.qty, 'Anzahl', { min: 0, max: MAX_PART_QTY });
        if (partId && qty && db.prepare('SELECT 1 FROM parts WHERE id = ?').get(partId)) {
          db.prepare('INSERT OR REPLACE INTO planned_parts (planned_id, part_id, qty) VALUES (?, ?, ?)').run(plannedId, partId, qty);
        }
      }
    });
    return plannedParts(plannedId);
  }

  /**
   * Demand per open entry (amount already times the number of prints).
   * @returns {Record<string, { part_id: number, name: string, unit: string, qty: number }[]>} entry → rows
   */
  function needsPerEntry() {
    /** @type {Record<string, { part_id: number, name: string, unit: string, qty: number }[]>} */
    const perEntry = {};
    const own = ownByEntry(db), boms = new Map();
    /** Bill of materials of a model, read once per model. @param {number} id */
    const modelLines = (id) => boms.get(id) ?? boms.set(id, bomOf(id)).get(id);
    for (const p of db.prepare('SELECT id, qty, model_id FROM planned_prints WHERE done = 0').all()) {
      const lines = [...(p.model_id ? modelLines(p.model_id) : []), ...(own.get(p.id) ?? [])];
      if (lines.length) perEntry[p.id] = lines.map((l) => ({ part_id: l.part_id, name: l.name, unit: l.unit, qty: l.qty * (p.qty || 1) }));
    }
    return perEntry;
  }

  /**
   * Demand of all open entries together against stock; per entry a short list for the display.
   * @returns {{ needs: any[], items: Record<string, any[]> }}
   */
  function plannedNeeds() {
    const perEntry = needsPerEntry();
    const total = new Map();
    for (const line of Object.values(perEntry).flat()) {
      const n = total.get(line.part_id) || { part_id: line.part_id, name: line.name, unit: line.unit, need: 0 };
      n.need += line.qty;
      total.set(line.part_id, n);
    }
    const stock = new Map(db.prepare('SELECT id, stock, url, price FROM parts').all().map((x) => [x.id, x]));
    const stockOf = (partId) => (stock.get(partId) || { stock: 0 }).stock;
    const needs = [...total.values()].map((n) => ({ ...n, need: round(n.need), stock: stockOf(n.part_id), missing: Math.max(0, round(n.need - stockOf(n.part_id))) }))
      .sort((a, b) => b.missing - a.missing || a.name.localeCompare(b.name, 'de'));
    // per entry: does the stock suffice? (simply per part against the total stock)
    const items = Object.fromEntries(Object.entries(perEntry).map(([id, lines]) => [id, lines.map((x) => ({ ...x, ok: stockOf(x.part_id) >= x.qty }))]));
    return { needs, items };
  }

  /**
   * Put a missing part onto the shopping list (amount = shortfall, rounded up).
   * If it is already on it, the amount is only raised if it is too small.
   * @param {{ part_id: number, missing: number }} need
   * @returns {boolean} true if something on the shopping list changed
   */
  function shopMissingPart(need) {
    const p = db.prepare('SELECT * FROM parts WHERE id = ?').get(need.part_id);
    const qty = Math.ceil(need.missing);
    return putPartOnList(db, p, qty, `Kleinteil (${p.unit}) für die Warteschlange`);
  }

  /**
   * All missing parts onto the shopping list.
   * @returns {{ added: number }} this many entries were newly created or raised
   */
  function plannedShop() {
    const { needs } = plannedNeeds();
    let added = 0;
    for (const need of needs.filter((y) => y.missing > 0)) if (shopMissingPart(need)) added++;
    return { added };
  }

  /**
   * Book off an entry's consumption (after printing/assembling). Once per entry so that a double click
   * does not book twice; again only explicitly (again). All in one transaction.
   * @param {number} plannedId
   * @param {boolean} [again]
   * @param {unknown} [count] prints to book for; without it all of the entry
   * @returns {{ used: number }} number of booked rows
   */
  function plannedUse(plannedId, again = false, count = null) {
    const material = plannedParts(plannedId);
    const times = strictNumber(count, 'Anzahl', { min: 1, max: MAX_PRINTS, whole: true }) ?? material.times;
    const entry = db.prepare('SELECT parts_used_at FROM planned_prints WHERE id = ?').get(plannedId);
    if (entry && entry.parts_used_at && !again) {
      throw Object.assign(new HttpError(409, `Schon abgebucht am ${new Date(entry.parts_used_at).toLocaleDateString('de-DE')}. Noch einmal abbuchen?`),
        { reason: 'already_booked' });
    }
    const lines = [...(material.model ? material.model.parts : []), ...material.own];
    transaction(() => {
      for (const line of lines) partMove(line.part_id, -line.qty * times, `${times}× ${material.name}`);
      db.prepare('UPDATE planned_prints SET parts_used_at = ? WHERE id = ?').run(nowIso(), plannedId);
    });
    return { used: lines.length };
  }

  /**
   * Routes: planned/<id>/parts (GET/PUT), planned/<id>/parts-use, planned/parts-needs, planned/parts-shop.
   * Everything else about the queue is answered by the core (lib/http/routes-printer.js, returns false).
   * @param {any} req
   * @param {any} res
   * @param {string} action second path part
   * @param {string} sub third path part
   * @param {number|null} id second path part as a number
   * @returns {Promise<boolean>}
   */
  async function handleRoutes(req, res, action, sub, id) {
    const method = req.method;
    if (id && sub === 'parts' && method === 'GET') { send(res, 200, plannedParts(id)); return true; }
    if (id && sub === 'parts' && method === 'PUT') { send(res, 200, plannedPartsSave(id, (await readBody(req)).items)); return true; }
    if (id && sub === 'parts-use' && method === 'POST') { const body = await readBody(req); send(res, 200, plannedUse(id, !!body.again, body.times)); return true; }
    if (action === 'parts-needs' && method === 'GET') { send(res, 200, plannedNeeds()); return true; }
    if (action === 'parts-shop' && method === 'POST') { send(res, 200, plannedShop()); return true; }
    return false;
  }

  return { handleRoutes };
}
