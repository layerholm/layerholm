// Badges: milestones of the workshop (first print, 100 prints, 10 kg of filament, ...), shown on the badges page (public/badges.js).
// They belong to the installation, not to a user: prints, spools and the scale are shared by everyone who uses the workshop.
// Once earned, a badge stays: its mark is kept in alert_state (key "badge:<id>"), so deleting old prints or the scale log never takes it back.
// Sample data (table demo_rows) can light a badge but never leaves a mark: only own entries do, so removing the samples takes those badges away.
// Nothing leaves the app. The numbers are only counts and sums.
import { SECONDS_PER_HOUR } from '../util/time-units.js';
import { GRAMS_PER_KG } from '../printing/print-costs.js';
import { INV_NOTE, localDay, round3 } from '../util/util.js';
import { ratedSql } from '../db/open-print.js';
import { lostSql, spoolFacts, shortfallLine } from '../inventory/spool-facts.js';

/** @typedef {import('../core/core.js').Core} Core */
/**
 * What createBadges adds to the core.
 * @typedef {object} CoreBadges
 * @property {() => { badges: object[], earned: number, total: number, stats: object }} badges all badges with progress; marks newly earned ones
 */

const MS_PER_DAY = 86400000;
/** Days without a failed print needed for the streak badge, and the least number of prints in that time. */
const STREAK_DAYS = 30;
const STREAK_MIN_PRINTS = 10;
const TEN = 10, THOUSAND = 1000;
/** Milestones: id, stat, target and unit (the page words them in German). */
export const BADGE_DEFS = [
  { id: 'first_print', stat: 'prints', target: 1, unit: 'prints' },
  { id: 'prints_10', stat: 'prints', target: TEN, unit: 'prints' },
  { id: 'prints_100', stat: 'prints', target: 100, unit: 'prints' },
  { id: 'prints_1000', stat: 'prints', target: THOUSAND, unit: 'prints' },
  { id: 'filament_1kg', stat: 'kg', target: 1, unit: 'kg' },
  { id: 'filament_10kg', stat: 'kg', target: TEN, unit: 'kg' },
  { id: 'filament_100kg', stat: 'kg', target: 100, unit: 'kg' },
  { id: 'hours_100', stat: 'hours', target: 100, unit: 'hours' },
  { id: 'first_spool_empty', stat: 'spools_emptied', target: 1, unit: 'spools' },
  { id: 'scale_used', stat: 'scale_readings', target: 1, unit: 'readings' },
  { id: 'streak_30', stat: 'streak_days', target: STREAK_DAYS, unit: 'days' },
];

/**
 * Longest run of prints without a failure that lasted at least STREAK_DAYS days and had at least STREAK_MIN_PRINTS prints.
 * Only prints count as evidence: days after the last print do not extend a run.
 * @param {{ date: string, success: number|null }[]} rows prints sorted by date
 * @returns {number} days of the longest qualifying run, 0 when there is none
 */
export function cleanStreakDays(rows) {
  let best = 0, start = '', count = 0, last = '';
  /** Close the current run and keep it when it qualifies. */
  const close = () => {
    const days = start ? Math.round((Date.parse(last) - Date.parse(start)) / MS_PER_DAY) : 0;
    if (count >= STREAK_MIN_PRINTS && days > best) best = days;
    start = ''; count = 0;
  };
  for (const r of rows) {
    if (r.success === 0) { close(); continue; }
    if (!start) start = r.date;
    last = r.date; count++;
  }
  close();
  return best >= STREAK_DAYS ? best : 0;
}

/** Characters of a date like 2026-12-30 */
const YMD_CHARS = 10;
/** The mark of the badge for the first empty spool. */
const EMPTY_MARK = 'badge:first_spool_empty';

/**
 * Run it for a lost spool that is looked at or comes back. An older version counted it as printed empty. Its mark goes when nothing
 * but lost spools can have set it:
 * it is no older than the loss, and no other spool is or was used up.
 * @param {import('../core/types.js').Db} db
 * @param {Record<string, any>} spool used-up spool (id, missing_at, emptied_at, notes); only a lost one counts
 * @returns {void}
 */
export function dropLostBadge(db, spool) {
  if (!spool.missing_at && !INV_NOTE.test(spool.notes || '')) return;
  const mark = db.prepare('SELECT value FROM alert_state WHERE key = ?').get(EMPTY_MARK);
  const since = String(spool.missing_at || spool.emptied_at || '');
  if (!mark || localDay(String(mark.value).split(' ')[0]) < since.slice(0, YMD_CHARS)) return;
  spoolFacts(db);
  const other = db.prepare(`SELECT 1 FROM spool_facts WHERE id <> ?1 AND status = 'empty' AND NOT ${lostSql()}
    UNION SELECT 1 FROM usage_log u WHERE u.spool_id <> ?1 AND u.source = 'empty' AND NOT ${shortfallLine('u.')}`).get(spool.id);
  if (!other) db.prepare('DELETE FROM alert_state WHERE key = ?').run(EMPTY_MARK);
}

/**
 * Badges.
 * @param {Core} core shared store of all core parts (see lib/core/core.js)
 * @returns {void}
 */
export function createBadges(core) {
  const { db, round2 } = core;

  /** Condition that leaves out the sample data of a table. @param {string} table @returns {string} */
  const ownOnly = (table) => (db.prepare("SELECT 1 FROM sqlite_master WHERE name = 'demo_rows'").get()
    ? `rowid NOT IN (SELECT rid FROM demo_rows WHERE tbl = '${table}')` : '1');
  /** Counts and sums for all milestones. @param {boolean} [own] without the sample data @returns {Record<string, number>} */
  function stats(own = false) {
    /** @param {string} table */
    const where = (table) => (own ? ownOnly(table) : '1');
    const p = db.prepare(`SELECT COUNT(*) AS n, COALESCE(SUM(grams), 0) AS g, COALESCE(SUM(duration_s), 0) AS s FROM prints WHERE ${where('prints')}`).get() ?? {};
    const streak = cleanStreakDays(db.prepare(`SELECT date, success FROM prints WHERE ${ratedSql('prints')} AND ${where('prints')} ORDER BY date, id`).all()
      .map((r) => ({ date: String(r.date), success: r.success })));
    return { prints: p.n, kg: round3(p.g / GRAMS_PER_KG), hours: round2(p.s / SECONDS_PER_HOUR), streak_days: streak,
      spools_emptied: db.prepare(`SELECT COUNT(*) AS n FROM spools WHERE emptied_at IS NOT NULL AND NOT ${lostSql()} AND ${where('spools')}`).get()?.n,
      scale_readings: db.prepare(`SELECT COUNT(*) AS n FROM scale_log WHERE ${where('scale_log')}`).get()?.n };
  }
  /**
   * Badges that were earned before (kept even when the data behind them is gone).
   * @returns {Set<string>} ids
   */
  function kept() {
    return new Set(db.prepare("SELECT key FROM alert_state WHERE key LIKE 'badge:%'").all().map((r) => r.key.slice('badge:'.length)));
  }
  /** All badges with progress. Writes the mark for every badge earned with own entries. @returns {{ badges: object[], earned: number, total: number, stats: object }} */
  function badges() {
    db.prepare(`SELECT id, missing_at, emptied_at, notes FROM spools WHERE ${lostSql()}`).all().forEach((s) => dropLostBadge(db, s));
    const st = stats(), own = stats(true), old = kept();
    const list = BADGE_DEFS.map((d) => {
      const value = st[d.stat], now = value >= d.target, earned = now || old.has(d.id);
      // " own": earned without sample data, so removing the samples leaves this mark alone
      if (own[d.stat] >= d.target) {
        db.prepare("INSERT INTO alert_state (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value WHERE value NOT LIKE '% own'")
          .run(`badge:${d.id}`, `${new Date().toISOString()} own`);
      }
      return { id: d.id, unit: d.unit, target: d.target, value: Math.min(value, d.target), earned };
    });
    return { badges: list, earned: list.filter((b) => b.earned).length, total: list.length, stats: st };
  }

  Object.assign(core, /** @satisfies {CoreBadges} */ ({ badges }));
}
