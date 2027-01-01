'use strict';
// Prefix: guest
// Guest page, pickup (M8): the workshop's "ready for pickup" notice, pickup date (propose, accept the workshop's proposal) and photo of the finished print.
// Needs guestEl, guestSend, guestWithLock from guest.js and guestDayText from guest-wishes.js. All texts via textContent; the photo only comes via /api/wishes/<number>/photo.
// The background poll only refreshes text and photo; the form stays put as long as the appointment state does not change (input is not lost).
/** How far ahead the gateway allows a date proposal (days), same as on the server. */
const GUEST_APPOINTMENT_DAYS = 60;
const GUEST_MS_PER_DAY = 86400000;

/** Does the wish show anything about pickup? @param {any} w @returns {boolean} */
function guestHasPickup(w) {
  if (w.state === 'collected') return Boolean(w.photo); // the notice and the date are done with
  return Boolean(w.photo || w.appointment || w.appointment_possible || w.ready_day || w.pickup_note);
}

/** Day in words: "Heute", "Morgen", otherwise "Donnerstag, 10.12.2026". @param {string} day YYYY-MM-DD @returns {string} */
function guestAppointmentDayWord(day) {
  if (day === new Date().toLocaleDateString('sv-SE')) return 'Heute';
  if (day === new Date(Date.now() + GUEST_MS_PER_DAY).toLocaleDateString('sv-SE')) return 'Morgen';
  const weekday = new Date(`${day}T12:00:00`).toLocaleDateString('de-DE', { weekday: 'long' });
  return `${weekday}, ${guestDayText(day)}`;
}

/** The date as the card's main information: large with day and time, below it who proposes it. @param {any} t @returns {HTMLElement} */
function guestAppointmentBig(t) {
  const k = guestEl('div', '', t.state === 'confirmed' ? 'appointment-big fixed' : 'appointment-big');
  const date = ['Heute', 'Morgen'].includes(guestAppointmentDayWord(t.day)) ? ` (${guestDayText(t.day)})` : '';
  k.append(guestEl('span', `${guestAppointmentDayWord(t.day)}${t.time ? `, ${t.time} Uhr` : ''}`, 'appointment-time'), guestEl('span', `${t.text}${date}`, 'appointment-source'));
  return k;
}

/** How the message of the workshop begins when it deletes a confirmed appointment (app: lib/gateway/gateway-pickup-routes.js cancelledText) */
const GUEST_CANCELLED_START = 'Die Werkstatt hat den Termin vom ';

/** The cancellation to show: only while there is no new appointment and one can be proposed. @param {any} w @returns {HTMLElement[]} */
function guestCancelledNote(w) {
  if (w.appointment || !w.appointment_possible) return [];
  const said = (w.messages || []).filter((/** @type {any} */ n) => n.by !== 'guest' && n.text.startsWith(GUEST_CANCELLED_START)).at(-1);
  return said ? [guestEl('p', said.text, 'error appointment-cancelled')] : [];
}

/** Text part: ready for pickup since, date large, notice. @param {any} w @returns {HTMLElement[]} */
function guestPickupTexts(w) {
  const z = [];
  if (w.state === 'collected') return z;
  if (w.state === 'ready_for_pickup') z.push(guestEl('p', `Dein Druck ist abholbereit${w.ready_day ? ` (seit ${guestDayText(w.ready_day)})` : ''}.`, 'good'));
  if (w.appointment) z.push(guestAppointmentBig(w.appointment));
  z.push(...guestCancelledNote(w));
  if (w.pickup_note) z.push(guestEl('p', `Hinweis der Werkstatt: ${w.pickup_note}`));
  return z;
}

/** Photo of the finished print (only if the workshop uploaded one). @param {any} w @returns {HTMLElement[]} */
function guestPickupPhoto(w) {
  if (!w.photo) return [];
  const picture = /** @type {HTMLImageElement} */ (guestEl('img', '', 'photo-done'));
  Object.assign(picture, { src: `/api/wishes/${w.ref}/photo?v=${encodeURIComponent(w.photo_v || '')}`, alt: 'Foto deines fertigen Drucks' });
  return [guestEl('h3', 'So sieht dein Druck aus'), picture];
}

/** Server message below the form. @param {HTMLElement} error @param {{ status: number, data: any }} r @returns {boolean} true on success */
function guestAppointmentResult(error, r) {
  error.textContent = r.status === 200 ? '' : (r.data.error || 'Das hat nicht geklappt.');
  return r.status === 200;
}

/** Field with a label. @param {string} id @param {string} text @param {string} typ @returns {{ row: HTMLElement, field: HTMLInputElement }} */
function guestAppointmentField(id, text, typ) {
  const inputEl = /** @type {HTMLInputElement} */ (guestEl('input'));
  Object.assign(inputEl, { id, type: typ });
  const l = guestEl('label', text);
  l.setAttribute('for', id);
  const row = guestEl('div');
  row.append(l, inputEl);
  return { row, field: inputEl };
}

/** Form "Termin vorschlagen". @param {any} w @param {HTMLElement} error @returns {HTMLElement} */
function guestAppointmentSuggestion(w, error) {
  const day = guestAppointmentField('guest-appointment-day', 'Tag', 'date');
  const time = guestAppointmentField('guest-appointment-time', 'Uhrzeit (frei lassen, wenn egal)', 'time');
  const until = new Date(Date.now() + GUEST_APPOINTMENT_DAYS * GUEST_MS_PER_DAY).toLocaleDateString('sv-SE');
  day.field.min = new Date().toLocaleDateString('sv-SE');
  day.field.max = until;
  // The date field shows the device's format; below it the chosen day appears as the page names it everywhere
  const chosen = guestEl('p', `Möglich ist ein Tag ab heute bis zum ${guestDayText(until)}.`, 'hint');
  chosen.setAttribute('aria-live', 'polite');
  day.field.addEventListener('change', () => {
    chosen.textContent = day.field.value ? `Gewählt: ${guestAppointmentDayWord(day.field.value)}` : `Möglich ist ein Tag ab heute bis zum ${guestDayText(until)}.`;
  });
  const buttonEl = guestEl('button', w.appointment ? 'Diesen Termin vorschlagen' : 'Termin vorschlagen', w.appointment ? '' : 'secondary');
  buttonEl.addEventListener('click', () => guestWithLock(buttonEl, async () => {
    const r = await guestSend(`/api/wishes/${w.ref}/appointment`, { day: day.field.value, time: time.field.value });
    // l11-a15: the server message only says "60 Tage"; here it is shown which days those are (in the page's format)
    if (r.status === 400 && /zwischen heute/.test(r.data.error || '')) r.data.error += ` Möglich ist ein Tag vom ${guestDayText(day.field.min)} bis zum ${guestDayText(until)}.`;
    if (guestAppointmentResult(error, r)) await guestDetail(w.ref);
  }));
  const box = guestEl('div');
  box.append(day.row, chosen, time.row, buttonEl);
  return box;
}

/** Why the last acceptance did not count: shown once below the form of the reloaded wish */
let guestAppointmentNotice = { ref: '', text: '' };

/** Acceptance of the workshop's proposal: the card's main button. @param {any} w @param {HTMLElement} error @returns {HTMLElement} */
function guestAppointmentCommitment(w, error) {
  const buttonEl = guestEl('button', 'Passt');
  buttonEl.setAttribute('aria-label', 'Der Termin passt');
  buttonEl.addEventListener('click', () => guestWithLock(buttonEl, async () => {
    const { day, time } = w.appointment;
    const r = await guestSend(`/api/wishes/${w.ref}/accept`, { day, time });
    if (guestAppointmentResult(error, r)) await guestDetail(w.ref);
    else if (r.status === 409) { // the proposal changed: load anew and say why
      guestAppointmentNotice = { ref: w.ref, text: error.textContent || '' };
      await guestDetail(w.ref);
    }
  }));
  return buttonEl;
}

/** "Anderen Termin vorschlagen": the button only opens the form on click. @param {any} w @param {HTMLElement} error @returns {HTMLElement} */
function guestAppointmentOther(w, error) {
  const box = guestEl('div', '', 'appointment-choice');
  const formEl = guestAppointmentSuggestion(w, error);
  formEl.className = 'appointment-other';
  formEl.hidden = true;
  const order = guestEl('button', 'Anderen Termin vorschlagen', 'secondary');
  order.setAttribute('aria-expanded', 'false');
  order.addEventListener('click', () => {
    formEl.hidden = !formEl.hidden;
    order.setAttribute('aria-expanded', String(!formEl.hidden));
  });
  box.append(order, formEl);
  return box;
}

/** Form part: acceptance (for a workshop proposal) and proposal; empty if no date is possible anymore. @param {any} w @returns {HTMLElement} */
function guestPickupForm(w) {
  const f = guestEl('div');
  guestClearErrorsOnInput(f);
  f.dataset.sig = guestAppointmentSignature(w);
  if (!w.appointment_possible) return f;
  const error = guestEl('p', '', 'error');
  error.setAttribute('role', 'alert');
  if (guestAppointmentNotice.ref === w.ref) { error.textContent = guestAppointmentNotice.text; guestAppointmentNotice = { ref: '', text: '' }; }
  if (!w.appointment) { f.append(guestAppointmentSuggestion(w, error), error); return f; }
  if (w.appointment.by === 'workshop' && w.appointment.state === 'proposed') f.append(guestAppointmentCommitment(w, error));
  f.append(guestAppointmentOther(w, error), error);
  return f;
}

/** Marker of the appointment state: if it changes, the form is rebuilt. @param {any} w @returns {string} */
function guestAppointmentSignature(w) {
  const a = w.appointment;
  return [w.appointment_possible, a && a.day, a && a.time, a && a.by, a && a.state].join('|');
}

/** Card "Abholung"; without content no card. @param {any} w @returns {HTMLElement|null} */
function guestPickupCard(w) {
  if (!guestHasPickup(w)) return null;
  const k = guestEl('section', '', 'card');
  k.id = 'guest-pickup';
  const info = guestEl('div');
  info.id = 'guest-pickup-info';
  info.append(...guestPickupTexts(w), ...guestPickupPhoto(w));
  k.append(guestEl('h2', 'Abholung'), info, guestPickupForm(w));
  return k;
}

/** Refresh the card in the background: texts and photo anew, the form only on a new state. @param {any} w @returns {void} */
function guestPickupUpdate(w) {
  const alt = document.getElementById('guest-pickup');
  const fresh = guestPickupCard(w);
  if (!alt || !fresh) {
    if (alt) alt.remove();
    else if (fresh) document.getElementById('guest-state')?.after(fresh);
    return;
  }
  alt.querySelector('#guest-pickup-info')?.replaceWith(/** @type {HTMLElement} */ (fresh.querySelector('#guest-pickup-info')));
  const form = alt.lastElementChild;
  if (form instanceof HTMLElement && form.dataset.sig !== guestAppointmentSignature(w)) form.replaceWith(/** @type {HTMLElement} */ (fresh.lastElementChild));
}
