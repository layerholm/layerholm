// Create compartments right away (batch creation when printing labels): per label code a storage location as a sub-location of the chosen stock/shelf,
// plus the assignment label → storage location. Used by lib/labels/labels-routes.js (POST 'labels/anlegen').
import { LABEL_CODE_RE } from '../labels/compartment-label-inputs.js';
import { plural } from '../util/util.js';

/** create at most this many compartments at once */
const MAX_COMPARTMENT_CREATE = 200;

/**
 * Route "create compartments".
 * @param {import('../labels/labels-routes.js').LabelContext} ctx
 * @returns {{ createCompartmentLocations: (route: import('../labels/labels-routes.js').Route) => Promise<boolean> }}
 */
export function createCompartmentCreate(ctx) {
  const { db, HttpError, send, readBody, transaction, logEvent } = ctx;
  /**
   * Create one compartment per code under the stock and assign the label; already assigned labels stay.
   * @param {string} stock name of the stock/shelf
   * @param {number} parentId id of the stock/shelf
   * @param {string[]} codes compartment codes
   * @returns {{ created: { code: string, location: string }[], existing: { code: string, location: string }[] }}
   */
  function create(stock, parentId, codes) {
    /** @type {{ code: string, location: string }[]} */
    const fresh = [];
    /** @type {{ code: string, location: string }[]} */
    const present = [];
    transaction(() => {
      const mapped = db.prepare('SELECT location FROM label_map WHERE code = ?'), find = db.prepare('SELECT id FROM locations WHERE namekey(name) = namekey(?)');
      const insert = db.prepare('INSERT INTO locations (name, parent_id, parent_slots, sort) VALUES (?, ?, 1, ?)');
      const assign = db.prepare('INSERT INTO label_map (code, location) VALUES (?, ?) ON CONFLICT(code) DO UPDATE SET location = excluded.location');
      codes.forEach((code, k) => {
        const old = mapped.get(code);
        if (old) { present.push({ code, location: old.location }); return; }
        const name = `${stock} Fach ${code}`;
        if (!find.get(name)) insert.run(name, parentId, k);
        assign.run(code, name);
        fresh.push({ code, location: name });
      });
    });
    return { created: fresh, existing: present };
  }
  /**
   * Create compartments right away: POST 'labels/anlegen' { stock, codes: ['1-01', …] } creates per code a storage location "<stock> Fach <code>"
   * as a sub-location of "stock" (occupies 1 place there) and assigns the label. Existing locations and assignments stay
   * unchanged (nothing is overwritten); the response says what is new and what was already there.
   * @param {import('../labels/labels-routes.js').Route} route
   * @returns {Promise<boolean>}
   */
  async function createCompartmentLocations({ req, res }) {
    const body = await readBody(req);
    const stock = String(body.stock || '').trim();
    const parent = db.prepare('SELECT id FROM locations WHERE name = ?').get(stock);
    if (!parent) throw new HttpError(400, 'Lager/Regal nicht gefunden');
    const codes = [...new Set((Array.isArray(body.codes) ? body.codes : []).map((/** @type {unknown} */ c) => String(c).trim().toUpperCase()).filter(Boolean))];
    if (!codes.length) throw new HttpError(400, 'Keine Fächer angegeben');
    if (codes.length > MAX_COMPARTMENT_CREATE) throw new HttpError(400, `Höchstens ${MAX_COMPARTMENT_CREATE} Fächer auf einmal`);
    const bad = codes.find((c) => !LABEL_CODE_RE.test(c));
    if (bad) throw new HttpError(400, `„${bad}“: nur Buchstaben, Ziffern und -, höchstens 8 Zeichen`);
    const { created: fresh, existing: present } = create(stock, parent.id, codes);
    if (fresh.length) logEvent('info', 'Etiketten',
      `${fresh.length} ${plural(fresh.length, 'Fach', 'Fächer')} in „${stock}“ angelegt: ${fresh[0].code}${fresh.length > 1 ? ` bis ${fresh[fresh.length - 1].code}` : ''}`);
    return send(res, 200, { created: fresh, existing: present }), true;
  }

  return { createCompartmentLocations };
}