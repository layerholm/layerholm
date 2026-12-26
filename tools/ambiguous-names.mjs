// Checks identifiers with a double meaning (R26). Usage: node tools/ambiguous-names.mjs [--list] [--lower-state] [--create-state]
// Some German words had several meanings in the code and became the same English word when translated: "Rolle" is the filament spool
// (spool) and the user role (userRole), "Werkstatt" is the workbench (workbench), the workshop tablet (tablet) and the user role.
// The checker reports every identifier (function, class, variable, parameter) whose name parts are ambiguous and that carries no clarifying
// addition, and asks for the unambiguous form. The stock is in tools/ambiguous-names-state.json: new names are red, existing ones
// may stay and only disappear. Applies to layerholm/lib, gateway/lib, shared, server.js, tools and tests (not to public/).
// Return: 0 = fine, 1 = new ambiguous name or the state is missing.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { codeOnly, declaredNames, filesOf } from './source-names.mjs';
import { nameParts } from './german-all-words.mjs';
import { normalizeArgs } from './legacy-flags.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const STATE_FILE = path.join(ROOT, 'tools', 'ambiguous-names-state.json');
const AREAS = ['layerholm/lib', 'layerholm/gateway/lib', 'layerholm/shared', 'layerholm/server.js', 'tools', 'tests'];

/**
 * @typedef {object} Rule an ambiguous word
 * @property {string} word name part in lower case (a plural with s counts too)
 * @property {string[]} qualifiers name parts that make the name unambiguous (empty: the word is always ambiguous)
 * @property {string} use what to write instead
 */
/** @type {Rule[]} */
export const RULES = [
  { word: 'role', qualifiers: ['user', 'guest', 'admin', 'auth', 'spool', 'filament', 'outlet', 'power', 'printer'],
    use: 'userRole (Benutzerrolle), spool (Filamentrolle) oder outletRole (Strom-Rolle einer Dose)' },
  { word: 'roll', qualifiers: [], use: 'spool (Filamentrolle)' },
  { word: 'workshop', qualifiers: [],
    use: 'workbench (Werkbank, stockWorkshop), tablet (Werkstatt-Tablet) oder userRole (Benutzerrolle „werkstatt“)' },
];

/**
 * Parameter names of a function from the text between the parentheses.
 * @param {string} text parameter list without the outer parentheses
 * @returns {string[]}
 */
function paramNames(text) {
  const plain = text.replace(/[\w$]+\s*:/g, ' ').replace(/=[^,}\])]*/g, ' ');
  return [...plain.matchAll(/[A-Za-z_$][\w$]*/g)].map((m) => m[0]);
}

/**
 * Parameters of all functions and arrow functions of a source text.
 * @param {string} code source text without comments and strings
 * @returns {string[]}
 */
function parameters(code) {
  const lists = [...code.matchAll(/\bfunction\*?\s*[\w$]*\s*\(([^()]*)\)/g), ...code.matchAll(/\(([^()]*)\)\s*=>/g)].map((m) => m[1]);
  const single = [...code.matchAll(/(?<![\w$.)])([A-Za-z_$][\w$]*)\s*=>/g)].map((m) => m[1]);
  return [...new Set([...lists.flatMap(paramNames), ...single])];
}

/**
 * All identifiers of a file: declarations and parameters.
 * @param {string} src source text
 * @returns {string[]}
 */
export function namesOf(src) {
  return [...new Set([...declaredNames(src), ...parameters(codeOnly(src))])];
}

/**
 * Which rule hits the name? A clarifying addition in the name cancels it.
 * @param {string} name identifier
 * @returns {Rule|null}
 */
export function ruleFor(name) {
  const parts = nameParts(name).map((p) => p.replace(/\d+$/, ''));
  return RULES.find((r) => parts.some((p) => p === r.word || p === `${r.word}s`) && !r.qualifiers.some((q) => parts.includes(q))) || null;
}

/**
 * Ambiguous names of one file.
 * @param {string} src source text
 * @returns {Array<{ name: string, rule: Rule }>}
 */
export function ambiguousIn(src) {
  return namesOf(src).flatMap((name) => { const rule = ruleFor(name); return rule ? [{ name, rule }] : []; });
}

/**
 * All ambiguous names of the project as "file: name" (sorted).
 * @returns {Map<string, string>} entry → hint what to write instead
 */
export function scan() {
  const found = new Map();
  for (const file of AREAS.flatMap(filesOf)) {
    for (const { name, rule } of ambiguousIn(fs.readFileSync(path.join(ROOT, file), 'utf8'))) found.set(`${file}: ${name}`, rule.use);
  }
  return new Map([...found].sort((a, b) => a[0].localeCompare(b[0])));
}

/**
 * Read the state (empty when the file is missing).
 * @returns {string[]}
 */
export function readState() {
  return fs.existsSync(STATE_FILE) ? JSON.parse(fs.readFileSync(STATE_FILE, 'utf8')).names : [];
}

/**
 * Compare the names found with the state.
 * @param {string[]} found entries "file: name"
 * @param {string[]} state stock from the state file
 * @returns {{ added: string[], removed: string[] }}
 */
export function compare(found, state) {
  const old = new Set(state), now = new Set(found);
  return { added: found.filter((e) => !old.has(e)), removed: state.filter((e) => !now.has(e)) };
}

/**
 * Command line.
 * @param {string[]} argv arguments
 * @returns {number} exit code
 */
export function main(argv) {
  argv = normalizeArgs(argv);
  const found = scan();
  const { added, removed } = compare([...found.keys()], readState());
  if (argv.includes('--list')) for (const [entry, use] of found) console.log(`${entry}  → ${use}`);
  console.log(`Ambiguous names: ${found.size} in the stock${removed.length ? `, ${removed.length} fewer than in the state` : ''}`);
  if (argv.includes('--create-state') || (argv.includes('--lower-state') && !added.length)) {
    fs.writeFileSync(STATE_FILE, `${JSON.stringify({ names: [...found.keys()] }, null, 1)}\n`);
    console.log(`Stand geschrieben: ${STATE_FILE}`);
    return 0;
  }
  for (const e of added) console.error(`New ambiguous name: ${e}  → better: ${found.get(e)}`);
  if (removed.length) console.log('State has fallen: write it down with "node tools/ambiguous-names.mjs --lower-state".');
  return added.length ? 1 : 0;
}

if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) process.exitCode = main(process.argv.slice(2));
