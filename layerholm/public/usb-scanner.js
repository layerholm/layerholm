'use strict';
/*
 * Layerholm – USB scanner: a handheld scanner (USB or Bluetooth) acts as a keyboard, types the code and presses Enter.
 * Here such a sequence is recognized by its speed – even without focus in a field – and handled depending on the page:
 * goods receipt (create an item or quantity +1), stocktaking (like a photo barcode), otherwise show the sort in stock.
 * If the focus is in a text field, the field does not receive the scan as text (unless it carries data-usbscan).
 * Depends on: scan.js, goods-receipt.js, stocktaking.js (at runtime). Switchable: feature usb_scanner (lib/core/features.js).
 */
// Prefix: usbscan – global names in this file are named usbscan… or USBSCAN_… (tools/global-names.mjs checks this)

const USBSCAN_MAX_GAP_MS = 50;  // largest gap between two characters of a scan sequence; humans type much slower
const USBSCAN_MIN_LEN = 6;      // shorter sequences are never a scan
const USBSCAN_MAX_LEN = 250;    // barcodes are short, a QR link carries the whole address; longer is neither
const USBSCAN_IGNORED_KEYS = ['Shift', 'CapsLock', 'AltGraph']; // occur in the middle of the code (capital letters) and do not abort it
/** State of the running character sequence: characters so far, time of the last one, field with focus and its content before the first character. */
const usbscanBuf = { code: '', last: 0, field: /** @type {any} */ (null), before: '' };
let usbscanQueue = Promise.resolve();

/** Empty the buffer. @returns {void} */
function usbscanReset() {
  usbscanBuf.code = '';
  usbscanBuf.field = null;
  usbscanBuf.before = '';
}
/** Is the field explicitly meant for scanners (data-usbscan)? Then it receives the scan as text. @param {any} el @returns {boolean} */
const usbscanOwnField = (el) => !!(el && el.dataset && 'usbscan' in el.dataset);
/**
 * Reset the field to its content before the scan sequence and notify the page (drafts listen to the input event).
 * @returns {void}
 */
function usbscanRestoreField() {
  const f = usbscanBuf.field;
  if (!f || typeof f.value !== 'string' || f.value === usbscanBuf.before) return;
  f.value = usbscanBuf.before;
  if (f.dispatchEvent && typeof Event === 'function') f.dispatchEvent(new Event('input', { bubbles: true }));
}
/** Remember the characters of the sequence; after a pause a new sequence begins. @param {KeyboardEvent} ev @returns {void} */
function usbscanOnChar(ev) {
  const b = usbscanBuf;
  if (ev.timeStamp - b.last > USBSCAN_MAX_GAP_MS || b.code.length >= USBSCAN_MAX_LEN) {
    usbscanReset();
    const t = /** @type {any} */ (ev.target);
    b.field = t;
    b.before = t && typeof t.value === 'string' ? t.value : ''; // keydown comes before the character: this is the content before it
  }
  b.code += ev.key;
  b.last = ev.timeStamp;
}
/** Enter: if the sequence was fast and long enough, it is a scan (Enter is swallowed, the field is reset). @param {KeyboardEvent} ev @returns {void} */
function usbscanOnEnter(ev) {
  const b = usbscanBuf;
  const code = b.code;
  if (code.length >= USBSCAN_MIN_LEN && ev.timeStamp - b.last <= USBSCAN_MAX_GAP_MS) {
    ev.preventDefault();
    ev.stopPropagation();
    usbscanRestoreField();
    usbscanEnqueue(code);
  }
  usbscanReset();
}
/** Key pressed (at the very top of the document, before any field). @param {KeyboardEvent} ev @returns {void} */
function usbscanOnKey(ev) {
  if (typeof ev.key !== 'string' || ev.ctrlKey || ev.altKey || ev.metaKey || ev.isComposing || !feat('usb_scanner')) return;
  if (USBSCAN_IGNORED_KEYS.includes(ev.key)) return;
  if (usbscanOwnField(ev.target)) { usbscanReset(); return; }
  if (ev.key === 'Enter') usbscanOnEnter(ev);
  else if (ev.key.length === 1) usbscanOnChar(ev);
  else usbscanReset();
}
/** Process scans one after another (an open which-sort dialog holds back the next scan). @param {string} code @returns {void} */
function usbscanEnqueue(code) {
  usbscanQueue = usbscanQueue.then(() => usbscanHandle(code)).catch((e) => fail(e));
}
/** Layerholm link: in stocktaking like a lid/bin QR code, otherwise open the page. @param {string} code @returns {Promise<void>|void} */
function usbscanOpenLink(code) {
  if (location.hash.startsWith('#stocktaking') && invOnCode) return invOnCode({ kind: 'qr', value: code });
  scanOpenScanned(code);
}
/** Barcode in stocktaking like a photo barcode; before the start (no storage location) there is nothing to count. @param {string} code @returns {Promise<void>|void} */
function usbscanStocktaking(code) {
  if (!invOnCode) { toast(`${code}: erst einen Lagerort wählen`); return; }
  return invOnCode({ kind: 'ean', value: code });
}
/**
 * A recognized scan: handle it depending on the page and briefly report the code read.
 * @param {string} code
 * @returns {Promise<void>}
 */
async function usbscanHandle(code) {
  toast(`Scanner: ${code}`);
  const hash = location.hash;
  if (hash.startsWith('#tablet?p=') && await operatorScan(code)) return; // operator view: is this the right roll?
  if (parseQrLink(code)) return usbscanOpenLink(code);
  if (hash.startsWith('#goods-receipt')) return goodsReceiptScanCode(code);
  if (hash.startsWith('#stocktaking')) return usbscanStocktaking(code);
  const sort = await scanSortForCode(code);
  if (!sort) return;
  scanShowSortInStock(sort);
  toast(`${code} → ${scanSortName(sort)}`);
}
/** Switch scanner reception on (once at startup). @returns {void} */
function usbscanWire() {
  document.addEventListener('keydown', usbscanOnKey, true);
  document.addEventListener('keydown', (ev) => invTypingToField(ev)); // stocktaking with a scanner that only types
}
