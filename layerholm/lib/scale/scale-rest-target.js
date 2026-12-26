// "Weigh with scale": which roll does the measurement apply to, and what does the app report back to the scale? A cap (or chip, roll chosen on the scale)
// with a roll takes precedence over the chosen roll; the app says so before confirming ("cap belongs to roll X, I book to roll X").
import { short, color } from './scale-text.js';
import { LINE1_MAX, LINE2_MAX } from './scale-level2.js';

/**
 * Roll to book to, and a hint if it differs from the chosen one.
 * @param {{ getRow: import('../core/types.js').GetRowFn, resolve: Function, spoolLabel: (s: object) => string }} x
 * @param {number} chosenId chosen roll of the job
 * @param {{ uid: string|null, url: string|null, spoolId?: unknown }} m measurement
 * @returns {{ spool: any, hint: string|null }}
 */
export function targetSpool({ getRow, resolve, spoolLabel }, chosenId, m) {
  const found = m.uid || m.url ? resolve({ uid: m.uid, url: m.url }) : null;
  const selected = typeof m.spoolId === 'number' ? getRow('spools', m.spoolId) : null;
  const spool = found && found.spool ? found.spool : selected && selected.status !== 'empty' ? selected : null;
  if (!spool || spool.id === chosenId) return { spool: getRow('spools', chosenId), hint: null };
  const targetLabel = `Rolle ${spool.id} (${spoolLabel(spool)})`;
  if (!(found && found.spool)) return { spool: spool, hint: `An der Waage gewählt: ${targetLabel}, ich buche auf Rolle ${spool.id}.` };
  return { spool: spool, hint: `${found.kind === 'cap' ? 'Deckel' : 'Chip'} gehört zu ${targetLabel}, ich buche auf Rolle ${spool.id}.` };
}

/**
 * Answer to the scale for an assigned measurement (display and color); nothing is booked yet.
 * @param {{ grams: number, tare: number|null, net: number|null, pct: number|null, bookable: boolean }} e result
 * @param {any} spool target roll
 * @param {string} label name of the roll
 * @returns {object}
 */
export function answerToScale(e, spool, label) {
  return { ok: true, known: true, booked: false, rest_weigh: true, spool_id: spool.id, label: short(label), grams: Math.round(e.grams), tare: e.tare, net: e.net, pct: e.pct,
    color: color(spool.color_hex), line1: short(e.net === null ? `${Math.round(e.grams)} g brutto` : `${e.net} g · ${e.pct} %`, LINE1_MAX),
    line2: short(e.bookable ? 'In der App bestätigen' : 'In der App ansehen, nicht buchbar', LINE2_MAX) };
}
