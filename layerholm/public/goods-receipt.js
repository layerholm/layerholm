'use strict';
/*
 * Layerholm – "Goods receipt" page: record new spools and parts (the draft is kept in the browser), hints from
 * an imported order mail, edit line items and book the receipt.
 * Ordered goods not yet delivered: inflow.js.
 */
// Prefix: goodsReceipt – global names of this file are called goodsReceipt… or GOODS_RECEIPT_… (tools/global-names.mjs checks this)

/* ---------- View: goods receipt ---------- */
/**
 * New filament line; takes manufacturer, material, weight and storage place from the previous one.
 * @param {Partial<AppReceiptLine>} [prev={}] previous item of the same kind
 * @returns {AppReceiptLine}
 */
const goodsReceiptNewSpoolLine = (prev = {}) => ({
  kind: 'spool', manufacturer: prev.manufacturer || '', material: prev.material || '', color: '',
  weight_g: prev.weight_g || DEFAULT_SPOOL_G, qty: 1, price: '', price_mode: 'unit',
  location: feat('storage_rules') ? '' : prev.location || '', // with a place suggestion the app recalculates per line (otherwise all end up on the full place)
});
/**
 * New hotend line; takes manufacturer, designation, nozzle material, flow and storage place from the previous one.
 * @param {Partial<AppReceiptLine>} [prev={}] previous item of the same kind
 * @returns {AppReceiptLine}
 */
const goodsReceiptNewHotendLine = (prev = {}) => ({
  kind: 'hotend', manufacturer: prev.manufacturer || 'BambuLab', name: prev.name || '', size: '', nozzle_type: prev.nozzle_type || '',
  flow: prev.flow || '', qty: 1, price: '', price_mode: 'unit', location: prev.location || '',
});
/**
 * New accessory line; takes the category of the previous one.
 * @param {Partial<AppReceiptLine>} [prev={}] previous item of the same kind
 * @returns {AppReceiptLine}
 */
const goodsReceiptNewExpenseLine = (prev = {}) => ({
  kind: 'expense', description: '', category: prev.category || 'Zubehör', qty: 1, price: '', price_mode: 'unit',
});
const GOODS_RECEIPT_KIND_LABEL = { spool: 'Filament', hotend: 'Hotend / Düse', expense: 'Zubehör / Sonstiges' };
/** Fetch the saved goods receipt from the browser, otherwise an empty one with one filament line. @returns {AppReceiptDraft} */
function goodsReceiptLoadDraft() {
  return store.get('receiptDraft', null) || { date: today(), shop: '', shipping: '', distribute_shipping: false, notes: '', items: [goodsReceiptNewSpoolLine()] };
}
let goodsReceiptDraft = goodsReceiptLoadDraft();
/** Save the goods receipt in the browser so that nothing gets lost. @returns {void} */
const goodsReceiptSaveDraft = () => {
  goodsReceiptDraft.places = locRemember(goodsReceiptDraft.items, goodsReceiptDraft.places);
  store.set('receiptDraft', goodsReceiptDraft);
};

/** Quantity of a line: integer, at least 1 @param {AppReceiptLine} it @returns {number} */
const goodsReceiptLineQty = (it) => Math.max(1, Math.round(parseNum(it.qty) || 1));
/**
 * Total of a line (the price applies per piece or "for all").
 * @param {AppReceiptLine} it
 * @returns {number} Euro
 */
function goodsReceiptLineTotal(it) {
  const p = parseMoney(it.price); // amount: "1.234" = 1234 € as on the server, otherwise the total would show something different from the booking (F9b-03)
  return it.price_mode === 'total' ? p : p * goodsReceiptLineQty(it);
}

const GOODS_RECEIPT_NEW_LINE_OF_KIND = { spool: goodsReceiptNewSpoolLine, hotend: goodsReceiptNewHotendLine, expense: goodsReceiptNewExpenseLine };
/**
 * append a new line; takes manufacturer, material, storage place … from the last line of the same kind
 * @param {'spool'|'hotend'|'expense'} kind
 * @returns {void}
 */
function goodsReceiptAddDraftLine(kind) {
  const last = [...goodsReceiptDraft.items].reverse().find((i) => i.kind === kind);
  goodsReceiptDraft.items.push(GOODS_RECEIPT_NEW_LINE_OF_KIND[kind](last));
  goodsReceiptSaveDraft(); goodsReceiptDrawLines(true);
}
/** Filament line without any input (e.g. the empty start row)? @param {AppReceiptLine} it @returns {boolean} */
function goodsReceiptEmptySpoolLine(it) {
  return it.kind === 'spool' && !it.manufacturer && !it.material && !it.color && !it.price;
}
/**
 * Scanned kind into the draft: same kind → quantity +1, otherwise fill the empty start row or append a new line.
 * @param {AppSortRef} sort
 * @returns {AppReceiptLine} the item
 */
function goodsReceiptAddScannedSort(sort) {
  const name = scanSortName(sort).toLowerCase();
  const same = goodsReceiptDraft.items.find((i) => i.kind === 'spool' && scanSortName(i).toLowerCase() === name);
  if (same) { same.qty = goodsReceiptLineQty(same) + 1; return same; }
  let line = goodsReceiptDraft.items.find(goodsReceiptEmptySpoolLine);
  if (!line) {
    line = goodsReceiptNewSpoolLine([...goodsReceiptDraft.items].reverse().find((i) => i.kind === 'spool'));
    goodsReceiptDraft.items.push(line);
  }
  Object.assign(line, { manufacturer: sort.manufacturer, material: sort.material, color: sort.color || '', qty: 1 });
  return line;
}
/**
 * USB scanner in the goods receipt: look up the kind for the carton code (unknown: ask once and remember) and create the line
 * or, on a repeated scan, increase the quantity by 1.
 * @param {string} code scanned barcode
 * @returns {Promise<void>}
 */
async function goodsReceiptScanCode(code) {
  const sort = await scanSortForCode(code);
  if (!sort) return;
  const line = goodsReceiptAddScannedSort(sort);
  goodsReceiptSaveDraft();
  if ($('#lines')) goodsReceiptDrawLines(true);
  toast(`${code}: ${scanSortName(sort)} · ${goodsReceiptLineQty(line)}×`);
}
/**
 * Note that the receipt comes from the inflow (in full or as a partial delivery).
 * @returns {string} HTML, empty without incoming reference
 */
function goodsReceiptIncomingNotice() {
  if (!goodsReceiptDraft.incoming_id) return '';
  const partial = Array.isArray(goodsReceiptDraft.incoming_part);
  return `<div class="notice info stack" data-css="cursor:default">${iconHtml('truck')} ${partial ? 'Teillieferung aus „Unterwegs“' : 'Aus „Unterwegs“ geholt'}<span>${partial
    ? 'Nur die angekommenen Positionen. Beim Buchen trägt die App sie aus „Unterwegs“ aus, der Rest wartet weiter.'
    : 'Beim Buchen trägt die App das Gebuchte aus „Unterwegs“ aus.'} Kürzt du eine Zeile, bleibt der Rest unterwegs.
    Noch nicht da? Nutze „Zurück nach Unterwegs“ unten.</span></div>`;
}
/**
 * Skeleton of the "Goods receipt" page (header, lines, total, recent receipts).
 * @returns {string} HTML
 */
function goodsReceiptHtml() {
  return `
    <div id="purchase-tabs">${purchaseTabsHtml('goods-receipt')}</div>
    ${routeOff('order-mail') ? '' : '<div class="btn-row" data-css="margin-bottom:10px"><a class="btn" href="#order-mail">' + iconHtml('mail') +
      ' Aus Bestellmail übernehmen</a></div>'}
    ${goodsReceiptIncomingNotice()}
    <div id="ki-banner"></div>
    ${goodsReceiptAppHeadHtml()}
    <div id="lines"></div>
    <div class="btn-row">
      <button class="btn" id="add-spool">+ Filament</button>
      <button class="btn" id="add-hotend">+ Hotend / Düse</button>
      <button class="btn" id="add-expense">+ Zubehör</button>
    </div>
    <div class="sumbar">
      <div><div class="small muted" id="sum-info"></div><b id="sum-total"></b></div>
      <div class="btn-row"><button class="btn" id="reset">Leeren</button>
        <button class="btn" id="to-incoming" title="Bestellt, aber noch nicht da">${goodsReceiptDraft.incoming_id
        ? 'Zurück nach Unterwegs' : 'Unterwegs'}</button><button class="btn primary" id="book">Buchen</button></div>
    </div>
    <div class="section-title"><span>Zuletzt eingebucht</span></div>
    <div id="purchases"><div class="empty">Lädt …</div></div>`;
}
/**
 * Head of the goods receipt: date, shop, shipping, order number, note.
 * @returns {string} HTML
 */
function goodsReceiptAppHeadHtml() {
  return `<div class="card card-pad" data-vat-scope>
      <div class="form-grid">
        <label class="field">Datum<input type="date" data-h="date" value="${esc(goodsReceiptDraft.date)}"${documentDateAttrs()}></label>
        <label class="field">Shop<input type="text" data-h="shop" list="dl-shop" value="${esc(goodsReceiptDraft.shop)}" autocomplete="off"></label>
        <label class="field">Versand (€)<input type="text" inputmode="decimal" data-h="shipping" value="${esc(goodsReceiptDraft.shipping)}" placeholder="0,00"></label>
        ${vatShippingHtml(goodsReceiptDraft)}
        <label class="check full"><input type="checkbox" data-h="distribute_shipping"${goodsReceiptDraft.distribute_shipping
          ? ' checked' : ''}> Versand auf Rollen verteilen</label>
        <p class="small muted full" id="shipping-share" data-css="margin:0" hidden></p>
        <label class="field full" id="extra-shipping" hidden>Zusätzlicher Versand für diese Lieferung (€)<input type="text" inputmode="decimal"
          data-h="extra_shipping" value="${esc(goodsReceiptDraft.extra_shipping || '')}" placeholder="0,00"></label>
        <label class="field">Bestellnummer<input type="text" data-h="order_no" value="${esc(goodsReceiptDraft.order_no || '')}" autocomplete="off"></label>
        <label class="field">Notiz<input type="text" data-h="notes" value="${esc(goodsReceiptDraft.notes)}" placeholder="z. B. Rabattaktion"></label>
      </div>
    </div>`;
}
/** Wire up the header fields and buttons of the "Goods receipt" page. @returns {void} */
function goodsReceiptWire() {
  /** @type {HTMLInputElement[]} */ ($$('[data-h]', view)).forEach((el) => el.addEventListener(el.type === 'checkbox' ? 'change' : 'input', () => {
    goodsReceiptDraft[el.dataset.h] = el.type === 'checkbox' ? el.checked : el.value;
    goodsReceiptSaveDraft(); goodsReceiptUpdateSum();
  }));
  $('#add-spool').addEventListener('click', () => goodsReceiptAddDraftLine('spool'));
  $('#add-hotend').addEventListener('click', () => goodsReceiptAddDraftLine('hotend'));
  $('#add-expense').addEventListener('click', () => goodsReceiptAddDraftLine('expense'));
  $('#reset').addEventListener('click', () => {
    if (!confirm('Eingabe leeren?')) return;
    goodsReceiptDraft = inflowEmptyDraft();
    goodsReceiptSaveDraft(); renderGoodsReceipt();
  });
  $('#book').addEventListener('click', goodsReceiptBookDraft);
  $('#to-incoming').addEventListener('click', lockedClick(inflowFromDraft));
}
/** "Goods receipt" page: header (date, shop, shipping), lines, total and recent receipts. @returns {Promise<void>} */
async function renderGoodsReceipt() {
  routerSetTitle('Ware einbuchen');
  routerSetTopinfo('');
  // for colour-code suggestions and storage-place occupancy
  if (!state.spools || !state.spools.length) { try { state.spools = await api('GET', 'spools'); } catch { /* without spools: just no suggestions */ } }
  await locCatchUp(goodsReceiptDraft.items, goodsReceiptDraft.places);
  view.innerHTML = goodsReceiptHtml();
  goodsReceiptWire();
  goodsReceiptDrawLines();
  goodsReceiptDrawPurchases();
  purchaseWireTabs();
  purchaseCounts().then((n) => {
    const box = $('#purchase-tabs');
    if (box && location.hash.startsWith('#goods-receipt')) { box.innerHTML = purchaseTabsHtml('goods-receipt', n);
    purchaseWireTabs(); } });
}

/* ---------- Goods receipt: note „aus Bestellmail“ ---------- */
const GOODS_RECEIPT_AI_DIFF_MIN_EUR = 0.05; // smaller deviations from the mail are rounding
/**
 * Distribute the difference from the mail proportionally over the lines with a price (to the cent, remainder on the last one)
 * @param {number} expected value of goods according to the mail (without shipping)
 * @param {number} diff difference mail − items
 * @returns {void}
 */
function goodsReceiptAiSpreadDiff(expected, diff) {
  const lines = goodsReceiptDraft.items.filter((i) => goodsReceiptLineTotal(i) > 0);
  const base = lines.reduce((s, i) => s + goodsReceiptLineTotal(i), 0);
  if (!base) return;
  const target = Math.round(expected * 100);
  let given = 0;
  lines.forEach((it, idx) => {
    const c = idx === lines.length - 1 ? target - given : Math.round(target * goodsReceiptLineTotal(it) / base);
    given += c;
    it.price = String(c / 100).replace('.', ',');
    it.price_mode = 'total';
  });
  goodsReceiptSaveDraft(); goodsReceiptDrawLines();
  toast(`${fmtEur(diff)} anteilig auf ${lines.length} ${plural(lines.length, 'Position', 'Positionen')} verteilt`);
}
/**
 * Reconciliation of the lines with the total from the mail.
 * @param {AppReceiptKi} k
 * @param {number} sumLines sum of the items
 * @param {number|null} expected value of goods according to the mail
 * @param {number} diff difference
 * @returns {string} HTML
 */
function goodsReceiptAiSumHtml(k, sumLines, expected, diff) {
  // a sum in another currency cannot be compared with the euro lines, nor distributed over them
  if (k.currency && k.currency !== 'EUR') return k.total != null ? `<div class="small warn-txt" data-css="margin-top:4px">Summe laut Mail: ${fmtNum(k.total, 2)} ${esc(
    k.currency === 'XXX' ? 'in fremder Währung' : k.currency)}</div>` : '';
  if (Math.abs(diff) >= GOODS_RECEIPT_AI_DIFF_MIN_EUR) {
    return `<div class="small" data-css="margin-top:4px">Positionen ${fmtEur(sumLines)} · laut Mail ${fmtEur(expected)} (Summe ${fmtEur(
      k.total)} ohne Versand) → Differenz <b>${fmtEur(diff)}</b>${diff < 0 ? ' (Rabatt oder Guthaben?)' : ''}</div>
        <button class="btn sm" id="ki-spread" data-css="margin-top:6px">Differenz auf die Positionen verteilen</button>`;
  }
  return k.total != null ? `<div class="small ok-txt" data-css="margin-top:4px">✓ Summe passt zur Mail (${fmtEur(k.total)})</div>` : '';
}
/** Hints when the receipt comes from an order mail @returns {void} */
function goodsReceiptDrawAiBanner() {
  const box = $('#ki-banner');
  if (!box) return;
  const k = goodsReceiptDraft.ki;
  if (!k) { box.innerHTML = ''; return; }
  const sumLines = goodsReceiptDraft.items.reduce((s, i) => s + goodsReceiptLineTotal(i), 0);
  const expected = k.total != null ? k.total - parseMoney(goodsReceiptDraft.shipping) : null;
  const diff = expected != null ? roundCent(expected - sumLines) : 0;
  const yellow = goodsReceiptDraft.items.some((i) => i.ki && ((i.ki.hints || []).length || (i.ki.assumed || []).length));
  box.innerHTML = `
    <div class="card card-pad ki-banner">
      <div class="small"><b>Aus Bestellmail übernommen</b> · ${esc(k.name || '')} · ${esc(mailSrcLabel(k.source))}</div>
      ${(k.warnings || []).map((w) => `<div class="small warn-txt">⚠ ${esc(w)}</div>`).join('')}
      ${goodsReceiptAiSumHtml(k, sumLines, expected, diff)}
      ${yellow ? '<div class="small muted" data-css="margin-top:4px">Prüfe die gelb markierten Felder. Die App merkt sich deine Korrekturen für die nächste Mail.</div>' : ''}
      <button class="btn sm" id="ki-hide" data-css="margin-top:6px">Hinweis ausblenden</button>
    </div>`;
  const sp = $('#ki-spread');
  if (sp) sp.addEventListener('click', () => goodsReceiptAiSpreadDiff(expected, diff));
  $('#ki-hide').addEventListener('click', () => {
    delete goodsReceiptDraft.ki;
    goodsReceiptSaveDraft();
    goodsReceiptDrawAiBanner();
  });
}

// Fields that are only estimated from the mail (yellow)
const GOODS_RECEIPT_AI_FIELD_HINT = { manufacturer: /hersteller/i, material: /sorte/i, color: /farbe/i, name: /bezeichnung/i };
/**
 * Is this field only estimated from the mail (mark yellow)?
 * @param {AppReceiptLine} it
 * @param {string} k field name
 * @returns {boolean}
 */
function goodsReceiptAiYellow(it, k) {
  if (!it.ki || (it.ki.ok || []).includes(k)) return false;
  if ((it.ki.assumed || []).includes(k)) return true;
  const re = GOODS_RECEIPT_AI_FIELD_HINT[k];
  return !!re && (it.ki.hints || []).some((h) => re.test(h));
}

/**
 * Convert a line from the mail to another kind; quantity, price and description stay.
 * @param {AppReceiptLine} it
 * @param {'spool'|'hotend'|'expense'} kind
 * @returns {AppReceiptLine}
 */
function goodsReceiptConvertLine(it, kind) {
  const base = { qty: it.qty, price: it.price, price_mode: it.price_mode, shipping_in: it.shipping_in, ki: it.ki, line_id: it.line_id,
    vat_mode: it.vat_mode, vat_pct: it.vat_pct };
  const label = it.kind === 'spool' ? [it.manufacturer, it.material, it.color].filter(Boolean).join(' ') : it.kind === 'hotend' ? it.name : it.description;
  if (kind === 'spool') return { ...goodsReceiptNewSpoolLine(), ...base, manufacturer: it.manufacturer || '', material: '', color: '' };
  if (kind === 'hotend') return { ...goodsReceiptNewHotendLine(), ...base, manufacturer: it.manufacturer || 'BambuLab', name: label || '' };
  return { ...goodsReceiptNewExpenseLine(), ...base, description: label || '' };
}

/* ---------- Goods receipt: items ---------- */
// Detect a refill even if the checkbox is missing (e.g. from the order mail): wording like refill, spoolless or master spool …
const GOODS_RECEIPT_REFILL_RE = /refill|nachfüll|ohne spule|spulenlos|masterspool/i;
/** Is the line a refill? Checkbox set or recognised from the text. @param {AppReceiptLine} it @returns {boolean} */
const goodsReceiptIsRefill = (it) => !!it.refill || GOODS_RECEIPT_REFILL_RE.test(`${it.material || ''} ${it.color || ''} ${it.notes || ''}`);
/**
 * Fields of a filament item (manufacturer, material, color, weight, color code, checkbox).
 * @param {AppReceiptLine} it
 * @param {number} i index of the item
 * @param {function(string, string, string=, boolean=): string} f builds a text field
 * @returns {string} HTML
 */
function goodsReceiptLineSpoolFieldsHtml(it, i, f) {
  const isRefill = goodsReceiptIsRefill(it);
  return f('manufacturer', 'Hersteller', 'list="dl-manufacturer"') + f('material', 'Material', 'list="dl-material"') +
    f('color', 'Farbe', 'list="dl-color"', true) + f('weight_g', 'Gewicht (g)', 'inputmode="numeric"', true).replace('</label>', `${formWeightChips(it.weight_g)}</label>`) +
    `<div class="field full">Farbcode <span class="muted small">(optional, bekannte Farben übernimmt die App)</span>
          <span class="hexrow"><input type="color" data-hpick="${i}" value="${esc(pickerValue(it.color_hex, it.color))}" aria-label="Farbe wählen">
          <input type="text" data-i="${i}" data-k="color_hex" aria-label="Farbcode" value="${esc(it.color_hex || '')}" placeholder="#RRGGBB" maxlength="9" autocomplete="off"
        spellcheck="false"></span>
          <label class="check small" data-css="margin-top:6px"><input type="checkbox" data-hclear="${i}"${isClearHex(it.color_hex)
            ? ' checked' : ''}> klar / durchsichtig</label>${moreColorsHtml(it.more_colors, `data-i="${i}" data-k="more_colors"`)}</div>` +
    `<label class="check full"><input type="checkbox" data-chk="is_sample" data-i="${i}"${it.is_sample
      ? ' checked' : ''}> Probe <span class="muted small">(zählt nicht zum Bestand, Preis darf 0 sein)</span></label>` +
    `<label class="check full"><input type="checkbox" data-chk="refill" data-i="${i}"${isRefill
      ? ' checked' : ''}> ${iconHtml('reuse')} Refill <span class="muted small">(ohne eigene Spule, kommt auf eine Mehrweg-Spule)</span></label>` +
    (feat('sealed') ? `<label class="check full"><input type="checkbox" data-chk="sealed" data-i="${i}"${it.sealed === false
      ? '' : ' checked'}> ${iconHtml('lock')} eingeschweißt <span class="muted small">(noch in der Folie: keine Trocknen-Hinweise, bis du sie auspackst)</span></label>` : '') +
    goodsReceiptKindHtml(it, i);
}
/** Own kind of a filament line, only while there is one. @param {AppReceiptLine} it @param {number} i @returns {string} HTML */
const goodsReceiptKindHtml = (it, i) => (ownKindsOn()
  ? `<label class="field full">Eigene Art<select data-i="${i}" data-k="custom_kind">${ownKindsOptionsHtml(it.custom_kind, 'keine Art')}</select></label>` : '');
/**
 * Fields of a hotend item.
 * @param {AppReceiptLine} it
 * @param {number} i index of the item
 * @param {function(string, string, string=, boolean=): string} f builds a text field
 * @returns {string} HTML
 */
function goodsReceiptLineHotendFieldsHtml(it, i, f) {
  return f('name', 'Bezeichnung', 'list="dl-hotend_name" placeholder="z. B. H2C Induction Hotend"', true) +
    `<label class="field">Größe (mm)${formInputHtml({ type: 'nozzle' }, it.size, 'size').replace('<select ', `<select data-i="${i}" data-k="size" `)}</label>` + f('nozzle_type',
      'Düsenmaterial', 'list="dl-nozzle_type"') +
    f('flow', 'Flow', 'list="dl-flow"') + f('manufacturer', 'Hersteller', 'list="dl-manufacturer"');
}
/**
 * Fields of an accessory line.
 * @param {AppReceiptLine} it
 * @param {number} i index of the item
 * @param {function(string, string, string=, boolean=): string} f builds a text field
 * @returns {string} HTML
 */
function goodsReceiptLineExpenseFieldsHtml(it, i, f) {
  return f('description', 'Was?', 'placeholder="z. B. Druckplatte, PTFE-Schlauch, Kleber"', true) +
    f('category', 'Kategorie', 'list="dl-category"', true);
}
const GOODS_RECEIPT_LINE_FIELDS_OF_KIND = { spool: goodsReceiptLineSpoolFieldsHtml, expense: goodsReceiptLineExpenseFieldsHtml };
/** "2 pieces = 9.98 € · 4.99 € each", empty without a price @param {AppReceiptLine} it @returns {string} */
function goodsReceiptLineSumText(it) {
  const qty = goodsReceiptLineQty(it);
  const tot = goodsReceiptLineTotal(it);
  if (!tot) return ''; // no price yet: a sum of 0,00 € says nothing
  const paid = vatPaid(tot, it.vat_mode, it.vat_pct);
  return `${qty} Stück = ${fmtEur(tot)}${qty > 1 ? ` · ${fmtEur(tot / qty)} pro Stück` : ''}${paid === tot ? '' : ` · bezahlt ${fmtEur(paid)}`}`;
}
/**
 * Header of a line: number and kind (from the mail as a selection to switch it).
 * @param {AppReceiptLine} it
 * @param {number} i index of the item
 * @returns {string} HTML
 */
function goodsReceiptLineHeadHtml(it, i) {
  if (!it.ki) return `<span class="num">${i + 1}. ${GOODS_RECEIPT_KIND_LABEL[it.kind] || 'Filament'}</span>`;
  // from the mail: the kind of the line can still be switched
  return `<span class="num">${i + 1}. <select class="kind-sel" aria-label="Art der Zeile"
        data-kind="${i}">${Object.entries(GOODS_RECEIPT_KIND_LABEL).map(([k, l]) => `<option value="${k}"${k === it.kind
    ? ' selected' : ''}>${l}</option>`).join('')}</select></span>`;
}
/**
 * Row with mail text and AI hints for a line.
 * @param {AppReceiptLine} it
 * @returns {string} HTML, empty without mail reference
 */
function goodsReceiptLineAiHtml(it) {
  if (!(it.ki && (it.ki.mail || (it.ki.hints || []).length))) return '';
  return `<div class="ki-line small">${it.ki.mail ? `<span class="muted">Mail: ${esc(it.ki.mail)}</span>` : ''}${(it.ki.hints || []).length
    ? `<span class="warn-txt">${it.ki.hints.map(esc).join(' · ')}</span>` : ''}</div>`;
}
/**
 * Place options of a line: quantity, sample and what the other lines of this receipt already occupy.
 * @param {AppReceiptLine} it
 * @returns {{ probe: boolean, quantity: number, occupied: Object<string, number>, kind: number }}
 */
function goodsReceiptLocationOpts(it) {
  /** @type {Object<string, number>} */
  const occupied = {};
  for (const x of goodsReceiptDraft.items) if (x !== it && x.kind === 'spool' && x.location) occupied[x.location] = (occupied[x.location] || 0) + goodsReceiptLineQty(x);
  return { probe: !!it.is_sample, quantity: goodsReceiptLineQty(it), occupied, kind: Number(it.custom_kind) || 0 };
}
/**
 * "Suitable place" tiles of a spool line (with quantity and what other lines already occupy).
 * @param {AppReceiptLine} it
 * @param {number} i index of the item
 * @param {string} place chosen storage place
 * @returns {string} HTML
 */
const goodsReceiptLocationSuggestionHtml = (it, i, place) => locationsSuggestionHtml(locationsSuggestions(it.material, 'new',
  goodsReceiptIsRefill(it), goodsReceiptLocationOpts(it)), `e${i}`, place);
/**
 * Warning if the chosen place is not enough for the quantity of this line; with a "Distribute to free places" button.
 * @param {AppReceiptLine} it
 * @param {number} i index of the item
 * @returns {string} HTML, empty if everything matches
 */
function goodsReceiptLocationWarnHtml(it, i) {
  if (!feat('storage_rules') || it.kind !== 'spool' || !it.location || !locByName(it.location)) return '';
  const o = goodsReceiptLocationOpts(it), u = locUsage(it.location), free = u.free === null ? null : u.free - (o.occupied[it.location] || 0);
  if (free === null || free >= o.quantity) return '';
  const canDistribute = locationsDistribute(it.material, 'new', goodsReceiptIsRefill(it), o).some((t) => t.name && t.name !== it.location);
  const place = esc(it.location), wo = free <= 0 ? `„${place}“ ist voll` : `In „${place}“ ist nur noch Platz für ${free}`;
  const btn = canDistribute ? ` <button type="button" class="btn sm" data-locdistribute="${i}">Auf freie Plätze verteilen</button>`
    : ' Kein anderer Platz mit passender Regel und freiem Platz gefunden.';
  return `<div class="full small warn-txt" role="alert">${wo}, die Position hat ${o.quantity} ${o.quantity === 1 ? 'Rolle' : 'Rollen'}.${btn}</div>`;
}
/** Cents per euro */
const GOODS_RECEIPT_CENT = 100;
/** Round to cents. @param {number} euro @returns {number} */
const goodsReceiptCent = (euro) => Math.round(euro * GOODS_RECEIPT_CENT) / GOODS_RECEIPT_CENT;
/**
 * Split a line over several places: one line per place with the matching count; a remainder without a place stays without a storage place.
 * @param {number} i index of the item
 * @returns {void}
 */
function goodsReceiptLocationDistribute(i) {
  const it = goodsReceiptDraft.items[i], o = goodsReceiptLocationOpts(it);
  const parts = locationsDistribute(it.material, 'new', goodsReceiptIsRefill(it), o);
  if (!parts.some((t) => t.name && t.name !== it.location)) return;
  const sum = it.price_mode === 'total' ? parseMoney(it.price) : null;
  let assigned = 0;
  const fresh = parts.map((t, k) => {
    let price = it.price;
    if (sum !== null) {
      const part = k === parts.length - 1 ? goodsReceiptCent(sum - assigned) : goodsReceiptCent(sum * t.n / o.quantity);
      assigned += part;
      price = String(part).replace('.', ',');
    }
    return { ...it, qty: t.n, location: t.name, price: price };
  });
  fresh.forEach((x) => GOODS_RECEIPT_LOCATION_PREFILLED.add(x)); // a remainder without a place stays empty and is not prefilled afterwards
  goodsReceiptDraft.items.splice(i, 1, ...fresh);
  goodsReceiptSaveDraft();
  goodsReceiptDrawLines();
  toast(`Auf ${fresh.length} ${plural(fresh.length, 'Position', 'Positionen')} verteilt${fresh.some((x) => !x.location) ? ', für den Rest ist kein Platz frei' : ''}`);
}
/** Wire up the "Distribute to free places" buttons. @param {ParentNode} box @returns {void} */
const goodsReceiptWireLocationDistribute = (box) => $$('[data-locdistribute]', box).forEach((b) => b.addEventListener('click', () =>
  goodsReceiptLocationDistribute(Number(b.dataset.locdistribute))));
/**
 * Refresh the place warnings of all lines (other lines can occupy the same place); after entering count or storage place.
 * @param {HTMLElement} box box #lines
 * @returns {void}
 */
function goodsReceiptWireLocationWarning(box) {
  /** Rewrite warning fields. @returns {void} */
  const refresh = () => $$('[data-locwarn]', box).forEach((d) => {
    const i = Number(d.dataset.locwarn);
    d.innerHTML = goodsReceiptLocationWarnHtml(goodsReceiptDraft.items[i], i);
    goodsReceiptWireLocationDistribute(d);
  });
  $$('input[data-k="qty"]', box).forEach((el) => el.addEventListener('input', refresh));
  $$('select[data-k="location"]', box).forEach((el) => el.addEventListener('change', refresh));
  goodsReceiptWireLocationDistribute(box);
}/** Lines for which the place suggestion was already prefilled once (after that, what is chosen counts – also "no storage place") */
const GOODS_RECEIPT_LOCATION_PREFILLED = new WeakSet();
/**
 * Storage place of a spool line: if none is chosen yet, prefill the best matching place once (feature "storage_rules").
 * @param {AppReceiptLine} it
 * @returns {string}
 */
function goodsReceiptLocationPreselect(it) {
  if (it.kind !== 'spool' || it.location || GOODS_RECEIPT_LOCATION_PREFILLED.has(it)) return it.location;
  GOODS_RECEIPT_LOCATION_PREFILLED.add(it);
  const best = locationsSuggestions(it.material, 'new', goodsReceiptIsRefill(it), goodsReceiptLocationOpts(it))[0];
  if (best) it.location = best.name;
  return it.location;
}
/**
 * Storage-place selection of a line, for spools with a place suggestion.
 * @param {AppReceiptLine} it
 * @param {number} i index of the item
 * @returns {string} HTML
 */
function goodsReceiptLineLocationHtml(it, i) {
  const place = goodsReceiptLocationPreselect(it);
  const select = `<select data-i="${i}" data-k="location" data-place-target="e${i}">${locationOptions(place)}</select>`;
  return `<label class="field full">Lagerort${locPickWrap(select)}</label>${
    it.kind === 'spool' ? goodsReceiptLocationSuggestionHtml(it, i, place) : ''}<div class="full" data-locwarn="${i}">${goodsReceiptLocationWarnHtml(it, i)}</div>`;
}
/**
 * Card of an item in the goods receipt.
 * @param {AppReceiptLine} it
 * @param {number} i index of the item
 * @returns {string} HTML
 */
function goodsReceiptLineCardHtml(it, i) {
  /** Input field of an item. */
  const f = (k, l, extra = '', full = false) => `<label class="field${full ? ' full' : ''}">${l}<input type="text" data-i="${i}" data-k="${k}" value="${esc(numberText(it[
    k]))}" autocomplete="off"${goodsReceiptAiYellow(it, k) ? ' class="ki-guess"' : ''} ${extra}></label>`;
  const fields = (GOODS_RECEIPT_LINE_FIELDS_OF_KIND[it.kind] || goodsReceiptLineHotendFieldsHtml)(it, i, f);
  const isExpense = it.kind === 'expense';
  return `
      <div class="card card-pad" data-line="${i}" data-vat-scope>
        <div class="pos-head">
          ${goodsReceiptLineHeadHtml(it, i)}
          <span class="btn-row" data-css="flex:none">
            <button class="icon-btn" data-dup="${i}" aria-label="Duplizieren" title="Duplizieren">${ICON.copy}</button>
            <button class="icon-btn" data-del="${i}" aria-label="Entfernen" title="Entfernen">${ICON.trash}</button>
          </span>
        </div>
        <div class="form-grid">
          ${fields}
          ${f('qty', it.kind === 'spool' ? 'Anzahl <small class="muted">gleiche Rollen, auch vorhandene</small>' : 'Anzahl', 'inputmode="numeric"')}
          ${goodsReceiptAppLinePriceHtml(it, i)}${vatLineHtml(it, i)}
          ${isExpense ? '' : goodsReceiptLineLocationHtml(it, i)}
        </div>
        <div class="pos-foot"><span data-linesum="${i}">${goodsReceiptLineSumText(it)}</span></div>
        ${goodsReceiptLineAiHtml(it)}
      </div>`;
}
/**
 * Price field of a line including the "per piece / for all" switch.
 * @param {AppReceiptLine} it
 * @param {number} i  index of the item
 * @returns {string} HTML
 */
function goodsReceiptAppLinePriceHtml(it, i) {
  return `<label class="field">Preis (€)
            <input type="text" data-i="${i}" data-k="price" value="${esc(numberText(it.price))}" inputmode="decimal" placeholder="0,00" autocomplete="off">
          </label>
          <div class="field full" data-css="flex-direction:row;align-items:center;justify-content:space-between">
            <span>Preis gilt</span>
            <span class="seg"><button type="button" data-mode="unit" data-i="${i}" class="${it.price_mode !== 'total'
              ? 'on' : ''}">pro Stück</button><button type="button" data-mode="total" data-i="${i}" class="${it.price_mode === 'total' ? 'on' : ''}">für alle</button></span>
          </div>`;
}
/**
 * Color code: picker ↔ hex field ↔ „durchsichtig“
 * @param {HTMLElement} box box #lines
 * @returns {function(number, string): void} sets the color code of an item
 */
function goodsReceiptWireLineHex(box) {
  const hexInput = (i) => inputEl(`input[data-i="${i}"][data-k="color_hex"]`, box);
  const setHex = (i, v) => { goodsReceiptDraft.items[i].color_hex = v; const t = hexInput(i); if (t) t.value = v; goodsReceiptSaveDraft(); };
  /** @type {HTMLInputElement[]} */ ($$('[data-hpick]', box)).forEach((p) => {
    /** Take over the colour from the colour picker. */
    const fromPick = () => {
      const i = Number(p.dataset.hpick);
      setHex(i, p.value.toLowerCase() + (inputEl(`[data-hclear="${i}"]`, box).checked
      ? FORM_CLEAR_ALPHA : '')); };
    p.addEventListener('input', fromPick); p.addEventListener('change', fromPick);
  });
  /** @type {HTMLInputElement[]} */ ($$('[data-hclear]', box)).forEach((c) => c.addEventListener('change', () => {
    const i = Number(c.dataset.hclear);
    const h = normHex(goodsReceiptDraft.items[i].color_hex) || inputValue(`[data-hpick="${i}"]`, box).toLowerCase();
    setHex(i, c.checked ? h.slice(0, 7) + FORM_CLEAR_ALPHA : h.slice(0, 7));
  }));
  /** @type {HTMLInputElement[]} */ ($$('input[data-k="color_hex"]', box)).forEach((t) => t.addEventListener('input', () => {
    const i = Number(t.dataset.i), h = normHex(t.value);
    if (!h) return;
    inputEl(`[data-hpick="${i}"]`, box).value = h.slice(0, 7);
    inputEl(`[data-hclear="${i}"]`, box).checked = h.length === 9;
  }));
  return setHex;
}
/**
 * Colour code of an existing spool of the same kind, otherwise from the manufacturer's colour table (Filament Unger, SUNLU PETG …)
 * @param {AppReceiptLine} it
 * @returns {Promise<string|null|undefined>} colour code; undefined without colour tables, null on error
 */
async function goodsReceiptKnownColorHex(it) {
  const lc = (s) => String(s || '').trim().toLowerCase();
  const sameColor = (s) => s.color_hex && lc(s.color) === lc(it.color) && lc(s.manufacturer) === lc(it.manufacturer);
  const hit = (state.spools || []).find((s) => sameColor(s) && lc(s.material) === lc(it.material)) || (state.spools || []).find(sameColor);
  if (hit && hit.color_hex) return hit.color_hex;
  if (!feat('color_charts')) return undefined;
  try { return (await api('GET', `color-table?m=${encodeURIComponent(it.manufacturer || '')}&mat=${encodeURIComponent(it.material || '')}&color=${encodeURIComponent(
    it.color)}`)).hex; } catch { return null; }
}
/**
 * Known colour: suggest the colour code as long as the field is empty
 * @param {HTMLElement} box box #lines
 * @param {function(number, string): void} setHex sets the color code
 * @returns {void}
 */
function goodsReceiptWireLineKnownColor(box, setHex) {
  $$('input[data-k="color"], input[data-k="manufacturer"], input[data-k="material"]', box).forEach((el) => el.addEventListener('change', async () => {
    const i = Number(el.dataset.i), it = goodsReceiptDraft.items[i];
    if (it.kind !== 'spool' || !it.color || it.color_hex) return;
    const hex = await goodsReceiptKnownColorHex(it);
    // line meanwhile deleted/swapped or a colour code entered by the user → do not overwrite anything
    if (!hex || goodsReceiptDraft.items[i] !== it || it.color_hex) return;
    setHex(i, hex);
    inputEl(`[data-hpick="${i}"]`, box).value = pickerValue(hex);
    inputEl(`[data-hclear="${i}"]`, box).checked = isClearHex(hex);
  }));
}
/**
 * Colour names from the manufacturer table as suggestions in the colour field (own datalist per line)
 * @param {HTMLElement} box box #lines
 * @param {number} i index of the item
 * @returns {Promise<void>}
 */
async function goodsReceiptFillLineColorList(box, i) {
  const it = goodsReceiptDraft.items[i], inp = $(`input[data-i="${i}"][data-k="color"]`, box);
  if (!it || it.kind !== 'spool' || !inp) return;
  let colors = [];
  try { colors = (await api('GET', `color-table?m=${encodeURIComponent(it.manufacturer || '')}&mat=${encodeURIComponent(it.material || '')}`)).colors || []; } catch {
    /* without suggestions */ }
  let dl = $(`#dl-color-${i}`, box);
  if (!colors.length) {
    if (dl) dl.remove();
    inp.setAttribute('list', 'dl-color');
    return;
  }
  if (!dl) {
    dl = document.createElement('datalist');
    dl.id = `dl-color-${i}`;
    box.appendChild(dl);
  }
  dl.innerHTML = [...new Set(colors.map((c) => c.name))].map((n) => `<option value="${esc(n)}">`).join('');
  inp.setAttribute('list', dl.id);
}
/**
 * Load colour suggestions for all lines and fetch them again when manufacturer/material changes.
 * @param {HTMLElement} box box #lines
 * @returns {void}
 */
function goodsReceiptWireLineColorLists(box) {
  if (!feat('color_charts')) return;
  goodsReceiptDraft.items.forEach((_, i) => goodsReceiptFillLineColorList(box, i));
  $$('input[data-k="manufacturer"], input[data-k="material"]', box).forEach((el) => el.addEventListener('change', () => goodsReceiptFillLineColorList(box, Number(el.dataset.i))));
}
/** Take one field of a line into the draft. @param {HTMLInputElement} el field with data-k and data-i @returns {void} */
function goodsReceiptTakeField(el) {
  const i = Number(el.dataset.i);
  const it = goodsReceiptDraft.items[i];
  it[el.dataset.k] = el.value;
  // estimated field touched = confirmed; the app remembers it for the next mail
  if (it.ki && el.classList.contains('ki-guess')) { el.classList.remove('ki-guess'); (it.ki.ok ||= []).push(el.dataset.k); }
  goodsReceiptSaveDraft(); goodsReceiptUpdateLineSum(i); goodsReceiptUpdateSum();
  if (el.dataset.k === 'custom_kind') goodsReceiptDrawLines(); // the place suggestion follows the kind
}
/**
 * Take inputs, checkboxes, kind selection and price switches of the lines into draft.
 * @param {HTMLElement} box box #lines
 * @returns {void}
 */
function goodsReceiptWireLineInputs(box) {
  /** @type {HTMLInputElement[]} */ ($$('[data-chk]', box)).forEach((c) => c.addEventListener('change', () => {
    goodsReceiptDraft.items[Number(c.dataset.i)][c.dataset.chk] = c.checked;
    goodsReceiptSaveDraft(); goodsReceiptUpdateSum();
    if ((c.dataset.chk === 'refill' || c.dataset.chk === 'is_sample') && feat('storage_rules')) goodsReceiptDrawLines(); // recalculate the place suggestion "new refills only"
  }));
  /** @type {HTMLInputElement[]} */ ($$('[data-kind]', box)).forEach((s) => s.addEventListener('change', () => {
    const i = Number(s.dataset.kind);
    goodsReceiptDraft.items[i] = goodsReceiptConvertLine(goodsReceiptDraft.items[i], /** @type {AppReceiptLine['kind']} choice spool/hotend/expense */ (s.value));
    goodsReceiptSaveDraft(); goodsReceiptDrawLines();
  }));
  /** @type {HTMLInputElement[]} */ ($$('input[data-k], select[data-k]', box)).forEach((el) => el.addEventListener(el.tagName === 'SELECT' ? 'change' : 'input',
    () => goodsReceiptTakeField(el)));
  $$('[data-mode]', box).forEach((b) => b.addEventListener('click', () => {
    goodsReceiptDraft.items[Number(b.dataset.i)].price_mode = /** @type {'unit'|'total'} */ (b.dataset.mode);
    goodsReceiptSaveDraft();
    goodsReceiptDrawLines();
  }));
}
// Duplicate: same line below, without colour or description – the field gets focus right away
const GOODS_RECEIPT_LINE_FOCUS_AFTER_DUP = { spool: 'color', hotend: 'size', expense: 'description' };
/**
 * Copy the line below (without colour or description) and focus the field.
 * @param {number} i index of the item
 * @returns {void}
 */
function goodsReceiptDuplicateLine(i) {
  const copy = { ...goodsReceiptDraft.items[i], keep: undefined, shipping_in: undefined }; // lid number, history, paid shipping: one piece
  if (copy.kind === 'spool') { copy.color = ''; copy.color_hex = ''; copy.more_colors = ''; if (feat('storage_rules')) copy.location = ''; }
  if (copy.kind === 'expense') copy.description = '';
  goodsReceiptDraft.items.splice(i + 1, 0, copy);
  goodsReceiptSaveDraft();
  goodsReceiptDrawLines();
  const next = $(`[data-line="${i + 1}"] input[data-k="${GOODS_RECEIPT_LINE_FOCUS_AFTER_DUP[copy.kind] || 'color'}"]`);
  next && next.focus();
}
/**
 * "Duplicate" and "Remove" buttons of the lines.
 * @param {HTMLElement} box box #lines
 * @returns {void}
 */
function goodsReceiptWireLineButtons(box) {
  $$('[data-dup]', box).forEach((b) => b.addEventListener('click', () => goodsReceiptDuplicateLine(Number(b.dataset.dup))));
  $$('[data-del]', box).forEach((b) => b.addEventListener('click', () => {
    goodsReceiptDraft.items.splice(Number(b.dataset.del), 1);
    goodsReceiptSaveDraft();
    goodsReceiptDrawLines();
  }));
}
/**
 * Scroll to the last line and focus its first field.
 * @param {HTMLElement} box box #lines
 * @returns {void}
 */
function goodsReceiptScrollToLastLine(box) {
  const last = box.lastElementChild;
  last && last.scrollIntoView({ behavior: 'smooth', block: 'center' });
  const inp = last && $('input[data-k]', last);
  inp && setTimeout(() => inp.focus(), 250);
}
/**
 * Redraw the items of the goods receipt (draft.items).
 * @param {boolean} [scrollToEnd]  scroll to the new last line and focus it
 * @returns {void}
 */
function goodsReceiptDrawLines(scrollToEnd) {
  const box = $('#lines');
  box.innerHTML = goodsReceiptDraft.items.map(goodsReceiptLineCardHtml).join('') || '<div class="empty">Keine Positionen</div>';
  const setHex = goodsReceiptWireLineHex(box);
  goodsReceiptWireLineKnownColor(box, setHex);
  goodsReceiptWireLineColorLists(box);
  goodsReceiptWireLineInputs(box);
  locationsWireSuggestion(box);
  goodsReceiptWireLocationWarning(box);
  goodsReceiptWireLineButtons(box);
  vatShowAll();
  goodsReceiptUpdateSum();
  if (scrollToEnd) goodsReceiptScrollToLastLine(box);
}

/**
 * Refresh the total row of an item after an input.
 * @param {number} i index of the item
 * @returns {void}
 */
function goodsReceiptUpdateLineSum(i) {
  const el = $(`[data-linesum="${i}"]`);
  if (!el) return;
  el.textContent = goodsReceiptLineSumText(goodsReceiptDraft.items[i]);
}

/**
 * Shipping this receipt books. For a part delivery from "incoming": only its share, the extra field and a hint what stays on the way.
 * @returns {number} Euro
 */
function goodsReceiptShowShipping() {
  const d = inflowDeliveryShipping(goodsReceiptDraft), field = $('#extra-shipping'), hint = $('#shipping-share');
  if (field) field.hidden = !d?.part;
  if (hint) {
    hint.hidden = !d?.left;
    hint.textContent = d?.left ? `Diese Lieferung bekommt ${fmtEur(d.paid)} vom Versand. ${fmtEur(d.left)} bleiben unterwegs.` : '';
  }
  if (!d) return parseMoney(goodsReceiptDraft.shipping);
  return d.paid + (d.part ? parseMoney(goodsReceiptDraft.extra_shipping || '') : 0);
}
/** What "Book" sends: the draft; the extra shipping only where its field shows. @returns {object} */
function goodsReceiptBookBody() {
  const draft = goodsReceiptDraft, extra = inflowDeliveryShipping(draft)?.part ? draft.extra_shipping : undefined;
  // don't send waiting further orders along
  return { ...draft, extra_shipping: extra, ...(draft.ki && { ki: { ...draft.ki, next: undefined } }) };
}
/** Refresh the grand total and counters at the bottom of the goods receipt. @returns {void} */
function goodsReceiptUpdateSum() {
  const countOf = (kind) => goodsReceiptDraft.items.filter((i) => i.kind === kind).reduce((s, i) => s + goodsReceiptLineQty(i), 0);
  const sp = countOf('spool');
  const he = countOf('hotend');
  const ex = goodsReceiptDraft.items.filter((i) => i.kind === 'expense').length;
  const shipping = goodsReceiptShowShipping();
  const total = goodsReceiptDraft.items.reduce((s, i) => s + vatPaid(goodsReceiptLineTotal(i), i.vat_mode, i.vat_pct), 0)
    + vatPaid(shipping, goodsReceiptDraft.shipping_vat_mode, goodsReceiptDraft.shipping_vat_pct); // the sum is what gets paid
  $('#sum-info').textContent = [sp ? `${sp} ${plural(sp, 'Rolle', 'Rollen')}` : '', he ? `${he} ${plural(he, 'Hotend', 'Hotends')}` : '',
    ex ? `${ex} Zubehör` : '', shipping ? 'inkl. Versand' : ''].filter(
    Boolean).join(' · ') || 'Nichts eingetragen';
  $('#sum-total').textContent = fmtEur(total);
  goodsReceiptDrawAiBanner();
}

/* ---------- Book goods receipt ---------- */
/** Check the required fields per line; returns an error message or null @returns {string|null} */
function goodsReceiptDraftValidationError() {
  for (const [i, it] of goodsReceiptDraft.items.entries()) {
    const pos = `Position ${i + 1}`;
    if (it.kind === 'spool' && (!String(it.manufacturer).trim() || !String(it.material).trim())) return `${pos}: Hersteller und Material fehlen`;
    if (it.kind === 'hotend' && !String(it.name).trim()) return `${pos}: Bezeichnung fehlt`;
    if (it.kind === 'spool' && (it.color_hex && !HEX_RE.test(String(it.color_hex).trim()) || !moreColorsValid(it.more_colors)))
      return `${pos}: Farbcode als #RRGGBB angeben (durchsichtig #RRGGBBAA)`;
    if (it.kind === 'expense' && !String(it.description).trim()) return `${pos}: Beschreibung fehlt`;
  }
  return goodsReceiptDraft.items.length ? null : 'Keine Positionen';
}
/**
 * Feedback after booking ("Booked: 3 spools, 1 hotends …").
 * @param {{ spools?: number, hotends?: number, expenses?: number, shopping_done?: number }} r response of POST receipt
 * @returns {string}
 */
const goodsReceiptBookedText = (r) => `Gebucht: ${[r.spools ? `${r.spools} ${plural(r.spools, 'Rolle', 'Rollen')}` : '', r.hotends ? `${r.hotends} ${plural(r.hotends,
    'Hotend', 'Hotends')}` : '', r.expenses ? `${r.expenses} Zubehör` : ''].filter(
  Boolean).join(', ')}${r.shopping_done ? ` · ${r.shopping_done} vom Einkaufszettel gestrichen` : ''}`;
/**
 * Say what was booked. Pieces of the order that are still open stay in the incoming list; one tap moves them to the trash.
 * @param {Object<string, any>} r response of POST receipt
 * @returns {void}
 */
function goodsReceiptSayBooked(r) {
  const rest = r.incoming ? r.incoming.rest : 0;
  if (!rest) { toast(goodsReceiptBookedText(r)); return; }
  const text = `${goodsReceiptBookedText(r)} · ${rest} ${plural(rest, 'Stück bleibt unterwegs', 'Stück bleiben unterwegs')}`;
  toastWithButton(text, 'Rest kommt nicht mehr', async () => {
    try { undoToast('Rest liegt im Papierkorb', await api('DELETE', `incoming/${r.incoming.id}`)); } catch (e) { fail(e); }
  });
}
/** The delivery was booked on another device: offer the fresh list. @param {Error & {status?: number}} e @returns {Promise<boolean>} true = list opened */
async function goodsReceiptDeliveryGone(e) {
  if (e.status !== 409 || !goodsReceiptDraft.incoming_id) return false;
  const id = goodsReceiptDraft.incoming_id;
  if ((await api('GET', 'incoming')).some((x) => x.id === id || x.draft?.former_ids?.includes(id))) return false;
  if (!confirm(`${e.message}\n\nListe „Unterwegs“ neu laden?`)) return false;
  goodsReceiptDraft = inflowEmptyDraft();
  goodsReceiptSaveDraft();
  location.hash = '#inflow';
  return true;
}
/** Order mail in a currency other than euro? @param {Partial<AppReceiptDraft>} d @returns {boolean} */
const goodsReceiptForeign = (d) => !!d.ki && !!d.ki.currency && d.ki.currency !== 'EUR';
/** Lines of a foreign currency mail that still have no euro price. @param {Partial<AppReceiptDraft>} d @returns {number} */
const goodsReceiptOpenPrices = (d) => (goodsReceiptForeign(d) ? d.items.filter((it) => String(it.price ?? '').trim() === '').length : 0);
/** Ask before lines of a foreign currency mail are booked without a price. @returns {boolean} false = not now */
function goodsReceiptOpenPricesOk() {
  const open = goodsReceiptOpenPrices(goodsReceiptDraft);
  return !open || confirm(`Die Mail nennt keine Euro-Preise. ${open} ${plural(open, 'Position hat', 'Positionen haben')} noch keinen Preis. `
    + 'Nach dem Buchen zeigt der Bestand dafür „ohne Preis“. Trotzdem buchen?');
}
/** Book the goods receipt (create spools, hotends, accessories) and empty it for the next receipt. @returns {Promise<void>} */
async function goodsReceiptBookDraft() {
  const problem = goodsReceiptDraftValidationError();
  if (problem) { toast(problem); return; }
  if (!goodsReceiptOpenPricesOk()) return;
  await withBusy(buttonEl('#book'), async () => {
    await locCatchUp(goodsReceiptDraft.items, goodsReceiptDraft.places);
    let r;
    try { r = await apiBookOnce('POST', 'receipt', goodsReceiptBookBody()); } catch (e) {
      if (await goodsReceiptDeliveryGone(e)) return;
      throw e;
    }
    goodsReceiptSayBooked(r);
    purchaseUpdateShopBadge();
    // another order from the same mail is waiting → load it right away
    const k = goodsReceiptDraft.ki;
    const next = k && Array.isArray(k.next) ? k.next : [];
    goodsReceiptDraft = inflowEmptyDraft(goodsReceiptDraft.shop);
    goodsReceiptSaveDraft();
    await loadSuggest();
    if (goodsReceiptAppTakeOverNextOrder(k, next)) return;
    renderGoodsReceipt();
  }, '…', { staysBlocked: true }); // booked: blocked until the redraw (no second receipt)
}
/**
 * Load another order from the same mail straight into the goods receipt.
 * @param {AppReceiptKi|undefined} k  origin of the booked receipt
 * @param {object[]} next  waiting orders
 * @returns {boolean} true = taken over (page is already redrawn)
 */
function goodsReceiptAppTakeOverNextOrder(k, next) {
  if (!next.length) return false;
  mailTakeOverOrder(/** @type {MailJob} only the fields mailTakeOverOrder needs */ ({ id: k.job_id, name: k.name, source: k.source, step:
    (k.step || 1) + 1 }), next[0], next.slice(
    1), true);
  if (location.hash === '#goods-receipt') renderGoodsReceipt();
  return true;
}

/**
 * Row of a booked receipt: date, shop, content, total, buttons.
 * @param {object} p receipt from GET purchases
 * @returns {string} HTML
 */
function goodsReceiptPurchaseRowHtml(p) {
  return `
      <div class="item">
        <span class="grow">
          <div class="line1"><b>${fmtDate(p.date)}</b> ${esc(p.shop || '')}</div>
          <div class="line2">${[p.spool_count ? `${p.spool_count} ${plural(p.spool_count, 'Rolle', 'Rollen')}` : '', p.hotend_count ? `${p.hotend_count} ${plural(p.hotend_count,
              'Hotend', 'Hotends')}` : '', p.expense_count
            ? `${p.expense_count} Zubehör` : '', p.shipping ? `Versand ${fmtEur(p.shipping)}${p.shipping_distributed ? ' (verteilt)' : ''}` : '', p.order_no
              ? `Nr. ${p.order_no}` : '', p.notes].filter(Boolean).map(esc).join(' · ')}</div>
        </span>
        <span class="price">${fmtPaid(p.total)}</span>
        <button class="icon-btn" data-tozl="${p.id}" aria-label="Zurück nach Unterwegs" title="Noch nicht da: zurück nach Unterwegs">${iconHtml('truck')}</button>
        <button class="icon-btn" data-receipt-cancel="${p.id}" aria-label="Eingang stornieren" title="Eingang stornieren">${ICON.trash}</button>
      </div>`;
}
/**
 * What the cancel question says about pieces that were used: printed, empty and lent spools and used accessories, each with its number.
 * @param {{ spools: AppPurchasePart[], expenses: { used?: number }[] }} d response of purchases/:id/items
 * @returns {string} empty if nothing was used
 */
function goodsReceiptUsedText(d) {
  /** One line of the list, empty without such spools. */
  const rolls = (test, what) => { const n = d.spools.filter(test).length; return n ? `\n• ${n} ${plural(n, 'Rolle', 'Rollen')} ${what}` : ''; };
  const pieces = d.expenses.reduce((n, e) => n + (e.used || 0), 0);
  const list = rolls((s) => s.printed, 'schon bedruckt') + rolls((s) => s.status === 'empty', 'schon verbraucht') + rolls((s) => !!s.lent_to, 'gerade verliehen')
    + (pieces ? `\n• ${pieces} Stück Zubehör benutzt oder aufgebraucht` : '');
  return list ? `\n\nSchon benutzt, die App löscht es mit:${list}\n\nDeine Drucke bleiben im Verlauf.` : '';
}
/** "Recent receipts" list with "back to inflow" and "cancel" buttons. @returns {Promise<void>} */
async function goodsReceiptDrawPurchases() {
  const box = $('#purchases');
  try {
    const list = await api('GET', 'purchases');
    if (!list.length) { box.innerHTML = '<div class="empty">Noch keine Eingänge gebucht.</div>'; return; }
    box.innerHTML = `<div class="card">${list.slice(0, PURCHASES_SHOWN).map(goodsReceiptPurchaseRowHtml).join('')}</div>`;
    $$('[data-tozl]', box).forEach((b) => b.addEventListener('click', () => inflowPurchaseDialog(list.find((x) => x.id === Number(b.dataset.tozl)))));
    $$('[data-receipt-cancel]', box).forEach((b) => b.addEventListener('click', lockedClick(async () => {
      const p = list.find((x) => x.id === Number(b.dataset.receiptCancel));
      const opened = p.opened_count ? ` (davon ${p.opened_count} angebrochen)` : '';
      let used = '';
      try { used = goodsReceiptUsedText(await api('GET', `purchases/${p.id}/items`)); } catch (e) { fail(e); return; }
      if (!confirm(`Eingang vom ${fmtDate(
        p.date)} stornieren?\n\nDas löscht ${p.spool_count} ${plural(p.spool_count, 'Rolle', 'Rollen')}${opened}, ${p.hotend_count} ${plural(p.hotend_count,
            'Hotend', 'Hotends')} und ${p.expense_count} Zubehör-Posten dieses Eingangs.${used}\n\nDer Eingang ` +
          `liegt danach 30 Tage im Papierkorb.`)) return;
      try {
        const r = await api('DELETE', `purchases/${p.id}`);
        undoToast('Eingang storniert', r, goodsReceiptDrawPurchases);
        goodsReceiptDrawPurchases();
      } catch (e) { fail(e); }
    })));
  } catch (e) { box.innerHTML = `<div class="empty">${esc(e.message)}</div>`; }
}
