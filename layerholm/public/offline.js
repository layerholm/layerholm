'use strict';
/* Layerholm – offline (feature "offline"): read recently seen pages without a server (together with sw.js) and
   queue simple bookings without a server to ask about and send them later. */
// Prefix: offline – global names in this file are called offline… or OFFLINE_… (tools/global-names.mjs checks this)

/* ================= Read offline ================= */
const OFFLINE_CACHE_NAME = 'lh-offline-v2'; // must match the name in sw.js
const OFFLINE_OUTBOX_ASK_AFTER_RECONNECT_MS = 500;
const OFFLINE_OUTBOX_ASK_AFTER_RELOAD_MS = 1500;
let offlineSince = null;
/** Get the offline bar at the end of the page, create it the first time. @returns {HTMLElement} */
function offlineBarElement() {
  const existing = document.getElementById('offline-bar');
  if (existing) return existing;
  const bar = document.createElement('div');
  bar.id = 'offline-bar';
  bar.className = 'offline-bar';
  bar.hidden = true;
  document.body.appendChild(bar);
  return bar;
}
/**
 * Show or hide the offline bar (called by api() in basics.js).
 * @param {string|null} cachedAt time of the cached state, '?' = unknown, null = server back
 * @returns {void}
 */
function offlineMark(cachedAt) {
  const bar = offlineBarElement();
  if (!cachedAt) {
    if (offlineSince) { offlineSince = null; bar.hidden = true; }
    if (offlineOutboxGet().length) setTimeout(offlineOutboxAsk, OFFLINE_OUTBOX_ASK_AFTER_RECONNECT_MS); // connected again → offer queued bookings
    return;
  }
  offlineSince = offlineSince || cachedAt;
  const savedAt = cachedAt !== '?' ? fmtDateTime(cachedAt, { withoutYear: true }) : '';
  const queued = offlineOutboxGet().length;
  bar.textContent = `📴 Offline${savedAt ? `, gespeicherter Stand vom ${savedAt}` : ''}. Dieses Gerät merkt Buchungen vor${queued
    ? ` (${queued})` : ''} und fragt nach, sobald der Server wieder da ist.`;
  bar.hidden = false;
}
/** different user than last time on this device → delete the other user's stored state @returns {void} */
function offlineForgetOtherUser() {
  try {
    const uid = String((me && me.id) || '');
    if (localStorage.getItem('offlineUser') === uid) return;
    if (window.caches) caches.delete(OFFLINE_CACHE_NAME);
    localStorage.setItem('offlineUser', uid);
  } catch { /* private window without storage: then there is no stored state either */ }
}
/** Offline reading switched off: let the service worker clear and unregister @returns {void} */
function offlineRemoveServiceWorkers() {
  navigator.serviceWorker.getRegistrations().then((registrations) => registrations.forEach((registration) => {
    try { registration.active && registration.active.postMessage('clear'); } catch { /* already stopped – unregistering is enough */ }
    registration.unregister();
  })).catch(() => { /* browser without access to registrations: nothing to do */ });
}
/** At start: check the queue and register or unregister the service worker depending on the feature "read offline". @returns {void} */
function offlineSetup() {
  offlineForgetOtherUser();
  if (offlineOutboxGet().length) { offlineOutboxWatch(); setTimeout(offlineOutboxAsk, OFFLINE_OUTBOX_ASK_AFTER_RELOAD_MS); } // after reloading: the server is obviously there
  if (!('serviceWorker' in navigator)) return;
  if (feat('offline') && window.isSecureContext) {
    navigator.serviceWorker.register('/sw.js').catch((e) => console.warn('Offline lesen:', e.message));
  } else {
    offlineRemoveServiceWorkers();
  }
}

/* ================= Queue offline: bookings without a server → ask later ================= */
// Only simple bookings (method + path fixed exactly) – no settings, accounts, uploads and above all
// nothing that talks to a printer (e.g. planned/…/send would otherwise start hours later without a bed check).
/** @type {Array<[string, RegExp]>} [method, path] */
const OFFLINE_OUTBOX_RULES = [
  ['PUT', /^spools\/\d+$/], ['POST', /^spools$/], ['POST', /^spools\/bulk$/], ['POST', /^prints$/], ['PUT', /^prints\/\d+$/],
  ['POST', /^shopping$/], ['PUT', /^shopping\/\d+$/], ['DELETE', /^shopping\/\d+$/], ['POST', /^expenses$/], ['PUT', /^expenses\/\d+$/],
  ['POST', /^emptyspools\/\d+\/move$/], ['POST', /^emptyspools\/(abgang|from-spool)$/], ['PUT', /^parts\/\d+$/],
  ['PUT', /^planned\/\d+$/], ['PUT', /^incoming\/\d+$/], ['POST', /^projects$/], ['PUT', /^projects\/\d+$/],
];
/**
 * May this request be queued offline (see OFFLINE_OUTBOX_RULES)?
 * @param {string} method HTTP method
 * @param {string} url API path without /api/
 * @returns {boolean}
 */
const offlineOutboxAllowed = (method, url) => OFFLINE_OUTBOX_RULES.some(([m, re]) => m === method && re.test(url.split('?')[0]));
/** Storage key of the queue, separate per user. @returns {string} */
const OFFLINE_OUTBOX_KEY = () => `offlineOutbox:${(me && me.id) || 0}`;
/** Queued bookings of this device and user. @returns {ComfortOutboxEntry[]} */
const offlineOutboxGet = () => { try { return JSON.parse(localStorage.getItem(OFFLINE_OUTBOX_KEY()) || '[]'); } catch {
  /* broken entry or no storage: then nothing is queued after all */ return []; } };
/** Save the outbox; an empty list removes the entry completely. @param {ComfortOutboxEntry[]} l @returns {void} */
const offlineOutboxSet = (l) => { try { if (l.length) localStorage.setItem(OFFLINE_OUTBOX_KEY(), JSON.stringify(l)); else localStorage.removeItem(OFFLINE_OUTBOX_KEY()); } catch {
  /* storage full/private */ } };
const OFFLINE_AREA_DE = { spools: 'Rolle', prints: 'Druck', shopping: 'Einkaufszettel', expenses: 'Ausgabe', emptyspools: 'Leerspulen', parts: 'Kleinteile', planned:
  'Warteschlange',
  projects: 'Projekt', incoming: 'Unterwegs', purchases: 'Ware einbuchen', sorts: 'Steckbrief', calib: 'Kalibrierung' };
const OFFLINE_OUTBOX_MAX_ENTRIES = 200; // more does not safely fit in localStorage and nobody wants to review them one by one either
const OFFLINE_OUTBOX_VERBS = { DELETE: 'löschen', POST: 'neu/buchen' }; // everything else (PUT) = "change"
/**
 * What is being booked? Spool from stock, otherwise name/description from the content, otherwise the number
 * @param {string} area area (first path part)
 * @param {string|undefined} id number from the path
 * @param {object} b content of the booking
 * @returns {string}
 */
function offlineOutboxSubject(area, id, b) {
  const spool = area === 'spools' && id ? (state.spools || []).find((x) => x.id === Number(id)) : null;
  if (spool) return stockSpoolTitle(spool);
  return b.name || b.description || [b.manufacturer, b.material, b.color].filter(Boolean).join(' ') || (id ? `#${id}` : '');
}
/**
 * Short extra details of a booking (status, remainder, grams, quantity) for the list.
 * @param {string} area area
 * @param {object} b content of the booking
 * @returns {string}
 */
function offlineOutboxDetail(area, b) {
  const printGrams = Array.isArray(b.items) && area === 'prints' 
    ? `${fmtNum(b.items.reduce((sum, item) => sum + (Number(item.grams) || 0), 0))} g Filament` : '';
  return [b.status ? `Status: ${SPOOL_STATUS[b.status] || b.status}` : '', b.remaining_g != null ? `Rest ${Math.round(b.remaining_g)} g` : '',
    b.grams ? `${fmtNum(b.grams)} g` : '',
    printGrams, b.delta ? `${b.delta > 0 ? '+' : ''}${b.delta}` : '', b.qty ? `${b.qty}×` : ''].filter(Boolean).join(' · ');
}
/**
 * Readable line for a queued booking, e.g. "change spool: Bambu PLA Red (120 g left)"
 * @param {string} method
 * @param {string} url
 * @param {object|null|undefined} body
 * @returns {string}
 */
function offlineOutboxLabel(method, url, body) {
  const [area, id] = url.split('?')[0].split('/');
  const b = body || {};
  const what = offlineOutboxSubject(area, id, b);
  const detail = offlineOutboxDetail(area, b);
  const verb = OFFLINE_OUTBOX_VERBS[method] || 'ändern';
  return `${OFFLINE_AREA_DE[area] || area} ${verb}${what ? `: ${what}` : ''}${detail ? ` (${detail})` : ''}`;
}
/**
 * Queue a booking without a server (called by api() in basics.js when the server is missing).
 * @param {string} method HTTP method
 * @param {string} url API path
 * @param {object|undefined} body content
 * @returns {boolean} true = queued (or already queued), false = not allowed or full
 */
function offlineQueue(method, url, body) {
  if (!feat('offline') || !offlineOutboxAllowed(method, url)) return false;
  const l = offlineOutboxGet();
  if (l.length >= OFFLINE_OUTBOX_MAX_ENTRIES) return false;
  // same booking typed again (window stayed open)? don't queue twice
  const sig = JSON.stringify([method, url, body || null]);
  if (l.some((x) => JSON.stringify([x.method, x.url, x.body]) === sig)) return true;
  l.push({ method: /** @type {ComfortOutboxEntry['method']} */ (method), url, body: body || null, at: new Date().toISOString(), label: offlineOutboxLabel(method, url, body),
    places: locRemember(body) });
  offlineOutboxSet(l);
  offlineMark('?');
  offlineOutboxWatch();
  return true;
}
const OFFLINE_OUTBOX_RECHECK_MS = 20000; // how often to ask whether the server is back
const OFFLINE_OUTBOX_SNOOZE_MS = 10 * 60000; // "later" → do not ask again for 10 minutes
const OFFLINE_OUTBOX_ERROR_DIALOG_DELAY_MS = 300; // first let the accept window close
let offlineOutboxTimer = null, offlineOutboxAsking = false;
/** End the regular asking of the server. @returns {void} */
const offlineOutboxStopWatching = () => {
  clearInterval(offlineOutboxTimer);
  offlineOutboxTimer = null;
};
/** Is the server back? Then offer the accept window. @returns {Promise<void>} */
async function offlineOutboxCheckServer() {
  if (!offlineOutboxGet().length) { offlineOutboxStopWatching(); return; }
  try {
    const response = await fetch('/api/version', { cache: 'no-store' });
    if (response.ok && !apiSwHeader(response, 'offline')) offlineOutboxAsk();
  } catch { /* server still gone – try again next time */ }
}
/** Ask regularly as long as something is queued. @returns {void} */
function offlineOutboxWatch() {
  if (offlineOutboxTimer || !offlineOutboxGet().length) return;
  offlineOutboxTimer = setInterval(offlineOutboxCheckServer, OFFLINE_OUTBOX_RECHECK_MS);
}
let offlineOutboxSnooze = 0;
/**
 * Content of the accept window: all queued bookings to select and deselect.
 * @param {ComfortOutboxEntry[]} list
 * @returns {string} HTML
 */
function offlineOutboxListHtml(list) {
  const when = (iso) => fmtDateTime(iso, { withoutYear: true });
  return `<p class="small" data-css="margin-top:0">Der Server war nicht erreichbar, du hast auf diesem Gerät gebucht. Übernehmen? Was
    inzwischen an anderer Stelle geändert wurde, kann überschrieben werden. Im Zweifel abwählen.</p>
      <div class="card">${list.map((x, i) => `<label class="item" data-css="padding:6px 10px"><input type="checkbox" data-obx="${i}" checked><span class="grow small">${esc(
        x.label)}<div class="line2">${when(x.at)}</div></span></label>`).join('')}</div>`;
}
/**
 * Send one queued booking.
 * @param {ComfortOutboxEntry} entry
 * @returns {Promise<{ offline?: boolean, error?: string }>} empty = accepted; offline = server gone again (api then queues)
 */
async function offlineOutboxSendOne(entry) {
  try {
    await locCatchUp(entry.body, entry.places);
    // send the time of queuing along: two identical prints recorded offline are two prints, not a double-click double booking (F9e-01)
    const url = entry.method === 'POST' && entry.at ? `${entry.url}${entry.url.includes('?') ? '&' : '?'}queued_at=${encodeURIComponent(entry.at)}` : entry.url;
    await apiBookOnce(entry.method, url, entry.body || undefined);
    return {};
  } catch (e) {
    if (e.queued) return { offline: true };
    return { error: `${entry.label}: ${e.message}` };
  }
}
/**
 * Send the selected bookings in order. If the server goes away meanwhile, these
 * and all following selected ones stay queued; deselected ones count as discarded.
 * @param {ComfortOutboxEntry[]} list
 * @param {Set<number>} picked indices of the selected entries
 * @returns {Promise<{ sent: number, keep: ComfortOutboxEntry[], errors: string[] }>}
 */
async function offlineOutboxReplay(list, picked) {
  const keep = [], errors = [];
  let sent = 0;
  for (let i = 0; i < list.length; i++) {
    if (!picked.has(i)) continue;
    const result = await offlineOutboxSendOne(list[i]);
    if (result.offline) { keep.push(...list.slice(i).filter((_, j) => picked.has(i + j))); break; } // offline again
    if (result.error) errors.push(result.error); else sent++;
  }
  return { sent, keep, errors };
}
/** List rejected bookings in their own window. @param {string[]} errors @returns {void} */
function offlineOutboxShowErrors(errors) {
  formOpenModal({ title: 'Nicht übernommen', body: `<div class="small">${errors.map((t) => `<div>✗ ${esc(t)}</div>`).join('')}</div>`, submitLabel: 'OK', cancelLabel: 'Schließen',
    onSubmit() {} });
}
/** Accept the selected bookings, queue the rest again and redraw the page. @param {ComfortOutboxEntry[]} list @returns {Promise<void>} */
async function offlineOutboxSubmit(list) {
  const picked = new Set(/** @type {HTMLInputElement[]} */ ($$('[data-obx]')).filter((c) => c.checked).map((c) => Number(c.dataset.obx)));
  const { sent, keep, errors } = await offlineOutboxReplay(list, picked);
  offlineOutboxSet(keep);
  toast(`${sent} übernommen${errors.length ? `, ${errors.length} abgelehnt` : ''}${keep.length ? `, ${keep.length} weiter vorgemerkt` : ''}`);
  if (errors.length) setTimeout(() => offlineOutboxShowErrors(errors), OFFLINE_OUTBOX_ERROR_DIALOG_DELAY_MS);
  route();
}
/**
 * After confirmation discard all queued bookings.
 * @param {ComfortOutboxEntry[]} list
 * @returns {Promise<boolean>} true = close the window
 */
async function offlineOutboxDiscardAll(list) {
  if (!confirm(`${plural(list.length, 'Die 1 vorgemerkte Buchung', `Alle ${list.length} vorgemerkten Buchungen`)} verwerfen?`)) return false;
  offlineOutboxSet([]);
  toast('Vorgemerkte Buchungen verworfen');
  return true;
}
/** Server back: ask which queued bookings to accept @returns {void} */
function offlineOutboxAsk() {
  const list = offlineOutboxGet();
  if (!list.length || offlineOutboxAsking || (formModal && formModal.open) || Date.now() < offlineOutboxSnooze) return;
  offlineOutboxAsking = true;
  offlineOutboxStopWatching();
  formOpenModal({
    title: 'Server wieder da: vorgemerkte Buchungen', body: offlineOutboxListHtml(list),
    submitLabel: 'Ausgewählte übernehmen', cancelLabel: 'Später',
    onDelete: () => offlineOutboxDiscardAll(list),
    onSubmit: () => offlineOutboxSubmit(list),
  });
  // the "delete" button is called "discard all" here
  const deleteButton = $('#modal [data-delete]');
  if (deleteButton) deleteButton.textContent = 'Alle verwerfen';
  formAfterClose(() => {
    offlineOutboxAsking = false;
    if (offlineOutboxGet().length) { offlineOutboxSnooze = Date.now() + OFFLINE_OUTBOX_SNOOZE_MS; offlineOutboxWatch(); }
  });
}
