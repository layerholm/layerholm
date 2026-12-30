'use strict';
/* Layerholm – "AMS" page or "Printer › Live" tab: live box with refresh loop, printer choice,
   static AMS list with slot icons and the slot dialogs (load/swap/remove spool, find spool,
   put a spool into an AMS slot).
   Provides: renderAms, amsUi, amsView, amsCurPrinter, amsSlotSvg, amsSlotMenu, amsPickSpool, amsAskOldSpool, amsPlaceIn,
   amsIsBigSpool, amsIsExternUnit …
   Depends on: basics.js, pages.js; at runtime printer.js (printerHtml, printerControlBarHtml, printerNav …),
   ams-graphic.js (lvLiveAmsHtml), feature-switches.js.
   Classic script: all top-level names are global (other scripts use them) – do not rename. */
// Prefix: ams – global names of this file are called ams… or AMS_… (tools/global-names.mjs checks this)

/* ================= AMS ================= */
/**
 * Follow-up question about a foreign spool in a slot (GET printer/ams-open).
 * @typedef {object} AmsNewSlot
 * @property {string} key
 * @property {string} where unit and slot as text
 * @property {string} type material the printer reports
 * @property {string} name product name the printer reports
 * @property {string|null} color color code
 * @property {string} color_name name for the color code
 * @property {number|null} remain remaining percent
 * @property {Spool[]} candidates fitting spools in stock
 */
const amsUi = store.get('amsUi', { closed: {} });

const AMS_SLOT_RING_R = 28; // radius of the remaining-amount ring in the slot icon
/** Character per remaining amount (enough / running low / almost empty) for styles that do not show status by colour alone */
const AMS_SLOT_RING_SYMBOL = { ok: '✓', mid: '!', low: '✕' };
/**
 * Slot icon of the AMS list: ring = remaining amount (dashed = unknown), center = color; empty = „+“.
 * @param {Spool|null} spool spool in the slot (null = empty)
 * @returns {string} SVG
 */
function amsSlotSvg(spool) {
  const circumference = 2 * Math.PI * AMS_SLOT_RING_R;
  if (!spool) {
    return `<svg viewBox="-36 -36 72 72" class="slot-svg"><circle r="26" fill="none" stroke="currentColor" stroke-width="2" stroke-dasharray="5 4" opacity=".55"/>
      <text y="7" text-anchor="middle" font-size="22" fill="currentColor" opacity=".6">+</text></svg>`;
  }
  const r = stockRemainingInfo(spool);
  const ring = r ? `<circle r="${AMS_SLOT_RING_R}" fill="none" class="ring-${r.cls}" stroke-width="6" stroke-linecap="round" stroke-dasharray="${(
    circumference * r.pct) / 100} ${circumference}" transform="rotate(-90)"/>`
    : `<circle r="${AMS_SLOT_RING_R}" fill="none" stroke="#8a9097" stroke-width="6" stroke-dasharray="3 5"/>`;
  // character for the remaining amount – only visible in "High contrast"/"Night mode" (style.css), so the level does not depend on colour alone
  const symbol = r
    ? `<g class="ring-sym ring-sym-${r.cls}"><circle cx="24" cy="24" r="10"/><text x="24" y="28.5" text-anchor="middle" font-size="13" font-weight="700">${AMS_SLOT_RING_SYMBOL[
      r.cls]
      || ''}</text></g>` : '';
  return `<svg viewBox="-36 -36 72 72" class="slot-svg"><circle r="${AMS_SLOT_RING_R}" fill="none" class="ring-track" stroke-width="6"/>${ring}
    <circle r="20" fill="${pagesSolidColor(spool)}" stroke="rgba(128,128,128,.6)" stroke-width="1"/>${symbol}</svg>`;
}

let amsLiveTimer = null, amsLoopId = 0;
let amsView = 'live'; // live | static – always "live" when the page opens
// several printers: which one is shown? (remembered)
let amsCurPrinter = store.get('curPrinter', null);
const AMS_PR_STATE = { RUNNING: 'druckt', PREPARE: 'bereitet vor', PAUSE: 'Pause', FINISH: 'fertig', FAILED: 'abgebrochen', IDLE: 'bereit' };
// Reload the live box while the page is open
const AMS_LIVE_POLL_MS = 10000;
// AMS live on PC in grid: window size changed → rearrange the graphic using the last fetched state
const AMS_RESIZE_DELAY_MS = 200;
let amsLiveFit = null;  // rearranges the shown live box (only in "live" view), otherwise null
let amsResizeTimer = null;
if (typeof window !== 'undefined') {
  window.addEventListener('resize', () => {
    clearTimeout(amsResizeTimer);
    amsResizeTimer = setTimeout(() => { if (amsLiveFit) amsLiveFit(); }, AMS_RESIZE_DELAY_MS);
  });
}
/**
 * What the button of a printer says: state in words, dot and mark. An aborted print or an open message only of a connected printer.
 * @param {PrinterListItem} p
 * @returns {{ text: string, dot: string, mark: ''|'bad'|'warn' }}
 */
function amsPrinterState(p) {
  const run = PRINTER_PRINT_BUSY_STATES.includes(p.state);
  const off = !p.configured ? 'nicht eingerichtet' : p.silent ? 'keine Daten' : !p.connected ? 'nicht verbunden' : '';
  const warns = !off && printerWarns(p), mark = off ? '' : p.state === 'FAILED' ? 'bad' : warns ? 'warn' : '';
  const word = off || `${AMS_PR_STATE[p.state] || 'bereit'}${run && p.percent != null ? ` ${p.percent} %` : ''}${warns ? ' · Meldung' : ''}`;
  const calm = run ? (p.state === 'PAUSE' ? 'warn' : 'run') : p.connected ? 'ok' : 'off';
  return { text: word, dot: mark || calm, mark };
}
/** Button of one printer. @param {PrinterListItem} p @param {boolean} on shown right now @returns {string} HTML */
function amsPrinterChipHtml(p, on) {
  const { text, dot, mark } = amsPrinterState(p);
  const words = p.locked ? `${iconHtml('lock')} gesperrt: ${esc(p.locked.reason)}` : esc(text);
  return `<button type="button" class="chip${on ? ' on' : ''}${mark ? ` pr-${mark}` : ''}" data-ppick="${p.id}"><i class="pr-state ${dot}"></i><span
    class="pr-who">${esc(p.name)}<small class="${mark === 'bad' ? 'bad-txt' : mark === 'warn' ? 'warn-txt' : ''}">${words}</small></span></button>`;
}
/** From this many printers on the buttons form a grid of two columns on a phone */
const AMS_PR_GRID_FROM = 5;
/**
 * Switcher between several printers with short status (only from two printers on).
 * @param {PrinterListItem[]} list
 * @param {number|null} pid printer shown
 * @returns {string} HTML
 */
function amsPrinterPickHtml(list, pid) {
  if (!list || list.length < 2) return '';
  return `<div class="chips pr-pick${list.length >= AMS_PR_GRID_FROM ? ' pr-grid' : ''}" data-css="margin-bottom:10px">${
    list.map((p) => amsPrinterChipHtml(p, p.id === pid)).join('')}</div>`;
}
/**
 * AMS page (live graphic or list), or in the "Printer" tab only the printer live (without AMS switch).
 * @param {boolean} [printerMode] true = tab „Drucker“; when called as a page, other parameters arrive
 * @returns {Promise<void>}
 */
async function renderAms(printerMode = false) {
  if (printerMode !== true) printerMode = false;
  routerSetTitle(printerMode ? 'Drucker' : termsTab());
  if (!printerMode && amsView === 'printer') amsView = 'live';
  const viewMode = printerMode ? 'printer' : amsView;
  const again = () => renderAms(printerMode);
  const page = await amsLoadPage(viewMode);
  if (!location.hash.startsWith(printerMode ? '#printer' : '#ams')) return; // left meanwhile: do not draw over the other page
  const { plist, pid, units, live, plates } = page;
  state.spools = page.spools;
  const total = units.reduce((s, u) => s + u.slots, 0);
  const filled = units.reduce((s, u) => s + u.slot_list.filter((x) => x.spool).length, 0);
  const none = !plist.length && !units.length;
  routerSetTopinfo(printerMode || !total ? '' : `${filled} von ${total} ${plural(total, 'Fach', 'Fächern')} belegt`);
  const printer = none ? undefined : plist.find((p) => p.id === pid);
  const boxHtml = amsBoxHtml({ none, viewMode, plates, units });
  const seg = printerMode ? '' : `<div class="seg block-seg" data-css="margin-bottom:10px">${[['live', 'Live'], ['static', 'Liste']]
    .map(([k, t]) => `<button type="button" data-av="${k}" class="${viewMode === k ? 'on' : ''}">${t}</button>`).join('')}</div>`;
  view.innerHTML = `${amsPrinterPickHtml(plist, pid)}${amsMisfitHtml(units, plist.find((p) => p.id === pid))}${seg}${printerMode ? '<div data-np-box></div>' : ''}
    ${viewMode !== 'static' ? amsLiveSectionHtml(boxHtml(live), printerMode, printer, live, plist.length) : amsStaticSectionHtml(units, plist.length > 1 ? printer?.name : '')}
    ${printerMode || none ? amsPrinterAddHtml(plist) : ''}`;
  amsWirePage({ printerMode, viewMode, pid, again, units, live, boxHtml });
  if (printerMode) ppowWire(plist.find((p) => p.id === pid), again); // switch the outlet by hand (printer-power.js)
  nextPrintMount($('[data-np-box]', view), { printerId: pid, after: again }); // next-print.js
}
/** Draws the live box, or the note that no printer is set up. */
const amsBoxHtml = ({ none, viewMode, plates, units }) => (/** @type {PrinterLive} */ l) => {
  if (none) return AMS_NO_PRINTER_HTML;
  return viewMode === 'printer' ? printerHtml(l, plates, { units }) + printerJobEventsHtml(l?.print?.events, 'Dieser Druck') : lvLiveAmsHtml(l, units);
};
const AMS_NO_PRINTER_HTML = `<div class="card card-pad"><b>Noch kein Drucker eingerichtet.</b>
  <p class="small muted" data-css="margin:6px 0 0">Trag deinen Drucker ein, dann siehst du hier, was er gerade macht. Drucke erfasst du auch ohne ihn.</p></div>`;
/**
 * "Add printer" or "+ Add printer" button below the printer (audit run 6, Lb6-1: there was only a small link into the
 * settings) – jumps to the button in Settings › Printer & AMS. Not for "view only".
 * @param {PrinterListItem[]} plist
 * @returns {string} HTML
 */
function amsPrinterAddHtml(plist) {
  if (viewerOnly()) return '';
  const none = !plist || !plist.some((p) => p.configured);
  // entered but never connected: the button leads to that card
  const open = none && (plist?.find((p) => p.id === amsCurPrinter) || plist?.[0]);
  const [text, to] = open ? ['Drucker verbinden', jumpTarget('printer', '', open.id)]
    : none ? ['Drucker eintragen', jumpTarget('printer')] : ['+ Drucker hinzufügen', jumpTarget('printer', 'prn-add')];
  return `<a class="btn block pc-cap" href="${to}" data-css="margin-top:12px">${text}</a>`;
}
/**
 * Bind the events of the AMS/printer page and start the live loop while the connection is up.
 * @param {{ printerMode: boolean, viewMode: string, pid: number|null, again: function(): void, units: AmsUnitWithSlots[], live: PrinterLive|null, boxHtml: function(PrinterLive):
 * string }} options
 * @returns {void}
 */
function amsWirePage({ printerMode, viewMode, pid, again, units, live, boxHtml }) {
  if (printerMode) { printerNav(); nozzlesWireSwap(view, again); }
  printerWireControlBar(pid, again);
  amsWireEmergencyOff();
  $$('[data-av]', view).forEach((b) => b.addEventListener('click', () => {
    amsView = b.dataset.av;
    renderAms();
  }));
  $$('[data-ppick]', view).forEach((b) => b.addEventListener('click', () => {
    amsCurPrinter = Number(b.dataset.ppick);
    store.set('curPrinter', amsCurPrinter);
    again();
  }));
  const wireLive = () => amsWireLiveBox(units, again);
  wireLive();
  amsLiveFit = viewMode === 'live' && live ? amsFitter(live, boxHtml, wireLive) : null;
  if (amsLiveFit) amsLiveFit(); // only now is the box in place: arrange it using its real width
  clearTimeout(amsLiveTimer);
  if (viewMode !== 'static' && amsLiveChanges(live)) amsStartLiveLoop({ printerMode, viewMode, pid, boxHtml, wireLive, units });
  amsWireUnitList(units);
  amsOpenCheck(again); // follow-up questions from the printer (spool removed / foreign spool), feature "ams_import"
  repWireButtons(view, again); // „Defekt melden“ on printer and AMS (repair.js)
  plockWire(view, again); // „Drucker sperren“ (printer-lock.js)
  pnoteWire(view, again); pstickerWire(view); // note slip (printer-notices.js), QR/NFC sticker (printer-sticker.js)
}
/**
 * Does something on the page change by itself? With a live connection yes; without one the outlet of the printer still does (printer-power.js).
 * @param {PrinterLive|null} live
 * @returns {boolean}
 */
const amsLiveChanges = (live) => !!live && ((live.enabled && legacyValue('printerStatus', live.status) !== 'off') || !!$('#ppow-box'));
/**
 * Choose the printer (remembered, otherwise the main printer) and load everything for the page
 * @param {string} viewMode live, static or printer
 * @returns {Promise<{ plist: PrinterListItem[], pid: number|null, units: AmsUnitWithSlots[], spools: Spool[], live: PrinterLive|null, plates: BuildPlate[] }>}
 */
async function amsLoadPage(viewMode) {
  const [all, allUnits] = await Promise.all([api('GET', 'printer/list'), api('GET', 'ams')]);
  const plist = printersReal(all);
  if (!plist.some((p) => p.id === amsCurPrinter)) amsCurPrinter = (plist.find((p) => p.main) || plist[0])?.id || null;
  const pid = amsCurPrinter;
  // purchase receipts only in the list; open repairs for the "Report defect" buttons (repair.js) in list and printer tab
  const [spools, live, plates, hotends] = await Promise.all([api('GET', 'spools'),
    api('GET', `printer/live${pid ? `?id=${pid}` : ''}`).catch(() => null), // printer unreachable: page without live data
    viewMode === 'printer' ? api('GET', 'plates') : [],
    viewMode === 'printer' && !routeOff('nozzles') ? api('GET', 'hotends').catch(() => []) : [], // nozzle tile (nozzles.js)
    viewMode === 'static' ? purchaseReceiptLoad() : null, viewMode === 'live' ? null : repLoadOpen()]);
  // with several printers only the AMS units of this printer
  const mainId = (plist.find((p) => p.main) || {}).id;
  const units = plist.length > 1 ? allUnits.filter((u) => (u.printer_id ?? mainId) === pid) : allUnits;
  if (viewMode === 'printer') state.hotends = hotends;
  return { plist, pid, units, spools, live, plates };
}
/**
 * Live area: box for the live card, below it controls or "Record print" and, if applicable, the emergency button.
 * @param {string} boxContent HTML of the live card
 * @param {boolean} printerMode tab „Drucker“
 * @param {PrinterListItem|undefined} printer
 * @param {PrinterLive|null} live
 * @param {number} [printers] number of printers
 * @returns {string} HTML
 */
function amsLiveSectionHtml(boxContent, printerMode, printer, live, printers = 1) {
  return `<div id="ams-live-box">${boxContent}</div>${printerMode ? nozzlesTileHtml(printer, printers) : ''}<div class="pc-cap">
      ${printerMode ? printerControlBarHtml(printer, live) : routeOff('printer') ? ''
        : '<a class="btn primary block" href="#printer?t=record" data-css="margin-top:12px">' + iconHtml('printer') + ' Druck erfassen</a>'}
      ${printerMode && printer ? amsPrinterRepairHtml(printer.id) : ''}
      ${printerMode && printer ? psenseBoxHtml(printer.id) : ''}
      ${printerMode ? pnoteTileHtml(printer) + plockButtonHtml(printer) + pstickerButtonHtml(printer)+ ppowBoxHtml(printer, live) : ''}
      ${printerMode && feat('emergency_stop') && !viewerOnly()
        ? `<button type="button" class="btn danger block" id="b-emergency-stop" data-css="margin-top:12px" disabled>${iconHtml('stop')} Notfall: alle Drucker
          ausschalten</button><div class="muted small" id="b-emergency-stop-hint" data-css="margin:4px 2px 0"></div>` : ''}</div>`;
}
/**
 * "Report defect" or "Repair open" button below the printer card (outside the live box, which redraws constantly).
 * @param {number} printerId
 * @returns {string} HTML (empty without the "repairs" feature or write permission)
 */
function amsPrinterRepairHtml(printerId) {
  const button = repButtonHtml('printer', printerId);
  return button ? `<div class="btn-row" data-css="margin-top:10px">${button}</div>` : '';
}
/**
 * Units that cannot sit on this printer model (an old version created them): what is wrong and the way straight to the entry.
 * @param {AmsUnitWithSlots[]} units units of the shown printer
 * @param {PrinterListItem|undefined} printer
 * @returns {string} HTML, empty if everything fits or the person may only look
 */
function amsMisfitHtml(units, printer) {
  if (!printer || viewerOnly()) return '';
  return units.filter((u) => !prnSetUnitFits(u.type, printer)).map((u) => `<div class="notice small" data-misfit-notice="${u.id}">⚠ <b>${esc(u.name)}</b> (${
    esc(u.type)}) passt nicht zu deinem ${esc(printer.model || printer.name)}. Lösche den Eintrag oder ordne ihn dem richtigen Drucker zu.
    <a class="btn sm" href="${jumpTarget('printer', `ams-${u.id}`, printer.id)}">Zum Eintrag →</a></div>`).join('');
}
/**
 * List view: cards of all AMS units with legend.
 * @param {AmsUnitWithSlots[]} units
 * @returns {string} HTML
 */
function amsStaticSectionHtml(units, printerName = '') {
  // "manage" jumps to the card of the shown printer under Settings › Printer & AMS
  const manage = amsCurPrinter ? jumpTarget('printer', `ams-p${amsCurPrinter}`, amsCurPrinter) : jumpTarget('printer');
  return `
    ${units.map((u) => amsUnitCardHtml(u, printerName)).join('')}
    <div class="legend small muted">Ring = Restmenge: <span class="amp-green">●</span> über 25 % · <span class="amp-yellow">●</span> bis 25 % · <span class="amp-red">●</span>
      bis 10 % · gestrichelt = Rest unbekannt</div>
    <a class="btn block" href="${manage}" data-css="margin-top:12px">${terms('Mehrfarb-Einheiten')} verwalten (Seriennummer, Kaufbeleg)</a>`;
}
const AMS_MAX_SLOT_COLUMNS = 4;
/**
 * Card of an AMS unit (collapsed only color dots).
 * @param {AmsUnitWithSlots} u
 * @param {string} [printerName] the printer of the unit, with several printers
 * @returns {string} HTML
 */
function amsUnitCardHtml(u, printerName = '') {
  const closed = !!amsUi.closed[u.id];
  const used = u.slot_list.filter((x) => x.spool).length;
  return `<div class="card ams-unit">
        <button class="ams-head" data-ucollapse="${u.id}">
          <span class="grow"><b>${esc(u.name)}</b> <span class="muted small">${esc([u.type, printerName].filter(Boolean).join(' · '))}</span></span>
          ${closed ? `<span class="mini-dots">${u.slot_list.map((x) => x.spool ? `<i data-css="background:${cssCol(pagesSolidColor(x.spool))}"></i>` :
            '<i class="empty"></i>').join(
            '')}</span>` : ''}
          <span class="muted small">${used} / ${u.slots}</span><span class="chev${closed ? '' : ' open'}">›</span>
        </button>
        ${closed ? '' : amsUnitMetaHtml(u)}
        ${closed ? '' : `<div class="slots slots-${Math.min(u.slots, AMS_MAX_SLOT_COLUMNS)}">${u.slot_list.map((x) => amsSlotButtonHtml(u, x)).join('')}</div>`}
      </div>`;
}
/**
 * Serial number (for copying), purchase receipt and "Report defect" of a unit – below the header, because the header itself is a button.
 * @param {AmsUnitWithSlots} u
 * @returns {string} HTML (empty without details)
 */
function amsUnitMetaHtml(u) {
  const receipt = purchaseReceiptSummaryHtml('ams', u.id);
  const repair = repButtonHtml('ams', u.id);
  return u.serial || receipt || repair ? `<div class="ams-meta">${purchaseReceiptSerialHtml(u.serial)}${receipt}${repair}</div>` : '';
}
/**
 * Button for a slot of the list with icon, material and remainder.
 * @param {AmsUnitWithSlots} u
 * @param {AmsSlot} x
 * @returns {string} HTML
 */
function amsSlotButtonHtml(u, x) {
  const s = x.spool, r = s ? stockRemainingInfo(s) : null;
  const remainingCls = r ? 'rest-txt ' + r.cls : 'muted';
  return `<button class="slot" data-u="${u.id}" data-s="${x.slot}">
            ${amsSlotSvg(s)}
            ${u.slots > 1 ? `<span class="slot-no">${x.slot}</span>` : ''}
            <span class="slot-l1">${s ? esc(s.material) : 'leer'}</span>
            <span class="slot-l2 ${remainingCls}">${s ? (r ? `${r.pct} %` : '? %') : 'Rolle einlegen'}</span>
            ${s ? `<span class="slot-l2 ${remainingCls}">${r ? `${fmtNum(r.g, 0)} g` : '? g'}</span>` : ''}
            ${s ? `<span class="slot-l3 muted">${esc(s.color || '')}</span>` : ''}
          </button>`;
}
/** Emergency button only clickable when (feature on and) at least one socket is assigned to a printer or the dryer @returns {void} */
function amsWireEmergencyOff() {
  if ($('#b-emergency-stop')) api('GET', 'safety/status').then((s) => {
    const button = buttonEl('#b-emergency-stop'), hint = $('#b-emergency-stop-hint');
    if (!button) return;
    const outletCount = (s.printer_outlets || 0) + (s.dryer_outlet ? 1 : 0);
    button.disabled = !outletCount;
    if (hint) hint.innerHTML = outletCount
      ? '' : `Keine Steckdose einem Drucker zugeordnet. ${byRole('Ordne', 'Ein Admin ordnet')} unter ${
        jumpLinkHtml('Einstellungen › Strom & Steckdosen', 'power', 'pw-outlets')} eine zu, dann ist der Knopf aktiv.`;
    const out = ((s.smoke && s.smoke.outages) || []).map((o) => o.name);
    if (hint && out.length) hint.insertAdjacentHTML('beforeend', `<div class="bad-txt">⚠ Melder ausgefallen: ${esc(out.join(', '))}</div>`);
  }).catch(() => {}); // without status the button stays disabled
  // never locked: on a shaky network the first request may hang, the next press has to go out at once; switching off twice does no harm
  $('#b-emergency-stop')?.addEventListener('click', async () => {
    if (!confirm('NOTFALL: Alle Drucker-Steckdosen (und den Trockner) sofort ausschalten?\n\nLaufende Drucke brechen ab. Auf eigene Gefahr.')) return;
    try {
      const r = await api('POST', 'safety/emergency-stop');
      const rest = [...(r.unswitched || []), ...(r.failed.length ? ['', 'Fehler:', ...r.failed] : [])];
      toast(`${r.off} ${plural(r.off, 'Steckdose', 'Steckdosen')} aus${rest.length ? ', aber nicht alles!' : ''}`);
      if (rest.length) alert(`NICHT ausgeschaltet, bitte von Hand:\n${rest.join('\n')}`);
    } catch (e) { fail(e); }
  });
}
/**
 * Tap a spool (list or live graphic) → the same functions
 * @param {AmsUnitWithSlots[]} units
 * @param {number} unitId unit
 * @param {number} slotNo slot
 * @returns {void}
 */
function amsOpenSlot(units, unitId, slotNo) {
  const u = units.find((x) => x.id === unitId);
  const slot = u && u.slot_list.find((x) => x.slot === slotNo);
  if (!slot) return;
  if (slot.spool) amsSlotMenu(u, slot);
  else if (viewerOnly()) toast('Das Fach ist leer'); // choosing a spool writes
  else amsPickSpool(u, slot.slot, null);
}
/**
 * Live graphic: wire up buttons (after every redraw of the box)
 * @param {AmsUnitWithSlots[]} units
 * @param {function(): (void|Promise<void>)} again redraws the page
 * @returns {void}
 */
function amsWireLiveBox(units, again) {
  if ($('#live-refresh')) $('#live-refresh').onclick = again;
  $$('#ams-live-box .lv-warn').forEach((d) => { d.onclick = () => toast(d.dataset.warn); });
  $$('#ams-live-box [data-lu]').forEach((h) => { h.onclick = () => amsOpenSlot(units, Number(h.dataset.lu), Number(h.dataset.ls)); });
  pcamWire(); // camera button (printer-camera.js)
  printerWireHotendNew(again); // „als neues Hotend anlegen“ (hotend detection, printer.js)
  const plateSelect = selectionField('#pr-plate');
  /** Set the chosen build plate as default and reload the view. @returns {Promise<void>} */
  if (plateSelect) plateSelect.onchange = async () => {
    if (!plateSelect.value) return;
    try {
      await api('PUT', `plates/${plateSelect.value}`, { is_default: true });
      toast('Druckplatte gewechselt');
      again();
    } catch (e) { fail(e); }
  };
}
/**
 * Is the page still the same? (tab switched or different view → loop ends)
 * @param {boolean} printerMode tab „Drucker“
 * @param {string} viewMode live, static or printer
 * @returns {boolean}
 */
function amsLiveStillShown(printerMode, viewMode) {
  if (printerMode) return location.hash.startsWith('#printer') && printerTab === 'live';
  return location.hash.startsWith('#ams') && amsView === viewMode;
}
/**
 * every 10 s redraw only the live box while the page is open
 * @param {{ printerMode: boolean, viewMode: string, pid: number|null, boxHtml: function(PrinterLive): string, wireLive: function(): void,
 *   units: AmsUnitWithSlots[] }} options units = the units of the page; the loop keeps their slots up to date
 * @returns {void}
 */
function amsStartLiveLoop({ printerMode, viewMode, pid, boxHtml, wireLive, units }) {
  const loop = ++amsLoopId;
  /** Fetch live data and draw it; reschedules itself as long as this view is shown. */
  const tick = async () => {
    if (loop !== amsLoopId) return; // page was redrawn – this loop ends
    const box = $('#ams-live-box');
    if (!box || !amsLiveStillShown(printerMode, viewMode)) return;
    const busy = document.hidden || formModal.open || (document.activeElement && document.activeElement.id === 'pr-plate');
    if (!busy) { await amsRefreshLiveBox(box, pid, boxHtml, wireLive, units); amsOpenCheck(() => renderAms(printerMode)); }
    if (loop === amsLoopId) amsLiveTimer = setTimeout(tick, AMS_LIVE_POLL_MS);
  };
  amsLiveTimer = setTimeout(tick, AMS_LIVE_POLL_MS);
}
/**
 * Re-read slots and spools of this page's units from the database (the units themselves stay, only their slot_list is replaced).
 * Without this the live graphic would show the assignment from page open until reload – the list, in contrast, reads fresh every time.
 * @param {AmsUnitWithSlots[]} units units of the page
 * @returns {Promise<void>}
 */
async function amsUnitsUpdate(units) {
  let fresh = [];
  try { fresh = await api('GET', 'ams'); } catch { return; } // without an answer the old state stays until the next tick
  for (const u of units) {
    const now = fresh.find((x) => x.id === u.id);
    if (now) u.slot_list = now.slot_list;
  }
}
/**
 * Reload the live box once; the graphic stays put if it has not changed.
 * @param {HTMLElement} box
 * @param {number|null} pid
 * @param {function(PrinterLive): string} boxHtml
 * @param {function(): void} wireLive
 * @param {AmsUnitWithSlots[]} units units of the page (updated in place to the database state)
 * @returns {Promise<void>}
 */
async function amsRefreshLiveBox(box, pid, boxHtml, wireLive, units) {
  try {
    await amsUnitsUpdate(units); // change in the list, on the tablet or via chip comparison: the live graphic must show the same assignment
    const l = await api('GET', `printer/live${pid ? `?id=${pid}` : ''}`);
    if (amsLiveFit) amsLiveFit = amsFitter(l, boxHtml, wireLive);
    await pointerFree();
    amsShowLiveBox(box, boxHtml(l), wireLive);
    printerControlSync(l); // the control buttons below the box follow the printer's state
    ppowSync(l);
  } catch { /* printer currently unreachable: next try in 10 s */ }
}
/**
 * Put new content into the live box; an unchanged graphic stays so that rotating/flowing does not restart.
 * @param {HTMLElement} box
 * @param {string} html new content
 * @param {function(): void} wireLive
 * @returns {void}
 */
function amsShowLiveBox(box, html, wireLive) {
  const tmp = document.createElement('div');
  tmp.innerHTML = html;
  const oldG = /** @type {HTMLElement} */ (box.querySelector('.lv-gfx')), newG = /** @type {HTMLElement} */ (tmp.querySelector('.lv-gfx'));
  if (oldG && newG && oldG.dataset.sig === newG.dataset.sig) newG.replaceWith(oldG);
  keepOpenLists(box, tmp);
  box.replaceChildren(...tmp.childNodes);
  wireLive();
}
/**
 * Rearrange the AMS live graphic by available space (grid on PC) using the last fetched live state – without a new request.
 * The box is only replaced if the graphic changes as a result (e.g. different column count).
 * @param {PrinterLive} l last fetched live state
 * @param {function(PrinterLive): string} boxHtml
 * @param {function(): void} wireLive
 * @returns {function(): void}
 */
function amsFitter(l, boxHtml, wireLive) {
  return () => {
    const box = $('#ams-live-box');
    if (!box || !amsLiveStillShown(false, 'live')) return;
    const html = boxHtml(l);
    const tmp = document.createElement('div');
    tmp.innerHTML = html;
    const oldG = /** @type {HTMLElement|null} */ (box.querySelector('.lv-gfx')), newG = /** @type {HTMLElement|null} */ (tmp.querySelector('.lv-gfx'));
    if (oldG && newG && oldG.dataset.sig !== newG.dataset.sig) amsShowLiveBox(box, html, wireLive);
  };
}
/** Wires up expanding/collapsing of the units and tapping the slots in the list. @param {AmsUnitWithSlots[]} units @returns {void} */
function amsWireUnitList(units) {
  purchaseReceiptWireCopy(view, renderAms);
  $$('[data-ucollapse]', view).forEach((b) => b.addEventListener('click', () => {
    const id = b.dataset.ucollapse;
    if (amsUi.closed[id]) delete amsUi.closed[id]; else amsUi.closed[id] = true;
    store.set('amsUi', amsUi); renderAms();
  }));
  $$('.slot', view).forEach((b) => b.addEventListener('click', () => {
    const u = units.find((x) => x.id === Number(b.dataset.u));
    const slot = u.slot_list.find((x) => x.slot === Number(b.dataset.s));
    if (slot.spool) amsSlotMenu(u, slot); else amsPickSpool(u, slot.slot, null);
  }));
}

/** Display name of a slot ("AMS 1 · Fach 2", for a single slot the name of the unit). @param {AmsUnitWithSlots} u @param {number} slot @returns {string} */
const amsSlotName = (u, slot) => (u.slots > 1 ? `${stockUnitTitle(u)} · Fach ${slot}` : stockUnitTitle(u));

// Large spools (over 1 kg, e.g. 3 kg or 5 kg) do not fit into the AMS – only as external spool / spool on the printer
const AMS_MAX_SPOOL_G = 1000;
/** Spool over 1 kg (does not fit into the AMS)? @param {Spool|null|undefined} s @returns {boolean} */
const amsIsBigSpool = (s) => (Number(s && s.weight_g) || DEFAULT_SPOOL_G) > AMS_MAX_SPOOL_G;
/** External spool or „Spule am Drucker“ instead of an AMS? @param {AmsUnitWithSlots|null|undefined} u @returns {boolean} */
const amsIsExternUnit = (u) => /extern|spule am drucker/i.test(`${(u && u.type) || ''} ${(u && u.name) || ''}`);
/**
 * Large spool into an AMS slot: ask first; true = may be entered.
 * @param {Spool} s
 * @param {AmsUnitWithSlots} u
 * @param {number} slot slot
 * @returns {boolean}
 */
function amsBigSpoolOk(s, u, slot) {
  if (!amsIsBigSpool(s) || amsIsExternUnit(u)) return true;
  return confirm(`${stockSpoolTitle(s)} ist eine ${fmtNum(s.weight_g / 1000, 1)}-kg-Rolle und passt nicht in ein Fach (dort nur Spulen bis 1 kg).\n\nTrotzdem in ${amsSlotName(u,
    slot)} eintragen? Besser: Du führst sie als externe Spule bzw. „Spule am Drucker“.`);
}
/** Same kind (manufacturer, material, colour; case-insensitive)? @param {Spool} a @param {Spool} b @returns {boolean} */
const amsSameSortSp = (a, b) => ['manufacturer', 'material', 'color'].every((k) => String(a[k] || '').toLowerCase() === String(b[k] || '').toLowerCase());
/**
 * Put a spool into a slot; the previous one goes back to stock (oldAction 'stock') or is used up ('empty')
 * @param {AmsUnitWithSlots} u
 * @param {number} slot slot
 * @param {Spool} spool new spool
 * @param {'stock'|'empty'|null} oldAction what happens to the previous spool
 * @param {string|null} oldLoc storage location of the previous spool
 * @returns {Promise<object|null>} response of ams/load, null = cancelled, nothing was saved
 */
async function amsLoadSpool(u, slot, spool, oldAction, oldLoc) {
  const printed = await amsAskPrinted(u.id, slot, spool.id);
  if (printed === null) return null;
  const body = { unit_id: u.id, slot, spool_id: spool.id, old_action: oldAction, old_location: oldLoc, printed, _undo: true };
  return amsPostAsking('ams/load', body);
}
/**
 * Send what puts a spool into a slot; for a lent one the server asks first whether it is back.
 * @param {string} url
 * @param {object} body
 * @returns {Promise<object|null>} null = it is not back, nothing was saved
 */
function amsPostAsking(url, body) {
  return api('POST', url, body).catch((e) => {
    if (!e.lent) throw e;
    return confirm(e.message) ? api('POST', url, { ...body, lent_back: true }) : null;
  });
}
/**
 * Is the slot still filled as the window showed it? Otherwise the answer about the old spool would hit another one.
 * @param {number} unitId
 * @param {number} slot
 * @param {number|null} spoolId spool the user saw in the slot, null = it was empty
 * @returns {Promise<boolean>} false = write nothing
 */
async function amsSlotStill(unitId, slot, spoolId) {
  const shown = { spool: spoolId };
  /** What the server says is in the slot now. */
  const load = async () => ({ spool: (await api('GET', 'ams')).find((u) => u.id === unitId)?.slot_list.find((x) => x.slot === slot)?.spool?.id ?? null });
  const now = await formChangesTapRead(shown, load);
  if (now?.spool === shown.spool) return true;
  toast('In diesem Fach steckt inzwischen etwas anderes. Schau nach und versuch es noch einmal.');
  await (location.hash.startsWith('#stock') ? stockRefresh() : renderAms());
  return false;
}
/** Runs the change only while the slot holds what the user saw. @returns {Promise<boolean>} false = nothing done */
async function amsWhileSlotHolds(unitId, slot, spoolId, change) {
  return await amsSlotStill(unitId, slot, spoolId) ? change().then(() => true) : false;
}
/**
 * The running print has already printed from this slot and prints from another one now: was the new spool in from the start, or swapped?
 * @param {number} unitId
 * @param {number} slot
 * @param {number} spoolId new spool
 * @returns {Promise<'from_start'|undefined|null>} undefined = swapped or no question, null = cancelled
 */
async function amsAskPrinted(unitId, slot, spoolId) {
  /** @type {AmsUnitWithSlots[]} */
  const units = await api('GET', 'ams').catch(() => []); // without the list the change goes through as before
  const fed = units.find((x) => x.id === unitId)?.slot_list.find((x) => x.slot === slot)?.fed_spool;
  if (!fed || fed === spoolId) return undefined;
  return new Promise((resolve) => {
    let answer = null; // ✕, Escape and "Abbrechen" leave it: the change is cancelled
    formOpenModal({ title: 'Rolle gewechselt?', submitLabel: 'Gerade gewechselt', cancelLabel: 'Abbrechen',
      /** Nothing to save: the button is the answer. */
      onSubmit() { answer = undefined; },
      body: `<p>Aus diesem Fach hat der laufende Druck schon gedruckt. War die Rolle von Anfang an drin, oder hast du sie gerade gewechselt?</p>
        <button type="button" class="btn block" data-from-start>War von Anfang an drin</button>` });
    $('#modal [data-from-start]').addEventListener('click', () => { answer = 'from_start'; formModal.close(); });
    formAfterClose(() => resolve(answer));
  });
}
/** Notice after a slot action; `changes` = what "Rückgängig" may take back. @param {string} msg @param {SpoolChange[]|null} changes @returns {void} */
const amsDoneToast = (msg, changes) => (changes ? undoChange(msg, changes) : toast(msg));

/**
 * Menu for an occupied AMS slot: swap, remainder, remove, edit, move same kind.
 * @param {AmsUnitWithSlots} u
 * @param {AmsSlot} x occupied slot
 * @returns {Promise<void>}
 */
async function amsSlotMenu(u, x) {
  const s = x.spool;
  const weigh = await scaleRemainingInfo(); // "Weigh with scale" only with scale feature and a set-up scale
  // same kind already sits in another AMS slot (e.g. for pre-drying in the AMS HT) → move it here directly
  const twins = state.spools.filter((o) => o.id !== s.id && o.status !== 'empty' && o.ams_unit_id && amsSameSortSp(o, s));
  formOpenModal({ title: amsSlotName(u, x.slot), body: amsSlotMenuHtml(s, twins, weigh), submitLabel: 'Schließen', cancelLabel: 'Abbrechen', onSubmit() {} });
  $$('#modal [data-twin]').forEach((b) => b.addEventListener('click', () => {
    const twin = state.spools.find((y) => y.id === Number(b.dataset.twin));
    formModal.close();
    amsAskOldSpool(s, `Statt ${stockSpoolTitle(s)}`, (action, loc) => amsWhileSlotHolds(u.id, x.slot, s.id, async () => {
      const done = await amsLoadSpool(u, x.slot, twin, action, loc);
      if (!done) return;
      undoChange(`Umgelegt: ${stockSpoolTitle(twin)} liegt jetzt in ${amsSlotName(u, x.slot)}`, done.undo);
      await renderAms();
      if (action === 'empty') await remainingAskReorder(s);
      spoolAskReel(twin.id);
    }));
  }));
  $$('#modal [data-m]').forEach((b) => b.addEventListener('click', lockedClick(() => {
    formModal.close();
    return amsSlotMenuAction(b.dataset.m, u, x, s);
  })));
}
/**
 * Content of the slot menu: spool with remainder, moving same kinds, actions.
 * @param {Spool} s
 * @param {Spool[]} twins same kind in other AMS slots
 * @param {object|null} weigh state of "Weigh with scale" (null = no button)
 * @returns {string} HTML
 */
function amsSlotMenuHtml(s, twins, weigh) {
  const r = stockRemainingInfo(s);
  return `<div class="info-box">${dot(s.color, '', s.color_hex)}
        <span class="grow"><b>${esc(stockSpoolTitle(s))}</b><br>${r ? `${stockRemainingBar(r)}<span class="rest-txt ${r.cls}">${fmtNum(r.g,
          0)} g · ${r.pct} %</span>` : '<span class="muted small">Restgewicht unbekannt</span>'}
        <br><span class="muted small">${fmtItemPrice(s.price)} · gekauft ${fmtDate(s.purchase_date)}${s.prev_location
          ? ` · vorher: ${esc(s.prev_location)}` : ''}</span></span></div>
      <div class="menu-list">
        ${twins.map((o) => `<button type="button" class="btn block primary" data-twin="${o.id}">${iconHtml('reuse')} Rolle aus ${esc(o.location
          || 'anderem Fach')} hierher umlegen</button>`).join('')}
        <button type="button" class="btn block" data-m="swap">${iconHtml('compare')} Rolle wechseln</button>
        <button type="button" class="btn block" data-m="rest">${iconHtml('balance')} Restgewicht anpassen</button>
        ${scaleRemainingButtonHtml(weigh)}
        <button type="button" class="btn block" data-m="out">${iconHtml('eject')} Herausnehmen</button>
        <button type="button" class="btn block" data-m="edit">✎ Rolle bearbeiten</button>
      </div>${twins.length
        ? `<p class="muted small" data-css="margin:8px 0 0">Die gleiche Sorte steckt schon in einem anderen Fach. Legst du sie um, kommt die alte Rolle hier ins
          Lager oder gilt als verbraucht, und die andere wandert in dieses Fach.</p>` : ''}`;
}
/**
 * Runs an action from the slot menu (swap, remainder, remove, edit).
 * @param {string} action swap, rest, weigh, out or edit
 * @param {AmsUnitWithSlots} u
 * @param {AmsSlot} x
 * @param {Spool} s
 * @returns {void}
 */
function amsSlotMenuAction(action, u, x, s) {
  if (action === 'swap') amsPickSpool(u, x.slot, s);
  if (action === 'rest') remainingEdit(s, renderAms);
  if (action === 'weigh') scaleRemainingStart(s, renderAms);
  if (action === 'out') amsAskOldSpool(s, 'Rolle herausnehmen', (oldAction, loc, next) => amsWhileSlotHolds(u.id, x.slot, s.id, async () => {
    const done = await undoable('POST', 'ams/unload', { unit_id: u.id, slot: x.slot, action: oldAction, location: loc });
    amsDoneToast(oldAction === 'empty' ? 'Als verbraucht markiert' : `Zurück: ${loc || 'ohne Lagerort'}`, oldAction === 'empty' ? done.undo : null);
    await renderAms();
    if (next) amsPickSpool(u, x.slot, null);
    else if (oldAction === 'empty') remainingAskReorder(s);
  }), true);
  if (action === 'edit') formEditRecord('spools', s, renderAms);
}

/**
 * Is the scale's "stock weighing" (level 2) on? Then the dialog offers "Weigh?". Without scale feature or on errors: no.
 * @returns {Promise<boolean>}
 */
async function amsStockWeighOn() {
  if (!feat('scale')) return false;
  try { return !!(await api('GET', 'scale/rest')).stock; } catch { return false; /* scale unreachable: no "Weigh?" */ }
}
/**
 * Content of the "Where does the spool go?" dialog: storage place with suggestions, optionally "insert a new spool right away" and "Weigh?".
 * @param {Spool} s spool
 * @param {boolean} offerNext offer the checkbox "then insert a new spool right away"
 * @param {boolean} weigh offer the "Weigh?" checkbox (stock weighing of the scale is on)
 * @returns {string} HTML
 */
function amsAskOldHtml(s, offerNext, weigh) {
  const suggestion = locationsSuggestions(s.material, 'opened', !!s.refill, { probe: !!s.is_sample, kind: s.custom_kind });
  const preselect = locationsPreselect(suggestion, s.prev_location || '');
  /** A checkbox in the dialog. @param {string} name field name @param {boolean} on pre-checked @param {string} text label @returns {string} HTML */
  const check = (name, on, text) => `<label class="check" data-css="margin-top:10px"><input type="checkbox" name="${name}"${on ? ' checked' : ''}> ${text}</label>`;
  return `<div class="info-box">${dot(s.color, '', s.color_hex)}<span class="grow"><b>${esc(stockSpoolTitle(s))}</b></span></div>
      <p data-css="margin:0 0 10px">Wohin kommt die Rolle?</p>
      <label class="field">Lagerort${locPickWrap(`<select name="loc" data-place-target="ams">${locationOptions(preselect)}</select>`)}</label>
      ${locationsSuggestionHtml(suggestion, 'ams', preselect)}
      ${offerNext ? check('next', true, 'Danach gleich eine neue Rolle in dieses Fach legen') : ''}
      ${weigh ? check('weigh', false, 'Wiegen: Die Waage wartet auf diese Rolle und trägt das Gewicht ein') : ''}
      <div class="btn-row" data-css="margin-top:12px">
        <button type="button" class="btn danger" data-old="empty">Ist verbraucht</button>
      </div>`;
}
/**
 * Tells the app that the scale is now waiting for this spool (it records the weight as soon as the spool is placed on it).
 * @param {Spool} s spool
 * @param {string|null} place storage place the spool goes to (the scale displays it)
 * @returns {Promise<void>}
 */
async function amsWaitForScale(s, place) {
  try {
    await api('POST', 'scale/wait', { spool_id: s.id, place: place });
    toast('Die Waage wartet auf die Rolle');
  } catch (e) { fail(e); }
}

/**
 * Asks where a spool goes (back to stock or used up).
 * @param {Spool} s spool
 * @param {string} title dialog title
 * @param {(action: 'stock'|'empty', location: string|null, next: boolean) => Promise<unknown>} done false = nothing was changed
 * @param {boolean} [offerNext] offer the checkbox "then insert a new spool right away"
 * @returns {Promise<void>}
 */
async function amsAskOldSpool(s, title, done, offerNext = false) {
  const weigh = await amsStockWeighOn();
  formOpenModal({ title,
    body: amsAskOldHtml(s, offerNext, weigh),
    submitLabel: 'Zurück ins Lager', cancelLabel: 'Abbrechen',
    /** Put the spool back into stock; with the "Weigh?" checkbox the scale then waits for it. @param {Record<string, string>} d form values @returns {Promise<void>} */
    async onSubmit(d) {
      if (await done('stock', d.loc || null, d.next === 'on') === false) return;
      if (d.weigh === 'on') await amsWaitForScale(s, d.loc || null);
    },
  });
  locationsWireSuggestion($('#modal'));
  $('#modal [data-old]').addEventListener('click', lockedClick(async () => {
    const nextBox = inputEl('#modal input[name=next]');
    const next = !!(nextBox && nextBox.checked);
    try {
      formModal.close();
      await done('empty', null, next);
    } catch (e) { fail(e); }
  }));
}

/** Printer queries already shown in this session (key slot|kind|spool) – whoever chooses "Later" is not asked constantly */
const amsOpenAsked = new Set();
/** The question named in the address (?ask=…), used once. @returns {string|null} */
function amsOpenLinked() {
  const [page, query] = location.hash.split('?'), params = new URLSearchParams(query || ''), key = params.get('ask');
  if (!key) return null;
  params.delete('ask');
  const rest = params.toString();
  history.replaceState(null, '', rest ? `${page}?${rest}` : page);
  return key;
}
/** A follow-up question had to wait for the tour or the setup wizard. */
let amsOpenHeld = false;
/** Does the guided tour or the setup wizard have the screen? Then note that a question waits. @returns {boolean} */
function amsOpenHoldBack() {
  const busy = 'touring' in document.documentElement.dataset || sessionStorage.getItem('setupWizard') === '1';
  if (busy) amsOpenHeld = true;
  return busy;
}
/** Tour or setup wizard is over: ask what had to wait, after a window that is still open. @returns {void} */
function amsOpenResume() {
  if (!amsOpenHeld) return;
  amsOpenHeld = false;
  amsOpenAfterClose(() => route());
}
window.addEventListener('screenfree', amsOpenResume); // tour.js, setup.js
/**
 * Asks the server for follow-up questions about the assignment (spool removed per printer / foreign spool in slot) and shows the first one not yet shown.
 * Nothing of this is assigned without an answer (feature "ams_import"; if it is off, nothing comes).
 * @param {function(): (void|Promise<void>)} again redraws the page
 * @returns {Promise<void>}
 */
async function amsOpenCheck(again) {
  if (viewerOnly() || formModal.open || amsOpenHoldBack()) return;
  let list = [];
  try { list = await api('GET', 'printer/ams-open'); } catch { return; } // printer/feature not there: no follow-up question
  /** Mark of one question. @param {any} o */
  const mark = (o) => `${o.key}|${o.kind}|${o.spool ? o.spool.id : o.type}`;
  const asked = amsOpenLinked(); // a link to one question shows it again, even after „Später“
  const next = list.find((o) => o.key === asked) || list.find((o) => !amsOpenAsked.has(mark(o)));
  if (!next || formModal.open || amsOpenHoldBack()) return; // the tour may have started while the server answered
  amsOpenAsked.add(mark(next));
  if (legacyValue('amsAdoptKind', next.kind) === 'out') amsOpenOut(next, again); else amsOpenNew(next, again);
}
/**
 * Send the answer to the server and redraw the page.
 * @param {object} body key, action, location or spool_id
 * @param {string} message notice after saving
 * @param {function(): (void|Promise<void>)} again redraws the page
 * @param {boolean} [askReel] ask for the empty reel of a refill (not when the spool window already did)
 * @param {Spool|null} [used] spool of the slot that the answer may use up
 * @returns {Promise<void>}
 */
async function amsOpenAnswer(body, message, again, askReel = true, used = null) {
  try {
    const done = await amsPostAsking('printer/ams-open', { ...body, _undo: true });
    if (!done) return;
    amsDoneToast(message, used && body.action === 'empty' ? done.undo : null);
    await again();
    if (body.spool_id && askReel) spoolAskReel(body.spool_id);
    amsOpenAfterClose(again);
  } catch (e) { fail(e); }
}
/**
 * After an answer, show the next follow-up question right away. The answer window is often still open (it closes only after
 * saving); amsOpenCheck then skips everything. So ask after closing, not only at the next page load.
 * @param {function(): (void|Promise<void>)} again redraws the page
 * @returns {void}
 */
function amsOpenAfterClose(again) {
  if (!formModal.open) { amsOpenCheck(again); return; }
  formAfterClose(() => setTimeout(() => amsOpenCheck(again), 0));
}
/**
 * Second step of "Spool removed?": where does the removed spool go (storage place, dryer or empty).
 * @param {{ key: string, where: string, spool: Spool }} o follow-up question
 * @param {function(): (void|Promise<void>)} again redraws the page
 * @returns {void}
 */
function amsOpenWhereTo(o, again) {
  amsAskOldSpool(o.spool, `Wohin kommt die Rolle aus ${o.where}?`, (action, loc) => amsOpenAnswer({ key: o.key, action, location: loc },
    action === 'empty' ? 'Rolle als verbraucht eingetragen' : 'Rolle ins Lager gelegt', again, true, o.spool));
}
/**
 * "Spool removed?": the printer reports the slot empty, the app still has a spool in it. Shows manufacturer, material, colour, remainder and slot;
 * then: still in / removed (→ where to: storage place, dryer or empty).
 * @param {{ key: string, where: string, spool: Spool }} o follow-up question
 * @param {function(): (void|Promise<void>)} again redraws the page
 * @returns {void}
 */
function amsOpenOut(o, again) {
  const s = o.spool;
  const rest = s.remaining_g != null ? `${Math.round(s.remaining_g)} g` : 'unbekannt';
  formOpenModal({ title: 'Rolle ' + terms('aus der Mehrfarb-Einheit') + ' genommen?',
    body: `<div class="info-box">${dot(s.color, '', s.color_hex)}<span class="grow"><b>${esc([s.manufacturer, s.material, s.color].filter(Boolean).join(' '))}</b><br>
      <span class="muted">Rest ${esc(rest)} · ${esc(o.where)}</span></span></div>
      <p data-css="margin:10px 0 0">Der Drucker meldet dieses Fach leer, die App führt die Rolle noch dort. Hast du sie herausgenommen?</p>
      <div class="btn-row" data-css="margin-top:12px"><button type="button" class="btn" id="out-stays">Nein, sie steckt noch drin</button></div>`,
    submitLabel: 'Ja, herausgenommen', cancelLabel: 'Später',
    /** „Ja, herausgenommen“: only afterwards ask where the spool goes. */
    onSubmit() { setTimeout(() => amsOpenWhereTo(o, again), 0); } }); // new window only after closing
  $('#out-stays').addEventListener('click', lockedClick(() => {
    formModal.close();
    return amsOpenAnswer({ key: o.key, action: 'stays' }, 'Rolle bleibt im Fach eingetragen', again);
  }));
}
// a new spool from a slot: usual weight, and from which fill level on it still counts as unused
const AMS_NEW_SPOOL_G = 1000;
const AMS_FULL_PERCENT = 95;
/**
 * Fields of a new spool as the printer describes the slot; the manufacturer is left to the user.
 * @param {AmsNewSlot} o follow-up question
 * @returns {object} preset for the spool window
 */
function amsNewSpoolPreset(o) {
  const used = o.remain != null && o.remain < AMS_FULL_PERCENT;
  return { manufacturer: '', material: o.name || o.type, color: o.color_name || '', color_hex: o.color || '', weight_g: AMS_NEW_SPOOL_G,
    status: used ? 'opened' : 'new', remaining_g: used ? Math.round(AMS_NEW_SPOOL_G * o.remain / 100) : '' };
}
/**
 * Spool window prefilled from the slot; once saved, the new spool goes into the slot.
 * @param {AmsNewSlot} o follow-up question
 * @param {function(): (void|Promise<void>)} again redraws the page
 * @returns {void}
 */
function amsOpenCreate(o, again) {
  formModal.close();
  // the spool window asks for the empty reel itself after saving, so the answer must not ask a second time
  setTimeout(() => formEditRecord('spools', amsNewSpoolPreset(o), (saved) => {
    if (saved) amsOpenAnswer({ key: o.key, action: 'assign', spool_id: saved.id }, 'Rolle angelegt und ins Fach gelegt', again, false);
  }), 0);
}
/**
 * Foreign spool without chip in the slot, empty in the app: suggestions to choose from or a new spool; nothing is assigned without an answer.
 * @param {AmsNewSlot} o follow-up question
 * @param {function(): (void|Promise<void>)} again redraws the page
 * @returns {void}
 */
function amsOpenNew(o, again) {
  const found = o.candidates.length > 0;
  /** "Do not adopt": the app remembers the answer and does not ask again for the same foreign spool. */
  const refuse = () => amsOpenAnswer({ key: o.key, action: 'nein' }, 'Die App ändert nichts', again);
  formOpenModal({ title: 'Rolle ' + terms('in der Mehrfarb-Einheit') + ' erkannt', body: amsOpenNewHtml(o),
    submitLabel: found ? 'Nicht übernehmen' : 'Rolle anlegen', cancelLabel: 'Später',
    /** Without a fitting spool the button opens the spool window, which replaces this one. */
    onSubmit() { if (found) return refuse(); amsOpenCreate(o, again); return false; } });
  // with spools to choose from no button stands out: picking one is the expected answer
  if (found) $('#modal button[type=submit]').classList.remove('primary');
  $('#ams-new-create')?.addEventListener('click', () => amsOpenCreate(o, again));
  $('#ams-new-refuse')?.addEventListener('click', lockedClick(() => { formModal.close(); return refuse(); }));
  $$('#modal [data-pick-spool]').forEach((b) => b.addEventListener('click', lockedClick(() => {
    formModal.close();
    return amsOpenAnswer({ key: o.key, action: 'assign', spool_id: Number(b.dataset.pickSpool) }, 'Rolle ins Fach gelegt', again);
  })));
}
/** Content of the question about a foreign spool. @param {AmsNewSlot} o @returns {string} HTML */
function amsOpenNewHtml(o) {
  const list = o.candidates.map((s) => `<button type="button" class="btn block" data-pick-spool="${s.id}" data-css="margin-bottom:6px">${dot(s.color, 'sm', s.color_hex)} ${esc(
    [s.manufacturer, s.material, s.color].filter(Boolean).join(' '))} · ${esc(pfSpoolWhere(s))}</button>`).join('');
  const other = list ? '<button type="button" class="btn" id="ams-new-create">Andere Rolle anlegen</button>'
    : '<button type="button" class="btn" id="ams-new-refuse">Nicht übernehmen</button>';
  return `<div class="info-box">${dot('', '', o.color)}<span class="grow"><b>${esc(lvTrayLabel(o.type, o.name))}</b><br>
      <span class="muted">${esc(o.where)} · ohne Chip, der Drucker kennt sie nicht</span></span></div>
      <p data-css="margin:10px 0">${list ? 'Ist das eine dieser Rollen aus dem Lager?' : 'Keine passende Rolle im Lager. Lege sie an, dann liegt sie gleich in diesem Fach.'}</p>
      ${list}<div class="btn-row" data-css="margin-top:12px">${other}</div>`;
}

const AMS_PICK_SPOOL_MAX_SHOWN = 80;
const AMS_SEARCH_FOCUS_DELAY_MS = 150; // focus only after the dialog has opened (otherwise the keyboard does not pop up)
const AMS_PICK_STATUS_ORDER = { opened: 0, new: 1 };
/** Buttons of the drawn hit list. @param {AmsUnitWithSlots} u @param {number} slot @param {Spool[]} candidates @param {Spool|null} current @returns {void} */
function amsPickListWire(u, slot, candidates, current) {
  amsStockEmptyWire();
  $$('#pick-list [data-pick]').forEach((b) => b.addEventListener('click', lockedClick(() =>
    amsPickSpoolChoose(u, slot, candidates.find((x) => x.id === Number(b.dataset.pick)), current))));
}
/**
 * Choose a spool for a slot; with `current` it swaps (old spool: stock or used up).
 * @param {AmsUnitWithSlots} u
 * @param {number} slot slot
 * @param {Spool|null} current previous spool (null = slot empty)
 * @returns {void}
 */
function amsPickSpool(u, slot, current) {
  const candidates = state.spools.filter((s) => s.status !== 'empty' && (!current || s.id !== current.id));
  // when swapping: same kind first (also from another AMS slot, e.g. AMS HT)
  const twinRank = (s) => (current && amsSameSortSp(s, current) ? 0 : 1);
  candidates.sort((a, b) => twinRank(a) - twinRank(b) || (a.ams_unit_id ? 1 : 0) - (b.ams_unit_id ? 1 : 0) || sortAZ(a.material, b.material) || sortAZ(a.color, b.color)
    || AMS_PICK_STATUS_ORDER[a.status] - AMS_PICK_STATUS_ORDER[b.status] || ((a.remaining_g ?? 1e9) - (b.remaining_g ?? 1e9)));
  formOpenModal({
    title: `Rolle für ${amsSlotName(u, slot)}`,
    body: `<input type="search" id="pick-q" placeholder="Suchen: Farbe, Material, Hersteller, Nummer …" data-css="margin-bottom:8px">
      <div class="card pick-list" id="pick-list"></div>`,
    submitLabel: 'Schließen', cancelLabel: 'Abbrechen', onSubmit() {},
  });
  const inStock = candidates.some((s) => !s.ams_unit_id);
  /** Draw the hit list of spools for the search term. */
  const draw = () => {
    const query = inputValue('#pick-q').trim().toLowerCase();
    const list = candidates.filter((s) => spoolPickHit(s, query)).slice(0, AMS_PICK_SPOOL_MAX_SHOWN);
    $('#pick-list').innerHTML = amsPickListHtml(list, current, inStock);
    amsPickListWire(u, slot, candidates, current);
  };
  $('#pick-q').addEventListener('input', draw);
  draw();
  setTimeout(() => $('#pick-q') && $('#pick-q').focus(), AMS_SEARCH_FOCUS_DELAY_MS);
}
/**
 * Content of the "Spool for …" hit list: the spools or, if nothing is free in stock, the hint "Spool must go into stock first".
 * @param {Spool[]} list hits
 * @param {Spool|null} current previous spool
 * @param {boolean} inStock is there a spool outside the AMS?
 * @returns {string} HTML
 */
function amsPickListHtml(list, current, inStock) {
  const items = list.map((s) => amsPickSpoolItemHtml(s, current)).join('');
  return (inStock ? '' : amsStockEmptyHtml()) + (items || (inStock ? '<div class="empty">Keine passende Rolle</div>' : ''));
}
/** Button "book in a spool" of the hint: closes the dialog and opens the stock. @returns {void} */
function amsStockEmptyWire() {
  const bookInButton = $('#pick-book-in');
  if (bookInButton) bookInButton.addEventListener('click', () => { formModal.close(); location.hash = '#stock'; });
}
/**
 * Hint "the spool has to go into stock first" with the button "book in a spool" (no stock exists to take a spool from).
 * @returns {string} HTML
 */
function amsStockEmptyHtml() {
  return `<div class="info-box" data-css="margin:8px"><div class="grow"><p data-css="margin:0 0 8px"><b>Die Rolle muss erst ins Lager.</b>
    Im Lager liegt keine freie Rolle, die du ins Fach legen könntest.</p>
    <button type="button" class="btn primary block" id="pick-book-in">Rolle einbuchen</button></div></div>`;
}
/**
 * Slot occupied → ask first where the previous spool goes; otherwise insert right away
 * @param {Spool|null} previous previous spool in the slot
 * @param {function(('stock'|'empty'|null), (string|null)): Promise<unknown>} load inserts the new spool
 * @returns {void}
 */
function amsLoadReplacingSpool(previous, load) {
  if (previous) amsAskOldSpool(previous, `Statt ${stockSpoolTitle(previous)}`, load);
  else load(null, null).catch(fail);
}
/**
 * Puts the chosen spool into the slot (beforehand a prompt for a large spool or for the previous spool).
 * @param {AmsUnitWithSlots} u
 * @param {number} slot slot
 * @param {Spool} s chosen spool
 * @param {Spool|null} current previous spool
 * @returns {void}
 */
function amsPickSpoolChoose(u, slot, s, current) {
  if (!amsBigSpoolOk(s, u, slot)) return;
  formModal.close();
  amsLoadReplacingSpool(current, (oldAction, oldLoc) => amsWhileSlotHolds(u.id, slot, current?.id ?? null, async () => {
    const done = await amsLoadSpool(u, slot, s, oldAction, oldLoc);
    if (!done) return;
    // unpacked by the load, or the old spool used up: both can be taken back
    amsDoneToast(`${stockSpoolTitle(s)} eingelegt`, s.sealed || (current && oldAction === 'empty') ? done.undo : null);
    await renderAms();
    if (oldAction === 'empty' && current) await remainingAskReorder(current);
    spoolAskReel(s.id);
  }));
}
/**
 * A spool in the "Spool for …" selection (same kind is highlighted).
 * @param {Spool} s
 * @param {Spool|null} current previous spool
 * @returns {string} HTML
 */
function amsPickSpoolItemHtml(s, current) {
  return `
      <button type="button" class="item pick" data-pick="${s.id}">${dot(s.color, 'sm', s.color_hex)}
        <span class="grow"><b>${esc(stockSpoolTitle(s))}</b><div class="line2">${current && amsSameSortSp(s, current) ? '<span class="pill new">gleiche Sorte</span> ' : ''}${pill(
          s.status, SPOOL_STATUS)} ${esc(pfSpoolWhere(s))}</div></span></button>`;
}

// From stock: put a spool into an AMS slot (printer → unit → slot). Occupied slot: old spool back to stock or used up.
/**
 * Put a spool into an AMS slot from stock: choose printer, unit and slot; an occupied slot returns its spool to stock or books it as used up.
 * @param {Spool} s spool
 * @param {{title?: string, cancel?: string, offered?: boolean}} [opt] offered: a question of the app after another step, not a tap on „ins AMS“
 * @returns {Promise<void>}
 */
async function amsPlaceIn(s, opt = {}) {
  let units, printers;
  try { [units, printers] = await Promise.all([api('GET', 'ams'), api('GET', 'printer/list')]); } catch (e) {
    fail(e);
    return;
  }
  units = units.filter((u) => !/extern/i.test(u.type || '') || u.slots > 0);
  if (!units.length && opt.offered) return; // the app asked by itself: without a unit there is nothing to offer, the notice before stays
  if (!units.length) { toast('Noch ' + terms('keine Mehrfarb-Einheiten') + ' angelegt' +
    byRole(' (Einstellungen › Drucker & ' + terms('Mehrfarb-Einheiten') + ')', '. Das macht ein Admin')); return; }
  printers = printersShown(printers);
  const mainId = (printers.find((p) => p.main) || printers[0] || {}).id;
  const groups = printers.length > 1
    ? printers.map((p) => ({ name: p.name, units: units.filter((u) => (u.printer_id ?? mainId) === p.id) })).filter((g) => g.units.length)
    : [{ name: '', units }];
  formOpenModal({ title: opt.title || terms('In die Mehrfarb-Einheit') + ' legen', body: amsPlaceInHtml(s, groups),
    submitLabel: 'Schließen', cancelLabel: opt.cancel || 'Abbrechen',
  onSubmit() {} });
  $$('#modal [data-pu]').forEach((b) => b.addEventListener('click', lockedClick(() =>
    amsPlaceInChoose(s, units.find((x) => x.id === Number(b.dataset.pu)), Number(b.dataset.ps)))));
}
/**
 * Put the spool into the chosen slot and redraw stock or AMS page.
 * @param {Spool} s
 * @param {AmsUnitWithSlots} u
 * @param {number} slot slot
 * @returns {void}
 */
function amsPlaceInChoose(s, u, slot) {
  const previous = (u.slot_list.find((x) => x.slot === slot) || {}).spool || null;
  if (!amsBigSpoolOk(s, u, slot)) return;
  formModal.close();
  amsLoadReplacingSpool(previous, (oldAction, oldLoc) => amsWhileSlotHolds(u.id, slot, previous?.id ?? null, async () => {
    const done = await amsLoadSpool(u, slot, s, oldAction, oldLoc);
    if (!done) return;
    amsDoneToast(`${stockSpoolTitle(s)} liegt jetzt in ${amsSlotName(u, slot)}`, s.sealed || (previous && oldAction === 'empty') ? done.undo : null);
    if (location.hash.startsWith('#stock')) await stockRefresh();
    else if (location.hash.startsWith('#ams')) await renderAms();
    if (oldAction === 'empty' && previous) await remainingAskReorder(previous);
    spoolAskReel(s.id);
  }));
}
/**
 * Button for a slot in the "Put into AMS" dialog (free, occupied or already this spool).
 * @param {Spool} s
 * @param {AmsUnitWithSlots} u
 * @param {AmsSlot} x
 * @returns {string} HTML
 */
function amsPlaceSlotButtonHtml(s, u, x) {
  const occupant = x.spool;
  const isThis = occupant && occupant.id === s.id;
  return `<button type="button" class="ams-place${occupant ? ' busy' : ''}${isThis ? ' me' : ''}" data-pu="${u.id}" data-ps="${x.slot}"${isThis ? ' disabled' : ''}>
      <b>${u.slots > 1 ? `Fach ${x.slot}` : 'Fach'}</b>${occupant ? `<span>${dot(occupant.color, 'sm', occupant.color_hex)} ${esc([occupant.material, occupant.color].filter(
        Boolean).join(' '))}</span>` : '<span class="muted">frei</span>'}</button>`;
}
/**
 * Content of the "Put into AMS" dialog: the spool, below it the slots per printer and unit.
 * @param {Spool} s
 * @param {{ name: string, units: AmsUnitWithSlots[] }[]} groups units per printer
 * @returns {string} HTML
 */
function amsPlaceInHtml(s, groups) {
  return `<div class="info-box">${dot(s.color, '', s.color_hex)}<span class="grow"><b>${esc(stockSpoolTitle(s))}</b>${s.ams_unit_id
    ? '<br><span class="muted small">steckt schon ' + terms('in einer Mehrfarb-Einheit') + ', die App steckt sie um</span>' : ''}${amsIsBigSpool(s) ? `<br><span class="small
    warn-txt">${fmtNum(s.weight_g / 1000,
      1)}-kg-Rolle, passt nicht in ein Fach. Wähle am besten „Externe Spule“ bzw. „Spule am Drucker“.</span>` : ''}</span></div>
      <p class="muted small" data-css="margin:0 0 8px">Fach antippen. Ist es belegt, fragt die App, wohin die alte Rolle kommt.</p>
      ${groups.map((g) => `${g.name ? `<div class="section-title" data-css="margin-top:6px"><span>${iconHtml('printer')} ${esc(g.name)}</span></div>` : ''}
        ${g.units.map((u) => `<div class="small" data-css="margin:6px 0 4px"><b>${esc(u.name)}</b>${u.type && u.type !== u.name ? ` <span class="muted">${esc(
          u.type)}</span>` : ''}</div>
          <div class="ams-place-grid">${u.slot_list.map((x) => amsPlaceSlotButtonHtml(s, u, x)).join('')}</div>`).join('')}`).join('')}`;
}
