'use strict';
/* Layerholm – stock of finished products (page #products, Stock › Finished parts, feature “product_stock”, server: lib/inventory/product-routes.js):
   per product and colour what was printed, is in storage, reserved and handed over. The numbers come from the server; nothing is stored as a sum here.
   On a phone every variant shows the free pieces large with „Buchen“ beside them, cost and history folded; on a wide screen a table. Dialogs: product-dialogs.js.
   Depends on: basics.js (api, esc, toast, fail, state, store, view), feature-switches.js (featUsageKind, feat), router.js (ROUTES, routerSetTopinfo). */
// Prefix: prods (stock of products) – global names of this file are called prods… or PRODS_… (checked by tools/global-names.mjs)

/**
 * Numbers of a variant as GET products answers them.
 * @typedef {{ id: number, name: string, color_hex: string|null, min_stock: number|null, sku: string|null, printed: number, stored: number, reserved: number,
 *   free: number, sold: number, own_use: number, gift: number, scrap: number, opening: number, correction: number, waiting: number, low: boolean,
 *   market: number, parts: { id: number, name: string, pieces: number }[], unit_cost: number|null, value: number, unknown_cost: number,
 *   plates: { pieces: number, per_piece: number }[], share_basis: 'grams'|'pieces'|null, places?: { id: number, name: string, qty: number }[],
 *   unplaced?: number }} ProdVariant
 */
/**
 * A product with its variants.
 * @typedef {{ id: number, name: string, note?: string|null, model_id: number|null, has_image?: boolean, has_file?: boolean, auto_file: number,
 *   piece_g?: number|null, variants: ProdVariant[], parts: { id: number, name: string, per_product: number, piece_g?: number|null }[] }} Prod
 */

/** Loaded products. @type {Prod[]} */
let prodsList = [];

/** May the account book? (not “view only”) @returns {boolean} */
const prodsMayEdit = () => !viewerOnly();
/** Without the usage for selling, pieces are only handed over, not sold. @returns {boolean} */
const prodsSells = () => featUsageKind() === 'selling';
/** Name of a variant in a sentence; a product with one unnamed variant has none. @param {ProdVariant} v @returns {string} */
const prodsVariantName = (v) => v.name || 'ohne Variante';
/** Colour dot of a variant. @param {ProdVariant} v @returns {string} */
const prodsDot = (v) => (v.color_hex ? `<span class="card-sw" data-css="background:${cssCol(v.color_hex)}"></span> ` : '');
/** Red note when more left than there is. @param {ProdVariant} v @returns {string} */
const prodsShortHtml = (v) => (v.stored < 0 || v.free < 0 ? '<span class="pill empty">Fehlbestand, bitte zählen</span>' : '');

/** A longer product name keeps the whole width on a phone (style.css .prod-head.long). */
const PRODS_LONG_NAME = 32;
/** How many variants below their minimum the hint names before it folds the rest. */
const PRODS_LOW_SHOWN = 3;

/** How the cost of a plate with several products was split, as a sentence. @type {Record<string, string>} */
const PRODS_SHARE_WORDS = { grams: 'Gemeinsame Platten sind nach Gramm geteilt.',
  pieces: 'Gemeinsame Platten sind nach Stück geteilt. Trag beim Produkt das Gewicht je Stück ein, dann zählt das Gewicht.' };

/** Average cost of one piece, small plates against large ones and how shared plates were split. @param {ProdVariant} v @returns {string} */
function prodsCostHtml(v) {
  if (v.unit_cost === null && !v.unknown_cost) return '';
  const unknown = v.unknown_cost ? ` · ${v.unknown_cost} Stück ohne bekannte Kosten` : '';
  const each = v.unit_cost === null ? 'noch unbekannt' : fmtEur(v.unit_cost);
  const plates = v.plates.length ? `<div>${v.plates.map((p) => `Platte mit ${p.pieces} Stück: ${fmtEur(p.per_piece)} je Stück`).join(' · ')}</div>` : '';
  const share = v.share_basis ? `<div>${PRODS_SHARE_WORDS[v.share_basis]}</div>` : '';
  const value = v.value ? `<div class="muted small">Wert im Lager: ${fmtEur(v.value)}</div>` : '';
  return `<div class="muted small">Kosten je Stück: ${each}${unknown}</div>${value}<div class="muted small">${plates}${share}</div>`;
}

/** What all finished pieces cost together, with the number of pieces that are not in that sum. @returns {string} HTML */
function prodsValueHtml() {
  const variants = prodsList.flatMap((p) => p.variants);
  const value = variants.reduce((sum, v) => sum + (v.value || 0), 0), unknown = variants.reduce((sum, v) => sum + (v.unknown_cost || 0), 0);
  if (!value && !unknown) return '';
  const missing = unknown ? `<div>${unknown} Stück ${unknown === 1 ? 'hat unbekannte Kosten und fehlt' : 'haben unbekannte Kosten und fehlen'} in der Summe.</div>` : '';
  return `<div class="card card-pad" id="prod-value">Wert im Lager: <b>${value ? fmtEur(value) : 'noch unbekannt'}</b><div class="muted small">${missing}
    <div>Gerechnet mit den Druckkosten fertiger Stücke, lose Teile zählen nicht mit. Keine Bewertung für die Steuer.</div></div></div>`;
}

/** Notes on the state of a variant: places, pieces of parts, waiting for rating, below minimum. @param {ProdVariant} v @returns {string} */
function prodsNotesHtml(v) {
  const parts = v.parts.length ? `<div class="muted small">Teile gedruckt: ${v.parts.map((p) => `${esc(p.name)} ${p.pieces}`).join(', ')}</div>` : '';
  const what = v.parts.length ? counted(v.waiting, 'Teil wartet', 'Teile warten') : counted(v.waiting, 'Stück wartet', 'Stück warten');
  const waiting = v.waiting ? `<div class="muted small">${what} auf Bewertung</div>` : '';
  const low = v.low ? `<div class="small"><span class="pill opened">unter Mindestbestand ${v.min_stock}</span></div>` : '';
  return `${prodlPlacesHtml(v)}${parts}${waiting}${low}${prodsShortHtml(v) ? `<div>${prodsShortHtml(v)}</div>` : ''}`;
}

/** „Buchen“ of one variant. @param {Prod} p @param {ProdVariant} v @returns {string} */
const prodsBookHtml = (p, v) => (prodsMayEdit() ? `<button type="button" class="btn sm" data-prodbook="${p.id}:${v.id}">Buchen</button>` : '');

/** The other buttons of one variant. @param {Prod} p @param {ProdVariant} v @returns {string} */
const prodsOtherHtml = (p, v) => `<button type="button" class="btn sm" data-prodlog="${p.id}">Verlauf</button>${prodsMoveButtonHtml(p, v)}`;

/** Buttons of one variant in the table. @param {Prod} p @param {ProdVariant} v @returns {string} */
const prodsButtonsHtml = (p, v) => `${prodsBookHtml(p, v)}
  ${prodsOtherHtml(p, v)}`;

/** „Umlagern“, only while there is a place for finished parts. @param {Prod} p @param {ProdVariant} v @returns {string} */
const prodsMoveButtonHtml = (p, v) => (prodsMayEdit() && prodlTargets().length
  ? `<button type="button" class="btn sm" data-prodmove="${p.id}:${v.id}">Umlagern</button>` : '');

/** Open „Umlagern“ for the variant of a button. @param {HTMLElement} button @returns {void} */
function prodsMove(button) {
  const [id, variant] = String(button.dataset.prodmove).split(':').map(Number), p = prodsFind(id);
  if (p) prodlMoveDialog(p, p.variants.find((v) => v.id === variant), prodsRender);
}

/**
 * Pieces that left the shelf for someone: sold where the user sells; otherwise everything given away or used, so that no piece seems lost.
 * @param {ProdVariant} v
 * @returns {[string, number]} word and pieces
 */
const prodsGone = (v) => (prodsSells() ? ['Verkauft', v.sold] : ['Entnommen', v.sold + v.own_use + v.gift]);

/** The other numbers of a variant in one small line (phone); a zero says nothing and is left out. @param {ProdVariant} v @returns {string} */
function prodsNumbersHtml(v) {
  const numbers = [['Gedruckt', v.printed], ['Lagernd', v.stored], ['Reserviert', v.reserved - v.market], ['Auf dem Markt', v.market], prodsGone(v)]
    .filter(([, value]) => value);
  return numbers.length ? `<div class="prod-nums muted small">${numbers.map(([word, value]) => `<span>${word} <b>${value}</b></span>`).join('')}</div>` : '';
}

/**
 * Cost, value, history and moving on a phone: closed until asked for (folds.js keeps it open). The title names only what this account finds inside;
 * „Nur ansehen“ has no buttons here, and without a cost line no fold at all.
 * @param {Prod} p
 * @param {ProdVariant} v
 * @returns {string}
 */
function prodsMoreHtml(p, v) {
  const cost = prodsCostHtml(v), read = viewerOnly(), move = read ? '' : prodsMoveButtonHtml(p, v);
  const title = [cost ? 'Kosten, Wert' : '', read ? '' : 'Verlauf', move ? 'Umlagern' : ''].filter(Boolean).join(', ');
  const buttons = read ? '' : `<div class="btn-row">${prodsOtherHtml(p, v)}</div>`;
  return title ? foldKeptHtml(`prod-${v.id}`, title, `${cost}${buttons}`) : '';
}

/** One variant on a phone: the free pieces large, „Buchen“ beside them, the rest below. @param {Prod} p @param {ProdVariant} v @returns {string} */
function prodsCardVariantHtml(p, v) {
  const head = p.variants.length > 1 || v.name ? `<div>${prodsDot(v)}<b>${esc(prodsVariantName(v))}</b></div>` : '';
  return `<div class="prod-variant">
    <div class="prod-shelf"><div class="prod-free${v.free < 0 ? ' bad-txt' : ''}"><b>${v.free}</b><span class="small muted">frei</span></div>
      <div class="grow">${head}${prodsNumbersHtml(v)}</div>${prodsBookHtml(p, v)}</div>${prodsNotesHtml(v)}${prodsMoreHtml(p, v)}</div>`;
}

/** One table row on a wide screen. @param {Prod} p @param {ProdVariant} v @returns {string} */
const prodsRowHtml = (p, v) => `<tr${v.low ? ' class="prod-low"' : ''}><td>${prodsDot(v)}${esc(prodsVariantName(v))}${prodsCostHtml(v)}${prodsNotesHtml(v)}</td>
  <td>${v.printed}</td><td>${v.stored}</td><td>${v.reserved - v.market}${v.market
  ? `<div class="muted small">Markt: ${v.market}</div>` : ''}</td><td><b>${v.free}</b></td><td>${prodsGone(v)[1]}</td><td>${v.min_stock ?? '–'}</td>
  <td><span class="prod-actions">${prodsButtonsHtml(p, v)}</span></td></tr>`;

/** Table of the variants on a wide screen. @param {Prod} p @returns {string} */
const prodsTableHtml = (p) => `<div class="tbl-wrap prod-wide"><table class="tbl"><tr><th>Variante</th><th>Gedruckt</th><th>Lagernd</th><th>Reserviert</th>
  <th>Frei</th><th>${prodsSells() ? 'Verkauft' : 'Entnommen'}</th><th>Minimum</th><th></th></tr>${p.variants.map((v) => prodsRowHtml(p, v)).join('')}</table></div>`;

/** Preview image of the model, only with the library switched on. @param {Prod} p @returns {string} */
const prodsImageHtml = (p) => (p.model_id && p.has_image && feat('library') ? `<img class="print-thumb" src="/api/library/${p.model_id}/thumb" alt="" loading="lazy">`
  : `<span class="print-thumb prod-noimg">${ILLUSTRATIONS_STACK}</span>`);

/** One product card. @param {Prod} p @returns {string} */
function prodsProductHtml(p) {
  const edit = prodsMayEdit() ? `<button type="button" class="btn sm" data-prodedit="${p.id}">Bearbeiten</button>` : '';
  const head = p.name.length > PRODS_LONG_NAME ? 'prod-head long' : 'prod-head';
  return `<div class="card card-pad" data-prodid="${p.id}"><div class="${head}">${prodsImageHtml(p)}<div class="grow"><b>${esc(p.name)}</b>
      ${p.note ? `<div class="muted small">${esc(p.note)}</div>` : ''}</div>${edit}</div>
    <div class="prod-phone">${p.variants.map((v) => prodsCardVariantHtml(p, v)).join('')}</div>${prodsTableHtml(p)}</div>`;
}

/** Hint about variants below their minimum; with many of them the first ones show and a tap opens the rest. @returns {string} */
function prodsLowHtml() {
  const low = prodsList.flatMap((p) => p.variants.filter((v) => v.low).map((v) => `${p.name}${v.name ? ` (${v.name})` : ''}: frei ${v.free}, Minimum ${v.min_stock}`));
  const rest = low.slice(PRODS_LOW_SHOWN).map(esc);
  const more = rest.length ? foldKeptHtml('prod-low', `Noch ${rest.length} weitere`, `<div>${rest.join(' · ')}</div>`) : '';
  return low.length ? `<div class="notice info stack" data-css="cursor:default">⚠ Nachdrucken: ${low.slice(0, PRODS_LOW_SHOWN).map(esc).join(' · ')}${more}</div>` : '';
}

/** Body of the page. @returns {string} */
function prodsPageHtml() {
  const add = prodsMayEdit() ? '<div class="btn-row pc-cap" data-css="margin-bottom:8px"><button type="button" class="btn primary" id="prod-add">＋ Produkt</button></div>' : '';
  const empty = illustrationsEmptyHtml('<b>Noch keine Produkte.</b><br>Lege an, was du auf Vorrat druckst. Beim Erfassen eines Drucks wählst du dann „Für den Vorrat“.', true);
  return `${add}${mktSectionHtml()}${prodsLowHtml()}${prodsList.length ? prodsList.map(prodsProductHtml).join('') + prodsValueHtml() : empty}`;
}

/** Wire the buttons of the page. @returns {void} */
function prodsWire() {
  mktWire();
  $('#prod-add')?.addEventListener('click', () => proddProductDialog(null));
  $$('[data-prodedit]', view).forEach((b) => b.addEventListener('click', () => proddProductDialog(prodsFind(Number(b.dataset.prodedit)))));
  $$('[data-prodbook]', view).forEach((b) => b.addEventListener('click', () => {
    const [id, variant] = String(b.dataset.prodbook).split(':').map(Number);
    proddBookDialog(prodsFind(id), variant);
  }));
  $$('[data-prodlog]', view).forEach((b) => b.addEventListener('click', () => proddLogDialog(prodsFind(Number(b.dataset.prodlog)))));
  $$('[data-prodmove]', view).forEach((b) => b.addEventListener('click', () => prodsMove(b)));
}

/** A loaded product. @param {number} id @returns {Prod|undefined} */
const prodsFind = (id) => prodsList.find((p) => p.id === id);

/** Draw the page. @returns {Promise<void>} */
async function prodsRender() {
  routerSetTitle('Fertige Teile');
  locationsSet(await api('GET', 'locations'));
  prodsList = (await api('GET', 'products')).products;
  await mktLoad();
  view.innerHTML = prodsPageHtml();
  prodsWire();
}

ROUTES.products = prodsRender;
