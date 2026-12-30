// "Aus dem Bestand nehmen" in the window of a project (feature `product_stock`): reserve finished pieces for it or hand them over, and see,
// hand over or undo what was taken. Bookings only: prices, invoices and payments of the project stay as they are. The fields have no name, so
// they stay out of the values of the project itself.
// Prefix: prodp – global names in this file are called prodp… or PRODP_… (tools/global-names.mjs checks this)

/** The empty place for the section. @param {Project} p @returns {string} HTML */
const prodpBoxHtml = (p) => (feat('product_stock') && !viewerOnly() ? `<div id="pj-stock" data-project="${p.id}" hidden></div>` : '');

/** One booking of the project. @param {Record<string, any>} m @returns {string} HTML */
function prodpMoveHtml(m) {
  const name = [m.product_name, m.variant_name].filter(Boolean).join(' · ');
  const hand = m.kind === 'reserved' ? `<button type="button" class="btn sm" data-prodp="hand" data-id="${m.id}">Übergeben</button>` : '';
  return `<div class="item prod-log"><span class="grow"><b>${m.qty}× ${esc(name)}</b>
    <div class="line2">${esc(proddKindWord(m.kind))} · ${fmtDate(m.date)}</div></span>
    <span class="prod-actions">${hand}<button type="button" class="btn sm" data-prodp="drop" data-id="${m.id}">
      ${m.kind === 'reserved' ? 'Aufheben' : 'Löschen'}</button></span></div>`;
}

/** The choice "free n · product · colour": the number first, a long name may be cut off. @param {Prod[]} products @returns {string} HTML of the options */
const prodpOptions = (products) => products.flatMap((p) => p.variants.map((v) => `<option value="${p.id}:${v.id}">frei ${v.free} · ${esc([p.name, v.name]
  .filter(Boolean).join(' · '))}</option>`)).join('');

/** What the taken pieces cost this project. @param {Record<string, any>|null} s @returns {string} HTML */
function prodpCostHtml(s) {
  if (!s) return '';
  /** Never "0,00 €" for pieces whose cost nobody knows. @param {number} v */
  const money = (v) => (v || !s.unknown ? fmtEur(v) : 'noch unbekannt');
  const lines = [s.pieces ? `In den Kosten: <b>${money(s.cost)}</b> für ${s.pieces} Stück.` : '',
    s.planned_pieces ? `Reserviert, also geplant: <b>${money(s.planned)}</b> für ${s.planned_pieces} Stück. Gebucht wird bei der Übergabe.` : '',
    s.unknown ? `${s.unknown} Stück ohne bekannte Kosten, ${s.unknown === 1 ? 'es zählt' : 'sie zählen'} hier nicht mit.` : '',
    s.elsewhere ? `Vorsicht: ${fmtEur(s.elsewhere)} davon stehen schon bei den Drucken eines anderen Projekts.` : ''].filter(Boolean);
  return `<div class="card card-pad small">${lines.join('<br>')}</div>`;
}

/** The section. @param {Prod[]} products @param {{ moves: Record<string, any>[], stock: Record<string, any>|null }} taken @returns {string} HTML */
const prodpHtml = (products, { moves, stock }) => `<div class="section-title"><span>Aus dem Bestand</span>${stock?.cost ? `<span>${fmtEur(stock.cost)}</span>` : ''}</div>
  ${moves.length ? `<div class="card">${moves.map(prodpMoveHtml).join('')}</div>` : ''}${prodpCostHtml(stock)}
  <div class="card card-pad proda-row"><select aria-label="Fertiges Teil">${prodpOptions(products)}</select>
    <input type="text" inputmode="numeric" data-prodp="qty" aria-label="Stück" placeholder="Stück">
    <select aria-label="Art der Entnahme" data-prodp="kind"><option value="reserved">reservieren</option><option value="sold">gleich übergeben</option></select>
    <button type="button" class="btn sm" data-prodp="take">Aus dem Bestand nehmen</button></div>`;

/** Book what the fields say. @param {HTMLElement} box @returns {Promise<boolean>} false = a number is missing */
async function prodpTake(box) {
  const [productId, variantId] = /** @type {HTMLSelectElement} */ ($('select', box)).value.split(':').map(Number);
  const qty = Number(/** @type {HTMLInputElement} */ ($('[data-prodp=qty]', box)).value);
  if (!Number.isInteger(qty) || qty < 1) { toast('Gib die Stück als ganze Zahl an.'); return false; }
  const kind = /** @type {HTMLSelectElement} */ ($('[data-prodp=kind]', box)).value;
  await api('POST', `products/${productId}/moves`, { variant_id: variantId, kind, qty, project_id: Number(box.dataset.project) });
  return true;
}

/** One button of the section. @param {HTMLElement} box @param {HTMLElement} button @returns {Promise<void>} */
async function prodpAct(box, button) {
  const { prodp: action, id } = button.dataset;
  if (action === 'drop' && !confirm('Buchung endgültig zurücknehmen? Die Stück zählen dann wieder als frei.')) return;
  if (action === 'take' && !await prodpTake(box)) return;
  if (action === 'hand') await api('POST', `products/moves/${id}/handover`);
  if (action === 'drop') await api('DELETE', `products/moves/${id}`);
  toast('Gebucht');
  await prodpDraw();
  box.dispatchEvent(new Event('stockchanged')); // the calculation of the project reads the new costs
}

/** Draw the section of the open project; without a product it stays hidden. @returns {Promise<void>} */
async function prodpDraw() {
  const box = $('#pj-stock');
  if (!box) return;
  const [{ products }, taken] = await Promise.all([api('GET', 'products'), api('GET', `products/project/${box.dataset.project}`)]);
  if (!products.length) return;
  box.innerHTML = prodpHtml(products, taken);
  box.hidden = false;
  $$('button[data-prodp]', box).forEach((b) => b.addEventListener('click', lockedClick(() => prodpAct(box, b).catch(fail))));
}
