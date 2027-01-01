'use strict';
/*
 * Layerholm – purchase prices with or without VAT (feature "purchase_vat", off by default): the choice beside a price field, the preview
 * of the other amount, the record as the form shows it and the settings. The same calculation as lib/inventory/vat-price.js
 * (tests/unit/vat-price.test.mjs compares both).
 */
// Prefix: vat – global names in this file are called vat… or VAT_… (tools/global-names.mjs checks this)

/** Rates the choice offers beside an own one */
const VAT_RATES = [19, 7, 0];
const VAT_RATE_OWN = 'own';
/** 100 %, the base of the decimal places, the usual rate while none is stored */
const VAT_PERCENT = 100, VAT_DECIMAL = 10, VAT_PCT = 19;
/** Round half away from zero, without the float error of 1.005. @param {number} x @param {number} digits @returns {number} */
function vatRound(x, digits) {
  const f = VAT_DECIMAL ** digits;
  return (Math.sign(x) * Math.round(Math.abs(x) * f * (1 + Number.EPSILON))) / f;
}
/** Amount with VAT. @param {number} net @param {number} pct @param {number} [digits] @returns {number} */
const vatGrossOf = (net, pct, digits = 2) => vatRound((net * (VAT_PERCENT + pct)) / VAT_PERCENT, digits);
/** Amount without VAT. @param {number} gross @param {number} pct @param {number} [digits] @returns {number} */
const vatNetOf = (gross, pct, digits = 2) => vatRound((gross * VAT_PERCENT) / (VAT_PERCENT + pct), digits);
/** Usual rate from the settings. @returns {number} */
const vatDefaultPct = () => Number(state.settings.price_vat_pct ?? VAT_PCT);
/** How a new price is typed in by default. @returns {string} */
const vatDefaultMode = () => (state.settings.price_vat_mode === 'net' ? 'net' : 'gross');
/** Do calculations take the amount without VAT? @returns {boolean} */
const vatNetBasis = () => feat('purchase_vat') && state.settings.price_vat_basis === 'net';
/** The price a calculation takes (usedPrice of the server). @param {Record<string, any>} row @returns {number|null|undefined} */
function vatUsedPrice(row) {
  if (!vatNetBasis() || !row.vat_mode || row.price === null || row.price === undefined) return row.price;
  return row.price_net ?? vatNetOf(row.price, row.vat_pct || 0);
}
/** The record as the form shows it: the price as it was typed in. Feature off: unchanged. @template {Record<string, any>} T @param {T} rec @returns {T} */
function vatTyped(rec) {
  if (!feat('purchase_vat') || rec?.vat_mode !== 'net' || rec.price_net === null || rec.price_net === undefined) return rec;
  return { ...rec, price: rec.price_net };
}
/** "ohne MwSt. 10,00 €" behind a paid price, "" without details. @param {Record<string, any>} row @returns {string} */
function vatNote(row) {
  if (!feat('purchase_vat') || !row.vat_mode || row.price_net === null || row.price_net === undefined) return '';
  return `ohne MwSt. ${fmtEur(row.price_net)}`;
}
/** One option of a selection. @param {string|number} value @param {string} label @param {string|number} chosen @returns {string} */
const vatOption = (value, label, chosen) => `<option value="${value}"${String(value) === String(chosen) ? ' selected' : ''}>${label}</option>`;

/**
 * The choice beside a price: with or without VAT, the rate, and the other amount.
 * @param {Record<string, any>} row record or draft line; without details a price that exists counts as "not said"
 * @param {{ price?: string, attr?: string, mode?: string, pct?: string }} [names] price = selector of the price field in the same block
 * @returns {string} HTML
 */
function vatFieldHtml(row, names = {}) {
  const hasPrice = row.price !== null && row.price !== undefined && row.price !== '';
  const mode = row.vat_mode ?? (hasPrice ? '' : vatDefaultMode()); // a price that says nothing is not taken for one
  const pct = row.vat_pct ?? vatDefaultPct();
  const own = !VAT_RATES.includes(Number(pct));
  const attr = names.attr || '';
  const modeAttr = names.mode || 'name="vat_mode"', pctAttr = names.pct || 'name="vat_pct"';
  return `<div class="vat-box full" data-vat-price="${esc(names.price || '[name=price]')}" ${attr}>
      <label class="field">Preis ist<select ${modeAttr} data-vat="mode">${vatOption('gross', 'mit MwSt.', mode)}${vatOption('net', 'ohne MwSt.', mode)}
        ${vatOption('', 'keine Angabe', mode)}</select></label>
      <label class="field">MwSt.-Satz<select data-vat="rate">${VAT_RATES.map((r) => vatOption(r, `${r} %`, own ? '' : pct)).join('')}
        ${vatOption(VAT_RATE_OWN, 'anderer', own ? VAT_RATE_OWN : '')}</select></label>
      <label class="field" data-vat="own"${own ? '' : ' hidden'}>Satz (%)<input ${pctAttr} data-vat="pct" inputmode="decimal" value="${esc(String(pct).replace('.', ','))}"></label>
      <p class="muted small vat-other" data-vat="other"></p></div>`;
}
/** The other amount for what is typed. @param {string} mode @param {number|null} price @param {number} pct @returns {string} */
function vatOtherText(mode, price, pct) {
  if (!mode || price === null || !Number.isFinite(pct)) return '';
  return mode === 'net' ? `Mit MwSt.: ${fmtEur(vatGrossOf(price, pct))}` : `Ohne MwSt.: ${fmtEur(vatNetOf(price, pct))}`;
}
/** Write the other amount of one box. @param {HTMLElement} box @returns {void} */
function vatShowOther(box) {
  /** A part of the box. @type {(name: string) => any} */
  const part = (name) => box.querySelector(`[data-vat="${name}"]`);
  const scope = box.closest('[data-vat-scope], form');
  const price = /** @type {HTMLInputElement|null} */ (scope?.querySelector(box.dataset.vatPrice));
  part('other').textContent = vatOtherText(part('mode').value, price?.value.trim() ? parseMoney(price.value) : null, parseNum(part('pct').value));
}
/** A change of the rate choice puts the rate into the field that is sent. @param {HTMLSelectElement} rate @returns {void} */
function vatRatePicked(rate) {
  const box = rate.closest('.vat-box');
  const own = rate.value === VAT_RATE_OWN;
  /** @type {HTMLElement} */ (box.querySelector('[data-vat="own"]')).hidden = !own;
  const field = /** @type {HTMLInputElement} */ (box.querySelector('[data-vat="pct"]'));
  if (own) { field.focus(); return; }
  field.value = rate.value;
  field.dispatchEvent(new Event('input', { bubbles: true }));
}
/** Keep the preview of every box up to date. @param {Event} ev input or change @returns {void} */
function vatOnInput(ev) {
  const el = /** @type {any} */ (ev.target);
  if (!(el instanceof Element)) return;
  if (ev.type === 'change' && el.matches('[data-vat="rate"]')) vatRatePicked(/** @type {HTMLSelectElement} */ (el));
  const scope = el.closest('[data-vat-scope], form');
  if (scope) $$('.vat-box', scope).forEach(vatShowOther);
}
document.addEventListener('input', vatOnInput);
document.addEventListener('change', vatOnInput);
/** Show the preview of boxes that were just drawn. @param {ParentNode} [root] @returns {void} */
function vatShowAll(root = document) { $$('.vat-box', root).forEach(vatShowOther); }

/**
 * The server reads price, kind and rate together: a change of one of them sends all three.
 * @param {Object<string, any>} body changed fields
 * @param {Object<string, any>} data all values of the form
 * @returns {Object<string, any>}
 */
function vatTogether(body, data) {
  if (!['price', 'vat_mode', 'vat_pct'].some((k) => k in body) || !('vat_mode' in data)) return body;
  return { ...body, price: data.price, vat_mode: data.vat_mode, vat_pct: data.vat_pct };
}
/** Words for switching the feature on as a small business. @param {string} key feature @returns {string} */
function vatSwitchWarning(key) {
  if (key !== 'purchase_vat' || !Number(state.settings.biz_small)) return '';
  return 'Bei dir ist „Kleinunternehmer“ angehakt. Dann ziehst du in der Regel keine Vorsteuer ab und brauchst diese Angabe nicht. Trotzdem einschalten?';
}
/** The settings of the feature inside the purchasing settings; "" while it is off. @param {Record<string, any>} st settings @returns {string} HTML */
function vatSettingsHtml(st) {
  if (!feat('purchase_vat')) return '';
  const pct = st.price_vat_pct ?? VAT_PCT;
  return `<h4 data-css="margin:14px 0 6px">Einkaufspreise und MwSt.</h4>
      <div class="form-grid">
        <label class="field">Rechnen mit<select name="price_vat_basis">${vatOption('gross', 'Preis mit MwSt. (bezahlt)', st.price_vat_basis || 'gross')}
          ${vatOption('net', 'Preis ohne MwSt.', st.price_vat_basis || 'gross')}</select></label>
        <label class="field">Preise tippst du meist<select name="price_vat_mode">${vatOption('gross', 'mit MwSt.', vatDefaultMode())}
          ${vatOption('net', 'ohne MwSt.', vatDefaultMode())}</select></label>
        <label class="field">Üblicher MwSt.-Satz (%)<input name="price_vat_pct" inputmode="decimal" value="${esc(String(pct).replace('.', ','))}"></label>
      </div>
      <p class="muted small" data-css="margin:6px 0 0">„Rechnen mit“ gilt für Druckkosten, Restwert, Preis je kg und Kalkulation. Fertige Drucke, Rechnungen
        und Belege ändern sich nicht.</p>
      <div id="vat-bulk"></div>`;
}
/** The settings as the server takes them; nothing while the fields are not shown. @param {Object<string, any>} d @returns {Object<string, any>} */
const vatSettingsBody = (d) => ('price_vat_basis' in d
  ? { price_vat_basis: d.price_vat_basis, price_vat_mode: d.price_vat_mode, price_vat_pct: d.price_vat_pct } : {});

/** Fill the block for old entries in the purchasing settings (admins only, the server refuses everyone else). @returns {Promise<void>} */
async function vatBulkLoad() {
  vatShowAll();
  const box = $('#vat-bulk');
  if (!box || !feat('purchase_vat')) return;
  try {
    const o = await api('GET', 'vat-prices');
    box.innerHTML = vatBulkHtml(o);
    vatBulkWire(box);
  } catch { box.innerHTML = ''; /* no right to see amounts */ }
}
/** Count, choice and buttons for the entries that say nothing. @param {{ total: number, undo: number }} o @returns {string} HTML */
function vatBulkHtml(o) {
  const count = o.total === 1 ? '1 alter Preis hat keine MwSt.-Angabe.' : `${fmtNum(o.total)} alte Preise haben keine MwSt.-Angabe.`;
  const change = o.total ? `<p data-css="margin:12px 0 6px">${count} Die App rechnet nichts um.</p>
      <div class="form-grid">
        <label class="field">Diese Preise sind<select id="vat-bulk-mode">${vatOption('gross', 'mit MwSt. (so bezahlt)', 'gross')}
          ${vatOption('net', 'ohne MwSt. eingetragen', 'gross')}</select></label>
        <label class="field">Satz (%)<input id="vat-bulk-pct" inputmode="decimal" value="${esc(String(vatDefaultPct()).replace('.', ','))}"></label>
      </div>
      <div class="btn-row" data-css="margin:10px 0"><button type="button" class="btn" id="vat-bulk-preview">Vorschau</button></div>
      <div id="vat-bulk-result"></div>` : '';
  const undo = o.undo ? `<button type="button" class="btn" id="vat-bulk-undo">Letzte Sammeländerung zurücknehmen</button>` : '';
  return `${change}${undo}`;
}
/** What the run would do, with a few examples. @param {Record<string, any>} p preview of the server @param {string} mode @returns {string} HTML */
function vatPreviewHtml(p, mode) {
  const lines = p.examples.map((e) => `<li>${fmtEur(e.before)} wird: bezahlt ${fmtEur(e.paid)}, ohne MwSt. ${fmtEur(e.net)}</li>`).join('');
  const warn = mode === 'net' ? `<p class="bad-txt">Die bezahlten Beträge steigen von ${fmtEur(p.paid_before)} auf ${fmtEur(p.paid_after)}.
    Auch die Liste der Ausgaben zeigt dann mehr.</p>` : `<p>Die bezahlten Beträge bleiben gleich (${fmtEur(p.paid_before)}).</p>`;
  return `<ul>${lines}</ul>${warn}
    <button type="button" class="btn primary" id="vat-bulk-apply" data-rows="${p.rows}">${fmtNum(p.rows)} ${plural(p.rows, 'Preis', 'Preise')} ändern</button>`;
}
/** Preview, apply and undo. @param {Element} box @returns {void} */
function vatBulkWire(box) {
  /** What the window shows now. */
  const chosen = () => ({ mode: inputValue('#vat-bulk-mode'), pct: inputValue('#vat-bulk-pct') });
  /** Runs a change and draws the block anew. @param {string} action @param {object} body @param {(r: any) => string} done */
  const run = async (action, body, done) => {
    const r = await api('POST', `vat-prices/${action}`, body);
    toast(done(r));
    await vatBulkLoad();
  };
  box.querySelector('#vat-bulk-preview')?.addEventListener('click', lockedClick(async () => {
    try {
      const pick = chosen(), p = await api('POST', 'vat-prices/preview', pick), out = box.querySelector('#vat-bulk-result');
      out.innerHTML = vatPreviewHtml(p, pick.mode);
      out.querySelector('#vat-bulk-apply').addEventListener('click', lockedClick(() => run('apply', { ...pick, rows: p.rows },
        (r) => `${fmtNum(r.changed)} ${plural(r.changed, 'Preis', 'Preise')} geändert`).catch(fail)));
    } catch (e) { fail(e); }
  }));
  box.querySelector('#vat-bulk-undo')?.addEventListener('click', lockedClick(() => run('undo', {}, (r) => (r.skipped
    ? `${fmtNum(r.restored)} zurückgenommen, ${fmtNum(r.skipped)} inzwischen geänderte bleiben` : `${fmtNum(r.restored)} zurückgenommen`)).catch(fail)));
}
/**
 * A draft takes the default of the settings as soon as it is shown, so that what the window shows is what gets booked. A price that is
 * there already and says nothing (from a mail or an old entry) stays "not said".
 * @param {Record<string, any>} draft
 * @param {string} price key of the price
 * @param {string} mode key of the kind
 * @param {string} pct key of the rate
 * @returns {void}
 */
function vatDraftDefaults(draft, price, mode, pct) {
  if (!feat('purchase_vat')) return;
  if (draft[mode] === undefined) draft[mode] = draft[price] ? '' : vatDefaultMode();
  if (draft[pct] === undefined) draft[pct] = vatDefaultPct();
}
/** The choice of a goods receipt line. @param {Record<string, any>} it @param {number} i @returns {string} HTML */
function vatLineHtml(it, i) {
  if (!feat('purchase_vat')) return '';
  vatDraftDefaults(it, 'price', 'vat_mode', 'vat_pct');
  return vatFieldHtml(it, { price: '[data-k=price]', mode: `data-i="${i}" data-k="vat_mode"`, pct: `data-i="${i}" data-k="vat_pct"` });
}
/** The choice for the shipping of a goods receipt. @param {Record<string, any>} draft @returns {string} HTML */
function vatShippingHtml(draft) {
  if (!feat('purchase_vat')) return '';
  vatDraftDefaults(draft, 'shipping', 'shipping_vat_mode', 'shipping_vat_pct');
  const shown = { price: draft.shipping, vat_mode: draft.shipping_vat_mode, vat_pct: draft.shipping_vat_pct };
  return vatFieldHtml(shown, { price: '[data-h=shipping]', mode: 'data-h="shipping_vat_mode"', pct: 'data-h="shipping_vat_pct"' });
}
/** What is paid for a typed amount of a draft. @param {number} typed @param {string|undefined} mode @param {number|string|undefined} pct @returns {number} */
function vatPaid(typed, mode, pct) {
  if (!feat('purchase_vat') || mode !== 'net') return typed;
  const rate = parseNum(pct ?? '');
  return vatGrossOf(typed, Number.isFinite(rate) && String(pct ?? '') !== '' ? rate : vatDefaultPct());
}
/** Purchase price of a printer in the settings, with the choice while the feature is on. @param {Record<string, any>} p @returns {string} HTML */
function vatPrinterPriceHtml(p) {
  const combo = feat('purchase_receipts') && feat('ams') ? ' <small class="muted">Combo? Im Kaufbeleg teilst du den Preis auf</small>' : '';
  return settingsDecimalField('price', `Kaufpreis (€)${combo}`, vatTyped(p).price) + (feat('purchase_vat') ? vatFieldHtml(p) : '');
}
