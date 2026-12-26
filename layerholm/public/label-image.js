'use strict';
/* Layerholm – save labels as an image: loads the label as SVG from the server, draws it on a canvas (300 dpi)
   in the browser and saves it as PNG. Nothing leaves the browser, the server only delivers the SVG. */
// Prefix: limg – global names of this file start with limg… or LIMG_… (tools/global-names.mjs checks that)

/** Resolution of the saved image in dots per inch */
const LIMG_DPI = 300;
/** Millimeters per inch */
const LIMG_MM_PER_INCH = 25.4;
/** How long the download address stays valid before the browser frees it (in ms) */
const LIMG_REVOKE_MS = 4000;
/** How many labels the page saves at most at once (the browser asks for every file otherwise) */
const LIMG_MAX_FILES = 12;

/**
 * Size of the label in millimetres from the viewBox attribute of the SVG.
 * @param {string} svg SVG text of the label
 * @returns {{ w: number, h: number }|null} null if the SVG names no size
 */
function limgSizeMm(svg) {
  const match = /viewBox="0 0 ([\d.]+) ([\d.]+)"/.exec(svg);
  return match ? { w: Number(match[1]), h: Number(match[2]) } : null;
}

/**
 * File name from kind, number and layout, using only characters every file system accepts.
 * @param {string} kind spool, part or compartment
 * @param {string} id number or compartment code
 * @param {string} layout layout key
 * @returns {string}
 */
function limgFileName(kind, id, layout) {
  return `etikett-${kind}-${String(id).replace(/[^A-Za-z0-9_-]/g, '_')}-${layout}.png`;
}

/**
 * Draw SVG text on a canvas (white background) and return it as a PNG blob.
 * @param {string} svg SVG-Text
 * @returns {Promise<Blob>}
 */
async function limgSvgToPng(svg) {
  const size = limgSizeMm(svg);
  if (!size) throw new Error('Das Etikett hat keine Größe');
  const pxPerMm = LIMG_DPI / LIMG_MM_PER_INCH;
  const canvas = document.createElement('canvas');
  canvas.width = Math.round(size.w * pxPerMm); canvas.height = Math.round(size.h * pxPerMm);
  const url = URL.createObjectURL(new Blob([svg], { type: 'image/svg+xml' }));
  try {
    const img = await new Promise((resolve, reject) => {
      const image = new Image();
      image.onload = () => resolve(image);
      image.onerror = () => reject(new Error('Das Etikett lässt sich nicht zeichnen'));
      image.src = url;
    });
    const ctx = canvas.getContext('2d');
    ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
  } finally { URL.revokeObjectURL(url); }
  return new Promise((resolve, reject) => canvas.toBlob((blob) => (blob ? resolve(blob) : reject(new Error('PNG nicht erzeugt'))), 'image/png'));
}

/**
 * Save file in the browser (download).
 * @param {Blob} blob content
 * @param {string} name file name
 * @returns {void}
 */
function limgDownload(blob, name) {
  const link = document.createElement('a');
  link.href = URL.createObjectURL(blob); link.download = name;
  document.body.appendChild(link); link.click(); link.remove();
  setTimeout(() => URL.revokeObjectURL(link.href), LIMG_REVOKE_MS);
}

/**
 * Fetch one label from the server, draw it and save it.
 * @param {{ kind: string, format: string, layout: string }} pick kind, format and layout
 * @param {string} id number or compartment code
 * @returns {Promise<void>}
 */
async function limgSaveOne(pick, id) {
  const query = `kind=${pick.kind}&id=${encodeURIComponent(id)}&format=${encodeURIComponent(pick.format)}&layout=${encodeURIComponent(pick.layout)}`;
  const reply = await fetch(`/api/labels/item.svg?${query}`, { credentials: 'same-origin' });
  if (!reply.ok) throw new Error(`Etikett ${id} nicht gefunden`);
  limgDownload(await limgSvgToPng(await reply.text()), limgFileName(pick.kind, id, pick.layout));
}

/**
 * Save the chosen labels as PNG files.
 * @param {{ kind: string, format: string, layout: string, ids: string[] }} pick selection
 * @returns {Promise<void>}
 */
async function limgSave(pick) {
  if (!pick.ids.length) return toast('Wähle etwas aus');
  if (pick.ids.length > LIMG_MAX_FILES) return toast(`Wähle höchstens ${LIMG_MAX_FILES} Etiketten aus`);
  try {
    for (const id of pick.ids) await limgSaveOne(pick, id);
    toast(pick.ids.length === 1 ? 'Etikett gespeichert' : `${pick.ids.length} Etiketten gespeichert`);
  } catch (err) { toast(`Speichern klappt nicht: ${err.message}`); }
}
