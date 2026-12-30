'use strict';
/* Layerholm – notes in the send dialog before a start (server: lib/printing/start-notes.js): the question about the build plate.
   Provides: snoteLoad, snoteHtml, snoteWire, snoteBedMissing.
   Depends on: basics.js (api, esc, $, fail, toast, isAdmin, lockedClick). */
// Prefix: snote (start notes) – global names of this file start with snote… (tools/global-names.mjs checks that)

/**
 * @typedef {object} SnoteNotes
 * @property {{ question: string, entered: string }|null} bed question about the build plate
 * @property {string[]} overdue titles of due maintenance tasks
 * @property {PnoteMemo|null} memo note slip of the printer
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
  return pnoteMemoHtml(printerId, notes.memo) + pnoteOverdueHtml(notes.overdue, 'Du kannst trotzdem starten.') + snoteBedHtml(notes.bed);
}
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
