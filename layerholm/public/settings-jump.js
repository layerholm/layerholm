'use strict';
/* Layerholm – Jump targets into the settings: links with a group, field and printer parameter open exactly the
   right place (expand the group, expand the printer card if needed, scroll there, briefly highlight the field).
   Format: g = key of the group (grpOpen in settings.js, e.g. the printers, storage, power, notify or backup group),
   f = field or section (looked up as the jump-target data attribute, then id, then name), printer = ID of the printer
   (printer card under Settings › Printers; f is then looked up in that card).
   Server messages (lib/core/status.js, notifications) write the same format as fixed text.
   Provides: jumpTarget, jumpLinkHtml, jumpRead, jumpRun
   Depends on: basics.js ($, $$, esc); at runtime settings.js (renderSettings calls jumpRun) and jump-page.js (jumpMissing, jumpArrived).
   Classic script: all top-level names are global (other scripts use them) – do not rename. */
// Prefix: jump – global names in this file are called jump… or JUMP_… (tools/global-names.mjs checks this)

// allowed characters: the values end up in CSS selectors, so only letters, digits, hyphen and underscore
const JUMP_KEY_RE = /^[a-z0-9_-]{1,40}$/i;
const JUMP_FIELD_RE = /^[a-z0-9_.-]{1,60}$/i;
const JUMP_SEARCH_MS = 120; // sections loaded later ("Loading …") appear later – so check this often …
const JUMP_SEARCH_ATTEMPTS = 30; // … and this long (a good 3.5 s)
const JUMP_FLASH_MS = 3000; // the target stays highlighted this long (animation in style.css)
const JUMP_GAP_PX = 8; // air between a target and the header or the bar
const JUMP_SETTLE_MS = 150, JUMP_SETTLE_ROUNDS = 30; // for about 4.5 s the target is put back when content that loads later moves it
const JUMP_SMOOTH_ROUNDS = 4; // the smooth scroll to the target takes about this long
const JUMP_SINGLE = 'input, select, textarea, button, a, label'; // one field: centered. A form, card or group starts at the top.

/**
 * Address of a jump target into the settings.
 * @param {string} group key of the group (e.g. the printers group)
 * @param {string} [fieldId=''] field or section (jump-target attribute, id or name)
 * @param {number|string|null} [printer=null] printer ID (printer card)
 * @returns {string} e.g. the settings jump address with group, field and printer parameters
 */
function jumpTarget(group, fieldId = '', printer = null) {
  const parts = [`g=${encodeURIComponent(group)}`];
  if (fieldId) parts.push(`f=${encodeURIComponent(fieldId)}`);
  if (printer) parts.push(`printer=${encodeURIComponent(String(printer))}`);
  return `#settings?${parts.join('&')}`;
}
/**
 * Link to a jump target (text is escaped).
 * @param {string} text visible text, e.g. "Settings › Power"
 * @param {string} group key of the group
 * @param {string} [fieldId='']
 * @param {number|string|null} [printer=null]
 * @returns {string} HTML
 */
const jumpLinkHtml = (text, group, fieldId = '', printer = null) => `<a href="${jumpTarget(group, fieldId, printer)}">${esc(text)}</a>`;
/**
 * Reads a jump target from the query of the address; invalid parts are dropped.
 * @param {URLSearchParams|null|undefined} params query behind the settings page address
 * @returns {{ g: string, f: string, printer: number|null }|null} null = no (valid) target
 */
function jumpRead(params) {
  if (!params || typeof params.get !== 'function') return null;
  // old links carry the old group name and the parameter "drucker" (mails, notifications): both are still read
  const g = legacyValue('settingsGroup', String(params.get('g') || '')), f = legacyValue('jumpField', String(params.get('f') || ''));
  const d = Number(legacyPrinterParam(params));
  const printer = Number.isInteger(d) && d > 0 ? d : null;
  if (!JUMP_KEY_RE.test(g) && !printer) return null;
  return { g: JUMP_KEY_RE.test(g) ? g : 'printer', f: JUMP_FIELD_RE.test(f) ? f : '', printer };
}
/** Finds the target element in an area: jump-target attribute, id, then name. @param {ParentNode} area @param {string} fieldId @returns {HTMLElement|null} */
function jumpFind(area, fieldId) {
  if (!fieldId) return null;
  return /** @type {HTMLElement|null} */ (area.querySelector(`[data-jump="${fieldId}"]`) || area.querySelector(`#${CSS.escape(fieldId)}`)
    || area.querySelector(`[name="${fieldId}"]`));
}
/** Expands what is folded around an element: <details>, filters behind their button and rows that a button opens (aria-controls). @param {HTMLElement} el @returns {void} */
function jumpExpand(el) {
  for (let d = el.closest('details'); d; d = d.parentElement && d.parentElement.closest('details')) {
    /** @type {HTMLDetailsElement} */ (d).open = true;
  }
  if (!el.checkVisibility()) /** @type {HTMLElement|null} */ (el.closest('.filt:not(.open), .shop-add:not(.open)')?.querySelector('.filt-btn'))?.click();
  const folded = el.closest('[hidden][id]');
  if (folded) /** @type {HTMLElement|null} */ (document.querySelector(`[aria-controls="${folded.id}"]`))?.click();
}
/**
 * Area of the target: printer card (if given and present), otherwise the group.
 * @param {{ g: string, printer: number|null }} target
 * @returns {HTMLElement|null}
 */
function jumpArea(target) {
  const card = target.printer ? $(`[data-prnfold="${target.printer}"]`) || $(`form[data-prn="${target.printer}"]`) : null;
  return /** @type {HTMLElement|null} */ (card || $(`.set-grp[data-grp="${target.g}"]`));
}
/** Keeps a target clear of the header at the top and of a bar at the bottom of the window. @param {HTMLElement} el @returns {void} */
function jumpMargins(el) {
  const bar = $('.tabbar')?.getBoundingClientRect(), head = $('.topbar');
  const covers = head && getComputedStyle(head).position !== 'relative'; // a header that scrolls away takes no room
  el.style.scrollMarginTop = `${(covers ? head.offsetHeight : 0) + JUMP_GAP_PX}px`;
  el.style.scrollMarginBottom = `${(bar && bar.top > innerHeight / 2 ? bar.height : 0) + JUMP_GAP_PX}px`; // on a PC the bar stands at the side
}
/** Puts a target into view: a whole form or card with its beginning below the header. @param {HTMLElement} el @param {ScrollBehavior} behavior @returns {void} */
function jumpScroll(el, behavior) {
  jumpMargins(el);
  el.scrollIntoView({ behavior, block: el.matches(JUMP_SINGLE) ? 'center' : 'start' });
}
/** Takes the mark of the last target away (set while one is marked). @type {() => void} */
let jumpUnmark = () => {};
/** Marks a target for a moment. A tap or a key takes the mark away at once. @param {HTMLElement} el @returns {void} */
function jumpMark(el) {
  jumpUnmark();
  const marked = el;
  const ends = ['pointerdown', 'keydown', 'input'];
  marked.classList.add('jump-target');
  /** Take the mark away and stop listening. @returns {void} */
  const off = () => {
    clearTimeout(timer);
    marked.classList.remove('jump-target');
    ends.forEach((type) => window.removeEventListener(type, off, true));
  };
  // while the guided tour runs the mark stays as long as the step: the tour takes it away (tour.js)
  const held = 'touring' in document.documentElement.dataset;
  const timer = held ? 0 : setTimeout(off, JUMP_FLASH_MS);
  if (!held) ends.forEach((type) => window.addEventListener(type, off, { capture: true, passive: true }));
  jumpUnmark = off;
}
/** Puts keyboard and screen reader on the target; an element that takes no focus gets it for this once. @param {HTMLElement} el @returns {void} */
function jumpFocus(el) {
  const target = /** @type {HTMLElement} */ (el.matches('details') ? el.querySelector('summary') || el : el);
  if (!target.matches('input, select, textarea, button, a[href], summary, [tabindex]')) {
    target.setAttribute('tabindex', '-1');
    target.addEventListener('blur', () => target.removeAttribute('tabindex'), { once: true });
  }
  target.focus({ preventScroll: true });
}
/** Upper edge of a target in the window. @param {HTMLElement} el @returns {number} */
const jumpEdgeTop = (el) => el.getBoundingClientRect().top;
/** Lets the target of the last jump go (set while one is kept in view). @type {() => void} */
let jumpRelease = () => {};
/**
 * Puts the target back again and again for a moment: content that loads later moves it, and the browser's scroll anchoring moves the page
 * after it. A page that draws itself again replaces the target: then it is looked up and marked again. Stops as soon as the person touches
 * the page or goes to another one. Whoever only moves the page (scroll bar) is not pulled back: the target itself stays where it was.
 * @param {HTMLElement} first
 * @param {() => HTMLElement|null} [again] finds the target in a page drawn anew
 * @returns {void}
 */
function jumpKeep(first, again) {
  jumpRelease();
  let rounds = 0, el = first, held = false, place = NaN, top = NaN;
  /** Stop putting the target back. @returns {void} */
  const stop = () => clearInterval(timer);
  jumpRelease = stop;
  ['wheel', 'touchstart', 'keydown', 'pointerdown', 'hashchange'].forEach((type) => window.addEventListener(type, stop, { once: true, passive: true }));
  const timer = setInterval(() => {
    if (!el.isConnected) {
      el = again?.();
      if (el) jumpMark(el);
    }
    if (!el || ++rounds > JUMP_SETTLE_ROUNDS) return stop();
    if (rounds <= JUMP_SMOOTH_ROUNDS) return; // the first, smooth scroll is done by then
    const now = Math.round(jumpEdgeTop(el) + scrollY); // its place in the page, wherever the page is scrolled to
    if (held && now === place) return;
    held = now === place && jumpEdgeTop(el) === top; // the last correction has held for a round
    place = now;
    if (!held) jumpScroll(el, 'auto');
    top = jumpEdgeTop(el);
  }, JUMP_SETTLE_MS);
}
/**
 * Scrolls to the target, marks it for a moment and puts the focus on it.
 * @param {HTMLElement} el
 * @param {() => HTMLElement|null} [again] finds the target in a page drawn anew
 * @returns {void}
 */
function jumpShow(el, again) {
  jumpExpand(el);
  if (typeof grpCloseAround === 'function') grpCloseAround(el); // settings: only the way to the target stays open
  const seen = jumpSeen(el);
  jumpScroll(seen, matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth');
  jumpKeep(seen, again && (() => jumpSeen(again())));
  jumpMark(seen);
  jumpFocus(el);
  jumpArrived(seen);
}
/** What one sees of a target: a hidden file input is its label. @param {HTMLElement|null} el @returns {HTMLElement|null} */
const jumpSeen = (el) => /** @type {HTMLElement|null} */ (el?.closest('label') || el);
/** Sections of the settings that exist only while a function is on: field → function. */
const JUMP_SECTION_NEEDS = { 'api-settings': 'api_keys', 'lp-settings': 'label_printer', 'metrics-settings': 'prometheus', 'xf-set': 'custom_fields',
  'tl-form': 'timelapse', 'smoke-form': 'smoke_alarm', 'receipt-archive-settings': 'receipt_archive', 'tg-group-box': 'tg_group', 'tg-book-box': 'tg_booking' };
/**
 * Target in a switched-off function (its group is hidden or its section is not drawn): say which function is missing and go to its switch.
 * @param {HTMLElement|null} area
 * @param {string} [fieldId='']
 * @returns {boolean} true = the jump was redirected
 */
function jumpToSwitch(area, fieldId = '') {
  const hidden = area && area.hidden ? (area.dataset.need || '').split(',')[0] : '';
  const section = JUMP_SECTION_NEEDS[fieldId];
  const key = hidden || (section && !feat(section) ? section : '');
  if (!key) return false;
  toast(`Dafür ist die Funktion „${featTitle(key, key)}“ ausgeschaltet. Hier schaltest du sie ein.`);
  location.hash = jumpTarget('features', `f_${key}`);
  return true;
}
/**
 * The element of a target in its group. Without admin right the same thing can stand in another group (the bottom bar under „Mein Konto“).
 * @param {HTMLElement|null} group null = this account does not see the group
 * @param {string} fieldId
 * @returns {HTMLElement|null}
 */
function jumpInGroup(group, fieldId) {
  if (!fieldId) return group;
  return (group && jumpFind(group, fieldId)) || (isAdmin() ? null : jumpFind(document.getElementById('view'), fieldId));
}
/**
 * Runs a jump target on the drawn settings page. Retries a few times because some sections are only loaded
 * later; if it does not find the field, it at least shows the group or printer card.
 * @param {{ g: string, f: string, printer: number|null }} target
 * @param {number} [attempt=0]
 * @returns {void}
 */
function jumpRun(target, attempt = 0) {
  // take the query out of the address: the same link jumps again on the next tap (hashchange)
  if (!attempt && location.hash.includes('?')) history.replaceState(null, '', '#settings');
  const area = jumpArea(target);
  if (jumpToSwitch(area, target.f)) return;
  if (area) jumpExpand(area); // also hits the group or printer card itself (closest includes it)
  const el = jumpInGroup(area && !area.hidden ? area : null, target.f);
  if (el) jumpExpand(el);
  const found = el && jumpSeen(el).checkVisibility() ? el : null; // drawn but not shown is not there either
  // only after drawing: route() scrolls to the top afterwards
  if (found) { setTimeout(() => jumpShow(found, () => jumpRefind(target)), attempt ? 0 : JUMP_SEARCH_MS); return; }
  if (attempt >= JUMP_SEARCH_ATTEMPTS && target.printer && area && !area.hidden) { jumpShow(area); return; } // the card of that printer
  if (attempt >= JUMP_SEARCH_ATTEMPTS) { void jumpMissing((!area || area.hidden) && !isAdmin() ? 'admin-place' : target.f || target.g); return; }
  setTimeout(() => jumpRun(target, attempt + 1), JUMP_SEARCH_MS);
}
/** The target in settings that were drawn anew. @param {{ g: string, f: string, printer: number|null }} target @returns {HTMLElement|null} */
function jumpRefind(target) {
  const area = jumpArea(target);
  return area && (target.f ? jumpFind(area, target.f) : area);
}
