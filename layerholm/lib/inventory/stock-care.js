// Core › stock care: drying log, empty spool stock including routes /api/emptyspools/…, empty spool weight per manufacturer.
// Core parts createDryingAndEmptySpools, createEmptySpoolsWeight, createEmptySpoolsRoutes (lib/core/core.js).
// Variety profile: lib/inventory/variety-profile.js · stocktaking: lib/inventory/stocktaking.js.
import { TARE_DEFAULTS } from '../db/schema.js';
import { makerKey } from './color-tables.js';
import { spelledPlaces } from '../db/place-spelling.js';
import { DEFAULT_SPOOL_G, round2, errorText, isSampleSize, SAMPLE_MAX_G, dayOrToday } from '../util/util.js';
import { checkPastDates } from '../db/expense-dates.js';
import { readQuantity, strictNumber } from '../core/input-values.js';
import { MS_PER_MINUTE } from '../util/time-units.js';
import { mustExist, mustChange } from '../http/http-error.js';
import { cutText } from '../../shared/cut-text.js';

/**
 * What createDryingAndEmptySpools registers in the core (areas see core in lib/core/core.js).
 * @typedef {object} CoreDryingAndEmptySpools
 * @property {(spoolId: number, { date, minutes, temp, source, place, wh, note }: { date: string; minutes?: number | null; temp?: number | null; source?: string;
 *   place?: string | null; wh?: number | null; note?: string | null; }) => number} dryLogAdd drying into the log;
 *   not twice on the same day (a missing duration is added).
 * @property {(body: JsonBody) => { ok: boolean; }} dryLogSave enter drying by hand (one or more spools).
 * @property {(id: number) => DbRow[]} dryLogOf drying log of a spool, newest first.
 * @property {() => { items: DbRow[]; log: DbRow[]; total: number; reusable: number; sold: DbRow; disposed: number; booked?: boolean;
 *   }} emptyList empty spool stock with refills per variety, history and totals.
 * @property {(body: JsonBody) => { kind: string; count: number; amount: number | null; }} emptyOut
 * @property {(body: JsonBody, id?: number | null) => DbRow} emptySave create or change an empty spool variety (a changed count goes into the log).
 * @property {(id: number, delta: number | string, reason: string, spoolId?: number | null) => DbRow} emptyMove change the count of an empty spool variety and log it.
 * @property {(s: DbRow) => void} onSpoolEmptied
 * @property {(spoolId: number) => void} onSpoolRevived a booked-out spool is in use again, its empty spool leaves the stock.
 * @property {(spoolId: number) => void} onSpoolEmptiedAgain a returned spool is empty again (trash restore).
 * @property {() => void} syncReels match the reusable spools with refills and samples.
 * @property {(s: DbRow) => void} reelGiveBack the spool a sample is wound on goes back into the stock.
 * @property {(existing: DbRow, rec: Record<string, any>) => void} checkReelChoice check the choice of the spool of a sample.
 */
/** @typedef {import('../core/types.js').DbRow} DbRow */
/** @typedef {import('../core/types.js').JsonBody} JsonBody */
/** @typedef {import('../core/types.js').ApiRoute} ApiRoute */
/** @typedef {import('../core/core.js').Core} Core */

/**
 * What the matching of spools from the empty spool stock needs.
 * @typedef {object} ReelDeps
 * @property {import('../core/types.js').Db} db
 * @property {(table: string, id: number) => DbRow|undefined} getRow
 * @property {() => string} today
 * @property {(work: () => any) => any} transaction
 * @property {new (status: number, message: string) => Error} HttpError
 */

/**
 * One spool leaves the stock or comes back, with its line in the history.
 * @param {ReelDeps} x
 * @param {number} emptyId variety
 * @param {number} delta -1 or +1
 * @param {{ reason: string, spoolId: number }} line
 * @returns {void}
 */
function reelBook({ db, today }, emptyId, delta, { reason, spoolId }) {
  db.prepare('UPDATE empty_spools SET count = count + ? WHERE id = ?').run(delta, emptyId);
  db.prepare('INSERT INTO empty_spool_log (empty_id, date, delta, reason, spool_id) VALUES (?, ?, ?, ?, ?)').run(emptyId, today(), delta, reason, spoolId);
}

/**
 * The reusable spool a refill goes on: same maker (spelling aside, "BambuLab" = "Bambu Lab") and size, the variety with the most in stock.
 * @param {import('../core/types.js').Db} db
 * @param {DbRow} s roll
 * @returns {DbRow|undefined} row from empty_spools
 */
export function reelFor(db, s) {
  const maker = makerKey(s.manufacturer);
  return db.prepare('SELECT * FROM empty_spools WHERE size_g = ? AND reusable = 1 ORDER BY count DESC, id').all(s.weight_g || DEFAULT_SPOOL_G)
    .find((e) => makerKey(e.manufacturer) === maker);
}

/**
 * The spool a sample or refill was on goes back into the stock (used up, taken off, deleted).
 * @param {ReelDeps} x
 * @param {DbRow} s roll (on_reel is set to 0 in the object too)
 * @param {string} [reason] for the log
 * @returns {void}
 */
function sampleReelBack(x, s, reason) {
  const reel = s.reel_id || (s.refill ? reelFor(x.db, s)?.id : 0); // refills loaded before 31.12.2026 do not say which spool they are on
  if (!s.on_reel || !reel) return;
  const why = reason || (s.refill ? 'refill_used_up' : isSampleSize(s.weight_g) ? 'sample_freed' : 'refill_removed');
  if (x.getRow('empty_spools', reel)) reelBook(x, reel, 1, { reason: why, spoolId: s.id });
  x.db.prepare('UPDATE spools SET on_reel = 0 WHERE id = ?').run(s.id);
  s.on_reel = 0;
}

// Samples on a spool from the stock (reel_id, chosen by the user): the spool is away while the sample is there and comes back when it is used up.
// Works on the state, so every way that changes the status (also direct SQL, stocktaking, trash) is covered.
/** Match the chosen spools with the samples. @param {ReelDeps} x @returns {void} */
function syncSampleReels(x) {
  for (const s of x.db.prepare("SELECT * FROM spools WHERE reel_id > 0 AND on_reel = 0 AND status <> 'empty'").all()) {
    const e = x.getRow('empty_spools', s.reel_id);
    if (!e || e.count < 1) continue; // taken by someone else in the meantime: the list shows the true count
    reelBook(x, e.id, -1, { reason: s.refill ? 'refill_loaded' : 'sample_wound', spoolId: s.id });
    x.db.prepare('UPDATE spools SET on_reel = 1 WHERE id = ?').run(s.id);
  }
  for (const s of x.db.prepare("SELECT * FROM spools WHERE reel_id > 0 AND on_reel = 1 AND status = 'empty'").all()) sampleReelBack(x, s);
}

// Refills: an opened refill occupies a free reusable spool (−1, on_reel = 1) and takes over its empty weight; reel_id says which one, the
// user may choose another. From then on it is matched like a sample (syncSampleReels): used up, the same spool comes back.
/** Match reusable spools with the refill spools. @param {ReelDeps} x @returns {void} */
function syncRefills(x) {
  const free = x.db.prepare("SELECT * FROM spools WHERE refill = 1 AND on_reel = 0 AND status = 'opened' AND reel_id IS NULL AND COALESCE(weight_g, ?) > ?");
  for (const s of free.all(DEFAULT_SPOOL_G, SAMPLE_MAX_G)) {
    const e = reelFor(x.db, s);
    if (!e || e.count < 1) continue; // no free spool entered – hint in the empty spool list
    reelBook(x, e.id, -1, { reason: 'refill_loaded', spoolId: s.id });
    x.db.prepare('UPDATE spools SET on_reel = 1, reel_id = ?, tare_g = COALESCE(tare_g, ?) WHERE id = ?').run(e.id, e.tare_g ?? null, s.id);
  }
  for (const s of x.db.prepare("SELECT * FROM spools WHERE refill = 1 AND on_reel = 1 AND status = 'empty' AND reel_id IS NULL").all()) sampleReelBack(x, s);
}

/**
 * A new empty weight of a variety also counts for the rolls on it, unless they have one of their own.
 * @param {import('../core/types.js').Db} db
 * @param {DbRow} old variety before the change
 * @param {number|null} tare
 */
function reelWeightChanged(db, old, tare) {
  if (tare === null || tare === old.tare_g) return;
  db.prepare('UPDATE spools SET tare_g = ? WHERE reel_id = ? AND on_reel = 1 AND (tare_g IS NULL OR tare_g = ?)').run(tare, old.id, old.tare_g ?? null);
}

/**
 * The refill tick is taken away: the reusable spool it was on is free again, and its weight goes unless another one was typed.
 * @param {ReelDeps} x
 * @param {DbRow} existing roll before
 * @param {Record<string, any>} rec change (is adjusted)
 * @returns {void}
 */
function refillUnticked(x, existing, rec) {
  const reel = existing.reel_id ? x.getRow('empty_spools', existing.reel_id) : existing.on_reel ? reelFor(x.db, existing) : null;
  sampleReelBack(x, { ...existing }, 'refill_removed');
  rec.reel_id = null;
  const typed = 'tare_g' in rec && rec.tare_g !== existing.tare_g;
  if (!typed && reel && existing.on_reel && existing.tare_g === reel.tare_g) rec.tare_g = null;
}

/**
 * Check the answer "is the sample on a spool?" (reel_id) before it is saved. A spool taken before goes back first.
 * @param {ReelDeps} x
 * @param {DbRow} existing roll before
 * @param {Record<string, any>} rec change
 * @returns {void}
 * @throws {HttpError} 400 if the variety has no spool left or the empty weight is missing
 */
function sampleReelCheck(x, existing, rec) {
  // the refill tick goes; an API client may send the unchanged reel_id along
  const unticked = 'refill' in rec && existing.refill && !Number(rec.refill) && (!('reel_id' in rec) || rec.reel_id === existing.reel_id);
  if (unticked && existing.reel_id !== 0) return refillUnticked(x, existing, rec);
  if (!('reel_id' in rec)) return;
  const wanted = Number(rec.reel_id) || 0, same = wanted === existing.reel_id && !!existing.on_reel;
  if (wanted > 0 && !same) {
    const e = mustExist(x.getRow('empty_spools', wanted), 'Leerspulen-Sorte nicht gefunden');
    if (e.count < 1) throw new x.HttpError(400, 'Von dieser Leerspule ist keine mehr da');
  }
  if (wanted > 0 && !(Number(rec.tare_g ?? existing.tare_g) > 0)) throw new x.HttpError(400, 'Gewicht der leeren Spule eintragen');
  if (!same) sampleReelBack(x, { ...existing });
}

/**
 * The way back: a booked-out spool is in use again, or a returned one is empty again.
 * @param {import('../core/types.js').Db} db
 * @param {() => string} today YYYY-MM-DD
 * @returns {{ onSpoolRevived: (spoolId: number) => void, onSpoolEmptiedAgain: (spoolId: number) => void }}
 */
function createSpoolReturns(db, today) {
  /** One line in the empty spool log. @param {number} emptyId @param {number} delta @param {string} reason @param {number} spoolId @returns {void} */
  function logSpool(emptyId, delta, reason, spoolId) {
    db.prepare('INSERT INTO empty_spool_log (empty_id, date, delta, reason, spool_id) VALUES (?, ?, ?, ?, ?)').run(emptyId, today(), delta, reason, spoolId);
  }
  /** After PUT, undo, stocktaking or the credit of a print: the empty spool leaves the stock. @param {number} spoolId @returns {void} */
  function onSpoolRevived(spoolId) {
    for (const r of spoolBookings(db, spoolId).filter((x) => x.net > 0)) {
      if (db.prepare('UPDATE empty_spools SET count = count - 1 WHERE id = ? AND count > 0').run(r.empty_id).changes) logSpool(r.empty_id, -1, 'spool_returned', spoolId);
    }
  }
  /** A deleted print came back and the spool is empty again: take back what revival removed. @param {number} spoolId @returns {void} */
  function onSpoolEmptiedAgain(spoolId) {
    if (db.prepare("SELECT 1 FROM spools WHERE id = ? AND status = 'empty'").get(spoolId) === undefined || bookedSpool(db, spoolId)) return;
    const back = db.prepare("SELECT empty_id FROM empty_spool_log WHERE spool_id = ? AND reason = 'spool_returned' ORDER BY id DESC LIMIT 1").get(spoolId);
    if (back && db.prepare('UPDATE empty_spools SET count = count + 1 WHERE id = ?').run(back.empty_id).changes) logSpool(Number(back.empty_id), 1, 'spool_used_up', spoolId);
  }
  return { onSpoolRevived, onSpoolEmptiedAgain };
}

/**
 * Bookings of the empty spool of one spool: per variety the balance of "used up" and "returned".
 * @param {import('../core/types.js').Db} db
 * @param {number} spoolId
 * @returns {Array<Record<string, any>>} empty_id, net
 */
function spoolBookings(db, spoolId) {
  return db.prepare("SELECT empty_id, SUM(delta) AS net FROM empty_spool_log WHERE spool_id = ? AND reason IN ('spool_used_up', 'spool_returned') GROUP BY empty_id")
    .all(spoolId);
}
/** Is the spool of this spool in the stock right now? @param {any} db @param {number} spoolId @returns {boolean} */
const bookedSpool = (db, spoolId) => spoolBookings(db, spoolId).some((r) => r.net > 0);

/**
 * The matching of the empty spool stock with refills and samples.
 * @param {ReelDeps} x
 * @returns {{ syncReels: () => void, reelGiveBack: (s: DbRow) => void, checkReelChoice: (existing: DbRow, rec: Record<string, any>) => void }}
 */
function createReels(x) {
  /** Match the stock with samples and refills. Runs when showing the empty spools, when used up, after a change of a sample and every 5 min. @returns {void} */
  function syncReels() {
    try { x.transaction(() => { syncSampleReels(x); syncRefills(x); }); } catch (err) { console.error('Leerspulen-Abgleich:', errorText(err)); }
  }
  return { syncReels, reelGiveBack: (s) => sampleReelBack(x, s), checkReelChoice: (existing, rec) => sampleReelCheck(x, existing, rec) };
}

/** Heaviest empty spool in g */
const TARE_MAX_G = 3000;
/** Lines of an outflow of empty spools with a quantity; unreadable quantities are refused. @param {unknown} list */
const outflowItems = (list) => (Array.isArray(list) ? list : []).map((x) => ({ id: Number(x.id), qty: strictNumber(x.qty, 'Anzahl', { min: 0, whole: true }) || 0 }))
  .filter((x) => x.id && x.qty > 0);

/**
 * Size, count and empty weight of an empty spool variety; an empty field keeps the stored value (new: 1000 g, none), an empty weight means unknown.
 * @param {JsonBody} body
 * @param {DbRow|null|undefined} old stored variety
 * @returns {{ size: number, count: number, tare: number|null }}
 */
function emptyNumbers(body, old) {
  const size = strictNumber(body.size_g, 'Spulengröße (g)', { min: 1 }) ?? old?.size_g ?? DEFAULT_SPOOL_G;
  const count = strictNumber(body.count, 'Anzahl', { min: 0, whole: true }) ?? old?.count ?? 0;
  return { size: Math.round(size), count, tare: strictNumber(body.tare_g, 'Gewicht der leeren Spule (g)', { min: 1, max: TARE_MAX_G, whole: true }) };
}
/** Columns the empty spool tables got later. @param {import('../core/types.js').Db} db @returns {void} */
function emptySpoolColumns(db) {
  for (const [table, column] of [['empty_spool_log', 'amount'], ['empty_spools', 'tare_g']]) {
    if (!db.prepare(`PRAGMA table_info(${table})`).all().some((c) => c.name === column)) db.exec(`ALTER TABLE ${table} ADD COLUMN ${column} REAL`);
  }
}

/**
 * Drying log per spool and empty spool stock (reusable spools for refills, cardboard spools …).
 * @param {Core} core shared store of all core parts (see lib/core/core.js)
 * @returns {void}
 */
export function createDryingAndEmptySpools(core) {
  const { db, HttpError, today, parseNumber, getRow, transaction } = core;

  // ---------- Drying log per spool ----------
  db.exec(`CREATE TABLE IF NOT EXISTS dry_log (id INTEGER PRIMARY KEY AUTOINCREMENT, spool_id INTEGER NOT NULL, date TEXT NOT NULL, minutes INTEGER, temp INTEGER,
    source TEXT NOT NULL DEFAULT 'manual', place TEXT, wh REAL, note TEXT, created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP)`);
  /**
   * Drying into the log; not twice on the same day (a missing duration is added).
   * @param {number} spoolId
   * @param {{ date: string, minutes?: number|null, temp?: number|null, source?: string, place?: string|null, wh?: number|null, note?: string|null }} entry date = JJJJ-MM-TT
   * @returns {number} ID of the entry
   */
  function dryLogAdd(spoolId, { date, minutes = null, temp = null, source = 'manual', place = null, wh = null, note = null }) {
    // not twice on the same day (e.g. AMS reports and the button "dried today")
    const same = db.prepare('SELECT id, minutes FROM dry_log WHERE spool_id = ? AND date = ? ORDER BY id DESC LIMIT 1').get(spoolId, date);
    if (same && (source === 'manual' && minutes == null)) return same.id;
    if (same && same.minutes == null) { db.prepare('UPDATE dry_log SET minutes = ?, temp = ?, source = ?, place = ?, wh = ?, note = COALESCE(?, note) WHERE id = ?')
      .run(minutes, temp, source, place, wh, note, same.id); return same.id; }
    return Number(db.prepare('INSERT INTO dry_log (spool_id, date, minutes, temp, source, place, wh, note) VALUES (?, ?, ?, ?, ?, ?, ?, ?)').run(spoolId, date, minutes,
      temp, source, place, wh, note).lastInsertRowid);
  }
  /**
   * Enter drying by hand (one or more spools).
   * @param {JsonBody} body spool_id(s), date, hours bzw. minutes, temp, place, note
   * @returns {{ ok: boolean }}
   */
  function dryLogSave(body) {
    const ids = (Array.isArray(body.spool_ids) ? body.spool_ids : [body.spool_id]).map(Number).filter((x) => x > 0);
    if (!ids.length) throw new HttpError(400, 'Rolle angeben');
    const date = dayOrToday(body.date, HttpError); checkPastDates({ dried_at: date });
    const minutes = body.hours !== undefined && body.hours !== '' && body.hours !== null ? Math.round(parseNumber(body.hours) * 60) : body.minutes ?
      Math.round(Number(body.minutes)) : null;
    const temp = body.temp !== undefined && body.temp !== '' && body.temp !== null ? Math.round(parseNumber(body.temp)) : null;
    if ((minutes !== null && !(minutes > 0 && minutes < 10000)) || (temp !== null && !(temp > 20 && temp < 150))) throw new HttpError(400, 'Dauer oder Temperatur ungültig');
    const place = cutText(String(body.place || '').trim(), 60) || null, note = cutText(String(body.note || '').trim(), 200) || null;
    const spools = ids.map((id) => mustExist(getRow('spools', id), 'Rolle nicht gefunden'));
    for (const s of spools) {
      const id = s.id;
      dryLogAdd(id, { date, minutes, temp, source: 'manual', place, note });
      if (!s.dried_at || s.dried_at < date) db.prepare('UPDATE spools SET dried_at = ? WHERE id = ?').run(date, id);
    }
    return { ok: true };
  }
  /**
   * Drying log of a spool, newest first.
   * @param {number} id spool
   * @returns {DbRow[]}
   */
  const dryLogOf = (id) => db.prepare('SELECT * FROM dry_log WHERE spool_id = ? ORDER BY date DESC, id DESC').all(id);

  // ---------- Empty spool stock (reusable spools for refills, cardboard spools …) ----------
  db.exec(`CREATE TABLE IF NOT EXISTS empty_spools (id INTEGER PRIMARY KEY AUTOINCREMENT, manufacturer TEXT NOT NULL, name TEXT NOT NULL, size_g INTEGER NOT NULL DEFAULT 1000,
    reusable INTEGER NOT NULL DEFAULT 1, count INTEGER NOT NULL DEFAULT 0, location TEXT, auto_count INTEGER NOT NULL DEFAULT 1, notes TEXT,
    created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP)`);
  db.exec(`CREATE TABLE IF NOT EXISTS empty_spool_log (id INTEGER PRIMARY KEY AUTOINCREMENT, empty_id INTEGER NOT NULL, date TEXT NOT NULL, delta INTEGER NOT NULL,
    reason TEXT, spool_id INTEGER, created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP)`);
  try { emptySpoolColumns(db); } catch (e) { console.error('Empty spools:', errorText(e)); }
  // Refill = filament without its own spool: checkbox "refill" on the spool or on the shopping list (lib/db/schema.js takes over
  // the old detection via the text on first start)
  /**
   * Is the spool or entry a refill (without spool)?
   * @param {DbRow|null} s spool or entry of the shopping list
   * @returns {boolean}
   */
  const isRefillRow = (s) => !!(s && s.refill);
  const { syncReels, reelGiveBack, checkReelChoice } = createReels({ db, getRow, today, transaction, HttpError });
  setInterval(syncReels, 5 * MS_PER_MINUTE).unref();
  setTimeout(syncReels, 30000).unref();
  /**
   * Empty spool stock with refills per variety, history and totals.
   * @returns {{ items: DbRow[], log: DbRow[], total: number, reusable: number, sold: DbRow, disposed: number, booked?: boolean }} booked is only set by emptySpoolList
   */
  function emptyList() {
    syncReels();
    const rows = spelledPlaces(db, db.prepare('SELECT * FROM empty_spools ORDER BY sortkey(manufacturer), size_g, sortkey(name)').all());
    // Refills: new in stock and on the shopping list (soon need a reusable spool), currently in use (on a
    // spool) and opened without a free spool (then a spool is missing in the stock)
    const refills = db.prepare("SELECT manufacturer, weight_g, status, on_reel FROM spools WHERE refill = 1 AND status <> 'empty'").all();
    const refShop = db.prepare('SELECT manufacturer, qty FROM shopping WHERE COALESCE(wish, 0) = 0 AND refill = 1').all();
    const log = db.prepare('SELECT l.*, e.name, e.manufacturer FROM empty_spool_log l LEFT JOIN empty_spools e ON e.id = l.empty_id ORDER BY l.id DESC LIMIT 40').all();
    return { items: rows.map((r) => {
      /**
       * Does the refill spool belong to this reusable spool?
       * @param {DbRow} x Refill
       * @returns {boolean}
       */
      const m = (x) => makerKey(x.manufacturer) === makerKey(r.manufacturer) && (x.weight_g == null || (x.weight_g || DEFAULT_SPOOL_G) === r.size_g);
      const mine = refills.filter(m);
      return { ...r, refills_stock: mine.filter((x) => x.status === 'new').length, refills_in_use: mine.filter((x) => x.on_reel).length,
        refills_no_reel: r.reusable ? mine.filter((x) => x.status === 'opened' && !x.on_reel).length : 0,
        refills_shopping: refShop.filter((x) => makerKey(x.manufacturer) === makerKey(r.manufacturer)).reduce((n, x) => n + (Number(x.qty) || 1), 0) };
    }), log, total: rows.reduce((n, r) => n + r.count, 0), reusable: rows.filter((r) => r.reusable).reduce((n, r) => n + r.count, 0),
    sold: db.prepare("SELECT COALESCE(-SUM(delta), 0) AS n, COALESCE(SUM(amount), 0) AS eur FROM empty_spool_log WHERE reason LIKE 'sold%'").get(),
    disposed: db.prepare("SELECT COALESCE(-SUM(delta), 0) AS n FROM empty_spool_log WHERE reason LIKE 'disposed%'").get().n };
  }
  // Outflow: sold (with total proceeds) or disposed of – items [{ id, qty }]; the proceeds are distributed over the varieties by count
  /**
   * Book out empty spools (sold, disposed of, returned).
   * @param {JsonBody} body kind, items [{ id, qty }], amount, note
   * @returns {{ kind: string, count: number, amount: number|null }}
   */
  function emptyOut(body) {
    const kind = ['sold', 'disposed'].includes(body.kind) ? body.kind : null;
    if (!kind) throw new HttpError(400, 'Verkauft oder entsorgt?');
    const items = outflowItems(body.items);
    if (!items.length) throw new HttpError(400, 'Bei mindestens einer Sorte eine Anzahl eintragen');
    const total = items.reduce((n, x) => n + x.qty, 0);
    const amount = kind === 'sold' ? round2(strictNumber(body.amount, 'Betrag', { min: 0 }) || 0) : null;
    if (amount !== null && amount > 100000) throw new HttpError(400, 'Betrag unplausibel');
    const note = cutText(String(body.note || '').trim(), 60);
    return transaction(() => {
      let rest = amount;
      items.forEach((x, i) => {
        const e = mustExist(getRow('empty_spools', x.id), 'Leerspulen-Sorte nicht gefunden');
        if (x.qty > e.count) throw new HttpError(400, `${e.manufacturer} ${e.name}: nur ${e.count} da`);
        const share = amount === null ? null : i === items.length - 1 ? round2(rest) : round2(amount * x.qty / total);
        if (share !== null) rest -= share;
        db.prepare('UPDATE empty_spools SET count = count - ? WHERE id = ?').run(x.qty, x.id);
        db.prepare('INSERT INTO empty_spool_log (empty_id, date, delta, reason, amount) VALUES (?, ?, ?, ?, ?)').run(x.id, today(), -x.qty, note ? `${kind}: ${note}` :
          kind, share);
      });
      return { kind, count: total, amount };
    });
  }
  /**
   * Create or change an empty spool variety (a changed count goes into the log).
   * @param {JsonBody} input form; a change keeps what was not sent
   * @param {number|null} [id] without = new
   * @returns {DbRow}
   */
  function emptySave(input, id = null) {
    const old = id ? mustExist(getRow('empty_spools', id), 'Nicht gefunden') : null, body = { ...old, ...input }; // what was not sent stays
    const manufacturer = String(body.manufacturer || '').trim(), name = String(body.name || '').trim() || 'Leerspule';
    if (!manufacturer) throw new HttpError(400, 'Hersteller fehlt');
    const { size, count, tare } = emptyNumbers(body, old);
    const vals = [cutText(manufacturer, 60), cutText(name, 80), size, body.reusable === false || body.reusable === 0 ? 0 : 1, String(body.location || '').trim() || null,
      body.auto_count === false || body.auto_count === 0 ? 0 : 1, String(body.notes || '').trim() || null, tare];
    if (id) {
      db.prepare('UPDATE empty_spools SET manufacturer = ?, name = ?, size_g = ?, reusable = ?, location = ?, auto_count = ?, notes = ?, tare_g = ?, count = ? WHERE id = ?')
        .run(...vals, count, id);
      reelWeightChanged(db, old, tare);
      if (count !== old.count) db.prepare('INSERT INTO empty_spool_log (empty_id, date, delta, reason) VALUES (?, ?, ?, ?)').run(id, today(), count - old.count, 'corrected');
      return getRow('empty_spools', id);
    }
    const nid = Number(db.prepare('INSERT INTO empty_spools (manufacturer, name, size_g, reusable, location, auto_count, notes, tare_g, count) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)')
      .run(...vals, count).lastInsertRowid);
    if (count) db.prepare('INSERT INTO empty_spool_log (empty_id, date, delta, reason) VALUES (?, ?, ?, ?)').run(nid, today(), count, 'recorded');
    return getRow('empty_spools', nid);
  }
  /**
   * Change the count of an empty spool variety and log it.
   * @param {number} id
   * @param {number|string} delta plus: added, minus: used
   * @param {string} reason
   * @param {number|null} [spoolId]
   * @returns {DbRow} variety afterwards
   */
  function emptyMove(id, delta, reason, spoolId = null) {
    const e = mustExist(getRow('empty_spools', id), 'Nicht gefunden');
    const d = Math.round(Number(delta) || 0);
    if (!d) throw new HttpError(400, 'Anzahl angeben');
    if (e.count + d < 0) throw new HttpError(400, `Es sind nur ${e.count} da`);
    db.prepare('UPDATE empty_spools SET count = count + ? WHERE id = ?').run(d, id);
    db.prepare('INSERT INTO empty_spool_log (empty_id, date, delta, reason, spool_id) VALUES (?, ?, ?, ?, ?)').run(id, today(), d, cutText(String(reason || ''), 80) ||
      (d > 0 ? 'added' : 'used'), Number(spoolId) || null);
    return getRow('empty_spools', id);
  }
  // Spool empty: matching reusable spool (manufacturer + size, counts automatically) +1. Refill: the reusable spool it
  // was on becomes free again (matching syncReels) – a refill does not bring its own spool.
  /**
   * Spool that has become empty: take the empty spool into the stock.
   * @param {DbRow} s spool that has become empty
   * @returns {void}
   */
  function onSpoolEmptied(s) {
    try {
      if (bookedSpool(db, s.id)) return; if (isRefillRow(s) || s.reel_id != null || isSampleSize(s.weight_g)) { syncReels(); return; } // no spool of its own
      const e = db.prepare('SELECT * FROM empty_spools WHERE size_g = ? AND auto_count = 1 ORDER BY reusable DESC, id').all(s.weight_g || DEFAULT_SPOOL_G)
        .find((v) => makerKey(v.manufacturer) === makerKey(s.manufacturer));
      if (!e) return;
      db.prepare('UPDATE empty_spools SET count = count + 1 WHERE id = ?').run(e.id);
      db.prepare('INSERT INTO empty_spool_log (empty_id, date, delta, reason, spool_id) VALUES (?, ?, 1, ?, ?)').run(e.id, today(), 'spool_used_up', s.id);
    } catch (err) { console.error('Leerspulen:', errorText(err)); }
  }
  Object.assign(core, /** @satisfies {CoreDryingAndEmptySpools} */ ({
    dryLogAdd, dryLogSave, dryLogOf, emptyList, emptyOut, emptySave, emptyMove, onSpoolEmptied, ...createSpoolReturns(db, today),
    syncReels, reelGiveBack, checkReelChoice }));
}

/**
 * Own empty-spool weights of one roll size, one per maker: "BambuLab" and "Bambu Lab" are the same maker. Where both spellings have a value,
 * one that is not the preset wins (someone entered it), then the spelling "Bambu Lab".
 * @param {import('../core/types.js').Db} db
 * @param {number} size roll size in g (1000: table spool_tare)
 * @returns {Map<string, { manufacturer: string, grams: number }>} by makerKey
 */
export function ownTares(db, size) {
  const rows = size === DEFAULT_SPOOL_G ? db.prepare('SELECT manufacturer, grams FROM spool_tare').all()
    : db.prepare('SELECT manufacturer, grams FROM spool_tare_size WHERE weight_g = ?').all(size);
  /** @param {DbRow} r @returns {number} */
  const rank = (r) => (size === DEFAULT_SPOOL_G && TARE_DEFAULTS.some(([start, , g]) => makerKey(r.manufacturer).startsWith(start) && g === r.grams) ? 0 : 2)
    + (r.manufacturer === 'Bambu Lab' ? 1 : 0);
  return new Map(rows.sort((a, b) => rank(a) - rank(b)).map((r) => [makerKey(r.manufacturer), { manufacturer: String(r.manufacturer), grams: Number(r.grams) }]));
}

/**
 * The other spellings of this maker lose their own value for this size: the one just saved replaces them.
 * @param {import('../core/types.js').Db} db
 * @param {string} name spelling that stays
 * @param {number} size
 * @returns {void}
 */
function dropOtherSpellings(db, name, size) {
  const table = size === DEFAULT_SPOOL_G ? 'spool_tare' : 'spool_tare_size';
  const where = size === DEFAULT_SPOOL_G ? '' : ' AND weight_g = ?';
  const args = size === DEFAULT_SPOOL_G ? [] : [size];
  for (const r of db.prepare(`SELECT manufacturer FROM ${table} WHERE 1${where}`).all(...args)) {
    if (r.manufacturer !== name && makerKey(r.manufacturer) === makerKey(name)) db.prepare(`DELETE FROM ${table} WHERE manufacturer = ?${where}`).run(r.manufacturer, ...args);
  }
}

/**
 * The list of empty-spool weights needs one row per maker and size: the spelling "Bambu Lab" if anyone uses it, otherwise the one of the rolls.
 * @param {DbRow[]} used makers of the rolls: manufacturer, w
 * @param {DbRow[]} entered makers with an own value: manufacturer, weight_g
 * @returns {Map<string, { manufacturer: string, weight_g: number }>} by makerKey|size
 */
function tareRows(used, entered) {
  const rows = new Map();
  for (const r of [...used, ...entered]) {
    const weight_g = r.w ?? r.weight_g ?? DEFAULT_SPOOL_G, k = `${makerKey(r.manufacturer)}|${weight_g}`;
    if (!rows.has(k) || r.manufacturer === 'Bambu Lab') rows.set(k, { manufacturer: r.manufacturer, weight_g });
  }
  return rows;
}

/**
 * What createEmptySpoolsWeight registers in the core (areas see core in lib/core/core.js).
 * @typedef {object} CoreEmptySpoolWeight
 * @property {() => Record<string, any>[]} listTare empty spool weights per manufacturer and spool size (own value, otherwise filament database).
 * @property {(body: JsonBody) => Record<string, any>[]} saveTare save empty spool weights (all or nothing).
 */
/**
 * Empty spool weight per manufacturer and spool size (GET/PUT spool_tare, route in lib/http/routes-table.js).
 * @param {Core} core shared store of all core parts (see lib/core/core.js)
 * @returns {void}
 */
export function createEmptySpoolsWeight(core) {
  const { HttpError, db, transaction } = core;
  const { filamentDb: getFilamentDb } = core.late; // will only be created later: looked up at call time

  // ---------- Empty spool weight per manufacturer ----------
  // List of all manufacturers and spool sizes (from spools + entered values) with the weight of the empty spool.
  // 1 kg values are in spool_tare, other sizes (3 kg, 5 kg …) in spool_tare_size. If an own value is missing,
  // the most common value from the filament database (SpoolmanDB) applies for exactly this size.
  /**
   * Empty spool weights per manufacturer and spool size (own value, otherwise filament database).
   * @returns {Record<string, any>[]} manufacturer, weight_g, own, db, grams, src, spools …
   */
  function listTare() {
    const own1 = db.prepare('SELECT manufacturer, grams FROM spool_tare').all();
    const ownS = db.prepare('SELECT manufacturer, weight_g, grams FROM spool_tare_size').all();
    const used = db.prepare(`SELECT DISTINCT manufacturer, COALESCE(weight_g, ${DEFAULT_SPOOL_G}) AS w FROM spools WHERE manufacturer <> '' AND (status <> 'empty' OR
      COALESCE(weight_g, ${DEFAULT_SPOOL_G}) = ${DEFAULT_SPOOL_G}) AND COALESCE(is_sample, 0) = 0`).all();
    const counts = new Map();
    for (const r of db.prepare(`SELECT manufacturer, COALESCE(weight_g, ${DEFAULT_SPOOL_G}) AS w, COUNT(*) AS n FROM spools WHERE status <> 'empty' GROUP BY 1, 2`).all()) {
      const k = `${makerKey(r.manufacturer)}|${r.w}`;
      counts.set(k, (counts.get(k) || 0) + Number(r.n));
    }
    return [...tareRows(used, [...own1, ...ownS]).values()].map((x) => {
      const o = ownTares(db, x.weight_g).get(makerKey(x.manufacturer))?.grams ?? null;
      // a row with an own value (also the presets of a new installation) does not fetch the database
      const fdb = getFilamentDb().spoolWeight(x.manufacturer, x.weight_g, o == null);
      return { ...x, own: o, db: fdb ? fdb.grams : null, db_variants: fdb ? fdb.variants : 0,
        grams: o ?? (fdb ? fdb.grams : null), src: o != null ? 'own' : fdb ? 'db' : null,
        spools: counts.get(`${makerKey(x.manufacturer)}|${x.weight_g}`) || 0 };
    }).sort((p, q) => p.manufacturer.localeCompare(q.manufacturer, 'de', { sensitivity: 'base' }) || p.weight_g - q.weight_g);
  }
  /**
   * Save empty spool weights (all or nothing).
   * @param {JsonBody} body items [{ manufacturer, weight_g, grams }]
   * @returns {Record<string, any>[]} list afterwards (listTare)
   */
  function saveTare(body) {
    const items = Array.isArray(body && body.items) ? body.items : [];
    const up = db.prepare('INSERT INTO spool_tare (manufacturer, grams) VALUES (?, ?) ON CONFLICT(manufacturer) DO UPDATE SET grams = excluded.grams');
    const del = db.prepare('DELETE FROM spool_tare WHERE manufacturer = ?');
    const upS = db.prepare('INSERT INTO spool_tare_size (manufacturer, weight_g, grams) VALUES (?, ?, ?) ON CONFLICT(manufacturer, weight_g) DO UPDATE SET grams = excluded.grams');
    const delS = db.prepare('DELETE FROM spool_tare_size WHERE manufacturer = ? AND weight_g = ?');
    transaction(() => {
      for (const it of items) saveTareItem(it, { up, del, upS, delS });
    });
    return listTare();
  }
  /**
   * Save the empty spool weight of a manufacturer and a spool size (empty = delete own value).
   * 1 kg values are in spool_tare, other sizes in spool_tare_size.
   * @param {{manufacturer?: string, weight_g?: number|string, grams?: number|string|null}} it input
   * @param {{up: object, del: object, upS: object, delS: object}} stmts prepared statements
   * @returns {void}
   * @throws {HttpError} 400 for a spool weight outside 50–20000 g or an empty spool outside 0–3000 g
   */
  function saveTareItem(it, { up, del, upS, delS }) {
    const typed = String(it.manufacturer || '').trim();
    if (!typed) return;
    const w = Math.round(strictNumber(it.weight_g, `Rollengewicht ${typed}`) ?? DEFAULT_SPOOL_G);
    if (w < 50 || w > 20000) throw new HttpError(400, `Rollengewicht ${typed}: 50 bis 20000 g`);
    const name = ownTares(db, w).get(makerKey(typed))?.manufacturer ?? typed; // the spelling that holds the value
    const g = it.grams === null || it.grams === '' || it.grams === undefined ? null : Math.round(readQuantity(it.grams) ?? NaN);
    if (g !== null && (!Number.isFinite(g) || g < 0 || g > TARE_MAX_G)) throw new HttpError(400, `Leerspule ${name}: Gramm zwischen 0 und 3000`);
    dropOtherSpellings(db, name, w);
    if (w === DEFAULT_SPOOL_G) {
      if (g === null) del.run(name); else up.run(name, g);
      return;
    }
    if (g === null) delS.run(name, w); else upS.run(name, w, g);
  }

  Object.assign(core, /** @satisfies {CoreEmptySpoolWeight} */ ({ listTare, saveTare }));
}

/**
 * What createEmptySpoolsRoutes registers in the core (areas see core in lib/core/core.js).
 * @typedef {object} CoreEmptySpoolRoutes
 * @property {(route: ApiRoute) => Promise<boolean>} emptySpoolRoutes /api/emptyspools/…
 */
/**
 * API routes of the empty spool stock: list, create/change/delete varieties, change count, outflow, book the spool of a used-up spool.
 * @param {Core} core shared store of all core parts (see lib/core/core.js)
 * @returns {void}
 */
export function createEmptySpoolsRoutes(core) {
  const { HttpError, getRow, db, readBody, reply, emptyList, emptyOut, emptySave, emptyMove } = core;

  /**
   * Empty spool stock (with ?spool= for the variety of a spool).
   * @param {URL} url ?spool=
   * @returns {ReturnType<typeof emptyList>}
   */
  function emptySpoolList(url) {
    const list = emptyList();
    // ?spool=<id>: is the spool of this spool already booked (e.g. automatically at remaining weight 0)?
    const spoolId = Number(url.searchParams.get('spool'));
    if (spoolId) list.booked = bookedSpool(db, spoolId);
    return list;
  }
  // Book the empty spool of a spool that was just used up (follow-up question after "Used up"): matching variety or create a new one
  /**
   * Returns empty spool variety afterwards.
   * @param {JsonBody} body spool_id, empty_id or name, reusable
   * @returns {DbRow} empty spool variety afterwards
   */
  function bookEmptyFromSpool(body) {
    const spool = mustExist(getRow('spools', Number(body.spool_id)), 'Rolle nicht gefunden');
    if (isSampleSize(spool.weight_g)) throw new HttpError(409, 'Eine Probe hat keine eigene Spule');
    if (bookedSpool(db, spool.id)) throw new HttpError(409, 'Die Spule dieser Rolle ist schon gebucht');
    let emptyId = Number(body.empty_id) || null;
    if (!emptyId) {
      emptyId = emptySave({ manufacturer: spool.manufacturer, name: String(body.name || '').trim() || 'Leerspule', size_g: spool.weight_g || DEFAULT_SPOOL_G,
        reusable: body.reusable !== false, auto_count: true, count: 0 }).id;
    }
    return emptyMove(emptyId, 1, 'spool_used_up', spool.id);
  }
  /** /api/emptyspools/… @param {ApiRoute} route @returns {Promise<boolean>} */
  async function emptySpoolRoutes({ req, res, url, method, action, sub, numericId: id }) {
    if (method === 'GET' && !action) return reply(res, 200, emptySpoolList(url));
    if (method === 'POST' && !action) return reply(res, 201, emptySave(await readBody(req)));
    if (method === 'PUT' && id) return reply(res, 200, emptySave(await readBody(req), id));
    if (method === 'POST' && id && sub === 'move') { const body = await readBody(req); return reply(res, 200, emptyMove(id, body.delta, body.reason)); }
    if (method === 'POST' && action === 'outflow') return reply(res, 200, emptyOut(await readBody(req)));
    if (method === 'POST' && action === 'from-spool') return reply(res, 200, bookEmptyFromSpool(await readBody(req)));
    if (method !== 'DELETE' || !id) return false;
    // history stays (sales/disposal statistics); it is also shown without a variety via LEFT JOIN
    mustChange(db.prepare('DELETE FROM empty_spools WHERE id = ?').run(id), 'Nicht gefunden');
    return reply(res, 200, { ok: true });
  }

  Object.assign(core, /** @satisfies {CoreEmptySpoolRoutes} */ ({ emptySpoolRoutes }));
}
