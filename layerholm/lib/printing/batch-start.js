// Batch start (feature "batch_start", off by default): a person confirms several idle printers at once, the app then starts them one after
// the other with a pause in between. Every start takes the same way as a single start (queueSend), after everything was checked again.
// The run is stored, so another device sees it and a restart of the server never starts anything by itself.
import { MS_PER_HOUR, MS_PER_MINUTE, MS_PER_SECOND } from '../util/time-units.js';
import { settingSet } from '../core/setting-save.js';
import { stockColorNames } from '../inventory/color-rules.js';
import { isHeating, heatLoad, heatLimit } from '../printers/heat-watch.js';
import { ageMs, monoMs } from '../util/clock.js';
import { mayStartPrints } from './may-start.js';
import { onlyView } from '../core/view-visibility.js';
import { withRights } from '../auth/rights.js';
import { candidate, ranking, mayRun, misfit, printerBlock, unrated, newestJob } from './next-print.js';
import { canSendTo, queueNow, detailsOf } from './start-plan.js';

/** @typedef {import('../core/core.js').Core} Core */
/**
 * What createBatchStart adds to the core (areas see core in lib/core/core.js).
 * @typedef {object} CoreBatchStart
 * @property {(me: any) => Record<string, any>} batchView Proposal per idle printer and the state of the last run.
 * @property {(me: any, body: Record<string, any>) => Record<string, any>} batchPost Start the confirmed rows one after the other; stop: true
 *   cancels the rows that have not started yet.
 */

const SETTING = 'batch_run';
/** Pause between two starts in seconds: the choices of the dialog, the second one is preset */
const GAPS_S = [30, 120, 300, 600];
const GAP_DEFAULT_S = 120;
const GAP_MAX_S = 3600;
/** How often a start that waits for other printers to finish heating looks again */
const HEAT_POLL_MS = 2 * MS_PER_SECOND;
/** After this time a start that waits for the heating gives up */
const HEAT_GIVE_UP_MS = 30 * MS_PER_MINUTE;
/** A printer shows that it heats only after a while: a start this recent counts as heating */
const HEAT_LAG_MS = 90 * MS_PER_SECOND;
/** A stored start counts as under way this long while the printer has not reported a job */
const UNDER_WAY_MS = 10 * MS_PER_MINUTE;
/** A confirmation "bed is free" older than this starts nothing anymore */
const CONFIRM_MAX_MS = 2 * MS_PER_HOUR;
/** An answer from here on is a failed transfer, not a refusal */
const SERVER_ERROR = 500;
/** Rows of these states have reached the printer, or may have */
const SENT = ['sending', 'started', 'unknown'];

/**
 * Nothing goes on after a restart: what was still open is shown as not started.
 * @param {Record<string, any>|null} run stored run
 * @returns {boolean} true = it changed
 */
function closeAfterRestart(run) {
  const open = (run?.rows || []).filter((/** @type {any} */ r) => r.state === 'waiting' || r.state === 'sending');
  for (const r of open) {
    r.note = r.state === 'sending' ? 'Der Server startete während der Übertragung neu. Prüfe den Drucker.' : 'Der Server startete neu. Nicht gestartet.';
    r.state = r.state === 'sending' ? 'unknown' : 'stopped';
  }
  return open.length > 0;
}

/** Rows of the stored run whose print no printer has reported yet. @param {Core} core @param {any} run @returns {any[]} */
const underWay = (core, run) => (run?.rows || []).filter((/** @type {any} */ r) => r.state !== 'sending' && SENT.includes(r.state)
  && Date.now() - r.at < UNDER_WAY_MS && newestJob(core, r.printer_id) <= r.job_before);

/** Is a print of this entry running or on its way? Then it is not offered again. @param {Core} core @param {any} run @param {any} row @returns {boolean} */
const entryTaken = (core, run, row) => row.printers.some((/** @type {any} */ p) => p.running) || core.startsUnderWay(row.id) > 0
  || underWay(core, run).some((r) => r.entry_id === row.id);

/**
 * Why a printer cannot take a start now.
 * @param {Core} core
 * @param {any} run stored run
 * @param {number} pid
 * @param {Record<string, any>|undefined} p fit of any entry for this printer
 * @returns {string} '' = free
 */
function notFree(core, run, pid, p) {
  const live = core.bambuLive(pid);
  if (!live || live.status !== 'connected' || live.silent) return 'nicht verbunden';
  if (live.print?.state === 'PAUSE') return 'ist pausiert';
  if (core.isBusy(live)) return 'er druckt gerade';
  if (core.startPending(pid) || underWay(core, run).some((r) => r.printer_id === pid)) return 'gerade ging ein Start an diesen Drucker';
  if (p?.iface === 'bambu' && (live.nozzles || []).length > 1) return 'zwei Düsen: die App lädt nur hoch, starte am Drucker';
  return p ? printerBlock(p) : '';
}

/** Active printers the app is connected to. @param {Core} core @returns {{ id: number, name: string }[]} */
const connectedPrinters = (core) => /** @type {any[]} */ (core.db.prepare('SELECT id, name FROM printers WHERE active = 1 ORDER BY id').all())
  .filter((p) => core.runtimes.has(p.id));

/** Fit of the first entry for a printer: enough to say whether the printer itself is usable. @param {any[]} rows @param {number} pid */
const anyFit = (rows, pid) => rows[0]?.printers.find((/** @type {any} */ p) => p.id === pid);

/**
 * All pairs of free printer and fitting entry, the best first: fixed entries, then as the next-print proposal ranks them, then the
 * recommendation of the queue.
 * @param {Core} core
 * @param {any} run
 * @param {Record<string, any>[]} rows queue rows
 * @param {number[]} free printers
 * @returns {any[]}
 */
function pairsFor(core, run, rows, free) {
  const open = rows.map((row, index) => ({ row, index })).filter(({ row }) => row.file && !entryTaken(core, run, row));
  const pairs = free.flatMap((pid) => open.map(({ row, index }) => ({ row, index, p: row.printers.find((/** @type {any} */ x) => x.id === pid) }))
    .filter(({ row: r, p }) => p?.fits && mayRun(r, pid) && canSendTo(core, p, r.file))
    .map(({ row: r, index: i, p }) => candidate(core, r, p, i)));
  /** The recommendation of the queue. @param {any} c @returns {number} */
  const best = (c) => Number(c.row.best?.id === c.p.id);
  return pairs.sort((a, b) => Number(!a.row.pinned) - Number(!b.row.pinned) || ranking({ ...a, index: 0 }, { ...b, index: 0 }) || best(b) - best(a)
    || a.index - b.index || a.p.id - b.p.id);
}

/**
 * The proposal: every free printer at most once, every entry at most once, every roll for one printer only.
 * @param {Core} core
 * @param {any} run stored run
 * @returns {{ printers: any[], left_out: { printer: string, why: string }[] }}
 */
function proposal(core, run) {
  const { rows, items } = queueNow(core), printers = connectedPrinters(core);
  const blocked = new Map(printers.map((p) => [p.id, notFree(core, run, p.id, anyFit(rows, p.id))]));
  const chosen = new Map(), entries = new Set(), spools = new Set();
  for (const c of pairsFor(core, run, rows, printers.map((p) => p.id).filter((id) => !blocked.get(id)))) {
    if (chosen.has(c.p.id) || entries.has(c.row.id)) continue;
    const item = items.get(c.row.id), details = detailsOf(core, { ...c, item, failed: failedLast(core, c.p.id) });
    const ids = details.spools.map((r) => r.spool_id).filter(Boolean);
    if (ids.some((id) => spools.has(id))) continue;
    for (const id of ids) spools.add(id);
    entries.add(c.row.id);
    chosen.set(c.p.id, { entry: { id: c.row.id, name: c.row.name, file: c.row.file, duration_s: c.row.duration_s, qty: c.row.qty, pinned: !!c.row.pinned,
      due: c.deadline ? `${c.deadline.word} ${c.deadline.date.split('-').reverse().join('.')}` : '' }, ...details });
  }
  return { printers: printers.filter((p) => chosen.has(p.id)).map((p) => ({ printer_id: p.id, printer: p.name, bed: core.bedWatch.mark(p.id), ...chosen.get(p.id) })),
    left_out: printers.filter((p) => !chosen.has(p.id)).map((p) => ({ printer: p.name, why: blocked.get(p.id) || whyNothing(core, rows, p.id) })) };
}

/** Did the last print of the printer fail without anybody having looked at it? @param {Core} core @param {number} pid @returns {boolean} */
function failedLast(core, pid) {
  const job = core.db.prepare('SELECT * FROM printer_jobs WHERE printer_id = ? ORDER BY id DESC LIMIT 1').get(pid);
  return !!job?.ended_at && unrated(core, job);
}

/** Why a free printer gets nothing. @param {Core} core @param {any[]} rows @param {number} pid @returns {string} */
function whyNothing(core, rows, pid) {
  const found = rows.map((row) => ({ row, p: row.printers.find((/** @type {any} */ x) => x.id === pid) })).find(({ row, p }) => p && !p.fits && mayRun(row, pid));
  return found ? misfit(found.row, found.p, stockColorNames(core.db)) : 'kein weiterer passender Eintrag';
}

/** Why the printer is not free; a reason that names the printer itself stands alone. @param {string} why @returns {string} */
const notFreeText = (why) => (why.startsWith('Der Drucker') ? why : `Der Drucker ist nicht frei: ${why}`);

/**
 * Check one row again right before its start. The spools must be the same and there must be no warning the person has not seen.
 * @param {Core} core
 * @param {any} run
 * @param {any} row row of the run
 * @returns {string} '' = start it
 */
function changedSince(core, run, row) {
  const { rows, items } = queueNow(core);
  const entry = rows.find((r) => r.id === row.entry_id);
  if (!entry) return 'Der Eintrag ist nicht mehr in der Warteschlange';
  const p = entry.printers.find((/** @type {any} */ x) => x.id === row.printer_id);
  if (!p) return 'Der Drucker ist nicht mehr da';
  const busy = notFree(core, run, row.printer_id, p);
  if (busy) return notFreeText(busy);
  const bed = core.bedWatch.changed(row.printer_id, row.bed);
  if (bed) return bed;
  if (entryTaken(core, run, entry)) return 'Der Eintrag ist schon gestartet';
  if (!mayRun(entry, row.printer_id)) return 'Der Eintrag ist jetzt einem anderen Drucker zugeordnet';
  if (!p.fits) return misfit(entry, p, stockColorNames(core.db));
  return detailChange(core, row, entry, p, items.get(entry.id));
}

/** Rolls, warnings and plate against what the person confirmed. @param {Core} core @param {any} row @param {any} entry @param {any} p @param {any} item */
function detailChange(core, row, entry, p, item) {
  const c = candidate(core, entry, p, 0);
  const now = detailsOf(core, { ...c, item, failed: failedLast(core, p.id) });
  if (now.spools_key !== row.spools) return 'Die Rollen haben sich geändert';
  const fresh = now.warnings.find((w) => !row.seen.includes(w.key));
  if (fresh) return `Neue Warnung: ${fresh.text}`;
  return now.plate.question && !row.bed_plate ? 'Die Druckplatte ist nicht bestätigt' : '';
}

/**
 * Would this start heat too many printers at once? Only with the heat warning on; it counts like the warning does.
 * @param {Core} core
 * @param {any} run
 * @param {number} pid
 * @returns {string} '' = no
 */
function heatBlocks(core, run, pid) {
  if (!core.featOn('heat_warning')) return '';
  const recent = new Set((run.rows || []).filter((/** @type {any} */ r) => r.state === 'started' && Date.now() - r.at < HEAT_LAG_MS)
    .map((/** @type {any} */ r) => r.printer_id));
  const heating = connectedPrinters(core).filter((p) => p.id !== pid && (recent.has(p.id) || isHeating(core.bambuLive(p.id))));
  if (!heating.length) return '';
  const load = heatLoad([...heating, { id: pid }].map((p) => core.assist.heatOf(p.id)), heatLimit(core.getSettings()));
  return load.over ? `Wartet: ${heating.length} ${heating.length === 1 ? 'Drucker heizt' : 'Drucker heizen'} noch (Heiz-Warnung)` : '';
}

/**
 * The stored run and the timer that works through it.
 * @param {Core} core
 */
function createRunner(core) {
  /** @type {{ run: any, me: any, despite: boolean, timer: any, busy: boolean }} */
  const s = { run: core.getSettings()[SETTING] || null, me: null, despite: false, timer: null, busy: false };
  /** Store the run. */
  const save = () => { settingSet(core.db, SETTING, s.run); };
  if (closeAfterRestart(s.run)) save();
  /** Is a run going on? @returns {boolean} */
  const active = () => s.busy || !!s.run?.rows.some((/** @type {any} */ r) => r.state === 'waiting');
  /** End the rows that have not started. @param {string} state @param {string} note */
  const close = (state, note) => {
    clearTimeout(s.timer);
    for (const r of s.run?.rows || []) if (r.state === 'waiting') Object.assign(r, { state, note });
    save();
  };
  /** Look at the next row after a pause. @param {number} ms */
  const later = (ms) => { clearTimeout(s.timer); s.timer = setTimeout(() => { void step(core, s, { save, close, later }); }, ms); s.timer.unref(); };
  return { s, save, active, close, later };
}

/** May the person who clicked still start prints, and is the function still on? Throws otherwise. @param {Core} core @param {any} s */
function stillAllowed(core, s) {
  if (!core.featOn('batch_start') || !core.featOn('queue')) throw new Error('„Mehrere starten“ ist ausgeschaltet');
  if (ageMs(s.run.at, s.run.mono) > CONFIRM_MAX_MS) throw new Error('Die Bestätigung ist älter als zwei Stunden. Prüfe die Betten und starte neu');
  const user = withRights(/** @type {any} */ (core.db.prepare('SELECT role, rights FROM users WHERE id = ?').get(s.me.id)));
  if (!mayStartPrints(user)) throw new Error(`${s.me.name} darf keine Drucke mehr starten`);
  assertNoAlarm(core, s);
}

/** While a smoke alarm runs the rest starts only if the person went ahead despite it. @param {Core} core @param {any} s */
function assertNoAlarm(core, s) {
  try { core.security.alarmGuard(s.me, { despite_alarm: s.despite }); }
  catch { throw new Error('Der Rauchmelder meldet Alarm. Der Rest startet nicht'); }
}

/**
 * Send one row, the same way as a single start.
 * @param {Core} core
 * @param {any} s state of the runner
 * @param {any} row
 * @param {() => void} save
 * @returns {Promise<void>}
 */
async function sendRow(core, s, row, save) {
  Object.assign(row, { state: 'sending', note: '', at: Date.now(), job_before: newestJob(core, row.printer_id) });
  save();
  try {
    const why = changedSince(core, s.run, row);
    if (why) throw new Error(why);
    const r = /** @type {any} */ (await core.queueSend(row.entry_id, { printer_id: row.printer_id, start: true, bed_clear: true, own_risk: true,
      levelling: true, timelapse: false, bed: row.bed }));
    Object.assign(row, { state: r.started ? 'started' : 'refused', note: r.started ? '' : 'Nur hochgeladen, starte am Drucker', at: Date.now() });
  } catch (e) {
    const err = /** @type {Error & { status?: number }} */ (e);
    // a transfer that broke off may still have reached the printer
    Object.assign(row, { state: Number(err.status) >= SERVER_ERROR ? 'unknown' : 'refused', note: err.message });
  }
  save();
  core.logEvent(row.state === 'refused' ? 'info' : 'warn', 'Sammelstart',
    `${row.name} an ${row.printer}: ${row.state === 'started' ? 'ist gestartet' : `nicht gestartet (${row.note})`}`, s.run.by);
}

/**
 * Work on the next waiting row.
 * @param {Core} core
 * @param {any} s state of the runner
 * @param {{ save: () => void, close: (state: string, note: string) => void, later: (ms: number) => void }} run
 * @returns {Promise<void>}
 */
async function step(core, s, { save, close, later }) {
  const row = s.run.rows.find((/** @type {any} */ r) => r.state === 'waiting');
  if (!row || s.busy) return;
  try { stillAllowed(core, s); } catch (e) { close('stopped', /** @type {Error} */ (e).message); return; }
  const heat = heatBlocks(core, s.run, row.printer_id);
  if (heat && Date.now() - (row.waits_since ||= Date.now()) < HEAT_GIVE_UP_MS) { row.note = heat; save(); later(HEAT_POLL_MS); return; }
  if (heat) Object.assign(row, { state: 'refused', note: 'Zu lange gewartet: andere Drucker heizen noch' });
  else {
    s.busy = true;
    try { await sendRow(core, s, row, save); } finally { s.busy = false; }
  }
  save();
  if (s.run.rows.some((/** @type {any} */ r) => r.state === 'waiting')) later(row.state !== 'refused' ? s.run.gap_s * MS_PER_SECOND : 0);
}

/**
 * The rows the person ticked, checked for their form: one printer and one entry each, no roll twice, "bed is free" on every one.
 * @param {Core} core
 * @param {Record<string, any>} body rows, own_risk
 * @returns {any[]}
 */
function wantedRows(core, body) {
  const list = Array.isArray(body.rows) ? body.rows : [];
  if (!list.length) throw new core.HttpError(400, 'Hake bei mindestens einem Drucker „Bett ist frei“ an');
  if (body.own_risk !== true) throw new core.HttpError(400, 'Bestätigen: Starten auf eigene Gefahr');
  if (list.some((r) => r?.bed_clear !== true)) throw new core.HttpError(400, 'Bestätigen, dass das Druckbett frei ist');
  const rows = list.map((r) => ({ printer_id: Number(r.printer_id), entry_id: Number(r.entry_id), spools: String(r.spools), bed_plate: r.bed_plate === true,
    bed: String(r.bed), seen: Array.isArray(r.warnings) ? r.warnings.map(String) : [], state: 'waiting', note: '' }));
  const spools = rows.flatMap((r) => spoolIds(r.spools));
  if (new Set(rows.map((r) => r.printer_id)).size < rows.length || new Set(rows.map((r) => r.entry_id)).size < rows.length || new Set(spools).size < spools.length) {
    throw new core.HttpError(409, 'Ein Drucker, ein Eintrag oder eine Rolle kommt doppelt vor. Öffne „Mehrere starten“ neu');
  }
  return rows.map((r) => named(core, r));
}

/** The roll numbers inside a spools key. @param {string} key @returns {number[]} */
function spoolIds(key) {
  try { return [...new Set(JSON.parse(key).map((/** @type {any[]} */ r) => r[0]).filter(Boolean))]; } catch { return []; /* the check before the start refuses it */ }
}

/** A row with the names it is shown with. @param {Core} core @param {any} r @returns {any} */
function named(core, r) {
  const printer = core.getRow('printers', r.printer_id), entry = core.getRow('planned_prints', r.entry_id);
  if (!printer || !entry) throw new core.HttpError(409, 'Drucker oder Eintrag gibt es nicht mehr. Öffne „Mehrere starten“ neu');
  return { ...r, printer: printer.name, name: entry.name };
}

/** What the pages see of a run. @param {any} run @param {boolean} active */
const runView = (run, active) => (run ? { id: run.id, at: run.at, by: run.by, gap_s: run.gap_s, active,
  rows: run.rows.map((/** @type {any} */ r) => ({ printer_id: r.printer_id, printer: r.printer, name: r.name, state: r.state, note: r.note })) } : null);

/** "View only" and reading keys do not learn who started the run. @param {any} me @param {any} run @returns {any} */
const seenBy = (me, run) => (run && onlyView(me) ? { ...run, by: null } : run);

/** A row whose bed changed since the window was opened is refused at once. @param {Core} core @param {any} row @returns {any} */
function checkedBed(core, row) {
  const why = core.bedWatch.changed(row.printer_id, row.bed);
  return why ? { ...row, state: 'refused', note: why } : row;
}

/** The function must be on. @param {Core} core */
function assertOn(core) {
  if (!core.featOn('batch_start') || !core.featOn('queue')) throw new core.HttpError(403, '„Mehrere starten“ ist unter Einstellungen › Funktionen ausgeschaltet');
}

/**
 * Start a run. Nothing between the checks and the new run waits, so two clicks cannot both pass.
 * @param {Core} core
 * @param {ReturnType<typeof createRunner>} runner
 * @param {any} me
 * @param {Record<string, any>} body rows, rev, gap_s, own_risk, despite_alarm
 */
function startRun(core, { s, save, active, later }, me, body) {
  assertOn(core);
  if (!mayStartPrints(me)) throw new core.HttpError(403, 'Du darfst keine Drucke starten');
  core.security.alarmGuard(me, body);
  if (active()) throw new core.HttpError(409, 'Es läuft schon eine Reihe. Warte, bis sie fertig ist, oder brich sie ab');
  if (Number(body.rev) !== (s.run?.id || 0)) throw new core.HttpError(409, 'Inzwischen wurde schon gestartet. Öffne „Mehrere starten“ neu und prüfe die Betten');
  const rows = wantedRows(core, body).map((r) => checkedBed(core, r));
  const gap = Math.min(GAP_MAX_S, Math.max(0, Number(body.gap_s ?? GAP_DEFAULT_S) || 0));
  Object.assign(s, { me, despite: body.despite_alarm === true, run: { id: (s.run?.id || 0) + 1, at: Date.now(), mono: monoMs(), by: me.name, gap_s: gap, rows } });
  save();
  core.logEvent('warn', 'Sammelstart', `${rows.length} Drucker bestätigt: ${rows.map((r) => r.printer).join(', ')}`, me?.name || null);
  later(0);
  return { ok: true, run: runView(s.run, true) };
}

/**
 * Cancel what has not started; a transfer under way ends as it ends. Stopping needs no right to start: whoever may write may stop.
 * @param {Core} core
 * @param {ReturnType<typeof createRunner>} runner
 * @param {any} me
 */
function stopRun(core, runner, me) {
  assertOn(core);
  runner.close('cancelled', 'Abgebrochen');
  core.logEvent('info', 'Sammelstart', 'Reihe abgebrochen', me?.name || null);
  return { ok: true, run: runView(runner.s.run, runner.active()) };
}

/**
 * Batch start: the proposal, the run and its cancellation.
 * @param {Core} core shared store of all core parts (see lib/core/core.js)
 * @returns {void}
 */
export function createBatchStart(core) {
  const runner = createRunner(core);
  Object.assign(core, /** @satisfies {CoreBatchStart} */ ({
    /** What the queue page shows. @param {any} me */
    batchView: (me) => {
      if (!core.featOn('batch_start') || !core.featOn('queue')) return { enabled: false };
      const plan = mayStartPrints(me) && !runner.active() ? proposal(core, runner.s.run) : { printers: [], left_out: [] };
      return { enabled: true, rev: runner.s.run?.id || 0, gaps: GAPS_S, gap: GAP_DEFAULT_S, run: seenBy(me, runView(runner.s.run, runner.active())), ...plan };
    },
    /** Start or cancel. @param {any} me @param {Record<string, any>} body */
    batchPost: (me, body) => (body.stop === true ? stopRun(core, runner, me) : startRun(core, runner, me, body)),
  }));
}
