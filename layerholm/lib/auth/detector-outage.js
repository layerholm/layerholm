// A smoke detector that cannot be read (unavailable, unknown, gone, Home Assistant unreachable) watches nothing. After 10 minutes the
// app says so once, and once more when it is back. Kept in a setting so that a restart does not repeat the message.
// An outage never switches anything. Part of lib/auth/security.js.
import { counted } from '../util/util.js';
import { plainError } from '../util/plain-error.js';

/** So long without an answer before the message */
export const OUTAGE_MS = 10 * 60 * 1000;
/** So long it must answer again before the outage is over: a flaky radio link does not start a new one every time */
const STEADY_MS = 2 * 60 * 1000;
const MS_PER_MINUTE = 60 * 1000;
const PAGE = '#settings?g=power&f=smoke-form';

/** States of Home Assistant that say nothing about smoke: the detector is out */
const BLIND_STATES = { unavailable: 'Home Assistant meldet „nicht verfügbar“', unknown: 'Home Assistant kennt den Zustand nicht' };

/**
 * One query of a detector: alarm text ("Name (state)") or the reason why it cannot be read.
 * @param {(entity: string) => Promise<any>} haGet state of an entity from Home Assistant
 * @param {string} entity entity
 * @param {string[]} alarmStates states that count as an alarm (lower case)
 * @returns {Promise<{ entity: string, name: string, alarm: string|null, error: string|null }>}
 */
export async function readDetector(haGet, entity, alarmStates) {
  try {
    const state = await haGet(entity);
    const name = (state.attributes && state.attributes.friendly_name) || entity, value = String(state.state).toLowerCase();
    const blind = Object.hasOwn(BLIND_STATES, value) ? BLIND_STATES[/** @type {keyof typeof BLIND_STATES} */ (value)] : null;
    const alarm = !blind && alarmStates.includes(value) ? `${name} (${state.state})` : null;
    return { entity, name, alarm, error: blind };
  } catch (err) {
    return { entity, name: entity, alarm: null, error: plainError(err.message) };
  }
}

/**
 * @typedef {{ entity: string, name: string, error: string|null }} Reading one query of a detector; error = it could not be read
 * @typedef {{ since: number, told: boolean, ok_since: number|null, name: string, reason: string }} Outage
 */

/**
 * Note one reading in the outages.
 * @param {Record<string, Outage>} outages
 * @param {Reading} r
 * @param {number} now
 * @returns {boolean} true = it is back after a message
 */
function note(outages, { entity, name, error }, now) {
  const old = outages[entity];
  // a clock set back must not put off the message: nothing starts in the future
  if (old) { old.since = Math.min(old.since, now); old.ok_since = old.ok_since === null ? null : Math.min(old.ok_since, now); }
  if (error) {
    outages[entity] = { since: old?.since ?? now, told: !!old?.told, ok_since: null, name: old?.name && name === entity ? old.name : name, reason: error };
    return false;
  }
  if (!old) return false;
  old.name = name;
  old.ok_since = old.ok_since ?? now;
  if (now - old.ok_since < STEADY_MS) return false;
  delete outages[entity];
  return old.told;
}

/**
 * Remembers which detectors are out and tells once per outage.
 * @param {{ load: () => Record<string, Outage>, save: (outages: Record<string, Outage>) => void,
 *   notify: (kind: string, key: string, msg: { title: string, text: string, urgent?: boolean, hash?: string }) => void }} deps
 * @returns {{ round: (readings: Reading[]) => void, list: () => Array<{ entity: string, name: string, since: string, reason: string, long: boolean }>,
 *   clear: () => void }}
 */
export function createOutageWatch({ load, save, notify }) {
  let outages = load(), stored = JSON.stringify(outages), firstRound = true;
  /** Store on a change only. @returns {void} */
  const keep = () => { const text = JSON.stringify(outages); if (text !== stored) save(outages); stored = text; };
  /** Tell about the detectors that are out long enough, and about those back. @param {string[]} back @param {number} now @returns {void} */
  function tell(back, now) {
    const due = Object.values(outages).filter((o) => !o.told && o.ok_since === null && now - o.since >= OUTAGE_MS);
    if (due.length) {
      due.forEach((o) => { o.told = true; });
      const minutes = Math.round((now - due[0].since) / MS_PER_MINUTE);
      notify('safety', `smoke:outage:${now}`, { title: '⚠ Melder ausgefallen', urgent: true, hash: PAGE,
        text: `${due.map((o) => `${o.name}: ${o.reason}`).join('\n')}\n\nSeit ${counted(minutes, 'Minute', 'Minuten')} ohne Antwort. Einen Alarm von hier merkt die App `
          + 'jetzt nicht. Abgeschaltet hat sie nichts. Prüfe Batterie, Funk und Home Assistant.' });
    }
    if (back.length) notify('safety', `smoke:back:${now}`, { title: '✅ Melder wieder da', hash: PAGE, text: `${back.join(', ')}: die App kann wieder abfragen.` });
  }
  return {
    /** One query round over all detectors. */
    round(readings) {
      const now = Date.now(), asked = new Set(readings.map((r) => r.entity));
      // while the app was off nobody looked: an outage not yet told starts counting again
      if (firstRound) Object.values(outages).forEach((o) => { if (!o.told) o.since = now; });
      firstRound = false;
      for (const entity of Object.keys(outages)) if (!asked.has(entity)) delete outages[entity];
      const back = readings.filter((r) => note(outages, r, now)).map((r) => r.name);
      tell(back, now);
      keep();
    },
    list: () => Object.entries(outages).filter(([, o]) => o.ok_since === null)
      .map(([entity, o]) => ({ entity, name: o.name, since: new Date(o.since).toISOString(), reason: o.reason, long: o.told })),
    /** Forget all (feature off, no detector). */
    clear() { outages = {}; keep(); },
  };
}
