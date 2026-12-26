// Database › stored values (F3): the document types of receipts sit in three places, two of them inside JSON text:
// invoices.type (a column, handled with the other columns in values-migration.js), the field `type` of the frozen receipt invoices.data, and the
// `kind` of every mail template in the setting mail_templates. Only that one field changes; every other byte of the stored text stays
// (json_set in the database, a parse and write only for the text of a trash entry that really carries an old word).
// Since NAMES_VERSION 4 (E1e) the keys of the feature switches inside the setting `ui` (field `features`) are English as well (lib/core/feature-names.js);
// that part moves only the keys of that one object, every other field of `ui` and every value stays.
// Since NAMES_VERSION 9 (K1) the fields of the setting backup_encryption are English (enabled, key, since) with the German fields kept as an echo, so a
// previous version never sees the encryption as off (lib/auth/backup-setting.js). The way back writes the German fields only.
// Since NAMES_VERSION 10 (J1) every entry of the setting scale_devices (a list of { name, last_seen }) has `last_seen` instead of 'zuletzt'; the way back renames it again.
// Since NAMES_VERSION 12 (appspeicher) the setting update_state (before 'update_stand') has the fields checked_ms, checked_at, error
// instead of 'geprueft_ms', 'geprueft', 'fehler'; the way back renames them again.
// Since NAMES_VERSION 16 (package 4) the words inside the JSON of some settings are English: the plan of the complete backup (complete_plan: mode),
// the receipt archive (receipt_archive: destination, receipts, customers and their mode), the retention levels (backup_levels: local, complete), the marker
// of the last package with all receipts (backup_receipts_full: kind) and the used space on the NAS (backup_nas_space: night, media, complete). They are
// listed as data (names-p4.json, section settingJson); the way back writes the old words again.
// Since NAMES_VERSION 16 the page names in the settings tab_bars and start_pages are English as well (lib/db/values-routes.js, table lib/core/legacy/routes.json).
// Since NAMES_VERSION 13 (namen2) the setting 'pforte_katalog' (the questions and answers of the material advice) has English keys: 'fragen' → questions,
// 'antworten' → answers, 'punkte' → points, 'ausschluss' → exclusions, 'rueckfrage' → follow_up, 'kurz' → short; the way back renames them again. The free keys
// inside `points` (material names) and every value stay.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { legacySteps } from '../../shared/legacy-files.js';
import { featureKeyNew, featureKeyOld, featuresMapped } from '../core/feature-names.js';
import { catalogMoved, jsonTextMoved } from '../../shared/legacy/json-keys.js';
import { routeSettingsPart } from './values-routes.js';
import { P2_SINCE, p2Parts } from './names-p2-step.js';
import { p5JsonParts } from './values-json-p5.js';
import { ENCRYPTION_SETTING, ENCRYPTION_SINCE, encryptionNewForm, encryptionOldForm } from '../auth/backup-setting.js';

/** History of the renames as data: document types and update-check fields (lib/db/legacy/values-history.json) */
const HISTORY = JSON.parse(fs.readFileSync(new URL('./legacy/values-history.json', import.meta.url), 'utf8'));
/** Names version that introduced the English document types */
export const TYPES_SINCE = 3;
/** Names version that introduced the English word for a mail template that fits every document */
export const ALL_KINDS_SINCE = 21;
/** Kind of such a template: old → new */
const ALL_KINDS = Object.freeze(HISTORY.templateKindAll);
/** Names version that introduced the English keys of the feature switches */
export const FEATURES_SINCE = 4;
/** Names version that introduced the English field of the scale list */
export const DEVICES_SINCE = 10;
/** Setting that lists the scales (each entry { name, last_seen }; before DEVICES_SINCE `zuletzt`) */
export const DEVICES_SETTING = 'scale_devices';
/** Names version that introduced the English fields of the update check */
export const UPDATE_CHECK_SINCE = 12;
/** Setting of the update check (before UPDATE_CHECK_SINCE update_stand) */
export const UPDATE_CHECK_SETTING = 'update_state';
/** Fields of the update check: old → new */
const UPDATE_CHECK_FIELDS = Object.freeze(HISTORY.updateCheckFields);
/** Names version that introduced the English keys of the advice catalog */
export const CATALOG_SINCE = 13;
/** Setting of the advice catalog of the guest gateway (the keys of its JSON text moved at CATALOG_SINCE) */
export const CATALOG_SETTING = 'gateway_catalog';
/** Setting that holds the feature switches (field `features`) */
const UI_SETTING = 'ui';
/** Document types of receipts: old → new */
export const INVOICE_TYPES = Object.freeze(HISTORY.invoiceTypes);
/** The frozen receipt: table, column holding the JSON text, top-level field */
export const JSON_FIELD = Object.freeze({ table: 'invoices', column: 'data', field: 'type' });
const TEMPLATE_SETTING = 'mail_templates';

/**
 * Words swapped: new → old.
 * @param {Record<string, string>} map old → new
 * @returns {Record<string, string>}
 */
export function reversed(map) {
  return Object.fromEntries(Object.entries(map).map(([old, now]) => [now, old]));
}

/**
 * JSON text with one top-level field mapped (a trash entry or a package carries a frozen receipt as text). Text that is no JSON object, has no such
 * field or holds another word comes back unchanged, byte for byte.
 * @param {unknown} text stored text
 * @param {string} field top-level field
 * @param {Record<string, string>} map word → word
 * @returns {unknown}
 */
export function jsonTextMap(text, field, map) {
  if (typeof text !== 'string') return text;
  let doc;
  try { doc = JSON.parse(text); } catch { return text; /* no JSON: not a receipt, stays */ }
  if (!doc || typeof doc !== 'object' || Array.isArray(doc) || typeof doc[field] !== 'string' || !Object.hasOwn(map, doc[field])) return text;
  doc[field] = map[doc[field]];
  return JSON.stringify(doc);
}

/**
 * Does the table have the column?
 * @param {import('../core/types.js').Db} db
 * @param {string} table
 * @param {string} column
 * @returns {boolean}
 */
function hasColumn(db, table, column) {
  return db.prepare(`PRAGMA table_info("${table}")`).all().some((c) => c.name === column);
}

/**
 * The field of the frozen receipts.
 * @param {import('../core/types.js').Db} db
 * @param {Record<string, string>} map word → word
 * @returns {{ needed: () => boolean, run: () => number }}
 */
function receiptPart(db, map) {
  const { table, column, field } = JSON_FIELD;
  const words = Object.keys(map);
  const pick = `CASE WHEN json_valid("${column}") THEN json_extract("${column}", '$.${field}') END`;
  const update = db.prepare(`UPDATE "${table}" SET "${column}" = json_set("${column}", '$.${field}', ?) WHERE ${pick} = ?`);
  return {
    needed: () => !!db.prepare(`SELECT 1 FROM "${table}" WHERE ${pick} IN (${words.map(() => '?').join(',')}) LIMIT 1`).get(...words),
    run: () => words.reduce((n, old) => n + Number(update.run(map[old], old).changes), 0),
  };
}

/**
 * Does the template carry a word of the map in `kind`?
 * @param {any} template one mail template
 * @param {Record<string, string>} map word → word
 * @returns {boolean}
 */
function kindMoves(template, map) {
  return !!template && typeof template.kind === 'string' && Object.hasOwn(map, template.kind);
}

/**
 * The mail templates with the words of `map` in `kind`, as new JSON text; null when nothing changes.
 * @param {import('../core/types.js').Db} db
 * @param {Record<string, string>} map word → word
 * @returns {string|null}
 */
function templatesChanged(db, map) {
  const row = /** @type {{ value: string }|undefined} */ (db.prepare('SELECT value FROM settings WHERE key = ?').get(TEMPLATE_SETTING));
  let list;
  try { list = row && JSON.parse(String(row.value)); } catch { return null; /* unreadable: left alone */ }
  if (!Array.isArray(list) || !list.some((t) => kindMoves(t, map))) return null;
  return JSON.stringify(list.map((t) => (kindMoves(t, map) ? { ...t, kind: map[t.kind] } : t)));
}

/**
 * Write the changed mail templates.
 * @param {import('../core/types.js').Db} db
 * @param {Record<string, string>} map word → word
 * @returns {number} 1 when the setting changed
 */
function templatesWrite(db, map) {
  const text = templatesChanged(db, map);
  if (text !== null) db.prepare('UPDATE settings SET value = ? WHERE key = ?').run(text, TEMPLATE_SETTING);
  return text === null ? 0 : 1;
}

/**
 * The setting `ui` with the keys of `features` mapped, as new JSON text; null when nothing changes (no features, other words, unreadable text).
 * @param {import('../core/types.js').Db} db
 * @param {boolean} back the way back: new keys → old keys
 * @returns {string|null}
 */
function uiChanged(db, back) {
  const row = /** @type {{ value: string }|undefined} */ (db.prepare('SELECT value FROM settings WHERE key = ?').get(UI_SETTING));
  let ui;
  try { ui = row && JSON.parse(String(row.value)); } catch { return null; /* unreadable: left alone */ }
  if (!ui || typeof ui !== 'object' || Array.isArray(ui) || !ui.features || typeof ui.features !== 'object' || Array.isArray(ui.features)) return null;
  const map = back ? featureKeyOld : featureKeyNew;
  if (!Object.keys(ui.features).some((key) => map(key) !== key)) return null;
  return JSON.stringify({ ...ui, features: featuresMapped(ui.features, map, back) });
}

/**
 * The feature keys of the setting `ui`.
 * @param {import('../core/types.js').Db} db
 * @param {boolean} back the way back: new keys → old keys
 * @returns {{ needed: () => boolean, run: () => number }}
 */
function featuresPart(db, back) {
  return {
    needed: () => uiChanged(db, back) !== null,
    /** Write the mapped keys. @returns {number} 1 when the setting changed */
    run: () => {
      const text = uiChanged(db, back);
      if (text !== null) db.prepare('UPDATE settings SET value = ? WHERE key = ?').run(text, UI_SETTING);
      return text === null ? 0 : 1;
    },
  };
}

/**
 * The setting backup_encryption in the form of the target version, as JSON text; null when nothing changes (no setting, unreadable text, already in form).
 * @param {import('../core/types.js').Db} db
 * @param {boolean} back the way back: German fields only
 * @returns {string|null}
 */
function encryptionChanged(db, back) {
  const row = /** @type {{ value: string }|undefined} */ (db.prepare('SELECT value FROM settings WHERE key = ?').get(ENCRYPTION_SETTING));
  const form = row && (back ? encryptionOldForm(row.value) : encryptionNewForm(row.value));
  const text = form ? JSON.stringify(form) : null;
  return text === null || text === String(row?.value) ? null : text;
}

/**
 * The fields of the setting backup_encryption.
 * @param {import('../core/types.js').Db} db
 * @param {boolean} back the way back: German fields only
 * @returns {{ needed: () => boolean, run: () => number }}
 */
function encryptionPart(db, back) {
  return {
    needed: () => encryptionChanged(db, back) !== null,
    /** Write the converted setting. @returns {number} 1 when the setting changed */
    run: () => {
      const text = encryptionChanged(db, back);
      if (text !== null) db.prepare('UPDATE settings SET value = ? WHERE key = ?').run(text, ENCRYPTION_SETTING);
      return text === null ? 0 : 1;
    },
  };
}

/**
 * The setting scale_devices with the field of every entry moved ('zuletzt' ⇄ last_seen), as JSON text; null when nothing changes. An entry that has both
 * fields keeps the value of the target field. Other fields and entries that are no objects stay.
 * @param {import('../core/types.js').Db} db
 * @param {boolean} back the way back: last_seen → 'zuletzt'
 * @returns {string|null}
 */
function devicesChanged(db, back) {
  const row = /** @type {{ value: string }|undefined} */ (db.prepare('SELECT value FROM settings WHERE key = ?').get(DEVICES_SETTING));
  let list;
  try { list = row && JSON.parse(String(row.value)); } catch { return null; /* unreadable: left alone */ }
  if (!Array.isArray(list)) return null;
  const [from, to] = back ? ['last_seen', HISTORY.deviceOldField] : [HISTORY.deviceOldField, 'last_seen'];
  /** Is the entry an object that carries the field to move? @param {any} e @returns {boolean} */
  const moves = (e) => !!e && typeof e === 'object' && !Array.isArray(e) && Object.hasOwn(e, from);
  if (!list.some(moves)) return null;
  return JSON.stringify(list.map((/** @type {any} */ e) => {
    if (!moves(e)) return e;
    const { [from]: value, ...rest } = e;
    return { ...rest, [to]: Object.hasOwn(e, to) ? e[to] : value };
  }));
}

/**
 * The field of the scale list.
 * @param {import('../core/types.js').Db} db
 * @param {boolean} back the way back: last_seen → 'zuletzt'
 * @returns {{ needed: () => boolean, run: () => number }}
 */
function devicesPart(db, back) {
  return {
    needed: () => devicesChanged(db, back) !== null,
    /** Write the moved field. @returns {number} 1 when the setting changed */
    run: () => {
      const text = devicesChanged(db, back);
      if (text !== null) db.prepare('UPDATE settings SET value = ? WHERE key = ?').run(text, DEVICES_SETTING);
      return text === null ? 0 : 1;
    },
  };
}

/**
 * The setting update_state with its fields moved (old ⇄ new), as JSON text; null when nothing changes. A field that exists under both names keeps
 * the value of the target field. Unreadable text and other fields stay.
 * @param {import('../core/types.js').Db} db
 * @param {boolean} back the way back: English → German fields
 * @returns {string|null}
 */
function updateCheckChanged(db, back) {
  const row = /** @type {{ value: string }|undefined} */ (db.prepare('SELECT value FROM settings WHERE key = ?').get(UPDATE_CHECK_SETTING));
  let doc;
  try { doc = row && JSON.parse(String(row.value)); } catch { return null; /* unreadable: left alone */ }
  if (!doc || typeof doc !== 'object' || Array.isArray(doc)) return null;
  const table = new Map(Object.entries(UPDATE_CHECK_FIELDS).map(([old, now]) => (back ? [now, old] : [old, now])));
  if (!Object.keys(doc).some((key) => table.has(key))) return null;
  /** @type {Record<string, any>} */
  const out = {};
  for (const [key, value] of Object.entries(doc)) { // the fields keep their place; a field under both names keeps the target's value
    const target = table.get(key);
    if (target === undefined) out[key] = value;
    else if (!Object.hasOwn(doc, target)) out[target] = value;
  }
  return JSON.stringify(out);
}

/**
 * The fields of the update check.
 * @param {import('../core/types.js').Db} db
 * @param {boolean} back the way back: English → German fields
 * @returns {{ needed: () => boolean, run: () => number }}
 */
function updateCheckPart(db, back) {
  return {
    needed: () => updateCheckChanged(db, back) !== null,
    /** Write the moved fields. @returns {number} 1 when the setting changed */
    run: () => {
      const text = updateCheckChanged(db, back);
      if (text !== null) db.prepare('UPDATE settings SET value = ? WHERE key = ?').run(text, UPDATE_CHECK_SETTING);
      return text === null ? 0 : 1;
    },
  };
}

/**
 * The advice catalog (setting gateway_catalog) with its keys moved on three levels, as JSON text; null when nothing changes. Unreadable text and
 * everything that is not a catalog stays.
 * @param {import('../core/types.js').Db} db
 * @param {boolean} back the way back: English → German keys
 * @returns {string|null}
 */
export function catalogChanged(db, back) {
  const row = /** @type {{ value: string }|undefined} */ (db.prepare('SELECT value FROM settings WHERE key = ?').get(CATALOG_SETTING));
  return row ? jsonTextMoved(row.value, (doc) => catalogMoved(doc, !back)) : null;
}

/**
 * The key moved of the advice catalog.
 * @param {import('../core/types.js').Db} db
 * @param {boolean} back the way back: English → German keys
 * @returns {{ needed: () => boolean, run: () => number }}
 */
function catalogPart(db, back) {
  return {
    needed: () => catalogChanged(db, back) !== null,
    /** Write the moved keys. @returns {number} 1 when the setting changed */
    run: () => {
      const text = catalogChanged(db, back);
      if (text !== null) db.prepare('UPDATE settings SET value = ? WHERE key = ?').run(text, CATALOG_SETTING);
      return text === null ? 0 : 1;
    },
  };
}

const LEGACY_DIR = fileURLToPath(new URL('../../legacy/', import.meta.url));

/**
 * One section of the names files (names-p<N>.json): setting key → content, plus the step of the file that lists the key.
 * @param {'settingValues'|'settingJson'} name section
 * @returns {{ entries: Record<string, any>, steps: Record<string, number> }}
 */
function settingSection(name) {
  const known = legacySteps(LEGACY_DIR).packages, entries = /** @type {Record<string, any>} */ ({}), steps = /** @type {Record<string, number>} */ ({});
  for (const file of fs.readdirSync(LEGACY_DIR).filter((n) => /^names-p\d+\.json$/.test(n)).sort()) {
    const part = JSON.parse(fs.readFileSync(path.join(LEGACY_DIR, file), 'utf8'));
    for (const [key, content] of Object.entries(part[name] || {})) {
      entries[key] = content;
      steps[key] = known[part.step]?.step ?? 0;
    }
  }
  return { entries, steps };
}

/** Stored values of single settings (names files, section settingValues): setting key → old value → new value */
const SETTING_VALUES = settingSection('settingValues');
/** Names version of the first English values of single settings (package 4): a version from there on reads them */
export const SETTING_VALUES_SINCE = Math.min(...Object.values(SETTING_VALUES.steps));
/** Setting values old → new per setting key */
export const SETTING_VALUE_MAPS = /** @type {Record<string, Record<string, string>>} */ (SETTING_VALUES.entries);

/**
 * The setting rows whose stored text is a JSON string that the map moves.
 * @param {import('../core/types.js').Db} db
 * @param {boolean} back the way back: new → old
 * @param {number} known with back: names version of the version that reads the result (steps up to it stay)
 * @returns {Array<{ key: string, text: string }>} setting key and the new JSON text
 */
function settingValuesChanged(db, back, known) {
  const out = [];
  for (const [key, map] of Object.entries(SETTING_VALUE_MAPS).filter(([k]) => !(back && SETTING_VALUES.steps[k] <= known))) {
    const row = /** @type {{ value: string }|undefined} */ (db.prepare('SELECT value FROM settings WHERE key = ?').get(key));
    let word;
    try { word = row && JSON.parse(String(row.value)); } catch { continue; /* unreadable: left alone */ }
    const table = back ? reversed(map) : map;
    if (typeof word === 'string' && Object.hasOwn(table, word)) out.push({ key, text: JSON.stringify(table[word]) });
  }
  return out;
}

/**
 * The stored values of single settings (usage_type).
 * @param {import('../core/types.js').Db} db
 * @param {boolean} back the way back: new → old
 * @param {number} known with back: names version of the version that reads the result (steps up to it stay)
 * @returns {{ needed: () => boolean, run: () => number }}
 */
function settingValuesPart(db, back, known) {
  return {
    needed: () => settingValuesChanged(db, back, known).length > 0,
    /** Write the moved values. @returns {number} number of settings changed */
    run: () => {
      const rows = settingValuesChanged(db, back, known);
      for (const { key, text } of rows) db.prepare('UPDATE settings SET value = ? WHERE key = ?').run(text, key);
      return rows.length;
    },
  };
}

/** Moves inside the JSON of settings (names files, section settingJson): setting key (new) -> { keys: path -> old -> new, values: path -> old -> new } */
const SETTING_JSON_SECTION = settingSection('settingJson');
const SETTING_JSON = /** @type {Record<string, { keys?: Record<string, Record<string, string>>, values?: Record<string, Record<string, string>> }>} */ (
  SETTING_JSON_SECTION.entries);
/** Moves inside the JSON of settings, per setting key */
export const SETTING_JSON_MAPS = SETTING_JSON;

/**
 * The object at a path of dot-separated keys ('' is the document itself).
 * @param {any} doc parsed document
 * @param {string} path keys joined by dots
 * @returns {Record<string, any>|undefined} the object, undefined when the path does not lead to a plain object
 */
function objectAt(doc, path) {
  let node = doc;
  for (const key of path ? path.split('.') : []) node = node && typeof node === 'object' && !Array.isArray(node) && Object.hasOwn(node, key) ? node[key] : undefined;
  return node && typeof node === 'object' && !Array.isArray(node) ? node : undefined;
}

/**
 * Move the keys of one object (the table names old -> new, reversed on the way back). A key that exists under both names keeps the value of the target key.
 * @param {Record<string, any>} node object to change in place
 * @param {Record<string, string>} table keys: from -> to
 * @returns {boolean} whether anything moved
 */
function keysMoved(node, table) {
  const entries = Object.entries(node);
  if (!entries.some(([k]) => Object.hasOwn(table, k))) return false;
  for (const [k] of entries) delete node[k];
  for (const [k, v] of entries) {
    const target = Object.hasOwn(table, k) ? table[k] : k;
    if (target === k || !entries.some(([other]) => other === target)) node[target] = v;
  }
  return true;
}

/** Number of keys in a path. @param {string} p keys joined by dots @returns {number} */
function pathDepth(p) { return p ? p.split('.').length : 0; }

/**
 * Move the keys at every listed path (paths name the new keys; the deepest path first on the way back, the shallowest first going forward).
 * @param {any} doc parsed document
 * @param {Record<string, Record<string, string>>} keys path -> keys old -> new
 * @param {boolean} back the way back
 * @returns {boolean} whether anything moved
 */
function keysMovedAt(doc, keys, back) {
  let changed = false;
  for (const path of Object.keys(keys).sort((x, y) => (back ? pathDepth(y) - pathDepth(x) : pathDepth(x) - pathDepth(y)))) {
    const node = objectAt(doc, path);
    if (node && keysMoved(node, back ? reversed(keys[path]) : keys[path])) changed = true;
  }
  return changed;
}

/**
 * Move the words of the fields at every listed path.
 * @param {any} doc parsed document
 * @param {Record<string, Record<string, string>>} values path of the field -> words old -> new
 * @param {boolean} back the way back
 * @returns {boolean} whether anything moved
 */
function valuesMovedAt(doc, values, back) {
  let changed = false;
  for (const [path, map] of Object.entries(values)) {
    const parts = path.split('.'), field = /** @type {string} */ (parts.pop());
    const node = objectAt(doc, parts.join('.')), table = back ? reversed(map) : map;
    if (node && typeof node[field] === 'string' && Object.hasOwn(table, node[field])) { node[field] = table[node[field]]; changed = true; }
  }
  return changed;
}

/**
 * The JSON text of a setting with the listed keys and words moved, null when nothing changes (unreadable text, no such object, words already in the target
 * form). Keys first and then words going forward, words first and then keys on the way back (paths always name the new keys). Every other field and
 * every other byte of the value stays.
 * @param {string} text stored JSON text
 * @param {{ keys?: Record<string, Record<string, string>>, values?: Record<string, Record<string, string>> }} spec moves
 * @param {boolean} back the way back: new -> old
 * @returns {string|null}
 */
export function settingJsonMoved(text, spec, back) {
  let doc;
  try { doc = JSON.parse(String(text)); } catch { return null; /* unreadable: left alone */ }
  if (!doc || typeof doc !== 'object' || Array.isArray(doc)) return null;
  const steps = [() => keysMovedAt(doc, spec.keys || {}, back), () => valuesMovedAt(doc, spec.values || {}, back)];
  if (back) steps.reverse();
  const changed = steps.map((step) => step()).some(Boolean);
  return changed ? JSON.stringify(doc) : null;
}

/**
 * The settings whose JSON text moves (section settingJson).
 * @param {import('../core/types.js').Db} db
 * @param {boolean} back the way back: new -> old
 * @param {number} known with back: names version of the version that reads the result (steps up to it stay)
 * @returns {Array<{ key: string, text: string }>} setting key and the new JSON text
 */
function settingJsonChanged(db, back, known) {
  const out = [];
  for (const [key, spec] of Object.entries(SETTING_JSON).filter(([k]) => !(back && SETTING_JSON_SECTION.steps[k] <= known))) {
    const row = /** @type {{ value: string }|undefined} */ (db.prepare('SELECT value FROM settings WHERE key = ?').get(key));
    const text = row ? settingJsonMoved(row.value, spec, back) : null;
    if (text !== null) out.push({ key, text });
  }
  return out;
}

/**
 * The words inside the JSON of single settings.
 * @param {import('../core/types.js').Db} db
 * @param {boolean} back the way back: new -> old
 * @param {number} known with back: names version of the version that reads the result (steps up to it stay)
 * @returns {{ needed: () => boolean, run: () => number }}
 */
function settingJsonPart(db, back, known) {
  return {
    needed: () => settingJsonChanged(db, back, known).length > 0,
    /** Write the moved words. @returns {number} number of settings changed */
    run: () => {
      const rows = settingJsonChanged(db, back, known);
      for (const { key, text } of rows) db.prepare('UPDATE settings SET value = ? WHERE key = ?').run(text, key);
      return rows.length;
    },
  };
}

/**
 * Parts that move the words inside JSON text: [receipts, mail templates, feature keys, fields of the backup encryption, field of the scale list, update check, advice catalog].
 * @param {import('../core/types.js').Db} db
 * @param {boolean} back the way back: words reversed
 * @param {number} known with back: names version of the version that reads the result (steps up to it stay)
 * @returns {Array<{ needed: () => boolean, run: () => number }>}
 */
export function jsonParts(db, back, known) {
  const parts = [];
  const hasValue = hasColumn(db, 'settings', 'value');
  if (!(back && TYPES_SINCE <= known)) {
    const map = back ? reversed(INVOICE_TYPES) : INVOICE_TYPES;
    if (hasColumn(db, JSON_FIELD.table, JSON_FIELD.column)) parts.push(receiptPart(db, map));
    if (hasValue) parts.push({ needed: () => templatesChanged(db, map) !== null, run: () => templatesWrite(db, map) });
  }
  if (hasValue && !(back && ALL_KINDS_SINCE <= known)) {
    const map = back ? reversed(ALL_KINDS) : ALL_KINDS;
    parts.push({ needed: () => templatesChanged(db, map) !== null, run: () => templatesWrite(db, map) });
  }
  if (hasValue && !(back && FEATURES_SINCE <= known)) parts.push(featuresPart(db, back));
  if (hasValue && !(back && ENCRYPTION_SINCE <= known)) parts.push(encryptionPart(db, back));
  if (hasValue && !(back && DEVICES_SINCE <= known)) parts.push(devicesPart(db, back));
  if (hasValue && !(back && UPDATE_CHECK_SINCE <= known)) parts.push(updateCheckPart(db, back));
  if (hasValue && !(back && CATALOG_SINCE <= known)) parts.push(catalogPart(db, back));
  if (hasValue) parts.push(settingValuesPart(db, back, known), settingJsonPart(db, back, known));
  if (hasValue && !(back && SETTING_VALUES_SINCE <= known)) parts.push(routeSettingsPart(db, back));
  if (!(back && P2_SINCE <= known)) parts.push(...p2Parts(db, back));
  parts.push(...p5JsonParts(db, back, known));
  return parts;
}

/**
 * JSON text with one field mapped: the top-level object, or every object of a top-level list (a stored list of reasons carries a `code` in each entry),
 * with `list` every object of that list inside the top-level object. Text that is no JSON, has no such field or holds other words comes back as null
 * (nothing to write); every other byte of the content stays.
 * @param {unknown} text stored text
 * @param {string} field field that holds the word
 * @param {Record<string, string>} map word → word
 * @param {string} [list] field of the top-level object that holds the list
 * @returns {string|null} new text, null when nothing changes
 */
export function fieldTextMoved(text, field, map, list) {
  if (typeof text !== 'string') return null;
  let doc;
  try { doc = JSON.parse(text); } catch { return null; /* no JSON: stays */ }
  /** Is this entry an object that holds a word of the map in the field? @param {any} o @returns {boolean} */
  const moves = (o) => !!o && typeof o === 'object' && !Array.isArray(o) && typeof o[field] === 'string' && Object.hasOwn(map, o[field]);
  /** The entry with its word mapped. @param {any} o @returns {any} */
  const moved = (o) => (moves(o) ? { ...o, [field]: map[o[field]] } : o);
  if (list) {
    const inner = doc && typeof doc === 'object' ? doc[list] : null;
    return Array.isArray(inner) && inner.some(moves) ? JSON.stringify({ ...doc, [list]: inner.map(moved) }) : null;
  }
  const items = Array.isArray(doc) ? doc : [doc];
  if (!items.some(moves)) return null;
  const out = items.map(moved);
  return JSON.stringify(Array.isArray(doc) ? out : out[0]);
}

/**
 * Parts for the stored words that sit inside JSON text of a column (entries of values-p<N>.json with a `field`): one part per entry whose column exists.
 * @param {import('../core/types.js').Db} db
 * @param {Array<{ step: number, table: string, column: string, field?: string, list?: string, map: Record<string, string> }>} entries entries with a field
 * @param {boolean} back the way back: words reversed
 * @param {number} known with back: names version of the version that reads the result (steps up to it stay)
 * @returns {Array<{ needed: () => boolean, run: () => number }>}
 */
export function fieldParts(db, entries, back, known) {
  return entries.filter((e) => e.field && hasColumn(db, e.table, e.column) && !(back && e.step <= known)).map((e) => {
    const map = back ? reversed(e.map) : e.map;
    /** Rows whose text changes: [rowid, new text]. @returns {Array<[number, string]>} */
    const changed = () => {
      const rows = /** @type {Array<{ r: number, v: unknown }>} */ (db.prepare(`SELECT rowid AS r, "${e.column}" AS v FROM "${e.table}" WHERE instr("${e.column}", ?) > 0`)
        .all(`"${e.field}"`));
      return rows.flatMap((x) => { const text = fieldTextMoved(x.v, String(e.field), map, e.list); return text === null ? [] : [/** @type {[number, string]} */ ([x.r, text])]; });
    };
    return {
      needed: () => changed().length > 0,
      /** Write the moved words. @returns {number} rows changed */
      run: () => {
        const set = db.prepare(`UPDATE "${e.table}" SET "${e.column}" = ? WHERE rowid = ?`), list = changed();
        for (const [row, text] of list) set.run(text, row);
        return list.length;
      },
    };
  });
}
