'use strict';
// Prefix: guest
// "Mein Konto" › two-factor sign-in of the signed-in guest: state, set up, move to another device, switch off, new backup codes.
// Needs guest.js (guestSend, guestField, guestWithLock, guestExpired) and guest-head.js (guestEl, guestFactorKey). All texts as textContent.
const GUEST_FACTOR_PATH = '/api/auth/two-factor';

/** Send to the gateway; an ended session leads to the login page, any other error goes into the message line. Null on error.
 * @param {string} path
 * @param {object|undefined} body
 * @param {HTMLElement} message
 * @returns {Promise<any>} */
async function guestFactorSend(path, body, message) {
  const r = await guestSend(`${GUEST_FACTOR_PATH}${path}`, body);
  if (r.status === 200) return r.data;
  if (r.status === 401 && r.data.error === 'Bitte anmelden.') await guestExpired();
  else message.textContent = r.data.error || 'Das hat nicht geklappt.';
  return null;
}

/** Error line of a step. @returns {HTMLElement} */
function guestFactorMessage() {
  const message = guestEl('p', '', 'error');
  message.setAttribute('role', 'alert');
  return message;
}

/** Button that locks itself while its action runs. @param {string} text @param {() => unknown} run @param {string} [cssClass] @returns {HTMLElement} */
function guestFactorButton(text, run, cssClass) {
  const button = guestEl('button', text, cssClass);
  button.addEventListener('click', () => guestWithLock(button, async () => { await run(); }));
  return button;
}

/** Show a step in place of the one before and bring it into view. @param {HTMLElement} box @param {Node[]} parts @returns {void} */
function guestFactorStep(box, parts) {
  box.replaceChildren(...parts);
  box.scrollIntoView?.({ block: 'nearest' });
}

/**
 * The state: set up or not, backup codes left, and what can be done. "done" is the notice of the step before.
 * @param {HTMLElement} box
 * @param {string} [done]
 * @returns {Promise<void>}
 */
async function guestFactorShow(box, done) {
  const message = guestFactorMessage();
  box.replaceChildren(message);
  const state = await guestFactorSend('', undefined, message);
  if (!state) return;
  const parts = [guestEl('p', state.set_up ? 'Zwei-Faktor-Anmeldung: eingerichtet' : 'Zwei-Faktor-Anmeldung: nicht eingerichtet')];
  if (done) parts.unshift(guestEl('p', done, 'good'));
  if (!state.set_up) {
    parts.push(guestEl('p', 'Beim Anmelden fragt die Seite dann zusätzlich nach einem Code aus einer Authenticator-App auf deinem Handy.', 'hint'),
      guestFactorButton('Zwei-Faktor-Anmeldung einrichten', () => guestFactorAsk(box, false)));
  } else {
    parts.push(guestEl('p', `Ersatzcodes übrig: ${state.recovery_left}`),
      guestFactorButton('Auf ein anderes Gerät wechseln', () => guestFactorAsk(box, true), 'secondary'),
      guestFactorButton('Neue Ersatzcodes', () => guestFactorRenew(box), 'secondary'),
      state.off_refused ? guestEl('p', state.off_refused, 'hint') : guestFactorButton('Ausschalten', () => guestFactorOff(box), 'secondary'));
  }
  guestFactorStep(box, parts);
}

/**
 * A step that asks for the password (and for a current code once a second factor is set up).
 * @param {HTMLElement} box
 * @param {{ intro: string, withCode: boolean, button: string, run: (body: object, message: HTMLElement) => unknown }} o
 * @returns {void}
 */
function guestFactorProve(box, o) {
  const fields = guestEl('div');
  const pw = guestField('factor-password', 'Dein Passwort', 'password', 'current-password', fields);
  const code = o.withCode ? guestField('factor-code', 'Aktueller Code aus der App oder ein Ersatzcode', 'text', 'one-time-code', fields) : null;
  const message = guestFactorMessage();
  guestFactorStep(box, [guestEl('p', o.intro, 'hint'), fields,
    guestFactorButton(o.button, () => o.run({ password: pw.value, code: code?.value.trim() || undefined }, message)),
    guestFactorButton('Abbrechen', () => guestFactorShow(box), 'secondary'), message]);
}

/** Set up or move to another device: first the password, then the new key. @param {HTMLElement} box @param {boolean} moving @returns {void} */
function guestFactorAsk(box, moving) {
  guestFactorProve(box, { withCode: moving, button: 'Weiter',
    intro: moving ? 'Dein bisheriger Eintrag in der Authenticator-App gilt, bis du den neuen mit einem Code bestätigt hast.'
      : 'Du brauchst eine Authenticator-App auf dem Handy. Bestätige zuerst dein Passwort.',
    /** The password is right: show the new key. */
    run: async (body, message) => {
      const key = await guestFactorSend('/start', body, message);
      if (key) guestFactorConfirm(box, key, moving);
    } });
}

/** QR code, link and key of the new secret, then the first code from the app. @param {HTMLElement} box @param {any} key @param {boolean} moving @returns {void} */
function guestFactorConfirm(box, key, moving) {
  const picture = /** @type {HTMLImageElement} */ (guestEl('img', '', 'qr'));
  picture.src = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(key.qr)}`;
  picture.alt = 'QR-Code für die Authenticator-App';
  const fields = guestEl('div');
  const code = guestField('factor-new-code', 'Code aus der App', 'text', 'one-time-code', fields);
  code.inputMode = 'numeric';
  const message = guestFactorMessage();
  const confirm = guestFactorButton('Bestätigen', async () => {
    const r = await guestFactorSend('/confirm', { code: code.value.trim() }, message);
    if (!r) return;
    const notes = [moving ? 'Dein neues Gerät gilt. Lösche den alten Eintrag in der Authenticator-App.' : 'Die Zwei-Faktor-Anmeldung ist eingerichtet.'];
    if (r.others_signed_out) notes.push('Auf deinen anderen Geräten musst du dich neu anmelden.');
    guestFactorCodes(box, r.recovery, notes.join(' '));
  });
  guestFactorStep(box, [guestEl('p', 'Scanne den QR-Code mit der Authenticator-App. Ist die App auf diesem Handy, tippe auf den Knopf.', 'hint'), picture,
    ...guestFactorKey(key.uri, key.secret), fields, confirm, guestFactorButton('Abbrechen', () => guestFactorShow(box), 'secondary'), message]);
}

/** Switch the second factor off. @param {HTMLElement} box @returns {void} */
function guestFactorOff(box) {
  guestFactorProve(box, { withCode: true, button: 'Jetzt ausschalten',
    intro: 'Danach reicht dein Passwort zum Anmelden. Deine Ersatzcodes gelten nicht mehr.',
    /** Switch off and show the state. */
    run: async (body, message) => {
      const r = await guestFactorSend('/off', body, message);
      if (r) await guestFactorShow(box, `Ausgeschaltet.${r.others_signed_out ? ' Auf deinen anderen Geräten musst du dich neu anmelden.' : ''}`);
    } });
}

/** New backup codes. @param {HTMLElement} box @returns {void} */
function guestFactorRenew(box) {
  guestFactorProve(box, { withCode: true, button: 'Neue Codes erzeugen', intro: 'Die bisherigen Ersatzcodes gelten danach nicht mehr.',
    /** New codes, shown once. */
    run: async (body, message) => {
      const r = await guestFactorSend('/recovery', body, message);
      if (r) guestFactorCodes(box, r.recovery, 'Deine alten Ersatzcodes gelten nicht mehr.');
    } });
}

/** Copy the codes; without the clipboard interface (page without https) select them and copy the old way.
 * @param {string[]} codes
 * @param {HTMLElement} shown
 * @returns {Promise<boolean>} */
async function guestFactorCopy(codes, shown) {
  try {
    await navigator.clipboard.writeText(codes.join('\n'));
    return true;
  } catch {
    getSelection()?.selectAllChildren(shown);
    return document.execCommand('copy');
  }
}

/** The backup codes, shown once. @param {HTMLElement} box @param {string[]} codes @param {string} notice @returns {void} */
function guestFactorCodes(box, codes, notice) {
  const shown = guestEl('p', codes.join('\n'), 'codes');
  const copied = guestEl('p', '', 'good');
  copied.setAttribute('role', 'status');
  guestFactorStep(box, [guestEl('p', notice, 'good'), guestEl('p', 'Schreib dir diese Ersatzcodes auf. Jeder gilt einmal, falls dein Handy weg ist. '
    + 'Sie erscheinen nur jetzt.'), shown,
  guestFactorButton('Codes kopieren', async () => {
    copied.textContent = await guestFactorCopy(codes, shown) ? 'Kopiert.' : 'Kopieren geht hier nicht. Die Codes sind markiert.';
  }, 'secondary'),
  guestFactorButton('Fertig', () => guestFactorShow(box)), copied]);
}

/** Section for "Mein Konto"; it asks for the state when the area is opened. @param {HTMLDetailsElement} area @returns {HTMLElement[]} */
function guestFactorSection(area) {
  const box = guestEl('div');
  box.id = 'guest-two-factor';
  area.addEventListener('toggle', () => { if (area.open && !box.firstChild) void guestFactorShow(box); });
  return [guestEl('h2', 'Zwei-Faktor-Anmeldung'), box];
}
