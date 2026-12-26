// Reading of the small word tables (.tsv files next to the code) that hold German words the app recognises in what users type.
// A line is tab separated: the first column names the list, the other columns are the values. Empty lines and lines that start with # are ignored.
import fs from 'node:fs';

/**
 * Read a word table.
 * @param {URL} url location of the .tsv file
 * @returns {string[][]} rows, each with the list name first
 */
export function readWordTable(url) {
  return fs.readFileSync(url, 'utf8').split(/\r?\n/).filter((line) => line.trim() && !line.startsWith('#')).map((line) => line.split('\t').map((part) => part.trim()));
}

/**
 * The values of one list in file order.
 * @param {string[][]} table rows of readWordTable
 * @param {string} list name of the list
 * @returns {string[][]} the rows of this list without the list name
 */
export const listRows = (table, list) => table.filter((row) => row[0] === list).map((row) => row.slice(1));
