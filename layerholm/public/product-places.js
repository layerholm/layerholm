'use strict';
/* Layerholm – storage locations of finished products (feature `product_stock`): choice of a place, the places of a variant, moving pieces and
   counting a product store. Server: lib/inventory/product-places.js and product-transfer.js.
   Provides: prodlTargets, prodlFieldHtml, prodlPlacesHtml, prodlMoveDialog, prodlCountDialog. Used by product-stock.js, product-dialogs.js,
   product-assign.js and locations-list.js.
   Classic script: all top-level names are global (other scripts use them) – do not rename. */
// Prefix: prodl (product locations) – global names in this file are called prodl… or PRODL_… (tools/global-names.mjs checks this)

/** Places that take finished parts, by name. @returns {StorageLocation[]} */
const prodlTargets = () => [...state.locations, ...state.productLocations].filter((l) => !!l.product_store).sort((a, b) => sortAZ(a.name, b.name));

/** Options of a place choice; the first one is "no place". @param {number|null|undefined} current @param {string} none @returns {string} HTML */
function prodlOptions(current, none) {
  const places = prodlTargets(), kept = current && !places.some((l) => l.id === current) ? [locById(current)].filter(Boolean) : [];
  const options = [...places, ...kept].map((l) => `<option value="${l.id}"${l.id === current ? ' selected' : ''}>${esc(locPath(l.name))}</option>`);
  return `<option value="">${none}</option>${options.join('')}`;
}

/** The field "Lagerort" of a form; empty while there is no place for finished parts. @param {number|null|undefined} current @returns {string} HTML */
const prodlFieldHtml = (current) => (prodlTargets().length || current
  ? `<label class="field">Lagerort <small class="muted">(freiwillig)</small><select name="location_id">${prodlOptions(current, 'ohne Ort')}</select></label>` : '');

/** Where the pieces of a variant lie, empty while none has a place. @param {ProdVariant} v @returns {string} HTML */
function prodlPlacesHtml(v) {
  const places = v.places || [];
  if (!places.length) return '';
  const rest = v.unplaced ? [`ohne Ort ${v.unplaced}`] : [];
  return `<div class="muted small">Wo: ${[...places.map((x) => `${esc(x.name)} ${x.qty}`), ...rest].join(' · ')}</div>`;
}

/** Move pieces from one place to another. @param {Prod} p @param {ProdVariant} v @param {() => Promise<void>} done @returns {void} */
function prodlMoveDialog(p, v, done) {
  const from = [...(v.places || []), ...(v.unplaced > 0 ? [{ id: 0, name: 'ohne Ort', qty: v.unplaced }] : [])];
  if (!from.length) { toast('Es liegt nichts da, was du umlagern kannst'); return; }
  const options = from.map((x) => `<option value="${x.id}">${x.qty} Stück · ${esc(x.name)}</option>`).join('');
  formOpenModal({ title: `${p.name}: umlagern`, submitLabel: 'Speichern',
    body: `<div class="form-grid"><label class="field full">Von<select name="from_id">${options}</select></label>
      <label class="field full">Nach<select name="to_id">${prodlOptions(null, 'ohne Ort')}</select></label>
      <label class="field">Stück<input name="qty" inputmode="numeric" required value="1"></label></div>`,
    /** Save the move. @param {Record<string, any>} d @returns {Promise<void>} */
    async onSubmit(d) {
      await api('POST', `products/${p.id}/transfer`, { ...d, variant_id: v.id });
      toast('Umgelagert');
      await done();
    } });
}

/** One line of the count: product, what the app thinks, input. @param {Prod} p @param {ProdVariant} v @param {number} there @returns {string} HTML */
const prodlCountRow = (p, v, there) => `<label class="field full">${esc(p.name)}${v.name ? ` · ${esc(v.name)}` : ''} <small class="muted">laut App ${there}</small>
  <input data-prodlcount="${v.id}" inputmode="numeric" placeholder="${there}"></label>`;

/** The lines of the count: first what lies there, then the rest. @param {Prod[]} products @param {number} placeId @returns {string} HTML */
function prodlCountRows(products, placeId) {
  const all = products.flatMap((p) => p.variants.map((v) => ({ p, v, there: (v.places || []).find((x) => x.id === placeId)?.qty || 0 })));
  return all.sort((a, b) => Number(b.there > 0) - Number(a.there > 0)).map((x) => prodlCountRow(x.p, x.v, x.there)).join('');
}

/** Count the finished pieces of a place; only filled lines count. @param {number} placeId @param {() => void} done @returns {Promise<void>} */
async function prodlCountDialog(placeId, done) {
  const { products } = await api('GET', 'products');
  if (!products.length) { toast('Leg zuerst unter „Fertige Teile“ ein Produkt an'); return; }
  formOpenModal({ title: `${locById(placeId)?.name || 'Lagerort'}: zählen`, submitLabel: 'Speichern',
    body: `<p class="muted small">Trag ein, was du gezählt hast. Leere Zeilen bleiben, wie sie sind.</p><div class="form-grid">${prodlCountRows(products, placeId)}</div>`,
    /** Send the counted numbers. @returns {Promise<false|void>} */
    async onSubmit() {
      const counts = $$('#modal [data-prodlcount]').map((el) => /** @type {HTMLInputElement} */ (el)).filter((el) => el.value.trim() !== '')
        .map((el) => ({ variant_id: Number(el.dataset.prodlcount), qty: el.value.trim() }));
      if (!counts.length) throw new Error('Trag mindestens eine Zahl ein');
      const { changed } = await api('POST', 'products/count', { location_id: placeId, counts });
      toast(changed ? `${changed} ${changed === 1 ? 'Bestand' : 'Bestände'} angepasst` : 'Alles stimmt');
      done();
    } });
}
