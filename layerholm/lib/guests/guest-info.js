// Disclosure under Art. 15 GDPR for a guest account (audit run 8, K8-04): everything the app stores about a guest – account, invitation,
// wishes with history, whether a photo or file is attached. Only the admin downloads it (GET /api/wishes/data-info/<account no.>);
// photos and files themselves sit on the wish and can be downloaded there one by one.

import { imagesForInfo } from './wish-images.js';
import { wishTraces } from './wish-traces.js';
import { infoProjectTexts, visibleFields } from './customer-info.js';
/** Visible name of the shipping block of a project */
const SHIPPING = 'Versand';
/** Milliseconds per second */
const MS_PER_SEC = 1000;
/** Columns of a wish that belong in the disclosure (no internal flags like seen, guest_hint, planned_id) */
const WISH_COLUMNS = ['title', 'link', 'color', 'color_hex', 'material', 'qty', 'note', 'purpose', 'status', 'answer', 'guest_reply', 'guest_reply_at',
  'created_at', 'updated_at', 'file_name', 'file_size', 'file_state', 'file_note', 'entered_by_workshop'];
/** More columns (bk2-c3): second color, desired date and pickup; they appear in the disclosure under their own names */
const WISH_EXTRA = ['more_colors', 'wanted_by', 'appointment_day', 'appointment_time', 'appointment_by', 'appointment_state', 'pickup_hint', 'ready_for_pickup',
  'reject_reason'];

/**
 * Only existing columns of a table (older databases do not have all).
 * @param {import('../core/types.js').Db} db
 * @param {string} table
 * @param {string[]} wished
 * @returns {string[]}
 */
function existingColumns(db, table, wished) {
  const have = new Set(db.prepare(`PRAGMA table_info(${table})`).all().map((c) => c.name));
  return wished.filter((s) => have.has(s));
}

/** Only filled-in fields (null and empty strings dropped). @param {Record<string, any>} line @returns {Record<string, any>} */
const filled = (line) => Object.fromEntries(Object.entries(line).filter(([, v]) => v != null && v !== ''));

/**
 * Project an accepted wish became (name, status, person entered) – or null.
 * @param {import('../core/types.js').Db} db
 * @param {number|null|undefined} projectId
 * @returns {Record<string, any>|null}
 */
function projectFrom(db, projectId) {
  if (!projectId) return null;
  const p = db.prepare('SELECT name, stage, person, created_at FROM projects WHERE id = ?').get(projectId);
  return p ? { ...filled(p), ...shippingOf(db, projectId), ...moneyOf(db, projectId) } : null;
}

/**
 * Cost contributions and booking notes of a project, as the customer disclosure names them; no empty lists.
 * @param {import('../core/types.js').Db} db
 * @param {number} projectId
 * @returns {Record<string, object[]>}
 */
function moneyOf(db, projectId) {
  return Object.fromEntries(Object.entries(infoProjectTexts(db, [projectId])).filter(([, rows]) => rows.length));
}

/**
 * Where the parcel of a project went (job slip), under visible names; nothing without such data.
 * @param {import('../core/types.js').Db} db
 * @param {number} projectId
 * @returns {Record<string, Record<string, any>>}
 */
function shippingOf(db, projectId) {
  if (!db.prepare("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = 'project_slips'").get()) return {};
  const slip = db.prepare('SELECT carrier, tracking_no, shipped_on FROM project_slips WHERE project_id = ?').get(projectId);
  const sent = slip ? visibleFields(slip, { carrier: 'Versanddienst', tracking_no: 'Sendungsnummer', shipped_on: 'Versanddatum' }) : {};
  return Object.keys(sent).length ? { [SHIPPING]: sent } : {};
}

/**
 * Second and further colors (JSON text of the app) as a list; none without them.
 * @param {unknown} raw
 * @returns {{ more_colors?: Array<Record<string, any>> }}
 */
function furtherColors(raw) {
  let list = null;
  try { list = raw ? JSON.parse(String(raw)) : null; } catch { list = null; /* broken text: no more colors */ }
  return Array.isArray(list) && list.length ? { more_colors: list.map((f) => filled({ color: f?.color, hex: f?.hex })) } : {};
}

/**
 * Pickup (date, note, flag "ready") as one block; nothing without details.
 * @param {Record<string, any>} a
 * @returns {{ pickup?: Record<string, any> }}
 */
function pickup(a) {
  const o = filled({ day: a.day, time: a.time, by: a.by, state: a.state, hint: a.hint });
  if (Number(a.ready) === 1) o.ready = true;
  return Object.keys(o).length ? { pickup: o } : {};
}

/**
 * Parts list of a wish (quantity, material, colour, colour code, printed); a wish without rows (older database) has none.
 * @param {import('../core/types.js').Db} db
 * @param {number} wishId
 * @returns {{ parts?: Array<Record<string, any>> }}
 */
function partsFor(db, wishId) {
  if (!db.prepare("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = 'wish_parts'").get()) return {};
  const list = db.prepare('SELECT qty AS quantity, material, color AS color_name, color_hex AS color_code, done_qty AS printed '
    + 'FROM wish_parts WHERE wish_id = ? ORDER BY position, id')
    .all(wishId).map(filled);
  return list.length ? { parts: list } : {};
}

/**
 * Wishes of the guest with message history and the project, if accepted.
 * @param {import('../core/types.js').Db} db
 * @param {number} userId
 * @returns {Array<Record<string, any>>}
 */
function guestWishes(db, userId) {
  if (!db.prepare("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = 'wishes'").get()) return [];
  const columns = existingColumns(db, 'wishes', [...WISH_COLUMNS, ...WISH_EXTRA, 'photo', 'project_id', 'finished_photo']);
  const hasMessages = db.prepare("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = 'wish_messages'").get()
    ? db.prepare('SELECT sender, text, created_at FROM wish_messages WHERE wish_id = ? ORDER BY created_at, id') : null;
  return db.prepare(`SELECT id, ${columns.join(', ')} FROM wishes WHERE user_id = ? ORDER BY id`).all(userId).map((w) => {
    const { id, photo, project_id: projectId, more_colors: more, appointment_day: day, appointment_time: time, appointment_by: by, appointment_state: state,
      pickup_hint: hint, ready_for_pickup: ready, finished_photo: finished, ...rest } = w;
    const images = imagesForInfo(db, id);
    return { ...filled(rest), ...furtherColors(more), ...partsFor(db, id), ...pickup({ day, time, by, state, hint, ready }), photo: !!photo,
      ...(finished ? { finished_print_photo: true } : {}),
      ...(images.length ? { guest_images: images } : {}),
      messages: hasMessages ? hasMessages.all(id) : [], project: projectFrom(db, projectId) };
  });
}

/** Wishes the workshop deleted, as far as their link to a project or the queue is still stored (lib/guests/wish-traces.js). */
const TRACE_COLUMNS = ['title', 'link', 'color', 'material', 'note'];

/**
 * What stayed of deleted wishes of the guest; nothing without such a rest.
 * @param {import('../core/types.js').Db} db
 * @param {number} userId
 * @returns {{ deleted_wishes?: Array<Record<string, any>> }}
 */
function deletedWishes(db, userId) {
  const list = wishTraces(db, userId).map((w) => ({ ...filled(Object.fromEntries(TRACE_COLUMNS.map((k) => [k, w[k]]))), ...furtherColors(w.more_colors),
    project: projectFrom(db, w.project_id) }));
  return list.length ? { deleted_wishes: list } : {};
}

/** Time in Unix seconds as ISO text; nothing without a time. @param {unknown} sec @returns {string|undefined} */
const isoFromSec = (sec) => (Number(sec) > 0 ? new Date(Number(sec) * MS_PER_SEC).toISOString() : undefined);

/**
 * One row of a table the gateway functions create; an app without them has no table.
 * @param {import('../core/types.js').Db} db
 * @param {string} table
 * @param {string} columns
 * @param {number} userId
 * @returns {Record<string, any>|undefined}
 */
function gatewayRow(db, table, columns, userId) {
  if (!db.prepare("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = ?").get(table)) return undefined;
  const have = existingColumns(db, table, columns.split(', '));
  return db.prepare(`SELECT ${['user_id', ...have].join(', ')} FROM ${table} WHERE user_id = ?`).get(userId);
}

/**
 * Invitation and link to reset the sign-in as the app stores them (never the hash of a link): the gateway part may be missing or unreachable.
 * @param {import('../core/types.js').Db} db
 * @param {number} userId
 * @returns {Record<string, any>}
 */
function links(db, userId) {
  const g = gatewayRow(db, 'gateway_guests', 'account_created_at, invitation_until, account_days', userId);
  const r = gatewayRow(db, 'gateway_reset_links', 'created_at, created_by, valid_until, state, closed_at', userId);
  return {
    ...(g ? { invitation: filled({ created_at: g.account_created_at, valid_until: isoFromSec(g.invitation_until), account_days: g.account_days }) } : {}),
    ...(r ? { password_reset_link: filled({ created_at: isoFromSec(r.created_at), created_by: r.created_by, valid_until: isoFromSec(r.valid_until), state: r.state,
      closed_at: isoFromSec(r.closed_at) }) } : {}),
  };
}

/** Text used when the workshop has not entered its name (k11-9): a clear sentence beats an empty field */
const RESPONSIBLE_WITHOUT_NAME = 'Betreiber dieser Layerholm-Installation (Name der Werkstatt ist nicht eingetragen)';
/** Note about data outside this file (k11-9) */
const LOG_HINT = 'Nicht Teil dieser Datei: das Protokoll der App führt Adressen nur gekürzt und bleibt bis zu 90 Tage; Sicherungen und das Journal des Rechners '
  + 'enthalten Kopien bis zum Ende ihrer Aufbewahrung.';

/**
 * Deadline of a gateway guest: their app account is technically "permanent", the gateway manages the deadline (gateway_guests); the disclosure states the real one (bk2-c4).
 * @param {import('../core/types.js').Db} db
 * @param {number} userId
 * @returns {Record<string, any>}
 */
function gatewayDeadline(db, userId) {
  if (!db.prepare("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = 'gateway_guests'").get()) return {};
  const g = db.prepare('SELECT status, expires_at, permanent FROM gateway_guests WHERE user_id = ?').get(userId);
  if (!g) return {};
  const ab = Number(g.expires_at);
  const deadline = !g.permanent && g.expires_at !== null && Number.isFinite(ab) ? { expires_at: new Date(ab * MS_PER_SEC).toISOString() } : {};
  return { permanent: !!g.permanent, gateway_status: String(g.status), ...deadline };
}

/**
 * Disclosure for a guest account.
 * @param {import('../core/types.js').Db} db
 * @param {number} userId
 * @param {string} responsible company name from the settings
 * @param {{ state: string, data?: Record<string, any>, notice?: string, places: Record<string, string[]> }|null} [gatewayPart] gateway part (lib/gateway/gateway-info.js)
 * @param {ReturnType<typeof import('./guest-data.js').infoFrame>|null} [frame] contact, purposes, deadlines and rights (bk2-c4)
 * @returns {Record<string, any>|null} null if there is no guest account with this number
 */
export function guestInfo(db, userId, responsible, gatewayPart = null, frame = null) {
  const columns = existingColumns(db, 'users', ['name', 'created_at', 'last_login', 'permanent', 'blocked_at', 'extended_at']);
  const account = db.prepare(`SELECT role, ${columns.join(', ')} FROM users WHERE id = ?`).get(userId);
  if (!account || account.role !== 'guest') return null;
  const { role: _spool, permanent, ...details } = account;
  return {
    kind: 'Auskunft nach Art. 15 DSGVO (Gast-Konto)', created: new Date().toISOString(), responsible: responsible || RESPONSIBLE_WITHOUT_NAME,
    account: { ...filled(details), permanent: !!permanent, ...gatewayDeadline(db, userId) }, ...links(db, userId), ...(frame || {}), wishes: guestWishes(db, userId),
    ...deletedWishes(db, userId),
    ...(gatewayPart && gatewayPart.state !== 'off' ? { places: gatewayPart.places, gateway: { state: gatewayPart.state,
      ...(gatewayPart.notice ? { notice: gatewayPart.notice } : {}), ...(gatewayPart.data ? { data: gatewayPart.data } : {}) } } : {}),
    notice: 'Passwort und Zwei-Faktor-Schlüssel werden nur als Prüfwert gespeichert und deshalb nicht ausgegeben. Fotos und Dateien zu einem Wunsch '
      + 'lassen sich am Wunsch herunterladen. Ein angenommener Wunsch wird zum Projekt der Werkstatt (unter „project“). ' + LOG_HINT,
  };
}
