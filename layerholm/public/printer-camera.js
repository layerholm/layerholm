'use strict';
/* Layerholm – camera image on the printer page: a button under the drawing fetches the current image once and shows it inside the drawn
   printer, in place of the print figure. After a minute the drawing is back, and only then can the next image be fetched: the camera
   of some printers (H2C) tolerates few requests. Server: GET printer/snapshot (camera gate).
   Provides: pcamHtml, pcamInDrawing, pcamWire. Used by printer.js (printerHtml) and ams.js (amsWireLiveBox). */
// Prefix: pcam – global names in this file are named pcam… or PCAM_… (checked by tools/global-names.mjs)

/** The image stays this long; until then the button is locked. */
const PCAM_SHOW_MS = 60 * 1000;
/** After an error the button is locked this long. */
const PCAM_RETRY_MS = 30 * 1000;
const PCAM_TICK_MS = 1000, PCAM_MS_PER_S = 1000;
/** @typedef {{ src: string, stamp: string, error: string, running: boolean, until: number, timer: number }} PcamState until: time (performance.now) */
/** @type {Map<number, PcamState>} state per printer; survives the redraw of the live box every 10 s */
const pcamStates = new Map();

/** Remaining lock in whole seconds. @param {PcamState} s @returns {number} */
const pcamLeft = (s) => Math.max(0, Math.ceil((s.until - performance.now()) / PCAM_MS_PER_S));
/** Text of the button. @param {PcamState|undefined} s @returns {string} */
const pcamLabel = (s) => (s && s.running ? 'Hole Bild …' : s && pcamLeft(s) ? `Neues Bild in ${pcamLeft(s)} s` : 'Kamerabild');
/** Place of the image in the drawing (x, y, width, height): inside of the printer, by kind of drawing (printer-drawings.js, gfx.js). */
const PCAM_SPOTS = { h2: [52, 90, 196, 232], h3: [36, 118, 228, 214], open: [46, 44, 208, 244], xl: [44, 40, 212, 250], voron: [34, 34, 232, 240] };
/** Closed printers: the door starts lower when the screen is at the top. */
const PCAM_SPOTS_BOX = { top: [44, 74, 212, 232], low: [44, 44, 212, 242] };
/** Printers without a housing, and the simple drawing without the graphic view. */
const PCAM_SPOT_BARE = [40, 60, 220, 210], PCAM_SPOT_SIMPLE = [52, 38, 256, 206];
/** Where does the image go in the drawing of this model? @param {string|undefined} model @returns {number[]} */
function pcamSpot(model) {
  if (!gfxOn()) return PCAM_SPOT_SIMPLE;
  const m = drawingModel(String(model || ''));
  if (['box', 'cfs', 'pro2'].includes(m.kind)) return PCAM_SPOTS_BOX[m.screen === 'low' ? 'low' : 'top'];
  return PCAM_SPOTS[m.kind] || PCAM_SPOT_BARE;
}
/**
 * The image as part of the drawing: whole and unclipped in front, the same image faint behind it, so that the inside of the printer is filled.
 * @param {number} pid printer ID
 * @param {number[]} spot
 * @returns {string} SVG, empty without an image
 */
function pcamPictureSvg(pid, spot) {
  const s = pcamStates.get(pid), [x, y, w, h] = spot;
  if (!s || !s.src) return '';
  const place = `x="${x}" y="${y}" width="${w}" height="${h}"`;
  return `<g class="pr-cam-pic" data-prcam-big="${pid}"><rect ${place} rx="4" fill="#0c0e11"/>
    <image ${place} href="${s.src}" preserveAspectRatio="xMidYMid slice" opacity=".3"/><image ${place} href="${s.src}"/>
    <rect ${place} rx="4" fill="none" stroke="#3b4046" stroke-width="2"/></g>`;
}
/**
 * Drawing with the camera image inside the printer, as long as there is one; it covers the print figure, which is back afterwards.
 * @param {string} svg drawing
 * @param {PrinterLive} l
 * @returns {string} SVG
 */
function pcamInDrawing(svg, l) {
  const picture = l.printer ? pcamPictureSvg(l.printer.id, pcamSpot(l.printer.model)) : '';
  return picture ? svg.replace(/<\/svg>\s*$/, () => `${picture}</svg>`) : svg;
}
/**
 * Content of the area below the drawing: time of the image or error, and the button.
 * @param {number} pid printer ID
 * @returns {string} HTML
 */
function pcamInnerHtml(pid) {
  const s = pcamStates.get(pid);
  const large = s && s.src ? `<button type="button" class="btn sm" data-prcam-big="${pid}">${iconHtml('search')} Groß ansehen</button>` : '';
  const text = !s ? '' : s.running ? '<div class="small muted">Das kann bis zu einer Minute dauern.</div>'
    : s.error ? `<div class="small bad-txt">${esc(s.error)}</div>`
      : `<div class="small muted">Kamerabild von ${esc(s.stamp)} Uhr. Nach einer Minute kommt die Zeichnung zurück.</div>`;
  return `<div class="btn-row"><button type="button" class="btn sm" data-prcam="${pid}"${s ? ' disabled' : ''}>${iconHtml('camera')} <span>${pcamLabel(s)}</span></button>${
    large}</div>${text}`;
}
/**
 * Area with the camera button for the printer page; empty for printers whose camera is live video only (they have their own button).
 * @param {PrinterLive} l
 * @returns {string} HTML
 */
function pcamHtml(l) {
  const pid = l.printer && l.printer.id;
  if (!pid || (printerLiveLinks.get(pid) || { url: '' }).url) return '';
  return `<div class="pr-cam" data-prcam-box="${pid}" data-spot="${pcamSpot(l.printer.model).join(',')}">${pcamInnerHtml(pid)}</div>`;
}
/** Redraw area and image of a printer, if it is on the page. @param {number} pid @returns {void} */
function pcamDraw(pid) {
  $$(`[data-prcam-box="${pid}"]`).forEach((box) => {
    box.innerHTML = pcamInnerHtml(pid);
    const svg = box.parentElement?.querySelector('.lv-gfx > svg');
    svg?.querySelector('.pr-cam-pic')?.remove();
    svg?.insertAdjacentHTML('beforeend', pcamPictureSvg(pid, String(box.dataset.spot).split(',').map(Number)));
  });
  pcamWire();
}
/** Show the image large in a window. @param {number} pid @returns {void} */
function pcamLarge(pid) {
  const s = pcamStates.get(pid);
  if (!s || !s.src) return;
  formOpenModal({ title: `Kamerabild von ${s.stamp} Uhr`, wide: true, submitLabel: 'Schließen', cancelLabel: '',
    /** Nothing to save, the button only closes the window. @returns {void} */
    onSubmit() {},
    body: `<img class="pr-cam-large full" src="${s.src}" alt="Kamerabild von ${esc(s.stamp)} Uhr">` });
}
/** Every second: count down on the button; at the end remove image and lock. @param {number} pid @param {PcamState} s @returns {void} */
function pcamTick(pid, s) {
  if (pcamLeft(s)) {
    $$(`[data-prcam="${pid}"]`).forEach((b) => { b.innerHTML = `${iconHtml('camera')} <span>${esc(pcamLabel(s))}</span>`; });
    return;
  }
  clearInterval(s.timer);
  if (s.src) URL.revokeObjectURL(s.src);
  pcamStates.delete(pid);
  pcamDraw(pid);
}
/**
 * Fetch the image once and show it for a minute.
 * @param {number} pid printer ID
 * @returns {Promise<void>}
 */
async function pcamLoad(pid) {
  if (pcamStates.has(pid)) return;
  /** @type {PcamState} */
  const s = { src: '', stamp: '', error: '', running: true, until: 0, timer: 0 };
  pcamStates.set(pid, s);
  pcamDraw(pid);
  try {
    const r = await fetch(`/api/printer/snapshot?id=${pid}&t=${Date.now()}`);
    const answer = r.ok ? null : await r.json().catch(() => ({})); // no readable answer: the status code below reports it
    if (answer) throw new Error(answer.error || `HTTP ${r.status}`);
    s.src = URL.createObjectURL(await r.blob());
    s.stamp = new Date().toLocaleTimeString('de-DE');
  } catch (e) { s.error = e.message; }
  s.running = false;
  s.until = performance.now() + (s.src ? PCAM_SHOW_MS : PCAM_RETRY_MS);
  s.timer = window.setInterval(() => pcamTick(pid, s), PCAM_TICK_MS);
  pcamDraw(pid);
}
/** Wire up the buttons (after every redraw). @returns {void} */
function pcamWire() {
  $$('[data-prcam-big]').forEach((b) => { b.onclick = () => pcamLarge(Number(b.dataset.prcamBig)); });
  $$('[data-prcam]').forEach((b) => { b.onclick = lockedClick(() => pcamLoad(Number(b.dataset.prcam))); });
}
