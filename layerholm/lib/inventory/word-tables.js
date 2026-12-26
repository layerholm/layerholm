// German words of the filament search and the price search, read from search-words-de.tsv and shop-words.tsv (same folder).
import { readWordTable, listRows } from '../util/word-table.js';

const searchTable = readWordTable(new URL('./search-words-de.tsv', import.meta.url));
const shopTable = readWordTable(new URL('./shop-words.tsv', import.meta.url));

/**
 * Translations of a list of the search words table.
 * @param {string} list name of the list
 * @returns {Record<string, string[]>} German word -> English words
 */
const translations = (list) => Object.fromEntries(listRows(searchTable, list).map(([word, english]) => [word, english.split(',')]));

/** German search words -> English names in the filament database. @type {Record<string, string[]>} */
export const DE_SEARCH_WORDS = translations('search');
/** German colour words -> English (the search words plus an own list). @type {Record<string, string[]>} */
export const DE_COLOR_WORDS = { ...DE_SEARCH_WORDS, ...translations('color') };

/** Host name parts of sites that are no shops (price comparisons, forums, marketplaces, videos). @type {string[]} */
export const SKIP_HOST_NAMES = listRows(shopTable, 'skip-host').map(([name]) => name);
/** Groups of words that mean the same colour. @type {string[][]} */
export const COLORS = listRows(shopTable, 'color-group').map(([words]) => words.split(','));
/** Words that mean a different product when only one page has them. @type {string[]} */
export const VARIANTS = listRows(shopTable, 'variant').map(([word]) => word);
