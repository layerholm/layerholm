'use strict';
/* Layerholm – workshop tablet (page #tablet): large tiles for a tablet permanently mounted at the printers. */
// Prefix: tablet – global names in this file are called tablet… or TABLET_… (checked by tools/global-names.mjs)

/* ================= Workshop tablet ================= */
let tabletTimer = null, tabletWake = null, tabletCam = false, tabletCamStart = 0;
/** Camera image per printer: local image address (blob:), time of the last request, whether one is running (go easy on the H2C camera)
 *  @type {Map<number, { src: string, at: number, running: boolean }>} */
const tabletCamFrames = new Map();
// ID of the most recently started draw (renderTablet): only that one may start its timer – whoever switches tabs quickly
// would otherwise leave timers of older calls that start after their await and never end
let tabletRun = 0;
/**
 * Start the tablet timer – only for the most recently started call; an older timer is ended first.
 * @param {number} run ID from renderTablet
 * @param {() => void} tick
 * @param {number} ms
 * @returns {void}
 */
function tabletStartTimer(run, tick, ms) {
  if (run !== tabletRun) return; // meanwhile another tab or the page was left
  clearInterval(tabletTimer);
  tabletTimer = setInterval(tick, ms);
}
/** Leave the tablet view: stop the timer, remove the marker, release the wake lock. @returns {void} */
function tabletLeave() {
  tabletRun++; // drawings still running start no timer anymore
  clearInterval(tabletTimer); tabletTimer = null;
  delete document.documentElement.dataset.tablet;
  if (tabletWake) { tabletWake.release().catch(() => { /* already released by the browser */ }); tabletWake = null; }
}
window.addEventListener('hashchange', () => { if (!location.hash.startsWith('#tablet')) tabletLeave(); });
/** Keep the screen on: the browser releases the lock itself when the page is hidden → request it again on return @returns {Promise<void>} */
async function tabletWakeOn() {
  if (!('wakeLock' in navigator) || tabletWake || document.visibilityState !== 'visible') return;
  try {
    tabletWake = await navigator.wakeLock.request('screen');
    tabletWake.addEventListener('release', () => { tabletWake = null; });
  } catch { /* screen may turn off */ }
}
document.addEventListener('visibilitychange', () => { if (document.documentElement.dataset.tablet) tabletWakeOn(); });
// Tabs in the tablet: you always stay in the tablet; the normal app is only reachable via the whole-app button
// The compartments tab is only the placeholder: renderTablet substitutes AMS, CFS or compartments (termsCompartments)
const TABLET_TABS = [['printer', 'Drucker'], ['queue', 'Warteschlange', 'queue'], ['ams', 'Fächer']];
let tabletTab = 'printer';
const TABLET_REFRESH_MS = 10000;
const TABLET_CAM_FRAME_MS = 60000;       // fetch the camera image at most once per minute (the H2C camera is sensitive)
const TABLET_CAM_MAX_MS = 15 * 60000;    // camera switches itself off after 15 minutes
const TABLET_CAM_STATES = ['RUNNING', 'PAUSE']; // camera image only during a print
const TABLET_QUEUE_REFRESH_MS = 30000;
/**
 * Take the requested tab from the address; unavailable tabs fall back to the printers tab
 * @param {string[][]} tabs available tabs from TABLET_TABS
 * @param {URLSearchParams|undefined} qs
 * @returns {void}
 */
function tabletChooseTab(tabs, qs) {
  const wanted = qs && typeof qs.get === 'function' ? qs.get('t') : null;
  if (wanted && tabs.some(([key]) => key === wanted)) tabletTab = wanted;
  if (!tabs.some(([key]) => key === tabletTab)) tabletTab = 'printer';
}
/**
 * Header bar of the tablet with clock, tabs and buttons.
 * @param {string[][]} tabs available tabs
 * @returns {string} HTML
 */
function tabletHeaderHtml(tabs) {
  const tabButtons = tabs.map(([key, label]) => `<button type="button" role="tab" data-tt="${key}" class="${key === tabletTab ? 'on' : ''}">${label}</button>`).join('');
  const cameraButton = tabletTab === 'printer' ? `<button type="button" class="btn" id="tab-cam">${iconHtml('camera')} Kamera ${tabletCam ? 'aus' : 'an'}</button>` : '';
  const logoutButton = me ? `<button type="button" class="btn" id="tab-logout" title="Angemeldet als ${esc(me.name)}">${iconHtml('logout')} Abmelden</button>` : '';
  return `<div class="tab-top"><span class="tab-clock" id="tab-clock"></span>
      <div class="seg tab-tabs" role="tablist">${tabButtons}</div>
      <span class="btn-row">${routeOff('print') ? '' : '<a class="btn" href="#print">' + iconHtml('plus') + ' Druck erfassen</a>'}${
        cameraButton}<button type="button" class="btn" id="tab-full">Vollbild</button>
        <a class="btn" href="#stock" title="Werkstatt-Tablet verlassen">Ganze App</a>${logoutButton}</span></div>
    <div id="tab-body"><div class="empty">Lädt …</div></div>`;
}
/** Wire the buttons of the tablet header bar (fullscreen, camera, log out, tabs). @returns {void} */
function tabletWireHeader() {
  $('#tab-full').addEventListener('click', () => {
    const request = document.fullscreenElement ? document.exitFullscreen() : document.documentElement.requestFullscreen();
    request.catch(() => toast('Vollbild geht in diesem Browser nicht'));
  });
  $('#tab-cam')?.addEventListener('click', () => {
    tabletCam = !tabletCam;
    tabletCamStart = tabletCam ? Date.now() : 0;
    tabletCamClear();
    renderTablet();
  });
  $('#tab-logout')?.addEventListener('click', lockedClick(() => authLogout()));
  // Switch tabs without a page change (the address remembers the tab so a reload stays there)
  $$('[data-tt]', view).forEach((b) => b.addEventListener('click', () => {
    tabletTab = b.dataset.tt;
    history.replaceState(null, '', `#tablet?t=${tabletTab}`);
    renderTablet();
  }));
}
/** Show an error message instead of the tablet content. @param {HTMLElement} body @param {Error} e @returns {void} */
const tabletShowError = (body, e) => { body.innerHTML = `<div class="empty">Fehler: ${esc(e.message)}</div>`; };
/**
 * Queue: the same list as under printers › queue (send, tick off …), only drawn here in the tablet
 * @param {HTMLElement} body
 * @param {number} run ID from renderTablet
 * @returns {Promise<void>}
 */
async function tabletShowQueue(body, run) {
  tabletClock();
  await queueRender(body).catch((e) => tabletShowError(body, e));
  tabletStartTimer(run, () => {
    // do not redraw while a dialog is open (otherwise inputs underneath disappear)
    if (!document.hidden && document.contains(body) && !(formModal && formModal.open)) queueRender(body).catch(() => { /* next attempt on the next tick */ });
  }, TABLET_QUEUE_REFRESH_MS);
}
/**
 * Draw the printers or AMS tab and refresh it regularly.
 * @param {HTMLElement} body
 * @param {number} run ID from renderTablet
 * @returns {Promise<void>}
 */
async function tabletShowLive(body, run) {
  const draw = tabletTab === 'ams' ? () => tabletAms(body) : () => tabletPrinters(body);
  await draw().catch((e) => tabletShowError(body, e));
  // only refresh while the page is visible (tablet on standby, other tab → no requests)
  tabletStartTimer(run, () => {
    if (!document.getElementById('tab-body')) { tabletLeave(); return; }
    if (!document.hidden) draw().catch(() => { /* next attempt on the next tick */ });
  }, TABLET_REFRESH_MS);
}
/** Workshop tablet page (#tablet): fullscreen-capable overview for the workshop. @param {URLSearchParams} [qs] @returns {Promise<void>} */
async function renderTablet(qs) {
  const run = ++tabletRun;
  clearInterval(tabletTimer); // old timer gone immediately, not only after the awaits
  routerSetTitle('Werkstatt'); routerSetTopinfo('');
  document.documentElement.dataset.tablet = '1';
  const tabs = TABLET_TABS.filter(([, , feature]) => !feature || feat(feature)).map(([k, l, f]) => [k, k === 'ams' ? termsCompartments() : l, f]);
  tabletChooseTab(tabs, qs);
  view.innerHTML = tabletHeaderHtml(tabs);
  tabletClock(); // the time takes a row of its own on a phone: filled in later it would push the tabs down
  tabletWireHeader();
  await tabletWakeOn();
  if (run !== tabletRun) return; // redrawn or left while waiting
  const body = $('#tab-body');
  if (tabletTab === 'queue') await tabletShowQueue(body, run);
  else await tabletShowLive(body, run);
}
/** Update the time in the tablet header. @returns {void} */
const tabletClock = () => {
  const c = $('#tab-clock');
  if (c) c.textContent = new Date().toLocaleTimeString('de-DE', { hour: '2-digit', minute: '2-digit' });
};
/**
 * Printers: the same live view as on the printer page (drawing, progress, nozzles/bed/chamber, messages),
 * as tiles side by side and stacked. Tapping opens the printer large in a dialog over the tablet.
 * @param {HTMLElement} box
 * @returns {Promise<void>}
 */
async function tabletPrinters(box) {
  tabletClock();
  // without a printer list or plates: the tablet says so or shows tiles without plate selection instead of failing entirely
  const [found, plates, units] = await Promise.all([feat('printer_link') ? api('GET', 'printer/list').catch(() => null) : [], api('GET', 'plates').catch(() => []), // null: says so
    api('GET', 'ams').catch(() => [])]); // without them the drawing shows the estimate of the AMS
  const printers = printersReal(found), mainId = (printers.find((p) => p.main) || {}).id;
  // each printer's own units: the drawing shows the remainder of the app
  for (const p of printers) p.units = units.filter((u) => printers.length < 2 || (u.printer_id ?? mainId) === p.id);
  // a printer without a response simply shows no live data – the other tiles should still appear
  const lives = await Promise.all(printers.map((p) => api('GET', `printer/live?id=${p.id}`).catch(() => null))); // s. o.
  if (!document.contains(box)) return;
  await pointerFree();
  box.innerHTML = `<div class="tab-pgrid">${printers.map((p, i) => tabletPrinterTileHtml(p, lives[i], plates)).join('')
    || `<div class="card card-pad muted">${found ? 'Keine Drucker eingerichtet.' : 'Die Drucker konnten nicht geladen werden.'}</div>`}</div>`;
  pnoteWire(box, () => tabletPrinters(box));
  $$('[data-tpid]', box).forEach((el) => {
    /** Open the printer large. */
    const open = () => {
      const i = printers.findIndex((p) => p.id === Number(el.dataset.tpid));
      tabletOpenPrinter(printers[i], lives[i], plates);
    };
    el.addEventListener('click', (e) => { if (!/** @type {HTMLElement} */ (e.target).closest('button, a, select')) open(); });
  });
}
/** Discard remembered camera images (camera off or on again). @returns {void} */
function tabletCamClear() {
  for (const f of tabletCamFrames.values()) if (f.src) URL.revokeObjectURL(f.src);
  tabletCamFrames.clear();
}
/**
 * Camera image of a tile: only during a print, fetched at most once per minute (in between the same address, which the
 * browser takes from its cache), after 15 minutes the camera switches itself off.
 * @param {Printer & { connected?: boolean }} p
 * @param {PrinterLive|null} live
 * @returns {string} HTML or empty
 */
function tabletCamHtml(p, live) {
  if (!tabletCam) return '';
  if (Date.now() - tabletCamStart > TABLET_CAM_MAX_MS) {
    tabletCam = false; tabletCamClear();
    const button = document.getElementById('tab-cam'); if (button) button.innerHTML = `${iconHtml('camera')} Kamera an`;
    return '';
  }
  const state = live && /** @type {any} */ (live).printer ? /** @type {any} */ (live).printer.state : '';
  if (!p.connected || !TABLET_CAM_STATES.includes(state)) return '';
  let frame = tabletCamFrames.get(p.id);
  if (!frame) { frame = { src: '', at: 0, running: false }; tabletCamFrames.set(p.id, frame); }
  if (!frame.running && Date.now() - frame.at >= TABLET_CAM_FRAME_MS) tabletCamLoad(p.id, frame);
  // The image is available as a blob: – redrawing every 10 s does not fetch it from the printer again
  return frame.src ? `<img class="tab-cam" alt="Kamera ${esc(p.name)}" src="${frame.src}">` : '';
}
/**
 * Fetch a printer's camera image (at most one request per printer at a time); appears on the next draw.
 * @param {number} pid printer
 * @param {{ src: string, at: number, running: boolean }} frame state of this printer
 * @returns {Promise<void>}
 */
async function tabletCamLoad(pid, frame) {
  frame.running = true; frame.at = Date.now();
  try {
    const r = await fetch(`/api/printer/snapshot?id=${pid}&t=${Date.now()}`);
    if (!r.ok) return; // camera currently unreachable: try again next minute (tile keeps the old image)
    const url = URL.createObjectURL(await r.blob());
    if (frame.src) URL.revokeObjectURL(frame.src);
    frame.src = url;
  } catch { /* offline or similar – try again next minute */ } finally { frame.running = false; }
}
/**
 * Tile of a printer: live view or short info, plus defect hint and camera image.
 * @param {Printer & { connected?: boolean, silent?: boolean, defect?: boolean, locked?: PlockInfo|null, units?: AmsUnitWithSlots[], memo?: PnoteMemo|null }} p
 * @param {PrinterLive|null} live
 * @param {BuildPlate[]} plates build plates
 * @returns {string} HTML
 */
function tabletPrinterTileHtml(p, live, plates) {
  const liveHtml = live && live.enabled ? printerHtml(live, plates, { compact: true, units: p.units }) : '';
  const defectNotice = p.defect ? '<div class="notice warn" data-css="margin:0 0 6px;cursor:default">🔴 Defekt gemeldet, siehe Reparaturen</div>' : '';
  const lockNotice = p.locked ? `<div class="notice warn" data-css="margin:0 0 6px;cursor:default">${plockBadgeHtml(p.locked)}</div>` : '';
  const link = p.silent ? 'keine Daten, Seriennummer prüfen' : p.connected ? 'verbunden' : 'nicht verbunden';
  const fallback = `<div class="card card-pad"><b>${esc(p.name)}</b><div class="muted small">${link}</div></div>`;
  // timestamp in the address so the browser does not take the camera image from its cache
  const camera = tabletCamHtml(p, live);
  return `<div class="tab-ptile" data-tpid="${p.id}" role="button" tabindex="0">${defectNotice}${lockNotice}${pnoteTileHtml(p, !!p.memo)}${liveHtml || fallback}
      ${p.memo ? '' : pnoteMemoHtml(p.id, null, { edit: true })}${psenseBoxHtml(p.id)}${camera}</div>`;
}
/**
 * Show the printer large in a dialog over the tablet.
 * @param {Printer & { units?: AmsUnitWithSlots[] }} printer
 * @param {PrinterLive|null} live
 * @param {BuildPlate[]} plates build plates
 * @returns {void}
 */
function tabletOpenPrinter(printer, live, plates) {
  const liveHtml = live && live.enabled ? printerHtml(live, plates, { compact: true, units: printer.units }) : '<div class="muted">Keine Live-Daten.</div>';
  const body = `<div class="tab-big-live">${liveHtml}${psenseBoxHtml(printer.id)}</div>`;
  formOpenModal({ title: printer.name, submitLabel: 'Schließen', cancelLabel: 'Zurück', onSubmit() {}, body });
}
/** AMS: slots with color, material and remainder @param {HTMLElement} box @returns {Promise<void>} */
async function tabletAms(box) {
  tabletClock();
  const spools = await api('GET', 'spools?ams=1').catch(() => null); // without a response: says so, the next tick tries again
  const inAms = (spools || []).filter((s) => s.ams_unit_id && s.status !== 'empty');
  const units = (state.amsUnits || []).filter((u) => inAms.some((s) => s.ams_unit_id === u.id));
  if (!document.contains(box)) return;
  await pointerFree();
  box.innerHTML = units.length ? `<div class="tab-grid">${units.map((u) => tabletAmsUnitHtml(u, inAms)).join('')}</div>`
    : `<div class="empty">${spools ? `Keine Rollen ${terms('in einer Mehrfarb-Einheit')} eingetragen.` : 'Die Rollen konnten nicht geladen werden.'}</div>`;
}
/**
 * One slot: color, material and remainder of the spool.
 * @param {Spool} s
 * @returns {string} HTML
 */
const tabletSlotHtml = (s) => `<span class="tab-slot"><i data-css="background:${cssCol(s.color_hex || '#999')}"></i>${esc(s.material)} ${esc(s.color
  || '')}<small>${s.remaining_g != null ? ` ${fmtNum(s.remaining_g)} g` : ''}</small></span>`;
/**
 * Card of an AMS unit with its spools, sorted by slot.
 * @param {AmsUnit} unit
 * @param {Spool[]} spoolsInAms spools in any AMS
 * @returns {string} HTML
 */
function tabletAmsUnitHtml(unit, spoolsInAms) {
  const slots = spoolsInAms.filter((s) => s.ams_unit_id === unit.id).sort((a, b) => (a.ams_slot || 0) - (b.ams_slot || 0));
  return `<div class="card card-pad"><b>${esc(unit.name)}</b><div class="tab-slots">${slots.map(tabletSlotHtml).join('')}</div></div>`;
}
ROUTES.tablet = renderTablet;
