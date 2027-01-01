// german-all: allow legacy names (this test names the old German stored words on purpose, to find code that still asks for them)
// Unit test: no SQL text or comparison in the app code asks for a stored value that the names migration has already turned into English.
// Example: `ORDER BY (status = 'leer')` still sorted by the old word after spools.status became 'empty' and silently did nothing.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { walkSource } from '../../tools/source-walk.mjs';
import { segments } from '../../tools/js-segments.mjs';

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', '..');

// source guard: false hit. The words of the list are read as data and searched for in SQL text below
/** Old words per column (lib/db/legacy/old-trash.json), in the shape table → column → old word */
const VALUE_RENAMES = Object.fromEntries(Object.entries(JSON.parse(fs.readFileSync(path.join(ROOT, 'layerholm', 'lib', 'db', 'legacy', 'old-trash.json'), 'utf8')).values)
  .map(([table, columns]) => [table, Object.fromEntries(Object.entries(columns).map(([column, words]) => [column, Object.fromEntries(words.map((w) => [w, w]))]))]));

/**
 * Every (column, old word) pair of the renames that hold a plain word.
 * @param {Record<string, Record<string, Record<string, any>>>} renames table → column → old → new
 * @returns {{ column: string, old: string }[]}
 */
const oldPairs = (renames) => Object.values(renames).flatMap((columns) => Object.entries(columns)
  .flatMap(([column, words]) => Object.keys(words).filter((old) => typeof words[old] === 'string').map((old) => ({ column, old }))));

/**
 * Places in a source text that compare a column with one of its old stored words.
 * @param {string} text source text
 * @param {Record<string, Record<string, Record<string, string>>>} renames table → column → old → new
 * @returns {string[]} found comparisons
 */
export function oldComparisons(text, renames) {
  return oldPairs(renames).flatMap(({ column, old }) => {
    const re = new RegExp(`\\b${column}\\s*(?:=|!=|<>)\\s*\\\\?'${old}\\\\?'|\\b${column}\\s+IN\\s*\\([^)]*\\\\?'${old}\\\\?'`, 'g');
    return [...text.matchAll(re)].map((m) => m[0]);
  });
}

test('server code does not compare a column with an old German stored word', () => {
  const bad = [];
  for (const file of [...walkSource(path.join(ROOT, 'layerholm', 'lib')).filter((f) => f.endsWith('.js')), path.join(ROOT, 'layerholm', 'server.js')]) {
    const text = fs.readFileSync(file, 'utf8');
    for (const hit of oldComparisons(text, /** @type {any} */ (VALUE_RENAMES))) bad.push(`${path.relative(ROOT, file)}: ${hit}`);
  }
  assert.deepEqual(bad, []);
});

/**
 * The SQL texts of a source file: string literals and template texts that read like a statement or a part of one.
 * @param {string} text source text
 * @returns {string[]}
 */
function sqlTexts(text) {
  const parts = segments(text).filter((s) => s.kind === 'string' || s.kind === 'template').map((s) => text.slice(s.from, s.to));
  return parts.filter((t) => /\b(SELECT|INSERT|UPDATE|DELETE|CREATE|WHERE|VALUES|CASE WHEN|ORDER BY|DEFAULT)\b/.test(t));
}

/**
 * SQL texts that name a column and one of its old words in any form (VALUES, CASE, NOT IN, DEFAULT, SET …), not only in a comparison.
 * @param {string} text source text
 * @param {{ column: string, old: string }[]} pairs
 * @returns {string[]} "column: old"
 */
function oldLiterals(text, pairs) {
  return sqlTexts(text).flatMap((sql) => pairs.filter(({ column, old }) => new RegExp(`\\b${column}\\b`).test(sql) && new RegExp(`\\\\?'${old}\\\\?'`).test(sql))
    .map(({ column, old }) => `${column}: ${old}`));
}

/** Old words of the gateway's database (its columns are not tied to one list here: no SQL of the gateway may name any of them). */
/** Words the gateway stored before the beta (its databases are refused now, v2026.12.29 converts them) */
const GATEWAY_OLD = [
  'konto_angelegt', 'konto_geaendert', 'konto_geloescht', 'wunsch_neu', 'wunsch_geaendert', 'wunsch_zurueckgezogen', 'nachricht_neu', 'termin_gast',
  'datei_bereit', 'datei_virus', 'eingegangen', 'rueckfrage', 'angenommen', 'fertig', 'abholbereit', 'abgeholt', 'abgelehnt', 'zurueckgezogen', 'gast',
  'werkstatt', 'frage', 'aenderung', 'aktiv', 'gesperrt', 'vorgeschlagen', 'bestaetigt', 'sauber', 'uebersprungen', 'fehler', 'offen', 'geprueft', 'modell',
  'upload_wunsch', 'bytes_konto', 'hinweis', 'anmeldung_ok', 'anmeldung_fehlgeschlagen', 'anmeldung_gesperrt', 'einladung_gesperrt', 'einladung_fehlgeschlagen',
  'bremse_greift', 'funktion_wuensche', 'funktion_bilder', 'funktion_katalog', 'funktion_abholung', 'angebot', 'katalog', 'loesch_tage', 'zeitzone',
  'sicherung_monate', 'ip_tage', 'app_loeschen', 'absicherung', 'von_aussen', 'gast_kunden', 'kontakt', 'recht_impressum', 'recht_datenschutz', 'notfall_sperre'];

/** Source files below a folder of the app. @param {string} dir @returns {string[]} */
const sources = (dir) => walkSource(path.join(ROOT, 'layerholm', dir)).filter((f) => f.endsWith('.js') && !/[\\/]legacy[\\/]/.test(f));
/** The files that move stored words name the old ones on purpose. */
const MOVES = /(?:values-|names-|rollback|values-json)[\w-]*\.js$/;

// source guard: the SQL texts of the app are the thing under test; no run can show that a word is never asked for
test('no SQL text of the app names a renamed column together with its old word, in any table and in any form', () => {
  const pairs = oldPairs(/** @type {any} */ (VALUE_RENAMES));
  assert.ok(pairs.length > 60, `${pairs.length} old words`);
  const bad = [...sources('lib'), ...sources('shared'), path.join(ROOT, 'layerholm', 'server.js')].filter((f) => !MOVES.test(f))
    .flatMap((f) => oldLiterals(fs.readFileSync(f, 'utf8'), pairs).map((hit) => `${path.relative(ROOT, f)}: ${hit}`));
  assert.deepEqual(bad, []);
});

test('no SQL text of the gateway names an old stored word', () => {
  assert.ok(GATEWAY_OLD.length > 30, `${GATEWAY_OLD.length} old words`);
  const bad = [...sources('gateway/lib'), path.join(ROOT, 'layerholm', 'gateway', 'server.js')].filter((f) => !MOVES.test(f))
    .flatMap((f) => sqlTexts(fs.readFileSync(f, 'utf8')).flatMap((sql) => GATEWAY_OLD.filter((old) => sql.includes(`'${old}'`)).map((old) => `${path.relative(ROOT, f)}: ${old}`)));
  assert.deepEqual(bad, []);
});

test('counterproof: an old word in VALUES, CASE, NOT IN and DEFAULT is found, the new word and plain texts are not', () => {
  const pairs = oldPairs({ spools: { status: { leer: 'empty' } } });
  for (const sql of ["INSERT INTO spools (status) VALUES ('leer')", "SELECT CASE status WHEN 'leer' THEN 1 END", "SELECT 1 WHERE status NOT IN ('leer')",
    "CREATE TABLE t (status TEXT DEFAULT 'leer')"]) assert.equal(oldLiterals(`db.exec(\`${sql}\`);`, pairs).length, 1, sql);
  assert.equal(oldLiterals("db.exec(\"UPDATE spools SET status = 'empty'\"); const label = 'status leer';", pairs).length, 0);
});

test('counterproof: the old comparison of the lid lookup is found, the new one is not', () => {
  const renames = { spools: { status: { leer: 'empty' } } };
  assert.equal(oldComparisons("db.prepare('SELECT * FROM spools ORDER BY (status = \\'leer\\')')", renames).length, 1);
  assert.equal(oldComparisons("x WHERE status IN ('neu', 'leer')", renames).length, 1);
  assert.equal(oldComparisons("db.prepare('SELECT * FROM spools ORDER BY (status = \\'empty\\')')", renames).length, 0);
});
