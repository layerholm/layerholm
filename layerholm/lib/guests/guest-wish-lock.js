// What an API key (script, Home Assistant, AI assistant) may not do with a print wish of a guest: nothing that reaches the guest as a decision or a text
// of the workshop (answer, question, accept, reject, desired date, "Fertig bis"). The stage of the project stays open to it (the automation "gedruckt").
// Used by the wish routes (lib/printing/print-wishes.js) and the generic project update (lib/db/tables-routes.js).

import { HttpError } from '../http/http-error.js';

/** Answer to an API key that tries it anyway (403). */
export const GUEST_LOCK_MESSAGE = 'Ein API-Schlüssel darf bei Wünschen von Gästen nichts entscheiden und nichts schreiben, was beim Gast ankommt. Das geht nur in der App';

/**
 * Is it the wish of a guest of the gateway? Also without a link at the moment (the rebuild sends such a wish to the gateway again).
 * @param {import('../core/types.js').Db} db
 * @param {Record<string, any>|undefined} wish
 * @returns {boolean}
 */
export function isGuestWish(db, wish) {
  if (!wish) return false;
  return Boolean(wish.gateway_ref || db.prepare("SELECT 1 FROM users WHERE id = ? AND role = 'guest'").get(wish.user_id));
}

/**
 * "Fertig bis" of a project that belongs to the wish of a guest: an API key may not change it (an unchanged date stays allowed, the calendar sends it along).
 * @param {import('../core/types.js').Db} db
 * @param {{ api?: boolean }|null|undefined} me
 * @param {[string, number]} target table and row of the write; only projects have the date
 * @param {Record<string, any>} body
 * @returns {Record<string, any>} body, if allowed
 */
export function refuseGuestDate(db, me, [resource, projectId], body) {
  if (resource !== 'projects' || !me?.api || !body || !Object.hasOwn(body, 'due_date')) return body;
  const project = db.prepare('SELECT due_date FROM projects WHERE id = ?').get(projectId);
  if (!project || (body.due_date || null) === (project.due_date || null)) return body;
  // SELECT *: the gateway_* columns exist only once a gateway has been connected (lib/gateway/gateway-wishes.js adds them)
  const wishes = db.prepare('SELECT * FROM wishes WHERE project_id = ?').all(projectId);
  if (wishes.some((w) => isGuestWish(db, w))) throw new HttpError(403, GUEST_LOCK_MESSAGE);
  return body;
}
