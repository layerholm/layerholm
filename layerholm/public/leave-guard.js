'use strict';
/* Layerholm – input in a form of the page (settings, reply to a guest …) that is not saved yet: ask before another page takes its place.
   Windows (dialog) have their own question in forms.js, which runs first.
   Needs forms.js (formBackCounts, formChangesValue) and basics.js, whose api() reports every stored write as the event „layerholm:saved“.
   Prefix: leave */

const LEAVE_QUESTION = 'Du hast etwas eingetragen, das noch nicht gespeichert ist. Seite trotzdem verlassen?';
/** Forms that store nothing (search, scan code, calculator) or belong to the sign-in */
const LEAVE_FREE = '#more-q, #inflow-codeform, #i-codeform, #scaling-axes, #scaling-ratio, .auth-card';
/** Fields without a form count only in the settings and only as text: a choice there is stored at once */
const LEAVE_LOOSE = '.set-grp textarea, .set-grp input:is([type=text], [type=number], [type=password], [type=email], [type=url], [type=tel], :not([type]))';
/** How often and how long to look for a field of a part that loads later */
const LEAVE_TRIES = 30, LEAVE_WAIT_MS = 120;
/** field → value before the first touch and time of the last input @type {Map<any, { start: any, at: number }>} */
const leaveFields = new Map();

/** Does the field hold input that a button has to save? @param {any} el @returns {boolean} */
function leaveCounts(el) {
  if (!el?.matches?.('input, textarea, select') || !el.closest('#view') || el.closest('dialog') || !formBackCounts(el)) return false;
  const form = el.closest('form');
  return form ? !form.matches(LEAVE_FREE) : el.matches(LEAVE_LOOSE) && el.id !== 'usage-names-q'; // that one only searches
}
/** Remember the value before the user changes it. @param {Event} ev @returns {void} */
function leaveRemember(ev) {
  const el = /** @type {any} */ (ev.target);
  if (leaveCounts(el) && !leaveFields.has(el)) leaveFields.set(el, { start: formChangesValue(el), at: 0 });
}
/** Something was typed or chosen. Without a touch before (the app filled the field in) the drawn value is the start. @param {Event} ev @returns {void} */
function leaveTouched(ev) {
  const el = /** @type {any} */ (ev.target);
  if (!leaveCounts(el)) return;
  const known = leaveFields.get(el);
  leaveFields.set(el, { start: known ? known.start : formChangesDrawn(el), at: performance.now() });
}
/** Is this input still unsaved? A form that remembered its values anew (formChangesRemember) has stored them. @param {any} el @returns {boolean} */
function leaveOpen(el) {
  const { start, at } = /** @type {{ start: any, at: number }} */ (leaveFields.get(el)), now = formChangesValue(el);
  return at > 0 && el.isConnected && !el.disabled && now !== start && now !== el.formStart;
}
/** Would leaving the page lose input? Fields of a page that is gone are forgotten here. @returns {boolean} */
function leaveUnsaved() {
  for (const el of [...leaveFields.keys()]) if (!el.isConnected) leaveFields.delete(el);
  return [...leaveFields.keys()].some(leaveOpen);
}
/**
 * The server stored something: what was typed before that is safe. In a form this holds only while the form itself is saving.
 * @param {Event} ev detail = time the request was sent
 * @returns {void}
 */
function leaveSaved(ev) {
  const sent = /** @type {CustomEvent<number>} */ (ev).detail;
  for (const [el, { at }] of [...leaveFields]) {
    const form = el.closest('form');
    if (at <= sent && (!form || form.dataset.busy)) leaveFields.delete(el);
  }
}
/** Where a field stands in the page, so that it is found again in a page drawn anew. @param {any} el @returns {{ selector: string, nth: number }|null} */
function leaveWhere(el) {
  const form = el.closest('form'), own = el.name ? `[name="${CSS.escape(el.name)}"]` : el.id && `#${CSS.escape(el.id)}`;
  if (!own || el.type === 'file') return null;
  const scope = (form?.id && `#${CSS.escape(form.id)} `) || (form?.dataset.prn && `form[data-prn="${CSS.escape(form.dataset.prn)}"] `) || '';
  const selector = scope + own + (el.type === 'radio' ? `[value="${CSS.escape(el.value)}"]` : '');
  return { selector, nth: [...document.querySelectorAll(`#view ${selector}`)].indexOf(el) };
}
/** The input that is not saved yet, taken before a page draws itself again. @returns {Array<{ selector: string, nth: number, value: any }>} */
function leaveKeep() {
  leaveUnsaved();
  return [...leaveFields.keys()].filter(leaveOpen).map((el) => ({ ...leaveWhere(el), value: formChangesValue(el) })).filter((kept) => kept.selector);
}
/** Put one kept input back; it counts as typed, as before. @param {any} el @param {any} value @returns {void} */
function leaveFill(el, value) {
  if (el.type === 'checkbox' || el.type === 'radio') el.checked = value; else el.value = value;
  leaveFields.set(el, { start: formChangesDrawn(el), at: performance.now() });
  el.dispatchEvent(new Event(el.options ? 'change' : 'input', { bubbles: true })); // fields that depend on it follow
}
/** Put the kept input back; parts that load later get it when they are there. @param {ReturnType<typeof leaveKeep>} kept @returns {void} */
function leaveRestore(kept, tries = 0) {
  const missing = kept.filter((k) => {
    const el = document.querySelectorAll(`#view ${k.selector}`)[k.nth];
    if (el) leaveFill(el, k.value);
    return !el;
  });
  if (missing.length && tries < LEAVE_TRIES) setTimeout(() => leaveRestore(missing, tries + 1), LEAVE_WAIT_MS);
}
/** Another address: ask, and stay on „no“. @param {HashChangeEvent} ev @returns {void} */
function leaveAsk(ev) {
  if (!leaveUnsaved()) return;
  if (confirm(LEAVE_QUESTION)) { leaveFields.clear(); return; }
  ev.stopImmediatePropagation(); // the page stays as it is
  history.pushState(null, '', ev.oldURL);
}

for (const type of ['focusin', 'pointerdown']) document.addEventListener(type, leaveRemember, true);
for (const type of ['input', 'change']) document.addEventListener(type, leaveTouched, true);
document.addEventListener('layerholm:saved', leaveSaved);
window.addEventListener('hashchange', leaveAsk, true); // after the windows (forms.js), before the router
window.addEventListener('beforeunload', (ev) => { if (leaveUnsaved()) ev.preventDefault(); });
