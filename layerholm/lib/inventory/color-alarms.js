// Alarm by material and colour over all manufacturers („PLA in Schwarz below 500 g“). The alarms are the setting color_alarms; the order suggestion
// asks here for what is short, so the list „Wartet auf dich“ shows it too. A variety whose minimum stock or range already suggests buying covers the
// alarm: nothing is suggested twice.
import { colorGroup, COLOR_FLOW } from './color-rules.js';
import { spoolHex } from './color-names.js';
import { nameKey } from '../util/name-key.js';
import { brandOfKind } from '../util/material-name.js';
import { DEFAULT_SPOOL_G, plural } from '../util/util.js';
import { isOn } from '../core/features.js';
import { isStopped, stoppedVarieties } from './order-stopped.js';
import { varietyGroupKey } from './varieties.js';

/** At most this many alarms */
const ALARMS_MAX = 50;
/** Highest limit of an alarm (grams or spools) */
const ALARM_LIMIT_MAX = 100000;
/** Most spools one alarm suggests at once, as many as the suggestion window counts up to */
const SUGGEST_MAX = 50;
/** Longest material name of an alarm */
const ALARM_MATERIAL_MAX = 40;
/** Fibre-filled materials are a material of their own: „PLA“ does not include „PLA CF“ */
const FIBRE_RE = /\b(cf|gf)\d*\b/;

/** What follows the name in a variant: „PLA Matte“, „PLA+“, „PETG-HF“ */
const VARIANT_RE = /^[ +-]/;

/**
 * @typedef {{ material: string, color: string, unit: 'g'|'spools', min: number }} ColorAlarm
 * @typedef {{ material?: string|null, color?: string|null, color_hex?: string|null, manufacturer?: string|null }} ColorRow
 */

/**
 * The setting color_alarms, checked.
 * @param {unknown} value input
 * @param {import('../core/types.js').HttpErrorClass} HttpError
 * @returns {ColorAlarm[]}
 * @throws {Error} HttpError 400 for a broken list
 */
export function colorAlarmsChecked(value, HttpError) {
  if (!Array.isArray(value) || value.length > ALARMS_MAX) throw new HttpError(400, `Farb-Alarme: höchstens ${ALARMS_MAX} Einträge`);
  return value.map((a) => {
    const material = String(a?.material ?? '').trim(), min = Math.round(Number(a?.min));
    if (!material || material.length > ALARM_MATERIAL_MAX) throw new HttpError(400, 'Farb-Alarm: Material angeben');
    if (!COLOR_FLOW.includes(a.color)) throw new HttpError(400, 'Farb-Alarm: Farbe aus der Liste wählen');
    if (!(min > 0 && min <= ALARM_LIMIT_MAX)) throw new HttpError(400, `Farb-Alarm: Menge von 1 bis ${ALARM_LIMIT_MAX} angeben`);
    return { material, color: a.color, unit: a.unit === 'spools' ? 'spools' : 'g', min };
  });
}

/** Does the row count for the alarm (material with its variants, colour group)? @param {ColorAlarm} alarm @param {ColorRow} row @returns {boolean} */
export function colorAlarmMatches(alarm, row) {
  const wanted = nameKey(alarm.material), found = nameKey(row.material || '');
  const same = found === wanted || (found.startsWith(wanted) && VARIANT_RE.test(found.slice(wanted.length)) && !FIBRE_RE.test(found.slice(wanted.length)));
  return (same || brandOfKind(row.material, alarm.material)) && colorGroup(spoolHex(row), row.color) === alarm.color;
}

/** Spools on the way and on the shopping list; a name without colour code takes the code of the stock. @param {import('../core/types.js').Db} db */
function comingRows(db) {
  const codes = new Map(db.prepare("SELECT color, color_hex FROM spools WHERE COALESCE(color_hex, '') <> ''").all().map((s) => [nameKey(s.color || ''), s.color_hex]));
  /** @type {any[]} */
  let drafts = [];
  try { drafts = db.prepare('SELECT draft FROM incoming').all(); } catch { /* table missing (incoming never used) */ }
  const incoming = drafts.flatMap((row) => {
    try { return JSON.parse(row.draft)?.items?.filter((i) => i.kind === 'spool') ?? []; } catch { return []; } // a broken draft does not count
  });
  const listed = db.prepare("SELECT material, color, qty FROM shopping WHERE kind = 'spool' AND COALESCE(wish, 0) = 0").all();
  return [...incoming, ...listed].map((i) => ({ ...i, color_hex: i.color_hex || codes.get(nameKey(i.color || '')) || null,
    qty: Math.max(1, Math.round(Number(i.qty) || 1)) }));
}

/** Grams or spools of rows. @param {ColorAlarm} alarm @param {any[]} rows @param {(s: any) => number|null} grams remainder of a stock spool */
const amountOf = (alarm, rows, grams) => rows.reduce((sum, r) => sum + (alarm.unit === 'spools' ? (r.qty ?? 1)
  : (r.qty ?? 1) * (grams(r) ?? (Number(r.weight_g) || DEFAULT_SPOOL_G))), 0);

/**
 * Suggest spools for every alarm that stock, incoming goods and shopping list do not cover.
 * @param {{ db: import('../core/types.js').Db, settings: Record<string, any>, active: any[], rows: Map<string, any>,
 *   effRemaining: (s: any) => number|null, add: (key: string, label: object, need: number, reason: string, extra: object) => void }} x
 *   active: spools neither empty nor samples; rows: what the order suggestion holds so far
 * @returns {void}
 */
export function addColorNeeds({ db, settings, active, rows, effRemaining, add }) {
  const alarms = /** @type {ColorAlarm[]} */ (settings.color_alarms || []), lent = isOn(settings, 'lent'), stopped = stoppedVarieties(db);
  if (!alarms.length) return;
  const stock = active.filter((s) => !(lent && s.lent_to)), coming = comingRows(db), known = [...rows.values()];
  const bought = db.prepare('SELECT * FROM spools WHERE COALESCE(is_sample, 0) = 0 ORDER BY purchase_date DESC, id DESC').all();
  for (const alarm of alarms) {
    /** The rows of the alarm. @param {any[]} list @returns {any[]} */
    const mine = (list) => list.filter((r) => colorAlarmMatches(alarm, r));
    /** Remainder of a stock spool; unknown counts half, as for the range. @param {any} s */
    const half = (s) => effRemaining(s) ?? (s.weight_g || DEFAULT_SPOOL_G) / 2;
    const there = amountOf(alarm, mine(stock), half), total = there + amountOf(alarm, mine(coming), () => null);
    const own = `color:${alarm.material}|${alarm.color}`; // the mark of the line that names no variety
    if (total >= alarm.min || mine(known).length || Object.hasOwn(stopped, own)) continue;
    const last = mine(bought).find((s) => !isStopped(stopped, s)); // warn, but never name what nobody wants to buy again
    const label = last ? { manufacturer: last.manufacturer, material: last.material, color: last.color || '' }
      : { manufacturer: '', material: alarm.material, color: alarm.color };
    /** Amount with its unit. @param {number} n */
    const amount = (n) => `${Math.round(n).toLocaleString('de-DE')} ${alarm.unit === 'g' ? 'g' : plural(Math.round(n), 'Rolle', 'Rollen')}`;
    const need = alarm.unit === 'g' ? Math.ceil((alarm.min - total) / DEFAULT_SPOOL_G) : alarm.min - total;
    add(last ? varietyGroupKey(label) : own, label, Math.min(SUGGEST_MAX, need),
      `Farb-Alarm ${alarm.material} ${alarm.color}: unter ${amount(alarm.min)}, da sind ${amount(there)}`,
      { alarm: { ...alarm, have: Math.round(there) }, color_hex: last?.color_hex || null });
  }
}
