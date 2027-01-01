'use strict';
/* Layerholm – shop orders from a file (#shop-orders): choose the file, look at the preview, create projects with a click.
   The server keeps the file only in memory and sends no buyer data here. */
// Prefix: shimp – global names of this file are called shimp… or SHIMP_…

/**
 * One order of the preview (lib/util/shop-preview.js)
 * @typedef {object} ShimpOrder
 * @property {string} no
 * @property {string} date
 * @property {Array<{ title: string, variant: string, key: string, qty: number, price: number|null, variant_id: number|null }>} items
 * @property {number} count
 * @property {number|null} total
 * @property {number|null} revenue
 * @property {number|null} shipping
 * @property {string} country
 * @property {boolean} paid
 * @property {boolean} shipped
 * @property {string[]} flags
 * @property {string[]} warnings
 * @property {boolean} wish
 * @property {'new'|'exists'|'trash'|'deleted'|'other'} state
 * @property {boolean} preselect
 */

const SHIMP_PAGE = 100;
const SHIMP_FLAGS = { cancelled: 'storniert', refunded: 'erstattet', unpaid: 'unbezahlt', broken: 'Zeile unvollständig' };
/** Why an order is not ticked although nothing is wrong with it. */
const SHIMP_STATE_NOTE = { trash: 'Liegt im Papierkorb. Stell das Projekt dort wieder her, sonst entsteht ein zweites. ',
  deleted: 'Schon einmal eingelesen, das Projekt ist gelöscht. ', other: 'Gleiche Nummer, andere Bestellung? Datum oder Betrag weichen ab. ' };
const SHIMP_BETA = 'Beta, mit nachgebauten Dateien geprüft, nicht mit einem echten Shop.';
/** What the person has chosen in the preview. */
const shimpUi = { /** @type {any} */ data: null, /** @type {Set<string>} */ chosen: new Set(), /** @type {Record<string, number>} */ assign: {},
  /** @type {Record<string, string>} */ eur: {}, buyers: false, shown: SHIMP_PAGE };

/** POST to the shop import. @param {string} action @param {any} [body] @returns {Promise<any>} */
const shimpPost = (action, body = {}) => api('POST', `shop-orders/${action}`, body);

/** The page "Shop-Bestellungen einlesen". @returns {Promise<void>} */
async function renderShopOrders() {
  routerSetTitle(matchMedia('(max-width: 480px)').matches ? 'Shop-Bestellungen' : 'Shop-Bestellungen einlesen'); // fits beside the buttons on a phone
  routerSetTopinfo('');
  Object.assign(shimpUi, { data: null, buyers: false });
  view.innerHTML = `<p class="muted small" data-css="margin:0 2px 8px"><b>${SHIMP_BETA}</b></p>
    <div class="card" data-css="padding:12px 14px;margin-bottom:12px">
      <p class="small" data-css="margin:0 0 8px">Lade die Bestelldatei aus Etsy, Shopify oder eBay hoch, oder eine eigene CSV-Datei. Du siehst zuerst eine Vorschau.
        Die Datei speichert die App nicht.</p>
      <input type="file" id="shimp-file" accept=".csv,.txt,.tsv,.xlsx" hidden>
      <button type="button" class="btn primary block" id="shimp-pick">Datei wählen</button>
    </div><div id="shimp-last"></div><div id="shimp-preview"></div>`;
  $('#shimp-pick').addEventListener('click', () => inputEl('#shimp-file').click());
  importOnFilePicked(inputEl('#shimp-file'), (file) => shimpUpload(file, ''));
  await shimpShowLast();
}

/** The newest import with its way back. @returns {Promise<void>} */
async function shimpShowLast() {
  const { count } = await shimpPost('last');
  const box = $('#shimp-last');
  box.innerHTML = count ? `<button type="button" class="btn block" id="shimp-undo" data-css="margin-bottom:12px">Letzten Import zurücknehmen (${count})</button>` : '';
  if (count) $('#shimp-undo').addEventListener('click', lockedClick(() => shimpUndo()));
}

/** Take the newest import back. @returns {Promise<void>} */
async function shimpUndo() {
  if (!confirm('Den letzten Import zurücknehmen? Projekte, an denen nichts geändert wurde, verschwinden.')) return;
  const { removed, kept } = await shimpPost('undo');
  toast(kept ? `${removed} zurückgenommen, ${kept} geändert und behalten` : `${removed} zurückgenommen`);
  await shimpShowLast();
}

/** Send a file and show what is in it. @param {File} file @param {string} withToken add to this preview (second Etsy file) @returns {Promise<void>} */
async function shimpUpload(file, withToken) {
  const query = `name=${encodeURIComponent(file.name)}${withToken ? `&with=${withToken}` : ''}`;
  shimpShow(await importPostFile(`/api/shop-orders/preview?${query}`, file, 'text/csv'));
}

/** Take over a preview of the server: what is new is preselected. @param {any} data @returns {void} */
function shimpShow(data) {
  Object.assign(shimpUi, { data, chosen: new Set((data.orders || []).filter((o) => o.preselect).map((o) => o.no)), assign: {}, eur: {}, shown: SHIMP_PAGE });
  if (data.needColumns) shimpColumns(data);
  else shimpRender();
}

/** "Andere Datei": which column is what. @param {any} data @returns {void} */
function shimpColumns(data) {
  /** The columns of the file as choices for one field. */
  const option = (/** @type {string} */ field) => `<option value="">–</option>${data.header.map((h, i) => `<option value="${i}"${
    data.mapping[field] === i ? ' selected' : ''}>${esc(h || `Spalte ${i + 1}`)}</option>`).join('')}`;
  $('#shimp-preview').innerHTML = `<form class="card" id="shimp-cols" data-css="padding:12px 14px">
    <p class="small" data-css="margin:0 0 8px"><b>Andere Datei:</b> Ordne die Spalten zu. Die App merkt sich das für Dateien mit diesen Spalten.</p>
    <label class="field">Name des Shops<input name="channel" maxlength="40" value="${esc(data.channel)}" placeholder="z. B. Kleinanzeigen"></label>
    ${Object.entries(data.fields).map(([field, label]) => `<label class="field" data-css="margin-top:8px">${esc(label)}${data.required.includes(field) ? ' *' : ''}
      <select name="col_${field}">${option(field)}</select></label>`).join('')}
    <button type="submit" class="btn primary block" data-css="margin-top:12px">Vorschau zeigen</button></form>`;
  $('#shimp-cols').addEventListener('submit', lockedSubmit((ev) => shimpSendColumns(/** @type {HTMLFormElement} */ (ev.target))));
}

/** Send the chosen columns. @param {HTMLFormElement} form @returns {Promise<void>} */
async function shimpSendColumns(form) {
  const values = [...new FormData(form)];
  const mapping = Object.fromEntries(values.filter(([k, v]) => k.startsWith('col_') && v !== '').map(([k, v]) => [k.slice('col_'.length), Number(v)]));
  shimpShow(await shimpPost('reread', { token: shimpUi.data.token, mapping, channel: String(new FormData(form).get('channel') || '') }));
}

/** Amount in the currency of the file. @param {number|null} n @returns {string} */
const shimpMoney = (n) => {
  if (n === null) return '–';
  if (shimpUi.data.currency === 'EUR') return fmtEur(n);
  return `${n.toLocaleString('de-DE', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} ${shimpUi.data.currency || ''}`;
};

/** Questions and hints above the orders. @param {any} d @returns {string} HTML */
function shimpQuestionsHtml(d) {
  const etsy = d.format === 'etsy-items' || d.format === 'etsy-orders';
  const currencies = [...new Set(['EUR', 'USD', 'GBP', 'CHF', ...d.fileCurrencies])];
  const label = '<label class="field" data-css="margin-bottom:8px">Name des Shops (nur nötig bei mehreren Shops)';
  const name = d.format === 'other' ? '' : `${label}
    <input id="shimp-shop" maxlength="40" value="${esc(d.shop)}"></label>`;
  return `${name}${etsy ? `<p class="small muted">Die Spalten der Etsy-Dateien stammen aus Drittquellen, Etsy beschreibt sie nicht selbst. Prüfe Beträge und Datum besonders genau.
    <button type="button" class="btn sm" id="shimp-more-file">Zweite Etsy-Datei dazuladen</button></p>` : ''}
    ${d.needDecimal ? `<p class="warn-txt small">Beträge wie „1.234“ sind nicht eindeutig. Was trennt in dieser Datei die Cent ab?
      <button type="button" class="btn sm" data-shimp-decimal=",">Komma</button> <button type="button" class="btn sm" data-shimp-decimal=".">Punkt</button></p>` : ''}
    ${d.needCurrency ? `<label class="field">Die Datei nennt keine eindeutige Währung. In welcher stehen die Beträge?
      <select id="shimp-currency"><option value="">bitte wählen</option>${currencies.map((c) => `<option>${esc(c)}</option>`).join('')}</select></label>` : ''}
    ${d.currency && d.currency !== 'EUR' ? `<p class="warn-txt small">Die Beträge stehen in ${esc(d.currency)}. Die App rechnet nichts um. Trag je Bestellung
      den Betrag in Euro ein, sonst bleibt der Preis leer.</p>` : ''}
    ${d.skipped ? `<p class="warn-txt small">${counted(d.skipped, 'Zeile', 'Zeilen')} ohne Bestellnummer übersprungen.</p>` : ''}`;
}

/** Choice of the finished part for one article. @param {ShimpOrder['items'][number]} item @returns {string} HTML */
function shimpProductHtml(item) {
  const list = shimpUi.data.products;
  if (!list.length || !feat('product_stock')) return '';
  const current = shimpUi.assign[item.key] ?? item.variant_id ?? 0;
  return `<select data-shimp-item="${esc(item.key)}" aria-label="Fertiges Teil zu ${esc(item.title)}" data-css="max-width:100%;margin-top:4px">
    <option value="0">kein fertiges Teil</option>${list.map((p) => `<option value="${p.id}"${p.id === current ? ' selected' : ''}>${esc(p.label)} (${p.free} frei)
    </option>`).join('')}</select>`;
}

/** What a click on "anlegen" makes of this order. @param {ShimpOrder} o @returns {string} */
function shimpPlanText(o) {
  if (o.state === 'exists') return 'Schon eingelesen. Es passiert nichts.';
  const euro = shimpUi.data.currency === 'EUR';
  const price = euro ? o.revenue : shimpUi.eur[o.no] || null;
  const priceText = price === null ? 'ohne Preis' : `Preis ${euro ? shimpMoney(Number(price)) : `${price} €`}`;
  const shop = shimpUi.data.shop ? ` (${shimpUi.data.shop})` : '';
  const done = `${o.paid && price !== null ? ', bezahlt' : ''}${o.shipped ? ', geliefert' : ''}`;
  return `${SHIMP_STATE_NOTE[o.state] || ''}Wird: Projekt „${shimpUi.data.channel}${shop} ${o.no}“, ${priceText}${done}.`;
}

/** One order. @param {ShimpOrder} o @returns {string} HTML */
function shimpOrderHtml(o) {
  const off = o.state === 'exists';
  const items = o.items.map((i) => `<div class="small" data-css="margin-top:4px">${i.qty} × ${esc(i.title)}${i.variant ? ` (${esc(i.variant)})` : ''}${
    i.price === null ? '' : `, je ${esc(shimpMoney(i.price))}`}<br>${off ? '' : shimpProductHtml(i)}</div>`).join('');
  return `<div class="card" data-shimp-order="${esc(o.no)}" data-css="padding:10px 14px;margin-bottom:8px;overflow-wrap:anywhere">
    <label class="row" data-css="gap:10px;align-items:center"><input type="checkbox" data-shimp-pick="${esc(o.no)}"${shimpUi.chosen.has(o.no) ? ' checked' : ''}${
      off ? ' disabled' : ''}><span class="grow"><b>${esc(o.no)}</b> · ${o.date ? fmtDate(o.date) : 'ohne Datum'}</span>
      ${o.flags.map((f) => `<span class="pill empty">${SHIMP_FLAGS[f]}</span>`).join('')}${off ? '<span class="pill">eingelesen</span>' : ''}</label>
    ${items || `<div class="small">${o.count} Stück, die Datei nennt keine Artikel</div>`}
    <div class="small muted" data-css="margin-top:4px">Betrag ${esc(shimpMoney(o.total))} · Versand ${esc(shimpMoney(o.shipping))} · ${esc(o.country || 'Land fehlt')}</div>
    ${o.wish ? '<div class="small">Wunschtext des Käufers vorhanden, sieh im Shop nach.</div>' : ''}
    ${o.warnings.map((w) => `<div class="small warn-txt">${esc(w)}</div>`).join('')}
    ${shimpUi.data.currency && shimpUi.data.currency !== 'EUR' && !off ? `<label class="field" data-css="margin-top:6px">Preis in Euro
      <input inputmode="decimal" data-shimp-eur="${esc(o.no)}" value="${esc(shimpUi.eur[o.no] || '')}"></label>` : ''}
    <div class="small" data-shimp-plan data-css="margin-top:4px">${esc(shimpPlanText(o))}</div></div>`;
}

/** The preview. @returns {void} */
function shimpRender() {
  const d = shimpUi.data, rest = d.orders.length - shimpUi.shown;
  const found = counted(d.orders.length, 'Bestellung', 'Bestellungen');
  $('#shimp-preview').innerHTML = `<div class="section-title"><span>${esc(d.formatLabel)}: ${found}</span></div>
    ${shimpQuestionsHtml(d)}
    <div class="row" data-css="gap:8px;margin-bottom:8px;flex-wrap:wrap"><button type="button" class="btn sm" id="shimp-all">alle neuen wählen</button>
      <button type="button" class="btn sm" id="shimp-none">keine wählen</button></div>
    ${d.orders.slice(0, shimpUi.shown).map(shimpOrderHtml).join('')}
    ${rest > 0 ? `<button type="button" class="btn block" id="shimp-rest">Weitere ${rest} anzeigen</button>` : ''}
    ${d.customers ? `<label data-css="display:flex;gap:10px;align-items:flex-start;margin:10px 2px">
      <input type="checkbox" id="shimp-buyers"${shimpUi.buyers ? ' checked' : ''}>
      <span class="grow small">Name, Anschrift, E-Mail, Telefon und Wunschtexte der Käufer übernehmen, die Käufer als Kunden anlegen.
        Ohne Haken übernimmt die App von ihnen nur das Land.</span></label>`
    : '<p class="small muted">Von Käufern übernimmt die App nur das Land.</p>'}
    <button type="button" class="btn primary block" id="shimp-run" data-css="margin-top:8px"></button>`;
  shimpWire();
  shimpCount();
}

/** Button text and state: how many projects a click creates. @returns {void} */
function shimpCount() {
  const button = /** @type {HTMLButtonElement} */ ($('#shimp-run')), n = shimpUi.chosen.size;
  const open = shimpUi.data.needCurrency || shimpUi.data.needDecimal;
  button.textContent = open ? 'Erst die Frage oben beantworten' : `${counted(n, 'Projekt', 'Projekte')} anlegen`;
  button.disabled = open || !n;
}

/** Listeners of the preview. @returns {void} */
function shimpWire() {
  const box = $('#shimp-preview');
  /** Click listener on an element that may be missing. */
  const on = (/** @type {string} */ sel, /** @type {() => void} */ fn) => $(sel, box)?.addEventListener('click', fn);
  on('#shimp-all', () => { shimpUi.chosen = new Set(shimpUi.data.orders.filter((o) => o.state !== 'exists' && !o.flags.length).map((o) => o.no)); shimpRender(); });
  on('#shimp-none', () => { shimpUi.chosen.clear(); shimpRender(); });
  on('#shimp-rest', () => { shimpUi.shown += SHIMP_PAGE; shimpRender(); });
  $('#shimp-run', box).addEventListener('click', lockedClick(() => shimpRun()));
  on('#shimp-more-file', () => shimpSecondFile());
  $$('[data-shimp-decimal]', box).forEach((b) => b.addEventListener('click', lockedClick(() => shimpAnswer({ decimal: b.dataset.shimpDecimal }))));
  $('#shimp-currency', box)?.addEventListener('change', (ev) => { shimpAnswer({ currency: /** @type {HTMLSelectElement} */ (ev.target).value }).catch(fail); });
  $('#shimp-shop', box)?.addEventListener('change', (ev) => { shimpAnswer({ shop: /** @type {HTMLInputElement} */ (ev.target).value }).catch(fail); });
  box.onchange = shimpChanged;
}

/** A tick, a finished part or a euro amount was changed. @param {Event} ev @returns {void} */
function shimpChanged(ev) {
  const el = /** @type {HTMLInputElement} */ (ev.target), { shimpPick, shimpItem, shimpEur } = el.dataset;
  if (el.id === 'shimp-buyers') shimpUi.buyers = el.checked;
  if (shimpPick !== undefined) shimpUi.chosen[el.checked ? 'add' : 'delete'](shimpPick);
  if (shimpItem !== undefined) {
    shimpUi.assign[shimpItem] = Number(el.value);
    $$('[data-shimp-item]').filter((s) => s.dataset.shimpItem === shimpItem).forEach((s) => { /** @type {HTMLSelectElement} */ (s).value = el.value; });
  }
  if (shimpEur !== undefined) {
    shimpUi.eur[shimpEur] = el.value.trim();
    const order = shimpUi.data.orders.find((o) => o.no === shimpEur);
    $('[data-shimp-plan]', el.closest('[data-shimp-order]')).textContent = shimpPlanText(order);
  }
  shimpCount();
}

/** Answer a question about the file and show the new preview. @param {Record<string, any>} answer @returns {Promise<void>} */
async function shimpAnswer(answer) {
  shimpShow(await shimpPost('reread', { token: shimpUi.data.token, ...answer }));
}

/** The other Etsy file. @returns {void} */
function shimpSecondFile() {
  const input = document.createElement('input');
  input.type = 'file';
  input.accept = '.csv,.xlsx';
  const token = shimpUi.data.token;
  importOnFilePicked(input, (file) => shimpUpload(file, token));
  input.click();
}

/** Create the chosen projects. @returns {Promise<void>} */
async function shimpRun() {
  const body = { token: shimpUi.data.token, orders: [...shimpUi.chosen], assign: shimpUi.assign, eur: shimpUi.eur, buyers: shimpUi.buyers };
  const done = await shimpPost('run', body);
  toast(`${counted(done.count, 'Projekt', 'Projekte')} angelegt${done.customers ? `, ${counted(done.customers, 'Kunde', 'Kunden')}` : ''}`);
  $('#shimp-preview').innerHTML = `<p class="small"><a href="#projects">Zu den Projekten</a></p>`;
  await shimpShowLast();
}

/** Button on the project page, only while the switch is on and "I sell" is chosen. @returns {string} HTML */
const shimpButtonHtml = () => (feat('shop_orders') && !featSlim() && !viewerOnly() && !areaPageOff('shop-orders')
  ? '<a class="btn block" href="#shop-orders" data-css="margin-bottom:12px">Shop-Bestellungen einlesen</a>' : '');

Object.assign(ROUTES, { 'shop-orders': renderShopOrders });
