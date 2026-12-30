'use strict';
/* Layerholm – QR or NFC sticker for a printer: scanning or tapping it opens the page of that printer. The address holds only the
   printer number (…/G3), never its network address or access code (server: lib/labels/spool-labels.js).
   Provides: pstickerButtonHtml, pstickerWire.
   Depends on: basics.js (esc, api, $, $$, toast), feature-switches.js (feat), forms.js (formOpenModal), qr-print.js (qrBase, qrBaseHintHtml),
   label-printers.js (labelPrinterPrintUrls), nfc.js (nfcAvailable, nfcHint, nfcModal, nfcReadOnce, nfcWriteUrl). */
// Prefix: psticker (printer sticker) – global names of this file start with psticker… (tools/global-names.mjs checks that)

const PSTICKER_READ_TIMEOUT_MS = 30000;
/** Button below the printer card. @param {{ id: number }|undefined} printer @returns {string} HTML (empty with QR codes and NFC off) */
const pstickerButtonHtml = (printer) => (printer && (feat('qr') || feat('nfc'))
  ? `<div class="btn-row" data-css="margin-top:10px"><button type="button" class="btn sm" data-psticker="${printer.id}" data-jump="printer-sticker">` +
    `${iconHtml('labels')} Aufkleber für den Drucker</button></div>` : '');
/** The address on the sticker. @param {number} id @returns {string} */
const pstickerUrl = (id) => `${qrBase()}/G${id}`;
/**
 * Does the chip hold something already (another link, filament data, an assignment in the app)?
 * @param {{ uid: string|null, url: string|null, opt: string|null, ospool: object|null }} tag as read
 * @param {string} url address that is about to be written
 * @returns {Promise<boolean>}
 */
async function pstickerChipUsed(tag, url) {
  if (tag.opt || tag.ospool || (tag.url && tag.url.toUpperCase() !== url.toUpperCase())) return true;
  return !tag.url && !!tag.uid && !!(await api('POST', 'nfc/resolve', { uid: tag.uid })).known;
}
/**
 * Read the chip first and ask before anything on it is replaced, then write the address.
 * @param {string} url
 * @returns {Promise<void>}
 */
async function pstickerWriteChip(url) {
  const m = nfcModal('NFC beschreiben', '<div class="empty" data-css="padding:24px 0">' + iconHtml('nfc') + ' Handy an den Aufkleber halten und dort lassen …</div>');
  try {
    const tag = await nfcReadOnce(PSTICKER_READ_TIMEOUT_MS, m.signal);
    if (await pstickerChipUsed(tag, url) && !confirm('Auf diesem Chip steht schon etwas. Überschreiben? Was darauf war, ist dann weg.')) { m.done(); return; }
    await nfcWriteUrl(url, m.signal);
    m.done(); toast('Aufkleber beschrieben ✓');
  } catch (e) { m.done(); if (e.name !== 'AbortError') toast(`Schreiben fehlgeschlagen: ${e.message}`); }
}
/** QR part of the window. @param {number} id @returns {string} HTML */
const pstickerQrHtml = (id) => (feat('qr') ? `<img id="psticker-img" alt="Aufkleber mit QR-Code" src="api/labels/printer.svg?id=${id}"
  data-css="width:100%;max-width:310px;background:#fff;border:1px solid var(--line);border-radius:6px">
  <div class="btn-row" data-css="margin-top:8px"><button type="button" class="btn sm primary" id="psticker-print">${iconHtml('printer')} Drucken</button></div>` : '');
/** NFC part of the window. @param {string} url @returns {string} HTML */
function pstickerNfcHtml(url) {
  if (!feat('nfc')) return '';
  return `<div class="section-title"><span>NFC-Aufkleber</span></div>
    <div class="btn-row">${nfcAvailable() ? '<button type="button" class="btn sm" id="psticker-write">' + iconHtml('nfc') + ' Auf Aufkleber schreiben</button>' : ''}
      <button type="button" class="btn sm" id="psticker-copy">Link kopieren</button></div>
    <p class="small muted" data-css="margin:6px 0 0">${nfcAvailable() ? '' : `${esc(nfcHint())} `}${esc(url)}</p>
    <p class="small muted" data-css="margin:6px 0 0">${TERMS_UNCHECKED}</p>`;
}
/** Open the window with sticker and chip. @param {number} id @returns {void} */
function pstickerDialog(id) {
  const url = pstickerUrl(id);
  formOpenModal({ title: 'Aufkleber für den Drucker', submitLabel: 'Schließen', cancelLabel: 'Zurück',
    /** Closing only. */
    onSubmit() {},
    body: `<p class="small muted" data-css="margin-top:0">Scannen oder Antippen öffnet die Seite dieses Druckers. Im Code steht nur seine Nummer.</p>
      ${pstickerQrHtml(id)}${pstickerNfcHtml(url)}${qrBaseHintHtml()}` });
  const image = `api/labels/printer.svg?id=${id}`;
  // without a network label printer: the label alone in a new window, printed with the browser
  /** Open the label. @returns {void} */
  const show = () => { window.open(image, '_blank'); };
  // a label printer is sent to by writing, which "Nur ansehen" may not
  $('#psticker-print')?.addEventListener('click', () => (viewerOnly() ? show() : labelPrinterPrintUrls([image], show)));
  $('#psticker-write')?.addEventListener('click', lockedClick(() => pstickerWriteChip(url)));
  $('#psticker-copy')?.addEventListener('click', () => navigator.clipboard.writeText(url).then(() => toast('Link kopiert'), () => toast(url)));
}
/** Wire the button in an area. @param {ParentNode} root @returns {void} */
function pstickerWire(root) {
  $$('[data-psticker]', root).forEach((b) => b.addEventListener('click', () => pstickerDialog(Number(b.dataset.psticker))));
}
