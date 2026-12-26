// Names the word rules of german-all-scan.mjs cannot see, because they are only a piece of a text: endings and prefixes of file and folder names
// (".vorige", "-fertig.", ".netz-"), the rest of an id behind a placeholder ("${pre}-wunsch") and the markers a script writes into a file it
// generates ("# layerholm-https-alt-start"). Words that are German only in this position are in "affix_words" of german-words.json.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { germanKind, nameParts } from './german-all-words.mjs';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const AFFIX_WORDS = new Set(JSON.parse(fs.readFileSync(path.join(HERE, 'german-words.json'), 'utf8')).affix_words);
/** The one place for names of files people read (they are German like the interface). */
const PEOPLE_FILES = /(?:^|\/)(?:lib\/util|public)\/user-file-names\.js$/;

/** Script text: a quoted or template piece that starts with a separator, or a piece behind `}`. */
const SCRIPT_AFFIX = /(?:['"`]|\})[.\-_]([a-z]+(?:-[a-z]+)*)(?=[.\-_'"`\\]|\$\{)/g;
/** Shell and PowerShell: a suffix or hidden file behind a variable ("$APP_DIR.vorige", "$DIR/.name"). */
const VARIABLE_SUFFIX = /\$\{?[A-Za-z_]\w*\}?\/?((?:\.[a-z]+(?:-[a-z]+)*)+)(?![\w(])/g;
/** A marker comment with the program's name. */
const MARKER = /# (layerholm(?:-[a-z]+)+)/g;

const RULES = [[/\.(?:m?js|cjs|ts)$/, [SCRIPT_AFFIX, MARKER]], [/\.(?:sh|ps1|cmd|service)$|(?:^|\/)Dockerfile$/, [VARIABLE_SUFFIX, MARKER]]];

/** The same text as spaces, so positions stay. @param {string} s @returns {string} */
const blank = (s) => s.replace(/[^\n]/g, ' ');

/** Is one part of the name German in this position? @param {string} name @returns {boolean} */
const germanPart = (name) => Boolean(germanKind(name)) || nameParts(name).some((p) => AFFIX_WORDS.has(p));

/**
 * German pieces of names in a file.
 * @param {string} rel path relative to the repository
 * @param {string} text file text
 * @returns {{ name: string, pos: number }[]}
 */
export function affixHits(rel, text) {
  // hash files: whole comment lines are prose, not names
  if (/\.(?:sh|ps1|cmd|service)$|Dockerfile$/.test(rel)) text = text.replace(/^[ \t]*#.*$/gm, blank);
  if (PEOPLE_FILES.test(rel)) return [];
  const rules = (RULES.find(([re]) => re.test(rel)) || [, []])[1];
  return rules.flatMap((re) => [...text.matchAll(re)].filter((m) => germanPart(m[1]))
    .map((m) => ({ name: m[1].replace(/^\./, ''), pos: m.index + m[0].indexOf(m[1]) })));
}
