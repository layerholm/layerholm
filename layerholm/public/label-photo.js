'use strict';
/* Layerholm – label photo: photo of the spool label, the AI reads manufacturer, material, colour … and fills the
   spool form. */
// Prefix: labelPhoto (label photo) – global names of this file are called labelPhoto… or LABEL_PHOTO_… (tools/global-names.mjs checks this)

/* ================= Label photo: AI fills the spool form ================= */
const LABEL_PHOTO_MAX_SIDE = 1400; // enough for the AI to read and keeps the request small
const LABEL_PHOTO_JPEG_QUALITY = 0.85;
/**
 * Shrink the photo and return it as a JPEG data URL
 * @param {Blob} file photo
 * @param {number} [max=LABEL_PHOTO_MAX_SIDE] longest side in px
 * @returns {Promise<string>} data:image/jpeg
 */
async function labelPhotoToDataUrl(file, max = LABEL_PHOTO_MAX_SIDE) {
  const img = await new Promise((resolve, reject) => {
    const image = new Image();
    image.onload = () => resolve(image);
    image.onerror = () => reject(new Error('Bild nicht lesbar'));
    image.src = URL.createObjectURL(file);
  });
  const scale = Math.min(1, max / Math.max(img.naturalWidth, img.naturalHeight));
  const canvas = document.createElement('canvas');
  canvas.width = Math.round(img.naturalWidth * scale); canvas.height = Math.round(img.naturalHeight * scale);
  canvas.getContext('2d').drawImage(img, 0, 0, canvas.width, canvas.height);
  URL.revokeObjectURL(img.src);
  return canvas.toDataURL('image/jpeg', LABEL_PHOTO_JPEG_QUALITY);
}
/**
 * Set a field in the open form and act as if it had been typed (so that dependent fields follow)
 * @param {string} name field name
 * @param {string|number|null|undefined} value
 * @returns {void}
 */
function labelPhotoSetField(name, value) {
  const field = inputEl(`#modal [name="${name}"]`);
  if (!field || value === null || value === undefined || value === '') return;
  field.value = numberText(value);
  field.dispatchEvent(new Event('input', { bubbles: true }));
  field.dispatchEvent(new Event('change', { bubbles: true }));
}
/** Write the manufacturer as it already occurs in stock @param {string|undefined} name @returns {string} */
function labelPhotoManufacturer(name) {
  if (!name) return '';
  const key = (s) => String(s || '').toLowerCase().replace(/[^a-z0-9]/g, '');
  return [...new Set((state.spools || []).map((s) => s.manufacturer))].find((x) => key(x) === key(name)) || name;
}
/** Reports how many fields the AI filled in (or that nothing was readable). @param {ComfortLabelRead} r @returns {void} */
function labelPhotoToast(r) {
  const filled = ['manufacturer', 'material', 'color', 'weight_g'].filter((k) => r[k]).length;
  if (!filled) { toast('Auf dem Foto war nichts lesbar. Fotografiere gerader und näher'); return; }
  const extra = [r.nozzle_temp ? `Düse ${r.nozzle_temp}` : '', r.bed_temp ? `Bett ${r.bed_temp}` : '', r.diameter_mm ? `⌀ ${String(r.diameter_mm).replace('.', ',')} mm` : '',
    r.ean ? `EAN ${r.ean}` : ''].filter(Boolean).join(' · ');
  toast(`KI hat ${filled} ${plural(filled, 'Feld ausgefüllt, prüf es', 'Felder ausgefüllt, prüf sie')}${extra ? ` (${extra})` : ''}`);
}
/**
 * Send the photo to the AI and fill the open spool form with the result.
 * @param {Blob} file photo
 * @returns {Promise<void>}
 */
async function labelPhotoRead(file) {
  const r = await api('POST', 'comfort/label', { image: await labelPhotoToDataUrl(file) });
  labelPhotoSetField('manufacturer', labelPhotoManufacturer(r.manufacturer));
  for (const name of ['material', 'color', 'color_hex', 'weight_g', 'lot']) labelPhotoSetField(name, r[name]);
  labelPhotoToast(r);
}
/** Wire up button „Etikett fotografieren“ in the spool form (if present). @returns {void} */
function labelPhotoWire() {
  const button = buttonEl('#modal #lbl-photo');
  if (!button) return;
  button.addEventListener('click', async () => {
    const file = await scanPickPhoto();
    if (!file) return;
    await withBusy(button, () => labelPhotoRead(file), '🤔 KI liest das Etikett … (lokal bis zu 2 Minuten)');
  });
}
