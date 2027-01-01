// QR lid: printed lids for the spool hub with a running number (1 … 900 normal, from 901 heat resistant for the
// dryer). The QR code leads to /R/<no>, the number belongs to the spool the lid currently sits on.
// Here: print new lids (assign numbers), reprint, state of the numbers, look up, assign, delete.
import { capParts } from './lid-geometry.js';
import { model3mf } from './model-3mf.js';
import { settingSet } from '../core/setting-save.js';
import { qrLink } from '../util/qr-link.js';

/** More QR lids do not fit on one print plate */
const MAX_CAPS_PER_PLATE = 16;
/** A range "12-200" in a reprint yields at most this many numbers */
const MAX_REPRINT_RANGE = 100;
// Deleting printed lids: limits so the server cannot be kept busy with huge ranges
// ("1-1000,1001-2000,…")
const MAX_DELETE_TOKENS = 200;
const MAX_DELETE_RANGE_END = 2000;
const MAX_DELETE_NUMBERS = 500;
/** at most this many numbers appear in the file name of a reprint */
const MAX_REPRINT_NAME = 60;

/** One piece of a reprint entry: "12" → [12], "13-15" → [13, 14, 15] (at most MAX_REPRINT_RANGE numbers). @param {string} token @returns {number[]} */
function expandReprintToken(token) {
  const range = token.match(/^(\d+)\s*-\s*(\d+)$/);
  if (!range) return [Number(token)];
  const out = [];
  for (let i = Number(range[1]); i <= Number(range[2]) && out.length < MAX_REPRINT_RANGE; i++) out.push(i);
  return out;
}

/** "12,13-15" → [12, 13, 14, 15] (unique, ascending, positive integers only). @param {unknown} raw @returns {number[]} */
function parseReprintNumbers(raw) {
  const numbers = String(raw).split(/[\s,;]+/).flatMap(expandReprintToken).filter((x) => Number.isInteger(x) && x > 0);
  return [...new Set(numbers)].sort((x, y) => x - y);
}

/**
 * Take over one piece of a delete entry: single number or range (at most four digits), printed ones only.
 * @param {string} token
 * @param {(no: number) => boolean} printed
 * @param {Set<number>} out
 * @returns {void}
 */
function addDeleteToken(token, printed, out) {
  const range = token.match(/^(\d{1,4})\s*-\s*(\d{1,4})$/);
  if (!range) {
    if (/^\d{1,4}$/.test(token) && printed(Number(token))) out.add(Number(token));
    return;
  }
  const end = Math.min(+range[2], MAX_DELETE_RANGE_END);
  for (let i = Math.max(1, +range[1]); i <= end && out.size < MAX_DELETE_NUMBERS; i++) if (printed(i)) out.add(i);
}

/**
 * QR lids and routes caps/… as well as labels/"deckel.3mf".
 * @param {import('../labels/labels-routes.js').LabelContext} ctx
 * @returns {{ capLabels: (route: import('../labels/labels-routes.js').Route) => boolean,
 *   handleCaps: (route: import('../labels/labels-routes.js').Route) => Promise<boolean> }}
 */
export function createLid(ctx) {
  const { db, HttpError, send, readBody, transaction, getRow, getSettings, logEvent, qrBase, spoolLabel, capLast, capHeatLast, assignCap, capHole: capGet,
    HEAT0, HOT_DRY_DEFAULT, send3mf } = ctx;
  /** Write a setting (JSON). @param {string} key @param {any} value @returns {void} */
  const setKey = (key, value) => {
    settingSet(db, key, value);
  };
  const hotDryMaterials = () => String(getSettings().hot_dry_materials || HOT_DRY_DEFAULT);

  /** Deleted lid numbers (not assigned again and not shown as free). @returns {Set<number>} */
  function capVoidSet() {
    const stored = getSettings().cap_void;
    try { return new Set((Array.isArray(stored) ? stored : JSON.parse(stored || '[]')).map(Number)); } catch { return new Set(); }
  }

  /**
   * Numbers to delete: printed ones only (1 … last, 901 … last heat resistant), at most MAX_DELETE_NUMBERS.
   * @param {string|Array<string|number>} value
   * @returns {number[]}
   */
  function parseDeleteNumbers(value) {
    const last = capLast(), heatLast = capHeatLast(), out = new Set();
    const printed = (n) => (n >= 1 && n <= last) || (n > HEAT0 && n <= heatLast);
    const tokens = (Array.isArray(value) ? value : String(value || '').split(/[\s,;]+/)).slice(0, MAX_DELETE_TOKENS);
    for (const token of tokens) {
      addDeleteToken(String(token), printed, out);
      if (out.size >= MAX_DELETE_NUMBERS) break;
    }
    return [...out].sort((x, y) => x - y);
  }

  /**
   * What is lost on deleting? Per number: the spool the lid sits on and how many empty spools had it.
   * @param {number[]} numbers
   * @returns {object[]}
   */
  function capDeleteInfo(numbers) {
    return numbers.map((no) => {
      const onSpool = db.prepare("SELECT * FROM spools WHERE cap_no = ? AND status <> 'empty'").get(no);
      const history = db.prepare("SELECT COUNT(*) AS n FROM spools WHERE cap_no = ? AND status = 'empty'").get(no).n;
      return { no, spool: onSpool ? spoolLabel(onSpool) : null, spool_id: onSpool ? onSpool.id : null, history };
    });
  }

  /**
   * 3MF with QR lids for the given numbers.
   * @param {number[]} numbers
   * @param {string} base base address of the QR codes
   * @param {URL} url ?nfc=1, hub hole
   * @returns {Buffer}
   */
  function capFile(numbers, base, url) {
    const nfc = url.searchParams.get('nfc') === '1';
    const caps = numbers.map((no) => ({ name: `Deckel ${no}`, parts: capParts({ url: qrLink(base, 'R', no), text: String(no), nfc, hole: capGet(url) }) }));
    return model3mf(caps, { title: 'QR-Deckel' });
  }

  /**
   * Reprint specific numbers without assigning new ones: /api/labels/deckel.3mf?nos=12,13,14.
   * @param {import('../labels/labels-routes.js').Route} route
   * @returns {boolean}
   */
  function reprintCaps({ req, res, url }) {
    const last = capLast();
    const numbers = parseReprintNumbers(url.searchParams.get('nos'));
    if (!numbers.length) throw new HttpError(400, 'Nummern zum Nachdrucken angeben');
    if (numbers.length > MAX_CAPS_PER_PLATE) throw new HttpError(400, `Höchstens ${MAX_CAPS_PER_PLATE} Deckel pro Druckplatte`);
    const heatLast = capHeatLast();
    const tooNew = numbers.filter((x) => (x > HEAT0 ? x > heatLast : x > last));
    if (tooNew.length) {
      const known = `bisher bis ${last}${heatLast > HEAT0 ? `, hitzefest bis ${heatLast}` : ''}`;
      throw new HttpError(400, `Nummer ${tooNew.join(', ')} gibt es noch nicht (${known}). Nimm für neue Deckel „Neue Deckel“`);
    }
    const file = capFile(numbers, qrBase(req), url);
    return send3mf(res, `QR-Deckel-Nachdruck-${numbers.join('-').slice(0, MAX_REPRINT_NAME)}.3mf`, file);
  }

  /**
   * Assign the next numbers (normal or heat resistant), remember them and assign the first ones to the given spools.
   * @param {number} count
   * @param {boolean} heat
   * @param {number[]} assign spools
   * @returns {number[]}
   */
  function reserveCapNumbers(count, heat, assign) {
    const last = heat ? capHeatLast() : capLast();
    if (!heat && last + count > HEAT0) throw new HttpError(400, `Normale Deckel gehen nur bis ${HEAT0}`);
    const numbers = Array.from({ length: count }, (_, i) => last + 1 + i);
    setKey(heat ? 'cap_heat_last_no' : 'cap_last_no', numbers[numbers.length - 1]);
    assign.forEach((spoolId, i) => { if (getRow('spools', spoolId)) assignCap(numbers[i], spoolId); });
    return numbers;
  }

  /**
   * Print new lids: /api/labels/deckel.3mf?count=4&assign=12,15 → numbers running on, the first ones right to the
   * named spools.
   * @param {import('../labels/labels-routes.js').Route} route
   * @returns {boolean}
   */
  function printNewCaps({ req, res, url }) {
    const assign = [...new Set(String(url.searchParams.get('assign') || '').split(',').map(Number).filter((x) => Number.isInteger(x) && x > 0))];
    const count = Math.max(assign.length, Math.floor(Number(url.searchParams.get('count')) || 0));
    if (count < 1) throw new HttpError(400, 'Anzahl der Deckel angeben');
    if (count > MAX_CAPS_PER_PLATE) throw new HttpError(400, `Höchstens ${MAX_CAPS_PER_PLATE} Deckel pro Druckplatte`);
    // address as the phone reaches the app (upper case = smaller QR code)
    const base = qrBase(req);
    const heat = url.searchParams.get('heat') === '1';
    const numbers = transaction(() => reserveCapNumbers(count, heat, assign));
    const fileName = `QR-Deckel-${numbers[0]}${numbers.length > 1 ? `-${numbers[numbers.length - 1]}` : ''}.3mf`;
    return send3mf(res, fileName, capFile(numbers, base, url));
  }

  /** labels/deckel.3mf: reprint with ?nos=, otherwise new lids. @param {import('../labels/labels-routes.js').Route} route @returns {boolean} */
  const capLabels = (route) => (route.url.searchParams.get('nos') ? reprintCaps(route) : printNewCaps(route));

  /**
   * State of the lid numbers for the dialog: all numbers with the spool the lid currently sits on.
   * @param {import('../labels/labels-routes.js').Route} route
   * @returns {boolean}
   */
  function capsInfo({ res }) {
    const last = capLast(), heatLast = capHeatLast();
    const onSpool = new Map(db.prepare("SELECT * FROM spools WHERE cap_no IS NOT NULL AND status <> 'empty'").all().map((s) => [s.cap_no, s]));
    const voids = capVoidSet();
    const normalNos = Array.from({ length: last }, (_, i) => i + 1);
    const heatNos = Array.from({ length: heatLast - HEAT0 }, (_, i) => HEAT0 + 1 + i);
    const allNos = [...normalNos, ...heatNos].filter((n) => !voids.has(n)); // leave out deleted numbers
    const free = allNos.filter((n) => !onSpool.has(n));
    const caps = allNos.map((no) => {
      const s = onSpool.get(no);
      return { no, heat: no > HEAT0, spool: s ? spoolLabel(s) : null, color_hex: s ? s.color_hex : null, more_colors: s ? s.more_colors : null, color: s ? s.color : null };
    });
    return send(res, 200, { last, heat_last: heatLast, heat0: HEAT0, used: onSpool.size, free, caps, hot_dry_materials: hotDryMaterials() }), true;
  }

  /**
   * Look up a lid: the current spool (not empty) or the last spool it sat on.
   * @param {import('../labels/labels-routes.js').Route} route
   * @returns {boolean}
   */
  function lookupCap({ res, numericId: no }) {
    const rows = db.prepare('SELECT * FROM spools WHERE cap_no = ? ORDER BY (status = \'empty\'), id DESC').all(no);
    const active = rows.find((s) => s.status !== 'empty') || null;
    // printed: as with caps/info, the setting or the highest number in the database
    const printed = no > HEAT0 ? no <= capHeatLast() : no <= capLast();
    return send(res, 200, { no, heat: no > HEAT0, spool: active, last: active ? null : rows[0] || null, printed, hot_dry_materials: hotDryMaterials() }), true;
  }

  /**
   * Delete printed lids (e.g. a misprint): deleted numbers sit on no spool any more; if they are the highest,
   * the next plate counts again from there. Numbers in the middle stay noted as "deleted" (they no longer show up
   * as free and are not assigned again).
   * @param {number[]} numbers
   * @returns {void}
   */
  function removeCapNumbers(numbers) {
    const clear = db.prepare('UPDATE spools SET cap_no = NULL WHERE cap_no = ?');
    for (const no of numbers) clear.run(no);
    const voids = capVoidSet();
    numbers.forEach((n) => voids.add(n));
    // take the counter back as long as the highest number is deleted
    let last = capLast();
    while (last > 0 && voids.has(last)) { voids.delete(last); last--; }
    setKey('cap_last_no', last);
    let heatLast = capHeatLast();
    while (heatLast > HEAT0 && voids.has(heatLast)) { voids.delete(heatLast); heatLast--; }
    setKey('cap_heat_last_no', heatLast);
    setKey('cap_void', [...voids].sort((x, y) => x - y));
  }

  /**
   * POST caps/delete { nos }: first "what is lost?" (caps/delete-info), then delete.
   * @param {import('../labels/labels-routes.js').Route} route
   * @returns {Promise<boolean>}
   */
  async function deleteCaps({ req, res }) {
    const body = await readBody(req);
    const numbers = parseDeleteNumbers(body.nos);
    if (!numbers.length) throw new HttpError(400, 'Deckelnummern angeben, z. B. 12-16');
    const info = capDeleteInfo(numbers);
    transaction(() => removeCapNumbers(numbers));
    const takenFrom = info.filter((x) => x.spool).map((x) => x.spool);
    logEvent('info', 'Deckel', `Deckel gelöscht: ${numbers.join(', ')}${takenFrom.length ? ` (abgenommen von ${takenFrom.join('; ')})` : ''}`);
    return send(res, 200, { ok: true, deleted: numbers, last: capLast(), heat_last: capHeatLast() }), true;
  }

  /**
   * POST caps/<nr>/assign { spool_id }: assign the lid to a spool (null = take it off).
   * @param {import('../labels/labels-routes.js').Route} route
   * @returns {Promise<boolean>}
   */
  async function assignCapToSpool({ req, res, numericId: no }) {
    const body = await readBody(req);
    const spoolId = body.spool_id === null ? null : Number(body.spool_id);
    if (spoolId !== null && !getRow('spools', spoolId)) throw new HttpError(404, 'Rolle nicht gefunden');
    transaction(() => assignCap(no, spoolId));
    return send(res, 200, { ok: true, spool: spoolId ? getRow('spools', spoolId) : null }), true;
  }

  /** Routes caps/…: info, <nr>, delete-info, delete, <nr>/assign. @param {import('../labels/labels-routes.js').Route} route @returns {Promise<boolean>} */
  async function handleCaps(route) {
    const { action, sub, method, numericId, url, res } = route;
    if (action === 'info' && method === 'GET') return capsInfo(route);
    if (numericId && !sub && method === 'GET') return lookupCap(route);
    if (action === 'delete-info' && method === 'GET') return send(res, 200, capDeleteInfo(parseDeleteNumbers(url.searchParams.get('nos')))), true;
    if (action === 'delete' && method === 'POST') return deleteCaps(route);
    if (numericId && sub === 'assign' && method === 'POST') return assignCapToSpool(route);
    return false;
  }

  return { capLabels, handleCaps };
}
