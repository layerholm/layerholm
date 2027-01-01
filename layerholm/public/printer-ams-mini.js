'use strict';
/* Layerholm – small overview of the inserted spools on the printer page: every AMS and the external spool, tap a slot for its spool.
   Provides: printerAmsMiniHtml.
   Depends on: basics.js (esc), feature-switches.js (feat), gfx.js (gfxAmsSpool), ams-graphic.js (lvBlocksWithAppUnits, lvNightOn), printer.js (printerTrayPct).
   The slots are wired by amsWireLiveBox (ams.js) through data-lu / data-ls, like the slots of the AMS drawing. */
// Prefix: printer (belongs to the printer page)

/** Radius of the small spool in its own drawing units. */
const PRINTER_MINI_RADIUS = 40;

/**
 * The overview; nothing for a printer without an AMS or with the function switched off.
 * @param {PrinterLive} l
 * @param {AmsUnitWithSlots[]} units units of this printer in the app
 * @returns {string} HTML
 */
function printerAmsMiniHtml(l, units) {
  if (!l.ams.length || !feat('ams_overview')) return '';
  const blocks = lvBlocksWithAppUnits(l, units);
  return `<div class="pr-mini">${blocks.map((b, i) => `<div class="pr-mini-unit"><div class="small muted">${esc(b.name)}</div>
    <div class="pr-mini-slots">${b.trays.map((t, k) => printerMiniSlotHtml(l, b, t, `pm${i}-${k}`, k)).join('')}</div></div>`).join('')}</div>`;
}

/**
 * One slot: the spool as in the AMS drawing and its material. Without a unit in the app there is nothing to open, so no button.
 * @param {PrinterLive} l
 * @param {LiveAmsBlock} b
 * @param {Record<string, any>} t tray as the printer reports it
 * @param {string} uid prefix of the identifiers inside the drawing
 * @param {number} k position in the unit
 * @returns {string} HTML
 */
function printerMiniSlotHtml(l, b, t, uid, k) {
  const run = printerIsPrintRunning(l.print) && printerLvNozzles(l).some((z) => z.loaded && (b.ext ? z.loaded.ext : z.loaded.ams === b.id && z.loaded.slot === t.slot));
  const material = t.empty ? 'Leer' : t.type, pct = t.empty ? null : printerTrayPct(b, t);
  const label = `${b.ext ? 'Externe Spule' : `Fach ${t.slot}`}, ${material}${pct == null ? '' : `, ${Math.round(pct)} %`}`;
  const inner = `${printerMiniSpoolSvg(uid, t.empty ? null : spoolPaint(t.color || '#888',
   printerSlotSpool(b, t)?.more_colors), pct)}<span>${esc(material)}</span>${printerMiniNameHtml(b, t)}`;
  const cls = `pr-mini-slot${run ? ' on' : ''}`;
  if (!b.appU) return `<div class="${cls}" role="img" aria-label="${esc(label)}" title="${esc(label)}">${inner}</div>`;
  return `<button type="button" class="${cls}" data-lu="${b.appU.id}" data-ls="${b.ext ? k + 1 : b.trays.length === 1 ? 1 : t.slot}" aria-label="${esc(label)}" title="${
    esc(label)}">${inner}</button>`;
}

/** The roll the app has in this slot. @param {LiveAmsBlock} b @param {Record<string, any>} t */
function printerSlotSpool(b, t) { return b.appU?.slot_list?.find((s) => s.slot === (b.trays.length === 1 ? 1 : t.slot))?.spool; }

/** Night mode dims the small spool: the colour of the roll the app has in this slot in words. @param {LiveAmsBlock} b @param {Record<string, any>} t */
function printerMiniNameHtml(b, t) {
  const spool = lvNightOn() && !t.empty && printerSlotSpool(b, t);
  return spool && spool.color ? `<span class="muted">${esc(spool.color)}</span>` : '';
}

/** Small spool, drawn by the same function as in the AMS drawing. @param {string} uid @param {string|null} color @param {number|null} pct @returns {string} SVG */
function printerMiniSpoolSvg(uid, color, pct) {
  const r = PRINTER_MINI_RADIUS;
  return `<svg viewBox="-33 ${-r - 2} 66 ${2 * r + 4}" aria-hidden="true"><defs><linearGradient id="${uid}-cyl" x1="0" y1="0" x2="0" y2="1">` +
    '<stop offset="0" stop-color="#000" stop-opacity=".28"/><stop offset=".22" stop-color="#fff" stop-opacity=".16"/>' +
    `<stop offset=".5" stop-color="#fff" stop-opacity="0"/><stop offset="1" stop-color="#000" stop-opacity=".38"/></linearGradient></defs>${
      gfxAmsSpool(uid, 0, 0, r, color, pct, false, '0')}</svg>`;
}
