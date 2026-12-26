// Shared source for app and gateway: gateway/lib/material-choice.js is a byte-identical copy (test 'pforte-konten', sync-check.mjs).
// Question catalog "Which material fits?" (concept 7.6) and its evaluation. Entry points: CATALOG_DEFAULT, chooseMaterial, catalogPublic.
// Pure functions, no imports. A catalog has questions with answers; each answer gives points per kind of material, can exclude kinds
// or ask the workshop to get in touch (e.g. food). Guests see questions and answer texts, never points and exclusions.

/** The six standard kinds the catalog gives points for (the order decides a tie). */
export const STANDARD_KINDS = ['PLA', 'PETG', 'ASA', 'ABS', 'PC', 'TPU'];
/** At most this many alternatives next to the suggestion. */
const ALTERNATIVES_MAX = 2;
const ID_FORM = /^[a-z][a-z0-9_]{0,29}$/;

/** Error for unknown questions or answers (the gateway turns it into a 400). */
export class CatalogError extends Error {}

/**
 * Short notation for the points of an answer: one digit per kind in the order of STANDARD_KINDS (PLA, PETG, ASA, ABS, PC, TPU).
 * @param {string} p digits, e.g. "321111"
 * @returns {Record<string, number>}
 */
const points = (p) => Object.fromEntries(STANDARD_KINDS.map((kind, i) => [kind, Number(p[i] || 0)]));

/**
 * Build an answer of the catalog.
 * @param {string} id
 * @param {string} text text for the guest
 * @param {string} p points per kind as a digit string (PLA, PETG, ASA, ABS, PC, TPU)
 * @param {{ exclusions?: string[], follow_up?: boolean, short?: string }} [more] short: part of the justification (the place, for example)
 * @returns {{ id: string, text: string, points: Record<string, number>, exclusions: string[], follow_up: boolean, short: string }}
 */
const answer = (id, text, p, more = {}) => ({ id, text, points: points(p), exclusions: more.exclusions || [], follow_up: Boolean(more.follow_up), short: more.short || '' });

/** Default catalog with the six questions of concept 7.6 (version 1). */
export const CATALOG_DEFAULT = {
  version: 1,
  questions: [
    { id: 'place', text: 'Wo wird das Teil benutzt?', answers: [
      answer('indoor', 'Drinnen', '321111'),
      answer('outdoor', 'Draußen', '034111', { short: 'Draußen' }),
      answer('car_cooking', 'Im Auto oder in der Küche', '013330', { short: 'Im Auto oder in der Küche' }),
    ] },
    { id: 'heat', text: 'Wird es warm?', answers: [
      answer('no', 'Nein', '210000'),
      answer('sun', 'Sonne, Heizung, Fensterbank', '013230', { exclusions: ['PLA'], short: 'Sonne und Wärme' }),
      answer('hot', 'Sehr warm: Auto im Sommer, Spülmaschine', '002340', { exclusions: ['PLA', 'PETG', 'TPU'], short: 'große Hitze' }),
    ] },
    { id: 'load', text: 'Wie wird es belastet?', answers: [
      answer('decor', 'Nur Deko', '311000', { short: 'Deko' }),
      answer('bears', 'Es trägt etwas und darf nicht brechen', '032230', { short: 'Belastung' }),
      answer('soft', 'Es soll biegsam oder weich sein', '010006', { exclusions: ['PLA', 'ASA', 'ABS', 'PC'], short: 'weich und biegsam' }),
    ] },
    { id: 'chemistry', text: 'Kommt es mit Wasser, Öl oder Chemie in Kontakt?', answers: [
      answer('no', 'Nein', '100000'),
      answer('water', 'Wasser', '022111', { short: 'Wasser' }),
      answer('oil_cleaner', 'Öl oder Reiniger', '021121', { exclusions: ['PLA'], short: 'Öl und Reiniger' }),
    ] },
    { id: 'food', text: 'Kommt es mit Lebensmitteln oder Haut in Kontakt?', answers: [
      answer('no', 'Nein', '000000'),
      answer('yes', 'Ja (dann meldet sich die Werkstatt bei dir)', '000000', { follow_up: true }),
    ] },
    { id: 'look', text: 'Wie soll es aussehen?', answers: [
      answer('any', 'Egal', '000000'),
      answer('smooth', 'Glatt', '211000'),
      answer('matte', 'Matt oder griffig', '102101'),
    ] },
  ],
};

/** Sentence for the chosen kind (the "X is robust" part of the justification). */
const KIND_SENTENCE = { PLA: 'ist hier die einfache Wahl', PETG: 'ist robust und verträgt Wasser', ASA: 'hält das aus', ABS: 'ist hitzefest und schlagfest',
  PC: 'ist sehr hitzefest und stabil', TPU: 'ist weich und gummiartig' };
/** Note on an alternative (the "Y also works" part). */
const ALTERNATIVE_SENTENCE = { PLA: 'wird aber in der Wärme weich', PETG: 'hält mehr Wärme aus als PLA, aber weniger als ASA', ASA: 'hält Wetter und Wärme aus',
  ABS: 'ist hitzefest, aber nicht UV-fest', PC: 'ist sehr stabil, aber aufwendig zu drucken', TPU: 'ist weich und gummiartig' };
const TEXT_QUERY_GUEST = 'Dazu schaut sich die Werkstatt dein Teil selbst an und meldet sich bei dir.';
const TEXT_NO_MATERIAL = 'Dafür finde ich kein sicheres Material. Die Werkstatt schaut selbst nach und meldet sich bei dir.';

/**
 * Base kind of a material name ("PLA Matte", "pla+" → "PLA"; "PETG-CF" → "PETG").
 * @param {unknown} material
 * @returns {string}
 */
export const baseKindFrom = (material) => (/^[A-Z]+/.exec(String(material || '').trim().toUpperCase()) || [''])[0];

/**
 * Check answers against the catalog and return the chosen answer per question (unanswered questions are missing).
 * @param {typeof CATALOG_DEFAULT} catalog
 * @param {unknown} choices { question_id: answer_id }
 * @returns {Array<ReturnType<typeof answer>>}
 * @throws {CatalogError} on an unknown question or answer or a wrong shape
 */
function chosen(catalog, choices) {
  if (!choices || typeof choices !== 'object' || Array.isArray(choices)) throw new CatalogError('Antworten fehlen oder haben die falsche Form.');
  const entries = Object.entries(choices);
  if (entries.length > catalog.questions.length) throw new CatalogError('Zu viele Antworten.');
  return entries.map(([question, choice]) => {
    const f = catalog.questions.find((x) => x.id === question);
    const a = f && typeof choice === 'string' && ID_FORM.test(choice) ? f.answers.find((x) => x.id === choice) : null;
    if (!f || !a) throw new CatalogError('Unbekannte Frage oder Antwort.');
    return a;
  });
}

/**
 * Kinds that come into question: standard kinds whose base kind occurs among the existing materials (empty = all standard kinds).
 * @param {unknown} existing names of the workshop's materials
 * @returns {string[]}
 */
function possibleKinds(existing) {
  const names = Array.isArray(existing) ? existing.filter((n) => typeof n === 'string') : [];
  if (!names.length) return [...STANDARD_KINDS];
  const kinds = new Set(names.map(baseKindFrom));
  return STANDARD_KINDS.filter((kind) => kinds.has(kind));
}

/**
 * Justification in everyday language: use, suggestion, up to two alternatives.
 * @param {Array<ReturnType<typeof answer>>} selected
 * @param {Array<{ kind: string, points: number }>} ranked
 * @returns {string}
 */
function justification(selected, ranked) {
  const parts = selected.map((a) => a.short).filter(Boolean);
  const use = parts.join(', ') || 'Für deinen Einsatz';
  const [first, ...rest] = ranked;
  const old = rest.slice(0, ALTERNATIVES_MAX).map((r) => `${r.kind} geht auch, ${/** @type {Record<string, string>} */ (ALTERNATIVE_SENTENCE)[r.kind]}`);
  const sentence = `${use}: ${first.kind} ${/** @type {Record<string, string>} */ (KIND_SENTENCE)[first.kind]}.`;
  return old.length ? `${sentence} ${old.join('. ')}.` : sentence;
}

/**
 * Choose a material: add up the points of the answers, drop what is excluded or not available, sort by points.
 * If an answer asks for the workshop to get in touch, or nothing is left, there is no suggestion (`follow_up`).
 * @param {typeof CATALOG_DEFAULT} catalog
 * @param {unknown} choices { question_id: answer_id }, also a subset or empty
 * @param {string[]} [existing] names of the workshop's materials; empty = the six standard kinds
 * @returns {{ follow_up: boolean, ranking: Array<{ kind: string, points: number }>, suggestion: string|null, alternatives: string[], justification: string }}
 * @throws {CatalogError} on an unknown question or answer
 */
export function chooseMaterial(catalog, choices, existing = []) {
  const selected = chosen(catalog, choices);
  const excluded = new Set(selected.flatMap((a) => a.exclusions));
  const ranked = possibleKinds(existing).filter((kind) => !excluded.has(kind))
    .map((kind) => ({ kind, points: selected.reduce((sum, a) => sum + (a.points[kind] || 0), 0) })).filter((r) => r.points > 0)
    .sort((a, b) => b.points - a.points);
  const required = selected.some((a) => a.follow_up);
  if (required || !ranked.length) {
    return { follow_up: true, ranking: [], suggestion: null, alternatives: [], justification: required ? TEXT_QUERY_GUEST : TEXT_NO_MATERIAL };
  }
  return { follow_up: false, ranking: ranked, suggestion: ranked[0].kind, alternatives: ranked.slice(1, 1 + ALTERNATIVES_MAX).map((r) => r.kind),
    justification: justification(selected, ranked) };
}

/**
 * Catalog for guests: questions and answer texts without points, exclusions and the follow-up mark.
 * @param {typeof CATALOG_DEFAULT} catalog
 * @returns {{ version: number, questions: Array<{ id: string, text: string, answers: Array<{ id: string, text: string }> }> }}
 */
export function catalogPublic(catalog) {
  return { version: catalog.version, questions: catalog.questions.map((f) => ({ id: f.id, text: f.text, answers: f.answers.map((a) => ({ id: a.id, text: a.text })) })) };
}

/** Limits of a catalog the owner changes in the settings (M8, E12). */
export const CATALOG_LIMITS = { questions: 8, answers: 6, answersTotal: 30, text: 120, short: 40, points: 9, version: 1000000 };
const CATALOG_FIELDS = ['version', 'questions'];
const QUESTION_FIELDS = ['id', 'text', 'answers'];
const ANSWER_FIELDS = ['id', 'text', 'points', 'exclusions', 'follow_up', 'short'];

/**
 * Text for questions and answers: NFC, without control and format characters, whitespace collapsed; empty or too long is an error.
 * @param {unknown} v
 * @param {string} name
 * @param {number} max
 * @param {boolean} [emptyOk]
 * @returns {string}
 * @throws {CatalogError}
 */
function catalogText(v, name, max, emptyOk = false) {
  if (typeof v !== 'string') throw new CatalogError(`${name}: Text erwartet.`);
  const t = v.normalize('NFC').replace(/[\p{Cc}\p{Cf}]/gu, ' ').replace(/ {2,}/g, ' ').trim();
  if ((!t && !emptyOk) || t.length > max) throw new CatalogError(`${name}: 1 bis ${max} Zeichen.`);
  return t;
}

/**
 * Allow known fields only.
 * @param {unknown} o
 * @param {string[]} allowed
 * @param {string} name
 * @returns {Record<string, any>}
 * @throws {CatalogError}
 */
function onlyFields(o, allowed, name) {
  if (!o || typeof o !== 'object' || Array.isArray(o) || Object.keys(o).some((k) => !allowed.includes(k))) throw new CatalogError(`${name}: unbekannte Form.`);
  return /** @type {Record<string, any>} */ (o);
}

/**
 * Check the points of an answer: per standard kind an integer 0 to 9 (a missing kind counts 0).
 * @param {unknown} p
 * @returns {Record<string, number>}
 * @throws {CatalogError}
 */
function catalogPoints(p) {
  const o = p === undefined ? {} : onlyFields(p, STANDARD_KINDS, 'Punkte');
  return Object.fromEntries(STANDARD_KINDS.map((kind) => {
    const n = o[kind] === undefined ? 0 : o[kind];
    if (!Number.isInteger(n) || n < 0 || n > CATALOG_LIMITS.points) throw new CatalogError(`Punkte für ${kind}: ganze Zahl von 0 bis ${CATALOG_LIMITS.points}.`);
    return [kind, n];
  }));
}

/**
 * Check one answer and bring it into the fixed shape.
 * @param {unknown} raw
 * @returns {ReturnType<typeof answer>}
 * @throws {CatalogError}
 */
function catalogAnswer(raw) {
  const a = onlyFields(raw, ANSWER_FIELDS, 'Antwort');
  if (typeof a.id !== 'string' || !ID_FORM.test(a.id)) throw new CatalogError('Antwort: ungültige Kennung.');
  const exclusion = a.exclusions === undefined ? [] : a.exclusions;
  const unknown = !Array.isArray(exclusion) || exclusion.some((x) => !STANDARD_KINDS.includes(x)) || new Set(exclusion).size !== exclusion.length;
  if (unknown) throw new CatalogError('Ausschluss: nur bekannte Arten.');
  if (a.follow_up !== undefined && typeof a.follow_up !== 'boolean') throw new CatalogError('Rückfrage: ja oder nein.');
  return { id: a.id, text: catalogText(a.text, 'Antworttext', CATALOG_LIMITS.text), points: catalogPoints(a.points), exclusions: [...exclusion],
    follow_up: Boolean(a.follow_up), short: catalogText(a.short === undefined ? '' : a.short, 'Kurztext', CATALOG_LIMITS.short, true) };
}

/**
 * Duplicate ids in a list of { id } are an error.
 * @param {Array<{ id: string }>} list
 * @param {string} name
 * @returns {void}
 * @throws {CatalogError}
 */
function once(list, name) {
  if (new Set(list.map((x) => x.id)).size !== list.length) throw new CatalogError(`${name}: Kennungen doppelt.`);
}

/**
 * Check one question.
 * @param {unknown} raw
 * @returns {{ id: string, text: string, answers: Array<ReturnType<typeof answer>> }}
 * @throws {CatalogError}
 */
function catalogQuestion(raw) {
  const f = onlyFields(raw, QUESTION_FIELDS, 'Frage');
  if (typeof f.id !== 'string' || !ID_FORM.test(f.id)) throw new CatalogError('Frage: ungültige Kennung.');
  const count = Array.isArray(f.answers) ? f.answers.length : 0;
  if (count < 2 || count > CATALOG_LIMITS.answers) throw new CatalogError(`Frage: 2 bis ${CATALOG_LIMITS.answers} Antworten.`);
  const answers = f.answers.map(catalogAnswer);
  once(answers, 'Antworten');
  return { id: f.id, text: catalogText(f.text, 'Fragetext', CATALOG_LIMITS.text), answers };
}

/**
 * Check a catalog from the settings or from the app and bring it into the fixed shape (known fields only, limits, no duplicate ids).
 * App and gateway call the same function; only what it lets through is stored and evaluated.
 * @param {unknown} raw
 * @returns {typeof CATALOG_DEFAULT}
 * @throws {CatalogError}
 */
export function catalogCheck(raw) {
  const k = onlyFields(raw, CATALOG_FIELDS, 'Katalog');
  if (!Number.isInteger(k.version) || k.version < 1 || k.version > CATALOG_LIMITS.version) throw new CatalogError('Katalog: ungültige Version.');
  if (!Array.isArray(k.questions) || !k.questions.length || k.questions.length > CATALOG_LIMITS.questions) {
    throw new CatalogError(`Katalog: 1 bis ${CATALOG_LIMITS.questions} Fragen.`);
  }
  const questions = k.questions.map(catalogQuestion);
  once(questions, 'Fragen');
  if (questions.reduce((s, f) => s + f.answers.length, 0) > CATALOG_LIMITS.answersTotal) throw new CatalogError('Katalog: zu viele Antworten insgesamt.');
  return { version: k.version, questions };
}
