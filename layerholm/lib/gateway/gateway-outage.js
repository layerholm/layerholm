// Outage alarm of the gateway (bt11-4, concept Q21): if the gateway does not answer for longer than a threshold (default 10 minutes), one message goes to
// the owner's channels (message kind "pforte", can be switched off in the notifications); when it is back, an all-clear follows. Without names and contents.
// Counts only with the function "guest_gateway" switched on. Entry: startOutageAlarm({ status, featOn, notify, event }) → { stop, probe }.

/** After this many minutes without a connection the message goes out */
export const OUTAGE_THRESHOLD_MIN = 10;
const MS_PER_MINUTE = 60000;
/** How often it is checked (the poll interval is 20 seconds, one minute is enough for a threshold of minutes) */
const CHECK_INTERVAL_MS = 30000;

/**
 * Evaluates the state of the connection and reports outage and return once each.
 * @param {{ status: () => { connected: boolean }|null, featOn: () => boolean, reportOutage: (kind: 'outage'|'recovered', minutes: number) => void,
 *   now?: () => number, thresholdMs?: number }} opt
 * @returns {() => void} check step (call once per interval)
 */
export function createOutageChecker({ status, featOn, reportOutage: report, now = Date.now, thresholdMs = OUTAGE_THRESHOLD_MIN * MS_PER_MINUTE }) {
  /** @type {number|null} since when not connected */
  let since = null;
  let reported = false;
  return () => {
    const s = featOn() ? status() : null;
    if (!s) { since = null; return; }   // function off or gateway not set up: nothing to monitor, an open alarm no longer applies
    const t = now();
    if (s.connected) {
      if (reported) report('recovered', 0);
      reported = false; since = null;
      return;
    }
    if (since === null) since = t;
    if (!reported && t - since >= thresholdMs) {
      reported = true;
      report('outage', Math.floor((t - since) / MS_PER_MINUTE));
    }
  };
}

/**
 * Start the check interval.
 * @param {{ status: () => { connected: boolean }|null, featOn: () => boolean, notify: (kind: string, id: string|null, message: Record<string, any>) => unknown,
 *   event?: (level: 'info'|'warn', text: string) => void, intervalMs?: number, thresholdMs?: number, now?: () => number }} opt
 *   notify: message over the channels (core.notify); event: entry in the event log
 * @returns {{ stop: () => void, probe: () => void }}
 */
export function startOutageAlarm({ status, featOn, notify, event = () => {}, intervalMs = CHECK_INTERVAL_MS, thresholdMs, now }) {
  /** Send out the message. @param {'outage'|'recovered'} kind @param {number} minutes @returns {void} */
  const report = (kind, minutes) => {
    const text = kind === 'outage'
      ? `Der Gast-Zugang antwortet seit über ${minutes} Minuten nicht. Gäste erreichen ihre Wünsche nicht. Prüfen: Dienst des Gast-Zugangs, Platte, Netz.`
      : 'Der Gast-Zugang antwortet wieder.';
    try { event(kind === 'outage' ? 'warn' : 'info', `Gast-Zugang: ${text}`); } catch { /* log itself broken */ }
    try {
      Promise.resolve(notify('gateway', null, { title: kind === 'outage' ? '⚠ Gast-Zugang nicht erreichbar' : '✅ Gast-Zugang erreichbar',
        hash: '#guests', text, urgent: kind === 'outage' }))
        .catch(() => { /* notification channel broken: the event log has the entry */ });
    } catch { /* notification channel broken: the event log has the entry */ }
  };
  const check = createOutageChecker({ status, featOn, thresholdMs, now, reportOutage: report });
  const timer = setInterval(() => { try { check(); } catch { /* never disturb the process */ } }, intervalMs);
  timer.unref();
  return { stop: () => clearInterval(timer), probe: check };
}
