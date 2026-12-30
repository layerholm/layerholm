// Security notices of the guest gateway (data breach): message kind "gateway_security" (can be switched off in the notifications, on by default).
// In every answer the gateway names counters (login brake, account brake, virus found, scan errors, many requests), the self-test of the
// separation and the check value of its program files. If a counter rises since the last notice, the separation is readable or the check
// value changes without a new gateway version, a notice goes to the owner's channels (also by email in addition, like every notice).
// Security notices count as urgent: quiet hours do not hold them back (urgent, ntfy priority 4).
// Rules: at most one notice per kind and hour (what comes in meanwhile follows after); the first value after a restart of the app is only
// the starting value; no names, addresses and contents. The counters of the gateway cover today and yesterday; if one falls (change of day),
// the new value is the starting value. Check value per gateway version: alert_state.
// Entry: createSecurityReporter({ notify, event, storage, now }) → (answer) => void (runs after every pickup); alertStorage(db) for the check value.

import { timesText } from '../util/util.js';

const HOUR_MS = 3600000;
/** Message kind in the notifications (lib/mail/notifications.js) */
export const SECURITY_KIND = 'gateway_security';
const STORAGE_KEY = 'gateway_integrity';
/** The app remembers this many gateway versions (the oldest drop out) */
const VERSIONS_MAX = 10;
/** ntfy priority "high" (from 4 on, a message also arrives immediately during quiet hours) */
const NTFY_HIGH = 4;

/**
  * Messages per kind: text and whether an entry in the event log is also due (the three old counters are already written by hintReporter in lib/gateway/gateway-start.js).
 * @type {Record<string, { text: (n: number) => string, protocol: boolean }>}
 */
const COUNTER = {
  throttle: { protocol: false, text: (n) => `Die Anmeldebremse beim Gast-Zugang hat ${timesText(n)} gegriffen. `
    + 'Jemand probiert Passwörter oder Links. Prüfe das Protokoll des Gast-Zugangs.' },
  throttle_account: { protocol: false, text: (n) => `Ein Gast-Konto des Gast-Zugangs wurde ${timesText(n)} durch Fehlversuche gesperrt. Prüfe das Protokoll des Gast-Zugangs.` },
  virus: { protocol: true, text: (n) => `Der Gast-Zugang hat ${timesText(n)} Schadsoftware in einer Datei gefunden und sie nicht gespeichert. ` +
    `Prüfe das Protokoll des Gast-Zugangs.` },
  scan_error: { protocol: false, text: (n) => `Der Virenscan des Gast-Zugangs ist ${timesText(n)} ausgefallen. Prüfe clamd; die App scannt Dateien beim Abholen noch einmal.` },
  heavy_fetch: { protocol: true, text: (n) => `Ein Gast-Konto hat in einer Stunde ungewöhnlich viel abgerufen (${timesText(n)} gemeldet). Das kann ein gestohlener Zugang sein. `
    + 'Prüfe das Protokoll des Gast-Zugangs und sperre das Konto, wenn du es dir nicht erklären kannst.' },
};
const TEXT_READABLE = 'Der Gast-Zugang kann Daten der App lesen: Die Trennung von Gast-Zugang und App ist gebrochen. Prüfe die Ordnerrechte (Anleitung, Kapitel Gast-Zugang).';
const TEXT_INTEGRITY = 'Die Programmdateien des Gast-Zugangs haben sich geändert, ohne dass die Version des Gast-Zugangs wechselte. Das kann ein Eingriff sein. '
  + 'Spielst du den Gast-Zugang nicht gerade selbst neu ein, sperre ihn auf der Seite Gäste und prüfe die Dateien (Anleitung, Kapitel Notfall: Datenpanne).';

/**
  * Storage for the check value in the app table alert_state.
 * @param {import('../core/types.js').Db} db
 * @returns {{ read: () => Record<string, string>, write: (map: Record<string, string>) => void }}
 */
export function alertStorage(db) {
  return {
    /** Remembered check values, gateway version -> value; empty if the entry is missing or broken. */
    read() {
      try {
        const z = db.prepare('SELECT value FROM alert_state WHERE key = ?').get(STORAGE_KEY);
        const k = z ? JSON.parse(String(z.value)) : {};
        return k && typeof k === 'object' && !Array.isArray(k) ? k : {};
      } catch { return {}; }
    },
    /** Store check values. */
    write(card) {
      db.prepare('INSERT OR REPLACE INTO alert_state (key, value) VALUES (?, ?)').run(STORAGE_KEY, JSON.stringify(card));
    },
  };
}

/**
  * Reporter for the gateway responses.
 * @param {{ notify: (kind: string, id: string|null, message: Record<string, any>) => unknown, event?: (level: 'info'|'warn', text: string) => void,
 *   storage: ReturnType<typeof alertStorage>, now?: () => number }} opt notify: core.notify; event: event log of the app
 * @returns {(a: { hints?: Record<string, number>, self_test?: { separation?: string }, gateway_version?: string|null, integrity?: string|null,
 *   integrity_full?: string|null }) => void}
 */
export function createSecurityReporter({ notify, event = () => {}, storage: storage, now = Date.now }) {
  /** @type {Record<string, number>} baseline values of the counters (empty until the first response) */
  const base = {};
  /** @type {Record<string, number>} when the kind was last reported */
  const last = {};
  let readableReported = false;
  /**
    * Emit a message if the kind has not been reported in the last hour.
   * @param {string} kind
   * @param {string} text
   * @param {boolean} log also write into the event log
   * @returns {boolean} reported
   */
  const report = (kind, text, log) => {
    const t = now();
    if (kind in last && t - last[kind] < HOUR_MS) return false;
    last[kind] = t;
    if (log) { try { event('warn', `Gast-Zugang: ${text}`); } catch { /* log itself broken */ } }
    try {
      Promise.resolve(notify(SECURITY_KIND, null, { title: '⚠ Gast-Zugang: Sicherheit', hash: '#guests', text, urgent: true, priority: NTFY_HIGH }))
        .catch(() => { /* notification channel broken: the entry in the event log or the Guests page remains */ });
    } catch { /* notification channel broken */ }
    return true;
  };
  /** Compare counters: first value = baseline, falling value = new baseline, rising value = message (with a throttle period, later). */
  const counterCheck = (/** @type {Record<string, number>} */ h) => {
    for (const [kind, z] of Object.entries(COUNTER)) {
      const n = Number(h[kind]) || 0;
      if (!(kind in base) || n < base[kind]) { base[kind] = n; continue; }
      if (n > base[kind] && report(kind, z.text(n - base[kind]), z.protocol)) base[kind] = n;
    }
  };
  /** Self-test "readable": once per transition into the state, not repeated while it lasts. */
  const separationCheck = (/** @type {string|undefined} */ separation) => {
    if (separation !== 'readable') { readableReported = false; return; }
    if (!readableReported && report('readable', TEXT_READABLE, true)) readableReported = true;
  };
  /** Check value per gateway version: new version = new baseline, same value = nothing, different value for the same version = message. */
  const integrityCheck = (/** @type {string|null|undefined} */ version, /** @type {string|null|undefined} */ hash) => {
    if (!version || !hash) return;
    const card = storage.read();
    if (!(version in card)) {
      const withoutOld = Object.fromEntries(Object.entries(card).slice(-(VERSIONS_MAX - 1)));
      storage.write({ ...withoutOld, [version]: hash });
    } else if (card[version] !== hash && report('integrity', TEXT_INTEGRITY, true)) {
      storage.write({ ...card, [version]: hash });
    }
  };
  return (a) => {
    counterCheck(a.hints || {});
    separationCheck(a.self_test && a.self_test.separation);
    // the value with legacy/ is remembered under its own key: after an update of the gateway it starts anew instead of reporting a change
    if (a.integrity_full) integrityCheck(a.gateway_version && `${a.gateway_version}+legacy`, a.integrity_full);
    else integrityCheck(a.gateway_version, a.integrity);
  };
}
