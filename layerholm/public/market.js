'use strict';
/* Layerholm – market sales on the page of the finished parts (feature “market_sales”, server: lib/inventory/market.js): pack a box, print the
   packing list and price tags, count the rest, check the preview and close. The app is no cash
   register: it books the day's sum after the market, never a single sale with money.
   Depends on: basics.js (api, esc, toast, fail, $, $$, today), forms.js (formOpenModal, formModal, formNext), feature-switches.js (feat,
   featUsageKind), basics.js (dateAttrs), product-stock.js (prodsList, prodsRender, prodsMayEdit). */
// Prefix: mkt – global names of this file are called mkt… or MKT_… (checked by tools/global-names.mjs)

/**
 * A market as GET products/markets answers it.
 * @typedef {{ id: number, variant_id: number, name: string, qty: number, price?: number, rest: number|null, gifted: number|null,
 *   broken: number|null, gone: boolean }} MktItem
 * @typedef {{ id: number, name: string, date: string, rev: number, closed_at: string|null, income_amount?: number|null,
 *   cash_amount?: number|null, card_amount?: number|null, items: MktItem[] }} Mkt
 */

/** Loaded markets. @type {Mkt[]} */
let mktList = [];
/** Numbers typed into the count of a market, so that going back from the preview loses nothing. @type {Record<number, Record<string, string>>} */
const mktDrafts = {};
/** From this many variants on the box window gets a search field. */
const MKT_SEARCH_FROM = 8;

const MKT_NO_REGISTER = 'Layerholm ist keine Kasse: Die App schreibt keinen Beleg und vergibt keine Rechnungsnummer.';

/** Markets belong to the usage for selling. @returns {boolean} */
const mktOn = () => feat('market_sales') && featUsageKind() === 'selling';

/** Load the markets; an empty list while the feature is off. @returns {Promise<void>} */
async function mktLoad() {
  mktList = mktOn() ? (await api('GET', 'products/markets')).markets : [];
}

/** Sum of a number of the items. @param {Mkt} m @param {(i: MktItem) => number} of @returns {number} */
const mktSum = (m, of) => m.items.reduce((sum, i) => sum + of(i), 0);
/** Sold pieces of a closed market. @param {Mkt} m @returns {number} */
const mktSold = (m) => mktSum(m, (i) => i.qty - (i.rest || 0) - (i.gifted || 0) - (i.broken || 0));
/** A price for an input field. @param {number|null|undefined} value @returns {string} */
const mktInputPrice = (value) => (value === null || value === undefined ? '' : value.toFixed(2).replace('.', ','));

/** Buttons of an open market. @param {Mkt} m @returns {string} */
function mktButtonsHtml(m) {
  const tags = m.items.map((i) => i.id).join(',');
  const labels = feat('labels') ? `<a class="btn sm" href="/api/labels/sheet.html?kind=price&ids=${tags}&format=${encodeURIComponent(store.get('labelFormat', '62x29'))}"
    target="_blank" rel="noopener">Preisschilder</a>` : '';
  const edit = prodsMayEdit() ? `<button type="button" class="btn sm primary" data-mkt="close:${m.id}">Abrechnen</button>
    <button type="button" class="btn sm" data-mkt="pack:${m.id}">Kiste ändern</button>` : '';
  return `<div class="btn-row">${edit}<a class="btn sm" href="/api/products/markets/${m.id}/list.html" target="_blank" rel="noopener">Packliste</a>${labels}</div>`;
}

/** Card of an open market. @param {Mkt} m @returns {string} */
function mktOpenHtml(m) {
  return `<div class="card card-pad" data-mktid="${m.id}"><b>${esc(m.name)}</b>
    <div class="muted small">${fmtDate(m.date)} · ${mktSum(m, (i) => i.qty)} Stück auf dem Markt</div>${mktButtonsHtml(m)}</div>`;
}

/** Line of a closed market; the newest one offers its rest for the next day. @param {Mkt} m @returns {string} */
function mktClosedHtml(m) {
  const money = m.income_amount === null || m.income_amount === undefined ? '' : ` · ${fmtEur(m.income_amount)}`;
  const newest = !mktList.some((x) => x.closed_at && (x.date > m.date || (x.date === m.date && x.id > m.id)));
  const next = prodsMayEdit() && newest && mktSum(m, (i) => i.rest || 0) ? `<button type="button" class="btn sm" data-mkt="next:${m.id}">Nächster Tag</button>` : '';
  const undo = prodsMayEdit() ? `<button type="button" class="btn sm" data-mkt="undo:${m.id}">Zurücknehmen</button>` : '';
  return `<div class="item" data-mktid="${m.id}"><span class="grow"><b>${esc(m.name)}</b><div class="line2">${fmtDate(m.date)} · ${mktSold(m)} verkauft${money}</div></span>
    ${next}${undo}</div>`;
}

/** The section above the products. @returns {string} HTML */
function mktSectionHtml() {
  if (!mktOn()) return '';
  const open = mktList.filter((m) => !m.closed_at), closed = mktList.filter((m) => m.closed_at);
  const add = prodsMayEdit() && prodsList.length ? '<button type="button" class="btn sm" id="mkt-add">＋ Markt</button>' : '';
  const past = closed.length ? foldKeptHtml('mkt-past', `Abgerechnete Märkte (${closed.length})`, `<div class="card">${closed.map(mktClosedHtml).join('')}</div>`) : '';
  return mktList.length || add ? `<div class="section-title"><span>Marktverkauf</span>${add}</div>${open.map(mktOpenHtml).join('')}${past}` : '';
}

/** The price a variant had at the last market. @param {number} variantId @returns {string} */
function mktLastPrice(variantId) {
  const found = [...mktList].sort((a, b) => b.id - a.id).flatMap((m) => m.items).find((i) => i.variant_id === variantId && i.price);
  return mktInputPrice(found?.price);
}

/**
 * One variant in the box window; a piece packed for this market counts as free for it.
 * @param {Prod} p
 * @param {ProdVariant} v
 * @param {MktItem|undefined} packed
 * @param {MktItem|undefined} before what came back from the day before
 * @returns {string}
 */
function mktPackRowHtml(p, v, packed, before) {
  const free = v.free + (packed?.qty || 0);
  if (free <= 0) return '';
  const name = [p.name, v.name].filter(Boolean).join(' · '), qty = packed?.qty ?? (Math.min(before?.rest || 0, free) || '');
  return `<div class="mkt-row" data-mktv="${v.id}" data-text="${esc(name.toLowerCase())}"><div class="mkt-name">${esc(name)}<div class="muted small">frei ${free}</div></div>
    <label class="field">Mitnehmen<input data-k="qty" inputmode="numeric" value="${qty}" aria-label="Stück von ${esc(name)}"></label>
    <label class="field">Preis je Stück €<input data-k="price" inputmode="decimal" value="${packed ? mktInputPrice(packed.price) : mktLastPrice(v.id)}"
      aria-label="Preis von ${esc(name)}"></label></div>`;
}

/** The day after. @param {string} day YYYY-MM-DD @returns {string} */
function mktDayAfter(day) {
  const date = new Date(`${day}T00:00:00Z`);
  date.setUTCDate(date.getUTCDate() + 1);
  return date.toISOString().split('T')[0];
}

/** Body of the box window. @param {Mkt|null} m @param {Mkt|null} before the closed day to continue @returns {string} */
function mktPackHtml(m, before) {
  /** Items by variant. @param {Mkt|null} x @returns {Map<number, MktItem>} */
  const byVariant = (x) => new Map((x?.items || []).map((i) => [i.variant_id, i]));
  const packed = byVariant(m), back = byVariant(before), day = m?.date || (before ? mktDayAfter(before.date) : today());
  const rows = prodsList.flatMap((p) => p.variants.map((v) => mktPackRowHtml(p, v, packed.get(v.id), back.get(v.id)))).filter(Boolean);
  const search = rows.length > MKT_SEARCH_FROM ? '<input type="search" id="mkt-q" placeholder="Teil suchen" aria-label="Teil suchen">' : '';
  return `<div class="form-grid"><label class="field full">Name des Markts<input name="name" required maxlength="200" value="${esc((m || before)?.name || '')}"></label>
    <label class="field">Tag<input type="date" name="date" required value="${esc(day)}"${dateAttrs()}></label></div>
    <p class="muted small">Dauert der Markt mehrere Tage, rechne jeden Tag einzeln ab. „Nächster Tag“ packt danach den Rest wieder ein.</p>
    ${search}<div id="mkt-rows">${rows.join('') || '<p class="muted">Nichts ist frei. Trag erst Bestand ein.</p>'}</div>
    <p class="muted small">${MKT_NO_REGISTER}</p>`;
}

/** The rows of the box window with a number. @returns {Record<string, any>[]} */
function mktPackedRows() {
  return $$('#mkt-rows .mkt-row').map((row) => ({ variant_id: Number(row.dataset.mktv),
    qty: /** @type {HTMLInputElement} */ ($('[data-k=qty]', row)).value.trim(), price: /** @type {HTMLInputElement} */ ($('[data-k=price]', row)).value }))
    .filter((r) => r.qty && r.qty !== '0');
}

/** Pack a new box or change one. @param {Mkt|null} m @param {Mkt|null} [before] the closed day to continue @returns {void} */
function mktPackDialog(m, before = null) {
  formOpenModal({ title: m ? `${m.name}: Kiste ändern` : 'Kiste für den Markt packen', body: mktPackHtml(m, before), wide: true,
    /** Save the box. */
    async onSubmit(d) {
      const body = { name: d.name, date: d.date, items: mktPackedRows(), rev: m?.rev };
      await api(m ? 'PUT' : 'POST', m ? `products/markets/${m.id}` : 'products/markets', body);
      toast('Gespeichert');
      await prodsRender();
    },
    ...(m && { onDelete: () => mktRemove(m) }) });
  $('#mkt-q')?.addEventListener('input', (e) => {
    const q = /** @type {HTMLInputElement} */ (e.target).value.trim().toLowerCase();
    $$('#mkt-rows .mkt-row').forEach((row) => { row.hidden = !String(row.dataset.text).includes(q); });
  });
}

/** Unpack a box: the market goes into the trash. @param {Mkt} m @returns {Promise<boolean>} true = window closes */
async function mktRemove(m) {
  if (!confirm(`„${m.name}“ auspacken und löschen? Die Teile sind wieder frei, die Liste liegt 30 Tage im Papierkorb.`)) return false;
  await api('DELETE', `products/markets/${m.id}`);
  toast('Gelöscht, liegt im Papierkorb');
  await prodsRender();
  return true;
}

/** A number field of the count. @param {string} label @param {string} name @param {string|number} value @param {string} item */
const mktCountField = (label, name, value, item) => `<label class="field">${label}<input name="${name}" inputmode="numeric" value="${value}"
  aria-label="${label}: ${item}"></label>`;

/** One packed line of the count window. @param {Mkt} m @param {MktItem} i @returns {string} */
function mktCountRowHtml(m, i) {
  const draft = mktDrafts[m.id] || {}, name = esc(i.name);
  /** What was typed before, else the preset. @param {string} key @param {string|number} preset */
  const value = (key, preset) => esc(String(draft[`${key}_${i.id}`] ?? preset));
  return `<div class="mkt-row"><div class="mkt-name">${name}<div class="muted small">eingepackt ${i.qty}</div></div>
    ${mktCountField('Rest', `rest_${i.id}`, value('rest', ''), name)}
    ${mktCountField('Verschenkt', `gifted_${i.id}`, value('gifted', ''), name)}${mktCountField('Kaputt', `broken_${i.id}`, value('broken', ''), name)}</div>`;
}

/** The request body from the fields of the count window. @param {Mkt} m @param {Record<string, any>} d */
const mktCountBody = (m, d) => ({ rev: m.rev, cash: d.cash, card: d.card,
  rows: m.items.map((i) => ({ item_id: i.id, rest: d[`rest_${i.id}`], gifted: d[`gifted_${i.id}`], broken: d[`broken_${i.id}`] })) });

/** Count what came back. @param {Mkt} m @returns {void} */
function mktCountDialog(m) {
  const draft = mktDrafts[m.id] || {};
  formOpenModal({ title: `${m.name}: abrechnen`, submitLabel: 'Weiter zur Vorschau', saves: false, wide: true,
    body: `<p class="muted small mkt-span">Zähl, was übrig ist. Verkauft = eingepackt minus Rest, verschenkt und kaputt.</p>${m.items.map((i) => mktCountRowHtml(m, i)).join('')}
      <div class="form-grid mkt-span"><label class="field">Bargeld aus dem Verkauf € <small class="muted">(ohne Wechselgeld, freiwillig)</small>
      <input name="cash" inputmode="decimal" value="${esc(draft.cash || '')}"></label>
      <label class="field">Kartenzahlungen € <small class="muted">(Summe, freiwillig)</small><input name="card" inputmode="decimal" value="${esc(draft.card || '')}"></label>
      </div>`,
    /** Ask the server what closing would book. */
    async onSubmit(d) {
      mktDrafts[m.id] = d;
      const body = mktCountBody(m, d), result = await api('POST', `products/markets/${m.id}/preview`, body);
      formNext(() => mktPreviewDialog(m, body, result));
    } });
}

/** One line of the preview. @param {Record<string, any>} l @returns {string} */
function mktPreviewLineHtml(l) {
  const parts = [`${l.sold} verkauft`, l.gifted ? `${l.gifted} verschenkt` : '', l.broken ? `${l.broken} kaputt` : '', `${l.rest} zurück ins Lager`];
  const gone = l.gone ? ' <span class="muted">(gelöscht, zählt nur beim Geld)</span>' : '';
  return `<div class="item"><span class="grow"><b>${esc(l.name)}</b>${gone}<div class="line2">${parts.filter(Boolean).join(' · ')}</div></span></div>`;
}

/** Money of the preview. @param {Record<string, any>} r @returns {string} */
function mktPreviewMoneyHtml(r) {
  const sold = r.lines.reduce((sum, l) => sum + l.sold, 0);
  const counted = r.counted_amount === null ? ''
    : `<div>Gezählt: <b>${fmtEur(r.counted_amount)}</b></div><div>Differenz: <b>${r.diff_amount > 0 ? '+' : ''}${fmtEur(r.diff_amount)}</b></div>`;
  const empty = r.cash === null ? 'Bargeld' : r.card === null ? 'Kartenzahlungen' : '';
  const from = r.counted_amount === null ? 'die Soll-Einnahme, weil du weder Bargeld noch Kartenzahlungen eingetragen hast'
    : `das gezählte Geld${empty ? ` (${empty} leer, zählt als 0 €)` : ''}`;
  return `<div class="card card-pad" id="mkt-money"><div>Verkauft: <b>${sold} Stück</b></div><div>Soll-Einnahme: <b>${fmtEur(r.expected_amount)}</b></div>${counted}
    <div class="muted small">In die Einnahmen kommen ${fmtEur(r.income_amount)}, ${from}.</div></div>`;
}

/** The preview; only its button books. @param {Mkt} m @param {Record<string, any>} body @param {Record<string, any>} result @returns {void} */
function mktPreviewDialog(m, body, result) {
  const late = result.late ? '<div class="notice info">⚠ Du trägst den Markt später als am Tag danach ein. Bargeld gehört täglich aufgeschrieben.</div>' : '';
  formOpenModal({ title: `${m.name}: Vorschau`, submitLabel: 'Abschließen', cancelLabel: 'Abbrechen', saves: false,
    body: `${late}<div class="card">${result.lines.map(mktPreviewLineHtml).join('')}</div>${mktPreviewMoneyHtml(result)}
      <p class="muted small">Erst „Abschließen“ bucht Bestand und Einnahme. ${MKT_NO_REGISTER}</p>`,
    /** Book once. */
    async onSubmit() {
      await api('POST', `products/markets/${m.id}/close`, body);
      delete mktDrafts[m.id];
      toast('Abgerechnet');
      await prodsRender();
    } });
}

/** Take a closing back. @param {Mkt} m @returns {Promise<void>} */
async function mktUndo(m) {
  if (!confirm(`Abschluss von „${m.name}“ zurücknehmen? Die Teile gelten wieder als auf dem Markt, die Einnahme fällt aus der Liste.`)) return;
  await api('POST', `products/markets/${m.id}/undo`);
  toast('Zurückgenommen');
  await prodsRender();
}

/** What the buttons of a market do. @type {Record<string, (m: Mkt) => unknown>} */
const MKT_ACTIONS = { pack: mktPackDialog, close: mktCountDialog, next: (m) => mktPackDialog(null, m), undo: mktUndo };

/** Wire the section. @returns {void} */
function mktWire() {
  $('#mkt-add')?.addEventListener('click', () => mktPackDialog(null));
  $$('button[data-mkt]', view).forEach((b) => b.addEventListener('click', lockedClick(async () => {
    const [action, id] = String(b.dataset.mkt).split(':'), m = mktList.find((x) => x.id === Number(id));
    try { if (m) await MKT_ACTIONS[action](m); } catch (e) { fail(e); }
  })));
}
