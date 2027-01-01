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
/** Up to this many printers each tile is the full live view; above it the tiles are compact and a tap shows the full one */
const TABLET_FULL_UP_TO = 5;
const TABLET_S_PER_MINUTE = 60;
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
    <div id="tab-body"><div class="empty">Lädt …</div></div>${sourceFootHtml()}`;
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
/** One printer for the person at it (operator.js), refreshed like the other tabs. @param {HTMLElement} body @param {number} run @param {number} pid */
async function tabletShowOperator(body, run, pid) {
  tabletClock();
  const again = await operatorShow(body, pid);
  tabletStartTimer(run, () => {
    tabletClock();
    if (!document.hidden && document.contains(body)) again();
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
  const body = $('#tab-body'), operated = Number(qs?.get('p'));
  if (operated && operatorOn()) await tabletShowOperator(body, run, operated);
  else if (tabletTab === 'queue') await tabletShowQueue(body, run);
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
  for (const p of printers) p.units = units.filter((u) => printers.length < 2 || (u.printer_id ?? mainId) === p.id);
  const lives = await Promise.all(printers.map((p) => api('GET', `printer/live?id=${p.id}`).catch(() => null))); // no response: tile without live data
  if (!document.contains(box)) return;
  await pointerFree();
  const compact = printers.length > TABLET_FULL_UP_TO;
  const tiles = compact ? tabletMiniTilesHtml(printers, lives) : printers.map((p, i) => tabletPrinterTileHtml(p, lives[i], plates)).join('');
  const empty = found ? 'Keine Drucker eingerichtet.' : 'Die Drucker konnten nicht geladen werden.';
  box.innerHTML = `<div class="tab-pgrid${compact ? ' tab-mini-grid' : ''}">${tiles || `<div class="card card-pad muted">${empty}</div>`}</div>`;
  pnoteWire(box, () => tabletPrinters(box));
  $$('[data-tpid]', box).forEach((el) => {
    /** Open the printer large. */
    const open = () => {
      const i = printers.findIndex((p) => p.id === Number(el.dataset.tpid));
      if (compact) tabletOpenFull(printers[i], lives[i], plates, () => tabletPrinters(box));
      else tabletOpenPrinter(printers[i], lives[i], plates);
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
 * @param {Printer & { connected?: boolean, ready?: boolean, silent?: boolean, defect?: boolean, locked?: PlockInfo|null, units?: AmsUnitWithSlots[], memo?: PnoteMemo|null }} p
 * @param {PrinterLive|null} live
 * @param {BuildPlate[]} plates build plates
 * @returns {string} HTML
 */
function tabletPrinterTileHtml(p, live, plates) {
  return `<div class="tab-ptile card card-pad" data-tpid="${p.id}" role="button" tabindex="0">${tabletPrinterFullHtml(p, live, plates)}</div>`;
}
/**
 * Everything of one printer, as the large tile and the window of a compact tile show it.
 * @param {Parameters<typeof tabletPrinterTileHtml>[0]} p
 * @param {PrinterLive|null} live
 * @param {BuildPlate[]} plates build plates
 * @returns {string} HTML
 */
function tabletPrinterFullHtml(p, live, plates) {
  const liveHtml = live && live.enabled ? printerHtml(live, plates, { compact: true, units: p.units }) : '';
  const defectNotice = p.defect ? '<div class="notice warn" data-css="margin:0 0 6px;cursor:default">🔴 Defekt gemeldet, siehe Reparaturen</div>' : '';
  const lockNotice = p.locked ? `<div class="notice warn" data-css="margin:0 0 6px;cursor:default">${plockBadgeHtml(p.locked)}</div>` : '';
  const fallback = `<div class="card card-pad"><b>${esc(p.name)}</b><div class="muted small">${tabletLinkText(p)}</div></div>`;
  // timestamp in the address so the browser does not take the camera image from its cache
  const camera = tabletCamHtml(p, live);
  return `${defectNotice}${lockNotice}${pnoteTileHtml(p, !!p.memo)}${liveHtml || fallback}
      ${p.memo ? '' : pnoteMemoHtml(p.id, null, { edit: true })}${psenseBoxHtml(p.id)}${camera}${operatorLinkHtml(p, p.memo ? '8px' : '0')}`;
}
/** Is the printer reachable, in words. @param {{ ready?: boolean, connected?: boolean, silent?: boolean }} p @returns {string} */
const tabletLinkText = (p) => `${printerLinkWord(p) || 'verbunden'}${p.ready !== false && p.silent ? ', Seriennummer prüfen' : ''}`;
/**
 * What is wrong with a printer, in a few words ([] = nothing).
 * @param {Parameters<typeof tabletPrinterTileHtml>[0]} p
 * @param {any} live
 * @returns {string[]}
 */
function tabletTroubles(p, live) {
  const state = live?.print?.state;
  const all = live && (live.hms_info?.length ? live.hms_info : (live.hms || []).map((/** @type {string} */ code) => ({ code })));
  const messages = all?.length ? printerHmsVisible(live, all).filter((h) => !PRINTER_HMS_INFO.test(h.code)).length : 0;
  return [p.defect ? 'Defekt gemeldet' : '', p.locked ? 'Gesperrt' : '', p.ready !== false && (p.silent || !p.connected) ? tabletLinkText(p) : '',
    state === 'PAUSE' ? 'Pausiert' : '', state === 'FAILED' ? 'Abgebrochen' : '', messages ? `${messages} ${plural(messages, 'Meldung', 'Meldungen')}` : ''].filter(Boolean);
}
/**
 * Compact tile: name, state, progress, time left, what is wrong; a camera image if switched on.
 * @param {Parameters<typeof tabletPrinterTileHtml>[0] & { moved?: any, overdue?: any }} p
 * @param {any} live
 * @param {string[]} troubles
 * @returns {string} HTML
 */
function tabletMiniTileHtml(p, live, troubles) {
  const print = p.connected && !p.silent ? live?.print : null;
  const running = !!print && TABLET_CAM_STATES.includes(print.state);
  const percent = running && print.percent != null ? Number(print.percent) : null;
  // the state word stays away where the line of troubles already says it
  const word = p.ready === false ? tabletLinkText(p) : troubles.some((t) => t.toLowerCase() === print?.state_label) ? '' : print?.state_label;
  const state = [word, percent == null ? '' : `${percent} %`,
    running && print.remaining_min ? `noch ${pagesFmtDur(print.remaining_min * TABLET_S_PER_MINUTE)}` : ''].filter(Boolean).join(' · ');
  const bar = percent == null ? '' : `<div class="tab-bar"><span data-css="width:${percent}%"></span></div>`;
  const note = p.memo || p.moved || p.overdue?.length ? `<div class="small">${iconHtml('pencil')} Hinweis</div>` : '';
  return `<div class="tab-ptile card card-pad tab-mini${troubles.length ? ' tab-bad' : ''}" data-tpid="${p.id}" role="button" tabindex="0">
    <b>${esc(p.name)}</b>${troubles.length ? `<div class="small warn-txt">⚠ ${esc(troubles.join(' · '))}</div>` : ''}
    ${state ? `<div class="small">${esc(state)}</div>` : ''}${bar}${note}${tabletCamHtml(p, live)}</div>`;
}
/**
 * All compact tiles, printers with trouble first.
 * @param {Parameters<typeof tabletPrinterTileHtml>[0][]} printers
 * @param {(PrinterLive|null)[]} lives in the same order
 * @returns {string} HTML
 */
function tabletMiniTilesHtml(printers, lives) {
  const rows = printers.map((p, i) => ({ p, live: lives[i], troubles: tabletTroubles(p, lives[i]) }));
  return rows.sort((a, b) => Number(!!b.troubles.length) - Number(!!a.troubles.length)).map((r) => tabletMiniTileHtml(r.p, r.live, r.troubles)).join('');
}
/**
 * The window of a compact tile: everything the large tile shows.
 * @param {Parameters<typeof tabletPrinterTileHtml>[0]} p
 * @param {PrinterLive|null} live
 * @param {BuildPlate[]} plates
 * @param {() => any} again redraw of the tiles
 * @returns {void}
 */
function tabletOpenFull(p, live, plates, again) {
  tabletWindow(p.name, tabletPrinterFullHtml(p, live, plates));
  pnoteWire(formModal, () => { formModal.close(); return again(); });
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
  tabletWindow(printer.name, `${liveHtml}${psenseBoxHtml(printer.id)}`);
}
/** The window over the tablet for one printer. @param {string} title @param {string} html @returns {void} */
function tabletWindow(title, html) {
  formOpenModal({ title, submitLabel: 'Schließen', cancelLabel: 'Zurück', onSubmit() {}, body: `<div class="tab-big-live">${html}</div>` });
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
const tabletSlotHtml = (s) => `<span class="tab-slot"><i data-css="background:${colorFill(s.color_hex || '#999', s.more_colors)}"></i>${esc(s.material)} ${esc(s.color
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
