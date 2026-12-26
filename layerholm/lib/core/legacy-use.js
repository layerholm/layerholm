// Counts how often old API paths, old API fields, old settings, old environment variables and the old gateway protocol are still used, and what the
// start moved from old stored names to new ones (kind `stored`: database, settings, values), so a removal rule like "no hit for 90 days"
// is a measurement (m12d2-V8). Counting only: nothing here switches an old name off. The counters live in memory since the start
// of the process; the status page shows them (systemStatus().legacy_use).
// Entry points: legacyUseNote(kind, key, extra), legacyUseReport(), legacyScriptsRead(dataDir).
//
// Old names of scripts, switches and services (R32 E1a: install.sh '--zurueck', proxmox-install.sh, 'layerholm-pforte', 'pforte.env', ...) are used
// outside this process. The shell scripts note each use in <data folder>/legacy-names.tsv (time, old name, new name); legacyScriptsRead reads it.

import fs from 'node:fs';
import path from 'node:path';

/** @typedef {{ count: number, first_at: string, last_at: string, target: string }} LegacyUse one old name */

const KINDS = ['api_path', 'env', 'stored', 'read'];
/** An old path is counted by its shape (ids and keys become *), so this cap is never reached by honest traffic. */
const MAX_KEYS_PER_KIND = 200;

/** @type {Record<string, Map<string, LegacyUse>>} */
const counters = Object.fromEntries(KINDS.map((kind) => [kind, new Map()]));
let since = new Date().toISOString();

/**
 * Count one use of an old name.
 * @param {'api_path'|'env'|'stored'|'read'} kind what was used (read: an old stored field read at run time, K1)
 * @param {string} key the old name (path shape or variable name)
 * @param {string} target the new name that replaces it
 * @param {() => number} [now] clock for tests
 * @returns {void}
 */
export function legacyUseNote(kind, key, target, now = Date.now) {
  const map = counters[kind];
  const at = new Date(now()).toISOString();
  const entry = map.get(key);
  if (entry) { entry.count++; entry.last_at = at; return; }
  if (map.size >= MAX_KEYS_PER_KIND) return;
  map.set(key, { count: 1, first_at: at, last_at: at, target });
}

/**
 * What the start moved from old stored names to new ones (the report of `namesMigrate`): one note per kind of stored name, the count is the number
 * of tables, columns, settings or values it renamed. Nothing is noted when nothing was renamed.
 * @param {{ settings?: number, tables?: number, columns?: number, values?: number }} done counts of the migration
 * @param {() => number} [now] clock for tests
 * @returns {void}
 */
export function legacyStoredNote(done, now = Date.now) {
  const labels = /** @type {const} */ ([
    ['tables', 'Tabellen der Datenbank'], ['columns', 'Spalten der Datenbank'], ['settings', 'Einstellungen'], ['values', 'gespeicherte Werte'],
  ]);
  const at = new Date(now()).toISOString();
  for (const [field, label] of labels) {
    const count = Number(done[field]) || 0;
    if (count > 0) counters.stored.set(label, { count, first_at: at, last_at: at, target: 'englische Namen' });
  }
}

/**
 * Counters for the status page: one list per kind, most used first. With a data folder the notes of the setup scripts come along as scripts.
 * @param {string} [dataDir] data folder of the app
 * @returns {{ since: string, api_paths: { old: string, new: string, count: number, first_at: string, last_at: string }[],
 *   env: { old: string, new: string, count: number, first_at: string, last_at: string }[],
 *   stored: { old: string, new: string, count: number, first_at: string, last_at: string }[],
 *   read: { old: string, new: string, count: number, first_at: string, last_at: string }[],
 *   scripts?: { old: string, new: string, count: number, first_at: string, last_at: string }[] }}
 */
export function legacyUseReport(dataDir) {
  /** @param {string} kind @returns {{ old: string, new: string, count: number, first_at: string, last_at: string }[]} */
  const list = (kind) => [...counters[kind]].map(([old, e]) => ({ old, new: e.target, count: e.count, first_at: e.first_at, last_at: e.last_at }))
    .sort((a, b) => b.count - a.count || a.old.localeCompare(b.old));
  const report = { since, api_paths: list('api_path'), env: list('env'), stored: list('stored'), read: list('read') };
  return dataDir ? { ...report, scripts: legacyScriptsRead(dataDir) } : report;
}

/** How many notes of the shell scripts are read at most (the scripts keep the last 50 lines). */
const MAX_SCRIPT_NOTES = 200;

/**
 * Old script, switch and service names that the setup scripts noted in <data folder>/legacy-names.tsv (one line per use: ISO time, old name, new name).
 * @param {string} dataDir data folder of the app
 * @returns {{ old: string, new: string, count: number, first_at: string, last_at: string }[]} most used first; empty without the file
 */
export function legacyScriptsRead(dataDir) {
  const file = path.join(dataDir, 'legacy-names.tsv');
  const text = fs.existsSync(file) ? fs.readFileSync(file, 'utf8') : '';
  /** @type {Map<string, { old: string, new: string, count: number, first_at: string, last_at: string }>} */
  const found = new Map();
  for (const line of text.split('\n').slice(-MAX_SCRIPT_NOTES)) {
    const [at, old, now] = line.split('\t');
    if (!at || !old || !now || Number.isNaN(Date.parse(at))) continue;
    const entry = found.get(old);
    if (!entry) { found.set(old, { old, new: now, count: 1, first_at: at, last_at: at }); continue; }
    entry.count++;
    if (at > entry.last_at) entry.last_at = at;
    if (at < entry.first_at) entry.first_at = at;
  }
  return [...found.values()].sort((a, b) => b.count - a.count || a.old.localeCompare(b.old));
}
