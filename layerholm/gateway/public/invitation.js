'use strict';
// Prefix: invitation
// Redeem an invitation (and, on /reset/<token>, the reset link):
// name from the link, set password (rules live from the server, repeat, show), optional two-factor.
// All texts as textContent, never as HTML. Network errors are caught and offered with "Noch einmal versuchen".
const invitationApp = document.getElementById('app');
const invitationKey = location.pathname.split('/').pop();
/** The same page also redeems the reset link (path /reset/<token>, workshop switch) */
const INVITATION_RESET = location.pathname.startsWith('/reset/');
const INVITATION_API = `/api/public/${INVITATION_RESET ? 'reset' : 'invitation'}/${encodeURIComponent(invitationKey)}`;
const INVITATION_NETWORK_ERROR = 'Keine Verbindung zur Pforte. Prüfe dein Netz und versuche es noch einmal.';
const INVITATION_RULE_WAIT_MS = 300;
/** Sentence below the button for the authenticator app: the phone can store the code in the password manager (on setup and on reset) */
const INVITATION_SAVE_NOTE = 'Dein Handy speichert den Code in der App, die den Link öffnet. Das kann auch dein Passwort-Manager sein. Such später dort nach „Layerholm“.';

/** Build an element with text. @param {string} day @param {string} [text] @param {string} [cssClass] @returns {HTMLElement} */
function invitationEl(day, text, cssClass) {
  const e = document.createElement(day);
  if (text) e.textContent = text;
  if (cssClass) e.className = cssClass;
  return e;
}

/**
 * Field with label into a container.
 * @param {HTMLElement} target
 * @param {string} id
 * @param {string} text
 * @param {string} typ
 * @param {string} [auto]
 * @returns {HTMLInputElement}
 */
function invitationField(target, id, text, typ, auto) {
  const l = invitationEl('label', text);
  l.setAttribute('for', id);
  const i = /** @type {HTMLInputElement} */ (invitationEl('input'));
  Object.assign(i, { id, type: typ, autocomplete: auto || 'off' });
  target.append(l, i);
  return i;
}

/**
 * Read the response text as an object; anything that is not a JSON object gives an empty object.
 * @param {string} text
 * @returns {any}
 */
function invitationJson(text) {
  try { return text.startsWith('{') ? JSON.parse(text) : {}; } catch { return {}; }
}

/** JSON to the gateway; on a network error status 0 with a message. @param {string} path @param {object} [body] @returns {Promise<{ status: number, data: any }>} */
async function invitationSend(path, body) {
  try {
    const options = body ? { method: 'POST', headers: { ...GUEST_DIALECT_HEADERS, 'Content-Type': 'application/json' }, body: JSON.stringify(body) }
      : { method: 'GET', headers: GUEST_DIALECT_HEADERS };
    const r = await fetch(path, options);
    return { status: r.status, data: invitationJson(await r.text()) };
  } catch {
    return { status: 0, data: { error: INVITATION_NETWORK_ERROR } };
  }
}

/** Message that the link is no longer valid, or network error (then with a retry button). @param {string} text @param {boolean} [retryable] @returns {void} */
function invitationShowMessage(text, retryable) {
  const card = invitationEl('div', '', 'card');
  card.append(invitationEl('p', text, 'error'));
  if (!retryable) card.append(...invitationToLogin());
  if (retryable) {
    const k = invitationEl('button', 'Noch einmal versuchen');
    k.addEventListener('click', () => { invitationLoad(); });
    card.append(k);
  }
  invitationApp.replaceChildren(invitationEl('h1', INVITATION_RESET ? 'Zugang zurücksetzen' : 'Einladung'), card);
}

/** The way on from a link that no longer works: whoever used it already signs in. Says nothing about whether an account exists. @returns {HTMLElement[]} */
function invitationToLogin() {
  const login = invitationEl('button', 'Zur Anmeldung');
  login.addEventListener('click', () => { location.href = '/guest'; });
  return [invitationEl('p', INVITATION_RESET ? 'Hast du dein neues Passwort schon gespeichert?' : 'Hast du dein Konto schon angelegt?'), login];
}

/** Show backup codes after setting up the second factor. @param {string[]} codes @returns {void} */
function invitationCodes(codes) {
  const card = invitationEl('div', '', 'card');
  const intro = INVITATION_RESET ? 'Schreib dir diese neuen Ersatzcodes auf. Jeder gilt einmal, falls dein Handy weg ist. Die alten Codes gelten nicht mehr.'
    : 'Schreib dir diese Ersatzcodes auf. Jeder gilt einmal, falls dein Handy weg ist.';
  card.append(invitationEl('h1', INVITATION_RESET ? 'Dein Zugang ist neu' : 'Dein Konto ist da'), invitationEl('p', intro));
  card.append(invitationEl('p', codes.join('  '), 'codes'));
  const next = invitationEl('button', 'Weiter');
  next.addEventListener('click', () => { location.href = '/guest'; });
  card.append(next);
  invitationApp.replaceChildren(card);
}

/** Live display of the password rules (the server checks, the page only shows). @param {HTMLElement} list @param {HTMLInputElement} pw @param {string} name @returns {void} */
function invitationRulesLive(list, pw, name) {
  /** @type {ReturnType<typeof setTimeout>|undefined} */
  let timer;
  let counter = 0;
  /** Ask the server for the rules and show them; only the latest answer counts. */
  const refresh = async () => {
    const myTurn = ++counter;
    const r = await invitationSend('/api/public/password-rules', { password: pw.value, name });
    if (myTurn !== counter || r.status !== 200) return;
    const note = r.data.needs_all ? [invitationEl('li', 'Von unterwegs musst du alle Punkte erfüllen, außer du richtest unten die Zwei-Faktor-Anmeldung ein.', 'hint')] : [];
    list.replaceChildren(...r.data.rules.map((/** @type {{ text: string, ok: boolean, required: boolean }} */ g) => {
      const satisfied = g.ok && pw.value !== ''; // without input nothing is satisfied, even if the server sees the rule as not violated then
      const li = invitationEl('li', `${g.text} (${g.required ? 'Pflicht' : 'empfohlen'})`, satisfied ? 'ok' : '');
      li.setAttribute('aria-label', `${g.text}, ${g.required ? 'Pflicht' : 'empfohlen'}: ${satisfied ? 'erfüllt' : 'noch nicht erfüllt'}`);
      return li;
    }), ...note);
  };
  pw.addEventListener('input', () => { clearTimeout(timer); timer = setTimeout(refresh, INVITATION_RULE_WAIT_MS); });
  refresh();
}

/**
 * Two-factor block: collapsed, with link to the authenticator app, key and code field only in the block. Open when the workshop asks for it from
 * outside, now (second_factor_required) or later (second_factor_outside, the guest is at home and may leave it).
 * @param {{ secret: string, uri: string, second_factor_required?: boolean, second_factor_outside?: boolean }} e
 * @returns {{ block: HTMLElement, code: HTMLInputElement }}
 */
function invitationTwoFactor(e) {
  const block = /** @type {HTMLDetailsElement} */ (invitationEl('details'));
  block.open = Boolean(e.second_factor_required || e.second_factor_outside);
  const later = e.second_factor_outside ? 'für unterwegs nötig' : 'empfohlen';
  const must = e.second_factor_required ? 'nötig' : later;
  block.append(invitationEl('summary', `Zwei-Faktor-Anmeldung ${INVITATION_RESET ? 'neu ' : ''}einrichten (${must})`),
    invitationEl('p', 'Eine Authenticator-App auf dem Handy macht dein Konto sicherer. '
      + (INVITATION_RESET ? 'Dein bisheriger Eintrag in der App gilt danach nicht mehr: lösche ihn dort und lege den neuen an. ' : '')
      + 'Tippe auf den Knopf, um die App zu öffnen.', 'hint'));
  if (e.second_factor_outside && !e.second_factor_required) {
    block.append(invitationEl('p', 'Ohne sie kannst du dich von unterwegs nicht anmelden. Im Heimnetz geht es auch ohne.', 'hint outside-note'));
  }
  const link = /** @type {HTMLAnchorElement} */ (invitationEl('a', 'In der Authenticator-App öffnen', 'button-link'));
  link.href = e.uri;
  block.append(link, invitationEl('p', INVITATION_SAVE_NOTE, 'hint'), invitationEl('p', 'Klappt das nicht, trage diesen Schlüssel in der App ein:', 'hint'),
    invitationEl('p', e.secret, 'secret'), invitationEl('p', 'Danach den Code aus der App hier eintragen:', 'hint'));
  const code = invitationField(block, 'code', 'Code aus der App', 'text', 'one-time-code');
  code.inputMode = 'numeric';
  return { block, code };
}

/** Introductory paragraph of the form (on reset with what changes and what stays). @returns {HTMLElement} */
function invitationIntro() {
  if (!INVITATION_RESET) return invitationEl('p', 'Lege dein Passwort fest. Damit meldest du dich später an.');
  return invitationEl('p', 'Lege ein neues Passwort fest. Dein altes Passwort und deine alten Ersatzcodes gelten danach nicht mehr, und du wirst überall abgemeldet. '
    + 'Deine Wünsche und Nachrichten bleiben.');
}

/** Form for creating an account. @param {Parameters<typeof invitationTwoFactor>[0] & { name: string }} e @returns {void} */
function invitationForm(e) {
  const card = invitationEl('div', '', 'card');
  if (typeof guestClearErrorsOnInput === 'function') guestClearErrorsOnInput(card); // guest-head.js
  invitationApp.replaceChildren(invitationEl('h1', `Hallo ${e.name}`), card);
  card.append(invitationIntro());
  const pw = invitationField(card, 'pw', 'Passwort', 'password', 'new-password');
  const rules = invitationEl('ul', '', 'rules');
  rules.setAttribute('aria-live', 'polite');
  card.append(rules);
  const repeatInput = invitationField(card, 'pw2', 'Passwort wiederholen', 'password', 'new-password');
  const show = invitationEl('label', '', 'inline');
  const check = /** @type {HTMLInputElement} */ (invitationEl('input')); check.type = 'checkbox';
  show.append(check, document.createTextNode(' Passwort anzeigen'));
  check.addEventListener('change', () => { pw.type = check.checked ? 'text' : 'password'; repeatInput.type = pw.type; });
  card.append(show);
  invitationRulesLive(rules, pw, e.name);
  const two = invitationTwoFactor(e);
  const error = invitationEl('p', '', 'error');
  error.setAttribute('role', 'alert');
  const buttonEl = invitationEl('button', INVITATION_RESET ? 'Neues Passwort speichern' : 'Konto anlegen');
  const ask = invitationEl('div'); // the question about a code in a closed block
  buttonEl.addEventListener('click', () => invitationCodeGo(/** @type {any} */ (two), ask, (code) => invitationSubmit(e, pw.value, repeatInput.value, code, error, buttonEl)));
  card.append(two.block, buttonEl, ask, error);
  invitationPrivacy().then((d) => invitationApp.append(d));
}

/**
 * Send with the code of the open block. A code typed into a block the guest closed again is not dropped silently: the page asks first.
 * @param {{ block: HTMLDetailsElement, code: HTMLInputElement }} two
 * @param {HTMLElement} ask place of the question
 * @param {(code: string) => unknown} send
 * @returns {void}
 */
function invitationCodeGo(two, ask, send) {
  ask.replaceChildren();
  if (two.block.open || !two.code.value) { send(two.block.open ? two.code.value : ''); return; }
  const yes = invitationEl('button', 'Mit Zwei-Faktor-Anmeldung');
  const no = invitationEl('button', 'Ohne Zwei-Faktor-Anmeldung', 'secondary');
  yes.addEventListener('click', () => { two.block.open = true; ask.replaceChildren(); send(two.code.value); });
  no.addEventListener('click', () => { two.code.value = ''; ask.replaceChildren(); send(''); });
  const actions = invitationEl('div', '', 'actions');
  actions.append(yes, no);
  const question = invitationEl('p', 'Du hast einen Code eingetragen und den Abschnitt wieder zugeklappt. Wie soll es weitergehen?', 'error');
  question.setAttribute('role', 'alert');
  ask.append(question, actions);
  ask.scrollIntoView?.({ block: 'center' });
}

/** Set the error message and bring it into view (it sits below the long form). @param {HTMLElement} error @param {string} text @returns {void} */
function invitationErrorShow(error, text) {
  error.textContent = text;
  error.scrollIntoView?.({ block: 'center' });
}

/**
 * Create the account.
 * @param {any} e
 * @param {string} password
 * @param {string} repeated
 * @param {string} code
 * @param {HTMLElement} error
 * @param {HTMLElement} buttonEl
 * @returns {Promise<void>}
 */
async function invitationSubmit(e, password, repeated, code, error, buttonEl) {
  if (buttonEl.hasAttribute('disabled')) return; // a second tap while the first request runs
  if (password !== repeated) { invitationErrorShow(error, 'Die beiden Passwörter sind nicht gleich.'); return; }
  buttonEl.setAttribute('disabled', '');
  const r = await invitationSend(INVITATION_API, { password, secret: code ? e.secret : undefined, code: code || undefined });
  buttonEl.removeAttribute('disabled');
  if (r.status !== 200) { invitationErrorShow(error, r.data.error || 'Das hat nicht geklappt.'); return; }
  if (r.data.recovery) invitationCodes(r.data.recovery); else location.href = '/guest';
}

/** Privacy notice (expandable, short version from privacy-text.js). @returns {Promise<HTMLElement>} */
async function invitationPrivacy() {
  const r = await invitationSend('/api/auth/info');
  return privacyWithFooter(r.status === 200 ? r.data : {});
}

/** Load the invitation and show the form. @returns {Promise<void>} */
async function invitationLoad() {
  const r = await invitationSend(INVITATION_API);
  if (r.status === 200) invitationForm(r.data);
  else invitationShowMessage(r.data.error || 'Der Link gilt nicht mehr.', r.status === 0);
}

invitationLoad();
