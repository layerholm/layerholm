// Word parts of Home Assistant entity IDs, read from ha-words.tsv (same folder).
import { readWordTable, listRows } from '../util/word-table.js';

const table = readWordTable(new URL('./ha-words.tsv', import.meta.url));
/** @param {string} list name of the list @returns {string[]} the words in file order */
const words = (list) => listRows(table, list).map(([word]) => word);

/** End of an ID that only names the measured quantity. */
export const HA_MEASURE_WORDS = new RegExp(`_(${words('measure').join('|')})$`);
/** Sensors that count a day, week, month or year (resets itself, never a total counter). */
export const HA_PERIOD_WORDS = new RegExp(`(^|_)(${words('period').join('|')})(_|$)`);
/** Words that only mean "outlet" or "switch". */
export const HA_PLUG_WORDS = new Set(words('plug'));
/** Name of an energy sensor that looks like a total counter. */
export const HA_TOTAL_NAME_RE = new RegExp(`(^|_)(${words('total').join('|')})(_|$)`);
