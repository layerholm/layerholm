// Recognised order (result of the shop parsers or the AI) → proposal for goods receipt.
// Assigns manufacturers, shops, types and colours to the entries that already exist, so that no duplicates
// with a different spelling arise, and remembers the user's corrections when booking (table ai_alias).
import { orderWithWords } from './ai-words.js';
import { currencyCode, currencyName, UNKNOWN_CURRENCY, isPlausibleDate, latestDocumentDate, groupThousands } from '../util/util.js';

/** Comparison key: lower case, umlauts spelled out, "+" = "plus", only letters and digits. @param {unknown} s @returns {string} */
const norm =(s) => String(s ?? '').toLowerCase().replace(/\+/g, 'plus').replace(/ä/g, 'ae').replace(/ö/g, 'oe').replace(/ü/g, 'ue')
  .replace(/ß/g, 'ss').replace(/[^a-z0-9]/g, '');
/** Split text into normalised words. @param {unknown} s @returns {string[]} */
const words = (s) => String(s ?? '').split(/[\s/,()-]+/).map(norm).filter(Boolean);

// What identifies an item as a hotend – and accessories that merely carry that name (silicone sock, nozzle cleaner …)
const HOTEND_RE = /hotend|hot end|düse|duese|nozzle|obxidian/i;
const NOT_HOTEND_RE = /sleeve|socke|sock|wiping|pad|reinig|clean|cutter|adapter|wischer|bürste|brush/i;
// Cost category from the item description; the first matching rule wins, otherwise the default category (accessories)
/** @type {Array<[string, RegExp]>} */
const CAT_RULES = [
  ['Druckplatten', /build\s?plate|druckplatte|druckbett|pyrogrip|cryogrip|pei/i],
  ['Werkzeug', /werkzeug|skalpell|entgrat|sander|schleif|sanding|zange|pinzette|cutter|messer|schraubendreher/i],
  ['Verbrauchsmaterial', /handschuh|isopropanol|alkohol|kleber|lac\b|3d-lac|grease|lube|fett|trockenmittel|kieselgel|silica|schwamm|spray|sprüh/i],
  ['Ersatzteile', /ersatz|replacement|ptfe|adapter|sleeve|wiping|encoder|schlauch|tube|lüfter|fan|heizblock|thermistor/i],
  ['Drucker', /\b(drucker|printer)\b|^bambu lab (h2[cds]|x1c?|p1[sp]|p2s|a1)\b/i],
];
// Filament almost always has 1.75 mm; only deviations are worth a note
const STANDARD_DIAMETER_MM = 1.75;
// The AI sometimes reads "1,75" as 175 – values from here on are too large by a factor of 100
const DIAMETER_TIMES_100_FROM = 100;
// Spool weight if the mail names none (the note "Gewicht unbekannt" asks for a check)
const DEFAULT_WEIGHT_G = 1000;
// Order numbers shorter than this are mostly word fragments and would find too much
const MIN_ORDER_NO_LENGTH = 4;
// Payment receipt and receipt of goods count as equal if the totals match within this tolerance (rounding)
const AMOUNT_TOLERANCE = 0.06;
// Deviation between the sum of the items and the order total from which a warning is given
const MIN_SHOWN_DIFF = 0.05;
// Mail types that the interface knows; everything else becomes "other"
const MAIL_TYPES = ['order_confirmation', 'shipping_confirmation', 'payment_receipt', 'other'];

/**
 * Look up existing master data: manufacturers, shops, types and colours of the app including learned assignments (ai_alias).
 * @param {{ db: import('../core/types.js').Db, round2: (n: number) => number }} ctx
 */
function createAiMasterData(ctx) {
  const { db, round2 } = ctx;

  /**
   * Values of a query with column "v", without empty ones.
   * @param {string} sql query
   * @param {...any} args Parameter
   * @returns {string[]}
   */
  const distinct = (sql, ...args) => db.prepare(sql).all(...args).map((r) => r.v).filter((v) => v !== null && v !== '');
  /**
   * Look up a learned assignment.
   * @param {string} kind kind (mfr, shop, sort, color, hotend, cat)
   * @param {string} src normalised value from the mail
   * @returns {string|null}
   */
  const alias = (kind, src) => {
    const r = db.prepare('SELECT dst FROM ai_alias WHERE kind = ? AND src = ?').get(kind, src);
    return r ? r.dst : null;
  };
  /**
   * Entry of the list with the same comparison key.
   * @param {unknown} value value searched for
   * @param {string[]} list existing values
   * @returns {string|null}
   */
  const byNorm = (value, list) => list.find((x) => norm(x) === norm(value)) || null;
  /**
   * Price as a German string for the form ('' = unknown).
   * @param {unknown} v amount
   * @returns {string}
   */
  const priceStr = (v) => (v === null || v === undefined || !Number.isFinite(Number(v)) ? '' : String(round2(Number(v))).replace('.', ','));

  /**
   * Assign the manufacturer from the mail to an existing one (learned, spelled the same, or start of the name).
   * @param {string} brand brand according to the mail
   * @returns {{ value: string, known: boolean }}
   */
  function matchManufacturer(brand) {
    if (!brand) return { value: '', known: false };
    const learned = alias('mfr', norm(brand));
    if (learned) return { value: learned, known: true };
    const list = distinct(`SELECT manufacturer AS v, COUNT(*) AS n FROM (SELECT manufacturer FROM spools UNION ALL SELECT manufacturer FROM hotends)
      GROUP BY namekey(manufacturer) ORDER BY n DESC`);
    const hit = byNorm(brand, list) || list.find((x) => norm(x).length > 3 && (norm(brand).startsWith(norm(x)) || norm(x).startsWith(norm(brand))));
    return hit ? { value: hit, known: true } : { value: brand, known: false };
  }

  /**
   * Assign the shop from the mail to an existing one; additions like "DE Store" or "GmbH" do not count.
   * @param {string} shop Shop laut Mail
   * @returns {string}
   */
  function matchShop(shop) {
    if (!shop) return '';
    const learned = alias('shop', norm(shop));
    if (learned) return learned;
    const list = distinct(`SELECT shop AS v, COUNT(*) AS n FROM (SELECT shop FROM purchases UNION ALL SELECT shop FROM spools UNION ALL SELECT shop FROM expenses)
      WHERE shop IS NOT NULL GROUP BY namekey(shop) ORDER BY n DESC`);
    const core = norm(shop.replace(/\b(DE|EU|Store|Shop|GmbH|Europe|Equipment|\.de|\.com)\b/gi, ''));
    return byNorm(shop, list) || (core.length > 3 && list.find((x) => norm(x).includes(core) || core.includes(norm(x)))) || shop;
  }

  /**
   * Name for a new type: the product name if it is short and contains the material, otherwise the material.
   * @param {string} name Produktname laut Mail
   * @param {string} material Material laut Mail
   * @returns {string}
   */
  function newSortName(name, material) {
    const productName = String(name || '').replace(/\bfilament\b/gi, '').replace(/\s+/g, ' ').trim();
    const realMaterial = material && material !== 'Sonstiges';
    if (realMaterial && productName && norm(productName).includes(norm(material)) && productName.split(/\s+/).length <= 4) return productName;
    return realMaterial ? material : productName || material || '';
  }

  /**
   * Assign the type (= material field of the app, e.g. "PETG Highspeed Matte"): the longest existing type
   * of this manufacturer whose words all occur in the product name.
   * @param {string} manufacturer assigned manufacturer
   * @param {string} name product name according to the mail
   * @param {string} material material according to the mail
   * @returns {{ value: string, known: boolean, key: string }} key = learning key
   */
  function matchSort(manufacturer, name, material) {
    const key = `${norm(manufacturer)}|${norm(name)}|${norm(material)}`;
    const learned = alias('sort', key);
    if (learned) return { value: learned, known: true, key };
    const text = norm(`${name || ''} ${material || ''}`);
    const list = distinct('SELECT DISTINCT material AS v FROM spools WHERE namekey(manufacturer) = namekey(?)', manufacturer || '');
    let best = null;
    for (const candidate of list) {
      const candidateWords = words(candidate);
      if (!candidateWords.length || !candidateWords.every((x) => text.includes(x))) continue;
      // more matching words beat everything; on a tie the longer name wins
      const score = candidateWords.length * 100 + norm(candidate).length;
      if (!best || score > best.score) best = { candidate, score };
    }
    if (best) return { value: best.candidate, known: true, key };
    const value = newSortName(name, material);
    const anyKnown = distinct('SELECT DISTINCT material AS v FROM spools').some((x) => norm(x) === norm(value));
    return { value, known: anyKnown && list.length > 0 ? list.some((x) => norm(x) === norm(value)) : false, key };
  }

  /**
   * Assign the colour (learned per manufacturer or generally, otherwise spelled the same, otherwise without bracketed addition).
   * @param {string} manufacturer assigned manufacturer
   * @param {string} color colour according to the mail
   * @returns {{ value: string, known: boolean, key: string|null }}
   */
  function matchColor(manufacturer, color) {
    if (!color) return { value: '', known: false, key: null };
    const key = `${norm(manufacturer)}|${norm(color)}`;
    const learned = alias('color', key) || alias('color', `|${norm(color)}`);
    if (learned) return { value: learned, known: true, key };
    const list = distinct('SELECT DISTINCT color AS v FROM spools WHERE color IS NOT NULL');
    const hit = byNorm(color, list);
    if (hit) return { value: hit, known: true, key };
    const cleaned = color.replace(/(?<!\s)\s*\([^()]*\)\s*/g, ' ').replace(/\s+/g, ' ').trim() || color;
    const cleanedHit = byNorm(cleaned, list);
    return { value: cleanedHit || cleaned, known: !!cleanedHit, key };
  }

  return { distinct, alias, byNorm, priceStr, matchManufacturer, matchShop, matchSort, matchColor };
}

/**
 * Convert recognised items into proposals for goods receipt (spool, hotend or other costs).
 * @param {ReturnType<typeof createAiMasterData>} masterData lookup in the existing master data
 */
function createAiPositions(masterData) {
  const { distinct, alias, byNorm, priceStr, matchManufacturer, matchSort, matchColor } = masterData;

  /**
   * Read nozzle material and flow from name and variant.
   * @param {string} text Name samt Variante
   * @returns {{ type: string, flow: string }}
   */
  function hotendProperties(text) {
    const flow = /high\s*flow|hohe[mrn]?\s*durchfluss/i.test(text) ? 'High Flow' : /standard\s*flow/i.test(text) ? 'Standard Flow' : '';
    const type = /hardened|gehärtet|gehaertet/i.test(text) ? 'Hardened Steel' : /stainless|edelstahl/i.test(text) ? 'Stainless Steel'
      : /tungsten|wolfram/i.test(text) ? 'Tungsten Carbide' : /obxidian/i.test(text) ? 'ObXiDian' : /brass|messing/i.test(text) ? 'Brass' : '';
    return { type, flow };
  }

  /**
   * Propose an item as a hotend; designation, type and flow written like existing hotends.
   * @param {Record<string, any>} item recognised item
   * @param {{ value: string }} manufacturer assigned manufacturer
   * @returns {object}
   */
  function hotendFrom(item, manufacturer) {
    const full = String(item.name || '');
    const variant = (/\(([^()]*)\)\s*$/.exec(full) || [])[1] || '';
    const base = full.replace(/(?<!\s)\s*\((left|right|links|rechts)\)/gi, '').replace(/(?<!\s)\s*\([^()]*\)\s*$/, '').trim() || full;
    const all = `${full} ${variant}`;
    const sizeMatch = /(\d[.,]\d{1,2})\s*mm/i.exec(all);
    const { type, flow } = hotendProperties(all);
    const names = distinct('SELECT DISTINCT name AS v FROM hotends');
    const name = alias('hotend', norm(base)) || byNorm(base, names) || (/obxidian/i.test(full) && names.find((n) => /obxidian/i.test(n))) || base;
    const hints = names.some((n) => norm(n) === norm(name)) ? [] : ['neue Hotend-Bezeichnung'];
    return {
      kind: 'hotend', manufacturer: manufacturer.value || '', name, size: sizeMatch ? sizeMatch[1].replace('.', ',') : '',
      nozzle_type: byNorm(type, distinct('SELECT DISTINCT nozzle_type AS v FROM hotends')) || type,
      flow: byNorm(flow, distinct('SELECT DISTINCT flow AS v FROM hotends')) || flow, qty: item.quantity || 1, price: priceStr(item.line_total),
      price_mode: 'total', location: '', ki: { src: { brand: item.brand || '', hotend: base }, mail: full, hints, assumed: [] },
    };
  }

  /**
   * Cost category of an item: learned, from the AI category or according to CAT_RULES.
   * @param {Record<string, any>} item recognised item
   * @param {string} desc designation
   * @returns {string}
   */
  function expenseCategory(item, desc) {
    const learned = alias('cat', norm(desc));
    let cat = learned || (item.category === 'other' ? 'Sonstiges' : item.category === 'spare_part' ? 'Ersatzteile' : null);
    if (!cat) cat = (CAT_RULES.find(([, re]) => re.test(desc)) || ['Zubehör'])[0];
    // insurance and the like are not spare parts, even if a word such as "Schutz" film resonates
    if (!learned && item.category === 'other' && /worry|versicherung|insurance|protection|schutz/i.test(desc)) cat = 'Sonstiges';
    return cat;
  }

  /**
   * Propose an item as other costs; the manufacturer is prepended if it is not already in the name.
   * @param {Record<string, any>} item recognised item
   * @param {{ value: string }} manufacturer assigned manufacturer
   * @returns {object}
   */
  function expenseFrom(item, manufacturer) {
    const desc = String(item.name || '').trim() || 'Position';
    const hints = [];
    if (item.line_total === 0) hints.push('kostenlos, ggf. löschen');
    const firstBrandWord = norm(String(item.brand || '').split(/\s+/)[0]);
    const hasBrand = !item.brand || [norm(manufacturer.value), norm(item.brand)].some((x) => x && norm(desc).includes(x))
      || (firstBrandWord.length >= 3 && norm(desc).startsWith(firstBrandWord));
    return {
      kind: 'expense', description: !hasBrand && item.category !== 'other' ? `${manufacturer.value} ${desc}` : desc,
      category: expenseCategory(item, desc), qty: item.quantity || 1, price: priceStr(item.line_total), price_mode: 'total',
      ki: { src: { brand: item.brand || '', desc }, mail: item.name || '', hints, assumed: [] },
    };
  }

  /**
   * Notes on a recognised filament item: what is new or missing.
   * @param {Record<string, any>} item recognised item
   * @param {{ value: string, known: boolean }} manufacturer assigned manufacturer
   * @param {{ known: boolean }} sort assigned type
   * @param {{ known: boolean }} color assigned colour
   * @returns {string[]}
   */
  function spoolHints(item, manufacturer, sort, color) {
    const hints = [];
    if (!manufacturer.known && manufacturer.value) hints.push('neuer Hersteller');
    if (!manufacturer.value) hints.push('Hersteller fehlt');
    if (!sort.known) hints.push('neue Sorte, prüfen');
    if (item.color && !color.known) hints.push('neue Farbe');
    if (!item.color) hints.push('Farbe fehlt');
    if (item.name_truncated) hints.push('Name in der Mail gekürzt');
    let diameter = Number(item.diameter_mm) || null;
    if (diameter && diameter >= DIAMETER_TIMES_100_FROM) diameter /= 100;
    if (diameter && Math.abs(diameter - STANDARD_DIAMETER_MM) > 0.01) hints.push(`Durchmesser ${String(diameter).replace('.', ',')} mm`);
    return hints;
  }

  /**
   * Propose an item as a filament spool.
   * @param {Record<string, any>} item recognised item
   * @param {{ value: string, known: boolean }} manufacturer assigned manufacturer
   * @returns {object}
   */
  function spoolFrom(item, manufacturer) {
    const sort = matchSort(manufacturer.value, item.name, item.material);
    const color = matchColor(manufacturer.value, item.color);
    // the diameter is not marked as "assumed", because the form does not show it at all
    const assumed = [...(item.assumed || [])].filter((x) => x !== 'diameter_mm');
    const hints = spoolHints(item, manufacturer, sort, color);
    if (item.weight_g == null) { hints.push('Gewicht unbekannt'); assumed.push('weight_g'); }
    return {
      kind: 'spool', manufacturer: manufacturer.value, material: sort.value, color: color.value, weight_g: item.weight_g || DEFAULT_WEIGHT_G,
      qty: item.quantity || 1, price: priceStr(item.line_total), price_mode: 'total', location: '',
      ki: { src: { brand: item.brand || '', sortKey: sort.key, colorKey: color.key }, mail: [item.name, item.color].filter(Boolean).join(' · '), hints, assumed },
    };
  }

  /**
   * Recognised item from the mail → item in goods receipt (spool, hotend or costs).
   * @param {Record<string, any>} item recognized item
   * @returns {object}
   */
  function mapItem(item) {
    const manufacturer = matchManufacturer(item.brand);
    if (item.category === 'filament') return spoolFrom(item, manufacturer);
    if (HOTEND_RE.test(item.name || '') && !NOT_HOTEND_RE.test(item.name || '')) return hotendFrom(item, manufacturer);
    return expenseFrom(item, manufacturer);
  }

  return { mapItem };
}

/** An amount of a foreign currency as the person reads it: "12,99 USD". @param {number} amount @param {string} currency @returns {string} */
const foreignText = (amount, currency) => `${groupThousands(amount.toFixed(2).replace('.', ','))} ${currency === UNKNOWN_CURRENCY ? 'in ' : ''}${currencyName(currency)}`;

/**
 * A line of an order in a foreign currency: its price stays empty, the amount from the mail is named as a hint (never taken over as euro).
 * @param {Record<string, any>} line line of the proposal
 * @param {unknown} amount line total as recognised
 * @param {string} currency
 * @returns {Record<string, any>}
 */
function foreignLine(line, amount, currency) {
  const hint = typeof amount === 'number' ? `Preis laut Mail: ${foreignText(amount, currency)}. In Euro eintragen` : `Preis in ${currencyName(currency)}. In Euro eintragen`;
  return { ...line, price: '', ki: { ...line.ki, hints: [...line.ki.hints, hint] } };
}

/** Day the mail names, if an order can carry it; otherwise empty (the form then takes today). @param {unknown} v @returns {string} */
const orderDay = (v) => (isPlausibleDate(v) && String(v) <= latestDocumentDate() ? String(v) : '');

/** Two shop names that are both known and not the same. @param {unknown} a @param {unknown} b @returns {boolean} */
const otherShop = (a, b) => !!norm(a) && !!norm(b) && norm(a) !== norm(b);

/**
 * Head of the proposal. Foreign currency: no shipping amount (it would land in a euro field).
 * @param {Record<string, any>} order
 * @param {{ shop: string, shipping: string }} values shop as assigned, shipping cost as text
 * @returns {Record<string, string>}
 */
const proposalHead = (order, { shop, shipping }) => ({ date: orderDay(order.order_date), shop, shipping, order_no: order.order_number || '', notes: '' });

/**
 * Assignment of recognised orders and learning from corrections.
 * @param {{ db: import('../core/types.js').Db, round2: (n: number) => number }} ctx
 * @returns {{ mapOrder: (order: Record<string, any>, noHeader?: boolean) => object, learn: (body: Record<string, any>, purchaseId: number) => void }}
 */
export function createAiMatching(ctx) {
  const { db, round2 } = ctx;
  const masterData = createAiMasterData(ctx);
  const { priceStr, matchShop } = masterData;
  const { mapItem } = createAiPositions(masterData);


  /**
   * Find an already booked receipt (or cost item) via the order number, so that nothing is booked twice.
   * @param {Record<string, any>} order recognized order
   * @returns {object|null}
   */
  function findBooked(order) {
    const no = String(order.order_number || '').trim();
    if (no.length < MIN_ORDER_NO_LENGTH) return null;
    const shop = matchShop(order.shop || '');
    // the same number of two different shops is not the same order
    const p = db.prepare(`SELECT id, date, shop FROM purchases WHERE order_no = ? OR instr(COALESCE(notes,''), ?) > 0 ORDER BY id DESC`).all(no, no)
      .find((row) => !otherShop(row.shop, shop));
    const e = p || db.prepare('SELECT purchase_id AS id, date, shop FROM expenses WHERE order_no = ?').all(no).find((row) => !otherShop(row.shop, shop));
    return e ? { ...e, how: 'Bestellnummer' } : null;
  }

  /**
   * Payment receipt without order number: find the matching receipt via amount and date (±10 days).
   * @param {Record<string, any>} order recognized order
   * @returns {object|null}
   */
  function findByAmount(order) {
    if (order.total == null) return null;
    const rows = db.prepare(`SELECT p.id, p.date, p.shop,
        COALESCE((SELECT SUM(price) FROM spools s WHERE s.purchase_id = p.id), 0)
        + COALESCE((SELECT SUM(price) FROM hotends h WHERE h.purchase_id = p.id), 0)
        + COALESCE((SELECT SUM(price) FROM expenses e WHERE e.purchase_id = p.id), 0)
        + CASE WHEN p.shipping_distributed = 1 THEN 0 ELSE p.shipping END AS total
      FROM purchases p WHERE p.date BETWEEN date(?, '-10 days') AND date(?, '+10 days')`).all(order.order_date || '0000-00-00', order.order_date || '9999-12-31');
    const hit = rows.find((r) => Math.abs(r.total - order.total) < AMOUNT_TOLERANCE);
    return hit ? { id: hit.id, date: hit.date, shop: hit.shop, how: 'Betrag und Datum' } : null;
  }

  /**
   * Warnings about the order (foreign currency, only mail content pasted).
   * @param {Record<string, any>} order recognized order
   * @param {boolean} noHeader header lines were generated, not read from the mail
   * @returns {string[]}
   */
  function orderWarnings(order, noHeader) {
    const warnings = [...(order._warnings || [])];
    if (order.currency && order.currency !== 'EUR') {
      const shipping = order.shipping_cost ? ` Versand laut Mail: ${foreignText(Number(order.shipping_cost), order.currency)}.` : '';
      warnings.push(`Beträge stehen in ${currencyName(order.currency)}. Die App übernimmt keine Preise. Trag sie in Euro ein.${shipping}`);
    }
    if (noHeader && order.mail_type !== 'payment_receipt') warnings.push('Nur der Mailinhalt eingefügt: Datum steht auf heute. Prüfen.');
    if (noHeader && !order.order_number && order.mail_type === 'order_confirmation') warnings.push('Bestellnummer fehlt im Mailtext. Nachtragen.');
    return warnings;
  }

  /**
   * Recognised order → proposal for goods receipt (header, items, deviations, already booked?).
   * @param {Record<string, any>} stored recognised order as stored (words of older versions are read as the English ones)
   * @param {boolean} [noHeader] header lines were generated, not read from the mail
   * @returns {object}
   */
  function mapOrder(stored, noHeader = false) {
    const order = orderWithWords(stored); // a job stored before names version 17 carries the old words
    // an order number without a digit is a word fragment, e.g. "wurde" from a subject without a number
    if (order.order_number && !/\d/.test(order.order_number)) order.order_number = null;
    order.currency = currencyCode(order.currency) || 'EUR';
    const foreign = order.currency !== 'EUR';
    const rawItems = order.items || [];
    const sumItems = round2(rawItems.reduce((s, item) => s + (Number(item.line_total) || 0), 0));
    const expected = order.total != null ? round2(order.total - (order.shipping_cost || 0)) : null;
    const diff = !foreign && expected != null && order.mail_type === 'order_confirmation' ? round2(expected - sumItems) : null;
    const booked = findBooked(order) || (order.mail_type === 'payment_receipt' && !foreign ? findByAmount(order) : null);
    const lines = rawItems.map(mapItem);
    return {
      // only known types: the value comes from the AI response and thus indirectly from a foreign mail
      mail_type: MAIL_TYPES.includes(order.mail_type) ? order.mail_type : 'other', currency: order.currency,
      order_number: order.order_number || null, shop_raw: order.shop || '', total: order.total ?? null, discount_total: order.discount_total ?? null,
      sum_items: sumItems, diff: diff !== null && Math.abs(diff) >= MIN_SHOWN_DIFF ? diff : null, warnings: orderWarnings(order, noHeader), booked,
      header: proposalHead(order, { shop: matchShop(order.shop || ''), shipping: foreign ? '' : priceStr(order.shipping_cost || '') }),
      items: foreign ? lines.map((line, i) => foreignLine(line, rawItems[i].line_total, order.currency)) : lines,
      raw_items: rawItems.map((item) => ({ name: item.name, category: item.category, quantity: item.quantity, line_total: item.line_total })),
    };
  }

  /**
   * From a booked item, remember what the recognised value (src) is correctly called.
   * @param {Record<string, any>} item booked item with ki.src
   * @param {(kind: string, src: string, dst: string) => void} put stores an assignment
   * @returns {void}
   */
  function learnItem(item, put) {
    const src = item && item.ki && item.ki.src;
    if (!src) return;
    if (src.brand && item.manufacturer) put('mfr', norm(src.brand), item.manufacturer);
    if (item.kind === 'spool' && src.sortKey && item.material) put('sort', src.sortKey, item.material);
    if (item.kind === 'spool' && src.colorKey && item.color) put('color', src.colorKey, item.color);
    if (item.kind === 'hotend' && src.hotend && item.name) put('hotend', norm(src.hotend), item.name);
    if (item.kind === 'expense' && src.desc && item.category) put('cat', norm(src.desc), item.category);
  }

  /**
   * When booking a receipt, learn from corrections and link the job to the receipt.
   * @param {Record<string, any>} body booked receipt (shop, items, ki.shop_raw, ki.job_id)
   * @param {number} purchaseId new receipt
   * @returns {void}
   */
  function learn(body, purchaseId) {
    const upsert = db.prepare('INSERT INTO ai_alias (kind, src, dst) VALUES (?, ?, ?) ON CONFLICT(kind, src) DO UPDATE SET dst = excluded.dst');
    const put = (kind, src, dst) => { if (src && dst && String(dst).trim()) upsert.run(kind, src, String(dst).trim()); };
    if (body.ki && body.ki.shop_raw && body.shop) put('shop', norm(body.ki.shop_raw), body.shop);
    for (const item of Array.isArray(body.items) ? body.items : []) learnItem(item, put);
    if (body.ki && body.ki.job_id && purchaseId) db.prepare('UPDATE ai_jobs SET purchase_id = ? WHERE id = ?').run(purchaseId, body.ki.job_id);
  }

  return { mapOrder, learn };
}
