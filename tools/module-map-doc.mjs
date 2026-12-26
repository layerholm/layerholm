// The folder table in docs/architecture.md (section 5.10) is made from tools/module-map.json: the map is the source (j12-6).
//   node tools/module-map-doc.mjs              checks whether the table equals the map (exit code 1 on a deviation)
//   node tools/module-map-doc.mjs --write      rewrites the lines of the table
// The test tests/unit/module-map.test.mjs runs the same check.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { normalizeArgs } from './legacy-flags.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const DOC = path.join(ROOT, 'docs', 'architecture.md');
const MAP_FILE = path.join(ROOT, 'tools', 'module-map.json');
/**
 * Is the line a folder line of the map (first column "`folder/`" of a folder from the map)?
 * @param {string} line
 * @returns {boolean}
 */
function isRow(line) {
  const m = /^\| `(\w+)\/` \|/.exec(line);
  return !!m && m[1] in JSON.parse(fs.readFileSync(MAP_FILE, 'utf8')).folders;
}

/**
 * Table line for a folder of the map.
 * @param {string} name folder name
 * @param {{ title: string, purpose: string, ui: string[] }} entry entry of the map
 * @returns {string}
 */
export function mapRow(name, entry) {
  const ui = entry.ui.length ? entry.ui.map((u) => `\`${u}\``).join(', ') : '–';
  return `| \`${name}/\` | ${entry.title}: ${entry.purpose} | ${ui} |`;
}

/**
 * Target and actual lines of the folder table.
 * @param {string} docText text of docs/architecture.md (line ends \n)
 * @returns {{ expected: string[], actual: string[] }}
 */
export function mapRows(docText) {
  const map = JSON.parse(fs.readFileSync(MAP_FILE, 'utf8')).folders;
  const expected = Object.entries(map).map(([name, entry]) => mapRow(name, /** @type {any} */ (entry)));
  return { expected, actual: docText.split('\n').filter((l) => isRow(l)) };
}

/** Replace the lines of the table in the docs by the target lines. @returns {void} */
function writeRows() {
  const text = fs.readFileSync(DOC, 'utf8').replace(/\r\n/g, '\n');
  const { expected } = mapRows(text);
  const lines = text.split('\n');
  const first = lines.findIndex((l) => isRow(l));
  const rest = lines.filter((l) => !isRow(l));
  rest.splice(first, 0, ...expected);
  fs.writeFileSync(DOC, rest.join('\n'));
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  if (normalizeArgs(process.argv.slice(2)).includes('--write')) writeRows();
  const { expected, actual } = mapRows(fs.readFileSync(DOC, 'utf8').replace(/\r\n/g, '\n'));
  const same = JSON.stringify(expected) === JSON.stringify(actual);
  console.log(same ? 'Ordnertabelle gleicht der Karte' : 'Ordnertabelle weicht von tools/module-map.json ab (node tools/module-map-doc.mjs --write)');
  process.exit(same ? 0 : 1);
}
