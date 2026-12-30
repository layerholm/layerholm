/* Layerholm – Enter a wish for a guest (feature "guest_gateway_wish_for"; dialog in print-wishes.js, server: lib/gateway/gateway-wish-for-guest.js).
   Only admins see the "For guest" selection. With a guest the wish goes to the gateway and belongs to the guest there. */
const WISH_ID_BYTES = 8, HEX_BASE = 16, HEX_WIDTH = 2;
/** ID of the open dialog: the same ID twice yields the same wish in the gateway (resend after a network error) */
let wishRequestId = '';
/**
 * "For guest" selection (admins only, only with gateway and the "wish for a guest" feature; options.guests comes from the server only then).
 * @param {WbWishOptions} options
 * @returns {string} HTML
 */
function wishGuestHtml(options) {
  if (!options.guests) return '';
  const list = options.guests.map((g) => `<option value="${g.id}">${esc(g.name)}</option>`).join('');
  return `<label class="field full">Für Gast <small class="muted">(optional)</small>
    <select name="for_guest" id="wish-guest"><option value="">kein Gast, der Wunsch bleibt bei dir</option>${list}</select>
    <small class="muted" id="wish-guest-hint">${options.guests.length ? 'Wählst du einen Gast, gehört der Wunsch dem Gast und steht samt Stand und Nachrichten im Gast-Zugang.'
    : 'Noch kein Gast mit Konto. Lade erst einen Gast ein (Mehr › Gäste).'}</small></label>`;
}
/** With a guest chosen no own file is sent along: the field disappears. @returns {void} */
function wishWireGuest() {
  const guestField = $('#wish-guest');
  if (!guestField) return;
  guestField.addEventListener('change', () => {
    const file = $('#wish-file'), forGuest = !!selectionField('#wish-guest').value;
    if (file && file.parentElement) { file.parentElement.hidden = forGuest; if (forGuest) inputEl('#wish-file').value = ''; }
  });
}
/**
 * Load the guest selection and generate the dialog ID (admins only, only with gateway and feature, only without a model from the library).
 * @param {WbWishOptions} options dialog options; receives guests if the selection is there
 * @param {WbLibModel|null} model
 * @returns {Promise<void>}
 */
async function wishForGuestPrepare(options, model) {
  wishRequestId = Array.from(crypto.getRandomValues(new Uint8Array(WISH_ID_BYTES)), (b) => b.toString(HEX_BASE).padStart(HEX_WIDTH, '0')).join('');
  if (model || !isAdmin() || !feat('guest_gateway') || !feat('guest_gateway_wish_for') || !feat('wishes')) return;
  try { options.guests = (await api('GET', 'gateway/wish-guests')).guests; } catch { /* without the selection: the wish stays with you */ }
}
/**
 * Submit a wish for a guest: the app creates it in the gateway (as the guest's wish) and fetches it back.
 * @param {Record<string, any>} d dialog fields
 * @param {string} photo data URL or empty
 * @param {(() => void)|null} after
 * @returns {Promise<void>}
 */
async function wishForGuestSend(d, photo, after) {
  const { for_guest: guest, ...fields } = d;
  const answer = await api('POST', `gateway/guests/${guest}/wish`, { ...fields, photo, request_id: wishRequestId });
  toast(`Wunsch für ${answer.guest.name} eingetragen`);
  if (after) after();
}
