// The alarm that is running at the moment: which detectors report it and which outlets it has already switched off. Kept in a setting,
// so that a restart neither forgets the alarm nor switches off again what somebody has turned back on. Part of lib/auth/security.js.

import { OUTAGE_MS } from './detector-outage.js';

/** So long at the most an alarm counts as running after its detector stopped answering */
export const BLIND_ALARM_MS = 24 * 60 * 60 * 1000;

/**
 * @typedef {import('./detector-outage.js').Reading & { alarm: string|null }} AlarmReading
 * @typedef {{ detectors: Record<string, number|null>, switched: string[] }} StoredAlarm detectors: entity → unreadable since (null = answers)
 */

/**
 * A new alarm: a detector that was quiet, or one back with an alarm after an outage long enough to be reported. In that time nobody
 * watched, it may be another fire.
 * @param {Map<string, number|null>} detectors reporting detectors, unreadable since
 * @returns {(r: AlarmReading) => boolean}
 */
const startsAlarm = (detectors) => (r) => {
  const lost = detectors.get(r.entity);
  return !!r.alarm && (lost === undefined || (lost !== null && Date.now() - lost >= OUTAGE_MS));
};

/**
 * Over: taken off the list, quiet again, or unreadable for too long. Unreadable for a shorter time: nobody knows, so it goes on.
 * @param {Map<string, number|null>} detectors reporting detectors, unreadable since
 * @param {AlarmReading[]} readings this round
 * @returns {void}
 */
function follow(detectors, readings) {
  const now = Date.now();
  for (const [entity, lost] of detectors) {
    const r = readings.find((x) => x.entity === entity);
    const since = r && r.error ? Math.min(lost ?? now, now) : null;
    if (!r || (!r.alarm && !r.error) || (since !== null && now - since >= BLIND_ALARM_MS)) detectors.delete(entity);
    else detectors.set(entity, since);
  }
  readings.filter((r) => r.alarm).forEach((r) => detectors.set(r.entity, null));
}

/**
 * Follows the alarm from one query round to the next and says when to switch off.
 * @param {{ raise: (hit: string, switched: Set<string>) => Promise<void>, retry: (switched: Set<string>) => Promise<void>,
 *   load: () => StoredAlarm|undefined, store: (alarm: StoredAlarm|null) => void }} deps
 *   raise = switch off and report an alarm, retry = switch off what is not in `switched` yet; both add what they switched off
 * @returns {{ round: (readings: AlarmReading[]) => Promise<void>, forget: () => void, active: () => boolean }}
 */
export function createRunningAlarm({ raise, retry, load, store }) {
  const before = load();
  /** Detectors that report the running alarm, and outlets it has switched off (never a second time: somebody may want one on again). */
  const detectors = new Map(Object.entries(before?.detectors || {})), switched = new Set(before?.switched || []);
  let saved = JSON.stringify(before ?? null);
  /** Store on a change only. @returns {void} */
  const keep = () => {
    const alarm = detectors.size ? { detectors: Object.fromEntries(detectors), switched: [...switched] } : null;
    const text = JSON.stringify(alarm);
    if (text !== saved) store(alarm);
    saved = text;
  };
  /** Forget the alarm, so that the next one switches off again. @returns {void} */
  const forget = () => { detectors.clear(); switched.clear(); keep(); };
  return {
    forget,
    active: () => [...detectors.values()].some((lost) => lost === null || Date.now() - lost < BLIND_ALARM_MS),
    /** One query round. A new alarm switches everything off again, also while another detector still reports. */
    async round(readings) {
      const fresh = readings.find(startsAlarm(detectors));
      follow(detectors, readings);
      if (!detectors.size) return forget();
      if (fresh) switched.clear();
      keep();
      await (fresh ? raise(String(fresh.alarm), switched) : retry(switched));
      keep();
    },
  };
}
