// Offer by link (feature offer_accept): the workshop releases the offer of a project, the customer accepts or declines it on the status page
// (/a/<key>). A release is a frozen copy of the positions and the total; a later change of price or positions makes it outdated until it is
// released again. Accepting books, prints and invoices nothing. No address of the visitor is stored, the key is never logged.
import { round2 } from '../util/util.js';
import { cutText } from '../../shared/cut-text.js';
import { mustExist } from '../http/http-error.js';

const NAME_MAX = 80;
const MESSAGE_MAX = 500;
/** Characters nobody types: control and invisible format characters (line breaks stay, they are handled first) */
const HIDDEN_RE = /[^\P{Cc}\n]|\p{Cf}/gu;

/** Text of a visitor: trimmed, without control characters, cut. @param {unknown} value @param {number} max @returns {string} */
const visitorText = (value, max) => cutText(String(typeof value === 'string' ? value : '').replace(HIDDEN_RE, ' ').trim(), max);

/** What makes two offers the same: positions, sum and tax. @param {Record<string, any>} doc @returns {string} */
const fingerprint = (doc) => JSON.stringify([doc.lines.map((/** @type {any} */ l) => [l.text, l.sub, l.qty, l.total]), doc.total, doc.vat, doc.tax_mode]);

/** The parts of an offer the customer sees. @param {Record<string, any>} doc @returns {Record<string, any>} */
const frozen = (doc) => ({ lines: doc.lines.map((/** @type {any} */ l) => ({ text: l.text, sub: l.sub, qty: l.qty, total: round2(l.total) })),
  net: doc.net, total: doc.total, vat: doc.vat, tax_mode: doc.tax_mode, small: !!doc.small });

/** The stored copy, empty lines if the customer was anonymized meanwhile. @param {Record<string, any>} row @returns {Record<string, any>} */
function docOf(row) {
  try { return JSON.parse(row.doc) || { lines: [] }; } catch { return { lines: [] }; /* emptied by anonymizing */ }
}

/**
 * Create the offer releases.
 * @param {object} deps
 * @param {import('../core/types.js').Db} deps.db
 * @param {import('../core/types.js').HttpErrorClass} deps.HttpError
 * @param {() => string} deps.today
 * @param {(projectId: number) => Record<string, any>} deps.offerOf the offer as it would be written now (lib/billing/invoice-issue.js)
 * @param {(type: string, key: string, msg: Record<string, any>) => unknown} deps.notify
 */
export function createOfferRelease({ db, HttpError, today, offerOf, notify }) {
  /** @param {number} projectId @returns {Record<string, any>|undefined} the newest release */
  const newest = (projectId) => db.prepare('SELECT * FROM project_offers WHERE project_id = ? ORDER BY version DESC LIMIT 1').get(projectId);
  /** The newest accepted release older than this version. @param {number} projectId @param {number} version @returns {Record<string, any>|undefined} */
  const acceptedBefore = (projectId, version) => db.prepare(`SELECT * FROM project_offers WHERE project_id = ? AND version < ? AND state = 'accepted'
    ORDER BY version DESC LIMIT 1`).get(projectId, version);
  /** Have price or positions changed since the release? @param {Record<string, any>} row @returns {boolean} */
  function changed(row) {
    try { return fingerprint(offerOf(row.project_id)) !== fingerprint(docOf(row)); } catch { return true; /* no offer can be written now */ }
  }
  /** One release as workshop and customer see it. @param {Record<string, any>} row @returns {Record<string, any>} */
  const stateOf = (row) => ({ version: row.version, released_at: row.released_at, valid_until: row.valid_until, total: row.total, state: row.state,
    changed: changed(row), expired: row.state === 'open' && today() > row.valid_until, answered_at: row.answered_at, answer_name: row.answer_name });

  /** Release the offer as it is saved now; an open older version is replaced. @param {Record<string, any>} project @returns {void} */
  function release(project) {
    if (project.closed) throw new HttpError(409, 'Das Projekt ist abgeschlossen. Der Link öffnet dann nicht.');
    if (project.invoice_no) throw new HttpError(409, `Zu diesem Projekt gibt es schon die Rechnung ${project.invoice_no}`);
    if (!(Number(project.price_agreed) > 0)) throw new HttpError(400, 'Trag zuerst den vereinbarten Preis ein und speichere');
    const doc = offerOf(project.id), version = (newest(project.id)?.version || 0) + 1;
    db.prepare("UPDATE project_offers SET state = 'replaced' WHERE project_id = ? AND state = 'open'").run(project.id);
    db.prepare(`INSERT INTO project_offers (project_id, version, released_at, valid_until, total, doc, state) VALUES (?, ?, ?, ?, ?, ?, 'open')`)
      .run(project.id, version, new Date().toISOString(), doc.valid_until, doc.total, JSON.stringify(frozen(doc)));
  }
  /** Take an open release back; an answer that was given stays. @param {number} projectId */
  const withdraw = (projectId) => db.prepare("UPDATE project_offers SET state = 'withdrawn' WHERE project_id = ? AND state = 'open'").run(projectId);
  /** The workshop has read the answer: it leaves „Wartet auf dich“. @param {number} projectId */
  const seen = (projectId) => db.prepare('UPDATE project_offers SET seen_at = ? WHERE project_id = ? AND answered_at IS NOT NULL AND seen_at IS NULL')
    .run(new Date().toISOString(), projectId);

  /** What the project window shows. @param {number} projectId @returns {Record<string, any>} */
  function projectView(projectId) {
    const project = mustExist(db.prepare('SELECT id, public_token FROM projects WHERE id = ?').get(projectId), 'Projekt nicht gefunden');
    const row = newest(projectId);
    if (!row) return { offer: null, token: project.public_token };
    const before = acceptedBefore(projectId, row.version);
    return { token: project.public_token, offer: { ...stateOf(row), answer_message: row.answer_message, unread: !!row.answered_at && !row.seen_at,
      earlier: before ? { version: before.version, total: before.total, answered_at: before.answered_at, answer_name: before.answer_name } : null } };
  }
  /** What the status page shows; null = nothing released. @param {Record<string, any>} project @returns {Record<string, any>|null} */
  function publicOffer(project) {
    const row = project.invoice_no ? undefined : newest(project.id);
    if (!row || row.state === 'withdrawn') return null;
    const before = acceptedBefore(project.id, row.version), doc = docOf(row);
    // the name of the person who answered is not repeated to whoever opens the link
    const { answer_name: _name, ...state } = stateOf(row);
    return { ...state, ...doc, earlier: before ? { version: before.version, total: before.total, answered_at: before.answered_at } : null };
  }
  /** Why this release cannot be answered any more; '' = it can. @param {Record<string, any>|undefined} row @param {unknown} version @returns {string} */
  function refusal(row, version) {
    if (!row || row.state === 'withdrawn') return 'Dieses Angebot ist nicht mehr freigegeben.';
    if (row.version !== Number(version)) return 'Das Angebot hat sich geändert. Lade die Seite neu.';
    if (row.state !== 'open') return 'Dieses Angebot wurde schon beantwortet.';
    if (today() > row.valid_until) return 'Das Angebot ist abgelaufen. Frag die Werkstatt nach einem neuen.';
    return changed(row) ? 'Die Werkstatt überarbeitet das Angebot gerade. Lade die Seite später neu.' : '';
  }
  /**
   * Accept or decline on the status page. A second send of the same answer changes nothing and is fine (double click, second window).
   * @param {Record<string, any>} project project of the key
   * @param {Record<string, any>} body { version, accept, name?, message? }
   * @returns {void}
   */
  function answer(project, body) {
    const row = project.invoice_no ? undefined : newest(project.id), accept = body.accept === true, state = accept ? 'accepted' : 'declined';
    if (row && row.version === Number(body.version) && row.state === state) return;
    const why = refusal(row, body.version);
    if (why) throw new HttpError(409, why);
    const name = visitorText(body.name, NAME_MAX).replace(/\s+/g, ' ');
    if (accept && !name) throw new HttpError(400, 'Trag deinen Namen ein');
    const done = db.prepare("UPDATE project_offers SET state = ?, answered_at = ?, answer_name = ?, answer_message = ? WHERE id = ? AND state = 'open'")
      .run(state, new Date().toISOString(), name || null, visitorText(body.message, MESSAGE_MAX) || null, /** @type {any} */ (row).id);
    if (!done.changes) return;
    // no names and no amounts: the message may leave the house
    Promise.resolve(notify('offer', `offer:${project.id}:${/** @type {any} */ (row).version}`, {
      title: accept ? '✅ Angebot angenommen' : '✖ Angebot abgelehnt', hash: `#projects?id=${project.id}`,
      text: accept ? 'Ein Angebot wurde über den Link angenommen. Welches, steht in der App.' : 'Ein Angebot wurde über den Link abgelehnt. Welches, steht in der App.' }))
      .catch(() => { /* the queue of the notifications reports its own failures */ });
  }
  return { release, withdraw, seen, projectView, publicOffer, answer };
}
