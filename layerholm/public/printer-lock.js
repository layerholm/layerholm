'use strict';
/* Layerholm – lock printers (function printer_lock, server: lib/printers/printer-lock.js): a printer gets a lock with a reason.
   The queue then no longer suggests it and accepts no file for it. Button and note sit below the printer card;
   in the queue, the printer switcher, the dashboard and in forms a lock icon shows the reason. */
// Prefix: plock (printer lock) – global names of this file start with plock… (tools/global-names.mjs checks that)

/**
 * @typedef {object} PlockInfo
 * @property {string} reason reason of the lock
 * @property {string} by name of the person
 * @property {string} at time (ISO)
 */
/** May the user lock? Function on and not the view-only role. @returns {boolean} */
const plockMayEdit = () => feat('printer_lock') && !viewerOnly();
/**
 * Short text of the lock, for example "nozzle clogged (by Anna)".
 * @param {PlockInfo|null|undefined} lock
 * @returns {string} text without HTML (empty without a lock)
 */
const plockText = (lock) => (lock ? `${lock.reason}${lock.by ? ` (von ${lock.by})` : ''}` : '');
/**
 * Note line "locked" with reason and name, for lists and cards.
 * @param {PlockInfo|null|undefined} lock
 * @returns {string} HTML (empty without lock)
 */
function plockBadgeHtml(lock) {
  return lock ? `<span class="warn-txt" title="Gesperrt">${iconHtml('lock')} gesperrt: ${esc(plockText(lock))}</span>` : '';
}
/**
 * Button „Sperren“ or „Sperre aufheben“ with a note below the printer card.
 * @param {{id: number, name: string, locked?: PlockInfo|null}|undefined} printer printer from printer/list
 * @returns {string} HTML (empty without the function, without write permission or without a printer)
 */
function plockButtonHtml(printer) {
  if (!printer || !plockMayEdit()) return '';
  if (printer.locked) {
    return `<div class="notice warn" data-css="margin:10px 0 0;cursor:default">${plockBadgeHtml(printer.locked)}<div class="small muted">Die Warteschlange nimmt ` +
      `diesen Drucker nicht. Der Drucker selbst bekommt davon nichts mit.</div></div>
      <div class="btn-row" data-css="margin-top:6px"><button type="button" class="btn sm" data-plock-off="${printer.id}">${iconHtml('unlock')} Sperre aufheben</button></div>`;
  }
  return `<div class="btn-row" data-css="margin-top:10px"><button type="button" class="btn sm" data-plock-on="${printer.id}">${iconHtml('lock')} Drucker sperren</button></div>`;
}
/**
 * Wire the buttons "lock printer" and "remove lock" in an area.
 * @param {ParentNode} root
 * @param {function(): any} after redraw the page afterwards
 * @returns {void}
 */
function plockWire(root, after) {
  $$('[data-plock-on]', root).forEach((b) => b.addEventListener('click', () => plockDialog(Number(b.dataset.plockOn), after)));
  $$('[data-plock-off]', root).forEach((b) => b.addEventListener('click', lockedClick(async () => {
    try { await api('DELETE', `printer/lock?id=${b.dataset.plockOff}`); toast('Sperre aufgehoben'); after(); } catch (e) { fail(e); }
  })));
}
/**
 * Dialog: ask for the reason of the lock and save it.
 * @param {number} printerId
 * @param {function(): any} after
 * @returns {void}
 */
function plockDialog(printerId, after) {
  formOpenModal({
    title: 'Drucker sperren', submitLabel: 'Sperren',
    body: `<div class="form-grid"><label class="field full">Warum ist der Drucker gesperrt?<input type="text" name="reason" maxlength="120" required
      placeholder="z. B. Düse verstopft, Lüfter wird getauscht"></label>
      <p class="small muted full">Die Warteschlange schlägt den Drucker dann nicht mehr vor. Dein Name steht beim Grund.</p></div>`,
    /**
     * Save the lock.
     * @param {Object<string, any>} f Formularwerte
     * @returns {Promise<void>}
     */
    async onSubmit(f) {
      await api('POST', 'printer/lock', { id: printerId, reason: f.reason });
      toast('Drucker gesperrt'); after();
    },
  });
}
