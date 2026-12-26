// Find and remove names in free texts (audit run 8, K8-04): whoever prints for friends or family writes names into "for whom",
// notes, project names or "lent to". For a data request (Art. 15) or deletion (Art. 17) the admin searches a name across
// all these fields (name-fields.js) and removes it on request. Invoices and receipts stay untouched (retention duty).
// Routes: GET /api/sales/names?q=..., POST /api/sales/names { q, confirmation: 'ENTFERNEN' } - admin only.

import { cutText } from '../../shared/cut-text.js';
import { NAMED_FIELDS } from './name-fields.js';

/** shorter search terms would match too much (e.g. "an") */
const NAME_MIN = 3;
/** Replacement for the found name */
export const REPLACEMENT = '[entfernt]';
/** At most this many hits per field in the answer */
const HIT_MAX = 200;
/** A long value (a mail, a log line) is cut to this many characters around the name */
const EXCERPT = 120;
const EXCERPT_BEFORE = 40;

/** A stored day or time as label: "24.12.2026"; other labels stay. @param {string} label @returns {string} */
const labelText = (label) => label.replace(/^(\d{4})-(\d\d)-(\d\d)([T ].*)?$/, '$3.$2.$1');

/** The part of a long value around the name. @param {string} value @param {string} name in lower case @returns {string} */
function excerpt(value, name) {
  if (value.length <= EXCERPT) return value;
  const from = Math.max(0, value.toLowerCase().indexOf(name) - EXCERPT_BEFORE);
  return `${from ? '…' : ''}${cutText(value, EXCERPT, from)}${from + EXCERPT < value.length ? '…' : ''}`;
}

/**
 * Text in which every occurrence of the name (case-insensitive) is replaced.
 * @param {string} text
 * @param {string} name already lower case
 * @returns {string}
 */
export function nameReplace(text, name) {
  let out = String(text ?? ''), from = 0, i;
  while ((i = out.toLowerCase().indexOf(name, from)) >= 0) { out = `${out.slice(0, i)}${REPLACEMENT}${out.slice(i + name.length)}`; from = i + REPLACEMENT.length; }
  return out;
}

/**
 * Do table and both columns exist (older databases, function never used)?
 * @param {import('../core/types.js').Db} db
 * @param {import('./name-fields.js').NameField} field
 * @returns {boolean}
 */
function fieldExists(db, field) {
  const names = db.prepare(`PRAGMA table_info(${field.table})`).all().map((c) => c.name);
  return names.includes(field.column) && names.includes(field.label);
}

/**
 * Walk the text values of parsed JSON; keys and numbers stay.
 * @param {any} value
 * @param {(text: string) => string} change
 * @returns {any}
 */
function mapTexts(value, change) {
  if (typeof value === 'string') return change(value);
  if (Array.isArray(value)) return value.map((v) => mapTexts(v, change));
  if (!value || typeof value !== 'object') return value;
  return Object.fromEntries(Object.entries(value).map(([k, v]) => [k, mapTexts(v, change)]));
}

/** Parsed JSON object or list, otherwise null (plain text then). @param {string} text @returns {any} */
function parsedJson(text) {
  try { const v = JSON.parse(text); return v && typeof v === 'object' ? v : null; } catch { return null; /* plain text */ }
}

/**
 * The part of a stored value that the search reads: for JSON only the text values that name it.
 * @param {string} value
 * @param {import('./name-fields.js').FieldMode} mode
 * @param {string} name in lower case
 * @returns {string|null} null = the name is not there
 */
function found(value, mode, name) {
  const json = mode === 'json' || mode === 'show' ? parsedJson(value) : null;
  if (!json) return value.toLowerCase().includes(name) ? value : null;
  const texts = [];
  mapTexts(json, (t) => { if (t.toLowerCase().includes(name)) texts.push(t); return t; });
  return texts.length ? texts.join(' · ') : null;
}

/**
 * New value of a field without the name; null = emptied.
 * @param {string} value
 * @param {import('./name-fields.js').FieldMode} mode
 * @param {string} name in lower case
 * @returns {string|null}
 */
function without(value, mode, name) {
  const json = mode === 'json' ? parsedJson(value) : null;
  if (json) return JSON.stringify(mapTexts(json, (t) => nameReplace(t, name)));
  const fresh = nameReplace(value, name);
  return mode === 'clear' && fresh.trim() === REPLACEMENT ? null : fresh;
}

/**
 * Rows of a field that contain the name (compared in JavaScript, SQLite's lower() does not know umlauts).
 * @param {import('../core/types.js').Db} db
 * @param {import('./name-fields.js').NameField} field
 * @param {string} name in lower case
 * @returns {Array<{ id: number, raw: string, value: string, label: string }>}
 */
function hitIn(db, field, name) {
  if (!fieldExists(db, field)) return [];
  const { table, column, label, mode, where } = field;
  const sql = `SELECT rowid AS id, "${column}" AS value, "${label}" AS label FROM ${table} WHERE "${column}" IS NOT NULL AND "${column}" != ''`;
  return db.prepare(where ? `${sql} AND (${where})` : sql).all().flatMap((row) => {
    const value = found(String(row.value), mode, name);
    return value === null ? [] : [{ id: Number(row.id), raw: String(row.value), value, label: labelText(String(row.label ?? '')) }];
  });
}

/** Check the search term and lower-case it. @param {unknown} q @param {import('../core/types.js').HttpErrorClass} HttpError @returns {string} */
function searchName(q, HttpError) {
  const name = String(q ?? '').trim().toLowerCase();
  if (name.length < NAME_MIN) throw new HttpError(400, `Mindestens ${NAME_MIN} Zeichen eingeben`);
  if (name.length > 200) throw new HttpError(400, 'Zu lang');
  return name;
}

/**
 * Name search and removal.
 * @param {{ db: import('../core/types.js').Db, HttpError: import('../core/types.js').HttpErrorClass, transaction: Function, readBody: Function,
 *   send: Function }} deps
 * @returns {{ search: (q: unknown) => Record<string, any>, remove: (body: Record<string, any>) => Record<string, any>,
 *   handle: (method: string, url: URL, req: any, res: any) => Promise<boolean> }}
 */
export function createNameSearch({ db, HttpError, transaction, readBody, send }) {
  /** All places where a name occurs (also the answer to where the name stands in free texts). @param {unknown} q @returns {Record<string, any>} */
  function search(q) {
    const name = searchName(q, HttpError);
    const fields = NAMED_FIELDS.map((f) => ({ title: f.title, table: f.table, column: f.column, shown: f.mode === 'show', hits: hitIn(db, f, name) }))
      .filter((f) => f.hits.length)
      .map((f) => ({ ...f, count: f.hits.length, hits: f.hits.slice(0, HIT_MAX).map(({ id, value, label }) => ({ id, value: excerpt(value, name), label })) }));
    return { name: String(q).trim(), count: fields.reduce((n, f) => n + f.count, 0), fields: fields };
  }
  /** Replace the name in one field. @param {import('./name-fields.js').NameField} f @param {string} name @returns {number} changed rows */
  function replaceIn(f, name) {
    const hit = hitIn(db, f, name); // empty also if the table or column does not exist
    if (!hit.length) return 0;
    const set = db.prepare(`UPDATE ${f.table} SET "${f.column}" = ? WHERE rowid = ?`);
    for (const t of hit) set.run(without(t.raw, f.mode, name), t.id);
    return hit.length;
  }
  /**
   * Replace the name everywhere; fields that consist only of the name are emptied (mode "clear" only).
   * @param {Record<string, any>} body { q, confirmation: 'ENTFERNEN' }
   * @returns {Record<string, any>}
   */
  function remove(body) {
    const name = searchName(body.q, HttpError);
    if (String(body.confirmation ?? '').trim().toUpperCase() !== 'ENTFERNEN') throw new HttpError(400, 'Zum Bestätigen ENTFERNEN eintippen');
    let changed = 0;
    transaction(() => {
      for (const f of NAMED_FIELDS.filter((x) => x.mode !== 'show')) changed += replaceIn(f, name);
    });
    console.log(`Datenschutz: Name in ${changed} Freitext(en) entfernt`); // the name itself stays out of the log
    return { ok: true, changed };
  }
  /** Routes GET/POST sales/names, admin only. @param {string} method @param {URL} url @param {any} req @param {any} res @returns {Promise<boolean>} */
  async function handle(method, url, req, res) {
    if (!req.me || req.me.role !== 'admin') throw new HttpError(403, 'Nur für Admins');
    if (method === 'GET') { send(res, 200, search(url.searchParams.get('q'))); return true; }
    if (method === 'POST') { send(res, 200, remove(await readBody(req))); return true; }
    return false;
  }
  return { search, remove, handle };
}
