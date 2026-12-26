// Old German names as data. Each package of the English-names work writes its own files in a `legacy/` folder, so no two packages edit the same file:
//   aliases-p<N>.tsv   kind <TAB> old <TAB> new <TAB> note   (kinds: route, field, env, flag, file, mcp, wire-key, wire-path, header, command)
//   names-p<N>.json    database renames: { "step": "p<N>", "settings": {old: new}, "tables": {old: new}, "columns": {table: {old: new}} }
//   values-p<N>.json   stored values: { "step": "p<N>", "values": [{ "table", "column", "map": {old: new} }] }
//   steps.json         version numbers: { "base": 13, "packages": { "p2": { "step": 14 } } }; a package is in use when it has a names or values file
// App: layerholm/legacy/. Gateway: layerholm/gateway/legacy/ (the gateway reads its own folder; this file exists in shared/ and gateway/lib/).
// The `legacy/` folders are the only place where German names may stay (tools/german-all.mjs).
import fs from 'node:fs';
import path from 'node:path';

/**
 * Names of the files of one kind in a legacy folder, sorted (so the merge order is stable).
 * @param {string} dir legacy folder
 * @param {RegExp} re file name pattern
 * @returns {string[]}
 */
function filesOf(dir, re) {
  return fs.existsSync(dir) ? fs.readdirSync(dir).filter((n) => re.test(n)).sort() : [];
}

/**
 * Read all alias tables of a legacy folder.
 * @param {string} dir legacy folder
 * @returns {{ kind: string, old: string, name: string, note: string, source: string }[]}
 */
export function legacyAliases(dir) {
  return filesOf(dir, /^aliases-p\d+\.tsv$/).flatMap((file) => fs.readFileSync(path.join(dir, file), 'utf8').split(/\r?\n/).flatMap((line) => {
    if (!line.trim() || line.startsWith('#')) return [];
    const [kind, old, name, note = ''] = line.split('\t').map((p) => p.trim());
    if (!kind || !old || !name) throw new Error(`${file}: a line needs kind, old and new: ${line}`);
    return [{ kind, old, name, note, source: file }];
  }));
}

/**
 * Read the version table of a legacy folder.
 * @param {string} dir legacy folder
 * @returns {{ base: number, packages: Record<string, { step: number }> }}
 */
export function legacySteps(dir) {
  const file = path.join(dir, 'steps.json');
  return fs.existsSync(file) ? JSON.parse(fs.readFileSync(file, 'utf8')) : { base: 0, packages: {} };
}

/**
 * Highest version in use: the base, or the step of the highest package that has a names or values file in the folder.
 * The constant NAMES_VERSION (a plain number, the way back reads it from the source) must be at least this number; a test checks it.
 * @param {string} dir legacy folder
 * @returns {number}
 */
export function legacyVersion(dir) {
  const steps = legacySteps(dir);
  const used = Object.entries(steps.packages).filter(([name]) => filesOf(dir, new RegExp(`^(?:names|values)-${name}\\.json$`)).length);
  return Math.max(steps.base, ...used.map(([, p]) => p.step));
}

/**
 * Add the renames of one names file to the merged structure.
 * @param {ReturnType<typeof emptyNames>} out merged structure
 * @param {any} part content of the file
 * @param {number} step step of its package
 * @returns {void}
 */
function mergeNames(out, part, step) {
  for (const [old, now] of Object.entries(part.settings || {})) { out.settings[old] = now; out.settingSince[old] = step; }
  for (const [old, now] of Object.entries(part.tables || {})) { out.tables[old] = now; out.tableSince[old] = step; }
  for (const [table, cols] of Object.entries(part.columns || {})) {
    out.columns[table] = { ...out.columns[table], ...cols };
    out.columnSince[table] = { ...out.columnSince[table], ...Object.fromEntries(Object.keys(cols).map((c) => [c, step])) };
  }
}

/**
 * Empty structure of the merged database renames.
 * @returns {{ settings: Record<string, string>, tables: Record<string, string>, columns: Record<string, Record<string, string>>,
 *   settingSince: Record<string, number>, tableSince: Record<string, number>, columnSince: Record<string, Record<string, number>> }}
 */
const emptyNames = () => ({ settings: {}, tables: {}, columns: {}, settingSince: {}, tableSince: {}, columnSince: {} });

/**
 * Merge the database renames of all packages (names-p<N>.json) into one structure; every entry carries the step of its package.
 * @param {string} dir legacy folder
 * @returns {ReturnType<typeof emptyNames>}
 */
export function legacyNames(dir) {
  const steps = legacySteps(dir).packages, out = emptyNames();
  for (const file of filesOf(dir, /^names-p\d+\.json$/)) {
    const part = JSON.parse(fs.readFileSync(path.join(dir, file), 'utf8'));
    if (!steps[part.step]) throw new Error(`${file}: step ${part.step} is not in steps.json`);
    mergeNames(out, part, steps[part.step].step);
  }
  return out;
}

/**
 * Read the stored-value maps of all packages (values-p<N>.json), each entry with its step.
 * @param {string} dir legacy folder
 * @returns {{ step: number, table: string, column: string, field?: string, list?: string, prefix?: boolean, map: Record<string, string> }[]}
 */
export function legacyValues(dir) {
  const steps = legacySteps(dir).packages;
  return filesOf(dir, /^values-p\d+\.json$/).flatMap((file) => {
    const part = JSON.parse(fs.readFileSync(path.join(dir, file), 'utf8'));
    if (!steps[part.step]) throw new Error(`${file}: step ${part.step} is not in steps.json`);
    /** @typedef {{ table: string, column: string, map: Record<string, string>, field?: string, list?: string, prefix?: boolean }} Entry */
    return /** @type {Entry[]} */ (part.values || []).map((v) => ({ ...v, step: steps[part.step].step }));
  });
}
