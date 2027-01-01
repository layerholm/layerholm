// Sources of the list „Wartet auf dich“ (lib/core/waiting.js). Each source is one small entry in WAITING_SOURCES.
//
// HOW TO ADD A SOURCE (next print, pickup, missing parts, sticky notes, job sheets …)
//   1. Write a loader `(deps, me) => Entry[]`. It reads the REAL state (database or cached data) and returns only what needs an action
//      now. It never asks a printer or another device, and it keeps no list of its own: whatever is done vanishes because the state
//      says so. Data the loader needs and that is not in deps yet: add a lazy lambda in waitingDeps (lib/guests/friends.js).
//   2. Add { id, label, feats, can, load } to WAITING_SOURCES:
//        label  German name, shown when the source fails („Nicht geladen: …“)
//        feats  functions that must ALL be on
//        can    [method, path parts] of the action that settles the entry: who may not do it (e.g. "view only") sees nothing
//   3. Entry: { key, text, link, since?, pressing?, sticky? }
//        key    stable while the state is the same and new when something new happens: „Später erinnern“ hides exactly this key
//        text   one German sentence that says what to do
//        link   address in the app that leads exactly there (hash address of the page, with parameters)
//        since  date or time as stored (SQLite UTC, ISO or YYYY-MM-DD); missing = unknown
//        pressing listed first, marked „Dringend“;  sticky  no „Später erinnern“ (printer errors)
//   4. Test it in tests/waiting-list-test.mjs: appears, leads there, vanishes.
import { decidesPickup, waitingWishes } from '../guests/wish-attention.js';
import { varietyLabel } from '../inventory/varieties.js';

/**
 * @typedef {{ key: string, text: string, link: string, since?: string|null, pressing?: boolean, sticky?: boolean,
 *   done?: { url: string, before: string|null }, clear?: number, stop?: string }} WaitingEntry  done = a button that settles it (desiccant.js);
 *   clear = printer whose plate somebody clears: the printer cannot tell, so "Erledigt" settles it for everybody;
 *   stop = key of a suggested variety, for "Nicht mehr bestellen" (order-stopped.js)
 * @typedef {object} WaitingDeps
 * @property {import('./types.js').Db} db
 * @property {(k: string) => boolean} featOn
 * @property {() => string} today local date YYYY-MM-DD
 * @property {(s: Record<string, any>) => string} spoolLabel
 * @property {() => Record<string, any>[]} printers active printers with cached live state
 * @property {() => Record<string, any>[]} hotendQuestions
 * @property {() => Record<string, any>[]} amsOpen open questions about slots
 * @property {() => Record<string, any>[]} maintenanceList
 * @property {() => { items: Record<string, any>[] }} orderSuggest
 * @property {() => Record<string, any>[]} dueReminders overdue invoices whose next reminder is due: id, no, due_date, next_level, next_title
 * @property {() => Record<string, any>} offsite public configuration of the backup copy
 * @property {() => { print_id: number, name: string, date: string, missing: number|null }[]} reprintQuestions lost parts nobody has decided about
 * @property {() => Record<string, any>[]} pickupDue finished things nobody picked up
 * @typedef {{ id: string, label: string, feats: string[], can: [string, string[]], load: (deps: WaitingDeps, me?: any) => WaitingEntry[] }} WaitingSource
 */

/** Open jobs the page „Druck erfassen“ lists at most (lib/printing/orders.js OPEN_JOBS_LIMIT). */
const JOBS_MAX = 50;
/** Prints to rate at most; the number on the printer tab counts them all. */
const RATE_MAX = 100;

/** Characters of an ISO date without the time. */
const DATE_CHARS = 10;

/** Text in German quotes. @param {unknown} text @returns {string} */
const quoted = (text) => `„${String(text || 'ohne Namen')}“`;

/** When the job of a printer paused or ended. @param {import('./types.js').Db} db @param {number} printerId @returns {Record<string, any>} */
function lastJob(db, printerId) {
  const job = db.prepare('SELECT id, ended_at FROM printer_jobs WHERE printer_id = ? ORDER BY id DESC LIMIT 1').get(printerId);
  if (!job) return {};
  const pause = db.prepare("SELECT ts FROM job_events WHERE job_id = ? AND kind = 'pause' ORDER BY id DESC LIMIT 1").get(job.id);
  return { id: job.id, ended: job.ended_at, paused: pause?.ts };
}

/** Setting: which finished print of a printer was cleared away, { printer id: key of the entry } */
export const CLEARED_SETTING = 'waiting_cleared';
/** What was cleared away. @param {import('./types.js').Db} db @returns {Record<string, string>} */
export function clearedPlates(db) {
  const row = db.prepare('SELECT value FROM settings WHERE key = ?').get(CLEARED_SETTING);
  try { return row ? JSON.parse(String(row.value)) || {} : {}; } catch { return {}; /* unreadable: the reminder shows again */ }
}

/** Offers a customer answered on the status page and nobody has read yet. @param {WaitingDeps} deps @returns {WaitingEntry[]} */
function offerAnswers({ db }) {
  return db.prepare(`SELECT o.id, o.version, o.state, o.answered_at, p.id AS project_id, p.name FROM project_offers o JOIN projects p ON p.id = o.project_id
    WHERE o.answered_at IS NOT NULL AND o.seen_at IS NULL AND p.closed IS NOT 1 AND p.invoice_no IS NULL ORDER BY o.answered_at`).all()
    .map((/** @type {any} */ o) => ({ key: `offer:${o.id}`, link: `#projects?id=${o.project_id}`, since: o.answered_at,
      text: `Das Angebot für ${quoted(o.name)} ${o.state === 'accepted' ? 'wurde angenommen' : 'wurde abgelehnt'}. Sieh es dir im Projekt an.` }));
}

/** Key of the point "the plate of this finished print" (null: this state leaves nothing on the plate). @returns {string|null} */
export const plateKey = (/** @type {number} */ pid, /** @type {unknown} */ state, /** @type {number|undefined} */ jobId) => (
  jobId && (state === 'FINISH' || state === 'FAILED') ? `printer:${pid}:${state}:${jobId}` : null);

/** What a printer state asks for; null = nothing. @param {Record<string, any>} p printer @param {Record<string, any>} job @returns {WaitingEntry|null} */
function printerEntry(p, job) {
  const link = `#printer?p=${p.id}`, key = `printer:${p.id}:${p.state}:${job.id ?? 0}`, name = quoted(p.name);
  if (p.state === 'PAUSE') {
    return { key, link, text: `Der Druck auf ${name} ist pausiert. Sieh nach und setz ihn fort.`, since: job.paused, pressing: true, sticky: true };
  }
  const clear = job.id ? { clear: p.id } : {}; // without a job the next print would have the same key
  // a failed print stays reported until the next one starts, so it can be put off
  if (p.state === 'FAILED') {
    return { key, link, text: `Auf ${name} ist ein Druck abgebrochen. Sieh nach und mach die Druckplatte frei.`, since: job.ended, pressing: true, ...clear };
  }
  if (p.state === 'FINISH') return { key, link, text: `${name} ist fertig. Nimm das Teil von der Druckplatte.`, since: job.ended, ...clear };
  return null;
}

/** Paused, failed and finished printers. A printer without connection says nothing: its last state is old. @param {WaitingDeps} deps */
function printers(deps) {
  const cleared = clearedPlates(deps.db);
  return deps.printers().filter((p) => p.connected).flatMap((p) => printerEntry(p, lastJob(deps.db, p.id)) ?? []).filter((e) => !e.clear || cleared[e.clear] !== e.key);
}

/** Question about a hotend the printer no longer (or still) reports. @param {WaitingDeps} deps @returns {WaitingEntry[]} */
function hotends(deps) {
  const names = new Map(deps.printers().map((p) => [p.id, p.name]));
  return deps.hotendQuestions().filter((h) => names.has(h.printer_id)).map((h) => ({
    key: `hotend:${h.id}:${h.missing}`, link: `#printer?p=${h.printer_id}`,
    text: h.missing === 'reported' ? `${quoted(names.get(h.printer_id))} meldet noch das Hotend ${quoted(h.name)}. Sag der App, ob es drin ist.`
      : `Das Hotend ${quoted(h.name)} steckt nicht mehr in ${quoted(names.get(h.printer_id))}. Sag der App, wo es ist.`,
  }));
}

/** A spool taken out of or put into a slot, not yet answered. @param {WaitingDeps} deps @returns {WaitingEntry[]} */
function slots(deps) {
  const page = deps.featOn('printing') ? '#printer?t=live&' : '#ams?';
  return deps.amsOpen().map((q) => ({
    key: `slot:${q.key}:${q.kind}:${q.spool?.id ?? q.type}`, link: `${page}ask=${encodeURIComponent(q.key)}`, since: q.since,
    text: q.kind === 'out' ? `${q.where}: Laut Drucker ist die Rolle raus. Sag, wohin sie kommt.`
      : `${q.where}: Der Drucker erkennt eine Rolle. Ordne sie zu.`,
  }));
}

/** Finished jobs of a printer that nobody has recorded yet. @param {WaitingDeps} deps @returns {WaitingEntry[]} */
const jobs = (deps) => deps.db.prepare(`SELECT id, name, ended_at FROM (SELECT * FROM printer_jobs WHERE print_id IS NULL AND dismissed = 0
  ORDER BY started_at DESC LIMIT ${JOBS_MAX}) WHERE ended_at IS NOT NULL`).all()
  .map((j) => ({ key: `job:${j.id}`, link: `#printer?t=record&job=${j.id}`, since: j.ended_at, text: `Erfasse den Druck ${quoted(j.name)}.` }));

/** Booked prints that wait for a rating. @param {WaitingDeps} deps @returns {WaitingEntry[]} */
const ratings = (deps) => deps.db.prepare(`SELECT p.id, p.name, COALESCE((SELECT MAX(j.ended_at) FROM printer_jobs j WHERE j.print_id = p.id), p.date) AS since
  FROM prints p WHERE p.review = 1 ORDER BY since, p.id LIMIT ${RATE_MAX}`).all()
  .map((p) => ({ key: `rate:${p.id}`, link: `#prints?id=${p.id}`, since: p.since, text: `Bewerte den Druck ${quoted(p.name)}.` }));

/** Since when a task is due: the printer message, or the day the interval ran out. @param {Record<string, any>} t @returns {string|null} */
function dueSince(t) {
  if (t.hms_at) return t.hms_at;
  const from = Date.parse(t.last_done_at || '');
  if (!t.every_days || Number.isNaN(from)) return null;
  const day = new Date(from);
  day.setUTCDate(day.getUTCDate() + t.every_days);
  return day.getTime() <= Date.now() ? day.toISOString().slice(0, DATE_CHARS) : null;
}

/** Due maintenance tasks of all printers. @param {WaitingDeps} deps @returns {WaitingEntry[]} */
const maintenance = (deps) => deps.maintenanceList().flatMap((d) => d.tasks.filter((/** @type {any} */ t) => t.due).map((/** @type {any} */ t) => ({
  key: `maint:${t.id}:${t.last_done_at || ''}`, link: `#maintenance?task=${t.id}`, since: dueSince(t), text: `Wartung an ${quoted(d.printer.name)} fällig: ${t.title}.`,
})));

/** What one waiting wish asks for. @param {Record<string, any>} w row of waitingWishes @returns {[string, string|null]} sentence, since */
function wishTask(w) {
  const name = quoted(w.title);
  if (w.status === 'new') return [`Neuer Wunsch ${name}. Nimm ihn an oder lehne ihn ab.`, w.created_at];
  if (w.unread) return [`Zum Wunsch ${name} gibt es eine neue Nachricht. Antworte darauf.`, w.unread_at];
  if (w.guest_hint === 'withdrawn' && !w.seen) return [`Der Wunsch ${name} wurde zurückgezogen. Sieh ihn dir an.`, w.updated_at];
  if (w.proposal) return [`Für ${name} wartet ein Abholtermin auf deine Antwort.`, w.updated_at];
  return [`Der Wunsch ${name} wurde geändert. Lies den neuen Stand.`, w.updated_at];
}

/** Wishes and guest messages nobody has answered. @param {WaitingDeps} deps @param {any} [me] @returns {WaitingEntry[]} */
const wishes = (deps, me) => waitingWishes(deps.db, deps.featOn('guest_gateway_pickup') && decidesPickup(me)).map((w) => {
  const [text, since] = wishTask(w);
  return { key: `wish:${w.id}:${w.status}:${w.unread_id ?? 0}:${w.proposal}:${w.updated_at}`, link: `#wishes?id=${w.id}`, text, since };
});

/** Varieties to reorder. @param {WaitingDeps} deps @returns {WaitingEntry[]} */
const reorders = (deps) => deps.orderSuggest().items.map((i) => ({
  key: `order:${varietyLabel(i)}:${i.need}`, link: `#purchase?suggest=${encodeURIComponent(varietyLabel(i))}`, text: reorderText(i), stop: i.key,
}));

/** The sentence of one suggestion; a colour alarm says what runs short. @param {Record<string, any>} i @returns {string} */
function reorderText(i) {
  const a = i.alarm, order = `Bestell ${varietyLabel(i)} nach (${i.need}×).`;
  const unit = a?.unit === 'g' ? 'g' : a?.min === 1 ? 'Rolle' : 'Rollen';
  return a ? `${a.material} in ${a.color} wird knapp (${a.have.toLocaleString('de-DE')} von ${a.min.toLocaleString('de-DE')} ${unit}). ${order}` : order;
}

/** Spools the scale booked clearly heavier than before, not answered yet. @param {WaitingDeps} deps @returns {WaitingEntry[]} */
const heavier = (deps) => deps.db.prepare("SELECT * FROM spools WHERE heavier_from IS NOT NULL AND status <> 'empty'").all()
  .map((s) => ({ key: `heavier:${s.id}:${s.remaining_g}`, link: `#spool?id=${s.id}`,
    text: `Prüf die Rolle ${deps.spoolLabel(s)}: Die Waage hat ${Math.round(Number(s.remaining_g) - Number(s.heavier_from))} g mehr gespeichert als vorher.` }));

/** Lent spools past their return date. @param {WaitingDeps} deps @returns {WaitingEntry[]} */
const lent = (deps) => deps.db.prepare(`SELECT * FROM spools WHERE COALESCE(lent_to, '') <> '' AND status <> 'empty' AND lent_until IS NOT NULL AND lent_until < ?`)
  .all(deps.today()).map((s) => ({ key: `lent:${s.id}:${s.lent_until}`, link: `#spool?id=${s.id}`, since: s.lent_until,
    text: `Hol die Rolle ${deps.spoolLabel(s)} zurück, ${s.lent_to} hat sie noch.` }));

/** Storage places whose last reading is above their limit, since the first reading of that stretch. @param {WaitingDeps} deps @returns {WaitingEntry[]} */
function humidity(deps) {
  const last = deps.db.prepare('SELECT rh FROM humidity_log WHERE location = ? ORDER BY ts DESC LIMIT 1');
  const start = deps.db.prepare(`SELECT MIN(ts) AS ts FROM humidity_log WHERE location = ?
    AND ts > COALESCE((SELECT MAX(ts) FROM humidity_log WHERE location = ? AND rh <= ?), '')`);
  return deps.db.prepare('SELECT location, max_rh FROM loc_sensors WHERE max_rh > 0 ORDER BY location').all()
    .map((s) => /** @type {Record<string, any>} */ ({ ...s, rh: last.get(s.location)?.rh })).filter((s) => s.rh > s.max_rh).map((s) => {
      const since = start.get(s.location, s.location, s.max_rh)?.ts;
      return { key: `humidity:${s.location}:${since}`, link: `#humidity?loc=${encodeURIComponent(s.location)}`, since,
        text: `In ${quoted(s.location)} ist es zu feucht (${Math.round(s.rh)} %). Tausch das Trockenmittel.` };
    });
}

/** Days are over, or the newest reading of the place (from the day after the change on) lies above the value. */
const DESICCANT_SQL = `SELECT * FROM (SELECT id, name, desiccant_at AS at, date(desiccant_at, '+' || desiccant_days || ' days') AS due,
    desiccant_days > 0 AND desiccant_at IS NOT NULL AND julianday(?) - julianday(desiccant_at) >= desiccant_days AS late, %RH% AS rh, %LIMIT% AS max_rh
  FROM %TABLE%) WHERE late OR rh > max_rh ORDER BY name`;
const DESICCANT_RH = `(SELECT rh FROM humidity_log h WHERE h.location = locations.name AND h.ts > COALESCE(date(locations.desiccant_at, '+1 day'), '')
  ORDER BY h.ts DESC LIMIT 1)`;

/** Desiccant that is due, of storage places or of multi-colour units. @param {'locations'|'ams_units'} table @returns {(deps: WaitingDeps) => WaitingEntry[]} */
const desiccant = (table) => (deps) => {
  const places = table === 'locations';
  const sql = DESICCANT_SQL.replace('%TABLE%', table).replace('%RH%', places ? DESICCANT_RH : 'NULL')
    .replace('%LIMIT%', places ? 'NULLIF(desiccant_rh, 0)' : 'NULL');
  return deps.db.prepare(sql).all(deps.today()).map((d) => ({ key: `desiccant:${table}:${d.id}:${d.at || ''}`, since: d.late ? d.due : null,
    link: places ? '#settings?g=stock&f=loc-list' : '#settings?g=printer', done: { url: `${table}/${d.id}`, before: d.at },
    text: d.late ? `Das Trockenmittel in ${quoted(d.name)} ist fällig. Wechsle oder trockne es.`
      : `In ${quoted(d.name)} sind es ${Math.round(d.rh)} %. Wechsle oder trockne das Trockenmittel.` }));
};

/** Overdue invoices whose next reminder is due. @param {WaitingDeps} deps @returns {WaitingEntry[]} */
const dunning = (deps) => deps.dueReminders().map((i) => ({ key: `dunning:${i.id}:${i.next_level}`, link: `#dunnings?no=${encodeURIComponent(i.no)}`,
  since: i.due_date, text: `Rechnung ${i.no} ist überfällig. Schick die ${i.next_title}.` }));

/** The last backup copy to the other place failed. @param {WaitingDeps} deps @returns {WaitingEntry[]} */
function backupCopy(deps) {
  const { enabled, status } = deps.offsite();
  if (!enabled || !status || status.ok !== false) return [];
  return [{ key: `offsite:${status.at || ''}`, link: '#settings?g=backup&f=off-form', since: status.at, pressing: true,
    text: 'Die Kopie deiner Sicherung ist fehlgeschlagen. Prüf die Einstellungen.' }];
}

/** Prints that lost parts and nobody has decided about. @param {WaitingDeps} deps @returns {WaitingEntry[]} */
const reprints = (deps) => deps.reprintQuestions().map((q) => ({ key: `reprint:${q.print_id}`, link: `#printer?t=queue&reprint=${q.print_id}`, since: q.date,
  text: `${quoted(q.name)} ${q.missing ? 'ist nicht ganz gelungen' : 'ging ganz schief'}. Sag, ob du nachdruckst.` }));

/** Finished wishes and projects nobody picked up, after the same days as the reminder. @param {WaitingDeps} deps @returns {WaitingEntry[]} */
const pickups = (deps) => deps.pickupDue().map((x) => ({ key: `pickup:${x.key}`, link: `#${x.kind === 'wish' ? 'wishes' : 'projects'}?id=${x.id}`,
  since: x.since, text: `${quoted(x.title)} ist fertig und noch nicht abgeholt.` }));

const OVERDUE_SQL = `SELECT id, name, due_date FROM projects WHERE closed = 0 AND COALESCE(stage, '') NOT IN ('finished', 'delivered')
  AND COALESCE(due_date, '') <> '' AND due_date < ? ORDER BY due_date`;
/** Projects whose delivery day has passed and that are not finished. @param {WaitingDeps} deps @returns {WaitingEntry[]} */
const overdue = (deps) => deps.db.prepare(OVERDUE_SQL).all(deps.today()).map((p) => ({ key: `overdue:${p.id}`, link: `#projects?id=${p.id}`, since: p.due_date,
  text: `${quoted(p.name)} ist über dem Liefertermin.` }));

const DEFECTS_SQL = "SELECT id, device_name, title, opened_at FROM repairs WHERE device_kind = 'printer' AND status <> 'ok' ORDER BY opened_at";
/** Reported defects of printers that are not OK again. @param {WaitingDeps} deps @returns {WaitingEntry[]} */
const defects = (deps) => deps.db.prepare(DEFECTS_SQL).all().map((r) => ({ key: `defect:${r.id}`, link: `#repairs?case=${r.id}`, since: r.opened_at,
  text: `${r.device_name}: ${quoted(r.title)} ist noch offen.` }));

/** @type {WaitingSource[]} */
export const WAITING_SOURCES = [
  { id: 'offers', label: 'Angebote', feats: ['offer_accept'], can: ['PUT', ['sales', 'offer', '1']], load: offerAnswers },
  { id: 'overdue', label: 'Liefertermine', feats: ['delivery_date'], can: ['PUT', ['projects', '1']], load: overdue },
  { id: 'defects', label: 'Defekte Drucker', feats: ['repairs'], can: ['PUT', ['repairs', '1']], load: defects },
  { id: 'pickup', label: 'Abholung', feats: ['pickup_reminder'], can: ['POST', ['pickup', 'later']], load: pickups },
  { id: 'reprint', label: 'Fehlende Teile', feats: ['reprint_missing'], can: ['POST', ['reprints', '1']], load: reprints },
  { id: 'printers', label: 'Drucker', feats: ['printing'], can: ['POST', ['printer', 'control']], load: printers },
  { id: 'hotends', label: 'Hotends', feats: ['printing', 'hotend_detect'], can: ['POST', ['printer', 'hotends']], load: hotends },
  { id: 'slots', label: 'Fächer', feats: ['ams_import'], can: ['POST', ['printer', 'ams-open']], load: slots },
  { id: 'jobs', label: 'Drucke zum Erfassen', feats: ['printing'], can: ['POST', ['prints']], load: jobs },
  { id: 'ratings', label: 'Drucke zum Bewerten', feats: ['printing'], can: ['PUT', ['prints', '1']], load: ratings },
  { id: 'maintenance', label: 'Wartung', feats: ['maintenance'], can: ['POST', ['maintenance', '1', 'done']], load: maintenance },
  { id: 'wishes', label: 'Druckwünsche', feats: ['wishes'], can: ['PUT', ['wishes', '1']], load: wishes },
  { id: 'reorders', label: 'Nachbestellen', feats: ['shopping'], can: ['POST', ['shopping']], load: reorders },
  { id: 'heavier', label: 'Schwerere Rollen', feats: ['tidy_hints'], can: ['PUT', ['spools', '1']], load: heavier },
  { id: 'lent', label: 'Verliehene Rollen', feats: ['lent'], can: ['PUT', ['spools', '1']], load: lent },
  { id: 'humidity', label: 'Luftfeuchte', feats: ['humidity'], can: ['POST', ['humidity']], load: humidity },
  { id: 'desiccant', label: 'Trockenmittel', feats: ['desiccant'], can: ['PUT', ['locations', '1']], load: desiccant('locations') },
  { id: 'desiccant_units', label: 'Trockenmittel', feats: ['desiccant'], can: ['PUT', ['ams_units', '1']], load: desiccant('ams_units') },
  { id: 'dunning', label: 'Mahnungen', feats: ['invoicing', 'dunning'], can: ['POST', ['invoices', 'reminders']], load: dunning },
  { id: 'backup', label: 'Sicherungskopie', feats: [], can: ['PUT', ['offsite']], load: backupCopy },
];
