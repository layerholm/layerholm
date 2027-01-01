// A short text or serial number per piece of a planned print (feature `piece_texts`): planned_prints.piece_texts holds JSON
// [{ t, done_at, done_by }]. The texts can name persons: nobody without the area "Kunden, Namen und Rechnungen" reads or writes them
// (lib/core/view-visibility.js), they go with the project (lib/db/tables-routes.js) and with an erased customer (lib/billing/customer-traces.js).
//   GET planned/<id>/pieces              { pieces, note } note: of the project, holds what a buyer wrote at a shop import
//   PUT planned/<id>/pieces              { texts, before } the whole list; before = the texts the window showed
//   PUT planned/<id>/pieces              { index, text, done } one tick
import { HttpError, mustExist } from '../http/http-error.js';
import { peopleHidden } from '../core/view-visibility.js';
import { isOn } from '../core/features.js';

const MAX_PIECES = 200;
const MAX_TEXT = 60;
const CHANGED = 'Die Texte wurden inzwischen geändert. Öffne die Liste neu.';

/** @typedef {{ t: string, done_at: string|null, done_by: string|null }} Piece */

/** The stored list, empty for anything else. @param {unknown} json @returns {Piece[]} */
export function parsePieces(json) {
  try {
    const list = JSON.parse(String(json ?? '[]'));
    return Array.isArray(list) ? list.filter((p) => typeof p?.t === 'string') : [];
  } catch {
    return [];
  }
}

/** Texts of the request, trimmed, empty lines left out. @param {unknown} list @returns {string[]} */
function cleanTexts(list) {
  if (!Array.isArray(list)) throw new HttpError(400, 'Die Texte fehlen');
  const texts = list.map((t) => String(t ?? '').trim()).filter(Boolean);
  if (texts.length > MAX_PIECES) throw new HttpError(400, `Höchstens ${MAX_PIECES} Texte je Eintrag`);
  if (texts.some((t) => t.length > MAX_TEXT)) throw new HttpError(400, `Ein Text hat höchstens ${MAX_TEXT} Zeichen`);
  return texts;
}

/** The new list; a text that stays in its place keeps its tick. @param {Piece[]} old @param {Record<string, any>} body @returns {Piece[]} */
function replaced(old, body) {
  if (JSON.stringify(old.map((p) => p.t)) !== JSON.stringify(body.before ?? [])) throw new HttpError(409, CHANGED);
  return cleanTexts(body.texts).map((t, i) => (old[i]?.t === t ? old[i] : { t, done_at: null, done_by: null }));
}

/** One tick set or taken back. @param {Piece[]} old @param {Record<string, any>} body @param {string} who @returns {Piece[]} */
function ticked(old, body, who) {
  const i = Number(body.index);
  if (!old[i] || old[i].t !== body.text) throw new HttpError(409, CHANGED);
  const mark = body.done ? { done_at: new Date().toISOString(), done_by: who } : { done_at: null, done_by: null };
  return old.map((p, at) => (at === i ? { ...p, ...mark } : p));
}

/**
 * GET and PUT planned/<id>/pieces.
 * @param {{ db: import('../core/types.js').Db, getSettings: () => Record<string, any> }} core
 * @param {{ method: string, me: any, id: number, body: () => Promise<any> }} call
 * @returns {Promise<Record<string, any>>} the answer
 */
export async function pieceRoute({ db, getSettings }, { method, me, id, body }) {
  if (!isOn(getSettings(), 'piece_texts')) throw new HttpError(403, '„Wunschtexte je Stück“ ist unter Einstellungen › Funktionen ausgeschaltet');
  if (peopleHidden(me)) throw new HttpError(403, 'Dein Konto darf keine Namen und Texte von Kunden sehen');
  const row = mustExist(db.prepare(`SELECT q.piece_texts, p.notes FROM planned_prints q LEFT JOIN projects p ON p.id = q.project_id
    WHERE q.id = ?`).get(id), 'Eintrag nicht gefunden');
  if (method === 'GET') return { pieces: parsePieces(row.piece_texts), note: row.notes ?? '' };
  const asked = await body(), old = parsePieces(row.piece_texts);
  const next = 'texts' in asked ? replaced(old, asked) : ticked(old, asked, me?.name ?? '');
  db.prepare('UPDATE planned_prints SET piece_texts = ? WHERE id = ?').run(next.length ? JSON.stringify(next) : null, id);
  return { pieces: next };
}
