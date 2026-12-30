'use strict';
/* Layerholm – switch the outlet of a printer by hand (function power_button, off by default; server: POST printer/power, admins only).
   Button and state sit below the printer card and follow the live view. The server refuses switching off while the printer prints,
   an AMS dries or a heater is hot; with an unknown state it asks back. */
// Prefix: ppow (printer power) – global names of this file start with ppow… (tools/global-names.mjs checks that)

/** @typedef {{ w: number|null, on?: boolean|null, ok: boolean, error?: string|null }} PpowOutlet the field power of printer/live */

// The app reads the outlet again right after switching; until then the old state would be shown
const PPOW_REFRESH_MS = 1500;
/** May this account switch the outlet? @returns {boolean} */
const ppowMay = () => feat('power_button') && isAdmin();
/**
 * State of the outlet and the one button that fits it.
 * @param {PpowOutlet|null|undefined} outlet
 * @returns {string} HTML
 */
function ppowContentHtml(outlet) {
  if (!outlet) {
    return `<div class="small muted">Diesem Drucker ist keine Steckdose zugeordnet. Wähle sie unter ${
      jumpLinkHtml('Einstellungen › Strom & Steckdosen', 'power', 'pw-outlets')}.</div>`;
  }
  if (!outlet.ok) return '<div class="small warn-txt">Die Steckdose antwortet gerade nicht. Sobald sie antwortet, erscheint hier der Knopf.</div>';
  if (outlet.on == null) return '<div class="small muted">Die Steckdose meldet nicht, ob sie an ist. Die App kann sie hier nicht schalten.</div>';
  const [direction, label, now] = outlet.on ? ['off', 'Drucker ausschalten', 'Steckdose ist an.'] : ['on', 'Drucker einschalten', 'Steckdose ist aus.'];
  return `<div class="btn-row"><button type="button" class="btn sm" data-ppow="${direction}">${iconHtml('plug')} ${label}</button></div>
    <div class="small muted" data-css="margin-top:4px">${now}</div>`;
}
/**
 * Area below the printer card. With the function off an admin gets the way to set it up.
 * @param {{ id: number, name: string }|undefined} printer
 * @param {{ power?: PpowOutlet|null }|null} live
 * @returns {string} HTML (empty for other accounts than admins, and with the function on without live data)
 */
function ppowBoxHtml(printer, live) {
  if (!printer || !isAdmin()) return '';
  if (!feat('power_button')) return `<p class="small muted" data-css="margin:10px 2px 0">${jumpLinkHtml('Vom Handy ausschalten? Einrichten ›', 'power', 'f_power_button')}</p>`;
  return live && ppowMay() ? `<div id="ppow-box" data-css="margin-top:10px">${ppowContentHtml(live.power)}</div>` : '';
}
/** Wires the shown area again after it was drawn anew @type {function(): void} */
let ppowRewire = () => {};
/**
 * Follow the live view: draw the area again only when the state changed, and never while a switch command is on its way.
 * @param {{ power?: PpowOutlet|null }} live
 * @returns {void}
 */
function ppowSync(live) {
  const box = $('#ppow-box');
  if (!box || box.dataset.sending) return;
  const next = document.createElement('div');
  next.innerHTML = ppowContentHtml(live.power);
  if (next.textContent === box.textContent) return;
  box.replaceChildren(...next.childNodes);
  ppowRewire();
}
/**
 * Question before switching.
 * @param {boolean} on
 * @param {string} name
 * @returns {string}
 */
const ppowQuestion = (on, name) => (on
  ? `„${name}“ einschalten?\n\nDie App schaltet die Steckdose des Druckers ein. Auf eigene Gefahr.`
  : `„${name}“ ausschalten?\n\nDie App schaltet die Steckdose des Druckers ab. Warte, bis seine Lüfter stehen. Auf eigene Gefahr.`);
/**
 * Send the command; if the server does not know the state of the printer, it asks and the person decides.
 * @param {number} id
 * @param {boolean} on
 * @returns {Promise<boolean>} switched?
 */
async function ppowSend(id, on) {
  try { await api('POST', 'printer/power', { id, on }); } catch (e) {
    if (!e.confirm) throw e;
    if (!confirm(e.message)) return false;
    await api('POST', 'printer/power', { id, on, anyway: true });
  }
  return true;
}
/**
 * Wire the button.
 * @param {{ id: number, name: string }|undefined} printer
 * @param {function(): any} after redraws the page
 * @returns {void}
 */
function ppowWire(printer, after) {
  const box = $('#ppow-box');
  if (!box || !printer) return;
  ppowRewire = () => ppowWire(printer, after);
  $$('[data-ppow]', box).forEach((b) => b.addEventListener('click', lockedClick(async () => {
    const on = b.dataset.ppow === 'on';
    if (!confirm(ppowQuestion(on, printer.name))) return;
    box.dataset.sending = '1';
    try {
      if (!await ppowSend(printer.id, on)) return;
      toast(on ? 'Drucker eingeschaltet' : 'Drucker ausgeschaltet');
      setTimeout(() => { if (box.isConnected) after(); }, PPOW_REFRESH_MS);
    } catch (e) { fail(e); } finally { delete box.dataset.sending; }
  })));
}
