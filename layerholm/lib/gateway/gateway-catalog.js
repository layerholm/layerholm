// Gateway M8, catalog editor (E12, function "guest_gateway_catalog"): the workshop changes the questions, answers and weighting of the material advice in the
// settings. The catalog is stored in the app as the setting "gateway_catalog", has a version (raised by 1 on every save) and goes to the gateway with the command
// catalog_set; the gateway checks it again with the same function (shared/material-choice.js). The wish remembers the version it was advised with.
// Without a custom catalog the default applies (version 1). Entry: readCatalog, catalogForGateway, createGatewayCatalog.
import { CATALOG_LIMITS, CATALOG_DEFAULT, CatalogError, STANDARD_KINDS, catalogCheck, chooseMaterial } from '../../shared/material-choice.js';
import { offerOutStock } from './gateway-wish-form.js';
import { settingSet } from '../core/setting-save.js';
import { catalogIn, catalogOut, limitsOut, previewOut } from './gateway-names.js';

const KEY = 'gateway_catalog';

/**
 * Stored catalog of the app; if it is missing or unusable, the default applies.
 * @param {import('../core/types.js').Db} db
 * @returns {{ catalog: typeof CATALOG_DEFAULT, custom: boolean }}
 */
export function readCatalog(db) {
  const z = db.prepare('SELECT value FROM settings WHERE key = ?').get(KEY);
  if (!z) return { catalog: CATALOG_DEFAULT, custom: false };
  try { return { catalog: catalogCheck(JSON.parse(String(z.value))), custom: true }; } catch { // damaged row: the default applies (and goes to the gateway that way)
    return { catalog: CATALOG_DEFAULT, custom: false };
  }
}

/**
 * Catalog the app sends to the gateway (the stored one or the default).
 * @param {import('../core/types.js').Db} db
 * @returns {typeof CATALOG_DEFAULT}
 */
export const catalogForGateway = (db) => readCatalog(db).catalog;

/**
 * Check the editor's catalog and save it with the next version.
 * @param {import('../core/types.js').Db} db
 * @param {any} raw catalog from the editor (the version is ignored)
 * @returns {typeof CATALOG_DEFAULT}
 * @throws {CatalogError} on an invalid catalog or a full version counter
 */
export function saveCatalog(db, raw) {
  const nextVersion = readCatalog(db).catalog.version + 1;
  if (nextVersion > CATALOG_LIMITS.version) throw new CatalogError('Die Versionszahl des Katalogs ist aufgebraucht.');
  const catalog = catalogCheck({ ...(raw && typeof raw === 'object' ? raw : {}), version: nextVersion });
  settingSet(db, KEY, catalog);
  return catalog;
}

/**
 * Routes of the editor under /api/gateway/catalog (admin only, humans only): read, save, reset, try out.
 * @param {{ db: import('../core/types.js').Db, HttpError: import('../core/types.js').HttpErrorClass, send: Function, readBody: Function, featOn: (k: string) => boolean }} deps
 * @returns {{ handle: (req: any, res: any, parts: string[]) => Promise<boolean> }}
 */
export function createGatewayCatalog({ db, HttpError, send, readBody, featOn }) {
  /** Catalog errors as 400, everything else stays. @param {unknown} e @returns {unknown} */
  const reject = (e) => (e instanceof CatalogError ? new HttpError(400, e.message) : e);
  /** Catalog and limits for the editor. */
  const view = () => {
    const stored = readCatalog(db);
    return { catalog: catalogOut(stored.catalog), custom: stored.custom, limits: limitsOut(CATALOG_LIMITS), default: catalogOut(CATALOG_DEFAULT), kinds: STANDARD_KINDS };
  };
  /** Trial: what would the advice suggest for these answers? @param {any} b @returns {object} */
  function preview(b) {
    try {
      const k = b && b.catalog ? catalogCheck({ ...catalogIn(b.catalog), version: 1 }) : readCatalog(db).catalog;
      return previewOut(chooseMaterial(k, b && b.answers ? b.answers : {}, offerOutStock(db, featOn('lent')).materials));
    } catch (e) { throw reject(e); }
  }
  /** One request; false if the route does not belong here. */
  async function handle(/** @type {any} */ req, /** @type {any} */ res, /** @type {string[]} */ parts) {
    if (parts[1] !== 'catalog') return false;
    if (!featOn('guest_gateway_catalog')) throw new HttpError(404, 'Der Katalog-Editor ist unter Einstellungen › Funktionen ausgeschaltet');
    const m = req.method;
    if (parts[2] === 'preview' && m === 'POST') { send(res, 200, preview(await readBody(req))); return true; }
    if (parts[2]) return false;
    if (m === 'GET') { send(res, 200, view()); return true; }
    try {
      if (m === 'PUT') saveCatalog(db, catalogIn((await readBody(req)).catalog));
      else if (m === 'DELETE') saveCatalog(db, CATALOG_DEFAULT);
      else return false;
    } catch (e) { throw reject(e); }
    send(res, 200, view());
    return true;
  }
  return { handle };
}
