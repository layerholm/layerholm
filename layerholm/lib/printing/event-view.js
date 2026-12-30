// The timeline of a job as the app shows it. Stored entries stay as they are; what an older version wrote wrongly is corrected here.
import { hmsHelpUrl } from '../printers/hms-texts.js';

// Up to v2026.12.27-2 the help line pointed to a web search for the code; most of those searches ended on a dead page
const OLD_HELP_URL = /https:\/\/duckduckgo\.com\/\?q=site%3Awiki\.bambulab\.com%20([0-9A-F_]+)/g;

/** Entry with today's help address. @param {Record<string, any>} event @returns {Record<string, any>} */
function withHelpUrl(event) {
  if (!event.text) return event;
  return { ...event, text: event.text.replace(OLD_HELP_URL, (all, code) => hmsHelpUrl(code) || all) };
}

// Up to v2026.12.27-2 a printer message could land in the job of another printer. The title of these messages names the printer.
const PRINTER_NOTICE = /^(?:⚠ Drucker meldet|⏸ Druck pausiert|🌙 Druck in der Ruhezeit).* · (.+)$/u;

/** Names that only other printers than the one of the job carry. @param {import('../core/types.js').Db} db @param {number} jobId @returns {Set<string>} */
function otherPrinterNames(db, jobId) {
  const rows = db.prepare(`SELECT p.name, p.id = j.printer_id AS own FROM printers p, printer_jobs j
    WHERE j.id = ? AND j.printer_id IS NOT NULL`).all(jobId);
  const own = new Set(rows.filter((r) => r.own).map((r) => r.name));
  return new Set(own.size ? rows.filter((r) => !r.own && !own.has(r.name)).map((r) => String(r.name)) : []);
}

/** Does the title name another printer? @param {Record<string, any>} event @param {Set<string>} others @returns {boolean} */
const fromOtherPrinter = (event, others) => others.has(PRINTER_NOTICE.exec(event.title)?.[1] ?? '');

/**
 * Up to v2026.12.27-2 the note "only the end was reported" stayed when the print then turned out to be just starting, followed by
 * "runs again": shown as the start it was.
 * @param {Record<string, any>[]} events
 * @returns {Record<string, any>[]}
 */
function asStarted(events) {
  const first = events.find((e) => e.kind === 'start');
  if (first?.title !== '🖨 Druck läuft wieder') return events;
  return events.filter((e) => e.kind !== 'unwatched').map((e) => (e === first ? { ...e, title: '🖨 Druck gestartet' } : e));
}

/**
 * Timeline of a job, ready to show.
 * @param {import('../core/types.js').Db} db
 * @param {number} jobId
 * @returns {Record<string, any>[]} entries with ts, kind, title, text
 */
export function eventsForView(db, jobId) {
  const events = db.prepare('SELECT ts, kind, title, text FROM job_events WHERE job_id = ? ORDER BY ts, id').all(jobId);
  const others = otherPrinterNames(db, jobId);
  return asStarted(events).filter((event) => !fromOtherPrinter(event, others)).map(withHelpUrl);
}
