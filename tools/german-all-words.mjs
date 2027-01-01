// Word detection for tools/german-all.mjs: is a name German? Three sources:
//   1. an umlaut or sharp s in the name,
//   2. a name part (camelCase, snake_case, kebab-case) listed in `words` of tools/german-words.json,
//   3. a suspicion pattern (German endings such as -ung, -keit, -heit, -lich, -schaft, sch inside a word): the part counts as suspect until
//      somebody adds it to tools/english-ok.json (English word) or to german-words.json (German word).
// A name listed in `german_names` is German as a whole although none of its parts is listed ("an" is the English article too).
// A name that is listed in `not_german` of german-words.json is never German (false hits of the word list).
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
/**
 * Read a JSON file of the tools folder.
 * @param {string} f file name
 * @returns {any}
 */
const read = (f) => JSON.parse(fs.readFileSync(path.join(ROOT, 'tools', f), 'utf8'));
const LISTS = read('german-words.json');
const WORDS = new Set(LISTS.words);
const NOT_GERMAN = new Set(LISTS.not_german);
const WHOLE_NAMES = new Set(LISTS.german_names);
const ENGLISH_OK = new Set(read('english-ok.json').words);
const MIN_SUSPECT = 5;
/** SNAKE_CASE names with a "pro" in the middle (MS_PER_DAY, SECONDS_PER_HOUR) have at least this many parts. */
const PER_MIN_PARTS = 3;
/** German word endings and letter groups that English words rarely have. */
const SUSPECT = /(?:ungen|ung|keit|heit|schaft|lich|liche|lichen|licher|ischen|ieren|ierung|tät|chen)$|(?:.sch|tsch|dsch|ßen|zeug)/;

/**
 * Split a name into lower case parts: camelCase, snake_case, kebab-case, dots, digits cut off.
 * @param {string} name identifier, class name, key
 * @returns {string[]}
 */
export function nameParts(name) {
  return name.replace(/([a-z0-9])([A-Z])/g, '$1_$2').replace(/([A-Z]+)([A-Z][a-z])/g, '$1_$2').split(/[_$.\-:/\s]+/).filter(Boolean)
    .map((p) => p.toLowerCase().replace(/\d+$/, '')).filter(Boolean);
}

/**
 * How is one name part German?
 * @param {string} part lower case name part
 * @returns {'' | 'word' | 'suspect'}
 */
function partKind(part) {
  if (/[äöüß]/.test(part) || WORDS.has(part)) return 'word';
  if (part.length >= MIN_SUSPECT && !ENGLISH_OK.has(part) && SUSPECT.test(part)) return 'suspect';
  return '';
}

/**
 * Is the name German? `word` = sure (umlaut or listed), `suspect` = pattern only, '' = not German.
 * @param {string} name identifier, class name, key
 * @returns {'' | 'word' | 'suspect'}
 */
export function germanKind(name) {
  if (NOT_GERMAN.has(name)) return '';
  if (WHOLE_NAMES.has(name)) return 'word';
  const parts = nameParts(name);
  if (parts.length >= PER_MIN_PARTS && parts.slice(1, -1).includes('pro') && !/[a-z]/.test(name.replace(/[^A-Za-z]/g, ''))) return 'word'; // MS_PER_DAY: "pro" = per
  const kinds = parts.map(partKind);
  return kinds.includes('word') ? 'word' : kinds.includes('suspect') ? 'suspect' : '';
}

/** Small set of German function words (german-words.json): two of them in a comment line make it a German comment (category K). */
const FUNCTION_WORDS = new Set(LISTS.function_words);
/** Function words without an English meaning: one of them is enough ("@returns {object} der Job"). */
const SINGLE_WORDS = new Set(LISTS.single_words);
/** Listed words that English comments use as well. */
const ENGLISH_TOO = new Set(LISTS.english_too);
/** Words of comment prose that the name check does not use. */
const COMMENT_WORDS = new Set(LISTS.comment_words);
/** Quoted text of a comment (quoted visible words and old names stay German). An apostrophe inside a word opens no quote. */
const QUOTED = /(?<![A-Za-zÄÖÜäöüß])(?:"[^"]{0,160}"|'[^']{0,160}'|`[^`]{0,160}`|„[^“”"]{0,160}[“”"]|‚[^‘’]{0,160}[‘’])(?![A-Za-zÄÖÜäöüß])/g;
/**
 * Code in prose: paths and folders, file names, snake_case, camelCase and lower case kebab-case names, `name:tag`, command line switches
 * and file extensions such as `.der`. A German compound noun with a hyphen ("Pforte-Dienst") is written with capitals and stays prose.
 */
const CODE_TOKEN = new RegExp([
  /[\w-]*(?:[_./\\:][\w-]+)+/, /[\w-]+[/\\](?!\w)/, /(?<![\w.])\.[a-z0-9]+\b/, /\b[a-z]+[A-Z]\w*/,
  /(?<![\w-])[a-z0-9]+(?:-[a-z0-9]+)+(?![\w-])/, /(?<![\w-])--?[A-Za-z][\w-]*/,
].map((re) => re.source).join('|'), 'g');
/** The certificate encoding, written in capitals. The German article is never written like that. */
const CERT_ENCODING = /\bDER\b/g;
/** The MIT license, not the German word "mit" written in capitals. */
const LICENSE_ACRONYM = /\bMIT\b(?=\s*(?:\)|licen[sc]e\b|$))|(?<=licen[sc]e:?\s)MIT\b/g;

/**
 * The prose of a comment line: without quoted text.
 * @param {string} line comment text
 * @returns {string}
 */
export function proseOf(line) {
  return line.replace(QUOTED, ' ');
}

/**
 * Is one word of a comment enough to call the line German?
 * @param {string} word lower case word
 * @returns {boolean}
 */
const germanAlone = (word) => SINGLE_WORDS.has(word) || COMMENT_WORDS.has(word) || (WORDS.has(word) && !ENGLISH_TOO.has(word) && !NOT_GERMAN.has(word));

/**
 * Is a comment line German? Umlaut, one unambiguous German word, or at least two German function words.
 * @param {string} line comment text
 * @returns {boolean}
 */
export function germanLine(line) {
  const prose = proseOf(line);
  if (/[äöüßÄÖÜ]/.test(prose)) return true;
  const words = prose.replace(CODE_TOKEN, ' ').replace(CERT_ENCODING, ' ').replace(LICENSE_ACRONYM, ' ').match(/(?<![\w])[A-Za-zÄÖÜäöüß]+(?![\w])/g) || [];
  const lower = words.map((w) => w.toLowerCase());
  return lower.some(germanAlone) || lower.filter((w) => FUNCTION_WORDS.has(w)).length >= 2;
}
