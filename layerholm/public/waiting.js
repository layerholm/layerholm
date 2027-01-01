'use strict';
/* Layerholm – the list „Wartet auf dich“ (function "waiting_list", server: lib/core/waiting.js): page #waiting, rows also in the
   tile on the dashboard (glance.js), number on the menu entry, and the highlight on the page an entry leads to.
   The server computes the list from the real state; only a cleared plate is ticked off here. */
// Prefix: waiting – global names in this file are called waiting… or WAITING_… (tools/global-names.mjs checks this)

/** @typedef {{ url: string, before: string|null }} WaitingDone  a button on the entry (desiccant.js) */
/** @typedef {{ key: string, text: string, link: string, source?: string, since: string|null, pressing: boolean, snooze: boolean,
 *   done?: WaitingDone, clear?: number, stop?: string }} WaitingItem */
/** @typedef {{ items: WaitingItem[], count: number, failed: string[], snoozed: number }} WaitingData */

const WAITING_RELOAD_MS = 30000, WAITING_FIND_MS = 100, WAITING_FIND_TRIES = 20;
const WAITING_MIN_MS = 60000, WAITING_MIN_PER_H = 60, WAITING_H_PER_DAY = 24;
/** Where an entry is on its page: route → { parameter of the link: element to highlight } */
const WAITING_SPOTS = {
  maintenance: { task: (v) => $(`[data-mdone="${v}"]`)?.closest('.item') },
  repairs: { case: (v) => $(`[data-rep="${v}"]`) },
  wishes: { id: (v) => $(`#wish-card-${v}`) },
  printer: { job: (v) => $(`[data-jdel="${v}"]`)?.closest('.job-card') },
  humidity: { loc: (v) => $(`[data-hloc="${v}"]`) },
};
let waitingTimer = 0;

/** May this account settle anything? „Nur ansehen“ cannot. @returns {boolean} */
const waitingOn = () => feat('waiting_list') && !!me && !viewerOnly();

/**
 * „seit 3 Tagen“; empty without a time or for one in the future.
 * @param {string|null} since ISO time
 * @returns {string}
 */
function waitingSince(since) {
  const minutes = Math.floor((Date.now() - Date.parse(since || '')) / WAITING_MIN_MS);
  if (!(minutes >= 0)) return '';
  if (!minutes) return 'seit gerade eben';
  if (minutes < WAITING_MIN_PER_H) return plural(minutes, 'seit 1 Minute', `seit ${minutes} Minuten`);
  const hours = Math.floor(minutes / WAITING_MIN_PER_H);
  if (hours < WAITING_H_PER_DAY) return plural(hours, 'seit 1 Stunde', `seit ${hours} Stunden`);
  const days = Math.floor(hours / WAITING_H_PER_DAY);
  return plural(days, 'seit 1 Tag', `seit ${days} Tagen`);
}

/** The kinds of the day sheet: sign, heading and the sources (server: waiting-sources.js) that belong to it. The colour is in style.css. */
const WAITING_KINDS = [
  { kind: 'printer', icon: 'printer', title: 'Drucker und Drucke', sources: ['printers', 'hotends', 'slots', 'jobs', 'ratings', 'reprint'] },
  { kind: 'wish', icon: 'wishes', title: 'Wünsche', sources: ['wishes'] },
  { kind: 'date', icon: 'calendar', title: 'Termine', sources: ['overdue', 'pickup'] },
  { kind: 'care', icon: 'maintenance', title: 'Wartung', sources: ['maintenance', 'defects', 'desiccant', 'desiccant_units'] },
  { kind: 'stock', icon: 'stock', title: 'Material', sources: ['reorders', 'heavier', 'lent', 'humidity'] },
  { kind: 'office', icon: 'invoices', title: 'Angebote, Rechnungen, Sicherung', sources: ['offers', 'dunning', 'backup'] },
];
/** The kind of an entry; a source without one counts as printer matter. @param {{ source?: string }} item */
const waitingKind = (item) => WAITING_KINDS.find((k) => k.sources.includes(item.source || '')) || WAITING_KINDS[0];

/**
 * One section of the day sheet: sign and heading, then its entries.
 * @param {string} kind
 * @param {string} icon
 * @param {string} title
 * @param {WaitingItem[]} items
 * @returns {string} HTML
 */
const waitingSectionHtml = (kind, icon, title, items) => (items.length
  ? `<section class="waiting-group kind-${kind}" aria-label="${title}"><h2 class="waiting-head"><span class="waiting-sign" aria-hidden="true">${iconHtml(icon)}</span> ${title}
    <span class="small muted">${items.length}</span></h2><div class="card">${items.map(waitingRowHtml).join('')}</div></section>` : '');

/** The day sheet: what is urgent first, then one section per kind. @param {WaitingItem[]} items @returns {string} HTML */
function waitingSheetHtml(items) {
  const rest = items.filter((i) => !i.pressing);
  return waitingSectionHtml('urgent', '⚠', 'Dringend', items.filter((i) => i.pressing))
    + WAITING_KINDS.map((k) => waitingSectionHtml(k.kind, k.icon, k.title, rest.filter((i) => waitingKind(i) === k))).join('');
}

/** „Später erinnern“: a clock on a narrow screen, the words on a wide one (style.css). @param {string} key @returns {string} HTML */
const waitingLaterHtml = (key) => `<button type="button" class="btn sm wait-later" data-wsnooze="${esc(key)}" aria-label="Später erinnern"
  title="Später erinnern">${iconHtml('clock')}<span>Später erinnern</span></button>`;

/**
 * One entry: the sentence leads to the place, the button puts it off.
 * @param {WaitingItem} item
 * @returns {string} HTML
 */
function waitingRowHtml(item) {
  const since = waitingSince(item.since);
  const kind = waitingKind(item);
  return `<div class="item waiting-row kind-${kind.kind}"><a class="grow tap-row waiting-link" href="${esc(item.link)}">
    <span class="waiting-sign" title="${kind.title}" aria-hidden="true">${iconHtml(kind.icon)}</span><span class="grow">${
    item.pressing ? '<span class="pill defective">Dringend</span> ' : ''}${esc(item.text)}${since ? `<div class="line2 small muted">${since}</div>` : ''}</span>
    <span class="chev-r" aria-hidden="true">›</span></a>${item.done ? `<button type="button" class="btn sm" data-wdone="${esc(item.done.url)}" data-before="${
      esc(item.done.before || '')}">Gewechselt</button>` : ''}${item.clear ? `<button type="button" class="btn sm" data-wclear="${esc(item.key)}">Erledigt</button>` : ''}${
    item.stop ? `<button type="button" class="btn sm" data-wstop="${esc(item.stop)}">Nicht mehr bestellen</button>` : ''}${
    item.snooze ? waitingLaterHtml(item.key) : ''}</div>`;
}

/**
 * Whole page: what could not be read, the entries or a friendly line, and what was put off.
 * @param {WaitingData} d
 * @returns {string} HTML
 */
function waitingPageHtml(d) {
  const failed = d.failed.length ? `<div class="info-box small" data-css="display:block;margin-bottom:8px">Nicht geladen: ${d.failed.map(esc).join(', ')}.
    Der Rest steht unten.</div>` : '';
  const list = d.items.length ? waitingSheetHtml(d.items)
    : illustrationsEmptyHtml(d.failed.length || d.snoozed ? 'Sonst wartet gerade nichts auf dich.' : 'Gerade wartet nichts auf dich. Schönen Tag!');
  const away = d.snoozed ? `<p class="small muted">${plural(d.snoozed, '1 Punkt hast du', `${d.snoozed} Punkte hast du`)} auf später gelegt.
    <button type="button" class="linkbtn" id="waiting-all">Jetzt zeigen</button></p>` : '';
  return failed + list + away;
}

/** „Nicht mehr bestellen“, with a way back. @param {string} key @param {() => any} again redraw @returns {Promise<void>} */
async function waitingStop(key, again) {
  /** Store it, then redraw. @param {boolean} stopped */
  const store = async (stopped) => { await api('POST', 'order/stopped', { key, stopped }); await again(); void waitingUpdateBadge(); };
  try { await store(true); } catch (e) { fail(e); return; }
  actionToast('Layerholm schlägt die Sorte nicht mehr vor', 'Rückgängig', () => store(false));
}

/**
 * Wire the buttons „Später erinnern“ and „Jetzt zeigen“.
 * @param {() => any} again redraw
 * @returns {void}
 */
function waitingWire(again) {
  /** Send a change and redraw. @param {'POST'|'DELETE'} method @param {object} [body] @param {string} [path] */
  const send = async (method, body, path = 'waiting/snooze') => {
    try { await api(method, path, body); } catch (e) { fail(e); }
    await again();
    void waitingUpdateBadge();
  };
  $$('[data-wsnooze]', view).forEach((b) => b.addEventListener('click', lockedClick(() => send('POST', { key: b.dataset.wsnooze }))));
  $$('[data-wclear]', view).forEach((b) => b.addEventListener('click', lockedClick(() => send('POST', { key: b.dataset.wclear }, 'waiting/cleared'))));
  $$('[data-wstop]', view).forEach((b) => b.addEventListener('click', lockedClick(() => waitingStop(b.dataset.wstop || '', again))));
  $('#waiting-all', view)?.addEventListener('click', lockedClick(() => send('DELETE')));
  $$('[data-wdone]', view).forEach((b) => b.addEventListener('click', lockedClick(() => desiccantChanged(b, again).catch(fail))));
}

/** Show the number on the tab of the bar, the menu entry on the left and the tile under "Mehr". @param {number} count @returns {void} */
function waitingBadgesShow(count) {
  $$('#wait-badge, [data-wait-badge]').forEach((b) => { b.textContent = count ? String(count) : ''; b.hidden = !count; });
  toolbarTileNumbers();
}

/** Fetch the number from the server. @returns {Promise<void>} */
async function waitingUpdateBadge() {
  if (!waitingOn()) return waitingBadgesShow(0);
  try { waitingBadgesShow(Number((await api('GET', 'waiting/count')).count) || 0); } catch { /* only a hint – again next time */ }
}

/** Reload the page while it is open and visible. @returns {void} */
function waitingReloadLater() {
  clearTimeout(waitingTimer);
  waitingTimer = setTimeout(() => {
    if (location.hash !== '#waiting') return;
    if (document.hidden || formModal.open) waitingReloadLater(); else void renderWaiting().catch(() => waitingReloadLater());
  }, WAITING_RELOAD_MS);
}

/** Page „Wartet auf dich“. @returns {Promise<void>} */
async function renderWaiting() {
  routerSetTitle('Wartet auf dich');
  /** @type {WaitingData} */
  const d = await api('GET', 'waiting');
  if (location.hash.split('?')[0] !== '#waiting') return; // left while the answer was on its way: do not draw over the next page
  routerSetTopinfo(d.count ? `${d.count} offen` : '');
  view.innerHTML = waitingPageHtml(d);
  waitingWire(renderWaiting);
  waitingBadgesShow(d.count);
  waitingReloadLater();
}
ROUTES['waiting'] = renderWaiting;

/**
 * After a page was drawn: refresh the number and highlight the entry the address points at.
 * @param {string} name route
 * @param {string} [query] part of the address after "?"
 * @returns {void}
 */
function waitingRouted(name, query) {
  if (name !== 'waiting') void waitingUpdateBadge();
  const spots = Object.hasOwn(WAITING_SPOTS, name) && query ? Object.entries(WAITING_SPOTS[name]) : [];
  for (const [param, find] of spots) {
    const value = new URLSearchParams(query).get(param);
    if (value) waitingFind(() => find(CSS.escape(value)), WAITING_FIND_TRIES);
  }
}

/** Long lists are drawn in pieces: look again for a moment. @param {() => Element|null|undefined} find @param {number} tries @returns {void} */
function waitingFind(find, tries) {
  const el = find();
  if (el) jumpShow(/** @type {HTMLElement} */ (el));
  else if (tries > 0) setTimeout(() => waitingFind(find, tries - 1), WAITING_FIND_MS);
}
