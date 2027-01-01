'use strict';
/* Layerholm – “Printer” area: live state (print status, K values, material comparison), printer view with
   control bar (pause/resume/cancel, temperatures), “Capture” tab (printerPrintStart: jobs from the printer,
   print files, upload), cost calculator and the tab navigation of the area.
   Provides: renderPrinter, renderCalculator, printerPrintStart, printerHtml, printerControlBarHtml, printerWireControlBar, printerPlatesForPrinter,
   printerStatusHtml, printerJobEventsHtml, printerNav, printerNavBadges, printerTab, printerIsPrintBusy, printerIsPrintRunning, printerMatFits …
   Depends on: basics.js, pages.js; at runtime ams-graphic.js (lvLiveAmsHtml, lvHead0, lvSvgSignature), ams.js (renderAms,
   amsCurPrinter), print-form.js (pfPrintForm), prints.js (printsRender), printer-drawings.js (printerType), gfx.js, feature-switches.js,
   queue.js (queueRender).
   Classic script: all top-level names are global (other scripts use them) – do not rename. */
// Prefix: printer – global names in this file are named printer… or PRINTER_… (checked by tools/global-names.mjs)

// ---------- Printer live (MQTT, read-only) ----------
/** Print states: busy (including paused) or actually printing right now */
const PRINTER_PRINT_BUSY_STATES = ['RUNNING', 'PAUSE', 'PREPARE'];
const PRINTER_PRINT_RUNNING_STATES = ['RUNNING', 'PREPARE'];
/**
 * Value intentionally like `p && …` (null/undefined/false), because it is passed on to printerType/gfxAmsArt that way
 * @param {LivePrintState|null|undefined} p
 * @returns {boolean|null|undefined}
 */
const printerIsPrintRunning = (p) => p && PRINTER_PRINT_RUNNING_STATES.includes(p.state);
/**
 * Is the printer busy (printing, preparing or paused)? Value as in printerIsPrintRunning.
 * @param {LivePrintState|null|undefined} p
 * @returns {boolean|null|undefined}
 */
const printerIsPrintBusy = (p) => p && PRINTER_PRINT_BUSY_STATES.includes(p.state);
/** Fallback when the printer reports no nozzles: one active nozzle without a loaded spool @param {PrinterLive} l @returns {LiveNozzle[]} */
const printerLvNozzles = (l) => (l.nozzles && l.nozzles.length ? l.nozzles : [{ id: 0, loaded: null, active: true }]);
const PRINTER_SECONDS_SHOWN_AS_SECONDS = 90;
/** Shown word of a connection status that has no error text (the status itself is English). */
const PRINTER_STATUS_SHOWN = { off: 'aus', error: 'fehler', rejected: 'abgelehnt' };

/**
 * Connection status of a printer as a colored dot with text (connected, connecting, off, error).
 * @param {PrinterLive} l live state of a printer (printer/live)
 * @returns {string} connection status as HTML
 */
function printerStatusHtml(l) {
  if (l.silent) return '<span class="warn-txt">● verbunden, aber keine Daten. Prüf die Seriennummer</span>';
  if (l.status === 'connected') return `<span class="good-txt">● verbunden</span>${printerLvLastMessageHtml(l.last_msg_at)}`;
  if (l.status === 'connecting') return '<span class="warn-txt">● verbinde …</span>';
  if (l.configured === false) return `<span class="muted">● nicht eingerichtet${l.error ? `. ${esc(errorText(l.error))}` : ''}</span>`;
  if (!l.enabled) return '<span class="muted">● aus</span>';
  return `<span class="bad-txt">● ${esc(errorText(l.error || PRINTER_STATUS_SHOWN[l.status] || l.status))}</span>`;
}
/**
 * Addition to the connection status: how long ago the printer's last message was.
 * @param {string|null|undefined} lastMsgAt ISO time of the last message
 * @returns {string} HTML
 */
function printerLvLastMessageHtml(lastMsgAt) {
  if (!lastMsgAt) return ' <span class="muted">· warte auf erste Meldung …</span>';
  // Phone and server clocks never run exactly in sync – never show negative seconds
  const agoSeconds = Math.max(0, Math.round((Date.now() - Date.parse(lastMsgAt)) / 1000));
  const agoText = agoSeconds < PRINTER_SECONDS_SHOWN_AS_SECONDS ? `${agoSeconds} s` : `${Math.round(agoSeconds / 60)} min`;
  return ` <span class="muted">· letzte Meldung vor ${agoText}</span>`;
}
// Does the app spool's material match the type the printer reports? (PETG HF ↔ PETG, PLA Wood ↔ PLA …)
/** Material name in uppercase only (for the fuzzy comparison). @param {string|null|undefined} s @returns {string} */
const printerMatKey = (s) => String(s || '').toUpperCase().replace(/[^A-Z]/g, '');
/** Comparison key for the type the printer reports; support material becomes “SUPPORT”. @param {string|null|undefined} s @returns {string} */
const printerTrayKey = (s) => (/^\s*SUPPORT|-S\b/i.test(String(s || '')) ? 'SUPPORT' : printerMatKey(s));
/**
 * Does the app spool's material match the type the printer reports in the slot? Without a value it counts as matching.
 * @param {string|null|undefined} appMat Material according to the app
 * @param {string|null|undefined} trayType type according to the printer
 * @returns {boolean}
 */
const printerMatFits = (appMat, trayType) => {
  const appKey = printerMatKey(appMat), printerKey = printerTrayKey(trayType);
  if (!printerKey || !appKey) return true;
  return appKey.includes(printerKey) || printerKey.includes(appKey) || (printerKey === 'SUPPORT' && /SUPPORT|PVA/.test(appKey));
};
// K value per spool from the calibration values (spool → variety → profile). In LAN mode Bambu only reports the number
// of the flow-dynamics profile, not the value – if a printer does report one (tray.k), it takes precedence.
const PRINTER_AMS_K_REFRESH_MS = 60000;
let printerAmsKValues = {}, printerAmsKValuesAt = 0;
/** Reloads the K values at most once per minute (only with the “calibration” feature). @returns {void} */
function printerRefreshAmsK() {
  if (!feat('calibration') || Date.now() - printerAmsKValuesAt < PRINTER_AMS_K_REFRESH_MS) return;
  printerAmsKValuesAt = Date.now();
  api('GET', 'calib/k').then((m) => { printerAmsKValues = m || {}; }).catch(() => {}); // without K values the graphic simply shows no K value
}
/**
 * K value of a slot as text (e.g. “K 0.020”, localized): the printer's value takes precedence over the spool's calibration value; otherwise empty.
 * @param {LiveTray|null} t Slot according to the printer
 * @param {Spool|null} s spool according to the app
 * @returns {string}
 */
const printerKTxtOf = (t, s) => {
  const k = t && t.k > 0 ? t.k : s ? printerAmsKValues[s.id] : null;
  return k ? `K ${fmtNum(k, 3)}` : '';
};

// ---------- Printer view: H2C from the front, plate in its color, moving print head, temperatures ----------
/**
 * Temperature as HTML “actual/target °C”, “–” when there is no value.
 * @param {{ cur: number|null, tgt?: number }|null|undefined} t cur null: only the target is known
 * @returns {string} HTML
 */
const printerTmpTxt = (t) => (t && (t.cur != null || t.tgt) ? `${t.cur == null ? '–' : Math.round(t.cur)}<small>${t.tgt ? `/${Math.round(t.tgt)}` : ''} °C</small>` : '–');
// Live control (feature “live_control”): buttons under the printer graphic; every command asks for confirmation
const PRINTER_CTRL = { pause: 'Pause', resume: 'Fortsetzen', stop: 'Abbrechen', nozzle: 'Düse', bed: 'Bett' };
const PRINTER_CTRL_ICON = { pause: 'pause', resume: 'play', stop: 'stop', nozzle: 'flame', bed: 'flame' };
const PRINTER_CTRL_CONFIRM = { pause: 'Druck pausieren?', resume: 'Druck fortsetzen? Vorher prüfen, dass nichts im Weg ist.',
  stop: 'Druck ABBRECHEN? Das lässt sich nicht rückgängig machen.' };
/** Print states in which a command can do something, and the states the app knows. Same table as lib/printers/print-control.js. */
const PRINTER_CTRL_STATES = { pause: ['RUNNING', 'PREPARE', 'SLICING'], resume: ['PAUSE'], stop: ['RUNNING', 'PREPARE', 'SLICING', 'PAUSE'] };
const PRINTER_CTRL_KNOWN = ['IDLE', 'PREPARE', 'SLICING', 'RUNNING', 'PAUSE', 'FINISH', 'FAILED'];
/** Can the command do anything now? Unknown state: yes. @param {string} action @param {PrinterLive|null} l @returns {boolean} */
function printerCtrlFits(action, l) {
  const states = PRINTER_CTRL_STATES[action], print = l && l.print;
  if (!states || !print || print.unsure || !PRINTER_CTRL_KNOWN.includes(print.state)) return true;
  return states.includes(print.state);
}
/** Printer connected and the command fits its state? @param {string} action @param {PrinterLive|null} l @returns {boolean} */
const printerCtrlUsable = (action, l) => !!l && l.status === 'connected' && printerCtrlFits(action, l);
/** Bring the control buttons up to date after new live data (not one whose command is on its way). @param {PrinterLive} l @returns {void} */
function printerControlSync(l) {
  for (const b of /** @type {HTMLButtonElement[]} */ ($$('[data-ctrl]'))) if (!b.dataset.sending) b.disabled = !printerCtrlUsable(b.dataset.ctrl, l);
}
// Time until the printer has carried out the command and the new view shows something
const PRINTER_CTRL_REFRESH_MS = 1500;
/**
 * Control bar under the printer graphic (feature “live_control”), only if the printer accepts commands.
 * @param {PrinterListItem|undefined} pr Printer (control = possible commands)
 * @param {PrinterLive|null} l
 * @returns {string} HTML
 */
function printerControlBarHtml(pr, l) {
  const caps = (pr && pr.control) || [];
  if (!caps.length || !feat('live_control') || viewerOnly()) return ''; // "Nur ansehen" sends no command
  const on = l && l.status === 'connected';
  return `<div class="card card-pad" data-css="margin-top:12px"><div class="small" data-css="margin-bottom:6px"><b>Steuerung</b> <span class="muted">· ${on
    ? 'jeder Befehl fragt vorher nach' : `Drucker ist ${printerLinkWord({ ready: l?.configured, connected: false })}`}</span></div>
    <p class="warn-txt small" data-css="margin:0 0 8px">⚠ Auf eigene Gefahr: Befehle gehen direkt an den Drucker. Nur nutzen, wenn du ihn siehst oder weißt,
      dass nichts im Weg ist. Für Schäden übernimmt Layerholm keine Haftung.</p>
    ${on ? '<p class="muted small" data-css="margin:0 0 8px">Grau heißt: Der Befehl passt gerade nicht zum Stand des Druckers.</p>' : ''}
    <div class="btn-row" data-css="flex-wrap:wrap">${caps.map((a) => `<button type="button" class="btn sm${a === 'stop' ? ' danger' : ''}" data-ctrl="${a}"${
      printerCtrlUsable(a, l) ? '' : ' disabled'}>${iconHtml(PRINTER_CTRL_ICON[a])} ${PRINTER_CTRL[a]}</button>`).join('')}</div></div>`;
}
/**
 * Wire up the printer control buttons (pause, resume, stop …).
 * @param {number} pid Printer ID
 * @param {Function} again redraws the page
 * @returns {void}
 */
function printerWireControlBar(pid, again) {
  $$('[data-ctrl]', view).forEach((b) => b.addEventListener('click', lockedClick(() => {
    const action = b.dataset.ctrl;
    /** Send the control command to the printer and refresh the display shortly after. */
    const send = async (value) => {
      b.dataset.sending = '1';
      try {
        await api('POST', 'printer/control', { id: pid, action, value, confirm: true }); // confirm: after the confirmation prompt (the server requires it)
        toast(`${PRINTER_CTRL[action]}: an den Drucker geschickt`);
        setTimeout(again,
        PRINTER_CTRL_REFRESH_MS); } catch (e) { fail(e); } finally { delete b.dataset.sending; }
    };
    if (action === 'nozzle' || action === 'bed') return printerAskHeatTarget(action, send);
    return confirm(`${PRINTER_CTRL_CONFIRM[action]}\n\nAuf eigene Gefahr: Der Befehl geht direkt an den Drucker.`) ? send() : undefined;
  })));
}
/**
 * Asks for the target temperature for nozzle or bed and sends it to the printer.
 * @param {'nozzle'|'bed'} action
 * @param {function(string): Promise<void>} send sends the command
 * @returns {void}
 */
function printerAskHeatTarget(action, send) {
  formOpenModal({
    title: action === 'nozzle' ? 'Düse heizen' : 'Bett heizen',
    body: `<label class="field full">Zieltemperatur (°C, 0 = aus)<input type="text" inputmode="numeric" name="t" placeholder="${action === 'nozzle'
      ? 'z. B. 220' : 'z. B. 60'}" required autocomplete="off"></label>
          <p class="muted small">Heize nur, wenn du am Drucker bist. Die App schaltet die Heizung nicht wieder ab.</p>`,
    submitLabel: 'Heizen',
    async onSubmit(d) { await send(d.t); },
  });
}

// Plates that belong to a printer: with several printers only the ones assigned to it – if none are (yet)
// assigned, those without assignment, so that nothing disappears. With only one printer all active plates.
/**
 * Active build plates for a printer: its own, otherwise those without a fixed printer (with only one printer all of them).
 * @param {object[]} plates
 * @param {number} [printerId]
 * @returns {object[]}
 */
function printerPlatesForPrinter(plates, printerId) {
  const active = plates.filter((plate) => !plate.retired);
  const printerCount = printersReal(state.printers).length; // printer/list returns only active printers
  if (!printerId || printerCount < 2) return active;
  const own = active.filter((plate) => plateShareFits(plate, printerId));
  return own.length ? own : active.filter((plate) => !plate.printer_id);
}
// “Open live image” button for printers whose camera only works as live video (Creality K2): ask the server at most every 5 minutes
const PRINTER_LIVE_LINK_MS = 5 * 60 * 1000;
const PRINTER_LIVE_LINK_RETRY_MS = 60 * 1000; // sooner again after an error
/** @type {Map<number, { at: number, url: string, running: boolean, failed: boolean }>} */
const printerLiveLinks = new Map();
/**
 * “Open live image” button from the remembered address.
 * @param {string} url Address of the live page on the printer, or empty
 * @returns {string} HTML or empty
 */
const printerLiveLinkButton = (url) => (url
  ? `<div class="btn-row" data-css="margin-top:8px"><a class="btn sm" href="${esc(url)}" target="_blank" rel="noopener noreferrer">${
    iconHtml('wall')} Live-Bild öffnen</a></div>` : '');
/**
 * Asks the server (at most every 5 minutes) whether this printer only sends its image as live video, and remembers the address.
 * The address is only provided for accounts allowed to see the printer address (server, as with camera test); otherwise it stays empty.
 * @param {number} pid printer ID
 * @param {{ at: number, url: string, running: boolean, failed: boolean }} entry remembered state
 * @returns {Promise<void>}
 */
async function printerLiveLinkLoad(pid, entry) {
  entry.running = true; entry.at = Date.now();
  try {
    const r = await api('GET', `printer/camera-live?id=${pid}`);
    entry.url = r && r.live_only && /^http:\/\/[^\s"'<>]+$/.test(r.live_url || '') ? r.live_url : '';
    entry.failed = false;
    // the response arrives after drawing: insert the button right away, not only at the next refresh of the page
    $$(`[data-live-link="${pid}"]`).forEach((el) => { el.innerHTML = printerLiveLinkButton(entry.url); });
  } catch { entry.failed = true; } finally { entry.running = false; }
}
/**
 * “Open live image” button (new tab) for tablet tile and printer page; empty if the printer delivers a still image, the address is not
 * visible to this account, or the server has not answered yet (appears at the next draw).
 * @param {number|undefined} pid Printer ID
 * @returns {string} HTML (space for the button), empty without printer
 */
function printerLiveLinkHtml(pid) {
  if (!pid) return '';
  let entry = printerLiveLinks.get(pid);
  if (!entry) { entry = { at: 0, url: '', running: false, failed: false }; printerLiveLinks.set(pid, entry); }
  if (!entry.running && Date.now() - entry.at >= (entry.failed ? PRINTER_LIVE_LINK_RETRY_MS : PRINTER_LIVE_LINK_MS)) printerLiveLinkLoad(pid, entry);
  return `<div data-live-link="${pid}">${printerLiveLinkButton(entry.url)}</div>`;
}
const PRINTER_PLATE_DEFAULT_COLOR = '#9aa0a6';
const PRINTER_OBJECT_MAX_H = 26; // height of the finished print object in the drawing
const PRINTER_GRILLE_SLOTS = 9;
/**
 * Printer view (front graphic, progress, temperatures, messages, plate choice).
 * @param {PrinterLive} l Live-Stand
 * @param {BuildPlate[]} plates all plates
 * @param {{compact?: boolean, units?: AmsUnitWithSlots[], overdue?: string[]}} [opt] compact: without plate selection (workshop tablet shows several printers
 *   side by side); overdue: titles of due maintenance of this printer (printer page)
 * @returns {string} HTML
 */
function printerHtml(l, plates, opt = {}) {
  if (l && opt.compact) l = { ...l, look_only: true };
  if (!l || !l.enabled || l.status !== 'connected') return lvLiveAmsHtml(l, []) + printerDueHtml(opt.overdue);
  const pv = { ...printerViewContext(l, plates), units: opt.units || [] };
  const useType = gfxOn();
  const drawing = useType ? printerTypeSvg(pv) : printerFrontSvg(pv), svg = opt.compact ? drawing : pcamInDrawing(drawing, l);
  const gfx = `<div class="lv-gfx" data-sig="${lvSvgSignature(svg)}">${svg}</div>`;
  if (opt.compact) return printerCompactHtml(pv, gfx);
  // pr-live: on PC drawing left, values right (style.css)
  return `<div class="card card-pad ams-live pr-live">${lvHead0(l)}${printerHeadProgressHtml(pv)}${printerDueHtml(opt.overdue)}${gfx}${pcamHtml(l)}${
    printerTilesHtml(pv)}${printerLiveLinkHtml(l.printer && l.printer.id)}${(l.hotend_questions || []).map(nozzlesQuestionHtml).join('')}${printerHmsHtml(l)}${
    printerAmsMiniHtml(l, pv.units)}${printerToolsHtml(pv)}</div>`;
}
/**
 * Everything for the printer view: matching plates, active nozzle, loaded slots, colors, progress.
 * @param {PrinterLive} l
 * @param {BuildPlate[]} allPlates all plates
 * @returns {PrinterView}
 */
function printerViewContext(l, allPlates) {
  const p = l.print;
  // with several printers: plates of this printer and those without assignment
  const pidNow = l.printer && l.printer.id;
  const plates = printerPlatesForPrinter(allPlates, pidNow);
  const plate = plates.find((x) => x.is_default && x.printer_id === pidNow) || plates.find((x) => plateShareHere(x, pidNow)) || null;
  const nozzles = printerLvNozzles(l);
  // loaded spool per nozzle (color/type) from the AMS data
  /** Loaded slot of a nozzle from the AMS data (or null). */
  const trayOf = (z) => {
    if (!z.loaded) return null;
    if (z.loaded.ext) return (l.ext || []).find((t) => !t.empty) || null;
    const a = l.ams.find((x) => x.id === z.loaded.ams);
    return a ? a.trays.find((t) => t.slot === z.loaded.slot) || null : null;
  };
  const activeZ = nozzles.find((z) => z.active) || nozzles[0];
  const activeTray = trayOf(activeZ);
  return { l, p, plates, plate, nozzles, trayOf, activeZ,
    printing: printerIsPrintRunning(p), two: nozzles.length > 1,
    plateCol: (plate && plate.color) || PRINTER_PLATE_DEFAULT_COLOR,
    objCol: (activeTray && activeTray.color) || PRINTER_PLATE_DEFAULT_COLOR,
    pct: p && p.percent != null ? Math.max(0, Math.min(100, p.percent)) : 0 };
}
/** Where the nozzle gets its filament (AMS slot, external spool, spool on the printer). @param {PrinterLive} l @param {LiveNozzle} z @returns {string} */
function printerAmsName(l, z) {
  if (!z.loaded) return '';
  if (z.loaded.ext) return l.iface && l.iface !== 'bambu' ? 'Spule am Drucker' : 'Extern';
  return `${(l.ams.find((x) => x.id === z.loaded.ams) || {}).name || termsMulticolorOfModel(l.printer && l.printer.model)} · Fach ${z.loaded.slot}`;
}
/**
 * Print head: two nozzles (left id 1, right id 0)
 * @param {PrinterView} pv
 * @returns {string} SVG
 */
function printerNozzleSvg(pv) {
  return pv.nozzles.map((z) => {
    const x = !pv.two ? 0 : z.id === 1 ? -9 : 9;
    const t = pv.trayOf(z);
    return `<rect x="${x - 4}" y="22" width="8" height="9" rx="1.5" class="pr-noz${z.active && pv.printing ? ' on' : ''}"/>
      <circle cx="${x}" cy="12" r="4.2" data-css="fill:${cssCol(t && t.color ? t.color : '#555')}" class="pr-nozdot"/>`;
  }).join('');
}
/**
 * simple drawing (without graphic view); kept in one piece so that the drawing can be read in context
 * @param {PrinterView} pv
 * @returns {string} SVG
 */
function printerFrontSvg(pv) {
  const { p, printing, pct } = pv;
  const objectH = PRINTER_OBJECT_MAX_H * pct / 100;
  return `<svg class="pr-svg" viewBox="0 0 360 300" role="img" aria-label="Drucker von vorn">
    <defs>
      <linearGradient id="pr-glass" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#fff" stop-opacity=".07"/>` +
        `<stop offset=".4" stop-color="#fff" stop-opacity="0"/><stop offset="1" stop-color="#fff" stop-opacity=".03"/></linearGradient>
      <linearGradient id="pr-body" x1="0" y1="0" x2="1" y2="0"><stop offset="0" stop-color="#3a3f45"/><stop offset=".5" stop-color="#2c3136"/>` +
        `<stop offset="1" stop-color="#3a3f45"/></linearGradient>
    </defs>
    <rect x="34" y="8" width="292" height="282" rx="12" fill="url(#pr-body)" stroke="#4b5157"/>
    <rect x="34" y="8" width="292" height="22" rx="12" class="pr-top"/>
    <rect x="52" y="13" width="34" height="12" rx="2" class="pr-screen"/>
    <text x="304" y="23" text-anchor="end" class="pr-brand">H2C</text>
    <rect x="52" y="38" width="256" height="206" rx="5" class="pr-cham"/>
    <!-- Bett mit Platte (leicht von oben gesehen) und wachsendem Druckobjekt -->
    ${printerFrontBedSvg(pv, printing || (p && p.state === 'FINISH'), objectH)}
    <!-- Portal und Druckkopf -->
    ${printerFrontHeadSvg(pv, printing)}
    <rect x="52" y="38" width="256" height="206" rx="5" fill="url(#pr-glass)"/>
    <rect x="34" y="252" width="292" height="38" rx="0" class="pr-base"/>
    <rect x="34" y="276" width="292" height="14" rx="12" class="pr-base"/>
    ${Array.from({ length: PRINTER_GRILLE_SLOTS }, (_, i) => `<rect x="${140 + i * 9}" y="262" width="4" height="16" rx="1.5" class="pr-grille"/>`).join('')}
  </svg>`;
}
/**
 * Bed with plate (seen slightly from above) and – while printing or when done – the growing object.
 * @param {PrinterView} pv
 * @param {boolean|null|undefined} showObject
 * @param {number} objectH  Height of the object in px
 * @returns {string} SVG
 */
function printerFrontBedSvg(pv, showObject, objectH) {
  return `<polygon points="98,200 262,200 282,212 78,212" data-css="fill:${cssCol(pv.plateCol)}"/>
    <polygon points="98,200 262,200 282,212 78,212" class="pr-plate-tex"/>
    <rect x="78" y="212" width="204" height="5" class="pr-bed-edge"/>
    <rect x="100" y="217" width="160" height="5" class="pr-bed-under"/>
    ${showObject ? `<rect x="166" y="${(206 - objectH).toFixed(1)}" width="28" height="${(objectH + 1).toFixed(1)}" rx="1.5" data-css="fill:${cssCol(
      pv.objCol)}" class="pr-obj"/>` : ''}`;
}
/**
 * Gantry and print head (moves back and forth while printing).
 * @param {PrinterView} pv
 * @param {boolean|null|undefined} printing
 * @returns {string} SVG
 */
function printerFrontHeadSvg(pv, printing) {
  return `<rect x="56" y="62" width="248" height="7" rx="2" class="pr-rail"/>
    <g class="pr-headwrap${printing ? ' move' : ''}">
      <g transform="translate(180 54)">
        <rect x="-21" y="-2" width="42" height="26" rx="5" class="pr-head"/>
        <rect x="-14" y="2" width="28" height="7" rx="2" class="pr-head-face"/>
        ${printerNozzleSvg(pv)}
      </g>
    </g>`;
}
/**
 * Graphic view: AMS slots (on the H3C the AMS 3H on top): color, fill level, currently printing?
 * @param {PrinterView} pv
 * @returns {string} SVG
 */
function printerTypeSvg(pv) {
  const { l, p, printing, activeZ } = pv;
  const actLoad = activeZ && activeZ.loaded;
  // H3C/P3C: draw only the large AMS on top (3H/3P) – additionally connected AMS units are on the AMS page
  const blocks = lvBlocksWithAppUnits(l, pv.units).filter((b) => !b.ext);
  const bigAms = blocks.find((a) => a.big);
  const amsTrays = (bigAms ? [bigAms] : blocks).flatMap((a) => a.trays.map((t) => ({ color: t.color || '#888', 
    paint: spoolPaint(t.color || '#888', printerSlotSpool(a, t)?.more_colors), empty: t.empty, pct: printerTrayPct(a, t),
    run: !!(printing && actLoad && !actLoad.ext && actLoad.ams === a.id && actLoad.slot === t.slot) })));
  return printerType({ model: l.printer && l.printer.model, plateCol: pv.plateCol, nozzles: pv.nozzles, trayOf: pv.trayOf, printing, paused: p && p.state === 'PAUSE', finished: p
    && p.state === 'FINISH', pct: pv.pct, colorLog: p && p.color_log, objCol: pv.objCol, amsTrays,
    tool: activeZ ? activeZ.id : 0, chamberTgt: l.chamber?.tgt });
}
/** Fill level of a drawn slot, as on the AMS page: the remainder of the app, the estimate of the AMS only where the app has none. @param {LiveAmsBlock} b @param {object} t */
function printerTrayPct(b, t) {
  const spool = b.appU?.slot_list.find((x) => x.slot === (b.ht ? 1 : t.slot))?.spool;
  const rest = spool ? stockRemainingInfo(spool) : null;
  return lvPrinterRest(t, spool, rest) ? t.remain : rest ? rest.pct : null;
}
/**
 * Progress of the print: file, state, bar, layer, remaining time.
 * @param {PrinterView} pv
 * @param {boolean} [time] false = the remaining time stands elsewhere (printer page)
 * @returns {string} HTML
 */
function printerProgressHtml(pv, time = true) {
  const { p, printing, pct } = pv;
  if (!p) return '';
  const left = time && p.remaining_min != null ? `noch ${pagesFmtDur(p.remaining_min * 60)}${printerEndText(p)}` : '';
  return `<div class="pr-prog">
      <div class="pr-prog-top"><b>${esc(p.title || p.file || 'Druck')}</b><span>${esc(p.state_label)}</span></div>
      ${printing || p.state === 'PAUSE' ? `<div class="pr-bar"><i data-css="width:${pct}%;background:${cssCol(pv.objCol)}"></i></div>
      <div class="pr-prog-sub"><span><b>${fmtPct(pct)}</b>${p.layer != null ? ` · Schicht ${p.layer}/${p.total_layers ?? '?'}` : ''}</span><span>${left}</span></div>` : ''}
    </div>`;
}
/**
 * Tile with a temperature (nozzle, bed, chamber).
 * @param {string} label Label (HTML)
 * @param {{ cur: number, tgt?: number }|null|undefined} t
 * @param {string} [extra=''] additional HTML
 * @returns {string} HTML
 */
const printerTile = (label, t, extra = '') => `<div class="pr-tile"><span class="muted small">${label}</span><b>${printerTmpTxt(t)}</b>${extra}</div>`;
/** The roll the app has where this nozzle takes its filament from. @param {PrinterView} pv @param {LiveNozzle} z */
function printerLoadedSpool(pv, z) {
  const at = z.loaded;
  if (!at) return null;
  const block = lvBlocksWithAppUnits(pv.l, pv.units || []).find((b) => (at.ext ? b.ext : !b.ext && b.id === at.ams));
  return block ? printerSlotSpool(block, /** @type {any} */ (at.ext ? block.trays[0] : at)) : null;
}
/**
 * Tile of a nozzle with temperature and loaded filament.
 * @param {PrinterView} pv
 * @param {LiveNozzle} z
 * @returns {string} HTML
 */
function printerNozzleTile(pv, z) {
  const t = pv.trayOf(z);
  const label = `${pv.two ? (z.id === 1 ? 'Düse links' : 'Düse rechts') : 'Düse'}${z.active && pv.printing ? ' <span class="good-txt">● druckt</span>' : ''}`;
  return printerTile(label, z.temp,
    `<span class="small">${t ? `<i class="pr-dot" data-css="background:${
    colorFill(t.color || '#888', printerLoadedSpool(pv, z)?.more_colors)}"></i>${esc(t.type)} <span class="muted">${esc(printerAmsName(pv.l,
      z))}</span>` : '<span class="muted">nichts geladen</span>'}</span>${printerHotendRowHtml(pv.l, z.hotend)}`);
}

/* ---------- Hotends and nozzle changer as reported by the printer (Bambu H2C, feature “hotend_detect”; server: lib/printers/bambu-nozzles.js) ---------- */
/** Short name of the nozzle material in the live view (material inferred from the type code, assumption) */
const PRINTER_HOTEND_MATERIAL = { Edelstahl: 'Edelstahl', 'gehärteter Stahl': 'gehärtet' };
/** Nozzle material and flow when creating – same notation as the other hotends (cf. lib/ai/ai-assignment.js) */
const PRINTER_HOTEND_NOZZLE_TYPE = { Edelstahl: 'Stainless Steel', 'gehärteter Stahl': 'Hardened Steel' };
const PRINTER_HOTEND_FLOW = { Standard: 'Standard Flow', 'High Flow': 'High Flow' };
/** Preset for “create as new hotend” per serial number (filled while drawing, read on click) */
const printerHotendNewData = new Map();
/**
 * Hotend as reported by the printer as short text, e.g. “0.4 mm · hardened · High Flow”; an unknown type code is shown raw.
 * @param {LiveHotend} h
 * @returns {string}
 */
function printerHotendText(h) {
  const d = h.diameter ? `${String(h.diameter).replace('.', ',')} mm` : '';
  const interpreted = [PRINTER_HOTEND_MATERIAL[h.material] || '', h.flow || ''].filter(Boolean);
  return [d, ...(interpreted.length ? interpreted : [h.type || ''])].filter(Boolean).join(' · ');
}
/**
 * Row in the nozzle tile: inserted hotend, runtime, recorded name or “create as new hotend”.
 * @param {PrinterLive} l
 * @param {LiveHotend|null|undefined} h
 * @returns {string} HTML (empty without details)
 */
function printerHotendRowHtml(l, h) {
  if (!h || !feat('hotend_detect')) return '';
  const runtimeNote = h.runtime_h != null ? ` · ${fmtNum(h.runtime_h, 0)} h` : '';
  const z = h.sn && l.known_hotends ? l.known_hotends[h.sn] : null;
  if (z && z.entered !== undefined) return printerHotendEnteredHtml(z);
  const known = z && z.id ? z.name : h.entered_name; // without a chip: what is entered at this place
  const name = known ? ` <span class="muted">· ${esc(known)}</span>` : '';
  const compartment = z && z.changer && z.compartment ? ` · aus Fach ${z.compartment}` : ''; // hotend on the head of the changer extruder
  return `<span class="small">${iconHtml('nozzle')} ${esc(printerHotendText(h))}${compartment}${runtimeNote}${name}</span>${printerHotendNewButton(l, h)}`;
}
/**
 * What someone entered by hand wins over the report: the entered hotend, and small what the printer still says.
 * @param {LiveHotendAssignment} z
 * @returns {string} HTML
 */
function printerHotendEnteredHtml(z) {
  const now = z.entered ? `${esc(nozzlesSpec(z.entered))} <span class="muted">· ${esc(z.entered.name)}</span>` : 'keine Düse eingetragen';
  return `<span class="small">${iconHtml('nozzle')} ${now}</span><span class="small muted">Dein Eintrag. Der Drucker meldet noch „${esc(z.name)}“.</span>`;
}
/**
 * Button “create as new hotend” for a reported but unregistered serial number – it is only created on click.
 * @param {PrinterLive} l
 * @param {LiveHotend} h
 * @param {string} [text] Label (short in the slot list)
 * @returns {string} HTML (empty if known, without serial number, feature “hotends” off, view-only or tablet)
 */
function printerHotendNewButton(l, h, text = 'Hotend zuordnen') {
  const z = h.sn && l.known_hotends ? l.known_hotends[h.sn] : null;
  if (!z || z.id || !feat('hotends') || viewerOnly() || l.look_only) return '';
  printerHotendNewData.set(h.sn, { name: 'Bambu Lab Hotend', manufacturer: 'BambuLab', size: h.diameter, nozzle_type: PRINTER_HOTEND_NOZZLE_TYPE[h.material] || '',
    flow: PRINTER_HOTEND_FLOW[h.flow] || '', serial: h.sn, status: 'installed', printer_id: l.printer ? l.printer.id : null, tool_slot: z.tool_slot, changer: z.changer,
    slot_compartment: z.compartment, notes: h.material || h.flow ? '' : `Typ laut Drucker: ${h.type || '?'}` });
  const heading = `Hotend aus deiner Liste zuordnen oder neu anlegen (Seriennummer ${esc(h.sn)})`;
  return `<button type="button" class="btn sm" data-hnew="${esc(h.sn)}" data-css="margin-top:4px" title="${heading}">${text}</button>`;
}
/**
 * One slot of the nozzle changer: occupied (diameter, material/flow), empty or “at the head”.
 * @param {LiveChangerSlot} f
 * @param {boolean} heads print heads of a tool changer instead of compartments
 * @returns {string} HTML
 */
function printerCompartmentHtml(f, heads) {
  if (!f.occupied) {
    const inUse = heads ? 'im Einsatz' : 'am Kopf';
    const text = f.at_head === true ? inUse : f.at_head === null ? `leer / ${inUse}` : 'leer';
    return `<span class="pr-compartment ${f.at_head === true ? 'at-head' : 'vacant'}"><b>${f.compartment}</b>${text}</span>`;
  }
  const rest = printerHotendText({ ...f, diameter: null }).replace('High Flow', 'HF'); // short so that 6 slots fit in one row
  return `<span class="pr-compartment"><b>${f.compartment}</b>${f.diameter ? esc(String(f.diameter).replace('.', ',')) : '?'} mm<small>${esc(rest)}</small></span>`;
}
/**
 * Slots of the nozzle changer (H2C: 6 slots on the right extruder) or heads of the tool changer (H3C, P3C), below them “create” for
 * unknown serial numbers.
 * @param {PrinterLive} l
 * @returns {string} HTML (empty without changer)
 */
function printerChangerHtml(l) {
  const heads = !!(l.heads && l.heads.length), slots = (heads ? l.heads : l.changer) || [];
  if (!slots.length || !feat('hotend_detect')) return '';
  const isOpen = slots.filter((f) => f.occupied).map((f) => ({ f, buttonHtml: printerHotendNewButton(l, f, 'zuordnen') })).filter((x) => x.buttonHtml);
  const fresh = isOpen.map((x) => `<div class="small">${heads ? 'Kopf' : 'Fach'} ${x.f.compartment}: ${esc(printerHotendText(x.f))} ${x.buttonHtml}</div>`).join('');
  const items = fresh ? `<details class="pr-new"><summary class="small">${isOpen.length} Hotend${isOpen.length === 1 ? '' : 's'}${heads ? '' : ' im Wechsler'} noch nicht `
    + `zugeordnet</summary>${fresh}</details>` : '';
  const running = l.change_running ? ' <span class="warn-txt">● Wechsel läuft</span>' : '';
  return `<div class="pr-changer"><span class="muted small">${heads ? 'Druckköpfe' : 'Düsenwechsler (rechts)'}${running}</span>
    <div class="pr-compartments">${slots.map((f) => printerCompartmentHtml(f, heads)).join('')}</div>${items}</div>`;
}
/**
 * Wire up the buttons “create as new hotend” and “where to put it?” in the live box (after every redraw).
 * @param {function(): (void|Promise<void>)} again redraws the page
 * @returns {void}
 */
function printerWireHotendNew(again) {
  nozzlesWireAsk($('#ams-live-box') || document, again); // “where to put it?” for replaced hotends (nozzles.js)
  $$('#ams-live-box [data-hnew]').forEach((b) => {
    /** Open the assign dialog for the reported hotend. @returns {void} */
    b.onclick = () => {
      const rec = printerHotendNewData.get(b.dataset.hnew);
      if (rec) printerHotendAssign(rec, again);
    };
  });
}
/**
 * Hotends a reported serial number can belong to: assigned to this printer first, then those in stock.
 * @param {Record<string, any>[]} all all hotends
 * @param {number} printerId the reporting printer
 * @returns {Record<string, any>[]}
 */
function printerFreeHotends(all, printerId) {
  /** The higher, the further up. @type {(h: Record<string, any>) => number} */
  const rank = (h) => (h.printer_id != null && h.printer_id === printerId ? 2 : 0) + Number(h.status === 'stock');
  return all.filter((h) => !h.serial && h.status !== 'retired').sort((a, b) => rank(b) - rank(a));
}
/**
 * Assign a reported hotend: an existing one from the hotend list (e.g. from storage) gets serial number, printer, position and slot –
 * or a new one is created (prefilled with the printer's data).
 * @param {Record<string, any>} rec Data from the printer (serial number, position, slot, diameter …)
 * @param {function(): (void|Promise<void>)} again redraws the page
 * @returns {Promise<void>}
 */
async function printerHotendAssign(rec, again) {
  /** @type {Record<string, any>[]} */ let all = [];
  try { all = await api('GET', 'hotends'); } catch (e) { fail(e); return; }
  const free = printerFreeHotends(all, rec.printer_id);
  /** Option row of a hotend (name, diameter, state). @type {(h: Record<string, any>) => string} */
  const opt = (h) => `<option value="${h.id}">${esc([h.name, h.size ? `${fmtNum(h.size, 1)} mm` : '', h.status === 'stock' ? 'im Lager' : (HOTEND_STATUS[h.status] || h.status)]
    .filter(Boolean).join(' · '))}</option>`;
  formOpenModal({ title: 'Hotend zuordnen', submitLabel: 'Übernehmen',
    body: `<p class="small muted">Der Drucker meldet ${esc(String(rec.size || '?').replace('.', ','))} mm (Seriennummer ${esc(rec.serial)}). Wähle das passende Hotend.</p>
      <label class="field full">Hotend<select name="hotend">${free.map(opt).join('')}<option value="new">➕ als neues Hotend anlegen</option></select></label>`,
    /**
     * Assign the reported hotend to an existing one or create it as new.
     * @param {Object<string, any>} data Form values (hotend = ID or “new”)
     * @returns {Promise<false|void>}
     */
    onSubmit: async (data) => {
      if (data.hotend === 'new') { formEditRecord('hotends', { ...rec }, async () => { await loadSuggest(); again(); }); return; }
      const { serial, printer_id, tool_slot: slot, changer, slot_compartment: slotCompartment } = rec;
      const done = await nozzlesSendPlaced('PUT', `hotends/${data.hotend}`, { serial, printer_id, tool_slot: slot, changer, slot_compartment: slotCompartment,
        status: 'installed' });
      if (!done) return false;
      toast('Hotend zugeordnet');
      again();
    } });
}
/**
 * Tiles of the printer view: nozzles, print bed, chamber, power.
 * @param {PrinterView} pv
 * @returns {string} HTML
 */
function printerTilesHtml(pv) {
  const { l, nozzles } = pv;
  // Tool changer (H3C, 9 heads): only the active head as a tile, the others are on the shelf
  const toolChanger = nozzles.length > 2;
  const shown = toolChanger ? [pv.activeZ] : [...nozzles].sort((a, b) => b.id - a.id);
  const nozzleTiles = shown.map((z) => (toolChanger ? printerNozzleTile(pv, z).replace(/Düse( links| rechts)?/, `Druckkopf ${z.id + 1} von ${nozzles.length}`) : printerNozzleTile(
    pv,
    z))).join('');
  const powerTile = l.power && l.power.ok ? `<div class="pr-tile"><span class="muted small">Strom</span><b>${l.power.w === null ? 'misst nicht'
    : `${fmtNum(l.power.w, 0)} W`}</b></div>` : '';
  return `<div class="pr-tiles">${nozzleTiles}${printerTile('Druckbett', l.bed)}${l.chamber ? printerTile('Bauraum', l.chamber) : ''}${powerTile}</div>`;
}
/**
 * Selection of the build plate currently in the printer.
 * @param {PrinterView} pv
 * @returns {string} HTML
 */
function printerPlateSelectHtml(pv) {
  const { plates, plate } = pv, pid = pv.l.printer?.id;
  return `<label class="field" data-css="margin-top:10px">Druckplatte im Drucker
      <select id="pr-plate" data-pid="${pid || ''}">${plate ? '' : '<option value="" selected>Platte wählen</option>'}${plates.filter((x) =>
    !x.retired || x.id === plate?.id).map((x) =>
    `<option value="${x.id}"${plate && plate.id === x.id ? ' selected' : ''}>${esc([x.name, x.type, x.size].filter(Boolean).join(' · ')
      + plateShareAway(x, pid))}</option>`).join('')}</select></label>`;
}
/**
 * Printer messages: one row per message with plain text (if known), code and help link – must not overflow the box
 * @param {PrinterLive} l
 * @returns {string} HTML
 */
function printerHmsHtml(l) {
  // hms_info also contains the pause's error number; older servers only deliver hms
  /** @type {{ code: string, text?: string|null, source?: string|null, url?: string|null }[]} */
  const all = (l.hms_info && l.hms_info.length) ? l.hms_info : (l.hms || []).map((code) => ({ code }));
  const list = printerHmsVisible(l, all);
  if (!list.length) return '';
  return `<div class="notice warn hms-box" data-css="cursor:default;margin-top:10px;display:block"><b>${printerHmsHead(list.length)}</b>${
    list.map((h) => printerHmsRowHtml(h, l)).join('')}</div>`;
}
/**
 * One message in the box: ✕, plain text (if known), code, optionally “enter text from display”.
 * @param {{ code: string, text?: string|null, source?: string|null, url?: string|null }} h
 * @param {PrinterLive} l
 * @returns {string} HTML
 */
function printerHmsRowHtml(h, l) {
  return `<div class="small hms-row" data-css="margin-top:4px;overflow-wrap:anywhere">${printerHmsHideHtml(h, l)}${h.text ? `${esc(h.text)} ` : ''}<span
    data-css="white-space:nowrap">${esc(h.code)}</span>${printerHmsOwnHtml(h)}${printerHmsHelpLink(h)}</div>`;
}
/** Heading of the message box. @param {number} n Number of messages @returns {string} */
const printerHmsHead = (n) => `⚠ ${n} ${n === 1 ? 'Meldung' : 'Meldungen'} vom Drucker`;
// Feature “hide_hms”: hide a message with ✕; remembered in the browser per printer and code ({ printer id: [code, …] })
const PRINTER_HMS_HIDE_KEY = 'hmsOff';
/** Hidden codes per printer from device storage (a broken entry counts as empty). @returns {Object<string, string[]>} */
function printerHmsHideRead() {
  const v = store.get(PRINTER_HMS_HIDE_KEY, {});
  return v && typeof v === 'object' && !Array.isArray(v) ? v : {};
}
/**
 * Messages without the hidden ones. Codes the connected printer no longer reports are forgotten:
 * if the message comes back later, it appears again.
 * @param {PrinterLive} l
 * @param {{ code: string, text?: string|null, source?: string|null, url?: string|null }[]} list
 * @returns {{ code: string, text?: string|null, source?: string|null, url?: string|null }[]}
 */
function printerHmsVisible(l, list) {
  if (!feat('hide_hms') || !l.printer) return list;
  const pid = String(l.printer.id), all = printerHmsHideRead();
  const soFar = Array.isArray(all[pid]) ? all[pid] : [];
  const stays = l.status === 'connected' ? soFar.filter((c) => list.some((h) => h.code === c)) : soFar;
  if (stays.length !== soFar.length) store.set(PRINTER_HMS_HIDE_KEY, { ...all, [pid]: stays });
  return list.filter((h) => !stays.includes(h.code));
}
/** Codes of the lowest level, "information only": the printer page lists them, the button does not warn of them */
const PRINTER_HMS_INFO = /^[^_]{4}_[^_]{4}_0004/;
/** Is there a message to look at: a print error or a code that is neither hidden on this device nor only information? @param {PrinterListItem} p @returns {boolean} */
function printerWarns(p) {
  const live = /** @type {any} */ ({ printer: { id: p.id }, status: 'connected' });
  const codes = [...(p.messages || []), ...(p.error ? [p.error] : [])];
  return printerHmsVisible(live, codes.map((code) => ({ code }))).some((h) => !PRINTER_HMS_INFO.test(h.code));
}
/**
 * ✕ in front of a message (only with the “hide_hms” feature enabled).
 * @param {{ code: string }} h
 * @param {PrinterLive} l
 * @returns {string} HTML
 */
function printerHmsHideHtml(h, l) {
  if (!feat('hide_hms') || !l.printer) return '';
  return `<button type="button" class="hms-x" data-hms-off="${esc(h.code)}" data-pid="${esc(String(l.printer.id))}" aria-label="Meldung ${esc(
    h.code)} ausblenden" title="Ausblenden">✕</button>`;
}
// ✕ clicked: remember the code for this printer, remove the row immediately, then refresh the live view
document.addEventListener('click', (e) => {
  /** @type {HTMLElement|null} */
  const x = /** @type {HTMLElement} */ (e.target).closest && /** @type {HTMLElement} */ (e.target).closest('[data-hms-off]');
  if (!x) return;
  const pid = x.dataset.pid || '', all = printerHmsHideRead();
  store.set(PRINTER_HMS_HIDE_KEY, { ...all, [pid]: [...new Set([...(all[pid] || []), x.dataset.hmsOff])] });
  const box = x.closest('.hms-box, .hms-list');
  const row = x.closest('.hms-row');
  if (row) row.remove();
  const rest = box ? box.querySelectorAll('.hms-row').length : 0;
  if (box && !rest) box.remove();
  const head = box && box.querySelector('b');
  if (head) head.textContent = printerHmsHead(rest);
  lvClickLiveRefresh();
});
/**
 * After a message: “(custom text)” or button “enter text from display” (not for view-only).
 * Also used by the AMS graphic (ams-graphic.js).
 * @param {{ code: string, text?: string|null, source?: string|null }} h
 * @returns {string} HTML
 */
function printerHmsOwnHtml(h) {
  const mark = h.source === 'own' ? ' <span class="muted">(eigener Text)</span>' : '';
  if (viewerOnly() || (h.text && h.source !== 'own')) return mark;
  const label = h.source === 'own' ? 'ändern' : 'Text vom Display eintragen';
  return `${mark} <button type="button" class="linkbtn small" data-hms-own="${esc(h.code)}" data-text="${esc(
    h.source === 'own' ? h.text : '')}">✎ ${label}</button>`;
}
// Dialog “enter text from display”: custom text for a code without Bambu text (saving empty = delete)
const PRINTER_HMS_TEXT_MAX = 200;
document.addEventListener('click', (e) => {
  /** @type {HTMLElement|null} */
  const button = /** @type {HTMLElement} */ (e.target).closest && /** @type {HTMLElement} */ (e.target).closest('[data-hms-own]');
  if (!button) return;
  const code = button.dataset.hmsOwn;
  formOpenModal({
    title: 'Text vom Display eintragen',
    body: `<p class="muted small" data-css="margin-top:0">Bambu liefert zu <b>${esc(
      code)}</b> keinen Text. Trage ein, was am Drucker-Display steht. Der Text erscheint dann hier und in allen Meldungen (Telegram, ntfy, Mail). Leer speichern löscht ihn.</p>
      <label class="field">Text<input type="text" name="text" maxlength="${PRINTER_HMS_TEXT_MAX}" value="${esc(button.dataset.text
        || '')}" placeholder="z. B. Positionierung der Druckplatte prüfen"></label>`,
    /**
     * Save custom text for the HMS code (empty = delete) and refresh the live view.
     * @param {Object<string, any>} f Form values (text)
     * @returns {Promise<void>}
     */
    async onSubmit(f) {
      await api('POST', 'printer/hms/text', { code, text: f.text });
      toast(f.text ? 'Text gespeichert' : 'Eigener Text gelöscht');
      lvClickLiveRefresh();
    },
  });
});

/* ================= Record print / cost calculator ================= */
/** Page „Kostenrechner“ (form without saving). @returns {Promise<void>} */
async function renderCalculator() { return printerPrintStart('calc'); }

// running jobs / file download: refresh the list as long as the page is open
const PRINTER_PRINT_START_REFRESH_MS = 20000;
// Timer for refreshing – only one at a time, even if the page is redrawn more often
let printerPrintStartTimer = 0;
/**
 * Tab „Erfassen“ (top „Vom Drucker“, below „Selbst erfassen“) or cost calculator.
 * @param {'save'|'calc'} mode save = tab „Erfassen“, calc = cost calculator
 * @param {{ auto?: boolean }} [opt] auto = refresh in the background
 * @returns {Promise<void>}
 */
async function printerPrintStart(mode, opt = {}) {
  const calc = mode === 'calc', hash = location.hash;
  const [files, found, review] = await Promise.all([api('GET', 'printfiles'),
    calc ? [] : api('GET', 'printer/jobs').catch(() => null), // null: the list says so
    calc ? null : api('GET', 'printreview').catch(() => null)]); // review hints are only extra – starting a print works without them
  if (opt.auto) await pointerFree();
  // do not overwrite in the background what has been opened in the meantime (print form with input, dialog, other page)
  if (opt.auto && !printerPrintStartFree(hash)) return;
  routerSetTitle(calc ? 'Preis ausrechnen' : 'Drucker');
  routerSetTopinfo('');
  view.innerHTML = calc ? printerPrintStartFilesHtml(files, true) : printerPrintStartJobsHtml(review, found) + printerPrintStartFilesHtml(files, false);
  if (!calc) printerNav();
  const jobs = found || [];
  printerWirePrintStartFiles(mode, calc, files, jobs);
  printerWirePrintStartJobs(mode, jobs);
  clearTimeout(printerPrintStartTimer);
  if (jobs.some((j) => j.running || j.fetching)) printerPrintStartTimer = setTimeout(() => printerPrintStart(mode, { auto: true }), PRINTER_PRINT_START_REFRESH_MS);
  printerWirePrintUpload(mode);
  if ($('#pf-manual')) $('#pf-manual').addEventListener('click', () => pfPrintForm(mode, null));
}
/**
 * May the refresh redraw the list? Only if the same list is still open – no print form, no dialog.
 * @param {string} hash Address when the refresh started
 * @returns {boolean}
 */
const printerPrintStartFree = (hash) => location.hash === hash && !formModal.open && !!$('[data-pfreload]', view);
/**
 * State of a job as a pill (running, canceled, done).
 * @param {PrinterJob} j
 * @returns {string} HTML
 */
function printerJobStateHtml(j) {
  if (j.running) return `<span class="pill opened">läuft${j.percent != null ? ` ${fmtPct(Math.round(j.percent))}` : ''}</span>`;
  if (j.state === 'FAILED') return `<span class="pill empty">abgebrochen${j.percent != null ? ` bei ${fmtPct(Math.round(j.percent))}` : ''}</span>`;
  if (j.state === 'UNKNOWN') return '<span class="pill empty">Ende nicht gesehen</span>';
  return '<span class="pill new">fertig</span>';
}
/** Start time and duration of a job as text. @param {PrinterJob} j @returns {string} */
const printerJobTimeText = (j) => `${fmtDate(localIsoDate(new Date(j.started_at)))} ${pagesTimeHhmm(j.started_at)}${j.duration_s != null ? ` · ${j.running ? 'seit ' : ''}${
  pagesFmtDur(
  j.duration_s)}` : ''}`;
/**
 * one plate of a print file as a button (job from the printer or file from the share)
 * @param {{ fileName: string, plate: PrintFilePlate, showIndex: boolean, jobId: number|null, buttonClass: string, buttonLabel: string }} options
 * @returns {string} HTML
 */
function printerPlatePickHtml({ fileName, plate, showIndex, jobId, buttonClass, buttonLabel }) {
  return `<button class="item plate-pick" data-file="${esc(fileName)}" data-plate="${plate.index}"${jobId != null ? ` data-job="${jobId}"` : ''}>
        <span class="file-dots">${plate.filaments.map((x) => `<i data-css="background:${cssCol(x.color)}"></i>`).join('')}</span>
        <span class="grow">${showIndex ? `<b>Platte ${plate.index}</b> · ` : ''}${esc(plate.name)}<div class="line2">${pagesFmtDur(plate.duration_s)} · ${fmtNum(plate.weight_g,
          1)} g</div></span>
        <span class="btn sm${buttonClass}">${buttonLabel}</span></button>`;
}
/**
 * One reason with filament dot and optional jump button (“assign spool”, “open setting”).
 * @param {PrinterJobReason} g
 * @returns {string} HTML
 */
const printerJobReasonRow = (g) => `<li>${g.color ? `<span class="file-dots"><i data-css="background:${cssCol(g.color)}"></i></span> ` : ''}${esc(g.text)}${
  g.link ? ` <a class="btn sm" href="${esc(g.link)}">${esc(g.button || 'Öffnen')}</a>` : ''}</li>`;
/**
 * Why the job was not booked automatically (reasons from the server, most important first). If the print is still running and only
 * the file is missing (no error fetching it), it says “Not booked yet” – once it arrives, the app may still book it itself.
 * @param {PrinterJob} j
 * @returns {string} HTML
 */
function printerJobReasonHtml(j) {
  const reasons = j.auto_reasons || [];
  if (!reasons.length) return '';
  const fileOnly = j.running && !j.file_error && reasons.every((g) => g.code === 'file');
  const heading = reasons.every((g) => g.code === 'resolved') ? 'Von Hand erfassen' : fileOnly ? 'Noch nicht gebucht' : 'Nicht automatisch gebucht';
  return `<div class="job-reason small"><b>${heading}:</b><ul>${reasons.map(printerJobReasonRow).join('')}</ul></div>`;
}
/**
 * Card of a job from the printer: state, why not booked automatically, plates to capture, fetch file, history.
 * @param {PrinterJob} j
 * @returns {string} HTML
 */
function printerJobCardHtml(j) {
  const plates = j.plate ? j.plates.filter((p) => p.index === j.plate) : j.plates;
  const hasIssues = j.events && j.events.some((e) => e.kind === 'warn' || e.kind === 'pause' || e.kind === 'fail');
  return `<div class="card file-card job-card">
      <div class="item"><span class="grow"><b>${esc(j.name)}</b>${j.printer_name ? ` <span class="pill">${esc(j.printer_name)}</span>` : ''} ${printerJobStateHtml(j)}
        <div class="line2">${printerJobTimeText(j)}${j.plate ? ` · Platte ${j.plate}` : ''}${j.energy_wh != null ? ` · ${iconHtml('bolt')} ${fmtNum(j.energy_wh / 1000,
          2)} kWh` : ''}</div>
        </span>
        <button class="icon-btn" data-jdel="${j.id}" aria-label="Druck verwerfen" title="Nicht erfassen (verwerfen)">${ICON.trash}</button></div>
      ${printerJobReasonHtml(j)}
      ${plates.map((p) => printerPlatePickHtml({ fileName: j.file_name, plate: p, showIndex: plates.length > 1, jobId: j.id, buttonClass: ' primary', buttonLabel:
        'Erfassen' })).join('')}
      ${!j.file_name || !plates.length ? `<div class="item"><span class="grow">${j.file_name
        ? '<small class="muted">In der Datei findet die App keine passende Platte.</small>' : ''}</span>${j.file_name || j.fetching || !j.can_fetch
        ? '' : `<button class="btn sm" data-jfetch="${j.id}">↻ Datei holen</button>`}<button class="btn sm" data-jmanual="${j.id}">${
        j.file_name ? 'Von Hand erfassen' : 'Ohne Datei erfassen'}</button></div>` : ''}
      ${j.events && j.events.length ? `<details class="job-ev"><summary class="small muted">${iconHtml('clock')} Verlauf (${j.events.length})${hasIssues
        ? ' · <span class="warn-txt">⚠ mit Meldungen</span>' : ''}</summary>${printerJobEventsHtml(j.events)}</details>` : ''}
    </div>`;
}
/**
 * “Capture” tab, section “From the printer”: jobs still waiting to be captured, and what is already booked.
 * If nothing is there, only a short line is shown – “Capture yourself” follows right below.
 * @param {{ items?: PrintRow[] }|null} review Response of printreview
 * @param {PrinterJob[]|null} found null = the jobs could not be loaded
 * @returns {string} HTML
 */
function printerPrintStartJobsHtml(review, found) {
  const jobs = found || [], empty = found ? 'Nichts zu erfassen. Drucke vom Drucker bucht die App selbst.' : 'Die Drucke vom Drucker konnten nicht geladen werden.';
  const booked = review && review.items && review.items.length ? review.items : null;
  return `<div class="section-title" data-css="margin-top:0"><span>Vom Drucker</span>${jobs.length ? `<span class="sub-count">${jobs.length}</span>` : ''}<button
      class="linkbtn" data-pfreload>↻ aktualisieren</button></div>
    ${booked ? printerBookedHtml(booked) : ''}
    ${jobs.length ? jobs.map(printerJobCardHtml).join('') : `<p class="${found ? 'muted' : 'warn-txt'} small capture-empty">${empty}</p>`}`;
}
/** What to do with a booked print that is over. @param {PrintRow} p @returns {string} */
const printerRateHint = (p) => (p.end_unseen ? 'Ende nicht gesehen: Menge prüfen und bewerten' : 'fertig: Rollen prüfen und bewerten');
/**
 * “Already booked”: prints the app booked itself that are still running or need rating (lead to the history).
 * @param {PrintRow[]} booked
 * @returns {string} HTML
 */
function printerBookedHtml(booked) {
  return `<p class="muted small" data-css="margin:0 2px 6px">Schon gebucht (${booked.length})</p>
    <div class="card" data-css="margin-bottom:12px">${booked.map((p) => `<a class="item pick" href="#printer?t=history"><span class="grow"><b>${esc(
      p.name)}</b> ${p.review === 2 ? '<span class="pill new">' + iconHtml('printer') + ' läuft</span>' : '<span class="pill opened">' + iconHtml('wishes') + ' bewerten</span>'}
      <div class="line2">${p.review === 2
        ? 'beim Start automatisch gebucht, Filament abgezogen' : printerRateHint(p)}</div></span><span class="chev-r" aria-hidden="true">` +
          `›</span></a>`).join('')}</div>`;
}
/**
 * Card of a print file from the share with its plates.
 * @param {PrintFile} f
 * @param {boolean} calc cost calculator
 * @returns {string} HTML
 */
function printerFileCardHtml(f, calc) {
  const alreadyBooked = f.booked && !calc;
  return `
      <div class="card file-card">
        <div class="item">
          <span class="grow"><b>${esc(f.name.replace(/\.gcode\.3mf$|\.3mf$/i, ''))}</b>
            <div class="line2">${fmtDate(localIsoDate(new Date(f.mtime)))} · ${f.plates.length} ${f.plates.length === 1 ? 'Platte' : 'Platten'}${f.old
              ? ' · <span class="warn-txt">älter als 30 Tage</span>' : ''}</div>
            ${alreadyBooked ? `<div class="line2 small good-txt">✓ vom Drucker gebucht als „${esc(f.booked.name)}“ (${fmtDate(
              f.booked.date)}). Nur bei einem weiteren Druck erneut erfassen</div>` : ''}
            ${f.error ? `<div class="line2 bad-txt small">${esc(f.error)}</div>` : ''}
          </span>
          <button class="icon-btn" data-fdel="${esc(f.name)}" aria-label="Datei löschen" title="Datei löschen">${ICON.trash}</button>
        </div>
        ${f.plates.map((p) => printerPlatePickHtml({ fileName: f.name, plate: p, showIndex: f.plates.length > 1, jobId: null, buttonClass: alreadyBooked ? '' : ' primary',
          buttonLabel: calc ? 'Berechnen' : 'Erfassen' })).join('')}
      </div>`;
}
/** How to capture a print yourself. On the phone only the way by hand helps; share and file upload are for the computer. @returns {string} HTML */
function printerCaptureHintHtml() {
  if (deviceMode() === 'phone') return `<p class="muted small" data-css="margin:4px 2px 10px">Für Drucke, die nicht vom Drucker kommen: Tippe unten auf
    <b>✎ Von Hand eintragen</b>. Dateien (.gcode.3mf) lädst du am besten am PC hoch.</p>`;
  const share = termsShareAddress('Drucke');
  return `<p class="muted small" data-css="margin:4px 2px 10px">Für Drucke, die nicht vom Drucker kommen: lade die <b>geslicte Platte (.gcode.3mf)</b> hoch${
    share ? `, exportiere sie in Bambu Studio in die Freigabe <b>${esc(share)}</b>` : ''} oder trage den Druck von Hand ein. Nach dem Speichern löscht die App die Datei.</p>`;
}
/**
 * “Capture” tab, section “Capture yourself” (or cost calculator): upload file, files in the share, enter by hand.
 * Files whose print the printer has already booked are collapsed below (do not capture twice).
 * @param {PrintFile[]} files
 * @param {boolean} calc cost calculator
 * @returns {string} HTML
 */
function printerPrintStartFilesHtml(files, calc) {
  const open = calc ? files : files.filter((f) => !f.booked), done = calc ? [] : files.filter((f) => f.booked);
  const card = (f) => printerFileCardHtml(f, calc);
  return `
    ${calc ? '<p class="muted small" data-css="margin:4px 2px 12px">Kosten eines Drucks berechnen. Die App speichert nichts und zieht nichts ab.</p>'
      : `<div class="section-title"><span>Selbst erfassen</span></div>
        ${printerCaptureHintHtml()}`}
    <label class="btn block">${iconHtml('upload')} Datei vom Gerät hochladen<input type="file" id="pf-upload" accept=".3mf" hidden></label>
    <div class="section-title"><span>Dateien im Druckordner</span><button class="linkbtn" data-pfreload>↻ aktualisieren</button></div>
    <div id="pf-files">${open.length ? open.map(card).join('') : `<div class="empty small">${done.length ? 'Keine offenen Dateien.' : 'Keine Dateien im Druckordner.'}</div>`}
      ${done.length ? `<details data-css="margin-top:10px"><summary class="small muted">✓ Schon vom Drucker gebucht (${done.length})</summary>${done.map(card).join(
        '')}</details>` : ''}</div>
    <button class="btn block" id="pf-manual" data-css="margin-top:10px">✎ Von Hand eintragen</button>`;
}
/**
 * Wires up refresh, delete file and the plate buttons (they open the form).
 * @param {'save'|'calc'} mode
 * @param {boolean} calc cost calculator
 * @param {PrintFile[]} files
 * @param {PrinterJob[]} jobs
 * @returns {void}
 */
function printerWirePrintStartFiles(mode, calc, files, jobs) {
  $$('[data-pfreload]', view).forEach((b) => b.addEventListener('click', () => printerPrintStart(mode)));
  $$('[data-fdel]', view).forEach((b) => b.addEventListener('click', lockedClick(async () => {
    if (!confirm(`Datei „${b.dataset.fdel}“ aus dem Druckordner löschen? Das geht nicht rückgängig.`)) return;
    try {
      await api('DELETE', `printfiles/${encodeURIComponent(b.dataset.fdel)}`);
      toast('Datei gelöscht');
      printerPrintStart(mode);
    } catch (e) { fail(e); }
  })));
  $$('.plate-pick', view).forEach((b) => b.addEventListener('click', lockedClick(async () => {
    const bookedFile = !calc && !b.dataset.job && files.find((f) => f.name === b.dataset.file && f.booked);
    if (bookedFile && !confirm(`Diese Datei ist als „${bookedFile.booked.name}“ (${fmtDate(
      bookedFile.booked.date)}) gebucht, Filament und Kosten sind erfasst.\n\nErfasse sie nur, wenn du sie ein weiteres Mal gedruckt hast. Trotzdem erfassen?`)) return;
    try {
      const job = b.dataset.job ? jobs.find((j) => j.id === Number(b.dataset.job)) : null;
      // with the job's printer: hotend suggestion only from its hotends, per filament at the right tool slot
      const data = await api('GET', `printfiles/${encodeURIComponent(b.dataset.file)}${job && job.printer_id ? `?printer=${job.printer_id}` : ''}`);
      const plate = data.plates.find((p) => p.index === Number(b.dataset.plate)) || data.plates[0];
      pfPrintForm(mode, { file: data.name, plate, job });
    } catch (e) { fail(e); }
  })));
}
/** Wires up discard, fetch file and “capture without file” for the jobs. @param {'save'|'calc'} mode @param {PrinterJob[]} jobs @returns {void} */
function printerWirePrintStartJobs(mode, jobs) {
  $$('[data-jdel]', view).forEach((b) => b.addEventListener('click', lockedClick(async () => {
    const j = jobs.find((x) => x.id === Number(b.dataset.jdel));
    if (!confirm(`Druck „${j.name}“ nicht erfassen? Er verschwindet aus der Liste${j.file_name ? ', die Datei wird gelöscht' : ''}. Das geht nicht rückgängig.`)) return;
    try {
      await api('DELETE', `printer/jobs/${j.id}`);
      toast('Verworfen');
      printerPrintStart(mode);
      routerUpdatePrintBadge();
    } catch (e) { fail(e); }
  })));
  /** @type {HTMLButtonElement[]} */ ($$('[data-jfetch]', view)).forEach((b) => b.addEventListener('click', () => withBusy(b, async () => {
    try {
      const r = await api('POST', `printer/jobs/${b.dataset.jfetch}/fetch`);
      toast(r.file_name ? 'Datei geholt' : r.file_error || 'Nicht gefunden');
    } catch (e) { fail(e); }
    printerPrintStart(mode); // redraw even after an error – the button stays locked until then
  }, 'hole …', { staysBlocked: true })));
  $$('[data-jmanual]', view).forEach((b) => b.addEventListener('click', () => {
    const job = jobs.find((j) => j.id === Number(b.dataset.jmanual));
    pfPrintForm(mode, { job, file: job.file_name || undefined }); // a file without a readable plate still belongs to the print
  }));
}
/** Upload a file from the device; with only one plate, open the form right away. @param {'save'|'calc'} mode @returns {void} */
function printerWirePrintUpload(mode) {
  if (!$('#pf-upload')) return;
  $('#pf-upload').addEventListener('change', async (ev) => {
    const file = /** @type {HTMLInputElement} */ (ev.target).files[0];
    if (!file) return;
    toast('Lade hoch …');
    try {
      const r = await fetch(`/api/printfiles/upload?name=${encodeURIComponent(file.name)}`, { method: 'POST', body: file, headers: {
        'Content-Type': 'application/octet-stream' } });
      const d = await r.json();
      if (!r.ok) throw new Error(d.error || 'Upload fehlgeschlagen');
      const data = await api('GET', `printfiles/${encodeURIComponent(d.name)}`);
      if (data.plates.length === 1) pfPrintForm(mode, { file: data.name, plate: data.plates[0] });
      else printerPrintStart(mode);
    } catch (e) { fail(e); }
  });
}

/* ================= Tab "Drucker": "Live" · "Erfassen" · "Verlauf" · "Warteschlange" ================= */
// soft hyphen: two lines on the phone
const PRINTER_TABS = [['live', 'Drucker'], ['record', 'Druck erfassen'], ['history', 'Verlauf'], ['queue', 'Warte­schlange', 'queue']];
/**
 * Tabs of the “Printer” area that are visible according to the features.
 * @returns {string[][]} [key, label, feature?]
 */
const printerTabs = () => PRINTER_TABS.filter(([, , f]) => !f || feat(f));
let printerTab = 'live';
/**
 * Tab from the address (t=…). The former separate tab for jobs from the printer is now part of “Capture”:
 * old links and bookmarks silently land there, the address is replaced.
 * @param {URLSearchParams|undefined} qs
 * @returns {string|null}
 */
function printerTabFromLink(qs) {
  const t = qs ? qs.get('t') : null;
  const tab = legacyValue('printerTab', t);
  // old links ("t=neu", "t=erfassen" …) silently land on the new tab, the address is replaced
  if (tab !== t) history.replaceState(null, '', `#printer?t=${tab}`);
  return tab;
}
/** The tabs this account gets: recording a print writes, so "Nur ansehen" has no tab for it. @returns {string[][]} */
const printerShownTabs = () => printerTabs().filter(([k]) => k !== 'record' || !(viewerOnly() || areaOff('prints')));
/** “Printer” area: selects tab (t=…) or printer (p=…) and draws the subpage. @param {URLSearchParams|undefined} qs @returns {Promise<void>} */
async function renderPrinter(qs) {
  const t = printerTabFromLink(qs);
  if (t && printerShownTabs().some(([k]) => k === t)) printerTab = t;
  if (!printerShownTabs().some(([k]) => k === printerTab)) printerTab = 'live';
  // a scanned printer sticker: the person stands at the printer (operator.js)
  if (qs?.get('at') === 'device' && qs.get('p') && operatorOn()) return void location.replace(`#tablet?p=${Number(qs.get('p'))}`);
  // link from a message (#printer?p=2): show this printer
  if (qs && qs.get('p')) {
    amsCurPrinter = Number(qs.get('p')) || null;
    store.set('curPrinter', amsCurPrinter);
    printerTab = 'live';
  }
  routerUpdatePrintBadge();
  if (printerTab === 'record') return printerPrintStart('save');
  if (printerTab === 'history') return printsRender(qs);
  if (printerTab === 'queue') return queueRender();
  return renderAms(true);
}
/** Insert the switcher at the top (the subpages redraw the page themselves and call this afterwards) @returns {void} */
function printerNav() {
  if (!location.hash.startsWith('#printer') || $('.printer-nav', view)) return;
  routerSetTitle('Drucker');
  view.insertAdjacentHTML('afterbegin', `<div class="seg block-seg printer-nav" data-css="margin-bottom:12px">${printerShownTabs().map(([k, l]) =>
    `<button type="button" data-dt="${k}" class="${printerTab === k ? 'on' : ''}">${l}<i class="seg-badge" role="img" data-dtb="${k}" hidden></i></button>`).join('')}</div>`);
  $$('[data-dt]', view).forEach((b) => b.addEventListener('click', () => { if (b.dataset.dt !== printerTab) location.hash = `#printer?t=${b.dataset.dt}`; }));
  printerNavBadges();
}
// What the number on the tab counts (tooltip and screen-reader text)
const PRINTER_BADGE_HINT = { record: 'zu erfassen', history: 'zu bewerten', queue: 'geplant' };
/**
 * Badge: Capture = jobs from the printer without booking, History = prints to rate, Queue = planned prints.
 * The number says in the tooltip and for screen readers what it counts (“3 to rate”).
 * @returns {void}
 */
function printerNavBadges() {
  for (const [k, n] of Object.entries({ record: routerPrintCounts.record, history: routerPrintCounts.history, queue: routerPrintCounts.queue })) {
    const b = $(`[data-dtb="${k}"]`);
    if (!b) continue;
    const hint = `${n} ${PRINTER_BADGE_HINT[k]}`;
    b.textContent = String(n);
    b.hidden = !n;
    b.title = hint;
    b.setAttribute('aria-label', hint);
    b.classList.toggle('info', k === 'queue');
  }
}
/**
 * Timeline of a job: start, pauses, messages, end – with time of day
 * @param {PrintEvent[]|null|undefined} events
 * @param {string} [title=''] Heading (empty = none)
 * @returns {string} HTML
 */
function printerJobEventsHtml(events, title = '') {
  if (!events || !events.length) return '';
  const day = (iso) => new Date(iso).toLocaleDateString('de-DE', { day: '2-digit', month: '2-digit' });
  const time = (iso) => new Date(iso).toLocaleTimeString('de-DE', { hour: '2-digit', minute: '2-digit' });
  const days = new Set(events.map((e) => day(e.ts)));
  return `${title ? `<div class="section-title"><span>${iconHtml('clock')} ${esc(title)}</span><span>${events.length}</span></div>` : ''}
    <div class="card ev-list">${events.map((e) => `<div class="item ev-${esc(e.kind)}"><span class="ev-time">${days.size > 1 ? `${day(e.ts)} ` : ''}${time(e.ts)}</span>
      <span class="grow"><b>${esc(e.title)}</b>${e.text
        ? `<div class="line2" data-css="white-space:pre-line">${printerEventTextHtml(e.text)}</div>` : ''}</span></div>`).join('')}</div>`;
}
