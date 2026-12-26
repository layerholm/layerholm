// A small map that lives in one row of the settings table, for answers and holds that must survive a restart.
// Every read goes to the database (no cache), so a restored backup is seen at once.
import { settingSet } from './setting-save.js';
import { jsonOr } from '../util/util.js';

/**
 * Map stored as JSON in the settings row `name`. Values are plain JSON; after changing a value, call set() again.
 * @param {import('./types.js').Db} db
 * @param {string} name settings key
 * @returns {{ get: (key: string) => any, set: (key: string, value: any) => void, delete: (key: string) => void, entries: () => Array<[string, any]> }}
 */
export function storedMap(db, name) {
  /** The whole map as it is stored. @returns {Record<string, any>} */
  const read = () => jsonOr(db.prepare('SELECT value FROM settings WHERE key = ?').get(name)?.value, {});
  /** Store only what differs. @param {(all: Record<string, any>) => void} change @returns {void} */
  function write(change) {
    const all = read(), before = JSON.stringify(all);
    change(all);
    if (JSON.stringify(all) !== before) settingSet(db, name, all);
  }
  return {
    get: (key) => read()[key],
    set: (key, value) => write((all) => { all[key] = value; }),
    delete: (key) => write((all) => { delete all[key]; }),
    entries: () => Object.entries(read()),
  };
}
