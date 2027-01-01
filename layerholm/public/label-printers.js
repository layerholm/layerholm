// Prefix: labelPrinter (label printer) – global names in this file start with labelPrinter… or LABEL_PRINTER_… (tools/global-names.mjs checks this)
/* ================= Network label printers (function „label_printer“, test phase) ================= */
// The browser draws the label (SVG from the server) at exactly the printer's resolution, turns it into black-and-white dots
// and sends them to the server, which passes them on to the printer (lib/labels/label-printer.js).
// Without a configured printer – or with the "print dialog" choice – the browser prints via the system printer (print dialog).

/**
 * Configured label printer, as delivered by GET/PUT label-printers.
 * @typedef {object} LabelPrinterEntry
 * @property {string} [id]  missing for newly created, not yet saved rows
 * @property {string} name
 * @property {'brother_ql'|'zpl'} type
 * @property {string} host
 * @property {number|string} port
 * @property {string} [model]  Brother QL only
 * @property {string} [media]  Brother QL only: roll key
 * @property {number|string} [dpi]  ZPL only
 * @property {number|string} [w_mm]  ZPL only
 * @property {number|string} [h_mm]  ZPL only
 * @property {string} [media_label]  readable label size (from the server)
 * @property {{ w: number, h?: number }} [geometry]  print size in dots (from the server)
 */

let labelPrinterCache = null;
const LABEL_PRINTER_MIN_HEIGHT_DOTS = 20;
// From this opacity a pixel counts at all (transparency counts as white) …
const LABEL_PRINTER_MIN_ALPHA = 127;
// … and below this brightness (0–255, Rec. 601) it becomes a black dot
const LABEL_PRINTER_DARK_BELOW = 150;
const LABEL_PRINTER_LOGIN_POLL_MS = 1500;
const LABEL_PRINTER_DIALOG_TARGET = '__dialog';
const LABEL_PRINTER_ZPL_DPI = [203, 300, 600];
const LABEL_PRINTER_DEFAULT_PORT = 9100;
/** @type {LabelPrinterEntry} */
const LABEL_PRINTER_NEW = { name: '', type: 'brother_ql', host: '', port: LABEL_PRINTER_DEFAULT_PORT, model: 'QL-820NWB', media: '62' };

/** Is the feature "label_printer" switched on? @returns {boolean} */
const labelPrinterFeatureOn = () => feat('label_printer');
/**
 * "on" = feature switched on AND at least one printer configured (the list is preloaded: the print dialog
 * must open immediately on click, otherwise the popup blocker stops it)
 * @returns {boolean}
 */
const labelPrinterReady = () => labelPrinterFeatureOn() && !!(labelPrinterCache && labelPrinterCache.printers && labelPrinterCache.printers.length);

/**
 * Configured label printers (cached; without the feature or the server: empty).
 * @param {boolean} [force] fetch list anew from the server
 * @returns {Promise<LabelPrinterEntry[]>} configured printers
 */
async function labelPrinterList(force = false) {
  if (!labelPrinterFeatureOn()) return [];
  if (!labelPrinterCache || force) {
    try { labelPrinterCache = await api('GET', 'label-printers'); } catch { return []; } // unreachable: none for now, the next call asks again
  }
  return labelPrinterCache.printers || [];
}

/* ---------- SVG label → dots ---------- */
/**
 * Loads the SVG label as an image so it can be drawn onto a canvas.
 * @param {string} url address of the SVG
 * @returns {Promise<HTMLImageElement>}
 */
function labelPrinterGridLoadImage(url) {
  const img = new Image();
  return new Promise((resolve, reject) => {
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error('Etikett nicht ladbar'));
    img.src = url;
  });
}

/**
 * White background, image fitted (aspect ratio kept) and centered; returns the RGBA pixels
 * @param {HTMLImageElement} img
 * @param {number} width width in dots
 * @param {number} height height in dots
 * @returns {Uint8ClampedArray} RGBA pixels
 */
function labelPrinterGridDrawFitted(img, width, height) {
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  ctx.fillStyle = '#fff';
  ctx.fillRect(0, 0, width, height);
  const scale = Math.min(width / img.naturalWidth, height / img.naturalHeight);
  const drawnW = img.naturalWidth * scale;
  const drawnH = img.naturalHeight * scale;
  ctx.drawImage(img, (width - drawnW) / 2, (height - drawnH) / 2, drawnW, drawnH);
  return ctx.getImageData(0, 0, width, height).data;
}

/**
 * Does this pixel become a black print dot? (transparent counts as white)
 * @param {Uint8ClampedArray} pixels RGBA
 * @param {number} offset index of the red value
 * @returns {boolean}
 */
function labelPrinterGridIsDark(pixels, offset) {
  if (pixels[offset + 3] <= LABEL_PRINTER_MIN_ALPHA) return false;
  const brightness = pixels[offset] * 0.299 + pixels[offset + 1] * 0.587 + pixels[offset + 2] * 0.114;
  return brightness < LABEL_PRINTER_DARK_BELOW;
}

/**
 * Transfer one image row into bits (highest bit on the left).
 * @param {Uint8ClampedArray} pixels  RGBA
 * @param {number} width
 * @param {number} y
 * @param {Uint8Array} bits  target, is appended to
 * @param {number} bytesPerRow
 * @returns {void}
 */
function labelPrinterRowToBits(pixels, width, y, bits, bytesPerRow) {
  for (let x = 0; x < width; x++) {
    if (labelPrinterGridIsDark(pixels, (y * width + x) * 4)) bits[y * bytesPerRow + (x >> 3)] |= 0x80 >> (x & 7);
  }
}
/**
 * 1 bit per dot, row by row, highest bit on the left; each row padded to whole bytes
 * @param {Uint8ClampedArray} pixels RGBA
 * @param {number} width
 * @param {number} height
 * @returns {Uint8Array}
 */
function labelPrinterGridToBits(pixels, width, height) {
  const bytesPerRow = Math.ceil(width / 8);
  const bits = new Uint8Array(bytesPerRow * height);
  for (let y = 0; y < height; y++) labelPrinterRowToBits(pixels, width, y, bits, bytesPerRow);
  return bits;
}

/** Bytes as Base64 so the dots can go to the server in the JSON. @param {Uint8Array} bytes @returns {string} */
function labelPrinterGridBase64(bytes) {
  let binary = '';
  for (const b of bytes) binary += String.fromCharCode(b);
  return btoa(binary);
}

/**
 * SVG label → dots: width = print width in dots, height = fixed label length or matching the aspect ratio.
 * @param {string} url address of the SVG
 * @param {{ w: number, h?: number }} geometry size in print dots (h is missing for continuous rolls)
 * @returns {Promise<{ w: number, h: number, bits: string }>} bits as Base64
 */
async function labelPrinterRasterize(url, geometry) {
  const img = await labelPrinterGridLoadImage(url);
  const width = geometry.w;
  const height = geometry.h || Math.max(LABEL_PRINTER_MIN_HEIGHT_DOTS, Math.round((img.naturalHeight / img.naturalWidth) * width));
  const pixels = labelPrinterGridDrawFitted(img, width, height);
  return { w: width, h: height, bits: labelPrinterGridBase64(labelPrinterGridToBits(pixels, width, height)) };
}

/* ---------- Printing ---------- */
/** „1 Etikett“ / „n Etiketten“. @param {number} count @returns {string} */
const labelPrinterCountText = (count) => `${count} Etikett${count === 1 ? '' : 'en'}`;

/**
 * Content of the print dialog: printer choice (incl. browser print dialog) and count.
 * @param {LabelPrinterEntry[]} printers
 * @returns {string} HTML
 */
function labelPrinterPrintDialogHtml(printers) {
  return `<label class="field full">Drucker<select name="target">${printers.map((p) => `<option value="${esc(p.id)}">${esc(p.name)} (${esc(p.media_label)})</option>`).join(
    '')}<option value="${LABEL_PRINTER_DIALOG_TARGET}">Druckdialog des Browsers (Systemdrucker, z. B. Dymo, USB)</option></select></label>
      <label class="field">Anzahl je Etikett<input type="number" name="copies" value="1" min="1" max="50" inputmode="numeric"></label>
      <p class="small muted">${TERMS_UNCHECKED} Ist das erste Etikett gespiegelt, verschoben oder abgeschnitten, ${
        byRole('melde es (Einstellungen › Lager › Etikettendrucker › Testetikett)', 'sag einem Admin Bescheid')}.</p>`;
}

/**
 * Rasterizes all labels at the printer's resolution and sends them via the server.
 * @param {string[]} urls SVG addresses
 * @param {LabelPrinterEntry} printer
 * @param {string|number} copies number per label
 * @returns {Promise<void>}
 */
async function labelPrinterPrintOnPrinter(urls, printer, copies) {
  toast('Layerholm bereitet die Etiketten vor …');
  const pages = [];
  for (const url of urls) pages.push(await labelPrinterRasterize(url, printer.geometry));
  const result = await api('POST', `label-printers/${encodeURIComponent(printer.id)}/print`, { pages, copies: Number(copies) || 1 });
  toast(`${labelPrinterCountText(result.labels)} an ${printer.name} geschickt`);
}

/**
 * Print labels; with a label printer a selection is offered.
 * @param {string[]} urls SVG addresses
 * @param {() => void} fallback the browser's previous print dialog
 * @returns {Promise<void>}
 */
async function labelPrinterPrintUrls(urls, fallback) {
  const printers = await labelPrinterList();
  if (!printers.length) { fallback(); return; }
  formOpenModal({
    title: `${labelPrinterCountText(urls.length)} drucken`, submitLabel: 'Drucken',
    body: labelPrinterPrintDialogHtml(printers),
    /**
     * Print labels on the chosen label printer or fall back to browser printing.
     * @param {Object<string, any>} form Formularwerte (target, copies)
     * @returns {Promise<void>}
     */
    async onSubmit(form) {
      if (form.target === LABEL_PRINTER_DIALOG_TARGET) { fallback(); return; }
      await labelPrinterPrintOnPrinter(urls, printers.find((x) => x.id === form.target), form.copies);
    },
  });
}

// Fetch the list once after login
document.addEventListener('DOMContentLoaded', () => {
  const timer = setInterval(() => {
    if (!me) return;
    clearInterval(timer);
    labelPrinterList();
  }, LABEL_PRINTER_LOGIN_POLL_MS);
});

/* ---------- Settings › Stock › Label printers (admin) ---------- */
/**
 * Working state of the editor for label printers.
 * @typedef {{ box: HTMLElement, rows: LabelPrinterEntry[], models: string[], media: Object<string,{label: string}>,
 *   stored: LabelPrinterEntry[] }} LabelEditor
 */

/**
 * Extra fields for Zebra/ZPL: resolution and label size.
 * @param {LabelPrinterEntry} printer
 * @returns {string} HTML
 */
function labelPrinterEditorZplFieldsHtml(printer) {
  return `<label class="field">Auflösung<select data-lp="dpi">${LABEL_PRINTER_ZPL_DPI.map((v) => `<option${Number(printer.dpi) === v ? ' selected' : ''}>${v}</option>`).join(
    '')}</select></label>
          <label class="field">Breite × Höhe (mm)<span class="hexrow"><input data-lp="w_mm" value="${esc(printer.w_mm
            || 62)}" inputmode="decimal"><span class="unit">×</span><input data-lp="h_mm" value="${esc(printer.h_mm || 29)}" inputmode="decimal"></span></label>`;
}

/**
 * Extra fields for Brother QL: model and roll.
 * @param {LabelPrinterEntry} printer
 * @param {LabelEditor} editor
 * @returns {string} HTML
 */
function labelPrinterEditorQlFieldsHtml(printer, editor) {
  return `<label class="field">Modell<select data-lp="model">${editor.models.map((model) => `<option${printer.model === model ? ' selected' : ''}>${model}</option>`).join(
    '')}</select></label>
          <label class="field">Etiketten<select data-lp="media">${Object.entries(editor.media).map(([key, media]) => `<option value="${key}"${printer.media === key
            ? ' selected' : ''}>${esc(media.label)}</option>`).join('')}</select></label>`;
}

/**
 * One editor row per printer with test and remove buttons.
 * @param {LabelPrinterEntry} printer
 * @param {number} index row index
 * @param {LabelEditor} editor
 * @returns {string} HTML
 */
function labelPrinterEditorRowHtml(printer, index, editor) {
  const isZpl = printer.type === 'zpl';
  return `<div class="form-grid" data-css="border-bottom:1px solid var(--line);padding-bottom:8px;margin-bottom:8px" data-lpi="${index}">
        <label class="field">Name<input data-lp="name" value="${esc(printer.name || '')}" maxlength="40"></label>
        <label class="field">Art<select data-lp="type"><option value="brother_ql"${isZpl ? '' : ' selected'}>Brother QL</option><option value="zpl"${isZpl
          ? ' selected' : ''}>Zebra / ZPL</option></select></label>
        <label class="field">Adresse (IP oder Name)<input data-lp="host" value="${esc(printer.host || '')}" placeholder="192.168.178.50" spellcheck="false"></label>
        <label class="field">Port <small class="muted">meist 9100</small><input data-lp="port" value="${esc(printer.port || LABEL_PRINTER_DEFAULT_PORT)}"
          inputmode="numeric"></label>
        ${isZpl ? labelPrinterEditorZplFieldsHtml(printer) : labelPrinterEditorQlFieldsHtml(printer, editor)}
        <div class="field"><span class="btn-row">${printer.id ? `<button type="button" class="btn sm" data-lptest="${esc(
          printer.id)}">Testetikett</button>` : ''}<button type="button" class="btn sm danger" data-lpdel="${index}">Entfernen</button></span></div></div>`;
}

/**
 * Whole settings card with all printer rows.
 * @param {LabelEditor} editor
 * @returns {string} HTML
 */
function labelPrinterEditorHtml(editor) {
  return `<div class="card card-pad"><p class="small muted" data-css="margin-top:0">Netzwerk-Etikettendrucker direkt ansteuern (Port 9100): <b>Brother QL</b>` +
    ` mit DK-Rollen oder <b>Zebra/ZPL</b> (auch TSC, Godex u. a. mit ZPL). Andere Drucker gehen weiter über den Druckdialog. Drucke zuerst ein Testetikett.</p>
      <p class="small muted">⚠ ${TERMS_UNCHECKED}</p>
      ${editor.rows.map((p, i) => labelPrinterEditorRowHtml(p, i, editor)).join('') || '<p class="small muted">Noch kein Etikettendrucker.</p>'}
      <div class="btn-row"><button type="button" class="btn sm" id="lp-add">+ Etikettendrucker</button><button type="button" class="btn sm primary" id="lp-save">` +
        `Speichern</button></div></div>`;
}

/**
 * Has the server print a test label; the button is locked meanwhile, the result stays below it.
 * @param {HTMLButtonElement} button carries data-lptest = printer ID
 * @returns {Promise<void>}
 */
async function labelPrinterEditorTest(button) {
  await tresRun(button, async () => {
    await api('POST', `label-printers/${encodeURIComponent(button.dataset.lptest)}/test`, {});
    return 'Testetikett geschickt. Prüfe Rahmen, Diagonale und Quadrat oben links';
  });
}

/** Saves all rows, refreshes the printer cache and redraws. @param {LabelEditor} editor @returns {Promise<void>} */
async function labelPrinterEditorSave(editor) {
  try {
    /** The server's list. @returns {Promise<any>} */
    const load = async () => (await api('GET', 'label-printers')).printers;
    if (!(await formChangesList(editor.rows, { page: editor.stored, stored: editor.stored }, load))) return;
    const saved = await api('PUT', 'label-printers', { printers: editor.rows });
    editor.rows = saved.printers.map((p) => ({ ...p }));
    editor.stored = saved.printers.map((p) => ({ ...p }));
    await labelPrinterList(true);
    labelPrinterEditorDraw(editor);
    toast('Etikettendrucker gespeichert');
  } catch (e) { fail(e); }
}

/** Take inputs straight into the rows; switching the type shows other fields, hence redraw @param {LabelEditor} editor @returns {void} */
function labelPrinterEditorWireFields(editor) {
  $$('[data-lpi]', editor.box).forEach((row) => /** @type {HTMLInputElement[]} */ ($$('[data-lp]', row)).forEach((field) => field.addEventListener('change', () => {
    editor.rows[Number(row.dataset.lpi)][field.dataset.lp] = field.value;
    if (field.dataset.lp === 'type') labelPrinterEditorDraw(editor);
  })));
}

/** Redraw the rows of the label printer editor. @param {LabelEditor} editor @returns {void} */
function labelPrinterEditorDraw(editor) {
  const { box } = editor;
  box.innerHTML = labelPrinterEditorHtml(editor);
  labelPrinterEditorWireFields(editor);
  $$('[data-lpdel]', box).forEach((b) => b.addEventListener('click', () => {
    editor.rows.splice(Number(b.dataset.lpdel), 1);
    labelPrinterEditorDraw(editor);
  }));
  /** @type {HTMLButtonElement[]} */ ($$('[data-lptest]', box)).forEach((b) => b.addEventListener('click', () => labelPrinterEditorTest(b)));
  $('#lp-add', box).addEventListener('click', () => {
    editor.rows.push({ ...LABEL_PRINTER_NEW });
    labelPrinterEditorDraw(editor);
  });
  $('#lp-save', box).addEventListener('click', lockedClick(() => labelPrinterEditorSave(editor)));
}

/**
 * Load and show the label printer settings area.
 * @param {HTMLElement} box target area
 * @returns {Promise<void>}
 */
async function labelPrinterSettings(box) {
  let info;
  try { info = await api('GET', 'label-printers'); } catch (e) {
    box.innerHTML = `<div class="muted small">${esc(e.message)}</div>`;
    return;
  }
  /** A copy of the list. @returns {LabelPrinterEntry[]} */
  const copy = () => info.printers.map((p) => ({ ...p }));
  labelPrinterEditorDraw({ box, rows: copy(), stored: copy(), models: info.models, media: info.media });
}
