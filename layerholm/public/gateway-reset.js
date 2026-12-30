'use strict';
/* Layerholm – reset access on the guests page (feature "guest_gateway_reset", server: lib/gateway/gateway-guest-reset.js), admin only.
   Every guest with an account gets a "reset access" button. It asks in the page content, creates a link (24 hours, once) and shows it like an invitation
   to copy and pass on (WhatsApp, mail, share). The gateway sends nothing. The old access stays valid until the guest redeems the link.
   An open link can be withdrawn. */
// Prefix: guestReset – global names in this file are called guestReset… or GUEST_RESET_…

/** Hours a reset link is valid (the server decides; here only for the text) */
const GUEST_RESET_HOURS = 24;

/**
 * Text for the guest with the reset link.
 * @param {{ name: string, url: string }} e
 * @returns {string}
 */
const guestResetText = (e) => `Hallo ${e.name}, hier ist der Link, mit dem du deinen Zugang zu Layerholm zurücksetzt: ${e.url}\n`
  + `Der Link gilt ${GUEST_RESET_HOURS} Stunden und nur einmal. Damit legst du ein neues Passwort fest. Dein altes Passwort gilt bis dahin weiter.`;

/**
 * Buttons for resetting in a guest's row (only in state "active" and with the feature on).
 * @param {GuestAdminGuest} g
 * @returns {string} HTML, otherwise empty
 */
function guestResetButtonsHtml(g) {
  if (!feat('guest_gateway_reset') || !g.reset_possible) return '';
  const reset = `<button type="button" class="btn sm" data-guest-reset-ask="${g.user_id}" data-guest-reset-name="${esc(g.name)}">Zugang zurücksetzen</button>`;
  return g.reset_until ? `${reset}<button type="button" class="btn sm" data-guest-reset-withdraw="${g.user_id}">Reset-Link zurückziehen</button>` : reset;
}

/**
 * Row under the name when a reset link is open.
 * @param {{ reset_until?: number, reset_by?: string }} g
 * @returns {string} text, otherwise empty
 */
function guestResetNote(g) {
  if (!g.reset_until) return '';
  const until = new Date(g.reset_until * GUEST_ADMIN_MS_PER_SEC).toLocaleString('de-DE', { dateStyle: 'short', timeStyle: 'short' });
  return `Reset-Link offen bis ${until}${g.reset_by ? ` (von ${g.reset_by})` : ''}`;
}

/**
 * Show the freshly created link (only now; no QR code, as with the invitation).
 * @param {HTMLElement} box
 * @param {GuestAdminLink} e
 * @returns {void}
 */
function guestResetShow(box, e) {
  const link = e.url || e.path || '';
  const text = guestResetText({ name: e.name, url: link });
  const share = typeof navigator.share === 'function' ? '<button type="button" class="btn sm" id="guest-reset-share">' + iconHtml('upload') + ' Teilen</button>' : '';
  const slot = guestAdminLinkSlot(box, e.guest);
  slot.innerHTML = `<div class="notice small invite-link" role="status" data-css="margin-top:8px">
    Link zum Zurücksetzen für <b>${esc(e.name)}</b>: <code>${esc(link)}</code><br>
    Du siehst ihn nur jetzt. Er gilt ${GUEST_RESET_HOURS} Stunden, einmalig. Der Gast-Zugang schickt nichts: Gib ihn selbst weiter.
    Der alte Zugang gilt, bis der Link benutzt ist.${e.url ? '' : ' Die Adresse des Gast-Zugangs für Gäste fehlt noch: Trag sie vorher ein.'}
    <div class="row wrap" data-css="gap:6px;margin-top:6px">${share}
    <a class="btn sm" href="https://wa.me/?text=${encodeURIComponent(text)}" target="_blank" rel="noopener noreferrer">${iconHtml('chat')} WhatsApp</a>
    <a class="btn sm" href="mailto:?subject=${encodeURIComponent('Zugang zurücksetzen')}&amp;body=${encodeURIComponent(text)}">${iconHtml('mail')} Mail</a>
    <button type="button" class="btn sm" id="guest-reset-copy">${iconHtml('link')} Kopieren</button></div></div>`;
  $('#guest-reset-copy', box).addEventListener('click', () => inviteCopy(link));
  $('#guest-reset-share', box)?.addEventListener('click', () => navigator.share({ title: 'Zugang zurücksetzen', text })
    .catch(() => {})); // sharing cancelled
  slot.scrollIntoView?.({ block: 'nearest' });
}

/**
 * Confirmation in the page content, then create and show the link.
 * @param {HTMLElement} box
 * @param {HTMLElement} buttonEl
 * @returns {void}
 */
function guestResetAsk(box, buttonEl) {
  const slot = /** @type {HTMLElement} */ (buttonEl.closest('.item')).querySelector('.guest-admin-link-ask');
  if (!slot) return;
  const id = buttonEl.dataset.guestResetAsk, name = buttonEl.dataset.guestResetName || '';
  slot.innerHTML = `<div class="notice small" role="alert" data-css="margin-top:8px"><b>Zugang von ${esc(name)} zurücksetzen?</b>
    Du bekommst einen Link, der ${GUEST_RESET_HOURS} Stunden und einmal gilt. Der alte Zugang bleibt, bis ${esc(name)} den Link benutzt.
    Erst dann gelten das alte Passwort, der alte Authenticator und die alten Ersatzcodes nicht mehr, und ${esc(name)} wird überall abgemeldet.
    Wünsche, Nachrichten und Dateien bleiben. Ein früherer Reset-Link gilt danach nicht mehr.
    <div class="row wrap" data-css="gap:8px;margin-top:6px"><button type="button" class="btn primary" data-guest-reset-yes>Ja, Link erzeugen</button>
    <button type="button" class="btn" data-guest-reset-no>Abbrechen</button></div></div>`;
  $('[data-guest-reset-no]', slot).addEventListener('click', () => { slot.innerHTML = ''; });
  const yesButton = /** @type {HTMLButtonElement} */ ($('[data-guest-reset-yes]', slot));
  yesButton.addEventListener('click', () => withBusy(yesButton, async () => {
    if (!await guestAdminAddressReady(box)) return;
    const e = await api('POST', `gateway/guests/${id}/reset-link`, {});
    await guestAdminArea(box, { reset: true, guest: id, name: e.guest.name, url: e.url, path: e.path });
  }, 'erzeugt …').catch(fail));
}

/**
 * Wire up the list's buttons.
 * @param {HTMLElement} box
 * @returns {void}
 */
function guestResetWire(box) {
  $$('[data-guest-reset-ask]', box).forEach((b) => b.addEventListener('click', () => guestResetAsk(box, b)));
  $$('[data-guest-reset-withdraw]', box).forEach((b) => b.addEventListener('click', () => withBusy(/** @type {HTMLButtonElement} */ (b), async () => {
    await api('DELETE', `gateway/guests/${b.dataset.guestResetWithdraw}/reset-link`);
    toast('Reset-Link zurückgezogen');
    await guestAdminArea(box);
  }, 'zieht zurück …').catch(fail)));
}
