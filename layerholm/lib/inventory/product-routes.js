// Stock of finished products (feature `product_stock`, page #products):
//   GET    products                        { products } with variants and numbers (lib/inventory/product-stock.js)
//   POST   products                        new product { name, note, model_id, auto_file, variants, parts }
//   PUT    products/<id>                   change it; variants and parts that are not named stay
//   DELETE products/<id>                   into the trash with variants, parts, bookings and assignments
//   POST   products/<id>/preview           { parts: [{ id, per_product }] } -> stock before and after a change of "pieces per product"
//   GET    products/<id>/moves             bookings (without note and project for `Nur ansehen`)
//   POST   products/<id>/moves             new booking
//   PUT    products/moves/<id>             change a booking
//   DELETE products/moves/<id>             delete a booking
//   POST   products/moves/<id>/handover    a reservation becomes a sale
//   DELETE products/variants/<id>          into the trash
//   DELETE products/parts/<id>             only without prints and bookings
//   POST   products/<id>/transfer          pieces from one storage location to another (lib/inventory/product-transfer.js)
//   POST   products/count                  count of a product store: differences become corrections
//   …      products/markets…               market sales (lib/inventory/market.js)
//   GET    products/project/<id>           bookings for a project (nothing for `Nur ansehen`)
//   GET    products/pick?file=<name>&plate=<n> products to choose from, with the rows of the last print of this file and plate as a suggestion
//   GET    products/print/<id>             what a print counts for (lib/inventory/product-assign.js)
//   PUT    products/print/<id>             { rows: [{ variant_id, product_part_id, qty, good }] } replaces the rows of the print
import { productStock } from './product-stock.js';
import { variantCosts } from './product-costs.js';
import { projectStock } from './project-stock.js';
import { createProductEdit } from './product-edit.js';
import { createProductMoves } from './product-moves.js';
import { createProductAssign } from './product-assign.js';
import { createProductTransfer } from './product-transfer.js';
import { createProductInvoice } from './product-invoice.js';
import { createMarket } from './market.js';
import { variantPlaces } from './product-places.js';
import { productInput, whole } from './product-input.js';
import { restricted } from '../core/view-visibility.js';

/** The suggestion for the form of a new print, from the file and plate in the address. @param {ReturnType<typeof createProductAssign>} assign @param {string} url */
function pickFor(assign, url) {
  const query = new URL(url, 'http://localhost').searchParams;
  return assign.forFile(query.get('file') || '', Number(query.get('plate')) || null);
}

/** These routes only answer while the feature is on (lib/core/features.js). */
const ROUTE_ON = Object.freeze({ ui: { features: { product_stock: true } } });

const OK = 200;
const CREATED = 201;
/** Path parts of products/variants/<id> and products/parts/<id>. */
const CHILD_PARTS = 3;

/** Products that a print with a file belongs to: only they can count this file every time. */
const WITH_FILE_SQL = `SELECT DISTINCT v.product_id FROM print_products pp JOIN product_variants v ON v.id = pp.variant_id
  JOIN prints p ON p.id = pp.print_id WHERE p.file_name <> ''`;

/** A product as `Nur ansehen` sees it: no note. @param {Record<string, any>} p @returns {Record<string, any>} */
const productForView = ({ note: _note, ...p }) => p;

/**
 * Routes of the finished products.
 * @param {{ db: import('../core/types.js').Db, HttpError: import('../core/types.js').HttpErrorClass, send: import('../core/types.js').SendFn,
 *   readBody: (req: any) => Promise<any>, transaction: (fn: () => any) => any, trash: { put: Function }, today: () => string,
 *   getSettings: () => Record<string, any> }} deps
 */
export function createProducts({ db, HttpError, send, readBody, transaction, trash, today, getSettings }) {
  const market = createMarket({ db, transaction, send, readBody, trash, today, getSettings });
  const edit = createProductEdit({ db, transaction, trash });
  const moves = createProductMoves({ db, today });
  const assign = createProductAssign({ db, transaction, HttpError });
  const places = createProductTransfer({ db, transaction, today });
  const invoices = createProductInvoice({ db, transaction, HttpError, moves });

  /** products/invoice/<project> and products/returns/<invoice>: ask and answer. @param {any} req @param {any} res @param {string[]} parts */
  async function invoiceRoute(req, res, parts) {
    const id = Number(parts[2]), issued = parts[1] === 'invoice';
    if (req.method === 'GET') return reply(res, issued ? invoices.offer(id) : invoices.returns(id));
    if (req.method !== 'POST') return false;
    return reply(res, issued ? invoices.take(id, await readBody(req)) : invoices.giveBack(id));
  }

  /** The product list for the reader. @param {Parameters<typeof restricted>[0]} me @returns {{ products: Record<string, any>[] }} */
  const overview = (me) => {
    const images = new Set(db.prepare('SELECT id FROM models WHERE thumb = 1').all().map((m) => m.id));
    const costs = variantCosts(db), stock = productStock(db), where = variantPlaces(db, stock);
    /** @type {(v: Record<string, any>) => Record<string, any>} */
    const full = (v) => ({ ...v, ...costs.get(v.id), ...where.get(v.id) });
    const filed = new Set(db.prepare(WITH_FILE_SQL).all().map((r) => r.product_id));
    const products = stock.map((p) => ({ ...p, has_image: images.has(p.model_id), has_file: filed.has(p.id), variants: p.variants.map(full) }));
    return { products: restricted(me) ? products.map(productForView) : products };
  };

  /** What a project took and what that costs; nothing for "view only". @param {number} id @param {Parameters<typeof restricted>[0]} me @returns {object} */
  const taken = (id, me) => ({ moves: moves.ofProject(id, me), stock: (!restricted(me) && projectStock(db, ROUTE_ON).get(id)) || null });

  /** Stock before and after other "pieces per product". @param {number} productId @param {Record<string, any>} body @returns {object} */
  function preview(productId, body) {
    const perPart = new Map((Array.isArray(body.parts) ? body.parts : [])
      .map((p) => [Number(p?.id), whole(p?.per_product, 'Stück je Produkt', 1) ?? 1]));
    /** @type {(p: Record<string, any>[]) => Record<string, any>[]} */
    const variantsOf = (p) => p.find((x) => x.id === productId)?.variants || [];
    const after = variantsOf(productStock(db, perPart));
    return { variants: variantsOf(productStock(db)).map((v, i) => ({ id: v.id, name: v.name, stored: v.stored, stored_after: after[i].stored,
      free: v.free, free_after: after[i].free })) };
  }

  /** Answer with 200 (or another status) and report the request as handled. @param {any} res @param {object} data @param {number} [status] @returns {true} */
  const reply = (res, data, status = OK) => { send(res, status, data); return true; };

  /** DELETE products/<kind>/<id> (variant or part). @param {any} res @param {string} kind @param {number} id @returns {boolean} */
  function removeChild(res, kind, id) {
    if (kind === 'variants') return reply(res, { ok: true, trash_id: edit.removeVariant(id) });
    edit.removePart(id);
    return reply(res, { ok: true });
  }

  /** products/moves/<id>[/handover]. @param {any} req @param {any} res @param {string[]} parts @returns {Promise<boolean>} */
  async function moveRoute(req, res, parts) {
    const [, , rawId, action] = parts, id = Number(rawId), method = req.method;
    if (method === 'DELETE' && !action) { moves.remove(id); return reply(res, { ok: true }); }
    if (method === 'POST' && action === 'handover') { moves.handOver(id); return reply(res, { ok: true }); }
    if (method !== 'PUT' || action) return false;
    moves.change(id, await readBody(req));
    return reply(res, { ok: true });
  }

  /** products/pick and products/print/<id>. @param {any} req @param {any} res @param {string[]} parts @returns {Promise<boolean>} */
  async function assignRoute(req, res, parts) {
    const [, first, id] = parts, method = req.method;
    if (first === 'pick') return method === 'GET' && reply(res, pickFor(assign, req.url));
    if (method === 'GET') return reply(res, assign.forPrint(Number(id)));
    if (method !== 'PUT') return false;
    assign.set(Number(id), (await readBody(req))?.rows);
    return reply(res, { ok: true });
  }

  /** products/<id>[/moves|/preview]. @param {any} req @param {any} res @param {string[]} parts @returns {Promise<boolean>} */
  async function productRoute(req, res, parts) {
    const id = Number(parts[1]), action = parts[2], method = req.method;
    if (action === 'moves' && method === 'GET') return reply(res, { moves: moves.list(id, req.me) });
    if (action === 'moves' && method === 'POST') return reply(res, { id: moves.add(id, await readBody(req)) }, CREATED);
    if (action === 'preview' && method === 'POST') return reply(res, preview(id, await readBody(req)));
    if (action === 'transfer' && method === 'POST') { places.transfer(id, await readBody(req)); return reply(res, { ok: true }, CREATED); }
    if (action) return false;
    if (method === 'DELETE') return reply(res, { ok: true, trash_id: edit.removeProduct(id) });
    if (method !== 'PUT') return false;
    edit.update(id, productInput(await readBody(req)));
    return reply(res, { ok: true });
  }

  /**
   * /api/products/…
   * @param {any} req
   * @param {any} res
   * @param {string[]} parts path parts after /api/
   * @returns {Promise<boolean>} true if answered
   */
  async function handle(req, res, parts) {
    const [, first] = parts;
    if (!first && req.method === 'GET') return reply(res, overview(req.me));
    if (!first && req.method === 'POST') return reply(res, { id: edit.create(productInput(await readBody(req))) }, CREATED);
    if (first === 'markets') return market.handle(req, res, parts);
    if (first === 'moves') return moveRoute(req, res, parts);
    if (first === 'count' && req.method === 'POST') return reply(res, places.count(await readBody(req)));
    if (first === 'project' && req.method === 'GET') return reply(res, taken(Number(parts[2]), req.me));
    if (first === 'pick' || first === 'print') return assignRoute(req, res, parts);
    if (first === 'invoice' || first === 'returns') return invoiceRoute(req, res, parts);
    if ((first === 'variants' || first === 'parts') && req.method === 'DELETE' && parts.length === CHILD_PARTS) return removeChild(res, first, Number(parts[2]));
    return Number(first) > 0 ? productRoute(req, res, parts) : false;
  }

  return { handle };
}
