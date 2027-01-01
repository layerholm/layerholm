'use strict';
/* Layerholm – "Purchase receipt" dialog (feature "purchase_receipts", server: lib/billing/purchase-receipt.js): one receipt for one or more devices
   (printer, AMS), own amount per device, chosen line item of the receipt or "included in delivery (0 €)". A device without a receipt
   can be assigned to an existing receipt (e.g. the AMS that came with the printer). Suggestion per device: the line item
   whose text matches the device ("AMS HT"), otherwise – only with a single device – the total amount with a clear note.
   Provides: receiptDeviceDialog, receiptDeviceToSuggestion, receiptDeviceMatchPosition (also for tests/unit/purchase-receipts.test.mjs).
   Depends on: purchase-receipt.js (purchaseReceiptFormHtml, purchaseReceiptWireUntil, purchaseReceiptWireSuggest, purchaseReceiptUseSuggestion,
   purchaseReceiptUploadChosen, purchaseReceiptLoad, purchaseReceiptItems, purchaseReceiptMoneyText, purchaseReceiptMarkGuess …),
   basics.js (api, esc, fmtEur, toast, fail, $, $$), forms.js (formOpenModal, formModal). */
// Prefix: receiptDevice – global names in this file start with receiptDevice… or RECEIPT_DEVICE_… (tools/global-names.mjs checks this)

/**
 * Device on a receipt (GET purchase receipt endpoint, receipt/<id>)
 * @typedef {object} ReceiptDeviceDevice
 * @property {'printer'|'ams'} kind
 * @property {number} id
 * @property {string} name
 * @property {string|null} [type]
 * @property {number|null} amount
 * @property {boolean} [included]
 * @property {number|null} [position]
 */
/**
 * Receipt with devices (GET purchase receipt endpoint, receipt/<id>)
 * @typedef {object} ReceiptDeviceReceipt
 * @property {number} [id]
 * @property {string|null} [shop]
 * @property {string|null} [receipt_no]
 * @property {string|null} [purchase_date]
 * @property {number} [warranty_months]
 * @property {number|null} [total]
 * @property {Array<{text: string, amount: number}>} positions
 * @property {{ name: string, type: string, size: number }|null} [file]
 * @property {ReceiptDeviceDevice[]} devices
 */

/** Words that do not distinguish anything between devices and line items */
const RECEIPT_DEVICE_STOP = new Set(['bambu', 'lab', 'drucker', 'printer', '3d', 'combo', 'mit', 'und', 'with', 'and', 'set', 'der', 'die', 'das', 'inkl', 'incl']);
const RECEIPT_DEVICE_CENT = 0.005;
const RECEIPT_DEVICE_HIT_POINTS = 10;
const RECEIPT_DEVICE_PHRASE_POINTS = 5;
/** open dialog: receipt (null = new), line items, after saving */
let receiptDeviceState = { seen: '', bid: /** @type {number|null} */ (null), positions: /** @type {Array<{text: string, amount: number}>} */ ([]),
  after: /** @type {(() => void)|null} */ (null) };

/** Split text into comparable words (lowercase, no punctuation, no filler words). @param {string} text @returns {string[]} */
function receiptDeviceTokens(text) {
  const words = String(text || '').toLowerCase().replace(/[^a-z0-9äöüß]+/g, ' ').split(' ');
  return [...new Set(words.filter((w) => (w.length >= 2 || /\d/.test(w)) && !RECEIPT_DEVICE_STOP.has(w)))];
}
/**
 * Points of a line item for a device: per shared word, plus a bonus if the type ("AMS HT") appears verbatim.
 * Digits alone ("2") are not enough – at least one word with letters must match.
 * @param {string[]} tokens Words of the device
 * @param {string} type Model or AMS type
 * @param {string} text Text of the line item
 * @returns {number}
 */
function receiptDeviceScore(tokens, type, text) {
  const words = new Set(receiptDeviceTokens(text));
  const hits = tokens.filter((t) => words.has(t));
  if (!hits.some((t) => /[a-zäöüß]/.test(t))) return 0;
  const phrase = receiptDeviceTokens(type).join(' ');
  return hits.length * RECEIPT_DEVICE_HIT_POINTS + (phrase && ` ${receiptDeviceTokens(text).join(' ')} `.includes(` ${phrase} `) ? RECEIPT_DEVICE_PHRASE_POINTS : 0);
}
/**
 * Matching line item for a device (compare name and type with the line item text).
 * @param {{ name?: string, type?: string|null }} dev
 * @param {Array<{text: string, amount: number}>} positions
 * @param {Set<number>} [used] Line items already assigned to other devices
 * @returns {number|null} Index of the line item or null
 */
function receiptDeviceMatchPosition(dev, positions, used = new Set()) {
  const tokens = receiptDeviceTokens(`${dev.name || ''} ${dev.type || ''}`);
  let best = null, bestScore = 0;
  positions.forEach((p, i) => {
    const score = used.has(i) ? 0 : receiptDeviceScore(tokens, dev.type || '', p.text);
    if (score > bestScore) { best = i; bestScore = score; }
  });
  return best;
}
/** Amount from the input field ("1.299,00", "349"): empty = null. @param {string} text @returns {number|null} */
function receiptDeviceParse(text) {
  const n = readNumberText(text || '', true);
  return Number.isFinite(n) ? n : null;
}

/**
 * Name of a device with a symbol (🖨 printer, 🧩 AMS).
 * @param {{ kind: string, name: string }} g
 * @returns {string} HTML
 */
const receiptDeviceNameHtml = (g) => `${g.kind === 'printer' ? '🖨' : '🧩'} ${esc(g.name)}`;
/**
 * Selection of the line items for a row.
 * @param {number|null|undefined} chosen
 * @returns {string} HTML (empty without line items)
 */
function receiptDevicePositionSelectHtml(chosen) {
  if (!receiptDeviceState.positions.length) return '';
  const opts = receiptDeviceState.positions.map((p, i) => `<option value="${i}"${chosen === i ? ' selected' : ''}>${fmtEur(p.amount)} · ${esc(p.text)}</option>`).join('');
  return `<label class="field">Position auf dem Beleg<select data-receipt-device-pos><option value="">keine</option>${opts}</select></label>`;
}
/**
 * Row of a device: name, amount, line item, "included in delivery", detach.
 * @param {ReceiptDeviceDevice} g
 * @returns {string} HTML
 */
function receiptDeviceRowHtml(g) {
  const note = g.kind === 'printer' ? 'Kaufpreis in der Kostenrechnung' : 'zählt bei „Kosten je Drucker“ beim Drucker ' + terms('der Mehrfarb-Einheit');
  return `<div class="receipt-device-row" data-kind="${g.kind}" data-id="${g.id}">
      <div class="receipt-device-head"><b>${iconHtml(g.kind === 'printer' ? 'printer' : 'ams')} ${
        esc(g.name)}</b><button type="button" class="linkbtn danger" data-receipt-device-remove>vom Beleg lösen</button></div>
      <div class="receipt-device-fields"><label class="field">Betrag für dieses Gerät (€) <small class="muted">${note}</small>` +
        `<input type="text" inputmode="decimal" data-receipt-device-amount value="${esc(g.included ? '0,00' : purchaseReceiptMoneyText(g.amount))}"${g.included ? ' disabled' :
          ''}></label>
        ${receiptDevicePositionSelectHtml(g.position)}
        <label class="check full"><input type="checkbox" data-receipt-device-incl${g.included ? ' checked' :
          ''}> im Lieferumfang (0 €), z. B. mit dem Drucker geliefert</label></div>
      <div class="small" data-receipt-device-hint></div></div>`;
}
/**
 * Selection "+ add device": all printers and AMS units that are not yet on the receipt.
 * @param {ReceiptDeviceDevice[]} onDoc
 * @returns {string} HTML
 */
function receiptDeviceAddSelectHtml(onDoc) {
  const taken = new Set(onDoc.map((g) => `${g.kind}:${g.id}`));
  const opts = [...purchaseReceiptItems.values()].filter((b) => !taken.has(`${b.kind}:${b.id}`)).map((b) => `<option value="${b.kind}:${b.id}">${receiptDeviceNameHtml(b)}${
    b.receipt_id
    ? ' (hat schon einen Beleg)' : ''}</option>`).join('');
  return opts ? `<select id="receipt-device-add" aria-label="Gerät hinzufügen"><option value="">+ Gerät hinzufügen …</option>${opts}</select>` : '';
}
/**
 * Selection "assign to existing receipt" (only for a device's new receipt).
 * @param {ReceiptDeviceReceipt[]} docs
 * @returns {string} HTML
 */
function receiptDevicePickHtml(docs) {
  if (!docs.length) return '';
  const label = (d) => [d.shop, d.receipt_no, d.purchase_date ? fmtDate(d.purchase_date) : '', d.devices.map((g) => g.name).join(', ')].filter(Boolean).join(' · ');
  return `<label class="field full">Beleg <small class="muted">Gerät auf einem vorhandenen Beleg (z. B. ${terms('eine Mehrfarb-Einheit')}, die mit dem Drucker kam)</small>
      <select id="receipt-device-pick"><option value="">Neuer Beleg</option>${docs.map((d) => `<option value="${d.id}">${esc(label(d))}</option>`).join('')}</select></label>`;
}
/**
 * Content of the dialog: optionally selection of an existing receipt, header and file, devices with amounts, total.
 * @param {ReceiptDeviceReceipt} doc
 * @param {ReceiptDeviceReceipt[]} docs Existing receipts (only for a new receipt)
 * @returns {string} HTML
 */
function receiptDeviceBodyHtml(doc, docs) {
  const link = doc.id ? `<a class="purchase-receipt-link" href="/api/purchase-receipts/receipt/${doc.id}/file" download>${iconHtml('invoices')} Datei ansehen</a>` +
    ' · <button type="button" class="linkbtn" id="receipt-device-read-stored">Positionen aus der Datei lesen</button>' : '';
  return `${receiptDevicePickHtml(docs)}${purchaseReceiptFormHtml(doc, link)}
    <div class="section-title"><span>Geräte auf diesem Beleg</span></div>
    <div id="receipt-device-rows">${doc.devices.map(receiptDeviceRowHtml).join('')}</div>
    <div class="receipt-device-add">${receiptDeviceAddSelectHtml(doc.devices)}</div>
    <div id="receipt-device-sum" class="small" role="status" aria-live="polite"></div><div id="receipt-split-box"></div>`;
}

/**
 * New receipt for a device, prefilled with what is already on the device (printer: purchase date and price).
 * @param {{ kind: 'printer'|'ams', id: number }} focus
 * @returns {ReceiptDeviceReceipt}
 */
function receiptDeviceNewDoc(focus) {
  const b = purchaseReceiptOf(focus.kind, focus.id);
  const g = { kind: focus.kind, id: focus.id, name: b ? b.name : '', type: b ? b.type : null, amount: b ? b.price ?? null : null, included: false, position: null };
  return { purchase_date: b ? b.purchase_date : null, warranty_months: b ? b.warranty_months : PURCHASE_RECEIPT_DEFAULT_MONTHS, total: g.amount, positions: [], file: null,
    devices: [g] };
}

/**
 * "Purchase receipt" dialog: edit an existing receipt (bid) or create a new one for the device.
 * @param {number|null} bid
 * @param {{ kind: 'printer'|'ams', id: number }|null} focus Device the dialog was opened from (if missing on the receipt, it is added)
 * @param {function(): void} [after] after saving
 * @returns {Promise<void>}
 */
async function receiptDeviceDialog(bid, focus, after) {
  let doc = null, docs = [];
  try {
    if (bid) doc = await api('GET', `purchase-receipts/receipt/${bid}`);
    else docs = (await api('GET', 'purchase-receipts/receipt')).items;
  } catch (e) { fail(e); return; }
  const start = doc || receiptDeviceNewDoc(focus);
  receiptDeviceState = { bid, positions: start.positions || [], after: after || null, seen: JSON.stringify(doc) };
  const title = doc ? `Kaufbeleg${[doc.shop, doc.receipt_no].filter(Boolean).length ? `: ${[doc.shop, doc.receipt_no].filter(Boolean).join(' ')}` : ''}`
    : `Kaufbeleg: ${start.devices[0].name}`;
  formOpenModal({ title, submitLabel: 'Speichern', body: receiptDeviceBodyHtml(start, docs), onSubmit: (d) => receiptDeviceSave(d), onDelete: doc ?
    () => receiptDeviceDelete(doc) : undefined });
  purchaseReceiptWireUntil();
  purchaseReceiptWireSuggest();
  receiptDeviceWire(focus);
}

/** Rows of the dialog. @returns {HTMLElement[]} */
const receiptDeviceRows = () => $$('#receipt-device-rows .receipt-device-row');
/**
 * Input fields of a row.
 * @param {HTMLElement} row
 * @returns {{ amount: HTMLInputElement, pos: HTMLSelectElement|null, incl: HTMLInputElement, hint: HTMLElement }}
 */
const receiptDeviceFieldsOf = (row) => ({ amount: inputEl('[data-receipt-device-amount]', row), pos: /** @type {HTMLSelectElement|null} */ (row.querySelector(
  '[data-receipt-device-pos]')),
  incl: inputEl('[data-receipt-device-incl]', row), hint: /** @type {HTMLElement} */ (row.querySelector('[data-receipt-device-hint]')) });
/** Name and type of the device of a row (from the loaded devices). @param {HTMLElement} row @returns {{ name: string, type: string|null }} */
function receiptDeviceDevOf(row) {
  const b = purchaseReceiptOf(/** @type {'printer'|'ams'} */ (row.dataset.kind), Number(row.dataset.id));
  return { name: b ? b.name : row.querySelector('b').textContent, type: b ? b.type || null : null };
}

/**
 * Wire up the dialog: rows, add, choose existing receipt, delete or read the file, total.
 * @param {{ kind: 'printer'|'ams', id: number }|null} focus
 * @returns {void}
 */
function receiptDeviceWire(focus) {
  const rows = $('#receipt-device-rows');
  rows.addEventListener('input', (ev) => receiptDeviceOnRowInput(ev));
  rows.addEventListener('change', (ev) => receiptDeviceOnRowChange(ev));
  rows.addEventListener('click', (ev) => receiptDeviceOnRowClick(ev));
  $('#receipt-device-add')?.addEventListener('change', (ev) => receiptDeviceOnAdd(/** @type {HTMLSelectElement} */ (ev.target)));
  $('#receipt-device-pick')?.addEventListener('change', (ev) => receiptDeviceOnPick(/** @type {HTMLSelectElement} */ (ev.target), focus));
  formEl('#modal form').total.addEventListener('input', receiptDeviceSum);
  $('#purchase-receipt-del')?.addEventListener('click', lockedClick(receiptDeviceDeleteFile));
  $('#receipt-device-read-stored')?.addEventListener('click', receiptDeviceReadStored);
  if (focus && !receiptDeviceRows().some((r) => r.dataset.kind === focus.kind && Number(r.dataset.id) === focus.id)) receiptDeviceAddRow(focus.kind, focus.id);
  receiptDeviceSum();
  receiptDeviceRefreshSplit();
}
/** Amount changed: marker and note removed, total recalculated. @param {Event} ev @returns {void} */
function receiptDeviceOnRowInput(ev) {
  const row = /** @type {HTMLElement} */ (/** @type {HTMLElement} */ (ev.target).closest('.receipt-device-row'));
  if (!row || !(/** @type {HTMLElement} */ (ev.target)).matches('[data-receipt-device-amount]')) return;
  purchaseReceiptClearGuess(ev);
  if (ev.isTrusted) receiptDeviceFieldsOf(row).hint.textContent = '';
  receiptDeviceSum();
}
/** Line item chosen (take over the amount) or "included in delivery" toggled (0 €, field locked). @param {Event} ev @returns {void} */
function receiptDeviceOnRowChange(ev) {
  const t = /** @type {HTMLElement} */ (ev.target), row = /** @type {HTMLElement} */ (t.closest('.receipt-device-row'));
  if (!row) return;
  const f = receiptDeviceFieldsOf(row);
  if (t === f.pos && f.pos.value !== '') { f.incl.checked = false; f.amount.disabled = false; f.amount.value = purchaseReceiptMoneyText(receiptDeviceState.positions[Number(
    f.pos.value)].amount); }
  if (t === f.incl) { f.amount.disabled = f.incl.checked; f.amount.value = f.incl.checked ? '0,00' : ''; if (f.pos && f.incl.checked) f.pos.value = ''; }
  f.amount.classList.remove(PURCHASE_RECEIPT_GUESS_CLASS);
  f.hint.textContent = '';
  receiptDeviceSum();
}
/** "detach from receipt": remove the row (at least one device stays). @param {Event} ev @returns {void} */
function receiptDeviceOnRowClick(ev) {
  const btn = /** @type {HTMLElement} */ (ev.target).closest('[data-receipt-device-remove]');
  if (!btn) return;
  if (receiptDeviceRows().length <= 1) { toast('Ein Gerät muss am Beleg bleiben. Sonst lösche den Beleg'); return; }
  btn.closest('.receipt-device-row').remove();
  receiptDeviceRefreshAdd();
  receiptDeviceSum();
}
/** The section "split the price of a combo" for the devices on the receipt now; one that is open stays as it is. @returns {void} */
function receiptDeviceRefreshSplit() {
  if ($('#receipt-split[open]')) return;
  $('#receipt-split-box').innerHTML = receiptSplitHtml();
  receiptSplitWire();
}
/** Rebuild the selection "+ add device" (after add/detach). @returns {void} */
function receiptDeviceRefreshAdd() {
  const box = $('.receipt-device-add');
  box.innerHTML = receiptDeviceAddSelectHtml(receiptDeviceRows().map((r) => ({ kind: /** @type {'printer'|'ams'} */ (r.dataset.kind), id: Number(r.dataset.id), name: '',
    amount: null })));
  receiptDeviceRefreshSplit();
  $('#receipt-device-add')?.addEventListener('change', (ev) => receiptDeviceOnAdd(/** @type {HTMLSelectElement} */ (ev.target)));
}
/** Add a device from the selection. @param {HTMLSelectElement} sel @returns {void} */
function receiptDeviceOnAdd(sel) {
  if (!sel.value) return;
  const [kind, id] = sel.value.split(':');
  receiptDeviceAddRow(/** @type {'printer'|'ams'} */ (kind), Number(id));
}
/**
 * Append a row for a device and suggest an amount right away; note if it is so far on another receipt.
 * @param {'printer'|'ams'} kind
 * @param {number} id
 * @returns {void}
 */
function receiptDeviceAddRow(kind, id) {
  const b = purchaseReceiptOf(kind, id);
  $('#receipt-device-rows').insertAdjacentHTML('beforeend', receiptDeviceRowHtml({ kind, id, name: b ? b.name : `#${id}`, amount: null }));
  const row = receiptDeviceRows().at(-1);
  receiptDeviceSuggestRow(row, receiptDeviceUsedPositions(row));
  if (b && b.receipt_id && b.receipt_id !== receiptDeviceState.bid) {
    receiptDeviceFieldsOf(row).hint.insertAdjacentHTML('beforeend', '<div class="muted">Steht bisher auf einem anderen Beleg. Beim Speichern hängt die App es hierher um.</div>');
  }
  receiptDeviceRefreshAdd();
  receiptDeviceSum();
}
/**
 * Existing receipt chosen: reopen the dialog with this receipt, the device is added.
 * @param {HTMLSelectElement} sel
 * @param {{ kind: 'printer'|'ams', id: number }|null} focus
 * @returns {void}
 */
function receiptDeviceOnPick(sel, focus) {
  if (!sel.value) return;
  if (formModal.querySelector('form[data-dirty]') && !confirm(FORM_DISCARD_QUESTION)) { sel.value = ''; return; }
  const bid = Number(sel.value), after = receiptDeviceState.after;
  formModal.close();
  setTimeout(() => receiptDeviceDialog(bid, focus, after), 0);
}

/**
 * Line items that other rows have already chosen.
 * @param {HTMLElement|null} [except] do not count this row
 * @returns {Set<number>}
 */
function receiptDeviceUsedPositions(except = null) {
  const used = new Set();
  for (const r of receiptDeviceRows()) if (r !== except && receiptDeviceFieldsOf(r).pos?.value) used.add(Number(receiptDeviceFieldsOf(r).pos.value));
  return used;
}
/**
 * Suggest an amount for a row (only empty or still its own suggestion): matching line item, otherwise – with only one device – the total amount.
 * @param {HTMLElement} row
 * @param {Set<number>} used
 * @returns {void}
 */
function receiptDeviceSuggestRow(row, used) {
  const f = receiptDeviceFieldsOf(row);
  if (f.incl.checked || (f.amount.value.trim() && !f.amount.classList.contains(PURCHASE_RECEIPT_GUESS_CLASS))) return;
  const dev = receiptDeviceDevOf(row), i = receiptDeviceMatchPosition(dev, receiptDeviceState.positions, used);
  if (i !== null) return receiptDeviceSetGuess(f, i);
  const total = receiptDeviceParse(formEl('#modal form').total.value);
  const inUsed = receiptDeviceMatchPosition(dev, receiptDeviceState.positions);
  if (inUsed !== null) f.hint.innerHTML = `<div class="ki-warn">Steht wohl mit in „${esc(receiptDeviceState.positions[inUsed].text)}“. Dann „im Lieferumfang“ ankreuzen.</div>`;
  else if (receiptDeviceRows().length === 1 && total !== null) receiptDeviceSetTotalGuess(f, total);
  else f.hint.innerHTML = '<span class="muted">Betrag für dieses Gerät eintragen oder eine Position wählen.</span>';
}
/**
 * Enter the matching line item as a suggestion.
 * @param {ReturnType<typeof receiptDeviceFieldsOf>} f
 * @param {number} i Index of the line item
 * @returns {void}
 */
function receiptDeviceSetGuess(f, i) {
  if (f.pos) f.pos.value = String(i);
  f.amount.value = purchaseReceiptMoneyText(receiptDeviceState.positions[i].amount);
  purchaseReceiptMarkGuess(f.amount);
  f.hint.innerHTML = `<div class="ki-warn">${iconHtml('invoices')} Position „${esc(receiptDeviceState.positions[i].text)}“ passt zum Gerät. Prüfe sie.</div>`;
}
/**
 * Total amount only as a prefill – with a clear note that the receipt may contain other items.
 * @param {ReturnType<typeof receiptDeviceFieldsOf>} f
 * @param {number} total
 * @returns {void}
 */
function receiptDeviceSetTotalGuess(f, total) {
  f.amount.value = purchaseReceiptMoneyText(total);
  purchaseReceiptMarkGuess(f.amount);
  f.hint.innerHTML = '<div class="ki-warn">⚠ Gesamtbetrag des Belegs vorbelegt. Stehen weitere Dinge darauf (Filament, Zubehör …), '
    + 'trag nur den Betrag für dieses Gerät ein oder wähle eine Position.</div>';
}
/** After reading a file (purchase-receipt.js): accept new line items and suggest the device amounts. @param {PurchaseReceiptSuggestion} s @returns {void} */
function receiptDeviceToSuggestion(s) {
  if (!$('#receipt-device-rows')) return;
  if (s.positions && s.positions.length && !purchaseReceiptForeign(s)) {
    receiptDeviceState.positions = s.positions;
    for (const r of receiptDeviceRows()) receiptDeviceSetPositionSelect(r);
  }
  for (const r of receiptDeviceRows()) receiptDeviceSuggestRow(r, receiptDeviceUsedPositions(r));
  receiptDeviceSum();
}
/** Rebuild the line item selection of a row (new line items from the receipt). @param {HTMLElement} row @returns {void} */
function receiptDeviceSetPositionSelect(row) {
  const old = row.querySelector('[data-receipt-device-pos]');
  const html = receiptDevicePositionSelectHtml(null);
  if (old) old.closest('label').outerHTML = html;
  else row.querySelector('[data-receipt-device-amount]').closest('label').insertAdjacentHTML('afterend', html);
}

/** Sum of the amounts against the total: assigned, not assigned or too much. @returns {void} */
function receiptDeviceSum() {
  const out = $('#receipt-device-sum');
  if (!out) return;
  const assigned = receiptDeviceRows().reduce((s, r) => s + (receiptDeviceParse(receiptDeviceFieldsOf(r).amount.value) || 0), 0);
  const total = receiptDeviceParse(formEl('#modal form').total.value);
  const rest = total === null ? null : total - assigned;
  const head = `Zugeordnet: <b>${fmtEur(assigned)}</b>${total === null ? '' : ` von ${fmtEur(total)}`}`;
  if (rest !== null && rest < -RECEIPT_DEVICE_CENT) { out.innerHTML = `${head} · <span class="purchase-receipt-expired">${fmtEur(-rest)} mehr als der Gesamtbetrag</span>`;
    return; }
  out.innerHTML = rest !== null && rest > RECEIPT_DEVICE_CENT ? `${head} · nicht zugeordnet ${fmtEur(rest)} <span class="muted">(z. B. Filament oder Zubehör; das zählt `
    + 'über „Ware einbuchen“ oder Kosten, nicht hier)</span>' : head;
}
/** Devices of the form for the server. @returns {Array<{ kind: string, id: number, amount: string, position: string, included: boolean }>} */
const receiptDeviceCollect = () => receiptDeviceRows().map((r) => {
  const f = receiptDeviceFieldsOf(r);
  return { kind: r.dataset.kind, id: Number(r.dataset.id), amount: f.amount.value, position: f.pos ? f.pos.value : '', included: f.incl.checked };
});

/** Saving replaces the receipt with its devices: ask if it was changed elsewhere meanwhile. @returns {Promise<boolean>} true = save */
async function receiptDeviceFree() {
  const { bid, seen } = receiptDeviceState;
  if (!bid) return true;
  const now = await api('GET', `purchase-receipts/receipt/${bid}`).then(JSON.stringify, () => seen); // unreadable: saving itself reports it
  return now === seen || formChangesConfirm(['• Der Kaufbeleg und seine Geräte']);
}
/**
 * Save: create or change the receipt, then upload the chosen file if any.
 * @param {Record<string, string>} d Form values (header)
 * @returns {Promise<boolean|void>} false = dialog stays open
 */
async function receiptDeviceSave(d) {
  const devices = receiptDeviceCollect();
  const total = receiptDeviceParse(d.total), assigned = devices.reduce((s, g) => s + (receiptDeviceParse(g.amount) || 0), 0);
  if (total !== null && assigned > total + RECEIPT_DEVICE_CENT && !confirm('Zugeordnet ist mehr als der Gesamtbetrag des Belegs. Trotzdem speichern?')) return false;
  const body = { purchase_date: d.purchase_date, receipt_no: d.receipt_no, shop: d.shop, total: d.total, warranty_months: d.warranty_months,
    positions: receiptDeviceState.positions, devices: devices };
  if (!await receiptDeviceFree()) return false;
  const saved = receiptDeviceState.bid ? await apiBookOnce('PUT', `purchase-receipts/receipt/${receiptDeviceState.bid}`, body)
    : await apiBookOnce('POST', 'purchase-receipts/receipt', body);
  await purchaseReceiptUploadChosen(`/api/purchase-receipts/receipt/${saved.id}/file`);
  toast('Kaufbeleg gespeichert');
  await receiptDeviceDone();
}
/** After save/delete: reload receipts, redraw the page. @returns {Promise<void>} */
async function receiptDeviceDone() {
  await purchaseReceiptLoad();
  if (receiptDeviceState.after) receiptDeviceState.after();
}
/** Delete a receipt (file and assignment to all devices). @param {ReceiptDeviceReceipt} doc @returns {Promise<boolean>} */
async function receiptDeviceDelete(doc) {
  const names = doc.devices.map((g) => g.name).join(', ');
  if (!confirm(`Beleg löschen? Datei und Zuordnung zu ${names || 'den Geräten'} gehen verloren; der Kaufpreis eines Druckers ist danach 0.`)) return false;
  await api('DELETE', `purchase-receipts/receipt/${doc.id}`);
  toast('Beleg gelöscht');
  await receiptDeviceDone();
  return true;
}
/** Delete only the receipt's file (details stay). @returns {Promise<void>} */
async function receiptDeviceDeleteFile() {
  if (!receiptDeviceState.bid || !confirm('Datei des Belegs löschen? Die Angaben (Datum, Händler, Beträge) bleiben. Das geht nicht rückgängig.')) return;
  const close = formOwnWindow();
  try {
    await api('DELETE', `purchase-receipts/receipt/${receiptDeviceState.bid}/file`);
    toast('Datei gelöscht');
    close();
    await receiptDeviceDone();
  } catch (e) { fail(e); }
}
/** Read a saved file once more (e.g. for line items of a previously uploaded receipt). @returns {Promise<void>} */
async function receiptDeviceReadStored() {
  const out = $('#purchase-receipt-read');
  out.innerHTML = '<span class="muted">' + iconHtml('waiting') + ' Liest den Beleg aus …</span>';
  try {
    purchaseReceiptUseSuggestion(formEl('#modal form'), await api('POST', `purchase-receipts/receipt/${receiptDeviceState.bid}/parse`));
  } catch (e) { out.textContent = `Auslesen hat nicht geklappt: ${e.message}`; }
}
