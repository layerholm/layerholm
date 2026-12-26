'use strict';
/* Layerholm – Jump targets into the settings: links with a group, field and printer parameter open exactly the
   right place (expand the group, expand the printer card if needed, scroll there, briefly highlight the field).
   Format: g = key of the group (grpOpen in settings.js, e.g. the printers, storage, power, notify or backup group),
   f = field or section (looked up as the jump-target data attribute, then id, then name), printer = ID of the printer
   (printer card under Settings › Printers; f is then looked up in that card).
   Server messages (lib/core/status.js, notifications) write the same format as fixed text.
   Provides: jumpTarget, jumpLinkHtml, jumpRead, jumpRun
   Depends on: basics.js ($, $$, esc); at runtime settings.js (renderSettings calls jumpRun).
   Classic script: all top-level names are global (other scripts use them) – do not rename. */
// Prefix: jump – global names in this file are called jump… or JUMP_… (tools/global-names.mjs checks this)

// allowed characters: the values end up in CSS selectors, so only letters, digits, hyphen and underscore
const JUMP_KEY_RE = /^[a-z0-9_-]{1,40}$/i;
const JUMP_FIELD_RE = /^[a-z0-9_.-]{1,60}$/i;
const JUMP_SEARCH_MS = 120; // sections loaded later ("Loading …") appear later – so check this often …
const JUMP_SEARCH_ATTEMPTS = 30; // … and this long (a good 3.5 s)
const JUMP_FLASH_MS = 2600; // the target stays highlighted this long (animation in style.css)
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
/** Expands all surrounding <details> of an element (group, printer card, subsections). @param {HTMLElement} el @returns {void} */
function jumpExpand(el) {
  for (let d = el.closest('details'); d; d = d.parentElement && d.parentElement.closest('details')) {
    /** @type {HTMLDetailsElement} */ (d).open = true;
  }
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
/** Puts a target into view: a whole form or card with its beginning below the header. @param {HTMLElement} el @param {ScrollBehavior} behavior @returns {void} */
function jumpScroll(el, behavior) {
  el.classList.add('jump-anchor');
  el.scrollIntoView({ behavior, block: el.matches(JUMP_SINGLE) ? 'center' : 'start' });
}
/**
 * Puts the target back again and again for a moment: content that loads later moves it, and the browser's scroll anchoring moves the page
 * after it. Stops as soon as the person touches the page.
 * @param {HTMLElement} el
 * @returns {void}
 */
function jumpKeep(el) {
  let rounds = 0;
  /** Stop putting the target back. @returns {void} */
  const stop = () => clearInterval(timer);
  ['wheel', 'touchstart', 'keydown', 'pointerdown'].forEach((type) => window.addEventListener(type, stop, { once: true, passive: true }));
  const timer = setInterval(() => {
    if (!el.isConnected || ++rounds > JUMP_SETTLE_ROUNDS) return stop();
    if (rounds > JUMP_SMOOTH_ROUNDS) jumpScroll(el, 'auto'); // the first, smooth scroll is done by then
  }, JUMP_SETTLE_MS);
}
/** Scrolls to the target and briefly highlights it (input fields get focus without scrolling again). @param {HTMLElement} el @returns {void} */
function jumpShow(el) {
  jumpExpand(el);
  jumpScroll(el, 'smooth');
  jumpKeep(el);
  const marked = /** @type {HTMLElement} */ (el.closest('label') || el);
  marked.classList.add('jump-target');
  setTimeout(() => marked.classList.remove('jump-target'), JUMP_FLASH_MS);
  if (el instanceof HTMLInputElement || el instanceof HTMLSelectElement || el instanceof HTMLTextAreaElement) el.focus({ preventScroll: true });
}
/** Sections of the settings that exist only while a function is on: field → function. */
const JUMP_SECTION_NEEDS = { 'api-settings': 'api_keys', 'lp-settings': 'label_printer', 'metrics-settings': 'prometheus', 'xf-set': 'custom_fields',
  'tl-form': 'timelapse', 'smoke-form': 'smoke_alarm', 'receipt-archive-settings': 'receipt_archive', 'tg-group-box': 'tg_group' };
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
  const el = area && jumpFind(area, target.f);
  // only after drawing: route() scrolls to the top afterwards
  if (el || attempt >= JUMP_SEARCH_ATTEMPTS || (area && !target.f)) {
    setTimeout(() => { if (el || area) jumpShow(el || area); }, attempt ? 0 : JUMP_SEARCH_MS);
    return;
  }
  setTimeout(() => jumpRun(target, attempt + 1), JUMP_SEARCH_MS);
}
