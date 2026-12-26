// tools/german-visible.tsv: German words that stay because users see or type them (Telegram words, hash routes in the address bar).
// One line per word, tab separated: word <TAB> file or glob (`*` = any characters) <TAB> reason. Only visible text goes here, never a name that
// is only used inside the program. A line without a reason is an error.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const FILE = path.join(path.dirname(fileURLToPath(import.meta.url)), 'german-visible.tsv');

/**
 * Parse the list.
 * @param {string} text file text
 * @returns {{ word: string, re: RegExp, reason: string }[]}
 */
export function parseVisible(text) {
  const out = [];
  for (const [i, line] of text.split(/\r?\n/).entries()) {
    if (!line.trim() || line.startsWith('#')) continue;
    const [word, glob, reason] = line.split('\t');
    if (!word || !glob || !reason || !reason.trim()) throw new Error(`german-visible.tsv line ${i + 1}: needs word, file and reason`);
    out.push({ word: word.toLowerCase(), re: new RegExp(`^${glob.replace(/[.+^${}()|[\]\\]/g, '\\$&').replace(/\*/g, '.*')}$`), reason });
  }
  return out;
}

/**
 * Read tools/german-visible.tsv (empty list when the file is missing).
 * @returns {ReturnType<typeof parseVisible>}
 */
export function loadVisible() {
  return fs.existsSync(FILE) ? parseVisible(fs.readFileSync(FILE, 'utf8')) : [];
}

/**
 * Is this word allowed as visible text in this file?
 * @param {ReturnType<typeof parseVisible>} list the list
 * @param {string} rel file
 * @param {string} name name found
 * @returns {boolean}
 */
export function visibleAllowed(list, rel, name) {
  return list.some((e) => e.word === name.toLowerCase() && e.re.test(rel));
}
