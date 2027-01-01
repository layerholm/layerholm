'use strict';
/* Layerholm – wall display (feature "wall_display", page #wall): all printers in large type for a screen on the wall.
   Read-only: no control buttons, no links. The page reads the same responses as the printer page (printer/list, printer/live,
   printer/snapshot) and therefore applies only to signed-in accounts; an account with the view-only role is enough.
   Depends on: basics.js (api, esc, $, view, state), router.js (routerSetTitle). */
// Prefix: wall – global names in this file are called wall… or WALL_… (checked by tools/global-names.mjs)

/** Interval between two polls of the printer states in milliseconds */
const WALL_REFRESH_MS = 10000;
/** At most one camera image per printer per minute (the camera of some printers is sensitive) */
const WALL_CAM_FRAME_MS = 60000;
/** Maximum progress value in percent */
const WALL_FULL = 100;
/** Milliseconds per minute */
const WALL_MS_PER_MIN = 60000;
/** Minutes per hour */
const WALL_MIN_PER_H = 60;
/** States in which a camera image makes sense */
const WALL_CAM_STATES = ['RUNNING', 'PAUSE'];
/** Display class per printer state */
const WALL_STATE_CLASS = { RUNNING: 'wall-on', PREPARE: 'wall-on', PAUSE: 'wall-warn', FAILED: 'wall-bad', FINISH: 'wall-ok' };

let wallTimer = null, wallRun = 0, wallWake = null;
/** Camera images per printer: image URL (blob:), time of the last request, is a request running? @type {Map<number, { src: string, at: number, running: boolean }>} */
const wallFrames = new Map();

/** Leave wall display: stop the timer, remove the marker, release wake lock and camera images. @returns {void} */
function wallLeave() {
  wallRun++;
  clearInterval(wallTimer); wallTimer = null;
  delete document.documentElement.dataset.wall;
  if (wallWake) { wallWake.release().catch(() => { /* already released by the browser */ }); wallWake = null; }
  for (const frame of wallFrames.values()) if (frame.src) URL.revokeObjectURL(frame.src);
  wallFrames.clear();
}
window.addEventListener('hashchange', () => { if (!location.hash.startsWith('#wall')) wallLeave(); });
/** Keep the screen awake while the wall display is open. @returns {Promise<void>} */
async function wallWakeOn() {
  if (!('wakeLock' in navigator) || wallWake || document.visibilityState !== 'visible') return;
  try {
    wallWake = await navigator.wakeLock.request('screen');
    wallWake.addEventListener('release', () => { wallWake = null; });
  } catch { /* screen may turn off */ }
}
document.addEventListener('visibilitychange', () => { if (document.documentElement.dataset.wall) wallWakeOn(); });

/**
 * Remaining time as text, e.g. "1 h 25 min" or "45 min".
 * @param {number} minutes
 * @returns {string}
 */
function wallDuration(minutes) {
  const total = Math.max(0, Math.round(minutes));
  return total >= WALL_MIN_PER_H ? `${Math.floor(total / WALL_MIN_PER_H)}\u00a0h\u00a0${String(total % WALL_MIN_PER_H).padStart(2, '0')}\u00a0min` : `${total}\u00a0min`;
}
/** Clock time at which a print with this remaining time is done. @param {number} minutes @returns {string} */
function wallEndTime(minutes) {
  return new Date(Date.now() + minutes * WALL_MS_PER_MIN).toLocaleTimeString('de-DE', { hour: '2-digit', minute: '2-digit' });
}
/**
 * State of a printer for display: word and color class.
 * @param {{ connected?: boolean, ready?: boolean }} printer
 * @param {PrinterLive|null} live
 * @returns {{ label: string, css: string }}
 */
function wallState(printer, live) {
  const print = live && live.enabled ? live.print : null;
  if (printer.ready === false) return { label: printerLinkWord(printer), css: 'wall-off' };
  if (live && live.enabled && /** @type {any} */ (live).silent) return { label: 'keine Daten, Seriennummer prüfen', css: 'wall-off' };
  if (!live || !live.enabled || live.status !== 'connected') return { label: printer.connected ? 'verbunden' : 'nicht verbunden', css: 'wall-off' };
  if (!print) return { label: 'bereit', css: 'wall-idle' };
  return { label: print.state_label || print.state, css: WALL_STATE_CLASS[print.state] || 'wall-idle' };
}
/**
 * Put a newly fetched camera image into the tile, without waiting for the next draw. A tile without a running print has no place for it.
 * @param {number} id Printer
 * @returns {void}
 */
function wallShowFrame(id) {
  const tile = document.querySelector(`.wall-tile[data-cam="${id}"]`), frame = wallFrames.get(id);
  if (!tile || !frame || !frame.src) return;
  let img = /** @type {HTMLImageElement|null} */ (tile.querySelector('.wall-cam'));
  if (!img) {
    img = document.createElement('img');
    img.className = 'wall-cam';
    img.alt = `Kamerabild ${tile.getAttribute('aria-label') || ''}`;
    tile.append(img);
  }
  img.src = frame.src;
}
/**
 * Fetch a printer's camera image (one request per printer, at most once per minute) and put it into the tile at once.
 * @param {number} id Printer
 * @returns {Promise<void>}
 */
async function wallLoadFrame(id) {
  let frame = wallFrames.get(id);
  if (!frame) { frame = { src: '', at: 0, running: false }; wallFrames.set(id, frame); }
  if (frame.running || Date.now() - frame.at < WALL_CAM_FRAME_MS) return;
  frame.running = true; frame.at = Date.now();
  try {
    const answer = await fetch(`/api/printer/snapshot?id=${id}&t=${Date.now()}`);
    if (!answer.ok) return;
    const url = URL.createObjectURL(await answer.blob());
    if (frame.src) URL.revokeObjectURL(frame.src);
    frame.src = url;
    wallShowFrame(id);
  } catch { /* camera not reachable right now: try again in a minute */ } finally { frame.running = false; }
}
/**
 * Camera image of a tile, only during a print.
 * @param {number} id Printer
 * @param {string} state State of the print
 * @param {string} name Name for the alt text
 * @returns {string} HTML or empty
 */
function wallCameraHtml(id, state, name) {
  if (!WALL_CAM_STATES.includes(state)) return '';
  wallLoadFrame(id);
  const frame = wallFrames.get(id);
  return frame && frame.src ? `<img class="wall-cam" alt="Kamerabild ${esc(name)}" src="${frame.src}">` : '';
}
/**
 * Progress, remaining time and end time of a running print.
 * @param {LivePrintState|null|undefined} print
 * @returns {string} HTML or empty
 */
function wallProgressHtml(print) {
  if (!print || !['RUNNING', 'PAUSE', 'PREPARE'].includes(print.state)) return '';
  const pct = Math.max(0, Math.min(WALL_FULL, Number(print.percent) || 0));
  const min = print.remaining_min;
  const left = min != null ? `<div class="wall-time">noch ${esc(wallDuration(min))} · fertig um ${esc(wallEndTime(min))}</div>` : '';
  return `<div class="wall-title">${esc(print.title || print.file || '')}</div>
    <div class="wall-bar" role="progressbar" aria-valuenow="${Math.round(pct)}" aria-valuemin="0" aria-valuemax="100"><span data-css="width:${pct}%"></span></div>
    <div class="wall-pct">${fmtPct(Math.round(pct))}</div>${left}`;
}
/**
 * Tile of one printer.
 * @param {{ id: number, name: string, connected?: boolean }} printer
 * @param {PrinterLive|null} live
 * @returns {string} HTML
 */
function wallTileHtml(printer, live) {
  const { label, css } = wallState(printer, live);
  const print = live && live.enabled ? live.print : null;
  const camera = print && WALL_CAM_STATES.includes(print.state) ? ` data-cam="${Number(printer.id)}"` : '';
  return `<section class="wall-tile ${css}"${camera} aria-label="${esc(printer.name)}"><h2>${esc(printer.name)}</h2>
    <div class="wall-state">${esc(label)}</div>${wallProgressHtml(print)}${wallCameraHtml(printer.id, print ? print.state : '', printer.name)}</section>`;
}
/**
 * Poll all printers and redraw the tiles.
 * @param {HTMLElement} body
 * @returns {Promise<void>}
 */
async function wallDraw(body) {
  const found = await api('GET', 'printer/list').catch(() => null); // no response: says so, the next tick retries
  const printers = printersReal(found);
  const lives = await Promise.all(printers.map((p) => api('GET', `printer/live?id=${p.id}`).catch(() => null))); // no response: name only
  if (!document.contains(body)) return;
  const clock = $('#wall-clock');
  if (clock) clock.textContent = new Date().toLocaleTimeString('de-DE', { hour: '2-digit', minute: '2-digit' });
  const empty = found ? 'Keine Drucker eingerichtet.' : 'Die Drucker konnten nicht geladen werden.';
  body.innerHTML = printers.length ? printers.map((p, i) => wallTileHtml(p, lives[i])).join('') : `<div class="wall-empty">${empty}</div>`;
}
/** Toggle fullscreen on or off. @returns {void} */
function wallToggleFullscreen() {
  const request = document.fullscreenElement ? document.exitFullscreen() : document.documentElement.requestFullscreen();
  request.catch(() => toast('Vollbild geht in diesem Browser nicht'));
}
/**
 * Wall display page (#wall): large, read-only overview of all printers.
 * @returns {Promise<void>}
 */
async function renderWall() {
  const run = ++wallRun;
  clearInterval(wallTimer);
  routerSetTitle('Wandanzeige'); routerSetTopinfo('');
  document.documentElement.dataset.wall = '1';
  view.innerHTML = `<div class="wall-top"><span class="wall-clock" id="wall-clock"></span>
    <button type="button" class="btn wall-full" id="wall-full" aria-label="Vollbild" title="Vollbild (Taste F)">⛶</button></div>
    <div class="wall-grid" id="wall-grid" aria-live="off"><div class="wall-empty">Lädt …</div></div>${sourceFootHtml()}`;
  $('#wall-full').addEventListener('click', wallToggleFullscreen);
  await wallWakeOn();
  const body = $('#wall-grid');
  await wallDraw(body);
  if (run !== wallRun) return;
  wallTimer = setInterval(() => { if (!document.hidden && document.contains(body)) wallDraw(body).catch(() => { /* next tick */ }); }, WALL_REFRESH_MS);
}
document.addEventListener('keydown', (ev) => {
  if (document.documentElement.dataset.wall && ev.key.toLowerCase() === 'f' && !ev.ctrlKey && !ev.metaKey && !ev.altKey
    && !/^(INPUT|TEXTAREA|SELECT)$/.test((/** @type {HTMLElement} */ (ev.target)).tagName)) wallToggleFullscreen();
});
Object.assign(ROUTES, { wall: renderWall });
