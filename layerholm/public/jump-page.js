'use strict';
/*
 * Layerholm – the one way to lead somebody to a place in the app (help, search, switches, guided tour): open the address, open what is
 * folded, scroll there, mark the place. An address names the place with „f=“ (data-jump, id or name), „f=page“ stands for the top of a page.
 * A place that is not there is answered with a note that says why and where to go.
 * Provides: jumpGo, jumpGuided, jumpPage, jumpMissing.
 * Depends on: settings-jump.js (jumpFind, jumpShow, jumpExpand, jumpRead, jumpTarget), feature-switches.js (feat, featTitle, featSwitchHtml,
 * viewerOnly), basics.js (api, byRole, isAdmin, $, esc); at runtime router.js (route), stock-basics.js (printersReal).
 */
// Prefix: jump – global names in this file are called jump… or JUMP_… (tools/global-names.mjs checks this)

/** Name of the place „the page itself“. */
const JUMP_PAGE = 'page';

/**
 * What a place needs to be there: f = feature, a = admin only, w = not for „Nur ansehen“, p = a printer, d = some data (words).
 * @typedef {{ f?: string, a?: boolean, w?: boolean, p?: boolean, d?: string }} JumpNeed
 * @type {Record<string, JumpNeed>}
 */
const JUMP_NEEDS = {
  'admin-place': { a: true },
  'acc-ext': { a: true },
  'acc-https': { a: true },
  wallpaper: { a: true },
  nograms: { d: 'es Drucke ohne Gramm gibt' },
  'tg-group-box': { d: 'du Telegram als Dienst gewählt hast' },
  'tg-book-box': { d: 'du Telegram als Dienst gewählt hast' },
  'purchase-receipt': { f: 'purchase_receipts', a: true, p: true },
  'printer-find': { f: 'network_search', a: true, p: true },
  'printer-diag': { f: 'diagnostics', a: true, p: true },
  'printer-sticker': { f: 'qr', w: true, p: true },
  'printer-note': { f: 'printer_memo', w: true, p: true },
  'b-emergency-stop': { f: 'emergency_stop', w: true, p: true },
  'ppow-box': { f: 'power_button', a: true, p: true, d: 'du dem Drucker eine Steckdose zugeordnet hast' },
  'nozzle-swap': { f: 'hotends', w: true, d: 'du eine verbaute Düse eingetragen hast' },
  'usr-add': { a: true },
  'st-update-check': { f: 'update_check', a: true },
  'legal-customers': { f: 'guest_gateway', a: true },
  'f-trait': { f: 'material_traits', d: 'im Lager Rollen mit einem Merkmal liegen, etwa Carbon oder matt' },
  'chnl-form': { f: 'sales_channels', a: true },
  'test-mode-card': { f: 'invoicing', a: true },
};

/**
 * The address with a place: an address that names none gets „the page itself“.
 * @param {string} address e.g. „#stock“
 * @returns {string}
 */
function jumpGuided(address) {
  const [name, query] = address.slice(1).split('?');
  const params = new URLSearchParams(query || '');
  if (name === 'help' || params.has('f') || params.has('do') || (name === 'settings' && (params.has('g') || params.has('printer')))) return address;
  return `${address}${query ? '&' : '?'}f=${JUMP_PAGE}`;
}

/** Who waits for the next marked place (the tour). @type {((el: HTMLElement) => void)|null} */
let jumpWaiting = null;

/**
 * Lead to a place.
 * @param {string} address „#page?f=place“ (any address of the app)
 * @returns {Promise<HTMLElement>} the marked element (the place, or the note that says why it is not there)
 */
function jumpGo(address) {
  return new Promise((resolve) => {
    jumpWaiting = resolve;
    const guided = jumpGuided(address);
    if (location.hash === guided) route(); else location.hash = guided;
  });
}

/** Tell whoever waits that this element is marked now. @param {HTMLElement} el @returns {void} */
function jumpArrived(el) {
  const waiting = jumpWaiting;
  jumpWaiting = null;
  waiting?.(el);
}

/** First element of the page that stands for „here“: a heading or a card that is not taller than the screen. @returns {HTMLElement} */
function jumpTop() {
  const found = /** @type {HTMLElement[]} */ ($$('#view .section-title, #view .card, #view h2, #view .empty, #view summary, #view .btn-row'));
  return found.find((el) => el.checkVisibility() && el.offsetHeight > 0 && el.offsetHeight <= innerHeight / 2) || $('#title');
}

/** What a tool started by „do=“ has opened: its window, or the bar of the selection. @returns {HTMLElement|null} */
function jumpOpened() {
  return /** @type {HTMLElement|null} */ (document.querySelector('dialog[open] h2, dialog[open] form, .sel-bar:not([hidden])'));
}

/** The element a place names, open and visible; null while it is not there. @param {string} place @returns {HTMLElement|null} */
function jumpLocate(place) {
  const view = document.getElementById('view');
  const el = place === JUMP_PAGE ? jumpTop() : jumpFind(view, place);
  if (!el) return null;
  jumpExpand(el);
  return el.checkVisibility() ? el : null;
}

/**
 * After a page is drawn: mark the place its address names.
 * @param {string} name route
 * @param {URLSearchParams} params query of the address as it was before the page was drawn
 * @param {() => boolean} current false = the person has moved on
 * @param {number} [attempt=0]
 * @returns {void}
 */
function jumpPage(name, params, current, attempt = 0) {
  const tool = params.has('do');
  if (!attempt) jumpForget(name);
  if (!tool && !params.has('f')) return;
  if (name === 'settings' && jumpRead(params)) return; // the settings lead there themselves
  const place = legacyValue('jumpField', params.get('f') || '');
  const el = tool ? jumpOpened() : jumpLocate(JUMP_FIELD_RE.test(place) ? place : JUMP_PAGE);
  if (!current()) return;
  if (el) { jumpShow(el, tool ? undefined : () => jumpLocate(place)); return; }
  if (attempt >= JUMP_SEARCH_ATTEMPTS) { void jumpMissing(tool ? params.get('do') : place); return; }
  setTimeout(() => jumpPage(name, params, current, attempt + 1), JUMP_SEARCH_MS);
}

/** Take „f“ out of the address: the same link leads there again on the next tap. @param {string} name route @returns {void} */
function jumpForget(name) {
  const [now, query] = location.hash.slice(1).split('?');
  const params = new URLSearchParams(query || '');
  if (now !== name || !params.has('f') || name === 'settings') return;
  params.delete('f');
  history.replaceState(null, '', `#${name}${params.size ? `?${params}` : ''}`);
}

/**
 * Why a place is not there: kind, words and the way there.
 * @param {string} place
 * @param {boolean} hasPrinter
 * @returns {[kind: string, html: string]}
 */
function jumpReason(place, hasPrinter) {
  const need = JUMP_NEEDS[place] || {};
  if (need.f && !feat(need.f)) return ['feature', `Dafür ist die Funktion <b>${esc(featTitle(need.f, need.f))}</b> ausgeschaltet.<br>${featSwitchHtml(
    jumpTarget('features', `f_${need.f}`))}`];
  if (need.a && !isAdmin()) return ['admin', 'Diese Stelle sieht nur ein Admin. Frag die Person, die Layerholm verwaltet.'];
  if (need.w && viewerOnly()) return ['role', 'Mit der Rolle „Nur ansehen“ siehst du diese Stelle nicht. Ein Admin kann deine Rolle ändern.'];
  if (need.p && !hasPrinter) return ['printer', `Dafür brauchst du zuerst einen Drucker.<br>${byRole(
    `<a href="${jumpTarget('printer', 'prn-add')}">Drucker einrichten</a>`, 'Ein Admin richtet ihn ein.')}`];
  if (need.d) return ['empty', `Das erscheint, sobald ${esc(need.d)}.`];
  // a button or a form that only changes things is not drawn for „Nur ansehen“
  if (viewerOnly()) return ['role', 'Mit der Rolle „Nur ansehen“ siehst du diese Stelle nicht. Ein Admin kann deine Rolle ändern.'];
  return ['unknown', 'Diese Stelle gibt es hier gerade nicht.'];
}

/** Put the note on the page and mark it. @param {string} kind @param {string} html @returns {void} */
function jumpNote(kind, html) {
  const view = document.getElementById('view');
  view.querySelector('.jump-note')?.remove();
  view.insertAdjacentHTML('afterbegin', `<div class="card card-pad jump-note" role="status" data-jump-reason="${kind}">${html}</div>`);
  jumpShow(/** @type {HTMLElement} */ (view.querySelector('.jump-note')));
}

/** Say on the page why the place is not there. @param {string} place @returns {Promise<void>} */
async function jumpMissing(place) {
  if (!JUMP_NEEDS[place]?.p) { jumpNote(...jumpReason(place, false)); return; }
  await api('GET', 'printer/list').then((printers) => jumpNote(...jumpReason(place, printersReal(printers).length > 0)), fail);
}

/** Links inside a part of the page that is marked with data-guide lead to their place. @param {MouseEvent} e @returns {void} */
function jumpFromClick(e) {
  const link = /** @type {HTMLElement} */ (e.target).closest?.('[data-guide] a[href^="#"]');
  if (!link || e.defaultPrevented || e.ctrlKey || e.metaKey || e.shiftKey || e.button) return;
  e.preventDefault();
  void jumpGo(link.getAttribute('href'));
}
document.addEventListener('click', jumpFromClick);
