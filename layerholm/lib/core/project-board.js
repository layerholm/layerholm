// Board for selected projects only (feature `board_selection`): column projects.show_board, 1 = is on the board, 0 = not,
// empty (NULL) = not decided: then the preset of the usage type applies (on for `Ich verkaufe`, otherwise off). This way projects
// created by other paths (capture print, import) also follow the preset, without those paths having to know anything. Projects from print wishes
// get a 1 on creation. On the first start with the column (owner decision 03.12.): wish projects on, all others undecided
// (so off for the usage types for personal use and for friends and acquaintances, for the selling type the board stays as it was).
// If the feature is off, the board ignores the column and shows all projects as before.
import { isOn, usageKindOut } from './features.js';

/**
 * Create the column show_board; only the first time set the projects of the print wishes to `an`.
 * If the table projects (test with a partial database) or wishes is missing, nothing happens, or only the column is created.
 * @param {import('./types.js').Db} db
 * @returns {void}
 */
export function boardColumnCreate(db) {
  /** Column names of a table (empty if it does not exist). @param {string} table @returns {string[]} */
  const columns = (table) => db.prepare(`PRAGMA table_info(${table})`).all().map((c) => c.name);
  const projects = columns('projects');
  if (!projects.length || projects.includes('show_board')) return;
  db.exec('ALTER TABLE projects ADD COLUMN show_board INTEGER');
  if (columns('wishes').includes('project_id')) db.exec('UPDATE projects SET show_board = 1 WHERE id IN (SELECT project_id FROM wishes WHERE project_id IS NOT NULL)');
}

/**
 * Is a project on the board? (value of the column + preset of the usage type)
 * @param {number|null|undefined} value column show_board
 * @param {Record<string, any>|null|undefined} settings all settings
 * @returns {boolean}
 */
export const onBoard = (value, settings) => (value === null || value === undefined ? usageKindOut(settings) === 'selling' : !!value);

/**
 * Filter for the board: condition for the rows from projects (all if the feature is switched off).
 * @param {Record<string, any>|null|undefined} settings all settings
 * @returns {(project: { show_board?: number|null }) => boolean}
 */
export const boardFilter = (settings) => (isOn(settings, 'board_selection') ? (p) => onBoard(p.show_board, settings) : () => true);
