'use strict';
/* Layerholm – guest gateway pickup on the request card (feature "guest_gateway_pickup", server: lib/gateway/gateway-pickup-routes.js):
   "ready for pickup" with a note, propose a pickup date, delete it or confirm the guest's proposal, upload or remove a photo of the finished print.
   Only for requests that come from the gateway and are printed or picked up;
   while pieces are printed again, only the agreed appointment. The changes go to the gateway at the next beat (20 seconds at most). */
// Prefix: pickup – global names in this file are called pickup… or PICKUP_… (tools/global-names.mjs checks this)

/** Appointment in words: who proposed it and, if the other side agreed, who confirms. @param {any} w @returns {string} */
function pickupAppointmentState(w) {
  const from = w.appointment_by === 'guest' ? 'vom Gast' : 'von dir', confirmed = w.appointment_by === 'guest' ? 'von dir' : 'vom Gast';
  return w.appointment_state === 'confirmed' ? `${from} vorgeschlagen, ${confirmed} bestätigt` : `${from} vorgeschlagen`;
}

/** Does this request have a pickup section? @param {any} w @returns {boolean} */
const pickupVisible = (w) => feat('guest_gateway_pickup') && Boolean(w.gateway_ref) && ['printed', 'collected'].includes(w.status) && isAdmin();

/** Is an appointment left while the pieces are printed again? @param {any} w @returns {boolean} */
const pickupLeft = (w) => feat('guest_gateway_pickup') && Boolean(w.gateway_ref) && w.status === 'accepted' && Boolean(w.appointment_day) && isAdmin();

/** Row for the appointment with the matching buttons. @param {any} w @returns {string} HTML */
function pickupAppointmentHtml(w) {
  if (!w.appointment_day) return '<div class="small muted">Noch kein Termin.</div>';
  const time = w.appointment_time ? `, ${esc(w.appointment_time)} Uhr` : '';
  const confirm = !pickupLeft(w) && w.appointment_by === 'guest' && w.appointment_state === 'proposed'
    ? `<button type="button" class="btn sm primary" data-pickup-confirm="${w.id}">Termin bestätigen</button>` : '';
  return `<div class="small"><b>Termin:</b> ${esc(fmtDate(w.appointment_day))}${time} (${pickupAppointmentState(w)})</div>
    <div class="row wrap">${confirm}<button type="button" class="btn sm" data-pickup-appointment-remove="${w.id}">Termin löschen</button></div>`;
}

/** Photo part with preview and buttons. @param {any} w @returns {string} HTML */
function pickupPhotoHtml(w) {
  const v = encodeURIComponent(w.finished_photo_sent || '0');
  const picture = w.finished_photo ? `<img src="/api/gateway/wish/${w.id}/photo?v=${v}" alt="Foto vom fertigen Druck" class="pickup-photo">` : '';
  const remove = w.finished_photo ? `<button type="button" class="btn sm" data-pickup-photo-remove="${w.id}">Foto entfernen</button>` : '';
  const rejected = String(w.finished_photo_sent || '').startsWith('rejected:')
    ? `<div class="warn-txt small">Der Gast-Zugang hat dieses Foto abgelehnt. Der Gast sieht weiter das alte Foto oder keins.
      Lade ein anderes Foto (JPEG oder PNG) hoch.</div>` : '';
  return `${picture}${rejected}<div class="row wrap"><label class="btn sm">${w.finished_photo ? 'Anderes Foto' : 'Foto vom fertigen Druck'}
    <input type="file" accept="image/jpeg,image/png"
    data-pickup-photo="${w.id}" hidden></label>${remove}</div>`;
}

/** The tick "ready for pickup"; a picked up wish has none. @param {any} w @returns {string} HTML */
const pickupReadyHtml = (w) => `<label class="row"><input type="checkbox" data-pickup-ready="${w.id}" ${Number(w.ready_for_pickup) === 1 ? 'checked' : ''}>
  Abholbereit melden</label>`;

/** Appointment and the fields for a proposal; the guest sees none of it once the wish is picked up. @param {any} w @returns {string} HTML */
function pickupPlanHtml(w) {
  return `${pickupAppointmentHtml(w)}
    <div class="row wrap"><label class="pickup-field">Tag der Abholung<input type="date" min="${esc(today())}"
      max="${daysFromToday(DATE_APPOINTMENT_DAYS)}" data-pickup-day="${w.id}"></label>
      <label class="pickup-field">Uhrzeit<input type="time" data-pickup-time="${w.id}"></label>
      <button type="button" class="btn sm" data-pickup-suggestion="${w.id}">Termin vorschlagen</button></div>`;
}

/**
 * "Pickup (guest gateway)" section of a request card; empty if it does not fit.
 * @param {any} w wish
 * @returns {string} HTML
 */
function pickupHtml(w) {
  if (!pickupVisible(w) && !pickupLeft(w)) return '';
  // the appointment this card shows: a decision on it is refused when it is another by now
  const shown = `data-day="${esc(w.appointment_day || '')}" data-time="${esc(w.appointment_time || '')}" data-state="${esc(w.appointment_state || '')}"`;
  if (pickupLeft(w)) {
    return `<div class="pickup-box notice small" ${shown}><b class="pickup-title">Abholung (Gast-Zugang)</b>
      <p class="small">Der Wunsch ist noch nicht fertig gedruckt, der Gast sieht den Termin aber weiter. Passt er nicht mehr, lösche ihn.</p>
      ${pickupAppointmentHtml(w)}</div>`;
  }
  return `<div class="pickup-box notice small" ${shown}><b class="pickup-title">Abholung (Gast-Zugang)</b>
    <p class="muted small">Der Gast sieht „Fertig“, sobald der Wunsch gedruckt ist, und „Abholbereit“ erst, wenn du es hier meldest.</p>
    ${w.status === 'collected' ? '' : pickupReadyHtml(w)}
    <div class="row wrap"><input type="text" maxlength="200" placeholder="Hinweis, z. B. Klingeln" aria-label="Hinweis für den Gast"
      value="${esc(w.pickup_hint || '')}" data-pickup-hint="${w.id}">
      <button type="button" class="btn sm" data-pickup-hint-ok="${w.id}">Hinweis speichern</button></div>
    ${w.status === 'collected' ? '' : pickupPlanHtml(w)}
    ${pickupPhotoHtml(w)}</div>`;
}

/** Suffix after every confirmation: this is how long it takes at most until the guest sees the change */
const PICKUP_INTERVAL_HINT = ' Der Gast sieht es nach dem nächsten Abgleich (höchstens 20 Sekunden).';
/** Suffix while the gateway does not answer: then no time can be promised */
const PICKUP_OFFLINE_HINT = ' Der Gast sieht es, sobald der Gast-Zugang wieder erreichbar ist.';
/** The suffix that fits the answer of the app. @param {{ gateway_connected?: boolean }} view @returns {string} */
const pickupHint = (view) => (view.gateway_connected === false ? PICKUP_OFFLINE_HINT : PICKUP_INTERVAL_HINT);
/** Message when the photo cannot be read (the browser reports this only in English) */
const PICKUP_PHOTO_BROKEN = 'Dieses Bild lässt sich nicht lesen. Wähle ein anderes Foto (JPEG oder PNG).';
/**
 * Send a change to the app, confirm it and redraw the card.
 * @param {string} id
 * @param {object} body
 * @param {() => void} again
 * @param {string} message confirmation (without the sync suffix)
 * @returns {Promise<void>}
 */
async function pickupSend(id, body, again, message) {
  const typed = /** @type {{ pickup_hint?: string }} */ (body).pickup_hint;
  try { const view = await api('PUT', `gateway/wish/${id}/pickup`, body); toast(message + pickupHint(view)); again(); }
  catch (e) { wishFailed(e, () => pickupRedraw(again, id, typed)); }
}

/**
 * Draw the card anew after a refused decision; a typed note that was not saved goes back into its field.
 * @param {() => any} again
 * @param {string} id
 * @param {string|undefined} typed
 * @returns {Promise<void>}
 */
async function pickupRedraw(again, id, typed) {
  await again();
  const field = /** @type {HTMLInputElement|null} */ ($(`[data-pickup-hint="${id}"]`));
  if (field && typed !== undefined) field.value = typed;
}

/**
 * A typed, not yet saved note goes along with whatever else is done on the card (the card is drawn anew afterwards).
 * @param {HTMLElement} root
 * @param {string} id
 * @returns {{ pickup_hint?: string }}
 */
function pickupTyped(root, id) {
  const field = /** @type {HTMLInputElement|null} */ (root.querySelector(`[data-pickup-hint="${id}"]`));
  return field && field.value !== field.defaultValue ? { pickup_hint: field.value.trim() } : {};
}

/** The appointment the card of the control showed. @param {HTMLElement} control @returns {{ day: string|null, time: string|null, state: string|null }} */
function pickupShown(control) {
  const { day, time, state } = /** @type {HTMLElement} */ (control.closest('.pickup-box')).dataset;
  return { day: day || null, time: time || null, state: state || null };
}

/**
 * Upload a photo (downscaled, re-saved as JPEG); a typed note is saved first.
 * @param {HTMLInputElement} inputEl
 * @param {() => void} again
 * @param {{ pickup_hint?: string }} typed note typed on the card
 * @returns {Promise<void>}
 */
async function pickupPhotoUpload(inputEl, again, typed) {
  const file = inputEl.files && inputEl.files[0];
  if (!file) return;
  let data;
  try { data = await wishPhotoDataUrl(file); } catch { toast(PICKUP_PHOTO_BROKEN); inputEl.value = ''; return; }
  const id = inputEl.dataset.pickupPhoto;
  try {
    if ('pickup_hint' in typed) await api('PUT', `gateway/wish/${id}/pickup`, typed);
    const view = await api('PUT', `gateway/wish/${id}/photo`, { photo: data });
    toast(`Foto hochgeladen.${pickupHint(view)}`); again();
  } catch (e) { fail(e); }
}

/** Remove the photo; a typed note is saved first. @param {string} id @param {() => void} again @param {{ pickup_hint?: string }} typed @returns {Promise<void>} */
async function pickupPhotoRemove(id, again, typed) {
  try {
    if ('pickup_hint' in typed) await api('PUT', `gateway/wish/${id}/pickup`, typed);
    await api('DELETE', `gateway/wish/${id}/photo`); toast('Foto entfernt.'); again();
  } catch (e) { fail(e); }
}

/** Value of a field of the card. @param {HTMLElement} root @param {string} attr @param {string} id @returns {string} */
const pickupValue = (root, attr, id) => inputValue(`[data-pickup-${attr}="${id}"]`, root).trim();

/**
 * Connect the buttons and fields of the section with the server.
 * @param {HTMLElement} root card or page
 * @param {() => void} again reload list
 * @returns {void}
 */
function pickupWire(root, again) {
  $$('[data-pickup-ready]', root).forEach((c) => c.addEventListener('change', () => {
    const on = /** @type {HTMLInputElement} */ (c).checked, id = c.dataset.pickupReady;
    pickupSend(id, { ...pickupTyped(root, id), ready_for_pickup: on }, again, on ? 'Als abholbereit gemeldet.' : 'Abholbereit zurückgenommen.');
  }));
  $$('[data-pickup-hint-ok]', root).forEach((b) => b.addEventListener('click', lockedClick(() => {
    return pickupSend(b.dataset.pickupHintOk, { pickup_hint: pickupValue(root, 'hint', b.dataset.pickupHintOk) }, again, 'Hinweis gespeichert.');
  })));
  pickupWireAppointment(root, again);
  $$('[data-pickup-photo]', root).forEach((f) => f.addEventListener('change',
    () => pickupPhotoUpload(/** @type {HTMLInputElement} */ (f), again, pickupTyped(root, f.dataset.pickupPhoto))));
  $$('[data-pickup-photo-remove]', root).forEach((b) => b.addEventListener('click',
    lockedClick(() => pickupPhotoRemove(b.dataset.pickupPhotoRemove, again, pickupTyped(root, b.dataset.pickupPhotoRemove)))));
}

/** Buttons of the appointment: propose, confirm, delete. @param {HTMLElement} root @param {() => void} again @returns {void} */
function pickupWireAppointment(root, again) {
  /** Send a decision together with what the card showed. */
  const decide = (/** @type {HTMLElement} */ b, /** @type {string} */ id, /** @type {object} */ body, /** @type {string} */ message) => pickupSend(id,
    { ...pickupTyped(root, id), ...body, appointment_seen: pickupShown(b) }, again, message);
  /** "am 24.12.2026, 16:30 Uhr" */
  const named = (/** @type {string} */ day, /** @type {string|null} */ time) => `am ${day ? fmtDate(day) : ''}${time ? `, ${time} Uhr` : ''}`;
  $$('[data-pickup-suggestion]', root).forEach((b) => b.addEventListener('click', lockedClick(() => {
    const id = b.dataset.pickupSuggestion;
    const day = pickupValue(root, 'day', id), time = pickupValue(root, 'time', id);
    return decide(b, id, { appointment: { day, time } }, `Termin ${named(day, time)} vorgeschlagen.`);
  })));
  $$('[data-pickup-confirm]', root).forEach((b) => b.addEventListener('click', lockedClick(() => {
    const shown = pickupShown(b);
    return decide(b, b.dataset.pickupConfirm, { confirm_appointment: true }, `Termin ${named(shown.day, shown.time)} bestätigt.`);
  })));
  $$('[data-pickup-appointment-remove]', root).forEach((b) => b.addEventListener('click', lockedClick(() => {
    const shown = pickupShown(b), fixed = shown.state === 'confirmed';
    // a confirmed appointment is a promise: ask first, and the guest is told
    if (fixed && !confirm(`Den bestätigten Termin ${named(shown.day, shown.time)} absagen? Der Gast liest dann, dass du ihn abgesagt hast.`)) return null;
    return decide(b, b.dataset.pickupAppointmentRemove, { appointment: null }, fixed ? 'Termin abgesagt.' : 'Termin gelöscht.');
  })));
}

/** After the guest withdrew: name what of the wish still lies around. @param {WbWish & { queued?: boolean, state?: object|null }} w @returns {string} */
function wishLeftoverHtml(w) {
  if (w.status !== 'withdrawn' || (!w.state && !w.queued)) return '';
  let left = 'Projekt und Eintrag in der Warteschlange sind noch da. Räum sie auf, wenn du sie nicht mehr brauchst.';
  if (!w.queued) left = 'Das Projekt ist noch da. Räum es auf, wenn du es nicht mehr brauchst.';
  if (!w.state) left = 'Der Eintrag in der Warteschlange ist noch da. Räum ihn auf, wenn du ihn nicht mehr brauchst.';
  return `<div class="notice small" data-css="margin-top:6px">Der Gast hat den Wunsch zurückgezogen. ${left}</div>`;
}
