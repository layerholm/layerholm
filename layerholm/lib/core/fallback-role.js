// After the print: book what the printer really printed from. Basis is the slot history (printer_jobs.tray_log, lib/printing/order-history.js),
// read by lib/printing/tray-usage.js. Positions the app booked on its own move to the spool the printer used; a spool that took over from
// another one (ran empty, changed by hand, swapped in the slot) gets its share. A spool only counts as run empty if its known remainder did
// not cover the booking or the printer said so, otherwise nothing is set to 0. Part of lib/printing/orders.js.
import { usedRow } from '../inventory/vat-price.js';
import { round1, round2, jsonOr } from '../util/util.js';
import { pricePerGram, nominalWeight } from '../printing/print-costs.js';
import { spoolCharge, restRound, printLineOf, handOpened, creditCeiling } from '../inventory/spool-booking.js';
import { sameSort } from '../printing/spool-pick.js';
import { readHistory, fixesOf, onlySpool, wholePrint, wrongSpools, twinOrder, takeovers, shares } from '../printing/tray-usage.js';

/** Smaller remainders on the replacement spool are rounding or purge amount, not a real switch */
const MIN_BACKUP_G = 0.5;
/** A shortfall below this is rounding, not a "please weigh" (as when booking, lib/printing/prints-capture.js) */
const WEIGH_THRESHOLD_G = 1;
/** Titles of a change of spool in the job history */
const TAKEN_OVER = '🔁 Ersatzrolle übernommen', CHANGED = '🔁 Rolle während des Drucks gewechselt';
/** Less than this is no difference */
const CENT_G = 0.01;

/**
 * @typedef {any} Book helpers of createFallbackRole
 * @typedef {any} Row database row
 */

/** Job ended for good: nothing about its booking changes by itself after this. @param {any} job @returns {boolean} */
const isFinal = (job) => job.state === 'FINISH' || job.state === 'FAILED';
/** Progress that corresponds to the whole booking (an aborted print only went as far as its progress). @param {any} job @returns {number} */
const endOf = (job) => (job.state === 'FAILED' ? Math.max(1, Number(job.percent) || 100) : 100);
/** What the app booked on its own: [[spool, filament number], …] still on the same spools = nobody chose by hand. @param {any} booking @param {Row[]} items */
const untouched = (booking, items) => Array.isArray(booking.auto) && booking.auto.length === items.length
  && items.every((/** @type {Row} */ item, /** @type {number} */ i) => item.spool_id === booking.auto[i][0]);

/**
 * Positions of a print, with the filament number of the file if the app booked them on its own.
 * @param {any} db
 * @param {number} printId
 * @param {any} booking
 * @returns {{ items: any[], own: boolean }}
 */
function itemsOf(db, printId, booking) {
  const items = db.prepare('SELECT * FROM print_items WHERE print_id = ? ORDER BY id').all(printId);
  const own = untouched(booking, items);
  return { own, items: items.map((item, i) => ({ ...item, f: own ? booking.auto[i][1] : null })) };
}

/**
 * Remainder before the print of the booked spools that did not have enough (at booking time less was deducted than booked).
 * @param {any} db
 * @param {number} printId
 * @returns {Map<number, number>} spool -> grams it had
 */
export function shortBefore(db, printId) {
  const sums = db.prepare(`SELECT spool_id, SUM(grams) AS grams, SUM(deducted_g) AS deducted, COUNT(*) - COUNT(deducted_g) AS unknown
    FROM print_items WHERE print_id = ? GROUP BY spool_id`).all(printId);
  return new Map(sums.filter((/** @type {Row} */ s) => !s.unknown && s.deducted < s.grams - CENT_G).map((/** @type {Row} */ s) => [s.spool_id, s.deducted]));
}

/**
 * Take the print's filament off the books of one spool: it gets back what was deducted, the usage lines go. A spool that was reported used up
 * by hand stays used up.
 * @param {any} db
 * @param {any} print
 * @param {number} spoolId
 * @returns {{ deducted: number }} what the print had deducted from it
 */
function release(db, print, spoolId) {
  const spool = db.prepare('SELECT * FROM spools WHERE id = ?').get(spoolId);
  const items = db.prepare('SELECT grams, deducted_g FROM print_items WHERE print_id = ? AND spool_id = ?').all(print.id, spoolId);
  const deducted = items.reduce((/** @type {number} */ sum, /** @type {Row} */ i) => sum + Number(i.deducted_g ?? i.grams), 0);
  if (!spool || !items.length) return { deducted: 0 };
  if (spool.status !== 'empty' && spool.remaining_g !== null) credit(db, print, spool, deducted);
  const short = items.reduce((/** @type {number} */ sum, /** @type {Row} */ i) => sum + Math.max(0, i.grams - Number(i.deducted_g ?? i.grams)), 0);
  if (short > WEIGH_THRESHOLD_G && spool.weigh_g) db.prepare('UPDATE spools SET weigh_g = ? WHERE id = ?').run(Math.max(0, restRound(spool.weigh_g - short)), spoolId);
  db.prepare("DELETE FROM usage_log WHERE print_id = ? AND spool_id = ? AND source = 'print'").run(print.id, spoolId);
  return { deducted };
}
/** Give filament back; a spool this print opened and that is full again counts as new. @param {any} db @param {any} print @param {any} spool @param {number} grams */
function credit(db, print, spool, grams) {
  const full = nominalWeight(spool), sum = spool.remaining_g + grams;
  if (Math.abs(sum - full) < CENT_G && spool.opened_at === print.date && !handOpened(db, spool.id)) {
    db.prepare("UPDATE spools SET status = 'new', opened_at = NULL, remaining_g = NULL WHERE id = ?").run(spool.id);
    return;
  }
  db.prepare('UPDATE spools SET remaining_g = ? WHERE id = ?').run(restRound(Math.min(creditCeiling(db, spool, full, print.id), sum)), spool.id);
}

/**
 * A used-up spool keeps its state: the grams the print no longer claims belong to the hand entry that emptied it (negative: claims them back).
 * @param {any} db
 * @param {number} spoolId
 * @param {number} grams
 */
function handEntryTakes(db, spoolId, grams) {
  if (Math.abs(grams) <= CENT_G) return;
  db.prepare(`UPDATE usage_log SET delta_g = ROUND(delta_g - ?, 2) WHERE id = (SELECT id FROM usage_log WHERE spool_id = ? AND source IN ('manual', 'empty')
    AND delta_g < 0 ORDER BY id DESC LIMIT 1)`).run(grams, spoolId);
}

/**
 * Shrink the positions of used-up spools to the aborted share without bringing the spools back. The sums of the print follow the positions.
 * @param {any} db
 * @param {number} printId
 * @param {(grams: number) => number} shrink
 * @returns {number[]} positions handled here
 */
export function shrinkGoneItems(db, printId, shrink) {
  const gone = db.prepare(`SELECT i.* FROM print_items i JOIN spools s ON s.id = i.spool_id WHERE i.print_id = ? AND s.status = 'empty'`).all(printId);
  for (const item of gone) {
    const grams = shrink(item.grams), deducted = Math.min(grams, Number(item.deducted_g ?? item.grams));
    handEntryTakes(db, item.spool_id, Number(item.deducted_g ?? item.grams) - deducted);
    db.prepare('UPDATE print_items SET grams = ?, cost = ?, deducted_g = ? WHERE id = ?').run(grams, item.grams ? round2((item.cost * grams) / item.grams) : 0, deducted, item.id);
    db.prepare('UPDATE usage_log SET delta_g = ? WHERE id = ?').run(-grams, printLineOf(db, printId, item.spool_id, item.grams) ?? null);
  }
  if (gone.length) db.prepare(`UPDATE prints SET grams = (SELECT ROUND(COALESCE(SUM(grams), 0), 2) FROM print_items WHERE print_id = ?),
    cost_material = (SELECT ROUND(COALESCE(SUM(cost), 0), 2) FROM print_items WHERE print_id = ?) WHERE id = ?`).run(printId, printId, printId);
  return gone.map((/** @type {Row} */ item) => item.id);
}

/**
 * Charge positions on a spool and write them (new or existing position).
 * @param {Book} book helpers of createFallbackRole
 * @param {any} print
 * @param {{ spool: number, rows: Array<{ id: number|null, grams: number }>, ranOut?: boolean, prior?: number }} plan prior = deducted before release
 */
function charge(book, print, { spool, rows, ranOut = false, prior = 0 }) {
  const { db, getRow, effRemaining, spoolLabel, deductedNow, logUsage, round2 } = book;
  let total = 0, last = null;
  for (const row of rows) {
    const s = getRow('spools', spool), gone = s.status === 'empty';
    const before = gone ? null : effRemaining(s);
    const after = gone ? 0 : spoolCharge(db, s, row.grams, before, print.date);
    logUsage(spool, print.date, -row.grams, after, 'print', print.id);
    const deducted = gone ? row.grams : deductedNow(before, after, row.grams);
    const values = [spool, spoolLabel(s), row.grams, round2(row.grams * pricePerGram(usedRow(db, s))), deducted];
    last = row.id ? update(db, row.id, values) : insert(db, print.id, values);
    total += row.grams;
    if (before !== null && row.grams - before > WEIGH_THRESHOLD_G && 'weigh_g' in s) weigh(db, s, row.grams - before);
  }
  if (getRow('spools', spool).status === 'empty') handEntryTakes(db, spool, prior - total);
  else if (ranOut && last) writeOff(book, print, spool, last);
}
/** @param {any} db @param {number} id @param {any[]} values @returns {number} */
function update(db, id, values) {
  db.prepare('UPDATE print_items SET spool_id = ?, label = ?, grams = ?, cost = ?, deducted_g = ? WHERE id = ?').run(...values, id);
  return id;
}
/** @param {any} db @param {number} printId @param {any[]} values @returns {number} */
function insert(db, printId, values) {
  return Number(db.prepare('INSERT INTO print_items (print_id, spool_id, label, grams, cost, deducted_g) VALUES (?, ?, ?, ?, ?, ?)').run(printId, ...values).lastInsertRowid);
}
/** Remember a shortfall for "please weigh". @param {any} db @param {any} spool @param {number} grams */
function weigh(db, spool, grams) {
  db.prepare('UPDATE spools SET weigh_g = ? WHERE id = ?').run(restRound((Number(spool.weigh_g) || 0) + grams), spool.id);
}
/**
 * The spool ran empty: what the app still thought was on it goes with this print, so that deleting the print brings it all back.
 * @param {Book} book
 * @param {any} print
 * @param {number} spoolId
 * @param {number} itemId position that takes the rest
 */
function writeOff(book, print, spoolId, itemId) {
  const { db, getRow, effRemaining, logUsage } = book;
  const left = effRemaining(getRow('spools', spoolId));
  if (left) {
    db.prepare('UPDATE print_items SET deducted_g = COALESCE(deducted_g, 0) + ? WHERE id = ?').run(left, itemId);
    logUsage(spoolId, print.date, -left, 0, 'print', print.id);
  }
  db.prepare('UPDATE spools SET remaining_g = 0 WHERE id = ?').run(spoolId);
}

/**
 * Move whole positions to other spools (all releases first: two spools can swap).
 * @param {Book} book
 * @param {any} print
 * @param {Array<{ item: any, to: number }>} moves
 */
function moveItems(book, print, moves) {
  const prior = new Map();
  for (const id of new Set(moves.map((m) => m.item.spool_id))) prior.set(id, release(book.db, print, id).deducted);
  for (const to of new Set(moves.map((m) => m.to))) {
    const rows = moves.filter((m) => m.to === to).map((m) => ({ id: m.item.id, grams: m.item.grams }));
    charge(book, print, { spool: to, rows });
  }
  for (const [id, grams] of prior) if (book.getRow('spools', id)?.status === 'empty') handEntryTakes(book.db, id, grams);
}

/**
 * The whole print goes to one spool: the traces of other filaments become part of its position.
 * @param {Book} book
 * @param {any} print
 * @param {{ main: any, others: any[], to: number, grams: number }} whole
 */
function moveWhole(book, print, { main, others, to, grams }) {
  const prior = new Map();
  for (const id of new Set([main, ...others].map((i) => i.spool_id))) prior.set(id, release(book.db, print, id).deducted);
  for (const item of others) book.db.prepare('DELETE FROM print_items WHERE id = ?').run(item.id);
  charge(book, print, { spool: to, rows: [{ id: main.id, grams }], prior: prior.get(to) || 0 });
  for (const [id, given] of prior) if (id !== to && book.getRow('spools', id)?.status === 'empty') handEntryTakes(book.db, id, given);
}

/** Spread the share of the booked spool over its positions, the last ones give way. @param {Row[]} items @param {number} grams */
function fill(items, grams) {
  let left = grams;
  return items.map((item, i) => {
    const part = round1(i === items.length - 1 ? left : Math.min(item.grams, left));
    left = round1(left - part);
    return { id: item.id, grams: part };
  });
}
/**
 * Book one chain of spools: release the booked one, charge every member its share.
 * @param {Book} book
 * @param {any} print
 * @param {{ booked: number, items: any[], split: Array<{ spool: number, grams: number, ranOut: boolean }> }} chain
 */
function bookChain(book, print, { booked, items, split }) {
  const prior = release(book.db, print, booked).deducted;
  for (const share of split) {
    const own = share.spool === booked;
    const rows = own ? fill(items, share.grams) : [{ id: null, grams: share.grams }];
    for (const row of rows.filter((r) => r.grams < MIN_BACKUP_G && r.id)) book.db.prepare('DELETE FROM print_items WHERE id = ?').run(row.id);
    charge(book, print, { spool: share.spool, rows: rows.filter((r) => r.grams >= MIN_BACKUP_G), ranOut: share.ranOut, prior: own ? prior : 0 });
  }
}

/** Spool as shown in the history of the job: name, place and number, so that two equal spools stay apart. @param {Book} book @param {number} id */
export function spoolName({ getRow, spoolLabel }, id) {
  const spool = getRow('spools', id);
  return `${spoolLabel(spool)}${spool.location ? ` · ${spool.location}` : ''} (#${id})`;
}
/** Lines about a chain in the job history. @param {Book} book @param {Row} job @param {any} chain */
function noteChain(book, job, { split, history }) {
  const ranOut = split.some((/** @type {Row} */ s) => s.ranOut);
  /** Opened spool without a known remainder? */
  const open = (/** @type {Row} */ spool) => spool.remaining_g === null && spool.status === 'opened';
  const unknown = split.slice(0, -1).filter((/** @type {Row} */ s) => !s.ranOut && open(book.getRow('spools', s.spool)));
  const parts = split.map((/** @type {Row} */ s) => `${spoolName(book, s.spool)} ${Math.round(s.grams)} g${s.ranOut ? ' (leer gelaufen)' : ''}`);
  const ask = unknown.map((/** @type {Row} */ s) => ` Ist ${spoolName(book, s.spool)} jetzt leer? Dann trage sie als verbraucht ein.`).join('');
  const percent = Math.round(history.used.get(split[1].spool).from);
  book.jobEvent(job.id, 'info', ranOut ? TAKEN_OVER : CHANGED, `bei ${percent} %: ${parts.join(' → ')}.${ask}`);
  console.log(`Drucker: Rollenwechsel bei „${job.name}“: ${parts.join(', ')}`);
}

/**
 * Positions on spools the printer never printed from (or filaments of one sort in the wrong order): move them.
 * @param {Book} book
 * @param {any} job
 * @param {any} print
 * @param {{ items: any[], history: any, spools: Map<number, any> }} known
 */
function correctSpools(book, job, print, { items, history, spools }) {
  const whole = wholePrint(items, onlySpool(job.tray_log), spools);
  if (whole) {
    moveWhole(book, print, whole);
    noteMoved(book, job, items.filter((i) => i.spool_id !== whole.to).map((i) => ({ from: i.spool_id, to: whole.to, grams: i.grams })));
    return;
  }
  const wrong = wrongSpools(items, history, spools);
  const moves = wrong.length ? wrong.flatMap((w) => items.filter((/** @type {Row} */ i) => i.spool_id === w.from).map((/** @type {Row} */ item) => ({ item, to: w.to })))
    : twinOrder(items, history, spools).map((m) => ({ item: items.find((/** @type {Row} */ i) => i.id === m.item), to: m.to }));
  if (!moves.length) return;
  moveItems(book, print, moves);
  noteMoved(book, job, moves.map((m) => ({ from: m.item.spool_id, to: m.to, grams: m.item.grams })));
}
/** Line about moved positions in the job history. @param {Book} book @param {Row} job @param {Array<{ from: number, to: number, grams: number }>} moves */
function noteMoved(book, job, moves) {
  const text = moves.map((m) => `${spoolName(book, m.from)} → ${spoolName(book, m.to)} (${Math.round(m.grams)} g)`).join(', ');
  book.jobEvent(job.id, 'info', 'Rolle umgebucht', `Der Drucker hat aus einem anderen Fach gedruckt: ${text}. Stimmt das nicht, ändere die Rolle unter Drucker › Verlauf.`);
}

/**
 * Every spool that took over from a booked one gets its share.
 * @param {Book} book
 * @param {any} job
 * @param {any} print
 * @param {{ items: any[], history: any, spools: Map<number, any>, short: Map<number, number> }} known
 * @returns {Array<{ from: number, to: number, ga: number, gb: number, pct: number }>} splits made
 */
function splitChains(book, job, print, { items, history, spools, short }) {
  /** @type {Array<{ from: number, to: number, ga: number, gb: number, pct: number }>} */
  const done = [];
  for (const { booked, members } of takeovers(items, history, spools)) {
    const own = items.filter((/** @type {Row} */ i) => i.spool_id === booked);
    const before = beforeOf(book, { short, items }, booked);
    const split = shares(members, own.reduce((/** @type {number} */ sum, /** @type {Row} */ i) => sum + i.grams, 0), before, history);
    if (!split.some((/** @type {Row} */ s) => s.spool !== booked && s.grams >= MIN_BACKUP_G)) continue;
    bookChain(book, print, { booked, items: own, split });
    noteChain(book, job, { split, history });
    split.slice(1).forEach((s, i) => done.push({ from: split[i].spool, to: s.spool, ga: split[i].grams, gb: s.grams, pct: history.used.get(s.spool).from }));
  }
  return done;
}
/**
 * Remainder before the print of a member of a chain: booked spools from the booking (enough = Infinity), others as they are now.
 * @param {Book} book
 * @param {{ short: Map<number, number>, items: Row[] }} known
 * @param {number} booked
 * @returns {(spool: number) => number|null}
 */
function beforeOf({ getRow, effRemaining }, { short, items }, booked) {
  return (id) => {
    if (short.has(id)) return short.get(id);
    if (id === booked) return items.some((/** @type {Row} */ i) => i.spool_id === id && i.deducted_g === null) ? null : Infinity;
    const spool = getRow('spools', id);
    return spool.status === 'empty' ? null : effRemaining(spool);
  };
}

/**
 * The question "guessed" is settled once the printer reported the slot of every position; filaments of one sort stay a guess.
 * @param {Book} book
 * @param {Row} job
 * @param {any} known
 */
function settleGuess(book, job, { items, history, spools, own }) {
  const twins = items.filter((/** @type {Row} */ i) => items.some((/** @type {Row} */ o) => o !== i && o.f !== i.f && sameSort(spools.get(o.spool_id), spools.get(i.spool_id))));
  const known = items.every((/** @type {Row} */ i) => history.used.has(i.spool_id)) && !twins.length;
  if (own && !known) return;
  book.db.prepare('DELETE FROM job_events WHERE job_id = ? AND key = ?').run(job.id, `guess:${job.id}`);
  if (!own) return;
  const now = book.db.prepare('SELECT DISTINCT spool_id FROM print_items WHERE print_id = ? ORDER BY id').all(job.print_id);
  const names = now.map((/** @type {Row} */ i) => spoolName(book, i.spool_id)).join(', ');
  book.jobEvent(job.id, 'info', 'Rolle bestätigt', `Der Drucker hat das Fach gemeldet. Gebucht ist ${names}.`);
}

/**
 * Positions on a spool that only stood in the slot by mistake move to the right one.
 * @param {Book} book
 * @param {any} print
 * @param {number[][]} fixes [wrong, right]
 * @param {Map<number, any>} used spools the printer printed from
 */
function applyFixes(book, print, fixes, used) {
  for (const [from, to] of fixes.filter(([wrong]) => !used.has(wrong))) {
    const rows = book.db.prepare('SELECT * FROM print_items WHERE print_id = ? AND spool_id = ? ORDER BY id').all(print.id, from);
    if (rows.length && book.getRow('spools', to)) moveItems(book, print, rows.map((/** @type {Row} */ item) => ({ item, to })));
  }
}
/** Positions as [spool, grams], to see whether somebody changed them since. @param {any} db @param {number} printId @returns {any[][]} */
const positions = (db, printId) => db.prepare('SELECT spool_id, grams FROM print_items WHERE print_id = ? ORDER BY id').all(printId)
  .map((/** @type {Row} */ i) => [i.spool_id, i.grams]);

/**
 * Put the positions of the print back to how they were before the split.
 * @param {Book} book
 * @param {any} print
 * @param {any[][]} was [spool, grams, filament number]
 */
function restore(book, print, was) {
  const { db, getRow } = book;
  const prior = new Map();
  for (const [id] of positions(db, print.id)) if (!prior.has(id)) prior.set(id, release(db, print, id).deducted);
  db.prepare('DELETE FROM print_items WHERE print_id = ?').run(print.id);
  for (const id of new Set(was.map(([spool]) => spool))) {
    const rows = was.filter(([spool]) => spool === id).map(([, grams]) => ({ id: null, grams }));
    charge(book, print, { spool: id, rows, prior: prior.get(id) || 0 });
    prior.delete(id);
  }
  for (const [id, grams] of prior) if (getRow('spools', id)?.status === 'empty') handEntryTakes(db, id, grams);
  totals(book, print.id);
}

/**
 * The print of an unseen job runs again: take its split back, the end books it anew. Positions changed by hand since stay as they are.
 * @param {Book} book
 * @param {any} job
 * @param {any} print
 */
function takeBack(book, job, print) {
  const booking = jsonOr(job.booking || '{}', {});
  const { split, ...rest } = booking;
  if (!split) return;
  const same = JSON.stringify(positions(book.db, print.id)) === JSON.stringify(split.now);
  if (same) restore(book, print, split.was);
  if (same && split.own) rest.auto = split.was.map((/** @type {any[]} */ [spool, , f]) => [spool, f]);
  if (same) book.db.prepare('DELETE FROM job_events WHERE job_id = ? AND title IN (?, ?)').run(job.id, TAKEN_OVER, CHANGED);
  else rest.done = true;
  book.db.prepare('UPDATE printer_jobs SET booking = ? WHERE id = ?').run(JSON.stringify(rest), job.id);
}

/**
 * Book the print after the slot history of its job (once).
 * @param {Book} book
 * @param {any} job
 * @param {any} print
 * @param {Map<number, number>} shortAt remainder of short spools before an abort was booked (shortBefore)
 * @returns {object[]} splits made
 */
function reconcile(book, job, print, shortAt) {
  const { db, getRow } = book;
  const booking = jsonOr(job.booking || '{}', {});
  const history = readHistory(job.tray_log, endOf(job));
  if (booking.done || !history.used.size) return [];
  const first = itemsOf(db, print.id, booking);
  applyFixes(book, print, fixesOf(job.tray_log), history.used);
  if (first.own) remember(db, job, booking, print.id, first.items);
  /** Spools on the positions of the print. */
  const booked = () => db.prepare('SELECT spool_id FROM print_items WHERE print_id = ?').all(print.id).map((/** @type {Row} */ i) => i.spool_id);
  /** Spools of the print and of the slot history. */
  const ids = () => [...new Set([...booked(), ...history.used.keys()])];
  const spools = new Map(ids().map((id) => [id, getRow('spools', id)]));
  const short = new Map([...shortBefore(db, print.id), ...shortAt]);
  const before = itemsOf(db, print.id, booking);
  if (before.own) correctSpools(book, job, print, { items: before.items, history, spools });
  if (booking.auto && before.own) remember(db, job, booking, print.id, before.items);
  const after = itemsOf(db, print.id, booking);
  const done = splitChains(book, job, print, { items: after.items, history, spools, short });
  if (booking.guess) settleGuess(book, job, { items: after.items, history, spools, own: before.own });
  totals(book, print.id);
  if (done.length) booking.split = { was: after.items.map((/** @type {Row} */ i) => [i.spool_id, i.grams, i.f]), now: positions(db, print.id), own: after.own };
  if ('booking' in job) db.prepare('UPDATE printer_jobs SET booking = ? WHERE id = ?').run(JSON.stringify({ ...booking, done: isFinal(job) }), job.id);
  return done;
}
/** Keep the own booking up to date after positions moved. @param {any} db @param {Row} job @param {any} booking @param {number} printId @param {Row[]} items */
function remember(db, job, booking, printId, items) {
  const now = db.prepare('SELECT id, spool_id FROM print_items WHERE print_id = ? ORDER BY id').all(printId);
  booking.auto = now.map((/** @type {Row} */ n) => [n.spool_id, items.find((/** @type {Row} */ i) => i.id === n.id)?.f ?? null]);
  if ('booking' in job) db.prepare('UPDATE printer_jobs SET booking = ? WHERE id = ?').run(JSON.stringify(booking), job.id);
}
/** Material and grams of the print are the sum of its positions. @param {Book} book @param {number} printId */
function totals({ db, round2, costsNewCompute }, printId) {
  const sums = db.prepare('SELECT COALESCE(SUM(grams), 0) AS g, COALESCE(SUM(cost), 0) AS c FROM print_items WHERE print_id = ?').get(printId);
  db.prepare('UPDATE prints SET grams = ?, cost_material = ? WHERE id = ?').run(round2(sums.g), round2(sums.c), printId);
  costsNewCompute(printId); // material has shifted: sum anew
}

/**
 * Book the slot history of a job after the print.
 * @param {object} ctx
 * @param {import('./types.js').Db} ctx.db
 * @param {(table: string, id: number) => any} ctx.getRow
 * @param {(fn: Function) => any} ctx.transaction
 * @param {(n: number) => number} ctx.round2
 * @param {(spool: object) => number|null} ctx.effRemaining effective remainder of a spool
 * @param {(spool: object) => string} ctx.spoolLabel
 * @param {Function} ctx.deductedNow
 * @param {Function} ctx.logUsage
 * @param {(id: number) => object} ctx.costsNewCompute Recalculate the costs of a print with the same duration
 * @param {(jobId: number, kind: string, title: string, text?: string|null) => void} ctx.jobEvent
 * @returns {{ applyBackupSplit: (jobId: number, printId: number, shortAt?: Map<number, number>) => object[], undoSplit: (jobId: number, printId: number) => void }}
 */
export function createFallbackRole(ctx) {
  /**
   * Book a print after the slot history of its job: the spool the printer used, and every spool that took over.
   * @param {number} jobId
   * @param {number} printId
   * @param {Map<number, number>} [shortAt]
   * @returns {Array<{ from: number, to: number, ga: number, gb: number, pct: number }>} splits made
   */
  function applyBackupSplit(jobId, printId, shortAt = new Map()) {
    const job = ctx.getRow('printer_jobs', jobId), print = ctx.getRow('prints', printId);
    if (!job || !print || !job.tray_log) return [];
    return ctx.transaction(() => reconcile(ctx, job, print, shortAt));
  }
  /** Take the split of a print back while its job runs again. @param {number} jobId @param {number} printId */
  function undoSplit(jobId, printId) {
    const job = ctx.getRow('printer_jobs', jobId), print = ctx.getRow('prints', printId);
    if (job && print) ctx.transaction(() => takeBack(ctx, job, print));
  }
  return { applyBackupSplit, undoSplit };
}
