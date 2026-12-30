'use strict';
/* Layerholm – emergency “data breach” on the guests page (feature “guest_gateway”, admin only; server: lib/gateway/gateway-emergency.js):
   “lock gateway” button (signs guests out, invalidates invitations, switches off outside access, the gateway shows a “temporarily closed” notice), “unlock”,
   each with a confirmation inside the page content, plus the text template for guests to copy. Drawn into the container #emergency-area of the page (gateway-guests.js). */
// Prefix: emergency – global names of this file are called emergency… or EMERGENCY_… (tools/global-names.mjs checks this)

/**
 * State of the lock (GET and POST gateway/emergency).
 * @typedef {{ locked: boolean, unlock_pending: boolean, gateway: boolean|null, since: string|null, confirmed: boolean, hint: string }} EmergencyStatus
 */

/** Text template for guests: square brackets are placeholders that you fill in before sending. */
const EMERGENCY_TEMPLATE = [
  'Hallo [Name],',
  '',
  'im Gast-Zugang von [Werkstatt] ist etwas passiert: [Was ist passiert?]',
  '',
  'Betroffen sind diese Daten: [Welche Daten sind betroffen?] Zeitraum: [seit wann, bis wann].',
  '',
  'Das habe ich getan: Ich habe den Gast-Zugang gesperrt und alle Anmeldungen beendet. Die Ursache ist [behoben / noch in Prüfung].',
  '',
  'Das solltest du tun:',
  '1. Ändere dein Passwort im Gast-Zugang, sobald er wieder offen ist. Nutzt du dasselbe Passwort woanders, ändere es auch dort.',
  '2. Nutzt du die Zwei-Faktor-Anmeldung, melde dich bei mir. Ich lade dich neu ein, dann richtest du sie neu ein.',
  '3. Sei vorsichtig bei Nachrichten, die angeblich von mir kommen. Frag im Zweifel bei mir nach.',
  '',
  'Bei Fragen erreichst du mich unter [Kontakt].',
  '',
  '[Werkstatt]',
].join('\n');

/** Confirmation before locking */
const EMERGENCY_QUESTION_LOCK = `<b>Gast-Zugang jetzt sperren?</b> Der Gast-Zugang meldet alle Gäste ab, offene Einladungen gelten nicht mehr, der Zugang von außen geht auf „aus“,
  und der Gast-Zugang zeigt Gästen „Vorübergehend geschlossen“, auch im Heimnetz. Die App löscht nichts.`;
/** Confirmation before unlocking */
const EMERGENCY_QUESTION_LIFT = `<b>Sperre aufheben?</b> Gäste können sich danach im Heimnetz wieder anmelden. Der Zugang von außen bleibt aus, bis du ihn oben neu wählst.
  Einladungen von vorher gelten nicht mehr, lade Gäste neu ein. Hebe die Sperre erst auf, wenn die Ursache behoben ist.`;

/** Question before unlocking when the gateway cannot tell the home network (Docker, add-on): nobody gets in while access from outside is off */
const EMERGENCY_QUESTION_LIFT_NO_HOME = EMERGENCY_QUESTION_LIFT.replace('Gäste können sich danach im Heimnetz wieder anmelden. Der Zugang von außen bleibt aus, '
  + 'bis du ihn oben neu wählst.', 'Der Zugang von außen bleibt aus. Solange er aus ist, kommt kein Gast herein.');

/** Date and time from an ISO text. @param {string|null} iso @returns {string} */
const emergencyTime = (iso) => (iso ? new Date(iso).toLocaleString('de-DE', { dateStyle: 'medium', timeStyle: 'short' }) : '');
/**
 * Template with the details of the app as far as known (workshop name, contact for data-protection questions); otherwise the placeholders stay.
 * @returns {string}
 */
function emergencyTemplate() {
  const s = state.settings || {};
  const shopName = String(s.biz_name || '').trim(), contact = String(s.guest_privacy_contact || '').trim();
  return EMERGENCY_TEMPLATE.replaceAll('[Werkstatt]', shopName || '[Werkstatt]').replaceAll('[Kontakt]', contact || '[Kontakt]');
}
/**
 * Area in the locked state: notice, button to unlock.
 * @param {EmergencyStatus} s
 * @returns {string} HTML
 */
function emergencyBlockedHtml(s) {
  const sinceText = s.since ? ` seit ${esc(emergencyTime(s.since))}` : '';
  const situation = s.hint ? `<p class="small" data-css="margin:6px 0 0" role="status">${esc(s.hint)}</p>` : '';
  return `<div class="notice" role="status"><span class="pill empty">Gast-Zugang gesperrt</span>${sinceText}
    <p class="small" data-css="margin:6px 0 0">Gäste sehen „Vorübergehend geschlossen“, auch im Heimnetz. Zugang von außen steht auf „aus“, offene Einladungen gelten nicht mehr.
    Schritte bei einer Datenpanne: Handbuch, Kapitel „Notfall: Datenpanne“.</p>${situation}
    <button type="button" class="btn" id="emergency-lift" data-css="margin-top:8px">Sperre aufheben</button><div id="emergency-question" aria-live="polite"></div></div>`;
}
/**
 * Area in the open state: button to lock.
 * @returns {string} HTML
 */
function emergencyOpenHtml() {
  return `<p class="small" data-css="margin:0 0 6px">Bei einem Verdacht, dass Fremde in den Gast-Zugang gekommen sind oder ein Zugang gestohlen wurde:
    sperren, dann in Ruhe klären. Schritte: Handbuch, Kapitel „Notfall: Datenpanne“.</p>
    <button type="button" class="btn danger" id="emergency-lock">Gast-Zugang sperren</button><div id="emergency-question" aria-live="polite"></div>`;
}
/**
 * Text template for guests with copy button.
 * @returns {string} HTML
 */
function emergencyTemplateHtml() {
  return `<div class="section-title" data-css="margin-top:12px"><span>Textvorlage für Gäste</span></div>
    <p class="small muted" data-css="margin:0 0 6px">Fülle die Stellen in eckigen Klammern aus und schick den Text an deine Gäste.
    Ob du Gäste informieren musst, steht im Handbuch.</p>
    <label class="field full">Text<textarea id="emergency-text" rows="14" readonly>${esc(emergencyTemplate())}</textarea></label>
    <button type="button" class="btn sm" id="emergency-copy" data-css="margin-top:6px">Text kopieren</button>`;
}
/**
 * Draw the area: state, buttons, template.
 * @param {EmergencyStatus} s
 * @returns {string} HTML
 */
function emergencyHtml(s) {
  return `<details class="card card-pad" id="emergency-card"${s.locked ? ' open' : ''}>
    <summary><b>Notfall: Datenpanne</b>${s.locked ? ' <span class="pill empty">gesperrt</span>' : ''}</summary>
    <div data-css="margin-top:8px">${s.locked ? emergencyBlockedHtml(s) : emergencyOpenHtml()}${emergencyTemplateHtml()}</div></details>`;
}
/**
 * Copy the text template; without clipboard access select the text so that one can copy it oneself.
 * @param {HTMLElement} box
 * @returns {Promise<void>}
 */
async function emergencyCopy(box) {
  const inputEl = /** @type {HTMLTextAreaElement} */ ($('#emergency-text', box));
  try { await navigator.clipboard.writeText(inputEl.value); toast('Text kopiert'); } catch {
    inputEl.focus();
    inputEl.select();
    toast('Text markiert, kopiere ihn von Hand');
  }
}
const EMERGENCY_ATTEMPTS_MAX = 8;
const EMERGENCY_WAIT_MS = 1500;
/**
 * Show a confirmation in the page content; “Yes” executes.
 * @param {HTMLElement} box
 * @param {string} question HTML of the question
 * @param {string} yes label of the button
 * @param {() => Promise<void>} los
 * @returns {void}
 */
function emergencyAsk(box, question, yes, los) {
  const target = $('#emergency-question', box);
  target.innerHTML = `<div class="notice small" role="alert" data-css="margin-top:8px">${question}
    <div class="row wrap" data-css="gap:8px;margin-top:6px"><button type="button" class="btn danger" id="emergency-yes">${yes}</button>
    <button type="button" class="btn" id="emergency-no">Abbrechen</button></div></div>`;
  $('#emergency-yes', box).addEventListener('click', lockedClick(() => los().catch(fail)));
  $('#emergency-no', box).addEventListener('click', () => { target.innerHTML = ''; });
}
/**
 * Lock or unlock and redraw the area.
 * @param {HTMLElement} box
 * @param {boolean} on
 * @returns {Promise<void>}
 */
async function emergencySend(box, on) {
  const s = await api('POST', 'gateway/emergency', { locked: on, confirmed: true });
  await emergencyShow(box, s);
  toast(on ? 'Gast-Zugang gesperrt' : 'Sperre aufgehoben');
}
/**
 * Draw the area into the container and wire it up (only with feature “guest_gateway”, admin only).
 * @param {HTMLElement|null} box container #emergency-area
 * @param {EmergencyStatus} [status] already loaded state
 * @param {number} [attempts] re-queries so far (until the gateway confirms)
 * @returns {Promise<void>}
 */
async function emergencyShow(box, status, attempts = 0) {
  if (!box || !feat('guest_gateway') || !isAdmin()) return;
  let s = status;
  if (!s) { try { s = await api('GET', 'gateway/emergency'); } catch { return; /* without rights or feature the area stays empty */ } }
  const st = /** @type {EmergencyStatus} */ (s);
  box.innerHTML = emergencyHtml(st);
  $('#emergency-lock', box)?.addEventListener('click', () => emergencyAsk(box, EMERGENCY_QUESTION_LOCK, 'Ja, sperren', () => emergencySend(box, true)));
  const liftQuestion = box.dataset?.noHome ? EMERGENCY_QUESTION_LIFT_NO_HOME : EMERGENCY_QUESTION_LIFT;
  $('#emergency-lift', box)?.addEventListener('click', () => emergencyAsk(box, liftQuestion, 'Ja, aufheben', () => emergencySend(box, false)));
  $('#emergency-copy', box).addEventListener('click', () => emergencyCopy(box));
  if (!st.confirmed && attempts < EMERGENCY_ATTEMPTS_MAX) setTimeout(() => emergencyAskAgain(box, attempts + 1), EMERGENCY_WAIT_MS);
}
/**
 * As long as the gateway has not yet confirmed the state, fetch it again a few times (not while a confirmation is open or the text is being edited).
 * @param {HTMLElement} box
 * @param {number} attempts attempts so far
 * @returns {Promise<void>}
 */
async function emergencyAskAgain(box, attempts) {
  if (!box.isConnected) return;
  const free = !$('#emergency-question', box).innerHTML && document.activeElement !== $('#emergency-text', box);
  if (!free) { if (attempts < EMERGENCY_ATTEMPTS_MAX) setTimeout(() => emergencyAskAgain(box, attempts + 1), EMERGENCY_WAIT_MS); return; }
  await emergencyShow(box, undefined, attempts);
}
