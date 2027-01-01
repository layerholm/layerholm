// Next print (feature "next_print", off by default): when a printer is done, propose the queue entry that fits it, with the reason why.
// It only proposes. A print starts through the normal send dialog (bed clear, own risk); this part checks the proposal again at that moment.
// The choice reuses the queue: rows, order and fit per printer come from queueFit (lib/core/schedule.js), no second selection logic.
import { MS_PER_MINUTE, MS_PER_SECOND, addDays } from '../util/time-units.js';
import { zonedNow } from '../util/local-time.js';
import { TZ } from '../util/util.js';
import { stockColorNames } from '../inventory/color-rules.js';
import { settingSet } from '../core/setting-save.js';
import { isOn } from '../core/features.js';
import { peopleHidden } from '../core/view-visibility.js';

/** @typedef {import('../core/core.js').Core} Core */
/** @typedef {Parameters<typeof peopleHidden>[0]} Reader */
/**
 * What createNextPrint adds to the core (areas see core in lib/core/core.js).
 * @typedef {object} CoreNextPrint
 * @property {(me?: Reader) => { enabled: boolean, printers: Record<string, any>[] }} nextPrintList Proposal (or reason) per idle printer.
 * @property {(body: Record<string, any>) => { ok: boolean }} nextPrintChoose "other" or "today" for one printer.
 * @property {(pid: number, id: number, job: unknown) => () => void} nextPrintClaim Claim a start before the transfer; returns the undo.
 * @property {(jobId: number) => boolean} nextPrintAfter After a print: tell about the proposal; false = feature off.
 * @property {(pid: number) => boolean} startPending Was a start just sent to the printer that it has not reported yet?
 * @property {(id: number) => number} startsUnderWay Starts of this queue entry that no printer has reported yet.
 */

const SETTING = 'next_print_state';
/** The word of a date that comes from the guest; a reader without customer data does not get it */
export const GUEST_DATE = 'Wunschtermin';
/** A sent start is remembered until the printer reports the print, at most this long */
const START_MEMORY_MS = 10 * MS_PER_MINUTE;
/** From this many days before the date an entry counts as due (as in the delivery reminder) */
const DUE_DAYS = 2;
const PRIORITY_WORDS = ['', 'Priorität hoch', 'eilig'];

/** "14.01.2027" from YYYY-MM-DD. @param {string} ymd @returns {string} */
const dayText = (ymd) => ymd.split('-').reverse().join('.');
/** Comma number. @param {number} n @returns {string} */
const mm = (n) => String(n).replace('.', ',');
/** Clock time in the app's time zone. @param {number} ms @returns {string} */
const clock = (ms) => new Date(ms).toLocaleTimeString('de-DE', { timeZone: TZ, hour: '2-digit', minute: '2-digit' });

/**
 * Why the entry does not fit the printer.
 * @param {Record<string, any>} row queue row
 * @param {Record<string, any>} p its fit for the printer
 * @param {(hex: string) => string} nameOf name of a colour
 * @returns {string}
 */
export function misfit(row, p, nameOf) {
  if (!row.file) return `„${row.name}“ hat keine Druckdatei`;
  if (p.nozzle && !p.nozzle.ok) return `„${row.name}“: Die Düse passt nicht (Datei ${mm(p.nozzle.need)} mm)`;
  const types = [...new Set(p.missing.map((/** @type {any} */ f) => [f.type || 'Filament', nameOf(f.color)].filter(Boolean).join(' ')))].join(', ');
  if (types) return `„${row.name}“: Filament fehlt (${types})`;
  return p.unknown ? `„${row.name}“: Für diesen Drucker ist keine passende Rolle eingetragen` : `„${row.name}“ passt nicht zu diesem Drucker`;
}

/**
 * Why the printer itself takes nothing.
 * @param {Record<string, any>} p fit of any row for this printer
 * @returns {string} '' = the printer is fine
 */
export function printerBlock(p) {
  if (p.locked) return `Der Drucker ist gesperrt: ${p.locked.reason}`;
  if (p.defect) return 'Der Drucker ist als defekt gemeldet';
  return p.fault ? 'Der Drucker meldet einen Fehler' : '';
}

/**
 * Quiet time of the printer for this entry, if the function is on.
 * @param {Core} core
 * @param {Record<string, any>} row queue row
 * @param {number} pid
 * @returns {string} '' = none; otherwise the warning
 */
function quietNote(core, row, pid) {
  const spec = core.late.featOn('quiet_hours') ? core.late.quietFor(pid) : '';
  if (!spec) return '';
  const now = Date.now(), wins = core.late.windowsOf(spec, now);
  const inside = wins.find(([a, b]) => a <= now && now < b);
  if (inside) return `Gerade Ruhezeit bis ${clock(inside[1])}`;
  const end = now + (row.duration_s || 0) * MS_PER_SECOND;
  return wins.some(([a, b]) => a < end && b > now) ? 'Der Druck läuft in die Ruhezeit' : '';
}

/**
 * Date the entry is needed by: the project's "Fertig bis", otherwise the guest's desired date.
 * @param {Core} core
 * @param {Record<string, any>} row
 * @returns {{ date: string, word: string }|null}
 */
export function deadlineOf(core, row) {
  const settings = core.getSettings();
  const project = row.project_id && isOn(settings, 'delivery_date') ? core.db.prepare('SELECT due_date FROM projects WHERE id = ?').get(row.project_id) : null;
  if (project?.due_date) return { date: String(project.due_date), word: 'Fertig bis' };
  if (!row.wish || !isOn(settings, 'wish_dates')) return null;
  const wanted = core.db.prepare('SELECT wanted_by FROM wishes WHERE id = ?').get(row.wish.id)?.wanted_by;
  return wanted ? { date: String(wanted), word: GUEST_DATE } : null;
}

/**
 * What one fitting entry says about itself for the choice.
 * @param {Core} core
 * @param {Record<string, any>} row
 * @param {Record<string, any>} p fit for the printer
 * @param {number} index place in the queue
 * @returns {Record<string, any>}
 */
export function candidate(core, row, p, index) {
  const deadline = deadlineOf(core, row), today = zonedNow().ymd;
  const due = !!deadline && deadline.date <= addDays(today, DUE_DAYS);
  return { row, p, index, deadline, due, short: p.short.length > 0, quiet: quietNote(core, row, p.id) };
}

/**
 * Order of the proposals: rolls that last first, then priority, a near date, outside quiet time, place in the queue.
 * @param {Record<string, any>} a
 * @param {Record<string, any>} b
 * @returns {number}
 */
export const ranking = (a, b) => Number(a.short) - Number(b.short) || (b.row.priority || 0) - (a.row.priority || 0) || Number(b.due) - Number(a.due)
  || Number(!!a.quiet) - Number(!!b.quiet) || a.index - b.index;

/**
 * The reason line of a proposal.
 * @param {Record<string, any>} c candidate
 * @param {boolean} first best of the fitting entries
 * @param {Reader} [me] reader; without customer data the guest's date is left out (the order stays)
 * @returns {string}
 */
function whyText(c, first, me) {
  const date = c.deadline && !(peopleHidden(me) && c.deadline.word === GUEST_DATE) ? c.deadline : null;
  const nozzle = c.p.nozzle?.need && c.p.nozzle.have.length ? ', Düse passt' : '';
  const parts = [`Filament geladen${nozzle}`, PRIORITY_WORDS[c.row.priority || 0],
    date ? `${date.word} ${dayText(date.date)}` : '', first ? 'bester passender Eintrag' : 'nächstbester Eintrag'];
  return parts.filter(Boolean).join(' · ');
}

/**
 * Warnings the person should read before starting.
 * @param {Record<string, any>} c candidate
 * @returns {string[]}
 */
const warnings = (c) => [c.short ? 'Die Rolle reicht vielleicht nicht' : '',
  c.p.rest_unchecked ? 'Die App konnte nicht prüfen, ob der Rest reicht' : '', c.p.unweighed?.length ? 'Den Rest der Rolle kennt die App nicht' : '', c.quiet].filter(Boolean);

/**
 * Is the latest print of the printer a failure or abort that nobody has rated yet?
 * @param {Core} core
 * @param {Record<string, any>} job
 * @returns {boolean}
 */
export function unrated(core, job) {
  if (job.state === 'FINISH' || job.dismissed) return false;
  if (!job.print_id) return true;
  return !!core.db.prepare('SELECT review FROM prints WHERE id = ?').get(job.print_id)?.review;
}

/**
 * Stored choices per printer ("other" skips entries for one job, "today" hides the proposal until tomorrow).
 * @param {Core} core
 * @returns {{ read: (pid: number) => Record<string, any>, write: (pid: number, value: Record<string, any>) => void }}
 */
function choices(core) {
  /** All stored choices. @returns {Record<string, any>} */
  const all = () => core.getSettings()[SETTING] || {};
  return {
    /** Choices of a printer. @param {number} pid */
    read: (pid) => all()[pid] || {},
    /** Store the choices of a printer. @param {number} pid @param {Record<string, any>} value */
    write: (pid, value) => { settingSet(core.db, SETTING, { ...all(), [pid]: value }); },
  };
}

/** Newest job number of a printer. @param {any} core @param {number} pid @returns {number} */
export const newestJob = (core, pid) => Number(core.db.prepare('SELECT MAX(id) AS m FROM printer_jobs WHERE printer_id = ?').get(pid)?.m || 0);

/**
 * Starts sent to a printer that it has not reported yet (kept in memory).
 * @param {Core} core
 * @returns {{ claim: (pid: number, id: number) => () => void, pending: (pid: number) => boolean, count: (id: number) => number }}
 */
function startMemory(core) {
  /** @type {Map<number, { id: number, job: number, at: number }>} printer → the start */
  const sent = new Map();
  /** Still unreported? @param {number} pid @returns {boolean} */
  const pending = (pid) => {
    const m = sent.get(pid);
    if (m && (Date.now() - m.at > START_MEMORY_MS || newestJob(core, pid) > m.job)) sent.delete(pid);
    return sent.has(pid);
  };
  /** Starts of this entry under way. @param {number} id @returns {number} */
  const count = (id) => [...sent.keys()].filter((pid) => pending(pid) && sent.get(pid)?.id === id).length;
  /** Remember a start; returns the undo. @param {number} pid @param {number} id @returns {() => void} */
  const claim = (pid, id) => {
    const before = sent.get(pid);
    sent.set(pid, { id, job: newestJob(core, pid), at: Date.now() });
    return () => { if (before) sent.set(pid, before); else sent.delete(pid); };
  };
  return { claim, pending, count };
}

/** An entry fixed to another printer is not for this one. @param {Record<string, any>} row @param {number} pid @returns {boolean} */
export const mayRun = (row, pid) => !row.pinned || row.pinned.id === pid;

/**
 * Fitting entries for a printer, best first.
 * @param {{ core: Core, starts: ReturnType<typeof startMemory> }} ctx
 * @param {Record<string, any>[]} rows queue rows
 * @param {number} pid
 * @returns {Record<string, any>[]}
 */
function candidatesFor({ core, starts }, rows, pid) {
  /** Copies still to print: not the ones running or just sent. @param {Record<string, any>} q @returns {number} */
  const left = (q) => q.qty - q.printers.filter((/** @type {any} */ x) => x.running).length - starts.count(q.id);
  const found = rows.map((row, index) => ({ row, index, p: row.printers.find((/** @type {any} */ x) => x.id === pid) })).filter(({ row }) => mayRun(row, pid))
    .filter(({ row, p }) => p?.fits && !p.running && row.file && left(row) > 0);
  return found.map(({ row, p, index }) => candidate(core, row, p, index)).sort(ranking);
}

/**
 * The printer is free and the last print is over: newest job, otherwise null.
 * @param {Core} core
 * @param {number} pid
 * @returns {Record<string, any>|null}
 */
function freeAfterJob(core, pid) {
  const live = core.late.bambuLive(pid);
  if (!live || live.status !== 'connected' || live.silent || core.late.isBusy(live) || live.print?.state === 'PAUSE') return null;
  const job = core.db.prepare('SELECT * FROM printer_jobs WHERE printer_id = ? ORDER BY id DESC LIMIT 1').get(pid);
  return job && job.ended_at ? job : null;
}

/**
 * Why nothing is proposed.
 * @param {Record<string, any>[]} rows open queue rows
 * @param {number} pid
 * @param {(hex: string) => string} nameOf name of a colour
 * @returns {string}
 */
function nothingText(rows, pid, nameOf) {
  const fits = rows.map((row) => ({ row, p: row.printers.find((/** @type {any} */ x) => x.id === pid) })).filter((x) => x.p && mayRun(x.row, pid));
  const any = rows.flatMap((row) => row.printers).find((/** @type {any} */ x) => x.id === pid);
  const block = any ? printerBlock(any) : '';
  if (block) return block;
  if (!fits.length) return 'Alle Einträge sind anderen Druckern zugeordnet';
  const open = fits.find(({ p }) => !p.running && !p.fits) || fits.find(({ row }) => !row.file);
  return open ? misfit(open.row, open.p, nameOf) : 'Alle Einträge laufen schon oder sind gerade gestartet';
}

/**
 * The proposal of the candidate that was not skipped (all skipped: from the start).
 * @param {Record<string, any>[]} list candidates, best first
 * @param {number[]} skipped
 * @returns {{ c: Record<string, any>, first: boolean }}
 */
function pickFrom(list, skipped) {
  const c = list.find((x) => !skipped.includes(x.row.id)) || list[0];
  return { c, first: c === list[0] };
}

/**
 * Card of one proposal for the page.
 * @param {Record<string, any>[]} list candidates
 * @param {Record<string, any>} job newest job
 * @param {number[]} skipped
 * @param {Reader} [me] who reads it; none for the message
 * @returns {Record<string, any>}
 */
function suggestionOf(list, job, skipped, me) {
  const { c, first } = pickFrom(list, skipped), { row, p } = c;
  return { id: row.id, name: row.name, file: row.file, duration_s: row.duration_s, filaments: row.filaments, why: whyText(c, first, me),
    warnings: warnings(c), others: list.length > 1, job: job.id, printer: p };
}

/**
 * What the parts below share.
 * @typedef {object} Ctx
 * @property {Core} core
 * @property {ReturnType<typeof startMemory>} starts
 * @property {ReturnType<typeof choices>} store
 * @property {Reader} [me] reader of the page
 */

/** Feature and queue on? @param {Core} core @returns {boolean} */
const isActive = (core) => core.late.featOn('next_print') && core.late.featOn('queue');

/** Skipped entries of this job. @param {Ctx} ctx @param {number} pid @param {Record<string, any>} job @returns {number[]} */
function skippedOf({ store }, pid, job) {
  const s = store.read(pid);
  return s.job === job.id ? s.skipped || [] : [];
}

/**
 * What the page shows for one printer.
 * @param {Ctx} ctx
 * @param {Record<string, any>} printer
 * @param {Record<string, any>[]} rows open queue rows
 * @returns {Record<string, any>|null} null = nothing to show
 */
function viewOf(ctx, printer, rows) {
  const { core, starts, store } = ctx, pid = printer.id, job = freeAfterJob(core, pid);
  if (!job || !rows.length || starts.pending(pid) || store.read(pid).off === zonedNow().ymd) return null;
  const base = { printer_id: pid, printer: printer.name };
  if (unrated(core, job)) return { ...base, none: 'Der letzte Druck brach ab oder misslang. Bewerte oder verwirf ihn erst unter „Druck erfassen“.' };
  const list = candidatesFor(ctx, rows, pid);
  if (!list.length) return { ...base, none: nothingText(rows, pid, stockColorNames(core.db)) };
  return { ...base, suggestion: suggestionOf(list, job, skippedOf(ctx, pid, job), ctx.me) };
}

/** Proposals of all active printers. @param {Ctx} ctx @returns {{ enabled: boolean, printers: Record<string, any>[] }} */
function listOf(ctx) {
  const { core } = ctx;
  if (!isActive(core)) return { enabled: false, printers: [] };
  const rows = core.late.queueFit(), runtimes = core.late.runtimes();
  const printers = core.db.prepare('SELECT id, name FROM printers WHERE active = 1 ORDER BY id').all().filter((p) => runtimes.has(p.id));
  const views = printers.map((p) => viewOf(ctx, p, rows)).filter(Boolean);
  return { enabled: true, printers: /** @type {Record<string, any>[]} */ (views) };
}

/** Skip the shown entry; after the last one start again at the best. @param {Ctx} ctx @param {number} pid @param {Record<string, any>} job @returns {void} */
function skipShown(ctx, pid, job) {
  const list = candidatesFor(ctx, ctx.core.late.queueFit(), pid);
  if (!list.length) return;
  const skipped = skippedOf(ctx, pid, job), next = [...skipped, pickFrom(list, skipped).c.row.id];
  ctx.store.write(pid, { ...ctx.store.read(pid), job: job.id, skipped: list.every((x) => next.includes(x.row.id)) ? [] : next });
}

/** "Anderen vorschlagen" or "Heute nicht mehr". @param {Ctx} ctx @param {Record<string, any>} body printer_id, action @returns {{ ok: boolean }} */
function choose(ctx, body) {
  const { core, store } = ctx;
  if (!isActive(core)) throw new core.HttpError(403, '„Nächsten Druck vorschlagen“ ist unter Einstellungen › Funktionen ausgeschaltet');
  if (!['other', 'today'].includes(body.action)) throw new core.HttpError(400, 'action: other oder today');
  const pid = Number(body.printer_id), job = freeAfterJob(core, pid);
  if (!job) throw new core.HttpError(409, 'Der Drucker ist nicht frei. Lade die Seite neu.');
  if (body.action === 'today') store.write(pid, { ...store.read(pid), off: zonedNow().ymd });
  else skipShown(ctx, pid, job);
  return { ok: true };
}

/**
 * Why the proposal no longer holds.
 * @param {Ctx} ctx
 * @param {number} pid
 * @param {number} id queue entry
 * @param {number} jobId job the proposal was made for
 * @returns {string} '' = it still holds
 */
function outdated(ctx, pid, id, jobId) {
  const { core, starts } = ctx;
  if (starts.pending(pid)) return 'An diesen Drucker ging gerade ein Start.';
  const last = freeAfterJob(core, pid);
  if (!last || last.id !== jobId) return 'Inzwischen lief ein anderer Druck oder der Drucker ist nicht frei.';
  if (unrated(core, last)) return 'Der letzte Druck ist noch nicht bewertet.';
  const fits = candidatesFor(ctx, core.late.queueFit(), pid).some((c) => c.row.id === id);
  return fits ? '' : 'Der Vorschlag passt nicht mehr: Eintrag, Filament, Düse oder Drucker haben sich geändert.';
}

/**
 * Before a start: a proposal is checked again, and every start is remembered until the printer reports it.
 * @param {Ctx} ctx
 * @param {number} pid
 * @param {number} id queue entry
 * @param {unknown} job job the proposal was made for; undefined = started without a proposal
 * @returns {() => void} undo, for a failed transfer
 */
function claim(ctx, pid, id, job) {
  const why = job === undefined || !isActive(ctx.core) ? '' : outdated(ctx, pid, id, Number(job));
  if (why) throw new ctx.core.HttpError(409, `${why} Lade die Seite neu und prüfe das Druckbett.`);
  return ctx.starts.claim(pid, id);
}

/**
 * Message after a print (message type "next"): only the proposal with a link into the app, never a button.
 * @param {Ctx} ctx
 * @param {number} jobId
 * @returns {boolean} false = feature off, the old message of the queue applies
 */
function announce(ctx, jobId) {
  const { core, starts, store } = ctx;
  if (!isActive(core)) return false;
  const job = /** @type {Record<string, any>} */ (core.getRow('printer_jobs', jobId)), pid = job.printer_id, free = freeAfterJob(core, pid);
  if (!free || free.id !== job.id || unrated(core, job) || store.read(pid).off === zonedNow().ymd || starts.pending(pid)) return true;
  const list = candidatesFor(ctx, core.late.queueFit(), pid);
  if (!list.length) return true; // nothing fits: said on the pages, not by message
  const s = suggestionOf(list, job, skippedOf(ctx, pid, job));
  const { notify, prTag } = core.late;
  notify('next', `next:${jobId}`, { title: `⏭ Nächster Druck: ${s.name}${prTag(pid)}`, hash: `#printer?p=${pid}`,
    text: `${[s.why, ...s.warnings].join('. ')}. Öffne die App, prüfe das Druckbett und starte dort.` });
  return true;
}

/**
 * Next print: proposal per printer, the two buttons, the check at the start and the message.
 * @param {Core} core shared store of all core parts (see lib/core/core.js)
 * @returns {void}
 */
export function createNextPrint(core) {
  const ctx = { core, starts: startMemory(core), store: choices(core) };
  Object.assign(core, /** @satisfies {CoreNextPrint} */ ({
    /** Proposals per printer for one reader. @param {Reader} [me] */
    nextPrintList: (me) => listOf({ ...ctx, me }),
    /** A button of the page. @param {Record<string, any>} body */
    nextPrintChoose: (body) => choose(ctx, body),
    /** Before a transfer. @param {number} pid @param {number} id @param {unknown} job */
    nextPrintClaim: (pid, id, job) => claim(ctx, pid, id, job),
    /** After a print. @param {number} jobId */
    nextPrintAfter: (jobId) => announce(ctx, jobId),
    /** A start sent but not reported yet. @param {number} pid */
    startPending: (pid) => ctx.starts.pending(pid),
    /** Starts of an entry not reported yet. @param {number} id */
    startsUnderWay: (id) => ctx.starts.count(id),
  }));
}
