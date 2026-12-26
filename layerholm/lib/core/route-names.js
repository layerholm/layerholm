// Page names (the part after # in an address, such as "stock" or "order-mail"): the one table old German name -> new English name.
// The data is lib/core/legacy/routes.json. Printed QR codes and bookmarks carry the old names for good, so the server reads BOTH spellings
// (own tab bar, start page, features[].routes) and stores and answers the new one. The way back (names-rollback, --values-back) writes the old
// names again where a previous version reads them (settings tab_bars and start_pages).
import fs from 'node:fs';
import { legacyUseNote } from './legacy-use.js';

/** Page name old -> new (data: lib/core/legacy/routes.json) */
export const ROUTE_RENAMES = Object.freeze(JSON.parse(fs.readFileSync(new URL('./legacy/routes.json', import.meta.url), 'utf8')).routes);

/** Page name new -> old */
export const ROUTE_OLD = Object.freeze(Object.fromEntries(Object.entries(ROUTE_RENAMES).map(([old, now]) => [now, old])));

/**
 * New name for an old one; anything else stays.
 * @param {string} name old or new page name
 * @returns {string}
 */
export function routeNew(name) {
  return Object.hasOwn(ROUTE_RENAMES, name) ? /** @type {Record<string, string>} */ (ROUTE_RENAMES)[name] : name;
}

/**
 * New name for a page name that arrives in a request; the use of an old name is counted for 'Mehr › Status › Alte Namen'.
 * @param {string} name page name as sent
 * @param {string} where what carried it (for the counter)
 * @returns {string} the new name
 */
export function routeFromRequest(name, where) {
  if (Object.hasOwn(ROUTE_RENAMES, name)) legacyUseNote('api_path', `${where} ${name}`, routeNew(name));
  return routeNew(name);
}
