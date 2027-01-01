'use strict';
/* Layerholm – windows of the page #products (product-stock.js): create and change a product with its colours and parts, book pieces, history of
   bookings. Saving a changed “pieces per product” shows the stock before and after first, because it also recounts old prints.
   Depends on: basics.js (api, esc, toast, fail, $, $$, today), forms.js (formOpenModal, formModal, formNext), feature-switches.js (feat),
   product-stock.js (prodsRender, prodsMayEdit, prodsSells, prodsVariantName). */
// Prefix: prodd (dialogs of the stock of products) – global names of this file are called prodd… or PRODD_… (tools/global-names.mjs checks this)

/** Words of the booking kinds; `sold` depends on the usage type. @type {Record<string, string>} */
const PRODD_KIND_WORDS = { opening: 'Anfangsbestand (selbst gezählt)', reserved: 'Reserviert', sold: '', own_use: 'Eigenbedarf', gift: 'Verschenkt',
  scrap: 'Ausschuss (kaputt)', correction: 'Korrektur (Inventur, plus oder minus)' };
/** Word of a kind. @param {string} kind @returns {string} */
const proddKindWord = (kind) => (kind === 'sold' ? (prodsSells() ? 'Verkauft' : 'Weggegeben') : PRODD_KIND_WORDS[kind] || kind);

/** Close the open window and open the next one. @param {() => void} next @returns {void} */
function proddSwitch(next) {
  formModal.close();
  next();
}

/** One row of a colour in the product window. @param {Partial<ProdVariant>} v @returns {string} */
const proddVariantRowHtml = (v) => `<div class="prod-row" data-prodv="${v.id || 0}">
  <label class="field">Farbe / Ausführung<input data-k="name" maxlength="200" value="${esc(v.name || '')}" placeholder="z. B. Rot"></label>
  <label class="field">Farbpunkt<input type="color" data-k="color_hex" data-set="${v.color_hex ? 1 : ''}" value="${esc(v.color_hex || '#808080')}"></label>
  <label class="field">Mindestbestand<input data-k="min_stock" inputmode="numeric" value="${v.min_stock ?? ''}"></label>
  <label class="field">Artikelnummer<input data-k="sku" maxlength="60" value="${esc(v.sku || '')}"></label>
  <button type="button" class="btn sm" data-prodrm="variants">Entfernen</button></div>`;

/** A weight as text with a comma, empty without one. @param {number|null|undefined} g @returns {string} */
const proddGrams = (g) => (g === null || g === undefined ? '' : String(g).replace('.', ','));

/** One row of a part in the product window. @param {{ id?: number, name?: string, per_product?: number, piece_g?: number|null }} p @returns {string} */
const proddPartRowHtml = (p) => `<div class="prod-row" data-prodp="${p.id || 0}" data-was="${p.per_product || ''}">
  <label class="field">Teil<input data-k="name" maxlength="200" value="${esc(p.name || '')}" placeholder="z. B. Deckel"></label>
  <label class="field">Stück je Produkt<input data-k="per_product" inputmode="numeric" value="${p.per_product || 1}"></label>
  <label class="field">Gewicht je Stück (g)<input data-k="piece_g" inputmode="decimal" value="${proddGrams(p.piece_g)}"></label>
  <button type="button" class="btn sm" data-prodrm="parts">Entfernen</button></div>`;

/** Choice of a model for the preview image (only with the library on). @param {Prod|null} p @param {any[]} models @returns {string} */
function proddModelHtml(p, models) {
  if (!feat('library')) return '';
  const options = models.map((m) => `<option value="${m.id}"${p?.model_id === m.id ? ' selected' : ''}>${esc(m.name)}</option>`).join('');
  return `<label class="field full">Vorschaubild aus der Bibliothek <small class="muted">(freiwillig)</small><select name="model_id"><option value="">–</option>${options
  }</select></label>`;
}

/** Body of the product window; a group keeps its heading and fields in one column. @param {Prod|null} p @param {any[]} models @returns {string} */
function proddProductHtml(p, models) {
  const variants = p ? p.variants : [{}];
  return `<div class="form-grid"><label class="field full">Name<input name="name" required maxlength="200" value="${esc(p?.name || '')}"></label>
    <label class="field full">Notiz<input name="note" maxlength="300" value="${esc(p?.note || '')}"></label>${proddModelHtml(p, models)}
    <label class="field full">Gewicht je Stück (g)
      <input name="piece_g" inputmode="decimal" value="${proddGrams(p?.piece_g)}">
      <small class="muted">Freiwillig. Teilt die Kosten auf gemeinsamen Platten.</small></label></div>
    <div><div class="section-title"><span>Farben und Ausführungen</span></div>
      <div id="prod-variants">${variants.map(proddVariantRowHtml).join('')}</div>
      <button type="button" class="btn sm" id="prod-add-variant">＋ Ausführung</button></div>
    <div><div class="section-title"><span>Teile <small class="muted">(nur wenn ein Produkt aus mehreren Platten besteht)</small></span></div>
      <div id="prod-parts">${(p?.parts || []).map(proddPartRowHtml).join('')}</div>
      <button type="button" class="btn sm" id="prod-add-part">＋ Teil</button></div>
    <label class="field full check" id="prod-auto" data-filed="${p?.has_file || p?.auto_file ? 1 : ''}">
      <span><input type="checkbox" name="auto_file" ${p?.auto_file ? 'checked' : ''}> Diese Datei immer mitzählen</span>
      <small class="muted">Druckst du eine Datei noch einmal, die du schon diesem Produkt zugeordnet hast, zählt die App sie von selbst.</small></label>`;
}

/** Remove a row: a new one only from the window, a stored one also from the database. @param {HTMLElement} button @returns {Promise<void>} */
async function proddRemoveRow(button) {
  const row = /** @type {HTMLElement} */ (button.closest('.prod-row')), kind = button.dataset.prodrm;
  const id = Number(row.dataset.prodv || row.dataset.prodp);
  if (id && !confirm(kind === 'variants' ? 'Ausführung löschen? Ihre Buchungen und Zuordnungen liegen mit ihr 30 Tage im Papierkorb.' : 'Teil endgültig löschen?')) return;
  try {
    if (id) await api('DELETE', `products/${kind}/${id}`);
    row.remove();
    proddAutoShow();
    if (id) toast(kind === 'variants' ? 'Gelöscht, liegt im Papierkorb' : 'Teil gelöscht');
  } catch (e) { fail(e); }
}

/** The auto switch only with one variant and once a print with a file belongs to the product. @returns {void} */
function proddAutoShow() {
  $('#prod-auto').hidden = !$('#prod-auto').dataset.filed || $$('#prod-variants .prod-row').length > 1;
}

/** Values of the rows of a list in the window. @param {string} selector @param {string} idKey @returns {Record<string, any>[]} */
function proddRows(selector, idKey) {
  return $$(selector).map((row) => {
    const out = /** @type {Record<string, any>} */ ({ id: Number(row.dataset[idKey]) || 0 });
    for (const input of /** @type {HTMLInputElement[]} */ ($$('input[data-k]', row))) {
      out[String(input.dataset.k)] = input.type === 'color' && !input.dataset.set ? '' : input.value;
    }
    return out;
  });
}

/** Did a stored part get another number of pieces per product? @returns {boolean} */
const proddPerChanged = () => $$('#prod-parts .prod-row').some((row) => Number(row.dataset.prodp)
  && /** @type {HTMLInputElement} */ ($('input[data-k="per_product"]', row)).value.trim() !== row.dataset.was);

/** Ask before old prints are recounted. @param {Prod} p @param {Record<string, any>[]} parts @returns {Promise<boolean>} */
async function proddConfirmRecount(p, parts) {
  const { variants } = await api('POST', `products/${p.id}/preview`, { parts });
  const lines = variants.map((v) => `${v.name || p.name}: lagernd ${v.stored} → ${v.stored_after}, frei ${v.free} → ${v.free_after}`);
  return confirm(['„Stück je Produkt“ rechnet auch alte Drucke neu.', ...lines, 'Speichern?'].join('\n'));
}

/** What the product window can change, as text to compare; only the rows the window still shows (removing one writes at once). */
const proddSignature = (p, variantIds, partIds) => JSON.stringify([p.name, p.note || '', p.model_id || null, !!p.auto_file, p.piece_g ?? null,
  p.variants.filter((v) => variantIds.includes(v.id)).map((v) => [v.id, v.name, v.color_hex, v.min_stock, v.sku]),
  p.parts.filter((t) => partIds.includes(t.id)).map((t) => [t.id, t.name, t.per_product, t.piece_g ?? null])]);

/** Ask before a product that was changed elsewhere meanwhile is overwritten. @returns {Promise<boolean>} false = stay in the window */
async function proddStill(p, variants, parts) {
  const now = (await api('GET', 'products')).products.find((x) => x.id === p.id);
  const ids = [variants.map((v) => v.id), parts.map((t) => t.id)];
  return !now || proddSignature(now, ids[0], ids[1]) === proddSignature(p, ids[0], ids[1]) || formChangesConfirm(['• Dieses Produkt']);
}

/** The same for a booking. @param {number} productId @param {Record<string, any>} move booking as the window was opened with */
async function proddStillBook(productId, move) {
  /** The fields of a booking as text. */
  const signature = (m) => JSON.stringify([m.variant_id, m.kind, m.qty, m.date, m.project_id || null, m.note || '', m.location_id || null,
    m.kind === 'opening' ? m.unit_cost : null]);
  const now = (await api('GET', `products/${productId}/moves`)).moves.find((m) => m.id === move.id);
  return !now || signature(now) === signature(move) || formChangesConfirm(['• Diese Buchung']);
}

/** Save the product window. @param {Prod|null} p @param {Record<string, any>} d form values @returns {Promise<false|void>} */
async function proddSaveProduct(p, d) {
  const parts = proddRows('#prod-parts .prod-row', 'prodp'), variants = proddRows('#prod-variants .prod-row', 'prodv');
  if (p && !await proddStill(p, variants, parts)) return false;
  if (p && proddPerChanged() && !await proddConfirmRecount(p, parts)) return false;
  const auto = !$('#prod-auto').hidden && !!d.auto_file, model = d.model_id ?? p?.model_id ?? null;
  const body = { name: d.name, note: d.note, model_id: model, auto_file: auto, piece_g: d.piece_g, variants, parts };
  await api(p ? 'PUT' : 'POST', p ? `products/${p.id}` : 'products', body);
  toast('Gespeichert');
  await prodsRender();
}

/** Delete the whole product. @param {Prod} p @returns {Promise<boolean>} true = window closes */
async function proddDeleteProduct(p) {
  if (!confirm(`Produkt „${p.name}“ löschen? Ausführungen, Teile und Buchungen liegen 30 Tage im Papierkorb. Die Drucke bleiben.`
    + ' Kosten aus diesem Bestand verschwinden so lange aus den Projekten.')) return false;
  await api('DELETE', `products/${p.id}`);
  toast('Gelöscht, liegt im Papierkorb');
  await prodsRender();
  return true;
}

/** Wire the buttons inside the product window. @returns {void} */
function proddWireProduct() {
  /** Wire the remove buttons of all rows, old ones and new ones. */
  const wire = () => $$('#modal [data-prodrm]').forEach((b) => { b.onclick = lockedClick(() => proddRemoveRow(b)); });
  $('#prod-add-variant').addEventListener('click', () => {
    $('#prod-variants').insertAdjacentHTML('beforeend', proddVariantRowHtml({}));
    wire(); proddAutoShow();
  });
  $('#prod-add-part').addEventListener('click', () => { $('#prod-parts').insertAdjacentHTML('beforeend', proddPartRowHtml({})); wire(); });
  $('#prod-variants').addEventListener('input', (e) => {
    const input = /** @type {HTMLInputElement} */ (e.target);
    if (input.type === 'color') input.dataset.set = '1';
  });
  wire();
  proddAutoShow();
}

/** Create or change a product. @param {Prod|null|undefined} p @returns {Promise<void>} */
async function proddProductDialog(p) {
  const models = feat('library') ? (await api('GET', 'library')).items : [];
  formOpenModal({ title: p ? `„${p.name}“ bearbeiten` : 'Neues Produkt', submitLabel: 'Speichern', wide: true, body: proddProductHtml(p || null, models),
    /** Save the product. @param {Record<string, any>} d @returns {Promise<false|void>} */
    onSubmit: (d) => proddSaveProduct(p || null, d),
    /** Delete the product. @returns {Promise<boolean>} */
    onDelete: p ? () => proddDeleteProduct(p) : undefined });
  proddWireProduct();
}

/** Choice of the booking kind. Without selling "given away" covers a gift; an old gift booking keeps its kind. @param {string} current @returns {string} */
const proddKindOptions = (current) => Object.keys(PRODD_KIND_WORDS).filter((k) => k !== 'gift' || k === current || prodsSells())
  .map((k) => `<option value="${k}"${k === current ? ' selected' : ''}>${esc(proddKindWord(k))}</option>`).join('');

/** The license hint of a product, for those who sell. @param {Prod} p @returns {string} HTML */
const proddLicenseHtml = (p) => (prodsSells() && typeof licenseBox === 'function' ? licenseBox({ product: p.id }) : '');

/** Body of the booking window. @param {Prod} p @param {Record<string, any>} m preset values @param {any[]} projects @returns {string} */
function proddBookHtml(p, m, projects) {
  const variants = p.variants.map((v) => `<option value="${v.id}"${v.id === m.variant_id ? ' selected' : ''}>${esc(prodsVariantName(v))}</option>`).join('');
  const pick = projects.map((pr) => `<option value="${pr.id}"${pr.id === m.project_id ? ' selected' : ''}>${esc(pr.name)}</option>`).join('');
  return `<div class="form-grid"><label class="field full"${p.variants.length > 1 ? '' : ' hidden'}>Ausführung<select name="variant_id">${variants}</select></label>
    <label class="field">Art<select name="kind">${proddKindOptions(m.kind || 'opening')}</select></label>
    <label class="field">Stück<input name="qty" inputmode="numeric" required value="${m.qty ?? ''}"></label>
    <label class="field" id="prod-cost"${(m.kind || 'opening') === 'opening' ? '' : ' hidden'}>Kosten je Stück (€)
      <input name="unit_cost" inputmode="decimal" value="${m.kind === 'opening' && m.unit_cost != null ? String(m.unit_cost).replace('.', ',') : ''}"
        placeholder="unbekannt"><small class="muted">Freiwillig.</small></label>
    <label class="field">Datum<input type="date" name="date" value="${m.date || today()}"${documentDateAttrs()}></label>
    <label class="field">Projekt <small class="muted">(freiwillig)</small><select name="project_id"><option value="">–</option>${pick}</select></label>
    ${prodlFieldHtml(m.location_id)}
    <label class="field full">Notiz<input name="note" maxlength="300" value="${esc(m.note || '')}"></label></div>${proddLicenseHtml(p)}`;
}

/**
 * Book pieces or change a booking.
 * @param {Prod|undefined} p
 * @param {number} variantId
 * @param {Record<string, any>} [move] stored booking to change, or presets for a new one
 * @param {() => Promise<void>} [done] after saving
 * @returns {Promise<void>}
 */
async function proddBookDialog(p, variantId, move = {}, done = prodsRender) {
  if (!p) return;
  const projects = await api('GET', 'projects?fields=pick');
  locationsSet(await api('GET', 'locations'));
  formOpenModal({ title: move.id ? `${p.name}: Buchung ändern` : `${p.name}: buchen`, submitLabel: 'Speichern',
    body: proddBookHtml(p, { variant_id: variantId, ...move }, projects.filter((pr) => !pr.closed || pr.id === move.project_id)),
    /** Save the booking. @param {Record<string, any>} d @returns {Promise<false|void>} */
    async onSubmit(d) {
      if (move.id && !await proddStillBook(p.id, move)) return false;
      await api(move.id ? 'PUT' : 'POST', move.id ? `products/moves/${move.id}` : `products/${p.id}/moves`, d);
      toast('Gebucht');
      await done();
    } });
  projectPickWire(selectionField('#modal [name=project_id]'));
  $('#modal [name=kind]').addEventListener('change', (e) => { $('#prod-cost').hidden = /** @type {HTMLSelectElement} */ (e.target).value !== 'opening'; });
}

/**
 * What a booking cost, as words: the frozen cost of the pieces that left, the pieces without a price, or the entered price of opening stock.
 * @param {Record<string, any>} m
 * @returns {string}
 */
function proddCostWords(m) {
  if (m.kind === 'opening') return m.unit_cost === null ? 'Kosten unbekannt' : `${fmtEur(m.unit_cost)} je Stück`;
  if (!['sold', 'own_use', 'gift', 'scrap'].includes(m.kind)) return '';
  const known = m.cost_unknown === null ? 0 : m.qty - m.cost_unknown;
  return [known > 0 ? `Kosten ${fmtEur(m.unit_cost * known)}` : '', m.qty > known ? `${m.qty - known} Stück ohne bekannte Kosten` : ''].filter(Boolean).join(', ');
}

/** One row of the history. @param {Record<string, any>} m @returns {string} */
function proddLogRowHtml(m) {
  const info = [m.variant_name, m.project_name && `Projekt ${m.project_name}`, proddCostWords(m), m.note].filter(Boolean).map(esc).join(' · ');
  const sign = m.kind === 'correction' && m.qty > 0 ? '+' : '';
  const hand = m.kind === 'reserved' ? `<button type="button" class="btn sm" data-prodhand="${m.id}">Übergeben</button>` : '';
  const buttons = prodsMayEdit() && !m.market_id ? `<span class="prod-actions">${hand}<button type="button" class="btn sm" data-prodchange="${m.id}">Ändern</button>
    <button type="button" class="btn sm" data-proddel="${m.id}">${m.kind === 'reserved' ? 'Aufheben' : 'Löschen'}</button></span>` : '';
  return `<div class="item prod-log"><span class="grow"><b>${esc(proddKindWord(m.kind))} ${sign}${m.qty}</b>
    <div class="line2">${fmtDate(m.date)}${info ? ` · ${info}` : ''}</div></span>${buttons}</div>`;
}

/** Wire the buttons of the history. @param {Prod} p @param {Record<string, any>[]} moves @returns {void} */
function proddWireLog(p, moves) {
  /** Do something and show the history again. @param {() => Promise<unknown>} action */
  const then = async (action) => { try { await action(); await prodsRender(); proddSwitch(() => proddLogDialog(prodsFind(p.id))); } catch (e) { fail(e); } };
  $$('#modal [data-prodhand]').forEach((b) => b.addEventListener('click', lockedClick(() => then(() => api('POST', `products/moves/${b.dataset.prodhand}/handover`)))));
  $$('#modal [data-proddel]').forEach((b) => b.addEventListener('click', lockedClick(async () => {
    if (confirm('Buchung endgültig löschen?')) await then(() => api('DELETE', `products/moves/${b.dataset.proddel}`));
  })));
  $$('#modal [data-prodchange]').forEach((b) => b.addEventListener('click', () => {
    const move = moves.find((m) => m.id === Number(b.dataset.prodchange));
    if (move) proddSwitch(() => proddBookDialog(p, move.variant_id, move));
  }));
}

/** History of the bookings of a product. @param {Prod|undefined} p @returns {Promise<void>} */
async function proddLogDialog(p) {
  if (!p) return;
  const { moves } = await api('GET', `products/${p.id}/moves`);
  formOpenModal({ title: `${p.name}: Verlauf`, submitLabel: 'Fertig', saves: false,
    body: moves.length ? `<div class="card">${moves.map(proddLogRowHtml).join('')}</div>` : '<p class="muted">Noch keine Buchungen.</p>',
    /** Nothing to save: the history only closes. */
    async onSubmit() {} });
  proddWireLog(p, moves);
}
