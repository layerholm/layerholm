'use strict';
/* Layerholm – notes in the send dialog before a start (server: lib/printing/start-notes.js): the question about the build plate.
   Provides: snoteLoad, snoteHtml, snoteWire, snoteBedMissing, snoteFumeHtml.
   Depends on: basics.js (api, esc, $, fail, toast, isAdmin, lockedClick). */
// Prefix: snote (start notes) – global names of this file start with snote… (tools/global-names.mjs checks that)

/**
 * @typedef {object} SnoteNotes
 * @property {{ question: string, entered: string }|null} bed question about the build plate
 * @property {string[]} overdue titles of due maintenance tasks
 * @property {string|null} fumes reminder to air the room
 * @property {PnoteMemo|null} memo note slip of the printer
 * @property {string} mark the printer's bed as it is now, sent back with the start
 */
/**
 * Load the notes for one entry and printer.
 * @param {number} itemId queue entry
 * @param {number} printerId
 * @returns {Promise<SnoteNotes|null>} null = not loaded
 */
async function snoteLoad(itemId, printerId) {
  try { return await api('GET', `planned/${itemId}/notes?printer_id=${printerId}`); } catch { return null; } // the dialog says so
}
/**
 * Content of the notes in the send dialog.
 * @param {SnoteNotes|null} notes
 * @param {number} printerId printer the file goes to
 * @returns {string} HTML
 */
function snoteHtml(notes, printerId) {
  if (!notes) {
    return '<div class="notice warn" data-css="margin:8px 0;cursor:default">⚠ Die Hinweise zum Start ließen sich nicht laden. Schau selbst nach der Druckplatte.</div>';
  }
  return snoteFumeHtml(notes.fumes, '') + pnoteMemoHtml(printerId, notes.memo) + pnoteOverdueHtml(notes.overdue, 'Du kannst trotzdem starten.') + snoteBedHtml(notes.bed);
}
/**
 * The reminder to air the room, closed with ✕; with a key it stays closed for that print until the tab is closed.
 * @param {string|null|undefined} text
 * @param {string} key '' = only this window
 * @returns {string} HTML
 */
function snoteFumeHtml(text, key) {
  if (!text || (key && sessionStorage.getItem(`fume:${key}`))) return '';
  return `<div class="notice snote-fume"><span>${iconHtml('alert')} ${esc(text)}</span><button type="button" class="icon-btn" data-fumeoff="${
    esc(key)}" aria-label="Hinweis schließen">✕</button></div>`;
}
document.addEventListener('click', (ev) => {
  const off = ev.target instanceof Element ? /** @type {HTMLElement|null} */ (ev.target.closest('[data-fumeoff]')) : null;
  if (!off) return;
  if (off.dataset.fumeoff) sessionStorage.setItem(`fume:${off.dataset.fumeoff}`, '1');
  off.closest('.snote-fume')?.remove();
});
/**
 * The question about the build plate with "don't ask again" for admins (only they may change the functions).
 * @param {SnoteNotes['bed']} bed
 * @returns {string} HTML (empty without a question)
 */
function snoteBedHtml(bed) {
  if (!bed) return '';
  return `<div id="snote-bed" class="notice warn" data-css="margin:8px 0;cursor:default;display:block"><b>${esc(bed.question)}</b>${
    bed.entered ? `<div class="small">${esc(bed.entered)}</div>` : ''}
    <label class="check"><input type="checkbox" name="bed_plate"> Ja, die liegt drauf</label>${
    isAdmin() ? '<button type="button" class="btn sm" id="snote-bed-off">Nicht mehr fragen</button>' : ''}</div>`;
}
/** Wire the buttons of the notes in the open dialog. @returns {void} */
function snoteWire() {
  pnoteWire($('#modal'), () => $('#modal .pnote-memo')?.remove());
  $('#snote-bed-off')?.addEventListener('click', lockedClick(async () => {
    try {
      state.settings = await api('PUT', 'settings', { ui: { features: { plate_question: false } } });
      $('#snote-bed')?.remove();
      toast('Die Frage ist aus. Einschalten: Einstellungen › Funktionen › Frage nach der Druckplatte');
    } catch (e) { fail(e); }
  }));
}
/** Is the question shown and not yet answered? @param {Object<string, any>} form form values @returns {boolean} */
const snoteBedMissing = (form) => !!$('#snote-bed') && form.bed_plate !== 'on';
