// Names at the edge of the app routes /api/gateway/* (package B4). The app stores English names (rebuild report, counters of the deletion log, catalog). Stored forms from
// before p2 carry old names; they are read through the key tables in layerholm/legacy/stored-keys-p2.json, so the pages always get English keys.
import { keysFromWire9 } from '../../shared/sync-names.js';
import { storedKeys } from './gateway-legacy.js';

/** @typedef {Record<string, any>} Row */

/**
 * Rename the keys of one object level; keys that are not in the table stay (so that a check further on still sees an unknown field).
 * @param {unknown} value
 * @param {Record<string, string>} names old name to new name
 * @returns {unknown} the value itself when it is not a plain object
 */
function renameKeys(value, names) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return value;
  return Object.fromEntries(Object.entries(value).map(([k, v]) => [Object.hasOwn(names, k) ? names[k] : k, v]));
}

/**
 * Invert a table.
 * @param {Record<string, string>} names
 * @returns {Record<string, string>}
 */
const inverse = (names) => Object.fromEntries(Object.entries(names).map(([k, v]) => [v, k]));

/** Old keys of the rebuild report and of the reservation at any depth (the report is stored as JSON in the settings, the reservation in a file) */
const REPORT_NAMES = storedKeys('reportKeys');

/**
 * Report or reservation of the rebuild with English keys at any depth (old keys are translated).
 * @param {unknown} value
 * @returns {unknown}
 */
export function reportOut(value) {
  if (Array.isArray(value)) return value.map(reportOut);
  const level = renameKeys(value, REPORT_NAMES);
  if (!level || typeof level !== 'object') return level;
  return Object.fromEntries(Object.entries(level).map(([k, v]) => [k, reportOut(v)]));
}

/** Old counter keys of the deletion log (stored as JSON in gateway_deletion_log) */
const COUNTER_NAMES = storedKeys('deletionCounters');

/**
 * Counters of a part of the deletion log with English keys (older rows carry old names).
 * @param {Record<string, number>|null} counter
 * @returns {Record<string, number>|null}
 */
export function counterOut(counter) {
  if (!counter) return counter;
  return /** @type {Record<string, number>} */ (renameKeys(keysFromWire9(counter), COUNTER_NAMES));
}

/**
 * Line of the deletion log for the page: the counters of the gateway and of the app with English keys.
 * @param {Row} line
 * @returns {Row}
 */
export const logLineOut = (line) => ({ ...line, gateway: counterOut(line.gateway), app: counterOut(line.app) });

// The catalog is English inside (questions, answers, points, exclusions, follow_up, short); the page names two fields differently.
/** @type {Record<string, string>} */
const CATALOG_NAMES = {};
/** @type {Record<string, string>} */
const QUESTION_NAMES = {};
const ANSWER_NAMES = { 'exclusions': 'exclude', 'follow_up': 'query' };
const LIMIT_NAMES = { 'answersTotal': 'answers_total' };

/**
 * Apply a table to a catalog: questions, their answers and the answers' fields.
 * @param {unknown} catalog
 * @param {Record<string, string>[]} tables tables for catalog, question and answer level
 * @param {[string, string]} listNames [name of the question list, name of the answer list] as they are after the first and second step
 * @returns {unknown}
 */
function mapCatalog(catalog, tables, listNames) {
  const [catalogNames, questionNames, answerNames] = tables;
  const top = /** @type {Row} */ (renameKeys(catalog, catalogNames));
  const questions = top && typeof top === 'object' ? top[listNames[0]] : undefined;
  if (!Array.isArray(questions)) return top;
  const mapped = questions.map((q) => {
    const question = /** @type {Row} */ (renameKeys(q, questionNames));
    const answers = question && typeof question === 'object' ? question[listNames[1]] : undefined;
    return Array.isArray(answers) ? { ...question, [listNames[1]]: answers.map((a) => renameKeys(a, answerNames)) } : question;
  });
  return { ...top, [listNames[0]]: mapped };
}

/**
 * Catalog (stored form) for the page: English keys.
 * @param {unknown} catalog
 * @returns {any}
 */
export const catalogOut = (catalog) => mapCatalog(catalog, [CATALOG_NAMES, QUESTION_NAMES, ANSWER_NAMES], ['questions', 'answers']);

/**
 * Catalog from the page (English keys) back to the stored form; unknown fields stay so that the check still refuses them.
 * @param {unknown} catalog
 * @returns {any}
 */
export const catalogIn = (catalog) => mapCatalog(catalog, [inverse(CATALOG_NAMES), inverse(QUESTION_NAMES), inverse(ANSWER_NAMES)], ['questions', 'answers']);

/**
 * Limits of the catalog for the page.
 * @param {Row} limits
 * @returns {unknown}
 */
export const limitsOut = (limits) => renameKeys(limits, LIMIT_NAMES);

/**
 * Answer of the preview (what the advice would suggest) with English keys.
 * @param {{ follow_up: boolean, ranking: Array<{ kind: string, points: number }>, suggestion: string|null, alternatives: string[], justification: string }} r
 * @returns {{ query: boolean, ranking: Array<{ kind: string, points: number }>, suggestion: string|null, alternatives: string[], rationale: string }}
 */
export const previewOut = (r) => ({ query: r.follow_up, ranking: r.ranking.map((x) => ({ kind: x.kind, points: x.points })), suggestion: r.suggestion,
  alternatives: r.alternatives, rationale: r.justification });
