// Routes of the generic CRUD (/api/<table> from TABLES): list, create, change, delete (trash), plus
// trash, bulk change of rolls and shop groups.
import { withSpool } from './trashed-spool.js';
import fs from 'node:fs';
import { HttpError, mustExist } from '../http/http-error.js';
import { refuseGuestDate } from '../guests/guest-wish-lock.js';
import { TABLES } from './tables.js';
import { spoolForView, onlyView, trashForView } from '../core/view-visibility.js';
import { trashPhotoRows } from './trash.js';
import { takeSlipRows } from '../billing/job-slip-tables.js';
import { takeReservationRows } from '../inventory/product-tables.js';
import { detachExpenses } from '../inventory/accessory-moves.js';
import { multicolorText } from '../core/terms.js';
import { plural } from '../util/util.js';
import { partStockReturn } from '../inventory/small-part-list.js';
import { createSpoolWrites } from '../inventory/spool-undo.js';
import { locationOrderRoute } from '../inventory/location-order.js';
import { detachOwnKind } from '../inventory/own-kinds.js';
import { recostAround } from '../inventory/product-costs.js';
/** Old values of query parameters (lib/http/legacy/query-values.json) */
const QUERY_VALUES = /** @type {{ fields: Record<string, string> }} */ (JSON.parse(fs.readFileSync(new URL('../http/legacy/query-values.json', import.meta.url), 'utf8')));

/** @typedef {import('../core/types.js').DbRow} DbRow Record as SQLite returns it */
/** @typedef {import('../core/types.js').AppRequest} AppRequest Request with the signed-in user */
/** @typedef {import('node:http').ServerResponse & { staticPage?: boolean }} AppResponse Response */
/** @typedef {keyof typeof import('./tables.js').TABLES} TableName One of the tables in TABLES */

// Selection lists need all projects, but only these fields (GET projects?fields=pick); after years with over
// a thousand projects, calculation, invoice and note fields would otherwise be the largest part of the response
const PROJECT_PICK_FIELDS = 'id, name, closed, margin_pct';

/**
 * Printer row for the browser: without the access code (only code_set), for non-admins also without the camera address (only kamera_set).
 * @param {DbRow} row Record
 * @param {boolean} admin User is an admin
 * @param {boolean} [withoutAddress] Also without IP address and serial number (role `Nur ansehen` (view only), API key)
 * @returns {DbRow}
 */
function stripPrinter(row, admin, withoutAddress = false) {
  const { code, camera_url: cameraUrl, ...rest } = row;
  if (withoutAddress) for (const field of ['ip', 'serial', 'ip_before', 'ip_found']) delete rest[field];
  return { ...rest, code_set: !!code, ...(admin ? { camera_url: cameraUrl } : { camera_set: !!cameraUrl }) };
}

/** Notice text with the current name of the multi-color unit. @returns {string} */
const spoolsFirstOut = () => 'Zuerst alle Rollen ' + multicolorText('aus dieser Mehrfarb-Einheit') + ' nehmen';

/**
 * The prints of a deleted project stay and count as without project; the trash remembers them.
 * @param {import('../core/types.js').Db} db
 * @param {number} id project
 * @returns {{ table: string, col: string, id: number, value: number }[]} what the trash has to attach again
 */
function detachProjectPrints(db, id) {
  const prints = db.prepare('SELECT id FROM prints WHERE project_id = ?').all(id).map((p) => Number(p.id));
  const free = db.prepare('UPDATE prints SET project_id = NULL WHERE id = ?');
  // pieces already taken from the stock count anew, as with a print moved by hand
  for (const print of prints) recostAround(db, print, () => { free.run(print); });
  return prints.map((print) => ({ table: 'prints', col: 'project_id', id: print, value: id }));
}

/**
 * What must be let go of before a record is deleted.
 * @param {{ db: import('../core/types.js').Db, fetchCore: () => any }} deps
 * @param {string} resource table
 * @param {Record<string, any>} row record
 * @returns {{ table: string, col: string, id: number, value: number, list?: boolean }[]} what the trash has to attach again
 */
function detachBeforeDelete({ db, fetchCore }, resource, row) {
  // the spool a sample is wound on goes back first; the trash keeps on_reel = 0, so restoring takes it again
  if (resource === 'spools') fetchCore().reelGiveBack(row);
  if (resource === 'expenses') { detachExpenses(db, [row]); partStockReturn(db, row); }
  if (resource === 'own_kinds') return detachOwnKind(db, Number(row.id));
  if (resource === 'projects') return detachProjectPrints(db, Number(row.id));
  if (resource !== 'locations') return [];
  // child storage locations become loose; when restoring, the trash attaches them again
  const relink = db.prepare('SELECT id FROM locations WHERE parent_id = ?').all(row.id).map((c) => ({ table: 'locations', col: 'parent_id', id: c.id, value: row.id }));
  db.prepare('UPDATE locations SET parent_id = NULL WHERE parent_id = ?').run(row.id);
  return relink;
}

/**
 * The email address of a customer is set and changed by the admin only: receipts go to stored addresses, so a role that
 * could store any address could mail anyone from the company (audit sec13, finding 2). An unchanged address is dropped,
 * so the rest of the customer can still be saved.
 * @param {any} old Previous row (null when creating)
 * @param {Object<string, any>} fresh Changed fields
 * @returns {Object<string, any>} fields without the email address
 * @throws {HttpError} 403
 */
function checkEmailByAdmin(old, fresh) {
  if (!Object.hasOwn(fresh, 'email')) return fresh;
  const { email, ...others } = fresh;
  if (String(email ?? '').trim() !== String(old?.email ?? '').trim()) {
    throw new HttpError(403, 'Die E-Mail-Adresse von Kunden trägt nur ein Admin ein oder ändert sie. Lass das Feld, wie es ist, oder bitte einen Admin darum');
  }
  return others;
}
/**
 * Routes of the generic CRUD, the trash, the bulk change and the shop groups.
 * @param {object} deps Dependencies from server.js
 * @param {ReturnType<typeof import('./trash.js').createTrash>} deps.trash Trash
 * @param {import('../core/types.js').SendFn} deps.send Send a JSON response (lib/http/http-answer.js send)
 * @param {import('../core/types.js').ReadBodyFn} deps.readBody Read the request body as JSON (lib/http/http-answer.js readBody)
 * @param {ReturnType<typeof import('./tables.js').createTablesAccess>['transaction']} deps.transaction from createTablesAccess
 * @param {ReturnType<typeof import('./tables-rules.js').createTablesChange>['updateRecord']} deps.updateRecord from createTablesChange
 * @param {import('../core/types.js').Db} deps.db Database
 * @param {ReturnType<typeof import('./tables.js').createTablesAccess>['getRow']} deps.getRow from createTablesAccess
 * @param {ReturnType<typeof import('./tables-rules.js').createTablesChange>['stripProjectForViewer']} deps.stripProjectForViewer from createTablesChange
 * @param {ReturnType<typeof import('./tables-rules.js').createTablesCreate>['createRecord']} deps.createRecord from createTablesCreate
 * @param {any} deps.fetchCore Returns the core (call only on requests)
 */

export function createTablesRoutes({ trash, send, readBody, transaction, updateRecord, db, getRow, stripProjectForViewer, createRecord, fetchCore }) {
  const MAX_BULK_SPOOLS = 1000;
  // Trash entries with customer and business data are not seen by the role `Nur ansehen` (view only)
  const VIEWER_HIDDEN_TRASH_KINDS = ['customers', 'projects'];
  const { saveRow, handleSpoolUndo } = createSpoolWrites({ db, send, readBody, transaction, updateRecord, getRow, fetchCore });
  /**
   * Trash: list, restore, delete permanently.
   * @param {AppRequest} req Request
   * @param {AppResponse} res Response
   * @param {string[]} parts Path parts after /api/
   * @returns {boolean} true if the request was answered
   */
  function handleTrash(req, res, parts) {
    const [, idStr, action] = parts;
    const method = req.method, trashId = Number(idStr);
    if (method === 'GET' && !idStr) {
      const entries = trash.list();
      send(res, 200, onlyView(req.me) ? entries.filter((t) => !VIEWER_HIDDEN_TRASH_KINDS.includes(t.kind)).map(trashForView) : entries);
      return true;
    }
    if (method === 'DELETE' && idStr === 'all') { send(res, 200, trash.remove('all')); return true; }
    if (!Number.isInteger(trashId)) throw new HttpError(400, 'Ungültige ID');
    if (method === 'POST' && action === 'restore') {
      const restored = trash.restore(trashId);
      fetchCore().syncReels(); restored.spools.forEach((n) => transaction(() => withSpool(db, n, () => fetchCore().onSpoolEmptiedAgain(n)))); // spools again
      send(res, 200, restored);
      return true;
    }
    if (method === 'DELETE') { send(res, 200, trash.remove(trashId)); return true; }
    return false;
  }

  /**
   * Bulk action in the warehouse: change many rolls in one transaction (all or nothing, instead of one request per roll).
   * @param {AppRequest} req Request with { items: [{ id, body }] }
   * @param {AppResponse} res Response
   * @returns {Promise<void>}
   * @throws {HttpError} 400 on a missing/too long list or an invalid entry
   */
  async function handleSpoolBulk(req, res) {
    const items = (await readBody(req)).items;
    if (!Array.isArray(items) || !items.length || items.length > MAX_BULK_SPOOLS) throw new HttpError(400, 'Liste der Rollen fehlt (höchstens 1000)');
    const updated = transaction(() => items.map((item) => {
      const spoolId = Number(item && item.id);
      if (!Number.isSafeInteger(spoolId) || spoolId <= 0 || !item.body || typeof item.body !== 'object') throw new HttpError(400, 'Ungültiger Eintrag');
      return saveRow('spools', spoolId, item.body);
    }));
    send(res, 200, updated);
  }

  /**
   * Reject a deletion that is never possible or only after preparation.
   * @param {string} resource First path part
   * @param {string} method HTTP method
   * @param {number|null} id Record ID
   * @returns {void}
   * @throws {HttpError} 400 for printers and AMS with rolls
   */
  function rejectBlockedDeletes(resource, method, id) {
    if (resource === 'ams_units' && method === 'DELETE' && id) {
      if (db.prepare("SELECT 1 FROM spools WHERE ams_unit_id = ? AND status <> 'empty'").get(id)) throw new HttpError(400, spoolsFirstOut());
    }
    if (resource === 'printers' && method === 'DELETE') throw new HttpError(400, 'Drucker können nicht gelöscht werden, nur deaktiviert');
  }

  /**
   * Delete a project folder: parts stay loose on the list, with ?items=1 they go to the trash too.
   * @param {number} id Project folder
   * @param {boolean} withItems true = delete the parts too
   * @returns {number} Trash ID
   * @throws {HttpError} 404 if the folder does not exist
   */
  function deleteShopGroup(id, withItems) {
    const row = mustExist(getRow('shop_groups', id), 'Nicht gefunden');
    const items = db.prepare('SELECT * FROM shopping WHERE group_id = ?').all(id);
    return transaction(() => {
      let trashId;
      if (withItems) {
        trashId = trash.put('shop_groups', `${row.name} (${items.length} ${plural(items.length, 'Teil', 'Teile')})`, { shop_groups: [row], shopping: items });
        db.prepare('DELETE FROM shopping WHERE group_id = ?').run(id);
      } else {
        trashId = trash.putRow('shop_groups', row, { relink: items.map((i) => ({ table: 'shopping', col: 'group_id', id: i.id, value: id })) });
        db.prepare('UPDATE shopping SET group_id = NULL WHERE group_id = ?').run(id);
      }
      db.prepare('DELETE FROM shop_groups WHERE id = ?').run(id);
      return trashId;
    });
  }

  /**
   * Project folder: move (shopping/wish list) and delete.
   * @param {AppRequest} req Request
   * @param {AppResponse} res Response
   * @param {string[]} parts Path parts after /api/
   * @param {URL} url Address (search part items=1)
   * @param {number} id Project folder
   * @returns {Promise<boolean>} true if the request was answered
   */
  async function handleShopGroup(req, res, parts, url, id) {
    // move the whole project folder to the shopping or wish list
    if (parts[2] === 'move' && req.method === 'POST') {
      if (!getRow('shop_groups', id)) throw new HttpError(404, 'Nicht gefunden');
      const body = await readBody(req);
      const moved = db.prepare('UPDATE shopping SET wish = ? WHERE group_id = ?').run(body.wish ? 1 : 0, id).changes;
      send(res, 200, { ok: true, moved: Number(moved) });
      return true;
    }
    if (req.method !== 'DELETE') return false;
    const trash_id = deleteShopGroup(id, url.searchParams.get('items') === '1');
    send(res, 200, { ok: true, trash_id });
    return true;
  }

  /**
   * Printer: the access code stays in the container, the address of the extra camera (often with credentials in the query) is seen only by
   * an admin; `Nur ansehen` (view only): projects without customer, prices and invoice data.
   * @param {string} resource Table
   * @param {AppRequest} req Request (role of the user)
   * @returns {(row: DbRow) => DbRow} Removes what must not go out
   */
  function recordStripper(resource, req) {
    const viewer = onlyView(req.me), admin = !!(req.me && req.me.role === 'admin');
    // Address and serial number in the home network: not for `Nur ansehen` (view only) and API keys (audit run 9, A9b-05, like printer/discover)
    const withoutAddress = viewer || !!(req.me && req.me.api);
    return (row) => {
      if (resource === 'printers' && row) return stripPrinter(row, admin, withoutAddress);
      if (resource === 'projects' && row && viewer) return stripProjectForViewer(row);
      if (resource === 'spools' && row && viewer) return /** @type {DbRow} */ (spoolForView(row));
      return row;
    };
  }

  /**
   * Invoices must be preserved: do not delete a project with an invoice or customers with invoices.
   * @param {string} resource Table
   * @param {number} id Record ID
   * @param {DbRow} row Record
   * @returns {void}
   * @throws {HttpError} 409 if there is an invoice for it
   */
  function rejectDeleteWithInvoices(resource, id, row) {
    /**
     * First invoice that points to the record via this column.
     * @param {string} col Column in invoices (project_id, customer_id)
     * @returns {DbRow|null}
     */
    const invoiceOf = (col) => {
      try {
        return db.prepare(`SELECT no FROM invoices WHERE ${col} = ? LIMIT 1`).get(id);
      } catch {
        return null; // the invoices table only exists once the invoice feature has run; if it is missing, there is no invoice
      }
    };
    if (resource === 'projects') {
      const invoice = (row.invoice_no && { no: row.invoice_no }) || invoiceOf('project_id');
      if (invoice) throw new HttpError(409, `Zu diesem Projekt gibt es die Rechnung ${invoice.no}. Löschen kannst du es nicht, abschließen schon.`);
    }
    if (resource === 'customers') {
      const invoice = invoiceOf('customer_id') || db.prepare('SELECT invoice_no AS no FROM projects WHERE customer_id = ? AND invoice_no IS NOT NULL LIMIT 1').get(id);
      if (invoice) throw new HttpError(409, `Für diesen Kunden gibt es Rechnungen (z. B. ${invoice.no}). Er kann nicht gelöscht werden.`);
    }
  }

  /**
   * Put a record in the trash (bought shopping-list entries, ?bought=1, not) and delete it.
   * @param {TableName} resource Table
   * @param {number} id Record ID
   * @param {URL} url Address (search part bought=1)
   * @returns {number|null} Trash ID (null = not in the trash)
   * @throws {HttpError} 404 if the record does not exist; 409 for invoices
   */
  function deleteTableRow(resource, id, url) {
    const row = mustExist(getRow(resource, id), 'Nicht gefunden');
    rejectDeleteWithInvoices(resource, id, row);
    const keepInTrash = !(resource === 'shopping' && url.searchParams.get('bought') === '1');
    return transaction(() => {
      const relink = detachBeforeDelete({ db, fetchCore }, resource, row);
      const attached = { ...trashPhotoRows(db, resource, [id]), ...takeSlipRows(db, resource, id), ...takeReservationRows(db, resource, id) };
      const trashId = keepInTrash ? trash.put(resource, trash.label(resource, row), { [resource]: [row], ...attached }, { relink }) : null;
      db.prepare(`DELETE FROM ${resource} WHERE id = ?`).run(id);
      return trashId;
    });
  }

  /**
   * Whole list of a table. Rolls with ?ams=1 only those in the AMS (the workshop tablet asks every 10 s, not the
   * whole warehouse each time), projects with ?fields=pick only the fields for selection lists; otherwise all columns.
   * @param {TableName} resource Table
   * @param {URL} url Address
   * @returns {DbRow[]}
   */
  function listTableRows(resource, url) {
    const sp = url.searchParams;
    if (resource === 'spools' && sp.get('ams') === '1') {
      return db.prepare("SELECT * FROM spools WHERE ams_unit_id IS NOT NULL AND status <> 'empty' ORDER BY ams_unit_id, ams_slot").all();
    }
    const fields = sp.get('fields') ?? '', cols = resource === 'projects' && (QUERY_VALUES.fields[fields] ?? fields) === 'pick' ? PROJECT_PICK_FIELDS : '*';
    return db.prepare(`SELECT ${cols} FROM ${resource} ORDER BY ${TABLES[resource].order}`).all();
  }

  /**
   * Remove fields from the body that only the admin may set: the customer type (controls the reminder fees) and the email
   * address. Other roles create customers with the default `privat` (private) without an address and leave both unchanged.
   * @param {any} resource
   * @param {any} req
   * @param {any} body
   * @param {any} [id] When changing: customer (name and address of non-private customers only by admin, checkCompaniesAddress)
   * @returns {Object<string, any>} body without locked fields
   */
  function onlyAdminFields(resource, req, body, id = null) {
    if (resource !== 'customers' || (req.me && req.me.role === 'admin') || !body || typeof body !== 'object') return body;
    const { customer_type: customerKind, ...rest } = body, old = id ? getRow(resource, id) : null;
    if (id) checkCompaniesAddress(old, rest);
    return checkEmailByAdmin(old, rest);
  }
  /** Name and address of a customer; for a company, association or authority only the admin changes it */
  const ADDRESS_FIELDS = ['name', 'contact_person', 'street', 'zip', 'city', 'country', 'address', 'vat_id', 'buyer_ref'];
  /**
   * A non-admin changes the name or address of a customer who is not `privat` (private)? Then reject, otherwise a company could be rewritten into a
   * private person while the customer type (reminder fees) stays `Firma` (company) (attacker run 29.11., N2).
   * @param {any} old Previous row
   * @param {Object<string, any>} fresh Changed fields
   * @returns {void}
   * @throws {HttpError} 403
   */
  function checkCompaniesAddress(old, fresh) {
    if (!old || (old.customer_type || 'private') === 'private') return;
    const text = (/** @type {unknown} */ v) => String(v ?? '').trim();
    if (ADDRESS_FIELDS.some((f) => Object.hasOwn(fresh, f) && text(fresh[f]) !== text(old[f]))) {
      throw new HttpError(403, 'Name und Anschrift von Firmen-, Vereins- und Behördenkunden ändert nur der Admin');
    }
  }

  /**
   * General table route for TABLES: list, single row, create, change, delete (trash).
   * @param {AppRequest} req Request
   * @param {AppResponse} res Response
   * @param {TableName} resource Table
   * @param {number|null} id Record ID (null = whole list or create)
   * @param {URL} url Address (search parts ams=1, fields=pick, bought=1)
   * @returns {Promise<boolean>} true if the request was answered
   */
  async function handleTable(req, res, resource, id, url) {
    const method = req.method;
    const strip = recordStripper(resource, req);
    if (method === 'GET' && !id) { send(res, 200, listTableRows(resource, url).map(strip)); return true; }
    if (method === 'GET' && id) {
      const row = mustExist(getRow(resource, id), 'Nicht gefunden');
      send(res, 200, strip(row));
      return true;
    }
    if (method === 'POST' && !id) { send(res, 201, strip(createRecord(resource, onlyAdminFields(resource, req, await readBody(req))))); return true; }
    if ((method === 'PUT' || method === 'PATCH') && id) {
      send(res, 200, strip(saveRow(resource, id, onlyAdminFields(resource, req, refuseGuestDate(db, req.me, [resource, id], await readBody(req)), id))));
      return true;
    }
    if (method === 'DELETE' && id) { send(res, 200, { ok: true, trash_id: deleteTableRow(resource, id, url) }); return true; }
    return false;
  }

  return { handleTrash, handleSpoolBulk, handleSpoolUndo, handleLocationOrder: locationOrderRoute({ db, transaction, send, readBody }), rejectBlockedDeletes, handleShopGroup,
    handleTable };
}
