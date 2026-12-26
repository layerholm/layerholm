// Words of the advice catalog, moved between the German and the English ids (the tables are blocks catalogQuestion and catalogAnswer of legacy/wire9.tsv).
// Shared by the gateway database step and the app database step; the copy in gateway/lib/legacy is kept equal by sync-check.
import { VALUE_TABLES } from '../sync-names.js';

/**
 * One list of questions or answers with the ids moved by a table; the list stays as it is when two ids would become equal.
 * @param {any[]} list
 * @param {Map<string, string>} table id to moved id
 * @returns {any[]}
 */
function idsMoved(list, table) {
  const moved = list.map((item) => (item && typeof item.id === 'string' ? { ...item, id: table.get(item.id) ?? item.id } : item));
  const ids = moved.map((item) => item?.id);
  return new Set(ids).size === ids.length ? moved : list;
}

/**
 * The stored catalog with the ids of its questions and answers moved (the keys must be English already).
 * @param {any} catalog
 * @param {boolean} forward true: German to English; false: back
 * @returns {any}
 */
export function catalogIdsMoved(catalog, forward) {
  if (!catalog || typeof catalog !== 'object' || !Array.isArray(catalog.questions)) return catalog;
  const way = forward ? 'toEnglish' : 'toGerman';
  const tables = /** @type {Record<string, Record<string, Map<string, string>>>} */ (/** @type {unknown} */ (VALUE_TABLES));
  const questions = idsMoved(catalog.questions, tables.catalogQuestion[way]);
  return { ...catalog, questions: questions.map((q) => (q && Array.isArray(q.answers) ? { ...q, answers: idsMoved(q.answers, tables.catalogAnswer[way]) } : q)) };
}
