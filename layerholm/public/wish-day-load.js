'use strict';
/* Layerholm – load of one day in the "Done by" window of a print request: too full (with the next free day) or room. */
// Prefix: wish (print requests)

/** at most this many other jobs the note for a full day names */
const WISH_TAG_LIST_MAX = 5;
/**
 * Text on the load of a day: too full (with the next free day and what is already scheduled) or "room".
 * @param {WishTag} t
 * @returns {string} HTML
 */
function wishTagHintHtml(t) {
  const other = t.count - 1;
  if (!t.too_much) {
    const othersNote = other ? ` (${other} ${other === 1 ? 'anderes Projekt' : 'andere Projekte'})` : '';
    return `<div class="notice" data-css="margin:0">Am <b>${fmtDate(t.date)}</b> ist Platz${othersNote}.</div>`;
  }
  const entries = t.items.slice(0, WISH_TAG_LIST_MAX).map((i) => `<li>${esc(i.name)}${i.hours ? ` · ca. ${pagesFmtHours(i.hours)}` : ''}</li>`).join('');
  const free = t.next_free ? `Nächster Tag mit Platz: <b>${fmtDate(t.next_free)}</b> <button type="button" class="btn sm" id="wish-day-free">nehmen</button>` : '';
  const print = t.hours ? ` mit ca. <b>${pagesFmtHours(t.hours)}</b> Druck` : '';
  return `<div class="notice warn" data-css="margin:0">⚠ Am <b>${fmtDate(t.date)}</b> ${plural(t.count, 'stünde', 'stünden')} mit diesem Wunsch <b>${t.count} ${plural(t.count,
      'Projekt', 'Projekte')}</b>${print} an, mehr als die Grenze (${
    t.limits.max} bzw. ${fmtNum(t.limits.hours, 0)} h).${entries ? `<ul class="small">${entries}</ul>` : ' '}${free}</div>`;
}
/**
 * Fetch and show the load of the chosen day in the "Done by" window (no note without a response); "take" adopts the free day.
 * @param {number} id wish
 * @param {HTMLInputElement|null} fieldName date field
 * @param {Element|null} hint place for the note
 * @returns {Promise<void>}
 */
async function wishTagCheck(id, fieldName, hint) {
  const tag = fieldName ? fieldName.value : '';
  if (!fieldName || !hint) return;
  if (!tag) { hint.innerHTML = ''; return; }
  let t;
  try { t = await api('GET', `wishes/${id}/appointment?date=${tag}`); } catch { hint.innerHTML = ''; return; /* only a note */ }
  if (fieldName.value !== tag) return; // another day meanwhile
  hint.innerHTML = wishTagHintHtml(t);
  $('#wish-day-free', hint)?.addEventListener('click', () => { fieldName.value = String(t.next_free); wishTagCheck(id, fieldName, hint); });
}
