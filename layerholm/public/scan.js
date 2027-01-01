'use strict';
/*
 * Layerholm – scan QR code: take a photo with the phone camera and read the code in the browser (built-in
 * detection or vendor/jsQR.js), then open the lid, shelf or type.
 */
// Prefix: scan – global names in this file are called scan… or SCAN_… (checked by tools/global-names.mjs)

/* ---------- Scan QR code (photo with the phone camera, code is read in the app) ---------- */
// A live camera image in the browser only works over HTTPS – a photo via the file field also works on the home network.
let scanJsQrLoading = null;
/**
 * Loads the QR reader jsQR once; after a failure it is retried on the next call.
 * @returns {Promise<JsQr>} the jsQR function (type in tools/type-check/browser-globals.d.ts)
 */
const scanLoadJsQr = () => scanJsQrLoading || (scanJsQrLoading = new Promise((ok, err) => {
  if (window.jsQR) return ok(window.jsQR);
  const sc = document.createElement('script'); sc.src = 'vendor/jsQR.js';
  /** Loading jsQR failed: reset the flag so the next attempt loads again. @returns {void} */
  sc.onload = () => ok(window.jsQR); sc.onerror = () => {
    scanJsQrLoading = null;
    err(new Error('QR-Leser konnte nicht geladen werden'));
  };
  document.head.appendChild(sc);
}));
/**
 * Take a photo: must be called directly from a click (otherwise the browser blocks the camera)
 * @returns {Promise<File|null>} null = cancelled
 */
function scanPickPhoto() {
  const inp = inputEl('#scan-input');
  inp.value = '';
  scanLoadJsQr().catch(() => { /* only preloaded – scanReadQrFromFile tries again if needed */ });
  // Flag: if the phone reloads the page while the camera is open (low memory), the photo is lost – show a hint at startup
  try { sessionStorage.setItem('scanPending', String(Date.now())); } catch { /* without tab storage there is just no hint after a reload */ }
  return new Promise((ok) => {
    /** Selection finished: return the photo (or null). */
    const done = () => {
      inp.removeEventListener('change', done); inp.removeEventListener('cancel', done);
      try { sessionStorage.removeItem('scanPending'); } catch { /* without tab storage: nothing to delete */ }
      const f = inp.files && inp.files[0] ? inp.files[0] : null;
      if (f) toast('Foto wird gelesen …');
      ok(f);
    };
    inp.addEventListener('change', done);
    inp.addEventListener('cancel', done);
    inp.click();
  });
}
/** Hint when the last camera photo was lost because the page reloaded. @returns {void} */
function scanCheckLost() {
  let t = 0;
  try { t = Number(sessionStorage.getItem('scanPending')) || 0; sessionStorage.removeItem('scanPending'); } catch { /* without tab storage: no hint */ }
  if (t && Date.now() - t < LOST_SCAN_MAX_AGE_MS) {
    formOpenModal({
      title: 'Foto ist nicht angekommen',
      body: `<p data-css="margin-top:0">Das Handy hat die App beim Fotografieren neu geladen (Android gibt dabei Speicher frei). Das Foto ging dabei
        verloren.</p>
        <p><b>Das hilft:</b></p>
        <ul data-css="padding-left:18px;margin:0">
          <li>Andere Apps schließen und noch einmal versuchen, oder</li>
          <li>das Etikett mit der <b>normalen Kamera-App</b> (bzw. Google Lens) scannen und den Link öffnen. Die App springt ins Fach. Während einer
            Inventur geht es dort mit „Inventur“ weiter.</li>
        </ul>`,
      submitLabel: 'OK', onSubmit() {},
    });
  }
}
/** The picture of a photo file. @param {File} file @returns {Promise<ImageBitmap>} */
const scanImage = (file) => createImageBitmap(file).catch(() => { throw new Error('Dieses Bild lässt sich nicht lesen. Wähle ein anderes Foto (JPEG oder PNG).'); });
/**
 * Photo → { kind: 'qr', value } (lid/shelf) or { kind: 'ean', value } (box barcode) or null
 * @param {File} file
 * @returns {Promise<AppScanResult|null>}
 */
async function scanReadCodeFromFile(file) {
  toast('Foto wird gelesen …'); // otherwise reading the photo after the file choice looks as if nothing happens (l10-09)
  const img = await scanImage(file);
  // 1. built-in detection of the browser (Chrome/Edge on Android): reads QR codes and barcodes even when tilted or blurry
  const native = await scanNativeAny(img);
  if (native) return native;
  // 2. QR with jsQR, 3. barcode with own reader (straight lines, then rotation search), 4. printed batch number via text recognition
  const qr = await scanReadQrFromFile(file);
  if (qr) return { kind: 'qr', value: qr };
  const ean = bcReadEanFromBitmap(img, { rotate: feat('barcode_rotate') });
  if (ean) return { kind: 'ean', value: ean };
  const charge = feat('label_number') ? await scanReadChargeNumber(img) : null;
  return charge ? { kind: 'ean', value: charge } : null;
}
// Formats of the built-in detection: QR (lid, shelf) and the barcodes on boxes and retailer labels
const SCAN_NATIVE_FORMATS = ['qr_code', 'ean_13', 'ean_8', 'upc_a', 'upc_e', 'code_128', 'code_39', 'itf', 'codabar'];
const SCAN_OCR_MAX_SIDE = 1800;     // longest side of the photo for text recognition (request size versus legibility)
const SCAN_OCR_JPEG_QUALITY = 0.85;
let scanAnyDetector;
/**
 * Formats this browser supports (QR and barcodes from SCAN_NATIVE_FORMATS); empty if there is no built-in detection.
 * @returns {Promise<string[]>}
 */
async function scanNativeFormats() {
  if (!('BarcodeDetector' in window)) return [];
  const have = await window.BarcodeDetector.getSupportedFormats();
  return SCAN_NATIVE_FORMATS.filter((f) => have.includes(f));
}
/**
 * Built-in detection for all formats, determined once; null if there is none.
 * @returns {Promise<{detect: function(ImageBitmap): Promise<Array<{rawValue: string, format?: string}>>}|null>}
 */
async function scanNativeAnyDetector() {
  if (scanAnyDetector !== undefined) return scanAnyDetector;
  scanAnyDetector = null;
  try {
    const formats = await scanNativeFormats();
    if (formats.length) scanAnyDetector = new window.BarcodeDetector({ formats });
  } catch { /* not available: the own reader takes over */ }
  return scanAnyDetector;
}
/**
 * Read a photo with the built-in detection: QR or barcode.
 * @param {ImageBitmap} img
 * @returns {Promise<AppScanResult|null>} null = nothing found, no detection available or error (then the app reads it itself)
 */
async function scanNativeAny(img) {
  const det = await scanNativeAnyDetector();
  if (!det) return null;
  try {
    const found = (await det.detect(img)).filter((c) => c.rawValue);
    const qr = found.find((c) => c.format === 'qr_code');
    if (qr) return { kind: 'qr', value: qr.rawValue };
    return found.length ? { kind: 'ean', value: found[0].rawValue } : null;
  } catch { return null; /* continue with the own reader */ }
}
/**
 * Read a printed batch number (e.g. Filament Unger "C29/005"): the photo goes to text recognition on the own server
 * (Tesseract, no external service).
 * @param {ImageBitmap} img
 * @returns {Promise<string|null>} number or null (nothing found or no text recognition installed)
 */
async function scanReadChargeNumber(img) {
  const k = Math.min(1, SCAN_OCR_MAX_SIDE / Math.max(img.width, img.height));
  const cv = document.createElement('canvas');
  cv.width = Math.round(img.width * k);
  cv.height = Math.round(img.height * k);
  cv.getContext('2d').drawImage(img, 0, 0, cv.width, cv.height);
  try {
    const r = await api('POST', 'codes/ocr', { image: cv.toDataURL('image/jpeg', SCAN_OCR_JPEG_QUALITY) });
    return r.number || null;
  } catch { return null; /* without text recognition only typing in the number remains */ }
}
/**
 * Choose several photos at once from the gallery (e.g. all spools photographed beforehand).
 * @returns {Promise<File[]>} empty = cancelled
 */
function scanPickPhotos() {
  return new Promise((ok) => {
    const inp = document.createElement('input');
    inp.type = 'file';
    inp.accept = 'image/*';
    inp.multiple = true;
    inp.hidden = true;
    document.body.appendChild(inp);
    /** Selection finished: return the photos, remove the field again. */
    const done = () => { const files = [...(inp.files || [])]; inp.remove(); ok(files); };
    inp.addEventListener('change', done);
    inp.addEventListener('cancel', done);
    inp.click();
  });
}
/**
 * Variety as text: manufacturer, material, color.
 * @param {{ manufacturer?: string, material?: string, color?: string }} s spool or variety
 * @returns {string}
 */
const scanSortName = (s) => [s.manufacturer, s.material, s.color].filter(Boolean).join(' ');
/**
 * Shelf code → storage location: fixed assignment, otherwise name contains the code, otherwise the furniture piece (shelf/Panda/Kallax)
 * @param {string} code shelf code
 * @returns {Promise<StorageLocation|null|undefined>}
 */
async function scanResolveCompartmentLocation(code) {
  const norm = (x) => String(x).toLowerCase().replace(/\s+/g, '');
  const c = norm(code);
  const find = (re) => state.locations.find((l) => re.test(l.name));
  let mapped = null;
  try { const mp = await api('GET', `labels/map?code=${encodeURIComponent(code)}`); mapped = mp.location ? state.locations.find((l) => l.name === mp.location) : null; } catch {
    /* without assignment */ }
  return mapped || state.locations.find((l) => norm(l.name) === c) || state.locations.find((l) => norm(l.name).endsWith(c)) || state.locations.find((l) => norm(l.name).includes(c))
    || (/^P/i.test(code) ? find(/panda/i) : /^K/i.test(code) ? find(/kallax/i) : /^\d/.test(code) ? find(/regal/i) : null);
}
/**
 * Search field above a selection list: hides entries whose data-q does not contain all search words
 * @param {string} inputSel selector of the search field
 * @param {string} itemsSel selector of the entries (with data-q)
 * @returns {void}
 */
function scanWirePickSearch(inputSel, itemsSel) {
  $(inputSel).addEventListener('input', (e) => {
    const words = /** @type {HTMLInputElement} */ (e.target).value.trim().toLowerCase().split(/\s+/).filter(Boolean);
    $$(itemsSel).forEach((b) => { b.style.display = words.every((w) => b.dataset.q.includes(w)) ? '' : 'none'; });
  });
}
/**
 * all types in stock (also used-up ones), with the number of existing spools; existing ones first
 * @returns {AppSortRef[]} with n = number of existing spools
 */
function scanKnownSortsWithStock() {
  const sorts = new Map();
  for (const s of state.spools || []) {
    const k = scanSortName(s).toLowerCase();
    if (!sorts.has(k)) sorts.set(k, { manufacturer: s.manufacturer, material: s.material, color: s.color || '', n: 0 });
    if (s.status !== 'empty') sorts.get(k).n++;
  }
  return [...sorts.values()].sort((a, b) => Number(b.n > 0) - Number(a.n > 0) || sortAZ(scanSortName(a), scanSortName(b)));
}
/**
 * Content of the which-type-is-this dialog with search field and type list.
 * @param {string} code barcode
 * @param {AppSortRef[]} list
 * @returns {string} HTML
 */
function scanAskSortHtml(code, list) {
  return `<p class="muted small" data-css="margin-top:0">Den Code <b>${esc(code)}</b> kennt die App noch nicht. Wähle die Sorte einmal aus, dann erkennt die App ihn.</p>
        <input class="search" type="search" id="sc-q" aria-label="Rolle suchen" placeholder="Suchen: z. B. sunlu petg schwarz" data-css="width:100%;margin-bottom:8px"
        autocomplete="off">
        <div class="card" id="sc-list" data-css="max-height:45vh;overflow:auto">${list.map((s, i) => `<button type="button" class="item pick" data-sc="${i}" data-q="${esc(
          scanSortName(
          s).toLowerCase())}">
          <span class="grow"><b>${esc(scanSortName(s))}</b><div class="line2">${s.n ? `${s.n} im Lager` : 'gerade keine im Lager'}</div></span></button>`).join('')
            || '<div class="empty">Noch keine Sorten</div>'}</div>`;
}
/**
 * Unknown box barcode: ask once which type it is, and remember it.
 * @param {string} code
 * @returns {Promise<{manufacturer: string, material: string, color: string}|null>} null = cancelled
 */
async function scanAskSortForCode(code) {
  await ensureSpools(); // reachable from anywhere – state.spools may be empty
  const list = scanKnownSortsWithStock();
  return new Promise((resolve) => {
    let picked = null;
    formOpenModal({ title: 'Sorte wählen', body: scanAskSortHtml(code, list), submitLabel: 'Schließen', cancelLabel: '', onSubmit() {} });
    // dialog closed (choice or cancel) → deliver the result, but only once
    let settled = false;
    const finish = () => { if (!settled) { settled = true; resolve(picked); } };
    formAfterClose(finish);
    scanWirePickSearch('#sc-q', '#sc-list [data-sc]');
    setTimeout(() => $('#sc-q').focus(), FOCUS_DELAY_MS);
    $$('#sc-list [data-sc]').forEach((b) => b.addEventListener('click', lockedClick(async () => {
      const s = list[Number(b.dataset.sc)];
      const close = formOwnWindow();
      try {
        await api('PUT', 'codes', { code, manufacturer: s.manufacturer, material: s.material, color: s.color });
        picked = { manufacturer: s.manufacturer, material: s.material, color: s.color };
        toast(`${code} = ${scanSortName(s)} gemerkt`);
        close();
        finish(); // continue right away, do not wait for the close event
      } catch (e) { fail(e); }
    })));
  });
}
/**
 * View remembered codes and delete wrong assignments (the app asks again on the next scan)
 * @param {function(): void} [after] call after each deletion
 * @returns {Promise<void>}
 */
async function scanEditSortCodes(after) {
  const list = await api('GET', 'codes');
  /** Row of one code. */
  const row = (c) => `<div class="item" data-crow="${esc(c.code)}">
    <span class="grow"><b>${esc(scanSortName(c))}</b><div class="line2">${esc(c.code)} · gemerkt ${fmtDate(String(c.created_at || '').slice(0, 10))}</div></span>
    <button type="button" class="btn sm danger" data-cdel="${esc(c.code)}">Löschen</button></div>`;
  formOpenModal({
    title: 'Gemerkte Codes',
    body: `<p class="muted small" data-css="margin-top:0">Strichcodes und Nummern, die die App einer Sorte zugeordnet hat. Der zuletzt gemerkte steht oben. Falsch
      zugeordnet? Dann lösche den Code. Beim nächsten Scan fragt die App neu.</p>
      <div class="card" data-css="max-height:55vh;overflow:auto">${list.map(row).join('') || '<div class="empty">Noch keine Codes gemerkt.</div>'}</div>`,
    submitLabel: 'Fertig', cancelLabel: 'Schließen', onSubmit() {},
  });
  $$('#modal [data-cdel]').forEach((b) => b.addEventListener('click', lockedClick(async () => {
    const code = b.dataset.cdel;
    try {
      await api('DELETE', `codes/${encodeURIComponent(code)}`);
      b.closest('[data-crow]').remove();
      toast(`${code} gelöscht`);
      if (after) after();
    } catch (e) { fail(e); }
  })));
}
/**
 * Type for a box barcode: remembered or ask once.
 * @param {string} code barcode
 * @returns {Promise<AppSortRef|null>} null = cancelled
 */
async function scanSortForCode(code) {
  if (!state.spools || !state.spools.length) state.spools = await api('GET', 'spools');
  const r = await api('GET', `codes/${encodeURIComponent(code)}`);
  return r.sort || scanAskSortForCode(code);
}
// Built-in QR detection of the browser (BarcodeDetector: Chrome/Edge on Android, ChromeOS, macOS …) – fast and without
// third-party code. null = not available in this browser (Safari/iPhone, Firefox): then jsQR (public/vendor, Apache-2.0).
let scanQrDetector;
// Passes for jsQR: [longest image side in px, blur in px]. Different sizes; slightly blurred
// for 3D-printed lids/labels – their print grooves otherwise confuse the reader (light on dark: attemptBoth)
const SCAN_QR_PASSES = [[1200, 0], [800, 1], [500, 1], [900, 2], [600, 3], [2400, 0]];
/**
 * Built-in QR detection of the browser, determined once; null if there is none.
 * @returns {Promise<{detect: function(ImageBitmap): Promise<Array<{rawValue: string}>>}|null>}
 */
async function scanNativeQrDetector() {
  if (scanQrDetector !== undefined) return scanQrDetector;
  scanQrDetector = null;
  try {
    if ('BarcodeDetector' in window && (await window.BarcodeDetector.getSupportedFormats()).includes('qr_code')) scanQrDetector = new window.BarcodeDetector({ formats: [
      'qr_code'] });
  } catch { /* not available */ }
  return scanQrDetector;
}
/** Reads a QR code from a photo: first built-in detection, then jsQR in several passes. @param {File} file @returns {Promise<string|null>} */
async function scanReadQrFromFile(file) {
  const img = await scanImage(file);
  const det = await scanNativeQrDetector();
  const native = det ? await scanAppDetectQrNative(det, img) : null;
  if (native) return native;
  // Fallback: load jsQR only now (only if needed) – with several sizes and blur levels, which often still find something on printed
  // labels where the built-in detection gives up
  const jsQR = await scanLoadJsQr();
  for (const [max, blur] of SCAN_QR_PASSES) {
    const found = scanAppJsQrPass(jsQR, img, max, blur);
    if (found) return found;
  }
  return null;
}
/**
 * Read a QR code with the browser's built-in detection.
 * @param {{ detect: function(ImageBitmap): Promise<Array<{ rawValue: string }>> }} det
 * @param {ImageBitmap} img
 * @returns {Promise<string|null>} null = nothing found or error (then jsQR takes over)
 */
async function scanAppDetectQrNative(det, img) {
  try { const found = await det.detect(img); if (found.length && found[0].rawValue) return found[0].rawValue; } catch { /* continue with jsQR */ }
  return null;
}
/**
 * One jsQR pass: scale the image down to at most max pixels, optionally blur it, then read.
 * @param {JsQr} jsQR
 * @param {ImageBitmap} img
 * @param {number} max  longest side in pixels
 * @param {number} blur  blur in pixels (0 = off)
 * @returns {string|null}
 */
function scanAppJsQrPass(jsQR, img, max, blur) {
  const k = Math.min(1, max / Math.max(img.width, img.height));
  const w = Math.round(img.width * k), h = Math.round(img.height * k);
  const cv = document.createElement('canvas');
  cv.width = w;
  cv.height = h;
  const cx = cv.getContext('2d', { willReadFrequently: true });
  if (blur) cx.filter = `blur(${blur}px)`;
  cx.drawImage(img, 0, 0, w, h);
  const res = jsQR(cx.getImageData(0, 0, w, h).data, w, h, { inversionAttempts: 'attemptBoth' });
  return res && res.data ? res.data : null;
}
// page of each kind of link (lib/util/qr-link.js), the value follows
const SCAN_PAGES = { R: 'lid?no=', S: 'spool?id=', T: 'variety?id=', D: 'prints?id=', F: 'compartment?code=', P: 'small-parts?id=',
  G: 'printer?t=live&at=device&p=', J: 'slip?id=' };
/**
 * Jumps to the page of a scanned Layerholm link (lid, shelf, spool, variety, print, small part, printer, job slip).
 * @param {string} text text that was read
 * @returns {void}
 */
function scanOpenScanned(text) {
  const link = parseQrLink(text);
  if (!link) { toast(`Kein Layerholm-Code: ${textCut(text, 60)}`); return; }
  const { kind: k, value: v } = link;
  location.hash = `#${SCAN_PAGES[k]}${encodeURIComponent(v)}`;
}
/**
 * A handheld scanner writes into a number field: is this a whole Layerholm link instead of a number? A typed number may contain
 * slashes, so only a web address or a path counts.
 * @param {string} text content of the field
 * @returns {boolean}
 */
const scanTypedLink = (text) => /^(?:https?:)?\//i.test(text) && !!parseQrLink(text);
/** Carton barcode: filter the stock to this variety @param {AppSortRef} s @returns {void} */
function scanShowSortInStock(s) {
  stockUi.q = scanSortName(s);
  Object.assign(stockUi, { locs: [], states: [] });
  store.set('stockUi', stockUi);
  if (location.hash === '#stock') renderStock(); else location.hash = '#stock';
  toast(scanSortName(s));
}
/** Evaluates a photo: open the QR code or look up the box barcode in stock. @param {File} f @returns {Promise<void>} */
async function scanHandleScannedPhoto(f) {
  const r = await scanReadCodeFromFile(f);
  if (!r) { toast('Kein Code erkannt. Näher heran, gerade halten, gut beleuchten'); return; }
  if (r.kind === 'qr') { scanOpenScanned(r.value); return; }
  const s = await scanSortForCode(r.value);
  if (s) scanShowSortInStock(s);
}
/** Scan button at the top: photo → open lid/shelf/spool or look up the box barcode in stock @returns {void} */
function scanWire() {
  const btn = $('#scan-btn');
  if (!btn) return;
  btn.addEventListener('click', async () => {
    // during a stocktaking the button at the top scans into the stocktaking
    if (location.hash.startsWith('#stocktaking')) { invScan(); return; }
    const f = await scanPickPhoto();
    if (!f) return;
    btn.classList.add('busy');
    try { await scanHandleScannedPhoto(f); } catch (e) { fail(e); }
    btn.classList.remove('busy');
  });
}
