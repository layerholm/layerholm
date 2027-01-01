'use strict';
/* Layerholm – proposal for the next print (feature "next_print", server: lib/printing/next-print.js), shown on the printer
   page, in the queue and as a tile of the dashboard. It only proposes: the start goes through the send dialog of the queue
   (bed clear, own risk). Without a direct way to the printer the entry opens in the slicer.
   Depends on: basics.js (api, esc, $, $$), queue.js (queueCanSend, queueSendDialog, queueOpenInSlicer).
   Classic script: all top-level names are global – do not rename. */
// Prefix: nextPrint – global names in this file are called nextPrint… or NEXT_PRINT_… (tools/global-names.mjs checks this)

/** How often an open box asks again (a print ends without a reload of the page) */
const NEXT_PRINT_REFRESH_MS = 20000;

/**
 * Where the box is and what happens after a start.
 * @typedef {{ printerId?: number|null, tile?: boolean, onQueue?: boolean, after?: () => void }} NextPrintOptions printerId = only this printer;
 *   tile = inside a dashboard tile (no card of its own, a note when there is nothing); onQueue = on the page of the queue; after = redraw of the page after a start
 */

/**
 * Buttons of a proposal; "view only" gets none.
 * @param {Record<string, any>} entry one printer of GET queue/next
 * @param {boolean} [onQueue] the box stands on the page of the queue
 * @returns {string} HTML
 */
function nextPrintButtonsHtml(entry, onQueue) {
  if (viewerOnly()) return '';
  const s = entry.suggestion, start = queueCanSend(s.printer, s.file);
  // on the page of the queue the button would lead nowhere
  const queue = onQueue ? '' : '<a class="btn sm" href="#queue">Warteschlange</a>';
  const main = start ? `<button type="button" class="btn sm primary" data-np-start="${entry.printer_id}">Starten …</button>`
    : `<button type="button" class="btn sm primary" data-np-open="${entry.printer_id}">${
      iconHtml('play')} Im Slicer öffnen</button>${queue}`;
  const other = s.others ? `<button type="button" class="btn sm" data-np-other="${entry.printer_id}">Anderen vorschlagen</button>` : '';
  return `<div class="btn-row" data-css="margin-top:8px;flex-wrap:wrap">${main}${other}<button type="button" class="btn sm"
    data-np-today="${entry.printer_id}">Heute nicht mehr</button></div>`;
}
/**
 * The proposal with its reason, or why there is none.
 * @param {Record<string, any>} entry
 * @param {boolean} [onQueue]
 * @returns {string} HTML
 */
function nextPrintBodyHtml(entry, onQueue) {
  const s = entry.suggestion;
  if (!s) return `<div class="small muted">Kein Vorschlag. ${esc(entry.none)}</div>`;
  const warn = s.warnings.map((/** @type {string} */ w) => `<div class="small warn-txt">⚠ ${esc(w)}</div>`).join('');
  return `<b>${esc(s.name)}</b>${s.duration_s ? ` <span class="small muted">${pagesFmtDur(s.duration_s)}</span>` : ''}
    <div class="small muted">${esc(s.why)}</div>${warn}${nextPrintButtonsHtml(entry, onQueue)}`;
}
/**
 * All printers of a box; on a page each in a card of its own.
 * @param {Record<string, any>[]} entries
 * @param {NextPrintOptions} opt
 * @returns {string} HTML
 */
function nextPrintHtml(entries, opt) {
  if (opt.tile && !entries.length) return '<div class="small muted">Gerade gibt es nichts vorzuschlagen.</div>';
  return entries.map((e) => (opt.tile ? `<div data-css="margin-bottom:8px"><div class="small muted">${esc(e.printer)}</div>${nextPrintBodyHtml(e, opt.onQueue)}</div>`
    : `<div class="card card-pad" data-css="margin-bottom:10px"><div class="section-title" data-css="margin-top:0"><span>${iconHtml('next')} Nächster Druck · ${esc(
      e.printer)}</span></div>${nextPrintBodyHtml(e, opt.onQueue)}</div>`)).join('');
}
/**
 * Wire the buttons of a drawn box.
 * @param {HTMLElement} box
 * @param {Record<string, any>[]} entries
 * @param {{ again: () => Promise<void>, after?: () => void }} done redraw of the box, and of the page after a start
 * @returns {void}
 */
function nextPrintWire(box, entries, { again, after }) {
  /** Entry of a button. @param {HTMLElement} b @param {string} key @returns {Record<string, any>} */
  const of = (b, key) => /** @type {Record<string, any>} */ (entries.find((e) => e.printer_id === Number(b.dataset[key])));
  $$('[data-np-start]', box).forEach((b) => b.addEventListener('click', () => {
    const s = of(b, 'npStart').suggestion;
    queueSendDialog(s, s.printer, { job: s.job, after: after || again }); // the server checks the proposal again when the start is sent
  }));
  $$('[data-np-open]', box).forEach((b) => b.addEventListener('click', () => queueOpenInSlicer(of(b, 'npOpen').suggestion.id)));
  /** "Anderen vorschlagen" / "Heute nicht mehr". @param {string} key @param {string} action */
  const choice = (key, action) => $$(`[data-np-${action}]`, box).forEach((b) => b.addEventListener('click', lockedClick(async () => {
    try { await api('POST', 'queue/next', { printer_id: of(b, key).printer_id, action }); } catch (e) { fail(e); }
    await again();
  })));
  choice('npOther', 'other');
  choice('npToday', 'today');
}
/**
 * Fetch and draw the proposals into a box; offline or with the function off it stays empty.
 * @param {HTMLElement} box
 * @param {NextPrintOptions} opt
 * @returns {Promise<void>}
 */
async function nextPrintDraw(box, opt) {
  let found = [], failed = false;
  try { found = (await api('GET', 'queue/next')).printers; } catch { failed = true; /* offline: the tile says so */ }
  const entries = opt.printerId ? found.filter((/** @type {Record<string, any>} */ e) => e.printer_id === opt.printerId) : found;
  const html = failed && opt.tile ? '<div class="small warn-txt">Der Vorschlag konnte nicht geladen werden.</div>' : nextPrintHtml(entries, opt);
  if (box.dataset.npHtml === html) return; // unchanged: keep the buttons and the focus
  box.dataset.npHtml = html;
  box.innerHTML = html;
  /** Redraw the box, even with unchanged content. */
  const again = () => { delete box.dataset.npHtml; return nextPrintDraw(box, opt); };
  nextPrintWire(box, entries, { after: opt.after, again });
}
/**
 * Draw a box and keep it up to date while it is on the page.
 * @param {HTMLElement|null} box
 * @param {NextPrintOptions} [opt]
 * @returns {void}
 */
function nextPrintMount(box, opt = {}) {
  if (!box || !feat('next_print') || !feat('queue')) return;
  void nextPrintDraw(box, opt);
  const timer = setInterval(() => {
    if (!box.isConnected) clearInterval(timer);
    else if (!document.hidden && !formModal.open) void nextPrintDraw(box, opt);
  }, NEXT_PRINT_REFRESH_MS);
}
