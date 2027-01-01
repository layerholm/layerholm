// Print wishes: wishes from guests arrive via the gateway (lib/gateway/gateway-wish-import.js); the workshop also enters wishes itself – with title, link,
// model from the library, colour/material and optionally an own file. Whoever manages the wishes answers, accepts them (→ queue)
// or rejects them. Photo without metadata (lib/guests/wish-photo.js); "accept as project" creates a project with a person.
// The app keeps no guest accounts (M9): guests change, answer and withdraw only in the gateway. The state follows queue and project (lib/guests/wish-state.js).
import { nameKey } from '../util/name-key.js';
import { wishTraceKeep } from '../guests/wish-traces.js';
import { rgbOut, COLOR_SIMILAR_DISTANCE } from '../inventory/filament-db.js';
import { colorDistancePerceived } from '../inventory/color-rules.js';
import { readNumber, readText, nowIso } from '../core/input-values.js';
import { createWishFiles } from '../guests/wish-files.js';
import { photoSave, photoSend } from '../guests/wish-photo.js';
import { imageSend, imagesOfWish } from '../guests/wish-images.js';
import { progressFrom } from '../billing/sales.js';
import { purchaseHidden, wishForView, wishPeopleHidden } from '../core/view-visibility.js';
import { USE_PURPOSES, helpFor, materialSelection, materialHelp, purposeText } from '../inventory/material-help.js';
import { GUEST_OPEN, furtherColors, wishFields, wishPhoto } from '../guests/wish-guest.js';
import { createWishState, projectFinish } from '../guests/wish-state.js';
import { createWishMaterial } from '../guests/wish-material.js';
import { decidesPickup, wishesWaiting } from '../guests/wish-attention.js';
import { cardState, createSeenCheck } from '../guests/wish-seen.js';
import { noteFilaments, planAgain, planFile } from '../guests/wish-parts-queue.js';
import { listScope } from '../util/read-scope.js';
import { LIST_STATES, partsColorLines, partsLoad, partsReset } from '../guests/wish-parts.js';
import { guestInfo } from '../guests/guest-info.js';
import { infoFrame } from '../guests/guest-data.js';
import { backupMonths } from '../core/retention.js';
import { attachmentHeader, onShelf, round2 } from '../util/util.js';
import { projectStock } from '../inventory/project-stock.js';
import { MAX_MESSAGE, FROM_WORKSHOP, readSet, messageSave, historyDelete, historyFrom, workshopName } from '../guests/wish-history.js';
import { mustExist } from '../http/http-error.js';
import { DELETED_NAME } from '../gateway/gateway-guest-delete.js';
import { isOn } from '../core/features.js';
import { createWishAppointment, editingText } from '../guests/wish-appointment.js';
import { GUEST_LOCK_MESSAGE, isGuestWish } from '../guests/guest-wish-lock.js';

// query: follow-up question to the wisher – they see it after logging in at their wish; changed: the guest has answered or changed
// (counts like "new" in the red number until the workshop processes the wish)
export const WISH_STATUS = { new: 'Neu', changed: 'Geändert', query: 'Rückfrage', accepted: 'Angenommen', printed: 'Gedruckt', collected: 'Abgeholt', rejected: 'Abgelehnt',
  withdrawn: 'Zurückgezogen' };
/** States the workshop still has something to do with; /wuensche of the bot lists them */
export const WISH_OPEN_STATES = ['new', 'changed', 'query', 'accepted', 'printed'];
/** States after the acceptance in which the guest can still answer: a question of the workshop is marked (art 'frage') and waits for an answer */
const QUESTION_AFTER = ['accepted', 'printed'];
/**
 * Every route on one wish, as "METHOD sub". 'read' only reads; 'open' writes something that does not reach the guest; 'locked' carries a decision or a text
 * to the guest and is refused to an API key on a guest wish. A route that is not listed here does not exist (404), so a new one needs a decision
 * (tests/wish-api-guest-lock-test.mjs).
 */
export const WISH_ID_ROUTES = Object.freeze({
  'GET file': 'read', 'GET thumb': 'read', 'GET mesh': 'read', 'GET image': 'read', 'GET photo': 'read', 'GET appointment': 'read',
  'PUT ': 'locked', 'DELETE ': 'locked', 'POST appointment': 'locked', 'POST plan': 'locked', 'POST project': 'locked', 'POST question': 'locked',
  'POST material': 'locked', 'POST parts': 'locked',
  'POST file': 'open', 'POST scan': 'open', 'POST library': 'open', 'POST printfile': 'open',
});
/** The list shows every open wish and at most this many finished ones, newest first */
const DONE_LIMIT = 500;
/** SQL condition: the workshop still has something to do with the wish */
const OPEN_SQL = `status IN (${WISH_OPEN_STATES.map((name) => `'${name}'`).join(', ')})`;
const LIST_SQL = `SELECT * FROM wishes WHERE ${OPEN_SQL} OR id IN (SELECT id FROM wishes WHERE NOT ${OPEN_SQL} ORDER BY id DESC LIMIT ${DONE_LIMIT}) ORDER BY id DESC`;
/** Longest reason for the guest when a wish is declined (like other guest-facing texts, e.g. the link) */
export const REJECT_REASON_MAX = 500;

/**
 * Reason for the guest after a save: only status 'abgelehnt' carries one, any other status clears it, a save without status keeps it.
 * @param {Record<string, any>} body
 * @param {Record<string, any>} wish
 * @returns {string|null}
 */
function rejectReason(body, wish) {
  if (body.status && body.status !== 'rejected') return null;
  const sent = 'reason' in body && (body.status || wish.status) === 'rejected';
  return sent ? readText(body.reason, REJECT_REASON_MAX) : wish.reject_reason ?? null;
}

/** Refusal of a change of state on a withdrawn wish; the page reloads on it */
export const WITHDRAWN_REFUSAL = 'Der Wunsch ist zurückgezogen. Daran ändert sich nichts mehr.';

/**
 * A change of state starts from what the window showed: an old window, a second device or a script must not overwrite what happened
 * meanwhile – above all a withdrawal of the guest. `from` (optional) is the state the window showed.
 * @param {import('../core/types.js').HttpErrorClass} HttpError
 * @param {Record<string, any>} wish as stored now
 * @param {unknown} from
 * @param {string} [to] state asked for
 * @returns {void}
 * @throws {Error} HttpError 409
 */
function checkState(HttpError, wish, from, to = undefined) {
  if (wish.status === 'withdrawn' && to !== 'withdrawn') throw new HttpError(409, WITHDRAWN_REFUSAL);
  if (from && from !== wish.status) {
    throw new HttpError(409, `Der Wunsch hat inzwischen einen anderen Stand: ${WISH_STATUS[wish.status] || wish.status}. Nichts wurde geändert.`);
  }
}

/** Is the accepted wish already in the queue with something to print? @param {import('../core/types.js').Db} db @param {Record<string, any>} wish */
const inQueue = (db, wish) => wish.status === 'accepted' && Boolean(db.prepare('SELECT 1 FROM planned_prints WHERE wish_id = ? AND COALESCE(done, 0) = 0').get(wish.id));

/**
 * Save status, answer and reason of a wish (the workshop has processed it: the hint "guest has answered" goes away).
 * @param {import('../core/types.js').Db} db
 * @param {Record<string, any>} wish row before the change
 * @param {Record<string, any>} body
 * @param {string|null} answer
 * @returns {void}
 */
function wishRowSave(db, wish, body, answer) {
  if (body.status && GUEST_OPEN.includes(wish.status) && LIST_STATES.includes(body.status)) partsReset(db, wish, body.status);
  db.prepare('UPDATE wishes SET status = ?, answer = ?, reject_reason = ?, guest_hint = NULL, updated_at = ? WHERE id = ?')
    .run(body.status || wish.status, answer, rejectReason(body, wish), nowIso(), wish.id);
}

/**
 * Row of the parts list for the app: number, quantity, material, colour, colour code, printed quantity and whether the workshop added it after the print.
 * @param {import('../guests/wish-parts.js').WishPart} r
 * @returns {{ id: number|null, qty: number, material: string|null, color: string|null, color_hex: string|null, done_qty: number, reprint: boolean, given_up: number }}
 */
const partPublic = (r) => ({ id: r.id, qty: r.qty, material: r.material, color: r.color, color_hex: r.color_hex, done_qty: r.done_qty, reprint: r.reprint === 1,
  given_up: r.given_up });

/**
 * Placeholder entry in the queue for a wish without a sliced file (with colour/material as filament specification).
 * @param {import('../core/types.js').Db} db
 * @param {Record<string, any>} wish
 * @param {number|null} partId first row of the parts list (the entry belongs to it)
 * @returns {number} number of the entry
 */
function addReminderToQueue(db, wish, partId) {
  const filaments = noteFilaments(wish);
  // without guest name: the queue also goes to the Telegram group ('/warteschlange') and to every role (owner decision
  // 30.11., K6-9) – whoever wishes it is found at the wish (wish_id)
  const name = `🙋 ${wish.title}`;
  return Number(db.prepare('INSERT INTO planned_prints (name, qty, filaments, created_at, wish_id, wish_part_id) VALUES (?, ?, ?, ?, ?, ?)')
    .run(name, wish.qty, JSON.stringify(filaments), nowIso(), wish.id, partId).lastInsertRowid);
}

/** Notification about a wish entered in the app. It goes through foreign services (Telegram, ntfy, mail, webhooks): no names and no texts of people. */
export const WISH_NOTICE = 'Neuer Druckwunsch eingegangen. Einzelheiten in der App';

/**
 * Older placeholder entries in the queue carried the guest name in brackets after the title – remove the name (K6-9; otherwise it would remain even after the
 * guest is deleted). Runs on every start, does nothing afterwards.
 * @param {import('../core/types.js').Db} db
 * @returns {void}
 */
export function noteWithoutNames(db) {
  for (const p of db.prepare("SELECT p.id, p.name, w.title FROM planned_prints p JOIN wishes w ON w.id = p.wish_id WHERE p.name LIKE '% (für %)'").all()) {
    if (String(p.name).startsWith(`🙋 ${p.title} (für `)) db.prepare('UPDATE planned_prints SET name = ? WHERE id = ?').run(`🙋 ${p.title}`, p.id);
  }
}

/**
 * State of the accepted project (open → printed → handed over, appointment) – only the bare minimum, no costs.
 * @param {import('../core/types.js').Db} db
 * @param {Record<string, any>} wish
 * reprint_open: the wish has a new open row after the print but the project already stands at "fertig" or beyond; the project is not put back by itself,
 * the workshop sees a hint (owner decision 16.12.).
 * @returns {{ text: string, due_date: string|null, reprint_open?: boolean }|null}
 */
function projectState(db, wish) {
  const project = wish.project_id ? db.prepare('SELECT stage, closed, handover, due_date FROM projects WHERE id = ?').get(wish.project_id) : null;
  if (!project) return null;
  const { stage, stages } = progressFrom(project);
  const text = (stages.find(([k]) => k === stage) || [stage, stage])[1];
  return { text, due_date: project.due_date || null, ...(stage !== 'open' && reprintOpen(db, wish) ? { reprint_open: true } : {}) };
}

/**
 * Is the wish accepted again with a row the workshop added after the print that is still open?
 * @param {import('../core/types.js').Db} db
 * @param {Record<string, any>} wish
 * @returns {boolean}
 */
function reprintOpen(db, wish) {
  if (wish.status !== 'accepted') return false;
  const sql = 'SELECT 1 FROM wish_parts WHERE wish_id = ? AND reprint = 1 AND done_qty < qty - given_up';
  try { return Boolean(db.prepare(sql).get(wish.id)); } catch { return false; /* no table */ }
}

/** function "multiple colours per wish" off: do not accept further colours of a new wish (test run 9, F9d-01) */
const ONLY_ONE_COLOR = Object.freeze({ more_colors: null });

/**
 * Costs per wish: sum of the prints in the wish's project (also failed prints – they belong to what the wish has cost).
 * Only for the workshop; guests and "view only" do not get them (see wishList).
 * @param {import('../core/types.js').Db} db
 * @param {Record<string, any>} settings
 * @returns {Map<number, { prints: number, amount: number }>} by project no.
 */
function costsPerWishProject(db, settings) {
  const lines = /** @type {Array<{ project_id: number, print_count: number, amount: number }>} */ (db.prepare(`SELECT project_id, COUNT(*) AS print_count,
    ROUND(COALESCE(SUM(cost_total), 0), 2) AS amount FROM prints WHERE project_id IN (SELECT project_id FROM wishes WHERE project_id IS NOT NULL)
    GROUP BY project_id`).all());
  const out = new Map(lines.map((z) => [z.project_id, { prints: z.print_count, amount: z.amount }]));
  for (const [id, stock] of projectStock(db, settings)) {
    const at = out.get(id) || { prints: 0, amount: 0 };
    if (stock.cost) out.set(id, { prints: at.prints, amount: round2(at.amount + stock.cost) });
  }
  return out;
}

/**
 * Colour suggestion for the workshop: if no spool of the wish's material with (almost) this colour is in stock, the three types with
 * the nearest colour code from the filament database; otherwise null.
 * @param {import('../core/types.js').Db} db
 * @param {(() => any)|undefined} filamentDb filament database (may be missing)
 * @param {Record<string, any>} wish
 * @returns {{ in_stock: boolean, suggestions: object[] }|null}
 */
function colorSuggestion(db, filamentDb, wish, lentOn) {
  const target = rgbOut(wish.color_hex);
  if (!target) return null;
  const spools = db.prepare("SELECT material, color_hex, lent_to FROM spools WHERE status <> 'empty' AND color_hex IS NOT NULL").all()
    .filter(onShelf(lentOn)).filter((s) => !wish.material || nameKey(s.material) === nameKey(wish.material));
  if (spools.some((s) => rgbOut(s.color_hex) && colorDistancePerceived(target, rgbOut(s.color_hex)) < COLOR_SIMILAR_DISTANCE)) return { in_stock: true, suggestions: [] };
  const fdb = typeof filamentDb === 'function' ? filamentDb() : null;
  return { in_stock: false, suggestions: fdb ? fdb.nearestColors(wish.material || '', wish.color_hex, 3) : [] };
}

/**
 * Information about a guest account including part of the guest gateway (lib/gateway/gateway-info.js; the gateway is only asked if the account exists).
 * @param {import('../inventory/stock-workshop.js').StockWorkbenchContext} ctx
 * @param {string} userId account number from the URL
 * @returns {Promise<Record<string, any>|null>} null if there is no guest account with this number
 */
async function guestInfoReport(ctx, userId) {
  const number = /^\d+$/.test(String(userId || '')) ? Number(userId) : null;
  if (!number || !guestInfo(ctx.db, number, '')) return null;
  const gatewayPart = ctx.gatewayInfo ? await ctx.gatewayInfo.retrieve(number) : null;
  const setting = ctx.getSettings();
  const frame = infoFrame({ workshop: String(setting.biz_name || '').trim(), contact: String(setting.guest_privacy_contact || '').trim() },
    { gatewayDeleteDays: Number(setting.gateway_delete_days), backupMonths: backupMonths(setting) });
  return guestInfo(ctx.db, number, setting.biz_name || '', gatewayPart, frame);
}

/**
 * Photo a guest attached to a wish or a message (only with the function "guest_gateway_photos").
 * @param {{ db: import('../core/types.js').Db, wishById: (id: number) => unknown, featOn: (name: string) => boolean,
 *   HttpError: any }} deps
 * @param {any} res
 * @param {number} id wish
 * @param {URL} url query n = id of the photo
 * @returns {void}
 */
function wishImageShow({ db, wishById, featOn, HttpError }, res, id, url) {
  if (!featOn('guest_gateway_photos')) throw new HttpError(404, 'Fotos der Gäste sind ausgeschaltet (Einstellungen › Funktionen)');
  if (!wishById(id)) throw new HttpError(404, 'Nicht gefunden');
  imageSend(res, db, id, url.searchParams.get('n'), HttpError);
}

/**
 * Information (Art. 15) about a guest account as a file – only the admin (test run 8, K8-04).
 * @param {import('../inventory/stock-workshop.js').StockWorkbenchContext} ctx
 * @param {any} res
 * @param {any} me
 * @param {string} userId account number from the URL
 * @returns {Promise<void>}
 */
async function guestInfoSend(ctx, res, me, userId) {
  const { HttpError } = ctx;
  if (!me || me.role !== 'admin') throw new HttpError(403, 'Nur für Admins');
  const report = mustExist(await guestInfoReport(ctx, userId), 'Kein Gast-Konto mit dieser Nummer');
  res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8', 'Content-Disposition': attachmentHeader(`auskunft-gast-${userId}.json`) });
  res.end(JSON.stringify(report, null, 2));
}

/**
 * Answer to a sent message: says whether the gateway takes it at once.
 * @param {Record<string, any>} wish
 * @param {Record<string, any>} ctx
 * @returns {Record<string, any>}
 */
const sent = (wish, ctx) => (wish.gateway_ref ? { ...wish, gateway_connected: ctx.gatewayWishes?.connected?.() ?? true } : wish);

/**
 * The colour suggestion of a list, computed once per material and colour.
 * @param {any} reads read scope of the list
 * @param {(() => any)|undefined} filamentDb
 * @param {boolean} lentOn
 * @returns {(wish: Record<string, any>) => ReturnType<typeof colorSuggestion>}
 */
const suggestionsOnce = (reads, filamentDb, lentOn) => (wish) => reads.once(`color ${JSON.stringify([wish.material, wish.color_hex])}`,
  () => colorSuggestion(reads, filamentDb, wish, lentOn));

/**
 * Print wishes and routes /api/wishes/…
 * @param {import('../inventory/stock-workshop.js').StockWorkbenchContext} ctx
 * @returns {{ handleRoutes: (req: any, res: any, action: string, sub: string, id: number|null, url: URL, me: any) => Promise<boolean>,
 *   openCount: (me?: any) => number, fileFromGateway: (wishId: number, content: Buffer, name: string) => Promise<{ state: string, detail: string|null }> }}
 */
export function createPrintWishes(ctx) {
  const { db, HttpError, send, readBody, library, queueAddFile, featOn, slicedPath, notifyQuietly, DATA_DIR, getSettings, transaction } = ctx;
  const wishById = (id) => db.prepare('SELECT * FROM wishes WHERE id = ?').get(id);
  const appointment = createWishAppointment({ db, HttpError, getSettings, featOn, transaction, send, readBody, wishById, wishPublic: (w) => wishPublic(w),
    createProject: (wishId) => assumption.toProject(wishId) });
  noteWithoutNames(db);
  /**
   * Wish for output: status text, (if linked) the library model, the state of the project and the message history with
   * "new" from the reader's point of view including count (unread_messages).
   * @param {Record<string, any>} wish
   * @param {'guest'|'workshop'} [visibility] who is reading
   * @returns {object}
   */
  const wishPublic = (wish, visibility = FROM_WORKSHOP, reads = /** @type {any} */ (db)) => {
    const model = wish.model_id ? reads.prepare('SELECT id, name, thumb FROM models WHERE id = ?').get(wish.model_id) : null;
    const messages = historyFrom(reads, wish, workshopName(getSettings()), visibility);
    const project = projectState(reads, wish), extra = appointment.extra(wish, project, reads), parts = partsLoad(reads, wish);
    return { ...wish, ...extra, more_colors: furtherColors(wish.more_colors), parts: parts.map(partPublic),
      status_label: extra.in_progress ? editingText(parts) : WISH_STATUS[wish.status] || wish.status, model: model || null,
      state: project, queued: Boolean(reads.prepare('SELECT 1 FROM planned_prints WHERE wish_id = ? AND COALESCE(done, 0) = 0').get(wish.id)),
      purpose_text: wish.purpose === 'advice' ? null : purposeText(wish.purpose), // 'advice' answers the material question, not this one
      messages, unread_messages: messages.filter((m) => m.unread).length, ...cardState(reads, wish),
      ...(featOn('guest_gateway_photos') ? { images: imagesOfWish(reads, wish.id) } : {}) };
  };
  const files = createWishFiles(ctx, { wishById, wishPublic });
  const assumption = createWishAssumption({ db, HttpError, DATA_DIR, wishById, transaction });
  const state = createWishState({ db, HttpError, transaction });
  const material = createWishMaterial({ db, HttpError, transaction, wishById, wishPublic });
  const seenCheck = createSeenCheck({ db, HttpError, wishById, refresh: ctx.gatewayWishes?.refresh });
  // red number: every wish that waits for the workshop (lib/guests/wish-attention.js)
  const openCount = (me) => wishesWaiting(db, featOn('guest_gateway_pickup') && decidesPickup(me));
  /** List of wishes. @param {any} me @returns {{ items: object[], status: Record<string, string> }} */
  function wishList(me) {
    state.reconcile();
    const rows = db.prepare(LIST_SQL).all();
    const costs = purchaseHidden(me) ? new Map() : costsPerWishProject(db, getSettings());
    const reads = listScope(db), suggestion = suggestionsOnce(reads, ctx.filamentDb, isOn(getSettings(), 'lent'));
    /** One wish depending on the reader; "view only" and API read key: only title, state, material, colour, count (owner decision 30.11., K6-10). @param {Record<string, any>} w */
    const line = (w) => (wishPeopleHidden(me) ? wishForView(wishPublic(w, FROM_WORKSHOP, reads), !!me.areas)
      : { ...wishPublic(w, FROM_WORKSHOP, reads), color_suggestion: suggestion(w), costs: (w.project_id && costs.get(w.project_id)) || null });
    return { items: rows.map(line), status: WISH_STATUS };
  }

  /**
   * Create a new wish and report it. Without a title the name of the chosen model applies.
   * @param {any} me
   * @param {Record<string, any>} body
   * @returns {object} wish
   */
  function wishAdd(me, body) {
    const model = readNumber(body.model_id, 1) ? db.prepare('SELECT id, name FROM models WHERE id = ?').get(readNumber(body.model_id, 1)) : null;
    const f = { ...wishFields(body, model, HttpError), ...(isOn(getSettings(), 'wish_multicolor') ? {} : ONLY_ONE_COLOR) };
    const photo = wishPhoto(body, HttpError);
    const wishUntil = appointment.wantedBy(body);
    const t = nowIso();
    const insert = db.prepare(`INSERT INTO wishes (user_id, user_name, model_id, link, title, color, color_hex, material, qty, note, purpose, more_colors,
      created_at, updated_at, wanted_by) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`);
    const id = Number(insert.run(me.id, me.name, model ? model.id : null, f.link, f.title, f.color, f.color_hex, f.material, f.qty, f.note, f.purpose,
      f.more_colors, t, t, wishUntil).lastInsertRowid);
    if (photo) photoSave(db, DATA_DIR, id, photo);
    notifyQuietly('wish', `wish:${id}`, { title: '🙋 Neuer Druckwunsch', hash: '#wishes', text: WISH_NOTICE });
    return wishPublic(wishById(id));
  }

  /**
   * "✓ Seen", opening a withdrawn card: no longer in the red number until the guest changes again. A withdrawal keeps its hint for queue and project.
   * @param {Record<string, any>} wish
   * @returns {object} wish
   */
  function wishSeen(wish) {
    if (wish.status !== 'changed' && !['withdrawn', 'late'].includes(wish.guest_hint)) throw new HttpError(400, 'Nur geänderte Wünsche lassen sich als gesehen markieren');
    db.prepare("UPDATE wishes SET seen = 1, guest_hint = CASE WHEN guest_hint = 'withdrawn' THEN guest_hint END WHERE id = ?").run(wish.id);
    return wishPublic(wishById(wish.id));
  }
  /**
   * Change a wish (workshop): status and answer; this counts as processed (hint "guest has answered/changed" goes away).
   * "Printed" ticks off the entries in the queue. Every status change is allowed (the workshop corrects deliberately by hand);
   * the automatic reconciliation (lib/guests/wish-state.js) in contrast only goes forward – also "accepted" back to "printed" when everything is done.
   * @param {any} me
   * @param {number} id
   * @param {Record<string, any>} body { status?, answer?, reason? }, { seen } or { read_until }
   * @returns {object} wish
   */
  function wishSave(me, id, body) {
    const wish = mustExist(wishById(id), 'Wunsch nicht gefunden');
    // read state of the workshop: changes neither state nor "seen" nor the hint to the owner
    if ('read_until' in body) { readSet(db, wish, FROM_WORKSHOP, body.read_until, HttpError); return wishPublic(wishById(id)); }
    if (body.seen === true) return wishSeen(wish);
    if (body.status && !WISH_STATUS[body.status]) throw new HttpError(400, 'Unbekannter Status');
    if (body.status) checkState(HttpError, wish, body.from, body.status);
    const answer = 'answer' in body ? readText(body.answer, MAX_MESSAGE) : wish.answer;
    // an answer also appears in the history
    if ('answer' in body && answer) messageSave(db, id, FROM_WORKSHOP, answer);
    wishRowSave(db, wish, body, answer);
    state.statusChanged(id, wish.status, body.status);
    return wishPublic(wishById(id));
  }

  /**
   * Accept: into the queue – with file if the model is sliced; otherwise as placeholder entry with colour/material. Asked twice, it
   * stays one entry.
   * @param {number} id
   * @param {unknown} [from] state the window showed
   * @returns {object} wish
   */
  function wishPlan(id, from) {
    const wish = mustExist(wishById(id), 'Wunsch nicht gefunden');
    checkState(HttpError, wish, from);
    if (inQueue(db, wish) || planAgain(db, wish)) return wishPublic(wishById(id));
    const libraryFile = wish.model_id && library ? library.fileOf(wish.model_id) : null;
    const partId = GUEST_OPEN.includes(wish.status) ? partsReset(db, wish, 'accepted') : partsLoad(db, wish)[0]?.id ?? null;
    const plannedIds = libraryFile && slicedPath(libraryFile.full)
      ? planFile(db, wish, (qty) => queueAddFile(libraryFile.full, libraryFile.file, { qty }).ids)
      : [addReminderToQueue(db, wish, partId)];
    // all plates belong to the wish: only when each is printed does it count as printed (lib/guests/wish-state.js)
    const link = db.prepare('UPDATE planned_prints SET wish_id = ?, model_id = COALESCE(?, model_id) WHERE id = ?');
    for (const plannedId of plannedIds) link.run(id, wish.model_id || null, plannedId);
    db.prepare("UPDATE wishes SET status = 'accepted', planned_id = ?, guest_hint = NULL, updated_at = ? WHERE id = ?").run(plannedIds[0], nowIso(), id);
    state.statusChanged(id, wish.status, 'accepted'); // after "gedruckt" this is a reset: the project goes back (F1)
    return wishPublic(wishById(id));
  }

  /**
   * Selection for the wish: materials and colours that are in stock (no empty spools, no samples).
   * @returns {{ materials: { material: string, colors: { color: string, hex: string|null }[], help: string|null }[],
   *   purposes: Array<(typeof USE_PURPOSES)[number] & ReturnType<typeof materialSelection>>, multicolor: boolean, appointments: boolean, processing: boolean }}
   */
  function wishOptions() {
    const rows = db.prepare(`SELECT material, color, MAX(color_hex) AS hex, COUNT(*) AS n FROM spools
      WHERE status <> 'empty' AND IFNULL(is_sample, 0) = 0 AND material IS NOT NULL AND material <> '' AND NOT (? AND COALESCE(lent_to, '') <> '')
      GROUP BY namekey(material), namekey(color) ORDER BY sortkey(material), sortkey(color)`).all(Number(isOn(getSettings(), 'lent')));
    const out = {};
    for (const r of rows) (out[r.material] = out[r.material] || []).push({ color: r.color || '', hex: r.hex || null });
    const help = materialHelp(getSettings());
    // only names, colours, help texts (no quantities/prices, also for guests); per purpose suitable materials (first = recommendation) and the rest
    const purposes = USE_PURPOSES.map((z) => ({ ...z, ...materialSelection(z.key, Object.keys(out)) }));
    return { materials: Object.entries(out).map(([material, colors]) => ({ material, colors, help: helpFor(material, help) })), purposes,
      multicolor: isOn(getSettings(), 'wish_multicolor'), // guest page: offer “+ another color” (multicolor printing)
      appointments: appointment.appointmentsOn(), processing: appointment.processingOn() }; // guest page: field "desired appointment" and the step "in processing"
  }

  /**
   * Link sliced file(s) from the queue with an accepted wish (lib/guests/wish-state.js).
   * @param {number} id wish
   * @param {Record<string, any>} body { planned_ids }
   * @returns {object} wish
   */
  function printFileLink(id, body) {
    const wish = mustExist(wishById(id), 'Wunsch nicht gefunden');
    state.linkPrintFile(wish, body);
    return wishPublic(wishById(id));
  }

  /**
   * Actions only whoever manages the wishes may carry out (not guests): accept, rescan,
   * take into the library, delete.
   * @param {any} req
   * @param {any} res
   * @param {number|null} id
   * @param {string} sub
   * @param {any} me logged-in person (unchecked files only the admin)
   * @param {URL} url
   * @returns {Promise<boolean>}
   */
  async function handleAdminRoutes(req, res, id, sub, me, url) {
    const method = req.method;
    if (!id) return false;
    if (method === 'POST' && (sub === 'plan' || sub === 'project')) {
      const from = (await seenCheck(id, await readBody(req)))?.from, done = sub === 'plan' ? transaction(() => wishPlan(id, from)) : assumption.toProject(id, from);
      send(res, sub === 'plan' ? 200 : 201, appointment.withCheck(done, id)); return true;
    }
    if (sub === 'appointment') return appointment.routes(req, res, id, url, me);
    if (sub === 'scan' && method === 'POST') { await files.scan(mustExist(wishById(id), 'Wunsch nicht gefunden').id); send(res, 200, wishPublic(wishById(id))); return true; }
    if (sub === 'library' && method === 'POST') { send(res, 200, await files.toLibrary(id, await readBody(req), me)); return true; }
    if (['parts', 'material', 'printfile'].includes(sub) && method === 'POST') checkState(HttpError, mustExist(wishById(id), 'Wunsch nicht gefunden'), undefined);
    if (sub === 'question' && method === 'POST') { send(res, 200, sent(assumption.followUp(id, await seenCheck(id, await readBody(req))), ctx)); return true; }
    if ((sub === 'parts' || sub === 'material') && method === 'POST') { send(res, 200, material.handle(id, await readBody(req))); return true; }
    if (sub === 'printfile' && method === 'POST') { send(res, 200, printFileLink(id, await readBody(req))); return true; }
    if (!sub && method === 'DELETE') {
      // remember first (decision 2026-12-01: deleted stays deleted, even after restoring); throws 409 → nothing deleted
      mustExist(wishById(id), 'Wunsch nicht gefunden'); await seenCheck(id, Object.fromEntries(url.searchParams));
      ctx.deleteList?.rememberWish(id); ctx.gatewayWishes?.onDeleted(id);
      wishTraceKeep(db, id); db.prepare('DELETE FROM wishes WHERE id = ?').run(id); // the trace lets a later guest deletion still find the project
      historyDelete(db, id); files.removeFiles(id);
      send(res, 200, { ok: true });
      return true;
    }
    return false;
  }


  /**
   * Routes /api/wishes/… (only if print wishes are switched on).
   * @param {any} req
   * @param {any} res
   * @param {string} action second path part
   * @param {string} sub third path part
   * @param {number|null} id second path part as number
   * @param {URL} url
   * @param {any} me
   * @returns {Promise<boolean>} true if answered
   */
  async function handleRoutes(req, res, action, sub, id, url, me) {
    const method = req.method;
    // before the switch: the data of a guest stays stored while print wishes are off, so the disclosure stays reachable (Art. 15 GDPR)
    if (action === 'data-info' && method === 'GET') { await guestInfoSend(ctx, res, me, sub); return true; }
    if (!featOn('wishes')) throw new HttpError(404, 'Druckwünsche sind ausgeschaltet (Einstellungen › Funktionen)');
    if (!action && method === 'GET') { send(res, 200, wishList(me)); return true; }
    if (action === 'count' && method === 'GET') { send(res, 200, { open: openCount(me) }); return true; }
    if (!action && method === 'POST') { send(res, 201, wishAdd(me, await readBody(req))); return true; }
    if (action === 'options' && method === 'GET') { send(res, 200, wishOptions()); return true; }
    const own = { db, wishById, HttpError };
    if (id && !wishRouteAllowed(own, me, id, sub || '', method)) return false;
    if (id && sub === 'file' && method === 'POST') { send(res, 200, await files.upload(me, id, req, url.searchParams.get('name'))); return true; }
    if (id && (sub === 'thumb' || sub === 'mesh' || sub === 'file') && method === 'GET') {
      await files.sendFile(res, me, id, sub, url.searchParams.get('anyway') === '1');
      return true;
    }
    if (id && sub === 'image' && method === 'GET') { wishImageShow({ db, wishById, featOn, HttpError }, res, id, url); return true; }
    if (id && sub === 'photo' && method === 'GET') { assumption.sendPhoto(res, me, id); return true; }
    if (id && !sub && method === 'PUT') { send(res, 200, wishSave(me, id, await seenCheck(id, refuseApi(own, me, id, '', 'PUT', await readBody(req))))); return true; }
    return handleAdminRoutes(req, res, id, sub, me, url);
  }

  return { handleRoutes, openCount, fileFromGateway: files.fromGateway };
}

/**
 * Refuse an API key what would reach the guest (403). A save that only sets the read state or "seen" passes (body).
 * @param {{ db: any, wishById: (id: number) => any, HttpError: import('../core/types.js').HttpErrorClass }} own
 * @param {any} me
 * @param {number} id wish
 * @param {string} sub third path part
 * @param {string} method
 * @param {Record<string, any>} [body]
 * @returns {Record<string, any>} body, if allowed
 */
function refuseApi({ db, wishById, HttpError }, me, id, sub, method, body) {
  if (!me?.api) return body;
  const wish = wishById(id);
  if (apiGuestLock(me, wish && { ...wish, guest_account: isGuestWish(db, wish) }, sub, method, body)) throw new HttpError(403, GUEST_LOCK_MESSAGE);
  return body;
}

/**
 * Whether the route on one wish exists; refuses an API key before anything runs (a PUT is judged with its body, see handleRoutes).
 * @param {{ db: any, wishById: (id: number) => any, HttpError: import('../core/types.js').HttpErrorClass }} own
 * @param {any} me
 * @param {number} id
 * @param {string} sub
 * @param {string} method
 * @returns {boolean}
 */
function wishRouteAllowed(own, me, id, sub, method) {
  if (!Object.hasOwn(WISH_ID_ROUTES, `${method} ${sub}`)) return false;
  if (!(method === 'PUT' && !sub)) refuseApi(own, me, id, sub, method);
  return true;
}

/**
 * Whether this access may not do that (D2, a11c-5, s13a-2)? An API key writes nothing on a guest wish that reaches the guest; a human does that in the app.
 * @param {{ api?: boolean }|null|undefined} me
 * @param {{ gateway_ref?: string|null, guest_account?: boolean }|undefined} wish
 * @param {string} sub third path part
 * @param {string} method
 * @param {Record<string, any>} [body] of a PUT: only the read state ('read_until') or "seen" stays allowed
 * @returns {boolean}
 */
export function apiGuestLock(me, wish, sub, method, body) {
  if (!me || !me.api || !wish || !(wish.gateway_ref || wish.guest_account) || method === 'GET') return false;
  if (method === 'PUT' && !sub && body && ('read_until' in body || body.seen === true)) return false; // wishSave does nothing else then
  return WISH_ID_ROUTES[`${method} ${sub || ''}`] !== 'open';
}

/**
 * Accept as project, follow-up question, show photo (own factory so that createPrintWishes stays manageable).
 * @param {{ db: import('../core/types.js').Db, HttpError: import('../core/types.js').HttpErrorClass, DATA_DIR: string,
 *   wishById: (id: number) => Record<string, any>|undefined, transaction: <T>(fn: () => T) => T }} deps
 * @returns {{ toProject: (id: number, from?: unknown) => { project_id: number }, followUp: (id: number, body: Record<string, any>) => Record<string, any>,
 *   sendPhoto: (res: any, me: any, id: number) => void }}
 */
function createWishAssumption({ db, HttpError, DATA_DIR, wishById, transaction }) {
  /** Get a wish or 404. @param {number} id @returns {Record<string, any>} */
  const present = (id) => { const w = wishById(id); if (!w) throw new HttpError(404, 'Wunsch nicht gefunden'); return w; };
  /**
   * Accept as project with person; the guest sees its progress at their wish.
   * @param {number} id wish
   * @param {unknown} [from] state the window showed
   * @returns {{ project_id: number }}
   */
  function makeProject(id, from) {
    const w = present(id);
    if (w.project_id && db.prepare('SELECT id FROM projects WHERE id = ?').get(w.project_id)) return { project_id: w.project_id };
    checkState(HttpError, w, from);
    // rejected: no project for it (otherwise the wish would suddenly stand as accepted again); withdrawn is refused above
    if (w.status === 'rejected') throw new HttpError(400, 'Dieser Wunsch ist abgelehnt. Daraus entsteht kein Projekt');
    const notes = [w.note, w.link, ...partsColorLines(partsLoad(db, w), w)].filter(Boolean).join('\n') || null;
    // show_board = 1: projects from wishes appear on the board (lib/core/project-board.js)
    const pid = Number(db.prepare("INSERT INTO projects (name, notes, person, stage, show_board, quote_qty) VALUES (?, ?, ?, 'request', 1, ?)")
      .run(w.title, notes, w.user_name || null, Number(w.qty) > 1 ? Number(w.qty) : null).lastInsertRowid);
    // already printed or collected stays so – the state never goes back
    const state = ['printed', 'collected'].includes(w.status) ? w.status : 'accepted';
    if (GUEST_OPEN.includes(w.status)) partsReset(db, w, state);
    db.prepare('UPDATE wishes SET status = ?, project_id = ?, guest_hint = NULL, updated_at = ? WHERE id = ?').run(state, pid, nowIso(), id);
    if (state === 'printed') projectFinish(db, id); // already printed: the new project starts at "finished"
    return { project_id: pid };
  }
  /** Project and wish in one step: a second click after a crash must not make a second project. @param {number} id @param {unknown} [from] state the window showed */
  const toProject = (id, from) => transaction(() => makeProject(id, from));
  /**
   * Message of the workshop into the history, as question (default) or info. Only a question sets a not yet accepted wish
   * to "follow-up question"; an info leaves the state as it is – the guest sees it as a message. After acceptance (accepted, printed) even
   * a question leaves the state alone; it then carries kind "question" and the guest sees "answer expected" (owner 16.12.).
   * @param {number} id wish
   * @param {Record<string, any>} body { text, kind?: 'question'|'info' }
   * @returns {Record<string, any>}
   */
  function query(id, body) {
    const w = present(id);
    const text = readText(body.text, MAX_MESSAGE);
    if (!text) throw new HttpError(400, 'Was möchtest du wissen?');
    const kind = body.kind === undefined ? 'question' : body.kind;
    // a72: the guest is deleted, the wish stands without name as placeholder entry – a message would arrive nowhere
    const accountExists = w.user_id && db.prepare('SELECT 1 FROM users WHERE id = ?').get(w.user_id);
    if (w.user_name === DELETED_NAME && !accountExists) throw new HttpError(409, 'Der Gast hat sein Konto gelöscht. Eine Nachricht erreicht ihn nicht mehr');
    if (kind !== 'question' && kind !== 'info') throw new HttpError(400, 'Art der Nachricht: frage oder info');
    const t = nowIso();
    messageSave(db, id, FROM_WORKSHOP, text, t, kind === 'question' && QUESTION_AFTER.includes(w.status) ? 'question' : '');
    const question = kind === 'question' && GUEST_OPEN.includes(w.status);
    db.prepare('UPDATE wishes SET status = ?, answer = ?, guest_hint = NULL, updated_at = ? WHERE id = ?')
      .run(question ? 'query' : w.status, question ? text : w.answer, t, id);
    return wishById(id);
  }
  /**
   * Send a photo – guests only for their own wishes.
   * @param {any} res
   * @param {any} me
   * @param {number} id wish
   * @returns {void}
   */
  function sendPhoto(res, me, id) {
    const w = wishById(id);
    if (!w) throw new HttpError(404, 'Nicht gefunden');
    photoSend(res, DATA_DIR, w, HttpError);
  }
  return { toProject, followUp: query, sendPhoto };
}
