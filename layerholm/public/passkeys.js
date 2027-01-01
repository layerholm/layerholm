'use strict';
/* Layerholm – passkeys: the button on the sign-in screen and the list in the own account. The password always stays.
   Depends on: basics.js (api, esc, toast, fail, fmtDate, $, $$, me), forms.js (formOpenModal, lockedClick). Server: lib/auth/passkeys.js. */
// Prefix: passkey – global names in this file are called passkey… or PASSKEY_…

const PASSKEY_NEEDS_HTTPS = 'Passkeys gehen nur über HTTPS oder auf diesem Rechner (localhost). So verlangt es der Browser.';
const PASSKEY_NEEDS_NAME = 'Passkeys gehen nur über eine Adresse mit Namen, nicht über eine IP-Adresse. So verlangt es der Browser.';

/**
 * Why passkeys do not work on this page ('' = they do).
 * @param {{ hostname: string }} [place] address of the page
 * @param {{ secure: boolean, api: unknown }} [browser] what the browser offers
 * @returns {string}
 */
function passkeyWhyNot(place = location, browser = { secure: window.isSecureContext, api: window.PublicKeyCredential }) {
  const name = String(place.hostname);
  if (/^[\d.]+$/.test(name) || name.startsWith('[')) return PASSKEY_NEEDS_NAME;
  if (!browser.secure) return PASSKEY_NEEDS_HTTPS;
  return browser.api ? '' : 'Dieser Browser kann keine Passkeys.';
}

/** Length of the day in an ISO time (YYYY-MM-DD) */
const PASSKEY_DAY_CHARS = 10;

/** base64url text to bytes. @param {string} text @returns {Uint8Array<ArrayBuffer>} */
const passkeyBytes = (text) => Uint8Array.from(atob(text.replace(/-/g, '+').replace(/_/g, '/')), (c) => c.charCodeAt(0));
/** Bytes to base64url text. @param {ArrayBuffer} buffer @returns {string} */
const passkeyText = (buffer) => btoa(String.fromCharCode(...new Uint8Array(buffer))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');

/** The message for a cancelled or refused device dialog. @param {any} e @returns {Error} */
function passkeyError(e) {
  if (e?.name === 'NotAllowedError' || e?.name === 'AbortError') return new Error('Abgebrochen oder Zeit abgelaufen.');
  return e?.name === 'InvalidStateError' ? new Error('Auf diesem Gerät gibt es schon einen Passkey für dieses Konto.') : e;
}

/**
 * Ask the device for a new passkey and give the answer in the form the server reads.
 * @param {any} options publicKey options of the server
 * @returns {Promise<object>}
 */
async function passkeyCreate(options) {
  const publicKey = { ...options, challenge: passkeyBytes(options.challenge), user: { ...options.user, id: passkeyBytes(options.user.id) },
    excludeCredentials: options.excludeCredentials.map((c) => ({ ...c, id: passkeyBytes(c.id) })) };
  const made = /** @type {any} */ (await navigator.credentials.create({ publicKey }).catch((e) => { throw passkeyError(e); }));
  return { id: made.id, response: { clientDataJSON: passkeyText(made.response.clientDataJSON), attestationObject: passkeyText(made.response.attestationObject) } };
}

/** Ask the device to sign the challenge. @param {any} options @returns {Promise<object>} */
async function passkeyGet(options) {
  const publicKey = { ...options, challenge: passkeyBytes(options.challenge) };
  const got = /** @type {any} */ (await navigator.credentials.get({ publicKey }).catch((e) => { throw passkeyError(e); }));
  const r = got.response;
  return { id: got.id, response: { clientDataJSON: passkeyText(r.clientDataJSON), authenticatorData: passkeyText(r.authenticatorData),
    signature: passkeyText(r.signature), userHandle: r.userHandle ? passkeyText(r.userHandle) : '' } };
}

/** POST without sign-in; the server's error sentence becomes the error. @param {string} path @param {object} body @returns {Promise<any>} */
async function passkeyPost(path, body) {
  const response = await fetch(`/api/${path}`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
  const answer = await response.json().catch(() => ({})); // no JSON answer: the status code below reports it
  if (!response.ok) throw new Error(answer.error || `Fehler ${response.status}`);
  return answer;
}

/**
 * The button on the sign-in screen (or the sentence why it cannot work here).
 * @param {HTMLElement} form sign-in form
 * @param {() => Promise<void>} signedIn what happens after success
 * @returns {void}
 */
function passkeySignInButton(form, signedIn) {
  const why = passkeyWhyNot();
  const submit = form.querySelector('button[type="submit"]');
  submit?.insertAdjacentHTML('afterend', why ? `<p class="small muted" id="passkey-why" data-css="margin:8px 0 0">${esc(why)}</p>`
    : '<button type="button" class="btn block" id="passkey-login" data-css="margin-top:8px">Mit Passkey anmelden</button>');
  form.querySelector('#passkey-login')?.addEventListener('click', lockedClick(async () => {
    const errorBox = $('#auth-err');
    errorBox.textContent = '';
    try {
      const { publicKey } = await passkeyPost('auth/passkey/options', {});
      await passkeyPost('auth/passkey/login', await passkeyGet(publicKey));
      await signedIn();
    } catch (e) { errorBox.textContent = e.message; }
  }));
}

/** One passkey in the list. @param {any} key @returns {string} */
function passkeyRowHtml(key) {
  const used = key.last_used ? `zuletzt benutzt ${fmtDate(key.last_used.slice(0, PASSKEY_DAY_CHARS))}` : 'noch nie benutzt';
  const elsewhere = key.rp_id === location.hostname ? '' : ` · gilt für ${esc(key.rp_id)}`;
  return `<div data-css="display:flex;flex-wrap:wrap;gap:8px;align-items:center;justify-content:space-between;margin:0 0 12px" data-passkey-row>
    <div data-css="flex:1 1 180px;min-width:0"><b>${esc(key.name)}</b>
      <div class="small muted">angelegt ${fmtDate(key.created_at.slice(0, PASSKEY_DAY_CHARS))} · ${used}${elsewhere}</div></div>
    <div data-css="display:flex;gap:8px"><button type="button" class="btn sm" data-passkey-name="${key.id}">Umbenennen</button>
      <button type="button" class="btn sm" data-passkey-del="${key.id}">Löschen</button></div></div>`;
}

/** Window: add a passkey (name, password, then the dialog of the device). @param {HTMLElement} box @returns {void} */
function passkeyAddDialog(box) {
  formOpenModal({ title: 'Passkey hinzufügen', submitLabel: 'Weiter', body: `<div class="form-grid">
      <label class="field full">Name<input type="text" name="name" maxlength="40" required placeholder="z. B. mein Handy"></label>
      <label class="field full">Dein Passwort<input type="password" name="password" autocomplete="current-password" required></label></div>
    <p class="small muted">Danach fragt dein Gerät nach Fingerabdruck, Gesicht oder PIN. Der geheime Schlüssel bleibt auf dem Gerät.</p>`,
    /** Create the passkey. @param {any} data @returns {Promise<boolean>} */
    async onSubmit(data) {
      const { publicKey } = await api('POST', 'auth/passkeys/options', { password: data.password });
      await api('POST', 'auth/passkeys', { ...await passkeyCreate(publicKey), name: data.name });
      toast('Passkey angelegt');
      void passkeySection(box);
      return true;
    } });
}

/** Window: rename a passkey. @param {HTMLElement} box @param {any} key @returns {void} */
function passkeyRenameDialog(box, key) {
  formOpenModal({ title: 'Passkey umbenennen', body: `<label class="field">Name<input type="text" name="name" maxlength="40" required value="${esc(key.name)}"></label>`,
    /** Save the name. @param {any} data @returns {Promise<boolean>} */
    async onSubmit(data) {
      await api('PUT', `auth/passkeys/${key.id}`, { name: data.name });
      void passkeySection(box);
      return true;
    } });
}

/** Delete after the question. @param {HTMLElement} box @param {any} key @returns {Promise<void>} */
async function passkeyDelete(box, key) {
  if (!confirm(`Passkey „${key.name}“ löschen? Mit dem Passwort kommst du weiter hinein. Das lässt sich nicht rückgängig machen. Lösche ihn auch auf dem Gerät.`)) return;
  try { await api('DELETE', `auth/passkeys/${key.id}`); } catch (e) { fail(e); }
  await passkeySection(box);
}

/** The passkey section of the own account. @param {HTMLElement} box @returns {Promise<void>} */
async function passkeySection(box) {
  let items;
  try { ({ items } = await api('GET', 'auth/passkeys')); } catch (e) {
    box.innerHTML = `<div class="muted small">${esc(e.message)}</div>`;
    return;
  }
  const why = passkeyWhyNot();
  box.innerHTML = `<p class="small muted" data-css="margin-top:0">Anmelden mit Fingerabdruck, Gesicht oder PIN. Dein Passwort gilt weiter.
      Ein Passkey gilt nur unter der Adresse, unter der du ihn angelegt hast.</p>
    ${items.map(passkeyRowHtml).join('') || '<p class="small muted">Noch kein Passkey.</p>'}
    ${why ? `<p class="small warn-txt" id="passkey-why">${esc(why)}</p>` : '<button type="button" class="btn block" id="passkey-add">+ Passkey hinzufügen</button>'}`;
  $('#passkey-add', box)?.addEventListener('click', () => passkeyAddDialog(box));
  /** The key behind a button. */
  const of = (/** @type {string|undefined} */ id) => items.find((/** @type {any} */ k) => k.id === Number(id));
  $$('[data-passkey-name]', box).forEach((b) => b.addEventListener('click', () => passkeyRenameDialog(box, of(b.dataset.passkeyName))));
  $$('[data-passkey-del]', box).forEach((b) => b.addEventListener('click', lockedClick(() => passkeyDelete(box, of(b.dataset.passkeyDel)))));
}
