'use strict';
/* Layerholm – Purchase receipts for printers and AMS (feature "purchase_receipts", server: lib/billing/purchase-receipt.js): one receipt with purchase date,
   vendor, receipt number, total amount, warranty and file (PDF, photo, e-invoice) belongs to one or more devices,
   each device with its own amount (dialog: purchase-receipt-devices.js). Plus the serial number of an AMS unit for copying.
   Provides: purchaseReceiptLoad, purchaseReceiptOf, purchaseReceiptSummaryHtml, purchaseReceiptDialog,
   purchaseReceiptSerialHtml, purchaseReceiptWireCopy, purchaseReceiptIsViewer, purchaseReceiptFileUrl …
   Depends on: basics.js (api, esc, fmtDate, fmtEur, toast, fail, apiUploadRaw), forms.js (formOpenModal), feature-switches.js (feat),
   purchase-receipt-devices.js (receiptDeviceDialog, receiptDeviceToSuggestion – at runtime), auth-ui.js (me, isAdmin – at runtime).
   Classic script: all top-level names are global (other scripts use them) – do not rename. */
// Prefix: purchaseReceipt – global names in this file start with purchaseReceipt… or PURCHASE_RECEIPT_… (tools/global-names.mjs checks this)

/**
 * Receipt details of a device (GET purchase receipt endpoint)
 * @typedef {object} PurchaseReceiptInfo
 * @property {'printer'|'ams'} kind
 * @property {number} id
 * @property {string} name
 * @property {string|null} [type] model or AMS type (for suggesting the matching line)
 * @property {string|null} purchase_date
 * @property {number} warranty_months
 * @property {string|null} warranty_until
 * @property {boolean} expired
 * @property {number|null} [receipt_id]  receipt the device belongs to (missing for view-only)
 * @property {string|null} [shop]  missing for view-only
 * @property {string|null} [receipt_no]  receipt number, missing for view-only
 * @property {number|null} [price]  amount of this device, missing for view-only
 * @property {boolean} [included]  included in the delivery (0 €)
 * @property {number|null} [total]  total amount of the receipt
 * @property {Array<{kind: string, id: number, name: string, amount: number|null}>} [other_devices]  other devices on the same receipt
 * @property {string|null} [position_text]  chosen line of the receipt
 * @property {{ name: string, type: string, size: number }|null} [file]  missing for view-only
 */

/** largest receipt file (same as the server, lib/billing/purchase-receipt.js) – checking beforehand saves uploading a file that is too large */
const PURCHASE_RECEIPT_MAX_BYTES = 15 * 1024 * 1024;
const PURCHASE_RECEIPT_BYTES_PER_MB = 1024 * 1024;
const PURCHASE_RECEIPT_DEFAULT_MONTHS = 24;
const PURCHASE_RECEIPT_ACCEPT = 'application/pdf,image/jpeg,image/png,image/webp,.xml,application/xml,text/xml';
/** most recently loaded receipts, key "printer:3" or "ams:2" */
let purchaseReceiptItems = new Map();

/**
 * Switches of the receipt reader (GET purchase-receipts/parse)
 * @typedef {object} PurchaseReceiptReader
 * @property {boolean} auto
 * @property {boolean} ocr
 * @property {boolean} ocr_available
 * @property {string|null} ocr_version
 * @property {string[]} ocr_langs
 * @property {boolean} ki
 * @property {boolean} [ai_outside] the AI runs outside the home network (cloud)
 * @property {boolean} [ai_unredacted] receipts go to this AI unredacted
 */
/**
 * Suggestion from the receipt (POST receipt-reading endpoint)
 * @typedef {object} PurchaseReceiptSuggestion
 * @property {string|null} [date]
 * @property {string|null} [number]
 * @property {string|null} [vendor]
 * @property {number|null} [total]
 * @property {Array<{text: string, amount: number}>} [positions]
 * @property {string|null} [source]
 * @property {Record<string, string|null>} [confidence]
 * @property {string|null} [message]
 * @property {string|null} [currency] currency of the receipt (ISO 4217); not EUR: its amounts are not taken over
 * @property {boolean} [off]
 */
/** @type {PurchaseReceiptReader|null} last loaded state of the receipt reader */
let purchaseReceiptReaderState = null;
/** Field in the suggestion → input field in the form, with names for the hint */
const PURCHASE_RECEIPT_SUGGEST_FIELDS = [['date', 'purchase_date', 'Kaufdatum'], ['number', 'receipt_no', 'Belegnummer'], ['vendor', 'shop', 'Händler'],
  ['total', 'total', 'Gesamtbetrag']];
const PURCHASE_RECEIPT_SOURCE_NAMES = { xrechnung: 'E-Rechnung (XRechnung)', zugferd: 'E-Rechnung im PDF (ZUGFeRD)', 'pdf-text': 'Text im PDF', ocr: 'Texterkennung', ai: 'KI' };
const PURCHASE_RECEIPT_GUESS_CLASS = 'ki-guess';
const PURCHASE_RECEIPT_GUESS_TITLE = 'aus dem Beleg erkannt, prüfen';

/** View-only role: sees warranty, but no vendor, price or receipt. @returns {boolean} */
const purchaseReceiptIsViewer = () => !!me && (me.areas?.prices === false || (me.role === 'view' && me.areas?.prices !== true));
/**
 * May the account change purchase receipts?
 * @returns {boolean} may change receipts (admin)
 */
const purchaseReceiptMayEdit = () => isAdmin();

/** Load all receipts (none if the feature is off or on error). @returns {Promise<Map<string, PurchaseReceiptInfo>>} */
async function purchaseReceiptLoad() {
  if (!feat('purchase_receipts') || areaOff('prices')) { purchaseReceiptItems = new Map(); return purchaseReceiptItems; }
  try {
    const d = await api('GET', 'purchase-receipts');
    purchaseReceiptItems = new Map(d.items.map((/** @type {PurchaseReceiptInfo} */ b) => [`${b.kind}:${b.id}`, b]));
  } catch { purchaseReceiptItems = new Map(); } // receipts are a side feature – the page should still appear without them
  return purchaseReceiptItems;
}
/** Receipt of a device from the most recently loaded state. @param {'printer'|'ams'} kind @param {number} id @returns {PurchaseReceiptInfo|null} */
const purchaseReceiptOf = (kind, id) => purchaseReceiptItems.get(`${kind}:${id}`) || null;

/**
 * "Warranty until …" – red if expired; empty without a purchase date.
 * @param {PurchaseReceiptInfo|null} b
 * @returns {string} HTML
 */
function purchaseReceiptWarrantyHtml(b) {
  if (!b || !b.warranty_until) return '';
  if (!b.warranty_months) return '<span class="purchase-receipt-warranty">ohne Garantie</span>';
  return b.expired ? `<span class="purchase-receipt-warranty purchase-receipt-expired">Garantie abgelaufen am ${fmtDate(b.warranty_until)}</span>`
    : `<span class="purchase-receipt-warranty">Garantie bis ${fmtDate(b.warranty_until)}</span>`;
}
/**
 * URL of a device's receipt file (download and upload).
 * @param {string} kind 'printer' | 'ams'
 * @param {number} id
 * @returns {string}
 */
const purchaseReceiptFileUrl = (kind, id) => `/api/purchase-receipts/${kind}/${id}/file`;
/**
 * Link "view receipt" (only with a file and not for view-only).
 * @param {PurchaseReceiptInfo|null} b
 * @returns {string} HTML
 */
const purchaseReceiptFileLinkHtml = (b) => (b && b.file && !purchaseReceiptIsViewer() ? `<a class="purchase-receipt-link" href="${purchaseReceiptFileUrl(b.kind,
  b.id)}" download>${iconHtml('invoices')} Beleg ansehen</a>` : '');
/**
 * Vendor and amount of this device ("included in delivery" instead of 0 €), plus the other devices on the same receipt.
 * @param {PurchaseReceiptInfo|null} b
 * @returns {string} HTML
 */
function purchaseReceiptBoughtHtml(b) {
  if (!b) return '';
  const amount = b.included ? 'im Lieferumfang' : b.price ? fmtEur(b.price) : '';
  // "mit AMS A" read as if the unit were part of the amount: each other device stands with its own share
  const others = (b.other_devices || []).map((g) => [g.name, g.amount ? fmtEur(g.amount) : ''].filter(Boolean).join(' '));
  const withItems = others.length ? `auf demselben Beleg: ${others.join(', ')}` : '';
  const text = [b.shop, amount, withItems].filter(Boolean).join(' · ');
  return text ? `<span class="muted">${esc(text)}</span>` : '';
}

/**
 * Short line for cards: warranty, vendor/amount, other devices of the receipt, receipt link, edit button if applicable.
 * @param {'printer'|'ams'} kind
 * @param {number} id
 * @param {boolean} [withEdit=false] "purchase receipt" button for admins
 * @returns {string} HTML (empty if there is nothing to show)
 */
function purchaseReceiptSummaryHtml(kind, id, withEdit = false) {
  if (!feat('purchase_receipts')) return '';
  const b = purchaseReceiptOf(kind, id);
  const parts = [purchaseReceiptWarrantyHtml(b), purchaseReceiptBoughtHtml(b), purchaseReceiptFileLinkHtml(b)].filter(Boolean);
  const edit = withEdit && purchaseReceiptMayEdit() ? `<button type="button" class="linkbtn" data-receiptedit="${kind}:${id}">${iconHtml('invoices')} ${b && b.receipt_id
    ? 'Kaufbeleg bearbeiten' : 'Kaufbeleg eintragen'}</button>` : '';
  if (!parts.length && !edit) return '';
  return `<div class="purchase-receipt-line small">${parts.join(' · ')}${edit ? `${parts.length ? '<br>' : ''}${edit}` : ''}</div>`;
}

/**
 * Serial number unobtrusive with copy button.
 * @param {string|null|undefined} serial
 * @returns {string} HTML
 */
const purchaseReceiptSerialHtml = (serial) => (serial ? `<button type="button" class="purchase-receipt-sn" data-copyserial="${esc(
  serial)}" title="Seriennummer kopieren" aria-label="Seriennummer ${esc(
  serial)} kopieren">SN ${esc(serial)} ⧉</button>` : '');

/**
 * Wire up copy buttons (data-copyserial) and edit buttons (data-receiptedit) in an area.
 * @param {ParentNode} root
 * @param {function(): void} [after] after saving (redraw the page)
 * @returns {void}
 */
function purchaseReceiptWireCopy(root, after) {
  $$('[data-copyserial]', root).forEach((b) => b.addEventListener('click', async (ev) => {
    ev.stopPropagation(); // sits in collapsible headers – copying should not collapse them
    // without clipboard (no HTTPS) at least show it
    try {
      await navigator.clipboard.writeText(b.dataset.copyserial);
      toast('Seriennummer kopiert');
    } catch { toast(`Seriennummer: ${b.dataset.copyserial}`); }
  }));
  $$('[data-receiptedit]', root).forEach((b) => b.addEventListener('click', (ev) => {
    ev.stopPropagation();
    const [kind, id] = b.dataset.receiptedit.split(':');
    purchaseReceiptDialog(/** @type {'printer'|'ams'} */ (kind), Number(id), after);
  }));
}

/**
 * Date plus months (like the server) for the "warranty until" preview.
 * @param {string} date YYYY-MM-DD
 * @param {number} months
 * @returns {string} JJJJ-MM-TT or ''
 */
function purchaseReceiptAddMonths(date, months) {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(date || '');
  if (!m || !Number.isFinite(months)) return '';
  const total = Number(m[1]) * 12 + Number(m[2]) - 1 + Math.round(months);
  const year = Math.floor(total / 12), month = total % 12;
  const day = Math.min(Number(m[3]), new Date(Date.UTC(year, month + 1, 0)).getUTCDate());
  return `${year}-${String(month + 1).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
}
/** Amount for the input field: "1299,00", empty without a value. @param {number|null|undefined} n @returns {string} */
const purchaseReceiptMoneyText = (n) => (n === null || n === undefined || !Number.isFinite(Number(n)) ? '' : Number(n).toFixed(2).replace('.', ','));

/**
 * Head of the receipt form: purchase date, receipt number, vendor, total amount, warranty, file, receipt reader.
 * @param {{ purchase_date?: string|null, receipt_no?: string|null, shop?: string|null, total?: number|null, warranty_months?: number,
 *   file?: { name: string, size: number }|null }} b
 * @param {string} fileLink link to the stored file (HTML)
 * @returns {string} HTML
 */
function purchaseReceiptFormHtml(b, fileLink) {
  const file = b.file ? `<div class="purchase-receipt-file small"><b>${esc(b.file.name)}</b> <span class="muted">(${purchaseReceiptSizeText(b.file.size)})</span> · ${
    fileLink} · ` +
    '<button type="button" class="linkbtn danger" id="purchase-receipt-del" data-leave>Datei löschen</button></div>'
    : '<div class="muted small">Noch keine Datei hinterlegt.</div>';
  return `<div class="form-grid">
      <label class="field">Kaufdatum<input type="date" name="purchase_date" value="${esc(b.purchase_date || '')}"${documentDateAttrs()}></label>
      <label class="field">Belegnummer <small class="muted">Rechnungs- oder Bestellnummer</small>` +
        `<input type="text" name="receipt_no" maxlength="40" autocomplete="off" value="${esc(b.receipt_no || '')}"></label>
      <label class="field">Händler<input type="text" name="shop" maxlength="80" list="dl-shop" value="${esc(b.shop || '')}"></label>
      <label class="field">Gesamtbetrag (€) <small class="muted">laut Beleg, alle Positionen</small>` +
        `<input type="text" inputmode="decimal" name="total" value="${esc(purchaseReceiptMoneyText(b.total))}"></label>
      ${feat('purchase_vat') ? '<p class="muted small full" data-css="margin:0">Trag die Beträge so ein, wie du sie bezahlt hast (mit MwSt.).</p>' : ''}
      <label class="field">Garantie (Monate) <small class="muted">gilt für alle Geräte des Belegs</small>` +
        `<input type="number" name="warranty_months" min="0" max="240" value="${b.warranty_months ?? PURCHASE_RECEIPT_DEFAULT_MONTHS}"></label>
      <div class="small" id="purchase-receipt-until"></div>
      <div class="field full">Datei <small class="muted">PDF, Foto oder E-Rechnung (XML), höchstens 15 MB</small>${file}
        <input type="file" id="purchase-receipt-file" aria-label="Belegdatei" accept="${PURCHASE_RECEIPT_ACCEPT}" data-css="margin-top:6px">
        <div id="purchase-receipt-read" class="small" role="status" aria-live="polite"></div></div>
      <details class="full small" id="purchase-receipt-reader"><summary>Automatisch auslesen</summary><div id="purchase-receipt-reader-body" class="muted">…</div></details>
    </div>`;
}

/**
 * Switch of the receipt reader and state of the text recognition.
 * @param {PurchaseReceiptReader} st
 * @returns {string} HTML
 */
function purchaseReceiptReaderHtml(st) {
  const ocr = st.ocr_available ? `Texterkennung (Tesseract ${esc(st.ocr_version || '')}${st.ocr_langs.length ? `, Sprachen ${esc(st.ocr_langs.filter((l) => l !== 'osd').join(
    ', '))}` : ''}) ist installiert.`
    : 'Texterkennung (Tesseract) ist auf diesem Rechner nicht installiert. Fotos und eingescannte PDFs liest die App dann nicht aus.';
  return `<label class="check"><input type="checkbox" id="purchase-receipt-auto"${st.auto
    ? ' checked' : ''}> Belege beim Hochladen automatisch auslesen (Vorschlag, die App speichert nichts ungefragt)</label>
    <label class="check"><input type="checkbox" id="purchase-receipt-ocr"${st.ocr ? ' checked' : ''}${st.ocr_available ?
      '' : ' disabled'}> Texterkennung (OCR) für Fotos und Scans</label>
    <div>${ocr}${st.ki ? ' Findet das nichts, fragt die App die eingerichtete KI.' : ''}</div>${purchaseReceiptAiRedactHtml(st)}`;
}
/**
 * AI outside the home network: choose whether receipts go there redacted (default) or unredacted; unredacted with a notice
 * (decision 01.12., review run 8 K8-01).
 * @param {PurchaseReceiptReader} st
 * @returns {string} HTML, empty without cloud AI
 */
function purchaseReceiptAiRedactHtml(st) {
  if (!st.ki || !st.ai_outside) return '';
  return `<label class="check" data-css="margin-top:8px"><input type="checkbox" id="purchase-receipt-ai-raw"${st.ai_unredacted ? ' checked' : ''}>
      Belege <b>ungeschwärzt</b> an die Cloud-KI schicken</label>
    <div class="small ${st.ai_unredacted ? 'warn-txt' : 'muted'}">${st.ai_unredacted
    ? '⚠ Der ganze Beleg geht an den KI-Anbieter, auch Fotos, mit Name, Anschrift, Telefon und Bankverbindung, die darauf stehen.'
    : 'Vorgabe: Vor dem Senden entfernt die App Name, Anschrift, Telefon, E-Mail und IBAN; Fotos ohne erkannten Text gehen nicht an die Cloud.'}</div>`;
}

/** Draw and wire the switch area (changes apply immediately for all admins). @param {PurchaseReceiptReader|null} st @returns {void} */
function purchaseReceiptWireReader(st) {
  const body = $('#purchase-receipt-reader-body');
  if (!body) return;
  if (!st) { body.textContent = 'Nicht verfügbar.'; return; }
  body.innerHTML = purchaseReceiptReaderHtml(st);
  const keys = { 'purchase-receipt-auto': 'auto', 'purchase-receipt-ocr': 'ocr', 'purchase-receipt-ai-raw': 'ai_unredacted' };
  /** Save the switch that was toggled; the others may have been changed elsewhere. @param {Event} ev @returns {Promise<void>} */
  const save = async (ev) => {
    try {
      const box = /** @type {HTMLInputElement} */ (ev.target);
      purchaseReceiptReaderState = await api('PUT', 'purchase-receipts/parse', { [keys[box.id]]: box.checked });
      purchaseReceiptWireReader(purchaseReceiptReaderState); // adjust the redaction notice immediately
      toast('Gespeichert');
    } catch (e) { fail(e); }
  };
  $('#purchase-receipt-auto').addEventListener('change', save); $('#purchase-receipt-ocr').addEventListener('change', save);
  $('#purchase-receipt-ai-raw')?.addEventListener('change', save);
}
/** Calculate "warranty until" in the dialog while date or months are changed. @returns {void} */
function purchaseReceiptWireUntil() {
  const form = formEl('#modal form');
  /** Show "warranty until …" from purchase date and warranty duration. */
  const show = () => {
    const until = purchaseReceiptAddMonths(form.purchase_date.value, Number(form.warranty_months.value));
    $('#purchase-receipt-until').innerHTML = !until ? '<span class="muted">Garantie bis: erst Kaufdatum eintragen</span>'
      : until < today() ? `<span class="purchase-receipt-expired">Garantie abgelaufen am ${fmtDate(until)}</span>` : `Garantie bis <b>${fmtDate(until)}</b>`;
  };
  form.purchase_date.addEventListener('input', show);
  form.warranty_months.addEventListener('input', show);
  show();
}
/**
 * Value from the suggestion as text for the form field ('' = enter nothing).
 * @param {string} key date | number | vendor | total
 * @param {unknown} v
 * @returns {string}
 */
function purchaseReceiptSuggestValue(key, v) {
  if (v === null || v === undefined || v === '') return '';
  if (key === 'total') return typeof v === 'number' && v >= 0 ? purchaseReceiptMoneyText(v) : '';
  return String(v);
}
/** Is the amount on the receipt not in euro? Then it must not land in a euro field. @param {PurchaseReceiptSuggestion} s @returns {boolean} */
const purchaseReceiptForeign = (s) => !!s.currency && s.currency !== 'EUR';

/** Mark a field as a suggestion (yellow, with a hint on hover). @param {HTMLInputElement} input @returns {void} */
const purchaseReceiptMarkGuess = (input) => { input.classList.add(PURCHASE_RECEIPT_GUESS_CLASS); input.title = PURCHASE_RECEIPT_GUESS_TITLE; };

/**
 * Enter the suggestion: fill only empty fields (or own suggestions nobody has changed yet) and mark them yellow.
 * @param {HTMLFormElement} form
 * @param {PurchaseReceiptSuggestion} s
 * @returns {string[]} names of the filled fields (uncertain ones with a suffix)
 */
function purchaseReceiptApplySuggestion(form, s) {
  const filled = [];
  for (const [key, name, label] of PURCHASE_RECEIPT_SUGGEST_FIELDS) {
    const input = form.elements.namedItem(name);
    const foreign = key === 'total' && purchaseReceiptForeign(s);
    // an amount suggested from an earlier file does not belong to this receipt either
    if (foreign && input instanceof HTMLInputElement && input.classList.contains(PURCHASE_RECEIPT_GUESS_CLASS)) input.value = '';
    const value = foreign ? '' : purchaseReceiptSuggestValue(key, s[key]);
    if (!value || !(input instanceof HTMLInputElement) || (input.value.trim() && !input.classList.contains(PURCHASE_RECEIPT_GUESS_CLASS))) continue;
    input.value = value;
    purchaseReceiptMarkGuess(input);
    filled.push(s.confidence && s.confidence[key] === 'medium' ? `${label} (unsicher)` : label);
  }
  form.purchase_date.dispatchEvent(new Event('input')); // recalculate „Garantie bis“
  return filled;
}

/**
 * Hint below the file: what was recognized, or why not.
 * @param {PurchaseReceiptSuggestion} s
 * @param {string[]} filled
 * @returns {string} HTML
 */
function purchaseReceiptReadHint(s, filled) {
  if (s.off) return '';
  const pos = s.positions && s.positions.length ? ` · ${s.positions.length} Position${s.positions.length === 1 ? '' : 'en'} erkannt` : '';
  const sourceName = PURCHASE_RECEIPT_SOURCE_NAMES[s.source] || 'Beleg';
  // the note of the server (currency, credit note) stays visible, whatever else was filled in
  const note = s.message ? `<div class="ki-warn">⚠ ${esc(s.message)}</div>` : '';
  if (filled.length) return `<div class="ki-warn">${iconHtml('invoices')} Aus dem Beleg erkannt (${esc(sourceName)}). Prüfe: ${esc(filled.join(', '))}${pos}</div>${note}`;
  if (s.message) return note;
  return `<span class="muted">Im Beleg erkannt, aber die Felder waren schon ausgefüllt, nichts überschrieben.${pos}</span>`;
}
/** Apply the suggestion to the form (head and lines) and show the hint. @param {HTMLFormElement} form @param {PurchaseReceiptSuggestion} s @returns {void} */
function purchaseReceiptUseSuggestion(form, s) {
  const filled = purchaseReceiptApplySuggestion(form, s);
  $('#purchase-receipt-read').innerHTML = purchaseReceiptReadHint(s, filled);
  receiptDeviceToSuggestion(s);
}

/**
 * Have the chosen file read (server, lib/billing/receipt-reader.js) and enter the suggestion – it is saved only with the save button.
 * @param {HTMLFormElement} form
 * @returns {Promise<void>}
 */
async function purchaseReceiptReadChosen(form) {
  const input = inputEl('#purchase-receipt-file');
  const file = input.files && input.files[0], out = $('#purchase-receipt-read');
  if (!file || !purchaseReceiptReaderState || !purchaseReceiptReaderState.auto) { out.textContent = ''; return; }
  if (file.size > PURCHASE_RECEIPT_MAX_BYTES) { out.textContent = 'Datei zu groß (höchstens 15 MB)'; return; }
  out.innerHTML = '<span class="muted">' + iconHtml('waiting') + ' Liest den Beleg aus …</span>';
  try {
    const s = /** @type {PurchaseReceiptSuggestion} */ (await apiUploadRaw('POST', '/api/purchase-receipts/parse', file, file.type || 'application/octet-stream'));
    if (input.files[0] !== file) return; // a different file was chosen in the meantime
    purchaseReceiptUseSuggestion(form, s);
  } catch (e) { out.textContent = `Auslesen hat nicht geklappt: ${e.message}`; }
}

/** Wire up the receipt reader in the dialog: switch, read on file choice, marking gone as soon as someone changes the field. @returns {void} */
function purchaseReceiptWireSuggest() {
  const form = formEl('#modal form');
  purchaseReceiptWireReader(purchaseReceiptReaderState);
  for (const [, name] of PURCHASE_RECEIPT_SUGGEST_FIELDS) {
    const input = form.elements.namedItem(name);
    if (input instanceof HTMLInputElement) input.addEventListener('input', (ev) => purchaseReceiptClearGuess(ev));
  }
  $('#purchase-receipt-file').addEventListener('change', () => purchaseReceiptReadChosen(form));
}
/** Remove the yellow marking as soon as someone types themselves (not on own recalculation). @param {Event} ev @returns {void} */
function purchaseReceiptClearGuess(ev) {
  if (!ev.isTrusted) return;
  const input = /** @type {HTMLInputElement} */ (ev.target);
  input.classList.remove(PURCHASE_RECEIPT_GUESS_CLASS);
  input.removeAttribute('title');
}

/**
 * Upload the chosen file (check the size beforehand).
 * @param {string} url URL of the file (file URL)
 * @returns {Promise<void>}
 */
async function purchaseReceiptUploadChosen(url) {
  const input = inputEl('#purchase-receipt-file');
  const file = input && input.files && input.files[0];
  if (!file) return;
  if (file.size > PURCHASE_RECEIPT_MAX_BYTES) throw new Error('Datei zu groß (höchstens 15 MB)');
  await apiUploadRaw('PUT', `${url}?name=${encodeURIComponent(file.name)}`, file, file.type || 'application/octet-stream');
}

/**
 * "Purchase receipt" dialog of a printer or AMS (admin): edit the device's receipt or create a new one
 * or assign the device to an existing receipt (purchase-receipt-devices.js).
 * @param {'printer'|'ams'} kind
 * @param {number} id
 * @param {function(): void} [after] after saving
 * @returns {Promise<void>}
 */
async function purchaseReceiptDialog(kind, id, after) {
  let b;
  try {
    // also load the receipt reader switches; if they are missing (old server, error), there is simply no suggestion
    [b, purchaseReceiptReaderState] = await Promise.all([api('GET', `purchase-receipts/${kind}/${id}`), api('GET', 'purchase-receipts/parse').catch(() => null), // s. o.
      purchaseReceiptLoad()]);
  } catch (e) { fail(e); return; }
  receiptDeviceDialog(b.receipt_id || null, { kind, id }, after);
}
/** File size readable; receipts are often only a few KB ("0 MB" would be misleading). @param {number} bytes @returns {string} */
const purchaseReceiptSizeText = (bytes) => (bytes < PURCHASE_RECEIPT_BYTES_PER_MB ? `${Math.max(1, Math.round(bytes / 1024))} KB` : fmtBytes(bytes));
