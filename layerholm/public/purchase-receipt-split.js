'use strict';
/* Layerholm – split the price of a combo (printer with AMS in one box) in the "Purchase receipt" dialog: you type what the parts cost on their own,
   the app shares out the price paid in the same proportion.
   Provides: receiptSplitHtml, receiptSplitWire, receiptSplitShares (also for tests/unit/combo-split.test.mjs).
   Depends on: basics.js (api, esc, fmtEur, toast, $, $$), purchase-receipt.js (purchaseReceiptOf, purchaseReceiptMoneyText, PURCHASE_RECEIPT_GUESS_CLASS),
   purchase-receipt-devices.js (receiptDeviceRows, receiptDeviceFieldsOf, receiptDeviceAddRow, receiptDeviceParse, receiptDeviceSum). */
// Prefix: receiptSplit – global names in this file start with receiptSplit… (tools/global-names.mjs checks this)

/** @typedef {{ key: string, alone: number|null }} ReceiptSplitPart one device ("printer:3", "ams:7") and what it costs on its own (null = not typed) */

const RECEIPT_SPLIT_CENTS = 100;
/** Round to cents. @param {number} euros @returns {number} */
const receiptSplitCents = (euros) => Math.round(euros * RECEIPT_SPLIT_CENTS) / RECEIPT_SPLIT_CENTS;

/**
 * Share out the price of a combo. The printer gets what is left after rounding, so the sum is exact. Without a price of its own the printer
 * gets the rest after the single prices of the others.
 * @param {number|null} total price paid
 * @param {ReceiptSplitPart[]} parts the printer first
 * @param {number|null} extra single price of further parts (laser, nozzles); their share stays with the printer
 * @returns {{ shares: Map<string, number> }|{ problem: string }}
 */
function receiptSplitShares(total, parts, extra) {
  const [printer, ...others] = parts, typed = others.filter((p) => p.alone > 0);
  if (!(total > 0)) return { problem: 'Trag zuerst ein, was die Combo gekostet hat.' };
  if (!typed.length) return { problem: 'Trag ein, was die anderen Teile einzeln kosten.' };
  const outside = typed.reduce((sum, p) => sum + p.alone, 0), rest = !(printer.alone > 0);
  if (rest && outside >= total) return { problem: 'Die Einzelpreise sind höher als der Preis der Combo. Trag auch den Einzelpreis des Druckers ein.' };
  const factor = rest ? 1 : total / (outside + printer.alone + (extra || 0));
  const shares = new Map(typed.map((p) => [p.key, receiptSplitCents(p.alone * factor)]));
  const given = [...shares.values()].reduce((sum, v) => sum + v, 0);
  return { shares: new Map([[printer.key, receiptSplitCents(total - given)], ...shares]) };
}

/** Name of a device. @param {string} key @returns {string} */
function receiptSplitName(key) {
  const [kind, id] = key.split(':');
  return purchaseReceiptOf(/** @type {'printer'|'ams'} */ (kind), Number(id))?.name || `#${id}`;
}

/** Devices on the receipt right now. @returns {string[]} */
const receiptSplitOnDoc = () => receiptDeviceRows().map((r) => `${r.dataset.kind}:${r.dataset.id}`);

/** The printer of this receipt with its multi-colour units: those on the receipt and those that have none yet. @returns {string[]} empty = nothing to split */
function receiptSplitKeys() {
  const onDoc = receiptSplitOnDoc(), printer = onDoc.find((key) => key.startsWith('printer:'));
  if (!printer) return [];
  const printers = state.printers || [], main = (printers.find((p) => p.main) || printers[0])?.id;
  const own = (state.amsUnits || []).filter((u) => `printer:${u.printer_id || main}` === printer).map((u) => `ams:${u.id}`);
  const free = own.filter((key) => !purchaseReceiptOf('ams', Number(key.slice('ams:'.length)))?.receipt_id);
  const others = [...new Set([...onDoc.filter((key) => key !== printer), ...free])];
  return others.length ? [printer, ...others] : [];
}

/** Field for the price of a part on its own. @param {string} key @returns {string} HTML */
const receiptSplitFieldHtml = (key) => `<label class="field">${esc(receiptSplitName(key))} einzeln (€)
  <input type="text" inputmode="decimal" data-receipt-split="${esc(key)}"></label>`;

/** The folded section below the devices. @returns {string} HTML, empty without a printer that has another device */
function receiptSplitHtml() {
  const keys = receiptSplitKeys();
  if (!keys.length) return '';
  return `<details class="card card-pad" id="receipt-split" data-css="margin-top:10px"><summary><b>Combo? Preis aufteilen</b></summary>
    <p class="muted small">Trag ein, was die Teile einzeln kosten. Die App teilt den Preis der Combo im selben Verhältnis auf. Kennst du den Einzelpreis des Druckers nicht,
      lass ihn leer: Dann bekommt er den Rest.</p>
    <div class="form-grid" data-css="align-items:end"><label class="field full">Preis der Combo (€)<input type="text" inputmode="decimal" id="receipt-split-total"></label>
      ${keys.map(receiptSplitFieldHtml).join('')}
      <label class="field full">Weitere Teile einzeln (€) <small class="muted">Laser, Düsen; zählen zum Drucker</small>
        <input type="text" inputmode="decimal" id="receipt-split-extra"></label></div>
    <p class="small" id="receipt-split-out" role="status"></p>
    <p class="muted small">Die Abnutzung je Druckstunde rechnet die App aus dem Preis des Druckers. Teilst du auf, sinkt sie.</p>
    <button type="button" class="btn" id="receipt-split-take" disabled>Aufteilung übernehmen</button></details>`;
}

/** What is typed right now, shared out. @returns {ReturnType<typeof receiptSplitShares>} */
function receiptSplitNow() {
  /** Amount of a field. */
  const amount = (/** @type {string} */ selector) => receiptDeviceParse(inputEl(selector).value);
  const parts = $$('[data-receipt-split]').map((field) => ({ key: field.dataset.receiptSplit, alone: receiptDeviceParse(/** @type {HTMLInputElement} */ (field).value) }));
  return receiptSplitShares(amount('#receipt-split-total'), parts, amount('#receipt-split-extra'));
}
/** Show the shares while typing. @returns {void} */
function receiptSplitShow() {
  const result = receiptSplitNow(), done = 'shares' in result;
  $('#receipt-split-out').innerHTML = done ? [...result.shares].map(([key, share]) => `${esc(receiptSplitName(key))}: <b>${fmtEur(share)}</b>`).join(' · ') : esc(result.problem);
  /** @type {HTMLButtonElement} */ ($('#receipt-split-take')).disabled = !done;
}

/** Put a share into the row of its device. @param {HTMLElement} row @param {number|undefined} share none = came with it (0 €) @returns {void} */
function receiptSplitFill(row, share) {
  const f = receiptDeviceFieldsOf(row);
  f.incl.checked = share === undefined;
  f.amount.disabled = share === undefined;
  f.amount.value = purchaseReceiptMoneyText(share ?? 0);
  f.amount.classList.remove(PURCHASE_RECEIPT_GUESS_CLASS);
  if (f.pos) f.pos.value = '';
  f.hint.textContent = '';
}
/** Take the shares over into the devices of the receipt; one without a price that is already on it came with the printer. @returns {void} */
function receiptSplitTake() {
  const result = receiptSplitNow();
  if (!('shares' in result)) return;
  const onDoc = receiptSplitOnDoc();
  for (const key of result.shares.keys()) if (!onDoc.includes(key)) receiptDeviceAddRow(/** @type {'ams'} */ (key.split(':')[0]), Number(key.split(':')[1]));
  const offered = $$('[data-receipt-split]').map((field) => field.dataset.receiptSplit);
  for (const row of receiptDeviceRows()) {
    const key = `${row.dataset.kind}:${row.dataset.id}`;
    if (offered.includes(key)) receiptSplitFill(row, result.shares.get(key));
  }
  const total = formEl('#modal form').total;
  if (!total.value.trim()) total.value = inputEl('#receipt-split-total').value;
  receiptDeviceSum();
  /** @type {HTMLDetailsElement} */ ($('#receipt-split')).open = false;
  toast('Aufgeteilt. Speichern nicht vergessen');
}

/** Wire the section; when it is opened, the price of the combo is what the printer or the receipt costs. @returns {void} */
function receiptSplitWire() {
  const box = /** @type {HTMLDetailsElement|null} */ ($('#receipt-split'));
  if (!box) return;
  box.addEventListener('toggle', () => {
    const field = inputEl('#receipt-split-total');
    if (box.open && !field.value) {
      const row = receiptDeviceRows().find((r) => r.dataset.kind === 'printer');
      field.value = formEl('#modal form').total.value || (row ? receiptDeviceFieldsOf(row).amount.value : '');
    }
    receiptSplitShow();
  });
  box.addEventListener('input', receiptSplitShow);
  $('#receipt-split-take').addEventListener('click', receiptSplitTake);
}
