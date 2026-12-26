// Database › stored page names (package 4, NAMES_VERSION 16): the own tab bar (setting tab_bars: { "<user ID>": ["lager", …] }) and the own start page
// (setting start_pages: { "<user ID>": "lager" }) hold page names. Going forward they become the English names (lib/core/legacy/routes.json), the way back
// writes the German ones again. Only these words change; user IDs, the order and every other byte of the value stay. Unreadable text is left alone.
import { ROUTE_RENAMES, ROUTE_OLD } from '../core/route-names.js';

/** Setting key → how its JSON holds the page names: a list per account or one name per account */
const ROUTE_SETTINGS = Object.freeze({ tab_bars: 'list', start_pages: 'name' });

/**
 * One page name moved.
 * @param {unknown} word stored value
 * @param {Record<string, string>} table old → new (or new → old on the way back)
 * @returns {unknown} the moved name, anything else as it is
 */
const moved = (word, table) => (typeof word === 'string' && Object.hasOwn(table, word) ? table[word] : word);

/**
 * The JSON text of a setting with its page names moved, null when nothing changes.
 * @param {string} text stored JSON text
 * @param {'list'|'name'} shape list of names per account or one name per account
 * @param {boolean} back the way back: new → old
 * @returns {string|null}
 */
export function routeSettingMoved(text, shape, back) {
  let doc;
  try { doc = JSON.parse(String(text)); } catch { return null; /* unreadable: left alone */ }
  if (!doc || typeof doc !== 'object' || Array.isArray(doc)) return null;
  const table = back ? ROUTE_OLD : ROUTE_RENAMES;
  let changed = false;
  for (const [id, value] of Object.entries(doc)) {
    const now = shape === 'list' && Array.isArray(value) ? value.map((w) => moved(w, table)) : shape === 'name' ? moved(value, table) : value;
    if (JSON.stringify(now) !== JSON.stringify(value)) { doc[id] = now; changed = true; }
  }
  return changed ? JSON.stringify(doc) : null;
}

/**
 * The setting rows whose page names move.
 * @param {import('../core/types.js').Db} db
 * @param {boolean} back the way back: new → old
 * @returns {Array<{ key: string, text: string }>} setting key and the new JSON text
 */
function routeSettingsChanged(db, back) {
  const out = [];
  for (const [key, shape] of Object.entries(ROUTE_SETTINGS)) {
    const row = /** @type {{ value: string }|undefined} */ (db.prepare('SELECT value FROM settings WHERE key = ?').get(key));
    const text = row ? routeSettingMoved(row.value, /** @type {'list'|'name'} */ (shape), back) : null;
    if (text !== null) out.push({ key, text });
  }
  return out;
}

/**
 * The page names in the settings tab_bars and start_pages.
 * @param {import('../core/types.js').Db} db
 * @param {boolean} back the way back: new → old
 * @returns {{ needed: () => boolean, run: () => number }}
 */
export function routeSettingsPart(db, back) {
  return {
    needed: () => routeSettingsChanged(db, back).length > 0,
    /** Write the moved names. @returns {number} number of settings changed */
    run: () => {
      const rows = routeSettingsChanged(db, back);
      for (const { key, text } of rows) db.prepare('UPDATE settings SET value = ? WHERE key = ?').run(text, key);
      return rows.length;
    },
  };
}
