'use strict';
// Prefix: guest
// Guest page of the gateway, base frame: helpers, login (code field always visible), start page with the wish list (guest-wishes.js, guest-new.js),
// account (change password, log out, delete account; two-factor sign-in in guest-two-factor.js), privacy notice. All texts as textContent, never as HTML.
// Network errors are caught and offered with "Noch einmal versuchen".
// The background poll (every 30 s) sends X-Guest-Background: 1; such requests do not keep the session alive on the server.
const guestApp = document.getElementById('app');
const GUEST_NETWORK_ERROR = 'Keine Verbindung zum Gast-Zugang. Prüfe dein Netz und versuche es noch einmal.';
const GUEST_QUERY_MS = 30000;
/** Path of the disclosure about one's own data (GET, logged in only; server: gateway/lib/guest-api.js) */
const GUEST_INFO_PATH = '/api/auth/data-access';
const GUEST_INFO_ERROR = 'Die Auskunft ist gerade nicht abrufbar. Versuche es später noch einmal oder frag die Werkstatt.';
/** Explanation for the login field "Sicherheitscode" */
const GUEST_CODE_HELP_DATA = 'Der 6-stellige Code aus einer App wie Google Authenticator auf deinem Handy, oder ein Ersatzcode aus der Einrichtung. '
  + 'Hast du die Zwei-Faktor-Anmeldung nie eingerichtet, lass das Feld leer.';
/** Notice "Code nicht gefunden?" below the code field: the points that always apply (the reset point is added with the workshop's switch) */
const GUEST_CODE_LOST_TITLE = 'Code nicht gefunden?';
const GUEST_CODE_LOST_POINTS = [
  'Such in deinem Passwort-Manager nach „Layerholm“. Auf dem iPhone ist das die App „Passwörter“, auf Android der Google Passwortmanager, '
  + 'sonst zum Beispiel Bitwarden oder 1Password.',
  'Sonst hilft ein Ersatzcode aus der Einrichtung.',
];
const GUEST_CODE_LOST_RESET = 'Oder bitte die Werkstatt um einen Link zum Zurücksetzen.';
/** Notice on the login page after a running session suddenly ended (expired, logged out or access blocked) */
const GUEST_LOGGED_OUT_TEXT = 'Du bist abgemeldet. Mögliche Gründe: Die Sitzung ist abgelaufen, du hast dich auf einem anderen Gerät abgemeldet '
  + 'oder die Werkstatt hat deinen Zugang gesperrt. Melde dich neu an; bei gesperrtem Zugang steht das dann hier.';
/** Notice for a forgotten password on the login page (only with the app's access-reset feature switched on) */
const GUEST_RESET_TEXT = 'Passwort vergessen oder den Authenticator verloren? Frag die Werkstatt nach einem Link zum Zurücksetzen.';
/** Flag: the login page should explain why it appears (set by guestExpired) */
let guestLoggedOut = false;
/** Text for a blocked access (error code "gesperrt" of the login) */
const GUEST_BLOCKED_TEXT = 'Dein Zugang ist gesperrt. Melde dich bei der Werkstatt, sie kann ihn freigeben.';
/** Fields of the error response in which the error code can appear */
const GUEST_CODE_FIELDS = ['code', 'error_code', 'reason'];
let guestTimer = 0;

/**
 * Field with label into the last card (or into the target).
 * @param {string} id
 * @param {string} text
 * @param {string} type
 * @param {string} auto
 * @param {HTMLElement} [target]
 * @returns {HTMLInputElement}
 */
function guestField(id, text, type, auto, target) {
  const l = guestEl('label', text);
  l.setAttribute('for', id);
  const i = /** @type {HTMLInputElement} */ (guestEl('input'));
  Object.assign(i, { id, type: type, autocomplete: auto });
  (target || guestApp.lastElementChild)?.append(l, i);
  return i;
}

/**
 * JSON to the gateway (GET without a body, POST with a body or the chosen method); on a network error status 0 with a message.
 * @param {string} path
 * @param {object} [body]
 * @param {{ method?: string, background?: boolean }} [opt] background: timed poll, does not keep the session alive
 * @returns {Promise<{ status: number, data: any }>}
 */
async function guestSend(path, body, opt = {}) {
  const head = { ...GUEST_DIALECT_HEADERS, ...(body ? { 'Content-Type': 'application/json' } : {}), ...(opt.background ? { 'X-Guest-Background': '1' } : {}) };
  try {
    const r = await fetch(path, { method: opt.method || (body ? 'POST' : 'GET'), headers: head, body: body ? JSON.stringify(body) : undefined });
    const text = await r.text();
    let data = {};
    try { data = text.startsWith('{') ? JSON.parse(text) : {}; } catch { data = {}; }
    return { status: r.status, data };
  } catch {
    return { status: 0, data: { error: GUEST_NETWORK_ERROR } };
  }
}

/** Lock the button while a request is running. @param {HTMLElement} buttonEl @param {() => Promise<void>} f @returns {Promise<void>} */
async function guestWithLock(buttonEl, f) {
  const focused = document.activeElement === buttonEl;
  buttonEl.setAttribute('disabled', '');
  try { await f(); } finally {
    buttonEl.removeAttribute('disabled');
    // a disabled button loses the keyboard focus to the page (art A5)
    if (focused && buttonEl.isConnected && document.activeElement === document.body) buttonEl.focus({ preventScroll: true });
  }
}

/** Privacy notice (collapsible, short version from privacy-text.js) with the workshop's details, as far as the app sent them. @returns {Promise<HTMLElement>} */
async function guestPrivacy() {
  const r = await guestSend('/api/auth/info');
  return privacyWithFooter(r.status === 200 ? r.data : {});
}

/** The short version in three sentences above the collapsible long version (l12 G3; the wording of the long version is in privacy-text.js). */
const GUEST_PRIVACY_SHORT = 'Diese Seite speichert deinen Namen, ein geschütztes Passwort, die Internetadresse deiner Anmeldungen und deine Wünsche mit '
  + 'Nachrichten, Dateien und Fotos, damit die Werkstatt sie bearbeiten kann. Einen Teil davon sehen auch Dienste von anderen, wenn die Werkstatt Meldungen über '
  + 'Telegram, ntfy, E-Mail oder Webhooks einschaltet oder die Seite aus dem Internet erreichbar ist. '
  + 'Du kannst jederzeit nachsehen, was gespeichert ist, und dein Konto selbst löschen.';

/** Privacy after login: three sentences on top, the whole short version below to expand. @returns {Promise<HTMLElement>} */
async function guestPrivacyShort() {
  const wrapper = guestEl('div');
  wrapper.append(guestEl('h2', 'Datenschutz in Kürze'), guestEl('p', GUEST_PRIVACY_SHORT, 'privacy-short'), await guestPrivacy());
  return wrapper;
}

/** Error page when there is no connection. @returns {void} */
function guestNetworkError() {
  guestApp.replaceChildren(guestEl('h1', 'Gast-Zugang'), guestEl('div', '', 'card'));
  const buttonEl = guestEl('button', 'Noch einmal versuchen');
  buttonEl.addEventListener('click', () => { guestStart(); });
  guestApp.lastElementChild?.append(guestEl('p', GUEST_NETWORK_ERROR, 'error'), buttonEl);
}

/** Does the error response report a blocked access? @param {Record<string, any>} data @returns {boolean} */
function guestIsBlocked(data) {
  return GUEST_CODE_FIELDS.some((k) => data[k] === 'locked');
}

/** Public details of the workshop (/api/auth/info); an empty object without a response. @returns {Promise<Record<string, any>>} */
async function guestPublicInfo() {
  const { status, data } = await guestSend('/api/auth/info');
  return status === 200 ? data : {};
}

/** Text for a blocked access, with the workshop's contact if one is entered. @returns {Promise<string>} */
async function guestBlockedText() {
  const info = await guestPublicInfo();
  const contact = typeof info.contact === 'string' ? info.contact.trim() : '';
  return contact ? `${GUEST_BLOCKED_TEXT} Kontakt: ${contact}` : GUEST_BLOCKED_TEXT;
}

/** Explains once on the login page why a running session ended (see guestExpired); otherwise nothing. @returns {void} */
function guestLogoutHint() {
  if (!guestLoggedOut) return;
  const hint = guestEl('p', GUEST_LOGGED_OUT_TEXT, 'hint');
  hint.setAttribute('role', 'status');
  guestApp.lastElementChild?.append(hint);
  guestLoggedOut = false;
}

/**
 * Notice "Passwort vergessen?" below the login form, only if the workshop switched on resetting (answer of /api/auth/info, field reset).
 * There is no reset without the workshop: the notice sends the guest there. The same answer completes the notice "Code nicht gefunden?".
 * @param {HTMLElement} codeList List of the points of "Code nicht gefunden?"
 * @returns {Promise<HTMLElement|null>} null if the notice should not appear
 */
async function guestResetHint(codeList) {
  if ((await guestPublicInfo()).reset !== true) return null;
  codeList.append(guestEl('li', GUEST_CODE_LOST_RESET));
  const hint = guestEl('p', GUEST_RESET_TEXT, 'hint');
  hint.id = 'guest-reset-hint';
  return hint;
}

/** Collapsible notice "Code nicht gefunden?" with the points that always apply. @returns {{ block: HTMLElement, list: HTMLElement }} */
function guestCodeLost() {
  const block = guestEl('details', '', 'code-not-found');
  const list = guestEl('ul');
  list.append(...GUEST_CODE_LOST_POINTS.map((t) => guestEl('li', t)));
  block.append(guestEl('summary', GUEST_CODE_LOST_TITLE), list);
  return { block, list };
}

/** Login form; the code field is always there (leave empty if no two-factor login is set up). @returns {Promise<void>} */
async function guestLogin() {
  guestApp.replaceChildren(guestEl('h1', 'Anmelden'), guestEl('div', '', 'card'));
  guestLogoutHint();
  const name = guestField('name', 'Name', 'text', 'username');
  const pw = guestField('pw', 'Passwort', 'password', 'current-password');
  const code = guestField('code', 'Sicherheitscode (nur, wenn du die Zwei-Faktor-Anmeldung eingerichtet hast)', 'text', 'one-time-code');
  code.inputMode = 'numeric';
  const lost = guestCodeLost();
  guestApp.lastElementChild?.append(guestEl('p', GUEST_CODE_HELP_DATA, 'hint'), lost.block);
  const error = guestEl('p', '', 'error');
  error.setAttribute('role', 'alert');
  const buttonEl = guestEl('button', 'Anmelden');
  buttonEl.addEventListener('click', () => guestWithLock(buttonEl, async () => {
    const r = await guestSend('/api/auth/login', { name: name.value, password: pw.value, code: code.value.trim() || undefined });
    if (r.status === 200) { await guestStart(); return; }
    error.textContent = guestIsBlocked(r.data) ? await guestBlockedText() : r.data.error || 'Das hat nicht geklappt.';
    if (r.data.code_needed) { code.value = ''; code.focus(); }
  }));
  guestApp.lastElementChild?.append(buttonEl, error);
  const forgot = await guestResetHint(lost.list);
  if (forgot) guestApp.lastElementChild?.append(forgot);
  guestApp.append(await guestPrivacy());
}

/** Change password. @param {HTMLInputElement} oldPw @param {HTMLInputElement} fresh @param {HTMLInputElement} repeat @param {HTMLElement} message @returns {Promise<void>} */
async function guestPasswordChange(oldPw, fresh, repeat, message) {
  message.className = 'error';
  if (fresh.value !== repeat.value) { message.textContent = 'Die beiden neuen Passwörter sind nicht gleich.'; return; }
  const r = await guestSend('/api/auth/password', { old_password: oldPw.value, new_password: fresh.value });
  if (r.status !== 200) { message.textContent = r.data.error || 'Das hat nicht geklappt.'; return; }
  for (const f of [oldPw, fresh, repeat]) f.value = '';
  message.className = 'good';
  message.textContent = r.data.others_signed_out ? 'Passwort geändert. Auf deinen anderen Geräten musst du dich neu anmelden.' : 'Passwort geändert.';
}

/**
 * What the workshop app does after self-deletion, worded the same as paragraph 6a/6b of the privacy notice (privacy-text.js).
 * @param {boolean} appDeletes false if the workshop switched off deleting along in the app
 * @returns {string}
 */
function guestDeleteTextApp(appDeletes) {
  return appDeletes
    ? 'Die Werkstatt löscht danach alles von dir: alle Wünsche (auch angenommene), Dateien, Fotos, Nachrichten, Termine und noch nicht gedruckte Einträge in der Warteschlange. '
      + 'Was die Werkstatt schon gedruckt hat, bleibt in ihrer eigenen Übersicht ohne deinen Namen und ohne deine Dateien. '
      + 'Was die Werkstatt selbst von Hand unter deinem Namen angelegt hat, bleibt stehen. '
      + 'Eigene Notizen der Werkstatt, in denen dein Name vorkommt, muss die Werkstatt selbst ändern.'
    : 'Was die Werkstatt-App schon abgeholt hat, bleibt dort. Bitte die Werkstatt, es zu löschen.';
}

/**
 * Notes of the delete-account confirmation: what the gateway deletes at once and what the app does afterwards (per /api/auth/info, fallback: app deletes too).
 * @returns {{ paragraphs: HTMLElement[], state: { appDeletes: boolean } }}
 */
function guestDeleteHints() {
  const state = { appDeletes: true };
  const app = guestEl('p', guestDeleteTextApp(true), 'hint');
  guestSend('/api/auth/info').then((r) => {
    if (r.status === 200 && r.data.app_deletes === false) { state.appDeletes = false; app.textContent = guestDeleteTextApp(false); }
  });
  return { state, paragraphs: [guestEl('p', 'Das löscht sofort und endgültig dein Konto, deine Sitzungen, Wünsche, Nachrichten, Dateien und die Einträge '
    + 'mit deiner Internetadresse. Das lässt sich nicht rückgängig machen. Für einen neuen Zugang brauchst du eine neue Einladung.', 'hint'), app] };
}

/**
 * Page after self-deletion: what applies now, how to continue (new invitation, back to login) – without jargon, no dead end.
 * @param {boolean} appDeletes false if the workshop switched off deleting along
 * @returns {void}
 */
function guestAccountDeleted(appDeletes) {
  guestDraftDelete(true);
  const back = guestEl('button', 'Zur Startseite');
  back.addEventListener('click', () => { guestStart(); });
  guestApp.replaceChildren(guestEl('h1', 'Dein Konto ist gelöscht'), guestEl('div', '', 'card'));
  guestApp.lastElementChild?.append(
    guestEl('p', appDeletes
      ? 'Die Werkstatt-App, die deine Wünsche verwaltet, löscht in Kürze alles von dir: alle Wünsche (auch angenommene), Dateien, Fotos, Nachrichten und Termine. '
        + 'Fertige Drucke bleiben in ihrer Übersicht ohne deinen Namen und ohne deine Dateien.'
      : 'Was die Werkstatt schon abgeholt hat, bleibt dort, bis sie es löscht. Bitte sie, es zu löschen.'),
    guestEl('p', 'Mit diesem Konto kannst du dich nicht mehr anmelden. Für einen neuen Wunsch brauchst du eine neue Einladung von der Werkstatt.', 'hint'), back);
}

/** Delete account after a confirmation with password. @param {HTMLElement} area @returns {void} */
function guestDelete(area) {
  const { state, paragraphs: parts } = guestDeleteHints();
  area.replaceChildren(guestEl('h2', 'Konto löschen'), ...parts);
  const l = guestEl('label', 'Zur Bestätigung dein Passwort');
  l.setAttribute('for', 'delete-pw');
  const pw = /** @type {HTMLInputElement} */ (guestEl('input'));
  Object.assign(pw, { id: 'delete-pw', type: 'password', autocomplete: 'current-password' });
  const error = guestEl('p', '', 'error');
  error.setAttribute('role', 'alert');
  const yesButton = guestEl('button', 'Konto endgültig löschen', 'danger');
  yesButton.addEventListener('click', () => guestWithLock(yesButton, async () => {
    const r = await guestSend('/api/auth/delete-account', { password: pw.value });
    if (r.status === 200) {
      guestAccountDeleted(state.appDeletes);
      return;
    }
    error.textContent = r.data.error || 'Das hat nicht geklappt.';
  }));
  const nein = guestEl('button', 'Abbrechen', 'secondary');
  nein.addEventListener('click', () => { guestStart(); });
  area.append(l, pw, yesButton, nein, error);
}

/** Delete-account section in the account area: heading, button and the place for the confirmation. @returns {HTMLElement[]} */
function guestDeleteSection() {
  const show = guestEl('button', 'Konto löschen …', 'danger');
  const remove = guestEl('div');
  const heading = guestEl('h2', 'Konto löschen');
  // The confirmation brings its own heading: the section's heading and the button step aside, the area moves into view.
  show.addEventListener('click', () => {
    guestDelete(remove);
    heading.hidden = true;
    show.hidden = true;
    remove.scrollIntoView?.({ block: 'center' });
  });
  return [heading, show, remove];
}

/** Labels of the disclosure fields in words for laypeople (unknown fields get a readable form of the key, see guestReportName) */
const GUEST_REPORT_NAMES = {
  'kind': 'Art', 'responsible': 'Verantwortlich für deine Daten', 'workshop': 'Werkstatt', 'contact': 'Kontakt',
  'retention': 'Wie lange Daten bleiben', 'delete_days': 'Löschung eines abgelaufenen Kontos', 'ip_days': 'Internetadressen in den Protokollen bleiben', 'notice': 'Hinweis',
  'purposes': 'Wofür deine Daten gebraucht werden', 'recipients': 'Wer deine Daten bekommt', 'rights': 'Deine Rechte', 'complaint': 'Beschwerde',
  'account': 'Dein Konto', 'name': 'Name', 'status': 'Zustand', 'account_created_at': 'Angelegt am', 'last_login': 'Letzte Anmeldung', 'expires_at': 'Läuft ab am',
  'permanent': 'Läuft nie ab', 'has_strong_password': 'Starkes Passwort gesetzt', 'recovery_codes': 'Ersatzcodes (Anzahl)',
  'two_factor_set_up': 'Zwei-Faktor-Anmeldung eingerichtet', 'two_factor': 'Zwei-Faktor-Anmeldung eingerichtet',
  'invitations': 'Deine Einladung', 'valid_until': 'Link gültig bis', 'account_expires_at': 'Konto soll ablaufen am', 'active': 'Link noch nutzbar', 'used_at': 'Link benutzt am',
  'sessions': 'Geräte, auf denen du angemeldet bist', 'created_at': 'Angemeldet seit', 'last_seen': 'Zuletzt benutzt',
  'from_outside_home_network': 'Von außerhalb des Heimnetzes', 'signed_in_with_two_factor': 'Mit Zwei-Faktor angemeldet',
  'wishes': 'Deine Wünsche', 'ref': 'Nummer', 'title': 'Titel', 'link': 'Link', 'material': 'Material',
  'note': 'Deine Notiz', 'purpose': 'Wofür', 'wanted_by': 'Gewünscht bis', 'state': 'Stand',
  'colors': 'Farben', 'hex': 'Farbwert', 'quantity': 'Anzahl', 'catalog_answers': 'Antworten der Materialberatung', 'suggestion': 'Vorschlag der Materialberatung',
  'parts_list': 'Teile deines Wunschs', 'color_name': 'Farbname', 'color_code': 'Farbwert', 'printed': 'Schon gedruckt',
  'parts_done': 'Teile fertig', 'parts_total': 'Teile insgesamt', 'pickup_hint': 'Hinweis zur Abholung',
  'reject_reason': 'Grund der Werkstatt für die Ablehnung', 'ready_for_pickup_at': 'Abholbereit seit', 'appointment': 'Abholtermin',
  'day': 'Tag', 'time': 'Zeit', 'sender': 'Vorgeschlagen von', 'changed_at': 'Geändert am', 'messages': 'Nachrichten',
  'text': 'Text', 'files': 'Dateien', 'size_in_bytes': 'Größe',
  'virus_check': 'Prüfung auf Schadsoftware', 'workshop_check': 'Stand in der Werkstatt',
  'generated_at': 'Hochgeladen am', 'picked_up_at': 'Von der Werkstatt abgeholt am',
  'finished_print_photo': 'Foto vom fertigen Druck', 'mime_type': 'Bildart', 'loose_files': 'Hochgeladene Dateien ohne Wunsch', 'loose_photos': 'Hochgeladene Fotos ohne Wunsch',
  'photos': 'Fotos', 'width_px': 'Breite in Pixeln', 'height_px': 'Höhe in Pixeln', 'on': 'Gehört zu', 'login_log': 'Deine Anmeldungen',
  'address': 'Internetadresse',
  'failed_attempts_counted': 'Fehlgeschlagene Anmeldeversuche',
  'open_events': 'Meldungen an die Werkstatt, die noch nicht angekommen sind',
  'gateway': 'Was diese Seite über dich speichert',
};
/** Labels that depend on the section: the same key means something else in messages, devices, photos or the material advice */
const GUEST_REPORT_SECTION_NAMES = {
  'sessions': { 'valid_until': 'Anmeldung gültig bis' },
  'invitations': { 'permanent': 'Konto läuft nie ab' },
  'messages': { 'sender': 'Von', 'created_at': 'Gesendet am' },
  'appointment': { 'state': 'Stand des Termins' },
  'colors': { 'name': 'Farbe' },
  'files': { 'name': 'Dateiname', 'kind': 'Dateiart' },
  'loose_files': { 'name': 'Dateiname', 'kind': 'Dateiart' },
  'finished_print_photo': { 'generated_at': 'Von der Werkstatt aufgenommen am' },
  'parts_list': { 'material': 'Material' },
  'suggestion': { 'suggestion': 'Vorgeschlagenes Material', 'alternatives': 'Andere passende Materialien', 'justification': 'Begründung',
    'follow_up': 'Werkstatt meldet sich dazu bei dir', 'ranking': 'Punkte je Material' },
  'ranking': { 'kind': 'Material', 'points': 'Punkte' },
};
/** Questions of the material advice (from /api/wishes/options), so the disclosure shows question and answer in words */
let guestReportQuestions = /** @type {Array<{ id: string, text: string, answers: Array<{ id: string, text: string }> }>} */ ([]);
/** Labels of the deadlines under "retention" (there keys like "account" or "files" are named differently than in the rest of the disclosure) */
const GUEST_REPORT_DEADLINES = {
  'account': 'Konto', 'wishes': 'Wünsche', 'ip_addresses': 'Internetadressen', 'sessions': 'Anmeldungen', 'files': 'Dateien', 'events': 'Meldungen an die Werkstatt',
};
/** Labels for fixed values (states, events) */
const GUEST_REPORT_VALUES = { 'login_ok': 'Anmeldung', 'account_created': 'Konto angelegt', 'active': 'aktiv',
  'blocked': 'gesperrt', 'expired': 'abgelaufen', 'invited': 'eingeladen',
  'confirmed': 'bestätigt', 'proposed': 'vorgeschlagen',
  // stored values are English; the page shows the words the guest saw before
  'received': 'eingegangen', 'query': 'Rückfrage', 'accepted': 'angenommen', 'finished': 'fertig',
  'ready_for_pickup': 'abholbereit', 'collected': 'abgeholt', 'rejected': 'abgelehnt',
  'withdrawn': 'zurückgezogen', 'model': 'Modell', 'clean': 'sauber', 'skipped': 'übersprungen', 'error': 'Fehler' };
/** Who proposed a date (field "sender"): in the guest's first person, not "guest" (l12d2-7) */
const GUEST_REPORT_OF = { 'guest': 'Du', 'workshop': 'Die Werkstatt' };
/** Fields that the database delivers as 0 or 1 and that mean yes or no */
const GUEST_REPORT_YES_NO = new Set(['active', 'from_outside_home_network', 'signed_in_with_two_factor', 'permanent', 'has_strong_password', 'two_factor_set_up', 'two_factor']);
/** Explanation instead of a bare "Nein" or "nichts gespeichert" (l12-9): so the disclosure does not contradict what the guest experienced */
const GUEST_REPORT_EXPLAINED = {
  'has_strong_password': 'Nein. Verlangt wird das nur bei Zugang von außen.', 'last_login': 'noch keine Anmeldung nach der Einladung gespeichert',
};
/** Keys whose number is a count of days */
const GUEST_REPORT_DAYS = /_days$/;
/** Deadline in words that has its own explanation beside it (then the page shows only the sentence) */
const GUEST_REPORT_DEADLINE_SET = { 'delete_days': 'account', 'ip_days': 'ip_addresses' };
/** Time value as text ("2026-12-10T14:30:00Z" or "2026-12-10 14:30") */
const GUEST_REPORT_ISO = /^\d{4}-\d\d-\d\d[T ]\d\d:\d\d/;
/** Bounds for Unix seconds (2001 to 2100); above that up to a thousand times, numbers count as milliseconds */
const GUEST_REPORT_SEC = [1e9, 4.2e9];
/** Milliseconds per second */
const GUEST_REPORT_MS = 1000;

/**
 * Label of a field: from the list, otherwise the key without underscores with a capital first letter.
 * @param {string} key
 * @param {string} [parent] Key of the surrounding object
 * @returns {string}
 */
function guestReportName(key, parent = '') {
  if (parent === 'retention' && Object.hasOwn(GUEST_REPORT_DEADLINES, key)) return GUEST_REPORT_DEADLINES[/** @type {keyof typeof GUEST_REPORT_DEADLINES} */ (key)];
  if (parent === 'catalog_answers') return guestReportQuestions.find((f) => f.id === key)?.text ?? 'Eine frühere Frage zum Material';
  const own = Object.hasOwn(GUEST_REPORT_SECTION_NAMES, parent) ? /** @type {Record<string, Record<string, string>>} */ (GUEST_REPORT_SECTION_NAMES)[parent] : {};
  if (Object.hasOwn(own, key)) return own[key];
  const word = Object.hasOwn(GUEST_REPORT_NAMES, key) ? GUEST_REPORT_NAMES[/** @type {keyof typeof GUEST_REPORT_NAMES} */ (key)] : key.replace(/_(am|at)$/, '').replaceAll('_',
    ' ');
  return word.charAt(0).toUpperCase() + word.slice(1);
}

/**
 * Point in time in plain text ("10. Dezember 2026, 14:30 Uhr"); Unix seconds, milliseconds and ISO times are recognized, anything else gives ''.
 * @param {unknown} value
 * @returns {string}
 */
function guestReportTime(value) {
  let ms = NaN;
  if (typeof value === 'number') {
    if (value >= GUEST_REPORT_SEC[0] && value <= GUEST_REPORT_SEC[1]) ms = value * GUEST_REPORT_MS;
    else if (value > GUEST_REPORT_SEC[1] && value < GUEST_REPORT_SEC[1] * GUEST_REPORT_MS) ms = value;
  }
  if (typeof value === 'string' && GUEST_REPORT_ISO.test(value)) ms = Date.parse(value.replace(' ', 'T'));
  return Number.isNaN(ms) ? '' : `${new Date(ms).toLocaleString('de-DE', { dateStyle: 'long', timeStyle: 'short' })} Uhr`;
}

/**
 * A simple value as text for laypeople: times in plain text, yes/no, days, fixed terms; empty means "nichts gespeichert".
 * @param {unknown} value
 * @param {string} key
 * @returns {string}
 */
function guestReportValue(value, key) {
  const empty = value === null || value === undefined || value === '' || value === false || value === 0;
  if (empty && Object.hasOwn(GUEST_REPORT_EXPLAINED, key)) return GUEST_REPORT_EXPLAINED[/** @type {keyof typeof GUEST_REPORT_EXPLAINED} */ (key)];
  if (value === null || value === undefined || value === '') return 'nichts gespeichert';
  if (typeof value === 'boolean' || (GUEST_REPORT_YES_NO.has(key) && (value === 0 || value === 1))) return value ? 'Ja' : 'Nein';
  const time = guestReportTime(value);
  if (time) return time;
  if (key === 'sender' && typeof value === 'string' && Object.hasOwn(GUEST_REPORT_OF, value)) return GUEST_REPORT_OF[/** @type {keyof typeof GUEST_REPORT_OF} */ (value)];
  if (typeof value === 'number' && key === 'delete_days') return `nach ${value} ${guestPlural(value, 'Tag', 'Tagen')}`;
  if (typeof value === 'number' && GUEST_REPORT_DAYS.test(key)) return `${value} ${guestPlural(value, 'Tag', 'Tage')}`;
  if (typeof value === 'number' && key === 'size_in_bytes') return `${value} Byte`;
  if (typeof value === 'string' && /^\d{4}-\d\d-\d\d$/.test(value)) return new Date(`${value}T12:00:00`).toLocaleDateString('de-DE', { dateStyle: 'long' });
  return Object.hasOwn(GUEST_REPORT_VALUES, String(value)) ? GUEST_REPORT_VALUES[/** @type {keyof typeof GUEST_REPORT_VALUES} */ (String(value))] : String(value);
}

/**
 * Any value of the disclosure as a display: list, details block or text. Unknown fields are shown the same way as known ones.
 * @param {unknown} value
 * @param {string} key
 * @returns {Node}
 */
function guestReportNode(value, key) {
  if (Array.isArray(value)) return guestReportList(value, key);
  if (value && typeof value === 'object') return guestReportDetails(/** @type {Record<string, unknown>} */ (value), key);
  return document.createTextNode(guestReportValue(value, key));
}

/**
 * List of several entries; empty means "nichts gespeichert".
 * @param {unknown[]} list
 * @param {string} key
 * @returns {Node}
 */
function guestReportList(list, key) {
  if (!list.length) return document.createTextNode('nichts gespeichert');
  const ul = guestEl('ul', '', 'access-list');
  for (const entry of list) {
    const li = guestEl('li');
    li.append(guestReportNode(entry, key));
    ul.append(li);
  }
  return ul;
}

/**
 * The words for a stored id: answers of the material advice and the purpose of a wish.
 * @param {string} key
 * @param {unknown} value
 * @param {string} parent
 * @returns {unknown}
 */
function guestReportWord(key, value, parent) {
  if (parent === 'catalog_answers') return guestReportQuestions.find((f) => f.id === key)?.answers.find((a) => a.id === value)?.text ?? value;
  if (key !== 'purpose' || typeof value !== 'string') return value;
  const named = typeof guestPurposeText === 'function' ? guestPurposeText(value) : '';
  return value === 'advice' ? 'Die Werkstatt berät dich' : named || value;
}

/**
 * Details of an object as a list "label – value". Times that the gateway also sends in readable form (field "…_readable") appear once, in the readable form.
 * @param {Record<string, unknown>} object
 * @param {string} [parent] Key under which the object stands
 * @returns {HTMLElement}
 */
function guestReportDetails(object, parent = '') {
  const dl = guestEl('dl', '', 'details');
  for (const [key, raw] of Object.entries(object)) {
    if (key.endsWith('_readable')) continue;
    const record = Object.hasOwn(GUEST_REPORT_DEADLINE_SET, key) ? GUEST_REPORT_DEADLINE_SET[/** @type {keyof typeof GUEST_REPORT_DEADLINE_SET} */ (key)] : '';
    if (parent === 'retention' && record && typeof object[record] === 'string') continue;
    const readable = object[`${key}_readable`];
    const value = typeof readable === 'string' ? readable : guestReportWord(key, raw, parent);
    const dd = guestEl('dd');
    dd.append(guestReportNode(value, key));
    dl.append(guestEl('dt', guestReportName(key, parent)), dd);
  }
  return dl;
}

/**
 * Sections of the page: the fields under "gateway" appear as their own sections, the frame (controller, deadlines, notices) first.
 * @param {Record<string, any>} data response of the gateway
 * @returns {Array<[string, unknown]>} Key and value per section
 */
function guestReportSections(data) {
  const inner = data.gateway && typeof data.gateway === 'object' && !Array.isArray(data.gateway) ? data.gateway : { gateway: data.gateway };
  const frame = Object.entries(data).filter(([k]) => !['kind', 'created', 'created_readable', 'gateway', 'note'].includes(k));
  // the same sentence often appears in the frame and in the gateway's data: each sentence only once (l12d2-7)
  const hints = [...new Set([data.note, inner.notice].filter(Boolean).flatMap((t) => String(t).split(/(?<=\.)\s+/)).map((t) => t.trim()).filter(Boolean))];
  const rest = Object.entries(inner).filter(([k]) => k !== 'notice');
  /** @type {Array<[string, unknown]>} */
  const closing = hints.length ? [['notice', hints.join(' ')]] : [];
  return [...frame, ...rest, ...closing];
}

/**
 * The disclosure as a readable page: heading with date, then one section per area; below it the save-as-file and back buttons.
 * @param {Record<string, any>} data response of the gateway
 * @param {HTMLElement} message Place for notices about saving
 * @returns {void}
 */
function guestInfoPage(data, message) {
  const back = guestEl('button', 'Zurück', 'secondary back');
  back.addEventListener('click', () => { guestStart(); });
  const file = guestEl('button', 'Als Datei speichern', 'secondary');
  file.addEventListener('click', () => guestInfoSave(data, message));
  guestApp.replaceChildren(back, guestEl('h1', 'Deine Daten auf dieser Seite'));
  const state = guestReportTime(data.created);
  guestApp.append(guestEl('p', `${state ? `Stand: ${state}. ` : ''}Das ist auf dieser Seite über dich gespeichert. `
    + 'Wer die Daten bekommt, steht unter „Wer deine Daten bekommt“.', 'hint'));
  for (const [key, value] of guestReportSections(data)) {
    const card = guestEl('section', '', 'card');
    card.append(guestEl('h2', guestReportName(key)), guestReportNode(value, key));
    guestApp.append(card);
  }
  guestApp.append(file, message);
}

/**
 * Also offer the disclosure as a file to save (JSON, for programs and for keeping).
 * @param {Record<string, any>} data
 * @param {HTMLElement} message
 * @returns {void}
 */
function guestInfoSave(data, message) {
  const link = /** @type {HTMLAnchorElement} */ (guestEl('a'));
  link.href = URL.createObjectURL(new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' }));
  link.download = 'my-data.json';
  document.body.append(link);
  link.click();
  link.remove();
  message.className = 'good';
  message.textContent = 'Gespeichert als „my-data.json“ (meist im Ordner „Downloads“). Die Datei ist für Programme gedacht; lesbar ist sie nur mit Übung.';
}

/**
 * "Meine Daten (Auskunft)": fetch the guest's stored data and show it as a readable page (Art. 15 GDPR, without a detour via the workshop).
 * The file to save remains as an extra.
 * @param {HTMLElement} message Place for errors (and later for the notice about the file)
 * @returns {Promise<void>}
 */
async function guestInfo(message) {
  message.className = 'error';
  const r = await guestSend(GUEST_INFO_PATH);
  if (r.status === 401) { await guestExpired(); return; }
  if (r.status !== 200) { message.textContent = r.data.error || GUEST_INFO_ERROR; return; }
  message.textContent = '';
  const options = await guestSend('/api/wishes/options');
  guestReportQuestions = options.status === 200 ? options.data.catalog?.questions ?? [] : [];
  guestInfoPage(r.data, guestEl('p', '', 'error'));
}

/** Collapsible area "Mein Konto": change password, log out, two-factor sign-in, my data, delete account. @returns {HTMLElement} */
function guestAccountArea() {
  const d = /** @type {HTMLDetailsElement} */ (guestEl('details', '', 'card'));
  d.append(guestEl('summary', 'Mein Konto'));
  const box = guestEl('div');
  d.append(box);
  guestClearErrorsOnInput(box);
  const oldPw = guestField('old-password', 'Bisheriges Passwort', 'password', 'current-password', box);
  const fresh = guestField('new-password', 'Neues Passwort (mindestens 12 Zeichen)', 'password', 'new-password', box);
  const repeat = guestField('repeat-password', 'Neues Passwort wiederholen', 'password', 'new-password', box);
  const message = guestEl('p', '', 'error');
  message.setAttribute('role', 'alert');
  const change = guestEl('button', 'Passwort ändern');
  change.addEventListener('click', () => guestWithLock(change, () => guestPasswordChange(oldPw, fresh, repeat, message)));
  const out = guestEl('button', 'Abmelden', 'secondary');
  out.addEventListener('click', async () => { guestStops(); guestDraftDelete(true); await guestSend('/api/auth/logout', {}); await guestStart(); });
  const data = guestEl('button', 'Meine Daten (Auskunft)', 'secondary');
  const dataMessage = guestEl('p', '', 'error');
  dataMessage.setAttribute('role', 'alert');
  data.addEventListener('click', () => guestWithLock(data, () => guestInfo(dataMessage)));
  const dataHint = guestEl('p', 'Sieh nach, was diese Seite über dich gespeichert hat.', 'hint');
  box.append(change, out, message, ...guestFactorSection(d), guestEl('h2', 'Meine Daten'), dataHint, data, dataMessage, ...guestDeleteSection());
  return d;
}

/** Start page after login: greeting, wish list, account area, privacy notice. @param {string} name @returns {Promise<void>} */
async function guestAccount(name) {
  guestStops();
  guestOwner = name;
  guestApp.replaceChildren(guestEl('h1', `Hallo ${name}`));
  await guestWishesList();
  guestApp.append(guestAccountArea(), await guestPrivacyShort());
}

/** Stop the timer of the background poll (when leaving a view). @returns {void} */
function guestStops() {
  if (guestTimer) clearInterval(guestTimer);
  guestTimer = 0;
}

/** Start the background poll: call the function every 30 seconds, not when the tab is hidden. @param {() => Promise<void>} f @returns {void} */
function guestInterval(f) {
  guestStops();
  guestTimer = setInterval(() => { if (!document.hidden) f(); }, GUEST_QUERY_MS);
}

/** Logged out or session expired: back to login. @returns {Promise<void>} */
async function guestExpired() {
  guestStops();
  guestLoggedOut = true;
  await guestStart();
}

/** Ask for the state and show the matching view. @returns {Promise<void>} */
async function guestStart() {
  if (typeof guestDraftSweep === 'function') guestDraftSweep();
  const r = await guestSend('/api/auth/state');
  if (r.status === 503 && r.data.closed) location.reload(); // emergency lock: the page then shows the temporarily-closed notice
  else if (r.status === 0) guestNetworkError();
  else if (r.data.signed_in) await guestAccount(r.data.name);
  else await guestLogin();
}

guestStart();
