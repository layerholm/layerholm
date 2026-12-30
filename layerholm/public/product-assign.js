// "Für den Vorrat" in the form of a new print and in the window of a print (feature `product_stock`): which product, colour and part the print
// made and how many pieces. Server: lib/inventory/product-assign.js. The fields have no name, so they stay out of the values of the print itself.
// Prefix: proda – global names in this file are called proda… or PRODA_… (tools/global-names.mjs checks this)

/**
 * @typedef {{ id: number, name: string, variants: { id: number, name: string }[], parts: { id: number, name: string }[] }} ProdaProduct
 * @typedef {{ variant_id: number, product_part_id: number, qty: number, good: number|null, location_id?: number|null }} ProdaRow
 */

const PRODA_MAX_QTY = 100000;

/** The places for the field, written out so the ids can be found. */
const PRODA_BOXES = { pf: '<div class="field full" id="pf-stock" hidden></div>', pd: '<div class="field full" id="pd-stock" hidden></div>' };
/** The empty place for the field. @param {'pf'|'pd'} pre prefix of the form @returns {string} HTML */
const prodaBoxHtml = (pre) => (feat('product_stock') ? PRODA_BOXES[pre] : '');

/** Every variant and part to choose from, as value "variant:part". @param {ProdaProduct[]} products @returns {[string, string][]} */
function prodaChoices(products) {
  return products.flatMap((p) => p.variants.flatMap((v) => {
    const base = v.name ? `${p.name} · ${v.name}` : p.name;
    const pairs = p.parts.length ? p.parts.map((t) => [`${v.id}:${t.id}`, `${base} · ${t.name}`]) : [[`${v.id}:0`, base]];
    return /** @type {[string, string][]} */ (pairs);
  }));
}

/** One row of the field. @param {[string, string][]} choices @param {Partial<ProdaRow>} row @returns {string} HTML */
function prodaRowHtml(choices, row) {
  const chosen = row.variant_id ? `${row.variant_id}:${row.product_part_id || 0}` : '';
  const options = choices.map(([value, text]) => `<option value="${value}"${value === chosen ? ' selected' : ''}>${esc(text)}</option>`).join('');
  return `<div class="proda-row"><select aria-label="Produkt für den Vorrat"><option value="">nicht für den Vorrat</option>${options}</select>
    <input type="text" inputmode="numeric" data-proda="qty" aria-label="Stück" placeholder="Stück" value="${row.qty || ''}">
    <input type="text" inputmode="numeric" data-proda="good" aria-label="davon gut" placeholder="davon gut" value="${row.good ?? ''}" hidden>
    <button type="button" class="btn sm" data-proda="remove" aria-label="Zeile entfernen">✕</button>${prodaPlaceHtml(row.location_id)}</div>`;
}

/** Where the pieces go, only while there is a place for finished parts. @param {number|null|undefined} current @returns {string} HTML */
const prodaPlaceHtml = (current) => (prodlTargets().length || current
  ? `<select data-proda="place" aria-label="Lagerort">${prodlOptions(current, 'ohne Ort')}</select>` : '');

/** The good pieces are asked only for a partly good print with several rows. @param {HTMLElement} box @param {() => boolean} isPartial */
function prodaShowGood(box, isPartial) {
  const rows = $$('.proda-row', box), show = isPartial() && rows.length > 1;
  rows.forEach((row) => { $('[data-proda=good]', row).hidden = !show; });
}

/** Buttons and selects of the field. @param {HTMLElement} box @param {[string, string][]} choices @param {number} count default pieces @param {() => boolean} isPartial */
function prodaWire(box, choices, count, isPartial) {
  box.addEventListener('click', (e) => {
    const button = /** @type {HTMLElement} */ (e.target).closest('button');
    if (button?.dataset.proda === 'remove') button.closest('.proda-row')?.remove();
    if (button?.dataset.proda === 'add') $('.proda-rows', box).insertAdjacentHTML('beforeend', prodaRowHtml(choices, {}));
  });
  box.addEventListener('change', (e) => {
    const select = /** @type {HTMLSelectElement} */ (e.target);
    if (select.tagName !== 'SELECT' || select.dataset.proda || !select.value) return;
    const qty = /** @type {HTMLInputElement} */ ($('[data-proda=qty]', select.closest('.proda-row')));
    if (!qty.value) qty.value = String(count);
  });
  // the result of the print is chosen next to the field: look again after every click or change there
  for (const type of ['click', 'change']) box.parentElement?.addEventListener(type, () => prodaShowGood(box, isPartial));
}

/**
 * Fill the field: the rows of the print, or for a new print the rows of the last print of this file as a suggestion.
 * @param {HTMLElement|null} box
 * @param {{ printId?: number, file?: string|null, plate?: number|null, count?: number, isPartial: () => boolean }} options
 * @returns {Promise<void>}
 */
async function prodaMount(box, { printId, file, plate, count = 1, isPartial }) {
  if (!box) return;
  const data = await api('GET', printId ? `products/print/${printId}` : `products/pick?file=${encodeURIComponent(file || '')}&plate=${plate || ''}`);
  if (!data.products.length) return;
  const choices = prodaChoices(data.products), rows = data.rows.length ? data.rows : [{}];
  const hint = `Lagerdruck, ${!printId && data.rows.length ? 'wie beim letzten Druck dieser Datei' : 'freiwillig'}`;
  box.innerHTML = `Für den Vorrat <small class="muted">(${hint})</small><div class="proda-rows">${rows.map((r) => prodaRowHtml(choices, r)).join('')}</div>
    <button type="button" class="btn sm" data-proda="add">+ weitere Zeile</button>`;
  box.hidden = false;
  prodaWire(box, choices, count, isPartial);
  prodaShowGood(box, isPartial);
  box.dataset.counted = String(data.counted);
  box.dataset.countedParts = String(data.counted_parts);
  box.dataset.before = JSON.stringify(prodaRows(box));
  box.dataset.server = JSON.stringify(data.rows);
  box.dataset.ready = '1';
}

/** The chosen rows as typed (NaN for a number that is none). @param {HTMLElement} box @returns {ProdaRow[]} */
function prodaRows(box) {
  return $$('.proda-row', box).flatMap((row) => {
    const [variantId, partId] = /** @type {HTMLSelectElement} */ ($('select', row)).value.split(':').map(Number);
    if (!variantId) return [];
    const qty = /** @type {HTMLInputElement} */ ($('[data-proda=qty]', row)), good = /** @type {HTMLInputElement} */ ($('[data-proda=good]', row));
    const place = /** @type {HTMLSelectElement|null} */ (row.querySelector('[data-proda=place]'));
    return [{ variant_id: variantId, product_part_id: partId, qty: Number(qty.value), good: good.hidden || !good.value ? null : Number(good.value),
      ...(place ? { location_id: Number(place.value) || null } : {}) }];
  });
}

/** What is wrong with the rows ('' = nothing), so the print is not saved first and the rows refused after. @param {ProdaRow[]} rows @returns {string} */
function prodaProblem(rows) {
  /** A whole number between min and the largest quantity. @param {number} n @param {number} min @returns {boolean} */
  const whole = (n, min) => Number.isInteger(n) && n >= min && n <= PRODA_MAX_QTY;
  if (rows.some((r) => !whole(r.qty, 1))) return 'Gib bei „Für den Vorrat“ die Stück als ganze Zahl an.';
  if (rows.some((r) => r.good !== null && !(whole(r.good, 0) && r.good <= r.qty))) return 'Gute Stück: eine ganze Zahl, höchstens so viele wie gedruckt.';
  return new Set(rows.map((r) => `${r.variant_id}:${r.product_part_id}`)).size === rows.length ? '' : 'Dasselbe steht zweimal bei „Für den Vorrat“.';
}

/** The rows to save: null = the field is not there, false = something is wrong (a notice was shown). @param {HTMLElement|null} box */
function prodaRead(box) {
  if (!box?.dataset.ready) return null;
  const rows = prodaRows(box), problem = prodaProblem(rows);
  if (!problem) return rows;
  toast(problem);
  return false;
}

/** Did the person change the field? @param {HTMLElement} box @param {ProdaRow[]} rows @returns {boolean} */
const prodaChanged = (box, rows) => JSON.stringify(rows) !== box.dataset.before;

/** Ask before rows are overwritten that were changed elsewhere meanwhile. @param {HTMLElement} box @param {number} printId @returns {Promise<boolean>} */
async function prodaStill(box, printId) {
  const now = await api('GET', `products/print/${printId}`);
  return JSON.stringify(now.rows) === box.dataset.server || formChangesConfirm(['• Für den Vorrat']);
}

/** Save the rows of a print that is saved already; a failure keeps the print and says so. @param {number} printId @param {ProdaRow[]} rows */
async function prodaSave(printId, rows) {
  try {
    await api('PUT', `products/print/${printId}`, { rows });
  } catch (e) {
    toast(`Druck gespeichert, „Für den Vorrat“ nicht: ${/** @type {Error} */ (e).message} Trag es am Druck nach.`);
  }
}

/** Sentence for the question before a print is deleted. @param {HTMLElement|null} box @returns {string} */
function prodaDeleteHint(box) {
  const whole = Number(box?.dataset.counted || 0), parts = Number(box?.dataset.countedParts || 0);
  const list = [whole ? `${whole} Stück` : '', parts ? counted(parts, 'Teil', 'Teile') : ''].filter(Boolean).join(' und ');
  return list ? ` Er zählt ${list} im Bestand. Das fällt dann weg.` : '';
}
