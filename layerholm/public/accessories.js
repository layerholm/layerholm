'use strict';
/* Layerholm – accessories stock (accessories page, tab Stock › Accessories, feature “accessories”, server: lib/inventory/accessories.js):
   accessories, spare parts, tools and consumables from the costs with stock – pieces per pack, storage location, in
   use at printer X, used up. Taking out, pack content and merging only change the stock; the expense
   stays the one cost item. Small parts (screws, magnets with a minimum quantity) stay on the small-parts page.
   Depends on: basics.js (api, esc, fmtEur, fmtDate, toast, fail, state, store, view, me), forms.js (formOpenModal),
   calibration.js (calibNormName, calibFindById, calibLoadPage, CALIB_MODAL_SWITCH_MS), costs.js (costsUi), router.js. */
// Prefix: acc (accessories stock) – global names of this file are called acc… or ACC_… (tools/global-names.mjs checks this)

/**
 * Stock row of an item (GET accessories)
 * @typedef {object} AccessoryRow
 * @property {number} id
 * @property {number} qty
 * @property {'stock'|'in_use'|'gone'} state
 * @property {string|null} location
 * @property {number|null} printer_id
 * @property {string|null} printer_name
 * @property {string|null} note
 */
/**
 * Accessories item: cost item (head) with merged purchases and stock
 * @typedef {object} AccessoryItem
 * @property {number} id
 * @property {string} date
 * @property {string} category
 * @property {string} description
 * @property {string|null} shop
 * @property {string|null} notes
 * @property {string|null} order_no
 * @property {string|null} warranty_until
 * @property {number} pack_qty
 * @property {number} price_total  price of all packs
 * @property {number} pack_total  pieces of all packs
 * @property {number} unit_price  unit price to the cent
 * @property {{ id: number, date: string, shop: string|null, order_no: string|null }|null} purchase  goods receipt
 * @property {AccessoryRow[]} rows
 * @property {Array<{ id: number, date: string, price: number, pack_qty: number, shop: string|null, order_no: string|null }>} purchases
 * @property {{ stock: number, in_use: number, gone: number, stock_value: number }} counts
 */

const accUi = { q: '', cat: '', place: '', all: false };
/** Stored filter; the old keys for location and “all” (until 17.12.2026) are adopted once. @param {Record<string, any>} s @returns {Record<string, any>} */
const accStoredUi = (s) => ({ q: s.q, cat: s.cat, place: legacyStored('accUi', s, 'place'), all: legacyStored('accUi', s, 'all') });
try {
  for (const [k, v] of Object.entries(accStoredUi(store.get('accessoriesUi', {})))) if (typeof v === typeof accUi[/** @type {'q'} */ (k)]) /** @type {any} */ (accUi)[k] = v;
} catch { /* without storage: default filter */ }
const ACC_STATE_LABEL = { stock: 'im Lager', in_use: 'in Benutzung', gone: 'aufgebraucht/entsorgt' };
// the goods receipt appends “(10 pieces)” – for the “same accessory?” comparison it is stripped
const ACC_PACK_SUFFIX = /(?<!\s)\s*\(\d+\s*St(ü|ue)ck\)\s*$/i;
/** @type {AccessoryItem[]} last loaded items */
let accItems = [];
/** @type {string[]} categories of the accessories stock (from the server) */
let accCategories = [];

/** May the account write? (like costs: not “view only”, not guest) @returns {boolean} */
const accMayEdit = () => !me || me.areas?.stock === true || (me.role !== 'view' && me.areas?.stock !== false);
/** Name for comparing duplicate items. @param {string} name @returns {string} */
const accNormName = (name) => calibNormName(String(name || '').replace(ACC_PACK_SUFFIX, ''));
/** Is anything left (in stock or in use)? @param {AccessoryItem} it @returns {boolean} */
const accIsActive = (it) => it.counts.stock + it.counts.in_use > 0;
/** Storage locations where pieces of the item lie. @param {AccessoryItem} it @returns {string[]} */
const accLocationsOf = (it) => [...new Set(it.rows.filter((r) => r.state === 'stock' && r.qty > 0 && r.location).map((r) => r.location))];
/** Remember the filter. @returns {void} */
const accSaveUi = () => { try { store.set('accessoriesUi', accUi); } catch { /* without storage: the filter only applies until the next reload */ } };

/**
 * Does the item match search, category, storage location and the “also used up” switch?
 * @param {AccessoryItem} it
 * @param {string} q search text, lower case
 * @returns {boolean}
 */
function accMatches(it, q) {
  if (!accUi.all && !accIsActive(it)) return false;
  if (accUi.cat && it.category !== accUi.cat) return false;
  if (accUi.place && !accLocationsOf(it).includes(accUi.place)) return false;
  const hay = [it.description, it.category, it.shop, it.notes, it.order_no, ...accLocationsOf(it), ...it.rows.map((r) => r.printer_name)].join(' ').toLowerCase();
  return !q || q.split(/\s+/).every((w) => hay.includes(w));
}

/**
 * Short form of the stock: “3 in stock · 1 in use (X1C)”.
 * @param {AccessoryItem} it
 * @returns {string} HTML
 */
function accCountsHtml(it) {
  const used = it.rows.filter((r) => r.state === 'in_use' && r.qty > 0);
  const where = [...new Set(used.map((r) => r.printer_name).filter(Boolean))].join(', ');
  const parts = [it.counts.in_use ? `${it.counts.in_use} in Benutzung${where ? ` (${esc(where)})` : ''}` : '',
    it.counts.gone ? `<span class="muted">${it.counts.gone} aufgebraucht</span>` : ''].filter(Boolean);
  return parts.join(' · ');
}

/**
 * One row of the list.
 * @param {AccessoryItem} it
 * @returns {string} HTML
 */
function accRowHtml(it) {
  const locations = accLocationsOf(it);
  const perPiece = it.pack_total > 1 && it.unit_price !== undefined;
  const info = [esc(it.category), locations.length ? `${iconHtml('pin')} ${esc(locations.join(', '))}` : '', perPiece ? `${fmtEur(it.unit_price)}/Stk` : fmtPaid(it.price_total)]
    .filter(Boolean).join(' · ');
  const counts = accCountsHtml(it);
  return `<div class="item" data-zubid="${it.id}" ${PRESSABLE} data-css="cursor:pointer"><span class="grow" data-css="min-width:0"><b>${esc(it.description)}</b>
      <div class="line2">${info}${counts ? ` · ${counts}` : ''}</div></span>
      <b data-css="min-width:3.5em;text-align:right">${it.counts.stock} <small class="muted">/ ${it.pack_total} Stk</small></b></div>`;
}

/**
 * Hint about duplicate items (same name) – they can be merged.
 * @param {AccessoryItem[]} items
 * @returns {string} HTML
 */
function accDuplicatesHtml(items) {
  const seen = new Set(), dup = new Set();
  for (const it of items.filter(accIsActive)) {
    const k = accNormName(it.description);
    if (seen.has(k)) dup.add(it.description.replace(ACC_PACK_SUFFIX, ''));
    seen.add(k);
  }
  if (!dup.size || !accMayEdit()) return '';
  return `<div class="notice info stack" data-css="cursor:default">⇄ Mehrfach gekauft: ${[...dup].map(esc).join(', ')}<span>Posten antippen › „Zusammenlegen …“:
    Dann stehen Bestand und Stückpreis in einer Zeile. In der Liste bleiben es getrennte Ausgaben.</span></div>`;
}

/**
 * Filter: category chips, location selection, search, “also used up”.
 * @returns {string} HTML
 */
function accFilterHtml() {
  const cats = [...new Set(accItems.map((it) => it.category))].sort((a, b) => a.localeCompare(b, 'de'));
  const chip = (v, l) => `<button type="button" class="chip${accUi.cat === v ? ' on' : ''}" data-zubcat="${esc(v)}">${esc(l)}</button>`;
  const locations = [...new Set([...(state.accessoryLocations || []).map((l) => l.name), ...(state.locations || []).map((l) => l.name), ...accItems.flatMap(accLocationsOf)])];
  return `<div class="chips wrap" data-css="margin-bottom:8px">${chip('', 'Alle')}${cats.map((c) => chip(c, c)).join('')}</div>
    <div class="row" data-css="gap:8px;flex-wrap:wrap;margin-bottom:8px">
      <input type="search" id="accessories-q" aria-label="Zubehör suchen" placeholder="Suchen: Artikel, Shop, Drucker …" value="${esc(accUi.q)}" data-css="flex:1;min-width:150px">
      <select id="accessories-location" aria-label="Lagerort"><option value="">📍 alle Lagerorte</option>
        ${locations.map((o) => `<option${accUi.place === o ? ' selected' : ''}>${esc(o)}</option>`).join('')}</select>
      <label class="check"><input type="checkbox" id="accessories-all"${accUi.all ? ' checked' : ''}> auch aufgebrauchte</label></div>`;
}

/**
 * Page skeleton; the list is filled by accDrawList.
 * @returns {string} HTML
 */
function accPageHtml() {
  const add = accMayEdit() ? '<button type="button" class="btn primary block" id="accessories-add" data-css="margin-bottom:12px">＋ Zubehör</button>' : '';
  return `${add}${accFilterHtml()}${accDuplicatesHtml(accItems)}<div class="card" id="accessories-list"></div>`
    + foldHowtoHtml(`Hier steht alles aus ${featPageLink('#costs', 'Ausgaben')}
      und „Ware einbuchen“ der Kategorien
      ${esc(accCategories.join(', '))}
      mit Bestand. Packungen mit mehreren Stück: Stückpreis = Packungspreis ÷ Stück; „Entnehmen“ bucht einzelne Stück in Benutzung (an einem Drucker) oder als
      aufgebraucht. Schrauben, Magnete & Co. mit Mindestmenge gehören zu den ${featPageLink('#small-parts', 'Kleinteilen')}.`);
}

/** Draw the list according to the filters. @returns {void} */
function accDrawList() {
  const q = accUi.q.trim().toLowerCase();
  const list = accItems.filter((it) => accMatches(it, q));
  const empty = accItems.length ? 'Nichts gefunden.' : 'Noch kein Zubehör. Lege es oben mit „＋ Zubehör“ oder über „Ware einbuchen“ an.';
  $('#accessories-list').innerHTML = list.length ? list.map(accRowHtml).join('') : `<div class="empty">${empty}</div>`;
  $$('[data-zubid]', view).forEach((row) => row.addEventListener('click', () => accDetailDialog(calibFindById(accItems, row.dataset.zubid))));
}

/** Wire up the filters and the “add accessories” button. @returns {void} */
function accWirePage() {
  $$('[data-zubcat]', view).forEach((b) => b.addEventListener('click', () => {
    accUi.cat = accUi.cat === b.dataset.zubcat ? '' : b.dataset.zubcat; accSaveUi();
    $$('[data-zubcat]', view).forEach((x) => x.classList.toggle('on', x.dataset.zubcat === accUi.cat));
    accDrawList();
  }));
  $('#accessories-q').addEventListener('input', (e) => { accUi.q = /** @type {HTMLInputElement} */ (e.target).value; accSaveUi(); accDrawList(); });
  selectionField('#accessories-location').addEventListener('change', (e) => { accUi.place = /** @type {HTMLSelectElement} */ (e.target).value; accSaveUi(); accDrawList(); });
  $('#accessories-all').addEventListener('change', (e) => { accUi.all = /** @type {HTMLInputElement} */ (e.target).checked; accSaveUi(); accDrawList(); });
  $('#accessories-add')?.addEventListener('click', accNewDialog);
}

/** Accessories page (Stock › Accessories); ?id=… opens the item right away. @param {URLSearchParams} [qs] @returns {Promise<void>} */
async function renderAccessories(qs) {
  routerSetTitle('Zubehör'); routerSetTopinfo('');
  if (!feat('accessories')) {
    view.innerHTML = '<div class="empty">Das Zubehör-Lager ist ausgeschaltet.<br>' + `${featSwitchHtml('#settings')}</div>`;
    return;
  }
  const data = await calibLoadPage(() => api('GET', 'accessories'));
  if (!data) return;
  accItems = data.items; accCategories = data.categories;
  routerSetTopinfo(`${accItems.filter(accIsActive).length} Posten`);
  view.innerHTML = accPageHtml();
  accDrawList();
  accWirePage();
  const open = qs && qs.get('id') ? accItems.find((it) => it.id === Number(qs.get('id')) || it.purchases.some((k) => k.id === Number(qs.get('id')))) : null;
  if (open) accDetailDialog(open);
}

/** Close the open window and open another one shortly after (formOpenModal would otherwise close it again right away). @param {() => void} next @returns {void} */
function accSwitchDialog(next) {
  /** @type {HTMLDialogElement} */ ($('#modal')).close();
  setTimeout(next, CALIB_MODAL_SWITCH_MS);
}

/**
 * Purchase details: date, shop, price, pieces, goods receipt, warranty, note; several purchases as a list.
 * @param {AccessoryItem} it
 * @returns {string} HTML
 */
function accPurchaseHtml(it) {
  const p = it.purchase;
  const receipt = p ? `<div>${iconHtml('invoices')} Eingebucht am ${fmtDate(p.date)}${p.order_no ? ` · Bestellnr. ${esc(p.order_no)}` : ''} · ${
    featPageLink('#goods-receipt', 'Ware einbuchen')}</div>` : '';
  const purchases = it.purchases.length > 1 ? `<div class="line2">${it.purchases.length} Käufe zusammengelegt: ${it.purchases.map((k) => `${fmtDate(k.date)} ${k.pack_qty} Stk
    ${fmtPaid(k.price)}`).map(esc).join(' · ')}</div>` : '';
  const paid = it.price_total === undefined ? '' : `${fmtEur(it.price_total)} für `;
  return `<div class="small" data-css="margin-bottom:8px">
      <div>Gekauft ${fmtDate(it.date)}${it.shop ? ` bei ${esc(it.shop)}` : ''} · ${paid}${it.pack_total} Stück${it.pack_total > 1 && it.unit_price !== undefined
        ? ` · <b>${fmtEur(it.unit_price)}</b> je Stück` : ''}</div>${purchases}${receipt}
      ${it.warranty_until ? `<div>Garantie bis ${fmtDate(it.warranty_until)}</div>` : ''}${it.notes ? `<div class="muted">${esc(it.notes)}</div>` : ''}
      <div><button type="button" class="linkbtn" id="accessories-costs" data-route="costs" data-leave="ask">in Ausgaben ansehen</button></div></div>`;
}

/**
 * Stock rows with an edit button for corrections.
 * @param {AccessoryItem} it
 * @returns {string} HTML
 */
function accRowsHtml(it) {
  const edit = accMayEdit();
  const value = it.counts.stock_value === undefined ? '' : ` · Wert ${fmtEur(it.counts.stock_value)}`;
  return `<div class="section-title"><span>Bestand</span><span>${it.counts.stock} im Lager${value}</span></div>
    <div class="card">${it.rows.map((r) => `<div class="item"><span class="grow"><b>${r.qty} Stk</b> ${esc(ACC_STATE_LABEL[r.state] || r.state)}${r.location
      ? ` · ${iconHtml('pin')} ${esc(r.location)}` : ''}${r.printer_name ? ` · ${iconHtml('printer')} ${esc(r.printer_name)}` : ''}${r.note ? `<div class="line2">${
        esc(r.note)}</div>` : ''}</span>
      ${edit ? `<button type="button" class="btn sm" data-zubrow="${r.id}" data-leave="ask"
        title="Zeile korrigieren" aria-label="Zeile korrigieren">✎</button>` : ''}</div>`).join('')}</div>`;
}

/**
 * Fields state, location, printer, note (take out and correct row).
 * @param {{ state?: string, location?: string|null, printer_id?: number|null, note?: string|null }} v preset
 * @returns {string} HTML
 */
function accTargetFieldsHtml(v) {
  const opt = (val, label, sel) => `<option value="${esc(val)}"${sel ? ' selected' : ''}>${esc(label)}</option>`;
  const states = Object.entries(ACC_STATE_LABEL).map(([k, l]) => opt(k, l, k === (v.state || 'in_use'))).join('');
  const names = [...(state.accessoryLocations || []), ...(state.locations || [])].map((l) => l.name);
  const locations = (!v.location || names.includes(v.location) ? names : [...names, v.location]).map((n) => opt(n, n, n === v.location)).join('');
  const prs = printersShown(state.printers, v.printer_id).map((p) => opt(String(p.id), p.name, p.id === v.printer_id)).join('') + formPrinterKept(v.printer_id);
  return `<label class="field">Zustand<select name="state">${states}</select></label>
    <label class="field">Lagerort (im Lager)<select name="location"><option value="">–</option>${locations}</select></label>
    <label class="field">Drucker (in Benutzung)<select name="printer_id"><option value="">–</option>${prs}</select></label>
    <label class="field full">Notiz<input name="note" value="${esc(v.note || '')}" maxlength="300"></label>`;
}

/**
 * Content of the detail window; writers also see “take out / rebook” and the buttons for pack and merge.
 * @param {AccessoryItem} it
 * @returns {string} HTML
 */
function accDetailHtml(it) {
  if (!accMayEdit()) return accPurchaseHtml(it) + accRowsHtml(it);
  const from = it.rows.filter((r) => r.qty > 0).map((r) => `<option value="${r.id}"${r.state === 'stock' ? ' selected' : ''}>${r.qty} Stk ${esc(
    ACC_STATE_LABEL[r.state])}${r.location ? ` · ${esc(r.location)}` : ''}${r.printer_name ? ` · ${esc(r.printer_name)}` : ''}</option>`).join('');
  return `${accPurchaseHtml(it)}${accRowsHtml(it)}
    <div class="btn-row" data-css="margin:8px 0"><button type="button" class="btn sm" id="accessories-rename" data-leave="ask">✎ Bezeichnung …</button>
      <button type="button" class="btn sm" id="accessories-pack" data-leave="ask">Stück je Packung …</button>
      <button type="button" class="btn sm" id="accessories-merge" data-leave="ask">⇄ Zusammenlegen …</button></div>
    <div class="section-title"><span>Entnehmen / umbuchen</span></div>
    <div class="form-grid"><label class="field">Anzahl<input name="qty" inputmode="numeric" value="1"></label>
      <label class="field">aus<select name="from">${from}</select></label>${accTargetFieldsHtml({})}</div>`;
}

/**
 * Take the item into the list after a change and redraw.
 * @param {AccessoryItem} it from the server
 * @returns {void}
 */
function accTakeOver(it) {
  const i = accItems.findIndex((x) => x.id === it.id);
  if (i >= 0) accItems[i] = it; else accItems.unshift(it);
  if ($('#accessories-list')) accDrawList();
}

/** To the costs page, filtered by category and description of the item. @param {AccessoryItem} it @returns {void} */
function accShowInCosts(it) {
  costsUi.cat = it.category;
  costsUi.q = it.description;
  store.set('costsUi', costsUi);
  /** @type {HTMLDialogElement} */ ($('#modal')).close();
  location.hash = '#costs';
}

/**
 * Detail window of an item: purchase, stock, take out; buttons for pack, merge, correct row.
 * @param {AccessoryItem|undefined} it
 * @returns {void}
 */
function accDetailDialog(it) {
  if (!it) return;
  const edit = accMayEdit();
  formOpenModal({ title: it.description, submitLabel: edit ? 'Umbuchen' : 'Schließen', body: accDetailHtml(it),
    /**
     * Rebook accessories (only with edit permission).
     * @param {Object<string, any>} d form values
     * @returns {Promise<void>}
     */
    async onSubmit(d) {
      if (!edit) return;
      accTakeOver(await api('POST', `accessories/${it.id}/withdrawal`, d));
      toast('Umgebucht');
    } });
  $('#accessories-costs').addEventListener('click', () => accShowInCosts(it));
  if (!edit) return;
  $('#accessories-rename').addEventListener('click', () => accSwitchDialog(() => accRenameDialog(it)));
  $('#accessories-pack').addEventListener('click', () => accSwitchDialog(() => accPackDialog(it)));
  $('#accessories-merge').addEventListener('click', () => accSwitchDialog(() => accMergeDialog(it)));
  $$('#modal [data-zubrow]').forEach((b) => b.addEventListener('click', () => accSwitchDialog(() => accRowDialog(it, calibFindById(it.rows, b.dataset.zubrow)))));
}

/** Correct a stock row (quantity, state, location, printer, note). @param {AccessoryItem} it @param {AccessoryRow|undefined} row @returns {void} */
function accRowDialog(it, row) {
  if (!row) return;
  formOpenModal({ title: `${it.description}: Bestand korrigieren`, submitLabel: 'Speichern',
    body: `<div class="form-grid"><label class="field">Anzahl<input name="qty" inputmode="numeric" value="${row.qty}"></label>${accTargetFieldsHtml(row)}</div>`,
    /**
     * Correct the stock of a storage location.
     * @param {Object<string, any>} d form values (qty, target)
     * @returns {Promise<false|void>}
     */
    async onSubmit(d, form) {
      /** All stock rows as the server holds them now. @returns {Promise<any>} */
      const rows = () => api('GET', 'accessories').then((r) => r.items.flatMap((/** @type {any} */ x) => x.rows));
      const edit = await formChangesCheck(form, { build: (x) => x, seen: row, load: () => formChangesRow(rows(), row.id) });
      if (!edit) return false;
      if (Object.keys(edit.body).length) accTakeOver(await api('PUT', `accessories/${it.id}/stock/${row.id}`, formChangesMerged(d, edit)));
      toast('Gespeichert');
    } });
}

/** Save the piece count; asks if it was changed elsewhere. @returns {Promise<boolean>} false = stay in the window */
async function accSavePack(it, d) {
  /** The value as the server holds it now. */
  const load = async () => (await accCurrent(it.id))?.pack_qty || 1;
  if (!await formChangesOne('Stück je Packung', { typed: Number(d.pack_qty), seen: it.pack_qty || 1, load })) return false;
  accTakeOver(await api('PUT', `accessories/${it.id}`, d));
  return true;
}
/** One item as the server holds it now. @param {number} id @returns {Promise<any>} */
const accCurrent = async (id) => (await api('GET', 'accessories')).items.find((/** @type {any} */ x) => x.id === id);

/** Change the description of the item; it also applies in costs and analysis (one item). @param {AccessoryItem} it @returns {void} */
function accRenameDialog(it) {
  formOpenModal({ title: 'Bezeichnung ändern', submitLabel: 'Speichern',
    body: `<p class="small muted" data-css="margin-top:0">Der Name ist die Bezeichnung der Ausgabe. Die neue Bezeichnung steht auch unter Ausgaben und in der Auswertung.</p>
      <label class="field full">Bezeichnung<input name="description" required maxlength="2000" value="${esc(it.description)}"></label>`,
    /**
     * Save the new description.
     * @param {Object<string, any>} d form values (description)
     * @returns {Promise<boolean|void>}
     */
    async onSubmit(d) {
      if (d.description !== it.description) {
        /** The value as the server holds it now. */
        const load = async () => (await accCurrent(it.id))?.description;
        if (!await formChangesOne('Bezeichnung', { typed: d.description, seen: it.description, load })) return false;
        accTakeOver(await api('PUT', `accessories/${it.id}`, { description: d.description }));
      }
      toast('Gespeichert');
    } });
}

/** Change pieces per pack; the unit price is recalculated from it, the difference goes into or out of stock. @param {AccessoryItem} it @returns {void} */
function accPackDialog(it) {
  formOpenModal({ title: 'Stück je Packung', submitLabel: 'Speichern',
    body: `<p class="small muted" data-css="margin-top:0">${esc(it.description)} · ${fmtEur(it.price_total)}. Trage ein, wie viele Stück in der Packung waren. Daraus
      berechnet die App den Stückpreis; die Ausgabe in der Liste bleibt gleich.</p>
      <label class="field">Stück<input name="pack_qty" inputmode="numeric" value="${it.pack_qty || 1}"></label>
      <p class="small" id="accessories-pack-info"></p>`,
    /**
     * Save the piece count of the pack.
     * @param {Object<string, any>} d form values (pack_qty)
     * @returns {Promise<boolean|void>}
     */
    async onSubmit(d) {
      if (Number(d.pack_qty) !== (it.pack_qty || 1) && !await accSavePack(it, d)) return false;
      toast('Gespeichert');
    } });
  const input = inputEl('#modal [name="pack_qty"]');
  /** Unit-price preview: all purchases of the item, with the new piece count of this pack. */
  const show = () => {
    const n = parseNum(input.value) || 0, total = it.pack_total - (it.pack_qty || 1) + n;
    $('#accessories-pack-info').textContent = n > 0 && total > 0 ? `Stückpreis ${fmtEur(Math.round((it.price_total / total) * 100) / 100)}` : '';
  };
  input.addEventListener('input', show);
  show();
}

/** Merge an item into another one (same names offered first). @param {AccessoryItem} it @returns {void} */
function accMergeDialog(it) {
  const same = (x) => accNormName(x.description) === accNormName(it.description);
  const others = accItems.filter((x) => x.id !== it.id).sort((a, b) => Number(same(b)) - Number(same(a)) || a.description.localeCompare(b.description, 'de'));
  if (!others.length) { toast('Kein anderer Posten vorhanden'); return; }
  const options = others.map((x) => `<option value="${x.id}">${x.counts.stock}/${x.pack_total} Stk · ${esc(x.description)}${same(x) ? ' (gleicher Name)' : ''}</option>`).join('');
  formOpenModal({ title: `⇄ „${it.description}“ zusammenlegen`, submitLabel: 'Zusammenlegen',
    body: `<p class="small muted" data-css="margin-top:0">Für mehrfach gekauftes Zubehör. Die App addiert den Bestand und mittelt den Stückpreis aus allen Käufen
      (Summe der Preise ÷ Summe der Stück). Unter Ausgaben bleiben es getrennte Einträge, nichts zählt doppelt.</p>
      <label class="field full">In diesen Posten<select name="into">${options}</select></label>`,
    /**
     * Merge accessories into the chosen item.
     * @param {Object<string, any>} d form values (into)
     * @returns {Promise<void>}
     */
    async onSubmit(d) {
      const merged = await formChangesOvertaken(() => api('POST', `accessories/${it.id}/merge`, { into: Number(d.into) }), renderAccessories);
      if (!merged) return;
      accItems = accItems.filter((x) => x.id !== it.id);
      accTakeOver(merged);
      toast(`Zusammengelegt: ${merged.counts.stock} Stk im Lager · ${fmtEur(merged.unit_price)}/Stk`);
    } });
}

/**
 * Form “new accessories” (fields like costs, plus pieces per pack and storage location).
 * @returns {string} HTML
 */
function accNewFormHtml() {
  const cats = accCategories.map((c) => `<option${c === (accUi.cat || 'Zubehör') ? ' selected' : ''}>${esc(c)}</option>`).join('');
  const locations = [...(state.accessoryLocations || []), ...(state.locations || [])]
    .map((l) => `<option${l.name === accUi.place ? ' selected' : ''}>${esc(l.name)}</option>`).join('');
  return `<div class="form-grid">
      <label class="field full">Was?<input name="description" required placeholder="z. B. Düsenreinigungsnadeln"></label>
      <label class="field">Kategorie<select name="category">${cats}</select></label>
      <label class="field">Datum<input type="date" name="date" value="${today()}"${dateAttrs()} required></label>
      <label class="field">Preis der Packung (€)<input name="price" inputmode="decimal" required></label>
      ${feat('purchase_vat') ? vatFieldHtml({}) : ''}
      <label class="field">Stück je Packung<input name="pack_qty" inputmode="numeric" value="1"></label>
      <label class="field">Shop<input name="shop" list="dl-shop"></label>
      <label class="field">Lagerort<select name="location"><option value="">–</option>${locations}</select></label>
      <label class="field full">Notiz<input name="notes"></label>
      <p class="small muted field full" id="accessories-new-info"></p></div>`;
}

/** Create new accessories (becomes a cost item like on the costs page). @returns {void} */
function accNewDialog() {
  formOpenModal({ title: 'Neues Zubehör', submitLabel: 'Anlegen', body: accNewFormHtml(),
    /**
     * Create new accessories.
     * @param {Object<string, any>} d form values
     * @returns {Promise<void>}
     */
    async onSubmit(d) {
      accTakeOver(await api('POST', 'accessories', d));
      toast('Angelegt, steht auch unter Ausgaben');
    } });
  const price = inputEl('#modal [name="price"]'), qty = inputEl('#modal [name="pack_qty"]');
  /** Unit-price preview. */
  const show = () => {
    const p = parseMoney(price.value) || 0, n = parseNum(qty.value) || 0;
    $('#accessories-new-info').textContent = p > 0 && n > 1 ? `Stückpreis ${fmtEur(Math.round((p / n) * 100) / 100)}` : '';
  };
  price.addEventListener('input', show);
  qty.addEventListener('input', show);
}

ROUTES.accessories = renderAccessories;
