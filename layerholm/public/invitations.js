'use strict';
/* Layerholm – helpers for invitations and wishes: copy and pass on the invitation link (guests page, gateway-guests.js) and the buttons per wish
   on the print wishes page (photo, accept as project, "what does it cost?"). Invitations only go through the gateway (server: lib/gateway/gateway-guests.js). */
// Prefix: invite – global names in this file are called invite… or INVITE_… (tools/global-names.mjs checks this)

/** Link to the clipboard (otherwise show it to copy by hand). @param {string} url @returns {Promise<void>} */
async function inviteCopy(url) {
  try { await navigator.clipboard.writeText(url); toast('Link kopiert'); } catch { prompt('Einladungslink:', url); }
}
/**
 * Fixed sign-in address for guests: the gateway's configured address (protocol, host, port only) plus the sign-in page. Trailing slashes do not count.
 * @param {unknown} base setting gateway_guest_address
 * @param {string} [page] sign-in page of the connected gateway (guest_page of the status, lib/gateway/gateway-legacy.js)
 * @returns {string} empty if no address is configured
 */
function inviteLoginUrl(base, page = '/guest') {
  const b = String(base ?? '').trim().replace(/\/+$/, '');
  return b ? `${b}${page}` : '';
}
/**
 * Text for passing on the invitation (WhatsApp, mail, share on phone). With `login` it also contains the fixed address for signing in later,
 * because the invitation link is valid only once.
 * @param {{ name: string, url: string, days?: number, login?: string }} link
 * @returns {string}
 */
function inviteText(link) {
  const deadline = link.days ? `Der Link gilt ${link.days} ${plural(link.days, 'Tag', 'Tage')} und nur einmal. ` : 'Der Link gilt nur einmal. ';
  const later = link.login ? `\nSpäter meldest du dich hier an: ${link.login} (Lesezeichen setzen).` : '';
  return `Hallo ${link.name}, hier ist deine Einladung zu Layerholm: ${link.url}
${deadline}` +
    `Damit legst du dir ein eigenes Gast-Konto mit Passwort an und kannst mir Druckwünsche schicken.${later}`;
}
/**
 * Buttons for passing on: WhatsApp, mail and – where the device can – "share" (choice of phone apps). Everyone passes
 * the invitation on differently, so all ways side by side; copying stays.
 * @param {{ name: string, url: string, days?: number, login?: string }} link
 * @returns {string} HTML
 */
function inviteShareHtml(link) {
  const text = inviteText(link), subject = 'Einladung zu Layerholm';
  const share = typeof navigator.share === 'function' ? '<button type="button" class="btn sm" id="invite-share">' + iconHtml('upload') + ' Teilen</button>' : '';
  return `<div class="row wrap" data-css="gap:6px;margin-top:6px">${share}
    <a class="btn sm" href="https://wa.me/?text=${encodeURIComponent(text)}" target="_blank" rel="noopener noreferrer">${iconHtml('chat')} WhatsApp</a>
    <a class="btn sm" href="mailto:?subject=${encodeURIComponent(subject)}&amp;body=${encodeURIComponent(text)}">${iconHtml('mail')} Mail</a>
    <button type="button" class="btn sm" id="invite-copy">${iconHtml('link')} Kopieren</button></div>
    <div class="small muted" data-css="margin-top:4px">WhatsApp und Mail laufen über deren Dienste, der Einladungslink geht dabei durch deren Server. Er gilt nur einmal.
      Wer das nicht will, kopiert ihn und gibt ihn persönlich weiter.</div>`;
}
/**
 * Photo for the wish (instead of 🙋).
 * @param {WbWish} w
 * @returns {string} HTML (empty without photo)
 */
const invitePhotoHtml = (w) => (w.photo ? `<img src="/api/wishes/${w.id}/photo" alt="Foto zum Wunsch" data-invite-photo="${w.id}"
  data-css="width:52px;height:52px;object-fit:cover;border-radius:6px;cursor:zoom-in">` : '');
/**
 * Additional buttons per wish: accept as project, follow-up question, what does it cost?
 * @param {WbWish} w
 * @returns {string} HTML
 */
function inviteWishButtonsHtml(w) {
  const open = ['new', 'changed', 'query'].includes(w.status);
  // also after "accept" (then it is only in the queue): create the project afterwards – otherwise there would be no way to the board (run 10, l10-03)
  const acceptedLater = w.status === 'accepted';
  const project = (open || acceptedLater) && !w.project_id && feat('projects')
    ? `<button type="button" class="btn sm" data-invite-project="${w.id}" data-from="${w.status}" data-mark="${w.seen_mark}"
      title="Legt ein Projekt mit dem Gast an; es erscheint auf der Tafel">${iconHtml('projects')} ${acceptedLater ? 'Projekt anlegen' : 'Als Projekt annehmen'}</button>` : '';
  return `${project}${whatCostsButtonHtml(`data-invite-what-costs="${w.id}"`)}${
    w.project_id && !routeOff('projects') ? '<a class="btn sm" href="#projects">' + iconHtml('projects') + ' Projekt</a>' : ''}`;
}
/**
 * Wire up the wishes' buttons (project, follow-up question, what does it cost?, large photo).
 * @param {HTMLElement} root
 * @param {WbWish[]} list
 * @param {() => void} again
 * @returns {void}
 */
function inviteWireWishButtons(root, list, again) {
  const wish = (id) => list.find((w) => w.id === Number(id));
  $$('[data-invite-project]', root).forEach((b) => b.addEventListener('click', lockedClick(async () => {
    try {
      const r = await api('POST', `wishes/${b.dataset.inviteProject}/project`, { from: b.dataset.from, seen_mark: b.dataset.mark });
      toast('Angenommen, Projekt angelegt');
      // the guest's desired date comes as a suggestion for the delivery date into the project window (stays editable)
      const suggestion = feat('wish_dates') ? wish(b.dataset.inviteProject)?.wanted_by : null;
      projectOpen(r.project_id, again, suggestion).catch(fail);
    }
    catch (e) { wishFailed(e, again); }
  })));
  $$('[data-invite-what-costs]', root).forEach((b) => b.addEventListener('click', () => {
    const w = wish(b.dataset.inviteWhatCosts);
    whatCostsDialog({ name: w && w.title, material: w && w.material });
  }));
  $$('[data-invite-photo]', root).forEach((img) => img.addEventListener('click', () => window.open(/** @type {HTMLImageElement} */ (img).src, '_blank', 'noopener')));
}
