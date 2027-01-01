'use strict';
/* Layerholm – sign-in, first admin account, own account, user management, two-factor, access from outside.
   Setup wizard and shortcut for first-time users: setup.js (loads afterwards, same prefix auth). */
// Prefix: auth – global names in this file are called auth… or AUTH_… (tools/global-names.mjs checks this)
/**
 * Types for sign-in, users and access from outside.
 * @typedef {{ id: number, name: string, role: string, role_label: string, last_login?: string|null, totp?: boolean, created_at?: string|null,
 *   areas?: Record<string, boolean> }} AuthUser
 *   account from /api/auth/state or GET users
 * @typedef {{ users: AuthUser[], roles: Object<string,string>, starts: Object<string,string>|null, areas: Object<string,string> }} AuthUsersInfo
 *   user list with roles, areas and start pages
 * @typedef {{ enabled: boolean, admins_without_2fa: string[], you_external?: boolean, proxies?: string[], seen_from?: string }} AuthExternal response of GET auth/external
 * @typedef {{ scope: 'network'|'local', running: 'network'|'local', restart_needed: boolean, locked: boolean, source: string,
 *   platform: 'windows'|'linux'|'container' }} AuthBind response of GET auth/bind
 */

const AUTH_MIN_PASSWORD_LENGTH = 8;
// Short pause until a window that was just closed is really gone before the next one opens
const AUTH_MODAL_SWITCH_MS = 50;

/**
 * Before start: signed in? Otherwise show the sign-in or setup screen (the page reloads after success)
 * @returns {Promise<boolean>} true if the app may start
 */
async function authEnsureLogin() {
  let authState;
  try { authState = await (await fetch('/api/auth/state')).json(); } catch { return true; } // server unreachable: app shows its own errors
  if (authState.user) {
    me = authState.user;
    document.documentElement.dataset.role = me.role;
    return true;
  }
  authShowLogin(authState.setup, authState.db_aside, authState.data_hint, !!authState.setup_code);
  return false;
}

/* ---------- Setup code (first step before the first account, lib/auth/setup-code.js) ---------- */
/** The verified setup code; it goes along as a header in all setup paths (memory only, never stored in the browser) */
let authSetupCode = '';
/** Header for the setup paths before the first account (empty as long as no code is entered). @returns {Object<string, string>} */
function authSetupHeaders() { return authSetupCode ? { 'X-Setup-Code': authSetupCode } : {}; }

const AUTH_CODE_FIND_HTML = `<ul class="small muted" data-css="margin:8px 0 0 18px;padding:0">
      <li><b>Windows:</b> auf der letzten Seite des Setups. Später im Startmenü <b>Layerholm Einrichtungscode</b> öffnen.</li>
      <li><b>Windows ohne Setup</b> (Start mit <code>start-windows.cmd</code>): im Konsolenfenster; später in der Datei
        <code>setup-code.txt</code> im Ordner <code>%LOCALAPPDATA%\\Layerholm</code>.</li>
      <li><b>Linux und Proxmox:</b> am Ende der Installation; später mit <code>cat /var/lib/layerholm/setup-code.txt</code> als root.</li>
      <li><b>Docker:</b> mit <code>docker logs</code> und dem Namen des Containers, die Zeile „Einrichtungscode“.</li>
      <li><b>Home Assistant:</b> im Add-on Layerholm auf dem Reiter „Protokoll“.</li></ul>`;

/**
 * First setup step: ask for the setup code and say where to find it.
 * @returns {string} HTML
 */
function authSetupCodeHtml() {
  return `<form class="auth-card card card-pad" id="auth-code-step" autocomplete="off">
    <div class="auth-logo"><img src="icon.svg" width="60" height="60" alt="" data-css="border-radius:14px"></div>
    <h2 data-css="margin:0 0 4px">Willkommen bei Layerholm</h2>
    <p class="muted small" data-css="margin:0 0 12px"><b>Schritt 1: Einrichtungscode.</b> Er verhindert, dass jemand anderes im Netz das erste Konto anlegt oder Sicherungen
      einspielt. Du findest ihn dort, wo Layerholm läuft:</p>
    ${AUTH_CODE_FIND_HTML}
    <label class="field" data-css="margin-top:12px">Einrichtungscode<input type="text" id="auth-setup-code" class="auth-code-input" name="setup-code" autocomplete="off"
      autocapitalize="characters" spellcheck="false" maxlength="20" placeholder="ABCD-EFGH-JKMN" required></label>
    <div class="small bad-txt" id="auth-code-err" role="alert" data-css="min-height:1.2em;margin:6px 0"></div>
    <button class="btn primary block" type="submit">Weiter</button>
    ${sourceFootHtml()}
  </form>`;
}

/**
 * Shows the "setup code" step on screen; after the right code it is removed and `next` is called.
 * @param {HTMLElement} screen screen #auth-screen
 * @param {() => void} next shows the next step
 * @returns {void}
 */
function authShowCodeStep(screen, next) {
  screen.innerHTML = authSetupCodeHtml();
  document.body.appendChild(screen);
  $('#auth-code-step').addEventListener('submit', lockedSubmit((ev) => authSetupCodeSubmit(ev, () => { screen.remove(); next(); })));
  authUseLinkCode();
  setTimeout(() => $('#auth-setup-code') && $('#auth-setup-code').focus(), AUTH_MODAL_SWITCH_MS);
}

/**
 * Have the code checked; if it is right, continue with the account form.
 * @param {Event} ev submit event of #auth-code-step
 * @param {() => void} next shows the next step
 * @returns {Promise<void>}
 */
async function authSetupCodeSubmit(ev, next) {
  ev.preventDefault();
  const typed = inputValue('#auth-setup-code').trim();
  const errorBox = $('#auth-code-err');
  const fromLink = typed === authLinkCode;
  authLinkCode = '';
  try {
    const response = await fetch('/api/auth/setup-code', { method: 'POST', headers: { 'X-Setup-Code': typed } });
    const answer = await response.json().catch(() => ({})); // no JSON answer: the status code below reports it
    if (!response.ok) { authSetupCodeRefused(errorBox, fromLink, response.status, answer.error); return; }
    authSetupCode = typed;
    next();
  } catch (e) { errorBox.textContent = e.message; }
}

/* ---------- Sign-in screen ---------- */
const AUTH_MOVE_HTML = `<div class="auth-move">
      <p class="muted small" data-css="margin:14px 0 6px"><b>Schon Daten aus einer anderen
        Installation?</b> Umzugspaket (<code>.tar</code>) oder Datenbank-Sicherung (<code>.db</code>) einspielen. Layerholm übernimmt Konten, Einstellungen, Lager und Drucke,
        du meldest dich danach mit deinem bisherigen Konto an.</p>
      <label class="btn block">${iconHtml('upload')} Daten einspielen<input type="file" id="auth-move" accept=".tar,.db" hidden></label>
      <div class="small" id="auth-move-prog" data-css="margin-top:6px"></div>
      <button type="button" class="btn block" id="auth-nas-open" data-css="margin-top:8px">${iconHtml('disk')} Aus Sicherung auf dem NAS wiederherstellen</button>
      <div id="auth-nas" hidden data-css="margin-top:8px">
        <p class="muted small" data-css="margin:0 0 6px">Freigabe bzw. Ordner, in dem die NAS-Kopie oder Komplettsicherung von Layerholm liegt (z. B.
          <code>\\\\NAS\\Backups\\Layerholm</code> oder <code>/mnt/backup</code>).</p>
        <label class="field">Freigabe oder Ordner<input id="auth-nas-target" autocomplete="off" spellcheck="false" placeholder="\\\\nas\\backup\\layerholm"></label>
        <label class="field">Benutzer<input id="auth-nas-user" autocomplete="off" spellcheck="false"></label>
        <label class="field">Passwort<input type="password" id="auth-nas-pass" autocomplete="off"></label>
        <label class="field">Domäne / Arbeitsgruppe <small class="muted">(meist leer)</small><input id="auth-nas-domain" autocomplete="off"></label>
        <label class="check"><input type="checkbox" id="auth-nas-save"> Zugang danach für die NAS-Kopie speichern</label>
        <button type="button" class="btn block" id="auth-nas-list" data-css="margin-top:6px">Sicherungen suchen</button>
        <div class="small" id="auth-nas-out" data-css="margin-top:6px"></div>
      </div></div>`;
const AUTH_FORGOT_HTML = `<p class="muted small" data-css="margin:10px 0 0">Passwort vergessen? Ein Admin setzt es unter Einstellungen › Konto & Benutzer neu.
  Ausgesperrt: siehe Heft „Installation und Einrichtung“, „Passwort vergessen und kein Admin mehr da“.</p>`;

/**
 * Is the page served unencrypted (http) and not on this machine itself? Then phone browsers treat it as "not secure".
 * @param {{ protocol: string, hostname: string }} [place] address of the page (default: the current one)
 * @returns {boolean}
 */
function authWithoutHttps(place = location) {
  const name = String(place.hostname).toLowerCase();
  return place.protocol === 'http:' && !['localhost', '127.0.0.1', '[::1]', '::1'].includes(name) && !name.endsWith('.localhost');
}
const AUTH_HTTP_HTML = `<div class="small warn-txt" id="auth-http" role="note" data-css="margin:0 0 10px"><b>Diese Verbindung ist nicht verschlüsselt (http).</b>
  Anmelden geht trotzdem. Dir fehlen am Handy dann: Layerholm als eigene App auf dem Startbildschirm, Offline lesen, NFC lesen und schreiben, das Kamera-Livebild
  und teils die Zwischenablage. Chrome und Safari nennen die Seite „nicht sicher“ und bieten manchmal keinen Passwort-Speicher an. Von außerhalb deines Heimnetzes
  geht Layerholm nur mit HTTPS. Anleitung: Heft „Installation und Einrichtung“, Kapitel „HTTPS Schritt für Schritt“.</div>`;

/**
 * Form for signing in or creating the first admin account.
 * @param {boolean} setup true = create the first admin account, false = sign in
 * @returns {string} HTML
 */
function authLoginFormHtml(setup) {
  const intro = setup
    ? 'Lege dein Admin-Konto an. Damit meldest du dich künftig an; weitere Personen fügst du später unter Einstellungen › Konto & Benutzer hinzu.'
    : 'Layerholm ist geschützt. Melde dich einmal an, das Gerät bleibt ein Jahr angemeldet.';
  return `<form class="auth-card card card-pad" id="auth-form" autocomplete="on">
    <div class="auth-logo"><img src="icon.svg" width="60" height="60" alt="" data-css="border-radius:14px"></div>
    <h2 data-css="margin:0 0 4px">${setup ? 'Willkommen bei Layerholm' : 'Anmelden'}</h2>
    <p class="muted small" data-css="margin:0 0 12px">${intro}</p>
    <label class="field">Name<input type="text" name="name" id="auth-name" autocomplete="username" required></label>
    ${setup ? '<p class="small muted" data-css="margin:-4px 0 8px">Zum Beispiel dein Vorname. Mit diesem Namen meldest du dich an.</p>' : ''}
    <label class="field">Passwort<input type="password" name="password" autocomplete="${setup ? 'new-password' : 'current-password'}" required minlength="${setup
      ? AUTH_MIN_PASSWORD_LENGTH : 1}"></label>
    ${setup ? `<p class="small muted" data-css="margin:-4px 0 8px">Mindestens ${AUTH_MIN_PASSWORD_LENGTH} Zeichen. Schreib es dir auf.</p>` : ''}
    ${setup ? '<label class="field">Passwort wiederholen<input type="password" name="password2" autocomplete="new-password" ' +
      `required minlength="${AUTH_MIN_PASSWORD_LENGTH}"></label>` : ''}
    <label class="field" id="auth-code-wrap" hidden>Code aus der Authenticator-App <small class="muted">(oder ein Ersatzcode)</small>` +
      `<input type="text" name="code" id="auth-code" inputmode="numeric" autocomplete="one-time-code" placeholder="123456"></label>
    ${authWithoutHttps() ? AUTH_HTTP_HTML : ''}
    <div class="small bad-txt" id="auth-err" data-css="min-height:1.2em;margin:6px 0"></div>
    <button class="btn primary block" type="submit">${setup ? 'Konto anlegen' : 'Anmelden'}</button>
    ${setup ? AUTH_MOVE_HTML : ''}
    ${setup ? '' : AUTH_FORGOT_HTML}
    ${sourceFootHtml()}
  </form>`;
}

/**
 * Box "data folder empty" for the setup page under Docker: first the sentence for new installs (all clear), then two sentences on the situation and the steps as a list.
 * @param {string} text lines (first two: situation and advice, last: new install, the steps in between)
 * @returns {string} HTML
 */
function authDataHintHtml(text) {
  const lines = text.split('\n');
  const steps = lines.slice(2, -1).map((z) => `<li>${esc(z)}</li>`).join('');
  return `<div class="card card-pad" id="auth-data-hint" role="alert" data-css="margin:0 0 12px;border:2px solid var(--warn)">
    <div class="small" data-css="margin-bottom:6px"><b>${esc(lines.at(-1) ?? '')}</b></div>
    <b>⚠ ${esc(lines[0])}</b> ${esc(lines[1])}<ol data-css="margin:6px 0 0 18px;padding:0">${steps}</ol></div>`;
}

/**
 * Puts the sign-in or setup screen over the page (only once).
 * @param {boolean} setup true = create the first admin account
 * @param {string} [dbAside] damaged database set aside at start (note on the setup page)
 * @param {string} [dataHint] Docker: the data folder is empty, maybe the data is still in the old host folder (lines separated by \n)
 * @param {boolean} [codeRequired] true = ask for the setup code first, before the first account
 * @returns {void}
 */
function authShowLogin(setup, dbAside = '', dataHint = '', codeRequired = false) {
  if ($('#auth-screen')) return;
  const screen = document.createElement('div');
  screen.id = 'auth-screen';
  if (setup && codeRequired && !authSetupCode) return authShowCodeStep(screen, () => authShowLogin(setup, dbAside, dataHint, codeRequired));
  screen.innerHTML = authLoginFormHtml(setup);
  if (setup && dataHint) screen.querySelector('#auth-form p.muted')?.insertAdjacentHTML('afterend', authDataHintHtml(dataHint));
  // database was damaged at start and set aside (lib/db/database-start.js): say what to do
  if (setup && dbAside) screen.querySelector('.auth-move')?.insertAdjacentHTML('beforebegin', `<div class="card card-pad" role="alert"
    data-css="margin-top:12px;border:2px solid var(--warn)"><b>⚠ Die Datenbank war beschädigt.</b> Layerholm hat sie als <code>${esc(dbAside)}</code>
    beiseitegelegt, nichts ist gelöscht.
    Lege <b>kein neues Konto</b> an. Spiele eine Sicherung ein: die nächtlichen Sicherungen dieses Geräts gleich hier, sonst
    unten vom NAS oder aus einer Datei.
    <button type="button" class="btn block" id="auth-lokal-list" data-css="margin-top:8px">${iconHtml('disk')} Sicherungen auf diesem Gerät zeigen</button>
    <div class="small" id="auth-lokal-out" data-css="margin-top:6px"></div></div>`);
  authPlaceScreen(screen);
  // audit run 9, BT9c-08: the backups folder is not in any share in the HA add-on – so offer the own backups directly
  $('#auth-lokal-list')?.addEventListener('click', () => backupNasShow($('#auth-lokal-out'), { target: '', local: true }, authAfterMove));
  // whoever is already typing the password keeps the cursor there
  setTimeout(() => { if (!screen.contains(document.activeElement)) $('#auth-name')?.focus(); }, AUTH_MODAL_SWITCH_MS);
  authWireMoveImport();
  if (setup) authHaCopyOffer(screen);
  else passkeySignInButton($('#auth-form'), authAfterSignIn);
  $('#auth-form').addEventListener('submit', lockedSubmit((ev) => authSubmitLogin(ev, setup)));
}

/**
 * Put the sign-in screen into the page. If the session ran out while a window is open, it goes into a dialog of its own above that window.
 * @param {HTMLElement} screen
 * @returns {void}
 */
function authPlaceScreen(screen) {
  if (!(/** @type {HTMLDialogElement|null} */ ($('dialog[open]')))?.open) { document.body.appendChild(screen); return; }
  const over = document.createElement('dialog');
  over.id = 'auth-over';
  over.dataset.keep = '1'; // the back key leaves it open
  over.setAttribute('closedby', 'none'); // Esc does not close it; browsers without this attribute: cancel, and a second Esc opens it again
  over.addEventListener('cancel', (e) => e.preventDefault());
  over.addEventListener('close', () => { if (screen.isConnected) over.showModal(); });
  over.appendChild(screen);
  document.body.appendChild(over);
  over.showModal();
}
/** Has something been typed or chosen on the page behind the sign-in screen? @returns {boolean} */
const authInputsTyped = () => [...document.querySelectorAll('#view :is(input, textarea, select)')]
  .some((/** @type {any} */ el) => el.type !== 'file' && formChangesValue(el) !== formChangesDrawn(el));
/**
 * Signed in again after the session ran out: the same account goes on where it was, with what it typed in a window or on the page.
 * Another account must not see that: the page reloads.
 * @returns {Promise<boolean>} false = reload as usual
 */
async function authResumeWindow() {
  const over = $('#auth-over'), screen = $('#auth-screen');
  if (!me || !screen) return false; // the page was opened signed out: nothing to keep
  const after = await (await fetch('/api/auth/state')).json();
  if (!after.user || after.user.id !== me.id) {
    document.querySelectorAll('dialog').forEach((d) => d.remove());
    return false;
  }
  if (!over && !authInputsTyped()) return false; // nothing to keep: load the page afresh
  (over || screen).remove();
  toast('Du bist wieder angemeldet. Deine Eingaben sind noch da, speichere jetzt noch einmal.');
  return true;
}

/** Import a migration package even before the first account (only present on the setup screen) @returns {void} */
function authWireMoveImport() {
  const fileInput = inputEl('#auth-move');
  if (fileInput) fileInput.addEventListener('change', lockedClick(() => authImportMovePackage(fileInput))); // no second file while one is read in
  $('#auth-nas-open')?.addEventListener('click', () => {
    $('#auth-nas').hidden = false;
    $('#auth-nas-open').hidden = true;
    $('#auth-nas-target').focus();
  });
  $('#auth-nas-list')?.addEventListener('click', authNasList);
}

/**
 * Fresh install: search the NAS for backups and restore one of them (lib/backup/migration.js, only as long as there is no
 * account). Credentials are only stored if the checkbox is ticked.
 * @returns {void}
 */
function authNasList() {
  const val = (/** @type {string} */ id) => inputValue(id).trim();
  const access = { target: val('#auth-nas-target'), user: val('#auth-nas-user'), pass: inputValue('#auth-nas-pass'), domain: val('#auth-nas-domain'),
    save: inputEl('#auth-nas-save').checked };
  backupNasShow($('#auth-nas-out'), access, authAfterMove);
}

/**
 * After restoring (file or NAS): switch to the sign-in with the imported accounts.
 * @param {{ users?: number, files?: number }} result
 * @returns {void}
 */
function authAfterMove(result) {
  if (!result.users) { $('#auth-nas-out').textContent = 'Eingespielt. Die Sicherung enthielt kein Konto, lege jetzt eins an.'; return; }
  $('#auth-screen').remove();
  authShowLogin(false);
  $('#auth-err').innerHTML = `<span class="good-txt">✓ Daten übernommen${result.files ? ` (${result.files} ${plural(result.files,
      'Datei', 'Dateien')})` : ''}. Melde dich mit deinem bisherigen Konto an.</span>`;
}

/**
 * After restoring from a Home Assistant backup with an encrypted database copy: offer restoring with a password
 * (lib/db/database-start.js sets the copy aside, the migration endpoint for the HA copy restores it).
 * @param {HTMLElement} screen setup screen
 * @returns {Promise<void>}
 */
async function authHaCopyOffer(screen) {
  try {
    const r = await fetch('/api/migration/ha-copy', { headers: authSetupHeaders() });
    const info = r.ok ? await r.json() : null;
    if (!info || !info.present) return;
    screen.querySelector('.auth-move')?.insertAdjacentHTML('beforebegin', `<div class="card card-pad" role="alert" data-css="margin-top:12px;border:2px solid var(--warn)">
      <b>Daten aus der Home-Assistant-Sicherung gefunden</b>${info.encrypted ? ' (verschlüsselt)' : ''}. Lege <b>kein neues Konto</b> an, sondern spiele sie ein.
      <button type="button" class="btn block" id="auth-ha-copy" data-css="margin-top:8px">Einspielen</button>
      <div class="small" id="auth-ha-out" data-css="margin-top:6px"></div></div>`);
    $('#auth-ha-copy')?.addEventListener('click', lockedClick(() => authHaCopyRestore(info.encrypted)));
  } catch { /* without an answer there is nothing to offer */ }
}
/**
 * Restores the Home Assistant copy, shows what the server notes about it and reloads.
 * @param {boolean} encrypted ask for the password first
 * @returns {Promise<void>}
 */
async function authHaCopyRestore(encrypted) {
  const pw = encrypted ? await backupPasswordQuestion('Passwort der Sicherung (oder Wiederherstellungscode):') : '';
  if (pw === null) return;
  try {
    const res = await fetch('/api/migration/ha-copy', {
      method: 'POST', headers: { 'Content-Type': 'application/json', ...authSetupHeaders() }, body: JSON.stringify({ password: pw }) });
    const out = await res.json().catch(() => ({})); // no readable answer: the status code below reports it
    if (!res.ok) throw new Error(out.error || `Fehler ${res.status}`);
    const notes = backupRestoreNotes(out);
    if (notes) alert(`Eingespielt. ${notes}`); // the page reloads right after
    location.reload();
  } catch (e) { $('#auth-ha-out').innerHTML = `<span class="bad-txt">${esc(e.message)}</span>`; }
}

/**
 * Uploads; asks for what the server misses and uploads again: the password of an encrypted package (it only goes along in the header), or the
 * explicit confirmation for an unencrypted one although encryption is on.
 * @param {(pw: string, plain?: boolean) => Promise<any>} upload upload with password ('' = without)
 * @returns {Promise<any>} result of the server; null = the owner cancelled
 */
async function authUploadWithPassword(upload) {
  try { return await upload(''); } catch (e) {
    if (e.reason === 'package_plain') return backupPlainConfirmed() ? upload('', true) : null;
    if (e.reason !== 'password_needed') throw e;
    const pw = await backupPasswordQuestion('Das Paket ist verschlüsselt. Passwort der Sicherung (oder Wiederherstellungscode):');
    return pw === null ? null : upload(pw);
  }
}
/** Shows the upload progress of a package in an element. @param {HTMLElement} el @returns {(share: number) => void} */
const authUploadProgress = (el) => (share) => { el.textContent = share < 1 ? `Lädt hoch … ${Math.round(share * 100)} %` : 'Wird eingespielt …'; };
/**
 * Restores the chosen migration package and then switches to the normal sign-in.
 * @param {HTMLInputElement} fileInput file selection #auth-move
 * @returns {Promise<void>}
 */
async function authImportMovePackage(fileInput) {
  const file = fileInput.files[0];
  if (!file) return;
  const progress = $('#auth-move-prog');
  try {
    const step = authUploadProgress(progress);
/** Upload with password. @param {string} pw @param {boolean} [plain] @returns {Promise<any>} */
    const upload = (/** @type {string} */ pw, /** @type {boolean|undefined} */ plain) => authMigrationUpload(file, step, pw, plain);
    const result = await authUploadWithPassword(upload);
    if (!result) { progress.textContent = ''; fileInput.value = ''; return; }
    if (!result.users) { progress.textContent = `Eingespielt. Die Sicherung enthielt kein Konto, lege jetzt eins an. ${backupRestoreNotes(result)}`; return; }
    $('#auth-screen').remove();
    authShowLogin(false);
    $('#auth-err').innerHTML = `<span class="good-txt">✓ Daten übernommen${result.files ? ` (${result.files} ${plural(result.files, 'Datei', 'Dateien')})` : ''}.
      Melde dich mit deinem bisherigen Konto an. ${esc(backupRestoreNotes(result))}</span>`;
  } catch (e) { progress.innerHTML = `<span class="bad-txt">${esc(e.message)}</span>`; }
  fileInput.value = '';
}

/**
 * Two-factor: on 401 that needs a code (or if the code field is already visible), show the code field.
 * @returns {boolean} true if the code still has to be entered (then do not report it as an error)
 * @param {Response} response response of /api/auth/login or setup
 * @param {{ need_code?: boolean, error?: string }} answer JSON response as read
 * @param {Object<string, FormDataEntryValue>} form form values
 */
function authAskForCode(response, answer, form) {
  const codeWrap = $('#auth-code-wrap');
  if (response.status !== 401 || !(answer.need_code || !codeWrap.hidden)) return false;
  codeWrap.hidden = false;
  $('#auth-code').focus();
  return Boolean(answer.need_code && !form.code);
}

/**
 * Submits sign-in or first account and reloads on success.
 * @param {Event} ev submit event of the form
 * @param {boolean} setup true = create the first admin account
 * @returns {Promise<void>}
 */
async function authSubmitLogin(ev, setup) {
  ev.preventDefault();
  const form = Object.fromEntries(new FormData(/** @type {HTMLFormElement} */ (ev.target)).entries());
  const errorBox = $('#auth-err');
  if (setup && form.password !== form.password2) { errorBox.textContent = 'Die Passwörter sind nicht gleich'; return; }
  try {
    const response = await fetch(`/api/auth/${setup ? 'setup' : 'login'}`, {
      method: 'POST', headers: { 'Content-Type': 'application/json', ...authSetupHeaders() }, body: JSON.stringify({
      name: form.name, password: form.password, code: form.code || undefined }) });
    const answer = await response.json().catch(() => ({})); // no JSON answer: the error text then comes from the status code
    if (authAskForCode(response, answer, form)) { errorBox.textContent = ''; return; }
    if (answer.reason === 'account_exists') { authShowSignIn(answer.error); return; }
    if (!response.ok) { errorBox.textContent = answer.error || `Fehler ${response.status}`; return; }
    // new install without data → setup wizard; "what's new" is nothing new on a fresh install, and the
    // device question only comes at the next start – otherwise two windows would get in the way of the next click after the first spool (L7b-01)
    if (setup) {
      sessionStorage.setItem('setupWizard', '1');
      sessionStorage.setItem('deviceViewLater', '1');
      store.set('freshSetup', true);
    }
    if (!setup) { await authAfterSignIn(); return; }
    location.reload();
  } catch (e) { errorBox.textContent = e.message; }
}

/** Signed in: go on in the open page where possible, otherwise load it anew. @returns {Promise<void>} */
async function authAfterSignIn() {
  if (!await authResumeWindow()) location.reload();
}

/** Another device was faster with the first account: swap the setup form for the sign-in. @param {string} note @returns {void} */
function authShowSignIn(note) {
  $('#auth-screen').remove();
  authShowLogin(false);
  $('#auth-err').textContent = note;
}

/**
 * Upload a migration package – via XMLHttpRequest, because only that provides upload progress
 * (large packages with library and archive can be GBs in size).
 * @param {File} file
 * @param {(share: number) => void} onProgress share 0…1; 1 = uploaded, server is restoring
 * @param {string} [password] password of an encrypted package (header X-Package-Password, never in the address)
 * @param {boolean} [plain] an unencrypted package is confirmed although encryption is on (header X-Plaintext-Confirmed)
 * @returns {Promise<object>} server response
 */
function authMigrationUpload(file, onProgress, password = '', plain = false) {
  return new Promise((resolve, reject) => {
    const request = new XMLHttpRequest();
    request.open('POST', '/api/migration/import');
    for (const [name, value] of Object.entries(authSetupHeaders())) request.setRequestHeader(name, value);
    if (password) request.setRequestHeader('X-Package-Password', encodeURIComponent(password));
    if (plain) request.setRequestHeader('X-Plaintext-Confirmed', '1');
    request.upload.onprogress = (e) => { if (e.lengthComputable) onProgress(e.loaded / e.total); };
    request.upload.onload = () => onProgress(1);
    /** Evaluate the answer of the migration import: success with a JSON answer, otherwise the server's error message. @returns {void} */
    request.onload = () => {
      let answer = {};
      try { answer = JSON.parse(request.responseText); } catch { /* no JSON answer: then only the status code counts */ }
      if (request.status < 300) resolve(answer);
      else reject(Object.assign(new Error(answer.error || `Fehler ${request.status}`), { reason: answer.reason }));
    };
    request.onerror = () => reject(new Error(API_NO_CONNECTION));
    request.send(file);
  });
}

/** Signs out, clears queued bookings and offline storage of this account and reloads. @returns {Promise<void>} */
async function authLogout() {
  // offline-queued bookings belong to this account – do not leave them on a shared device
  try {
    const outboxKey = `offlineOutbox:${(me && me.id) || 0}`;
    const pending = JSON.parse(localStorage.getItem(outboxKey) || '[]').length;
    if (pending && !confirm(
      `Auf diesem Gerät ${plural(pending, 'wartet noch 1 offline vorgemerkte Buchung', `warten noch ${pending} offline vorgemerkte Buchungen`)}, `
      + 'die Layerholm nicht übernommen hat. Beim Abmelden löscht die App sie. Trotzdem abmelden?')) return;
    localStorage.removeItem(outboxKey);
  } catch { /* without a readable localStorage there are no queued items to delete either */ }
  try { await fetch('/api/auth/logout', { method: 'POST' }); } catch { /* server gone: reloading shows the sign-in or the error anyway */ }
  // clear the offline storage (sw.js) – the next user on this device must not see any of it
  try { if (window.caches) await caches.delete(OFFLINE_CACHE_NAME); } catch { /* without the Cache API there is nothing to clear */ }
  location.reload();
}

/* ---------- Settings: my account + users (admin) ---------- */
const AUTH_ACCOUNT_EXT_SECTION_HTML = '<div class="section-title"><span>Zugriff von außen</span></div><div class="card card-pad" id="acc-ext"><div class="empty small">Lädt ' +
  '…</div></div>';
const AUTH_ACCOUNT_BIND_SECTION_HTML = '<div class="section-title"><span>Erreichbar</span></div><div class="card card-pad" id="acc-lists"><div class="empty small">Lädt ' +
  '…</div></div>';
/** filled and, where the app cannot do HTTPS, taken away again by httpsSettingsSection (https-settings.js) */
const AUTH_ACCOUNT_HTTPS_SECTION_HTML = '<div class="section-title"><span>HTTPS</span></div><div class="card card-pad" id="acc-https"></div>';
const AUTH_ACCOUNT_USERS_SECTION_HTML = `<div class="section-title"><span>Benutzer</span><span id="usr-n"></span></div>
    <div class="card" id="usr-list"><div class="empty">Lädt …</div></div>
    <button type="button" class="btn block" id="usr-add">+ Benutzer anlegen</button>
    <p class="muted small" data-css="margin:6px 2px 0"><b>Admin</b>: alles. <b>Werkstatt</b>: Lager, Drucke, Einkauf, Ware einbuchen, aber keine Einstellungen,
      Benutzer, Sicherungen. <b>Nur ansehen</b>: sieht Lager, Drucker und Drucke samt Material- und Druckkosten und ändert nichts. Namen,
      Kunden, Rechnungen, Verkaufspreise und Kalkulation bleiben verborgen.
      Lade Gäste auf der Seite <a href="#guests">Gäste</a> ein.
      Waage und Chip-Leser melden sich mit ihrem Geräteschlüssel an (Einstellungen › Waage), nicht mit einem Konto.</p>`;

/**
 * Skeleton for Settings › Account; authWireAccountSettings() fills the sections.
 * @returns {string} HTML
 */
function authAccountSettingsHtml() {
  return `<div class="card card-pad">
      <div data-css="display:flex;justify-content:space-between;align-items:center;gap:8px"><span>Angemeldet als <b>${esc(me ? me.name : '?')}</b> <span class="pill">${esc(me
        ? me.role_label : '')}</span></span>
        <button type="button" class="btn sm" id="acc-logout">Abmelden</button></div>
      <details data-css="margin-top:8px"><summary class="small">Passwort ändern</summary>
        <form id="acc-pw" class="form-grid" data-css="margin-top:6px">
          <label class="field">Bisheriges Passwort<input type="password" name="old" autocomplete="current-password" required></label>
          <label class="field">Neues Passwort<input type="password" name="password" autocomplete="new-password" minlength="${AUTH_MIN_PASSWORD_LENGTH}" required></label>
          <label class="field">Neues Passwort wiederholen<input type="password" name="repeat" autocomplete="new-password" required></label>
          <button class="btn full" type="submit">Passwort ändern</button>
        </form></details>
    </div>
    <div class="section-title"><span>Zwei-Faktor-Anmeldung</span></div>
    <div class="card card-pad" id="acc-2fa"><div class="empty small">Lädt …</div></div>
    <div class="section-title"><span>Passkeys</span></div>
    <div class="card card-pad" id="acc-passkeys"><div class="empty small">Lädt …</div></div>
    <div id="acc-start"></div>
    ${isAdmin() ? '' : '<div id="acc-bar"></div>'}
    ${reportSettingsHtml()}
    ${isAdmin() ? AUTH_ACCOUNT_BIND_SECTION_HTML : ''}
    ${isAdmin() ? AUTH_ACCOUNT_HTTPS_SECTION_HTML : ''}
    ${isAdmin() ? AUTH_ACCOUNT_EXT_SECTION_HTML : ''}
    ${isAdmin() ? AUTH_ACCOUNT_USERS_SECTION_HTML : ''}`;
}

/**
 * Changes the own password (signs out other devices).
 * @param {Event} ev submit event of #acc-pw
 * @returns {Promise<void>}
 */
async function authAccountChangePassword(ev) {
  ev.preventDefault();
  const { repeat, ...form } = Object.fromEntries(new FormData(/** @type {HTMLFormElement} */ (ev.target)).entries());
  if (form.password !== repeat) { toast('Die beiden neuen Passwörter sind nicht gleich.'); return; }
  try {
    await api('POST', 'auth/password', form);
    /** @type {HTMLFormElement} */ (ev.target).reset();
    const keys = $('#acc-passkeys [data-passkey-del]') ? '. Deine Passkeys gelten weiter, prüfe unten die Liste' : '';
    toast(`Passwort geändert, andere Geräte sind abgemeldet${keys}`);
  } catch (e) { fail(e); }
}

/** Attaches events to the account settings and loads two-factor, start page, bar (without admin), access from outside and users. @returns {void} */
function authWireAccountSettings() {
  if (!$('#acc-logout')) return;
  $('#acc-logout').addEventListener('click', lockedClick(authLogout));
  $('#acc-pw').addEventListener('submit', lockedSubmit(authAccountChangePassword));
  authTwoFaSection($('#acc-2fa'));
  void passkeySection($('#acc-passkeys'));
  startPageSection($('#acc-start'));
  if ($('#acc-report')) void reportSettingsSection($('#acc-report')); // "Fehler melden" (report-window.js)
  // own bar (tabbar.js): admins set it under appearance, everyone else only sees "my account" – hence here
  if ($('#acc-bar')) toolbarAccountSection($('#acc-bar'));
  if ($('#acc-lists')) authBindSection($('#acc-lists'));
  if ($('#acc-https')) httpsSettingsSection($('#acc-https'));
  if ($('#acc-ext')) authExtAccessSection($('#acc-ext'));
  if (!isAdmin() || !$('#usr-list')) return;
  authAccountDrawUsers();
}

/**
 * One row of the user list with role, last sign-in and an edit button.
 * @param {AuthUser} user
 * @returns {string} HTML
 */
function authAccountUserRowHtml(user) {
  const lastLogin = user.last_login ? ` · zuletzt ${fmtDate(user.last_login.slice(0, 10))}` : ' · noch nie angemeldet';
  return `<div class="item"><span class="grow"><b>${esc(user.name)}</b>${me && user.id === me.id ? ' <span class="muted small">(du)</span>' : ''}${user.totp
    ? ' <span title="Zwei-Faktor-Anmeldung an" role="img" aria-label="Zwei-Faktor-Anmeldung an">' + iconHtml('airtight') + '</span>' : ''}<div class="line2">${
      esc(user.role_label)}${user.areas ? ' · eigene Rechte' : ''}${lastLogin}</div></span>
      <button type="button" class="icon-btn" data-uedit2="${user.id}" aria-label="Bearbeiten">${ICON.edit}</button></div>`;
}

/** Load and draw the user list (admin only); called again after every change @returns {Promise<void>} */
async function authAccountDrawUsers() {
  // the places on the page that asked: a late answer goes nowhere else
  const list = $('#usr-list'), count = $('#usr-n'), add = $('#usr-add');
  if (!list) return;
  let usersInfo;
  try { usersInfo = await api('GET', 'users'); } catch (e) {
    list.innerHTML = `<div class="empty">${esc(e.message)}</div>`;
    return;
  }
  // start pages of all accounts (function „home_page“) – adjustable in the edit window
  usersInfo.starts = feat('home_page') ? await api('GET', 'comfort/startpage?all=1').catch(() => ({})) : null; // without start pages: all show the default, the list stays usable
  count.textContent = usersInfo.users.length;
  list.innerHTML = usersInfo.users.map(authAccountUserRowHtml).join('');
  $$('[data-uedit2]', list).forEach((b) => b.addEventListener('click', () => authUserDialog(usersInfo, usersInfo.users.find((u) => u.id === Number(b.dataset.uedit2)),
    authAccountDrawUsers)));
  add.onclick = () => authUserDialog(usersInfo, null, authAccountDrawUsers);
}

/**
 * Role selection; new accounts start as workshop.
 * @param {Object<string,string>} roles role key → name
 * @param {AuthUser|null} user null = new account
 * @returns {string} HTML
 */
function authUserRoleSelectHtml(roles, user) {
  const current = user ? user.role : 'workshop';
  return `<select name="role">${Object.entries(roles).map(([key, label]) => `<option value="${key}"${current === key ? ' selected' : ''}>${esc(label)}</option>`).join(
    '')}</select>`;
}

/**
 * The empty choice means something different for workshop accounts: without their own choice they start in the workshop tablet
 * @param {string} key key of the start page ('' = default)
 * @param {string} title title from START_PAGES
 * @param {AuthUser} user
 * @returns {string}
 */
function authUserStartPageLabel(key, title, user) {
  if (key) return title;
  return user.role === 'workshop' && feat('tablet') ? 'Vorgabe (Werkstatt-Tablet)' : title;
}

/**
 * Selection of an account's start page (only enabled pages).
 * @param {Object<string,string>} starts account ID → start page
 * @param {AuthUser} user
 * @returns {string} HTML
 */
function authUserStartPageFieldHtml(starts, user) {
  const current = legacyValue('route', starts[String(user.id)] || '');
  const options = START_PAGES.filter(([key]) => !key || key === current || !routeOff(key))
    .map(([key, title]) => `<option value="${key}"${current === key ? ' selected' : ''}>${esc(terms(authUserStartPageLabel(key, title, user)))}</option>`).join('')
    + formKeptOption(current, START_PAGES.map(([key]) => key), 'bisherige Seite (gibt es nicht mehr)');
  return `<label class="field full">Startseite beim Öffnen<select name="start_page">${options}</select>
        <small class="muted">Das Konto kann sie selbst unter Einstellungen › Mein Konto ändern. Werkstatt-Konten starten ohne eigene Wahl im Werkstatt-Tablet.</small></label>`;
}

/** One short sentence per role, shown in the user dialog. */
const AUTH_NEW_PASSWORD_NOTE_HTML = '<p class="small muted">Ein neues Passwort meldet diesen Benutzer auf allen Geräten ab, ' +
  'löscht seine Passkeys und trennt seine verbundenen Assistenten.</p>';
/** Areas in the order of lib/auth/rights.js (the names come from the server) */
const AUTH_AREAS = ['printers', 'prints', 'stock', 'buying', 'customers', 'prices', 'wishes'];
const AUTH_RESET_2FA_HTML = '<label class="check full"><input type="checkbox" name="reset_2fa"> Zwei-Faktor-Anmeldung zurücksetzen (Handy verloren; ' +
  'Passkeys und verbundene Assistenten gehen mit)</label>';
const AUTH_ROLE_NOTES_HTML = `<p class="small muted" id="usr-role-notes"><b>Admin</b> darf alles.<br><b>Werkstatt</b> bucht Lager, Drucke und Einkauf, ändert aber keine
  Einstellungen.<br><b>Nur ansehen</b> liest mit und ändert nichts.</p>`;

/**
 * Form for creating or editing a user.
 * @param {AuthUsersInfo} usersInfo
 * @param {AuthUser|null} user null = new user
 * @returns {string} HTML
 */
function authUserDialogBodyHtml(usersInfo, user) {
  return `<div class="form-grid">
      ${user ? '' : '<label class="field full">Name<input type="text" name="name" required autocomplete="off"></label>'}
      <label class="field">Rolle${authUserRoleSelectHtml(usersInfo.roles, user)}</label>
      <label class="field">${user ? 'Neues Passwort (leer = bleibt)' : 'Passwort'}<input type="password" name="password" autocomplete="new-password" ${user
        ? '' : 'required '}minlength="${AUTH_MIN_PASSWORD_LENGTH}"><small class="muted">Mindestens ${AUTH_MIN_PASSWORD_LENGTH} Zeichen.</small></label>
      ${user && user.totp ? AUTH_RESET_2FA_HTML : ''}
      ${user && usersInfo.starts ? authUserStartPageFieldHtml(usersInfo.starts, user) : ''}
    </div>${AUTH_ROLE_NOTES_HTML}${authRightsHtml(usersInfo.areas, user)}${user ? AUTH_NEW_PASSWORD_NOTE_HTML : ''}`;
}

/**
 * Role and start page of an account as the server holds them now. Accounts have no trash, so a deleted one has its own message in the dialog.
 * @param {AuthUser} user
 * @param {boolean} withStart start pages are in use
 * @returns {Promise<{ role?: string, start_page?: string }>}
 */
async function authUserStored(user, withStart) {
  const [row, starts] = await Promise.all([formChangesRow(api('GET', 'users').then((r) => r.users), user.id), withStart ? api('GET', 'comfort/startpage?all=1') : null]);
  return row ? authUserValues(row, starts) : {};
}
/** The area choices of the dialog: field "right_<area>" with yes, no or empty (as the role says). @param {Record<string, boolean>|undefined} areas */
const authRightValues = (areas) => Object.fromEntries(AUTH_AREAS.map((area) => [`right_${area}`, areas?.[area] === undefined ? '' : areas[area] ? 'yes' : 'no']));
/** The form values with the area choices as the server takes them. @param {Record<string, any>} data @returns {Record<string, any>} */
function authWithAreas(data) {
  if (!AUTH_AREAS.some((area) => `right_${area}` in data)) return data;
  const rest = Object.fromEntries(Object.entries(data).filter(([k]) => !k.startsWith('right_')));
  const areas = Object.fromEntries(AUTH_AREAS.filter((area) => data[`right_${area}`]).map((area) => [area, data[`right_${area}`] === 'yes']));
  return { ...rest, areas };
}
/** The area fields of the form. @param {Record<string, any>} data @returns {Record<string, any>} */
const authPickRights = (data) => Object.fromEntries(Object.entries(data).filter(([k]) => k.startsWith('right_')));
/** The fold with one choice per area. @param {Record<string, string>} names area → name @param {AuthUser|null} user @returns {string} */
function authRightsHtml(names, user) {
  if (!names) return '';
  const stored = authRightValues(user?.areas);
  /** One choice. @param {string} area @returns {string} */
  const choice = (area) => `<label class="field">${esc(names[area])}<select name="right_${area}">${[['', 'Wie die Rolle'], ['yes', 'Erlaubt'], ['no', 'Nicht erlaubt']]
    .map(([v, label]) => `<option value="${v}"${stored[`right_${area}`] === v ? ' selected' : ''}>${label}</option>`).join('')}</select></label>`;
  return `<details id="usr-rights" data-css="margin-top:10px"${user?.areas ? ' open' : ''}><summary>Rechte je Bereich</summary>
    <p class="small muted">Für Werkstatt und „Nur ansehen“. Ein Admin darf immer alles. Benutzer, Sicherung, Verschlüsselung, Zugriff von außen und Einstellungen
      bleiben beim Admin. „Erlaubt“ gibt höchstens, was die Werkstatt in dem Bereich darf.</p>
    <div class="form-grid">${Object.keys(names).map(choice).join('')}</div>
    <p class="small muted">Ältere Versionen kennen diese Rechte nicht. Ist hier etwas „Nicht erlaubt“, gilt das Konto dort als „Nur ansehen“: Es ändert dann nichts,
      sieht aber auch Material- und Druckkosten.</p></details>`;
}

/** An account as the dialog's fields hold it. @param {AuthUser} row @param {Object<string,string>|null|undefined} starts @returns {{ role: string, start_page?: string }} */
const authUserValues = (row, starts) => ({ role: row.role, ...authRightValues(row.areas),
  ...(starts && { start_page: legacyValue('route', starts[String(row.id)] || '') }) });

/**
 * Saves the user and – if changed – their start page. Asks if another admin changed the same field meanwhile.
 * @param {AuthUsersInfo} usersInfo
 * @param {AuthUser|null} user null = new user
 * @param {Object<string,string>} data Formularwerte
 * @param {HTMLFormElement} form
 * @returns {Promise<boolean>} false = the window stays open
 */
async function authUserDialogSubmit(usersInfo, user, data, form) {
  if (!user) {
    await api('POST', 'users', authWithAreas(data));
    return true;
  }
  const edit = await formChangesCheck(form, { build: (d) => ({ ...d, reset_2fa: d.reset_2fa === 'on' }),
    seen: authUserValues(user, usersInfo.starts), load: () => authUserStored(user, !!usersInfo.starts) });
  if (!edit) return false;
  if (edit.current && !edit.current.role) throw new Error('Dieses Konto gibt es nicht mehr, jemand hat es inzwischen gelöscht');
  const { start_page: page, ...rest } = edit.body;
  // the role or one choice changed: send all of them, with the role they belong to (a new role alone would drop the choices)
  const change = Object.keys(rest).some((k) => k === 'role' || k.startsWith('right_')) ? authWithAreas({ ...authUserValues(user, null), ...authPickRights(data), ...rest }) : rest;
  if (Object.keys(change).length) await api('PUT', `users/${user.id}`, change);
  if (page !== undefined) await api('PUT', 'comfort/startpage', { user_id: user.id, page });
  return true;
}

/** The question before a user is deleted. @param {string} name @returns {string} */
const authDeleteQuestion = (name) => `Benutzer „${name}“ löschen? Das geht nicht rückgängig. Passkeys und verbundene Assistenten des Kontos sind danach weg.\n\n`
  + 'An Notizzetteln, Druckersperren, Reparaturen, Auftragszetteln und Reset-Links steht danach „gelöschtes Konto“. Im Protokoll bleibt der Name '
  + 'bis zu 90 Tage, auf Mahnungen und in alten Sicherungen länger.';

/**
 * Delete a user after the question, which says where the name stays.
 * @param {AuthUser} user
 * @param {() => void} after redraw the list
 * @returns {Promise<boolean>} false = the window stays open
 */
async function authUserDelete(user, after) {
  if (!confirm(authDeleteQuestion(user.name))) return false;
  await api('DELETE', `users/${user.id}`);
  after();
  return true;
}

/**
 * Window for creating or editing a user (name, role, password).
 * @param {AuthUsersInfo} usersInfo
 * @param {AuthUser|null} user null = create new user
 * @param {() => void} after after saving/deleting (redraw the list)
 * @returns {void}
 */
function authUserDialog(usersInfo, user, after) {
  const canDelete = user && me && user.id !== me.id;
  formOpenModal({
    title: user ? user.name : 'Neuer Benutzer',
    body: authUserDialogBodyHtml(usersInfo, user),
    onDelete: canDelete ? () => authUserDelete(user, after) : null,
    /**
     * Save the user (create or change) and redraw the list.
     * @param {Object<string, any>} data Formularwerte
     * @param {HTMLFormElement} form
     * @returns {Promise<boolean>} false = the window stays open
     */
    async onSubmit(data, form) {
      if (!await authUserDialogSubmit(usersInfo, user, data, form)) return false;
      toast('Gespeichert');
      after();
      return true;
    },
  });
}

/* ---------- Two-factor sign-in (own account) ---------- */
const AUTH_TWOFA_PASSWORD_FIELD_HTML = '<label class="field full">Dein Passwort<input type="password" name="password" autocomplete="current-password" required></label>';

/**
 * Show backup codes once (they are only transmitted now)
 * @param {string[]} codes recovery codes
 * @returns {void}
 */
function authTwoFaPresentCodes(codes) {
  let release = () => {};
  formOpenModal({ title: 'Ersatzcodes aufschreiben', submitLabel: 'Aufgeschrieben', cancelLabel: '',
    /** Confirmed: the window may go. */
    onSubmit() { release(); },
    body: `<p class="small">Mit jedem Code kannst du dich <b>einmal</b>` +
      ` anmelden, falls das Handy weg ist. Drucke sie aus oder speichere sie im Passwort-Manager. Layerholm zeigt sie nur jetzt an.</p>
      <pre data-css="font-size:1.05rem;line-height:1.6;columns:2">${codes.map(esc).join('\n')}</pre><button type="button" class="btn sm" id="tfa-copy">Kopieren</button>
      <label class="check"><input type="checkbox" name="noted" required> Ich habe die Codes notiert oder gespeichert.</label>` });
  release = formHoldOpen(formModal);
  $('#modal .m-head [data-close]')?.remove();
  $('#tfa-copy')?.addEventListener('click', async () => {
    try {
      await navigator.clipboard.writeText(codes.join('\n'));
      toast('Kopiert');
    } catch { toast('Markieren und kopieren'); } // clipboard locked (e.g. without HTTPS): the codes are visible anyway
  });
}

/**
 * State of the two-factor sign-in with matching buttons (set up or backup codes/turn off).
 * @param {{ on: boolean, recovery_left?: number }} twoFa response of GET auth/2fa
 * @returns {string} HTML
 */
function authTwoFaStatusHtml(twoFa) {
  if (twoFa.on) {
    return `<p data-css="margin-top:0">${iconHtml('airtight')} <b>An.</b>` +
      ` Beim Anmelden fragt Layerholm nach dem Code aus deiner Authenticator-App. Ersatzcodes übrig: <b>${twoFa.recovery_left}</b>.</p>
       <div class="btn-row"><button type="button" class="btn sm" id="tfa-rec">Neue Ersatzcodes</button><button type="button" class="btn sm" id="tfa-off">Abschalten</button></div>`;
  }
  return `<p data-css="margin-top:0">Zusätzlich zum Passwort ein Code aus einer App auf dem Handy (Google Authenticator, Microsoft Authenticator, Aegis, 1Password
    …). Im Heimnetz freiwillig, <b>für den Zugriff von außen Pflicht</b>.</p>
       <button type="button" class="btn primary" id="tfa-on">Einrichten</button>`;
}

/**
 * Content of the setup window: QR code, link and key for the app on this phone, code and password.
 * @param {{ svg?: string, secret: string, uri: string }} setup response of POST auth/2fa/setup
 * @returns {string} HTML
 */
function authTwoFaSetupBodyHtml(setup) {
  return `<ol class="small" data-css="padding-left:18px;margin-top:0"><li>Authenticator-App öffnen, <b>Konto hinzufügen › QR-Code scannen</b>.</li><li>` +
    `Den angezeigten 6-stelligen Code unten eintragen.</li></ol>
        <div data-css="text-align:center">${setup.svg || ''}</div>
        <p class="small muted" data-css="text-align:center;margin:6px 0">App auf diesem Handy? Öffne sie direkt oder kopiere den Schlüssel:<br>
          <code id="tfa-key" data-css="font-size:1rem">${esc(setup.secret)}</code></p>
        <div class="btn-row" data-css="justify-content:center;margin-bottom:10px"><a class="btn sm" href="${esc(setup.uri)}">In der Code-App öffnen</a>
          <button type="button" class="btn sm" id="tfa-key-copy">Schlüssel kopieren</button></div>
        <label class="field full">Code aus der App<input name="code" inputmode="numeric" autocomplete="one-time-code" required placeholder="123456"></label>
        <label class="field full">Dein Passwort <small class="muted">zur Bestätigung</small><input type="password" name="password" autocomplete="current-password" required>` +
          `</label>`;
}

/**
 * After saving, first redraw the section, then (if the window is closed) show the new backup codes
 * @param {HTMLElement} box place of the two-factor section
 * @param {string[]} codes new recovery codes
 * @returns {void}
 */
function authTwoFaRefreshAndShowCodes(box, codes) {
  authTwoFaSection(box);
  setTimeout(() => authTwoFaPresentCodes(codes), AUTH_MODAL_SWITCH_MS);
}

/**
 * Copy the key; without the clipboard of a secure address (plain http) the shown key is marked and copied the old way.
 * @param {string} secret key as shown, in groups of four
 * @returns {Promise<void>}
 */
async function authTwoFaCopyKey(secret) {
  try { await navigator.clipboard.writeText(secret.replace(/\s/g, '')); } catch {
    getSelection()?.selectAllChildren($('#tfa-key'));
    if (!document.execCommand('copy')) { toast('Der Schlüssel ist markiert. Kopiere ihn von Hand'); return; }
  }
  toast('Schlüssel kopiert');
}

/**
 * Fetches a new key from the server and opens the setup window.
 * @param {HTMLElement} box place of the two-factor section
 * @returns {Promise<void>}
 */
async function authTwoFaStartSetup(box) {
  let setup;
  try { setup = await api('POST', 'auth/2fa/setup'); } catch (e) {
    fail(e);
    return;
  }
  formOpenModal({ title: 'Zwei-Faktor einrichten', submitLabel: 'Bestätigen',
    body: authTwoFaSetupBodyHtml(setup),
    /**
     * Turn on two-factor sign-in with code and password, then show the recovery codes.
     * @param {Object<string, any>} form Formularwerte (code, password)
     * @returns {Promise<void>}
     */
    async onSubmit(form) {
      const result = await api('POST', 'auth/2fa/enable', { code: form.code, password: form.password });
      toast('Zwei-Faktor-Anmeldung ist an');
      authTwoFaRefreshAndShowCodes(box, result.recovery);
    } });
  $('#tfa-key-copy').addEventListener('click', () => authTwoFaCopyKey(setup.secret));
}

/**
 * Small window that only asks for the password as confirmation.
 * @param {string} title window title
 * @param {string} submitLabel label of the confirm button
 * @param {function(Object<string,string>): Promise<void>} onSubmit receives the form values
 * @returns {void}
 */
function authTwoFaAskPassword(title, submitLabel, onSubmit) {
  formOpenModal({ title, submitLabel, body: AUTH_TWOFA_PASSWORD_FIELD_HTML, onSubmit });
}

/**
 * Load and draw the "two-factor sign-in" section in the account settings.
 * @param {HTMLElement|null} box place for the section in the account settings
 * @returns {Promise<void>}
 */
async function authTwoFaSection(box) {
  if (!box) return;
  let twoFa;
  try { twoFa = await api('GET', 'auth/2fa'); } catch (e) {
    box.innerHTML = `<div class="muted small">${esc(e.message)}</div>`;
    return;
  }
  box.innerHTML = authTwoFaStatusHtml(twoFa);
  $('#tfa-on', box)?.addEventListener('click', lockedClick(() => authTwoFaStartSetup(box)));
  $('#tfa-rec', box)?.addEventListener('click', () => authTwoFaAskPassword('Neue Ersatzcodes', 'Erzeugen', async (form) => {
    const result = await api('POST', 'auth/2fa/recovery', form);
    authTwoFaRefreshAndShowCodes(box, result.recovery);
  }));
  $('#tfa-off', box)?.addEventListener('click', () => authTwoFaAskPassword('Zwei-Faktor abschalten', 'Abschalten', async (form) => {
    await api('POST', 'auth/2fa/disable', form);
    toast('Abgeschaltet');
    authTwoFaSection(box);
  }));
}

/* ---------- access from outside (admin) ---------- */
const AUTH_EXT_ACCESS_CONFIRM_TEXT = 'Zugriff aus dem Internet erlauben?\n\nNur sinnvoll, wenn du am Router Port 443 freigibst und HTTPS eingerichtet hast. ' +
  'Unter Docker und im Add-on nimm stattdessen ein VPN. Alle, die von außen ' +
  'zugreifen, brauchen die Zwei-Faktor-Anmeldung.';

/**
 * Explanation, switch and notes on access from the internet.
 * @param {AuthExternal} external
 * @returns {string} HTML
 */
function authExtAccessHtml(external) {
  return `<p data-css="margin-top:0">Standardmäßig ist Layerholm nur im Heimnetz (und per VPN) erreichbar.
    <b>Empfehlung für unterwegs: VPN</b> (ein verschlüsselter Zugang ins Heimnetz), z. B. WireGuard in der FRITZ!Box. Dann steht nichts offen im Internet.
    Unter Docker und im Home-Assistant-Add-on geht es nur per VPN.</p>
    <label class="check" data-css="margin:6px 0"><input type="checkbox" id="ext-on"${external.enabled ? ' checked' : ''}> Zugriff aus dem Internet erlauben</label>
    <ul class="small" data-css="padding-left:18px;margin:6px 0"><li>Von außen <b>nur über HTTPS</b>: Ohne Verschlüsselung lehnt die App
      ab.</li><li>Von außen <b>nur mit Zwei-Faktor-Anmeldung</b>: Auch wer sich im Heimnetz angemeldet hat, braucht unterwegs erst den Code.</li>
      <li>Am Router nur Port <b>443</b> auf diesen Rechner freigeben (nie 3000 oder 8443). Unter Docker und im Add-on keinen. HTTPS mit eigenem Namen: Heft „Installation und
        Einrichtung“, Kapitel 12.</li></ul>
    ${external.admins_without_2fa.length ? `<p class="small warn-txt">⚠ Ohne Zwei-Faktor (kommen von außen nicht hinein): ${external.admins_without_2fa.map(esc).join(
      ', ')}</p>` : ''}
    ${external.you_external ? '<p class="small muted">Du bist von außen verbunden. Einschalten geht nur im Heimnetz.</p>' : ''}
    ${authExtProxyFormHtml(external)}`;
}

/**
 * Reverse proxy on another device: without this entry the app would see every access as "from the home network"
 * @param {AuthExternal} external
 * @returns {string} HTML
 */
function authExtProxyFormHtml(external) {
  return `<label class="field full" data-css="margin-top:10px">Reverse-Proxy auf einem anderen Gerät (IP-Adressen)
      <input id="ext-proxies" placeholder="z. B. 192.168.178.20" value="${esc((external.proxies || []).join(', '))}">
    </label>
    <p class="small muted" data-css="margin:4px 0">Nur nötig, wenn ein Reverse-Proxy (ein Server davor, der Anfragen weiterleitet) wie Nginx Proxy Manager, Traefik oder der des NAS
      <b>auf einem anderen Gerät</b> vor Layerholm steht. Ein Proxy auf demselben Rechner (Caddy aus der Installation) gilt immer. Ohne Eintrag weist die App
      Zugriffe von außen über so einen Proxy ab.${external.seen_from ? ` Diese Seite kam gerade direkt von <b>${esc(
          external.seen_from)}</b>. Öffnest du sie über den Proxy, ist das dessen Adresse.` : ''}</p>
    <button class="btn small" id="ext-proxies-save" type="button">Proxy-Adressen speichern</button>`;
}

/**
 * Saves the proxy addresses and redraws the section.
 * @param {HTMLElement} box place of the section
 * @returns {Promise<void>}
 */
async function authExtProxiesSave(box) {
  try {
    const input = /** @type {HTMLInputElement} */ ($('#ext-proxies', box)), typed = input.value;
    /** The value as the server holds it now. */
    const load = async () => ((await api('GET', 'auth/external')).proxies || []).join(', ');
    if (!await formChangesOne('Proxy-Adressen', { typed, seen: input.defaultValue, load })) return;
    await api('PUT', 'auth/external', { proxies: typed });
    toast('Gespeichert');
    authExtAccessSection(box);
  } catch (err) { fail(err); }
}

/**
 * Switches access from outside after confirmation; on error the checkmark jumps back.
 * @param {HTMLInputElement} checkbox switch #ext-on
 * @param {HTMLElement} box place of the section
 * @returns {Promise<void>}
 */
async function authExtAccessToggle(checkbox, box) {
  const enable = checkbox.checked;
  if (enable && !confirm(AUTH_EXT_ACCESS_CONFIRM_TEXT)) { checkbox.checked = false; return; }
  try {
    await api('PUT', 'auth/external', { enabled: checkbox.checked });
    toast(checkbox.checked ? 'Zugriff von außen erlaubt' : 'Zugriff von außen gesperrt');
    authExtAccessSection(box);
  } catch (err) {
    fail(err);
    checkbox.checked = !checkbox.checked;
  }
}

/**
 * Loads and draws the "access from outside" section including events.
 * @param {HTMLElement} box place of the section
 * @returns {Promise<void>}
 */
async function authExtAccessSection(box) {
  let external;
  try { external = await api('GET', 'auth/external'); } catch (e) {
    box.innerHTML = `<div class="muted small">${esc(e.message)}</div>`;
    return;
  }
  box.innerHTML = authExtAccessHtml(external);
  $('#ext-on', box).addEventListener('change', (e) => authExtAccessToggle(/** @type {HTMLInputElement} */ (e.target), box));
  $('#ext-proxies-save', box).addEventListener('click', lockedClick(() => authExtProxiesSave(box)));
}

/* ---------- reachable: in the home network or only this PC (admin) ---------- */
const AUTH_BIND_CONFIRM_LOCAL = 'Nur dieser PC?\n\nHandy, Tablet und andere Geräte kommen danach nicht mehr an Layerholm heran, auch nicht an diese Seite. ' +
  'Die Änderung gilt, sobald du den Dienst neu startest.';
const AUTH_BIND_RESTART = { windows: 'So startest du neu: Start › Dienste › Layerholm › Neu starten. Oder starte den PC neu.',
  linux: 'Starte den Dienst neu, zum Beispiel mit: sudo systemctl restart layerholm', container: '' };
const AUTH_BIND_WINDOWS_FIREWALL = 'Für das Heimnetz braucht Windows eine Firewall-Regel, und nur das Setup legt sie an. ' +
  'Starte das Setup noch einmal und wähle „Auf diesem PC und im Heimnetz“.';

/**
 * Notes below the choice: restart needed, Windows firewall, set by the operator.
 * @param {AuthBind} bind state
 * @returns {string} HTML
 */
function authBindNotesHtml(bind) {
  /** Paragraph with a note. @param {string} text HTML @param {string} [cls] color class @returns {string} */
  const note = (text, cls = 'muted') => `<p class="small ${cls}" data-css="margin:8px 0 0">${text}</p>`;
  if (bind.platform === 'container') return note('In Docker und in Home Assistant bestimmt der Port der Installation, wer Layerholm erreicht. Hier gibt es nichts einzustellen.');
  if (bind.locked) return note('Die Adresse ist beim Start fest eingestellt (HOST). Hier lässt sie sich nicht ändern.');
  const restart = bind.restart_needed ? note(`⚠ Gespeichert. Die Änderung gilt erst nach einem Neustart des Dienstes. ${esc(AUTH_BIND_RESTART[bind.platform])}`, 'warn-txt') : '';
  const firewall = bind.platform === 'windows' && bind.scope === 'network' && bind.running === 'local'
    ? note(esc(AUTH_BIND_WINDOWS_FIREWALL)) : '';
  return restart + firewall;
}

/**
 * Choice "in the home network" or "only this PC" with notes.
 * @param {AuthBind} bind state of GET auth/bind
 * @returns {string} HTML
 */
function authBindHtml(bind) {
  const off = bind.locked ? ' disabled' : '';
  /** One option row. @param {string} value @param {string} title @param {string} text @returns {string} */
  const option = (value, title, text) => `<label class="check" data-css="display:block;margin:6px 0">
    <input type="radio" name="bind-scope" value="${value}"${bind.scope === value ? ' checked' : ''}${off}> <b>${title}</b>
    <div class="small muted">${text}</div></label>`;
  return `<p data-css="margin-top:0">Wer darf Layerholm aufrufen? Die Wahl gilt nach einem Neustart des Dienstes.</p>
    ${option('network', 'Im Heimnetz', 'Handy, Tablet und andere Rechner im selben Netz erreichen Layerholm.')}
    ${option('local', 'Nur dieser PC', 'Nur der Browser auf diesem Rechner erreicht Layerholm (http://localhost).')}
    <p class="small muted" data-css="margin:6px 0 0">Der Gast-Zugang (Port 3100) bleibt in beiden Fällen im Heimnetz erreichbar.</p>
    <p class="small muted" data-css="margin:6px 0 0">Jetzt aktiv: <b>${bind.running === 'local' ? 'Nur dieser PC' : 'Im Heimnetz'}</b></p>
    ${authBindNotesHtml(bind)}
    ${bind.locked ? '' : '<button class="btn small" id="lists-save" type="button" data-css="margin-top:8px">Speichern</button>'}`;
}

/**
 * Loads and draws the "reachable" section including saving.
 * @param {HTMLElement} box place of the section
 * @returns {Promise<void>}
 */
async function authBindSection(box) {
  /** @type {AuthBind} */
  let bind;
  try { bind = await api('GET', 'auth/bind'); } catch (e) {
    box.innerHTML = `<div class="muted small">${esc(e.message)}</div>`;
    return;
  }
  box.innerHTML = authBindHtml(bind);
  const save = $('#lists-save', box);
  if (save) save.addEventListener('click', lockedClick(async () => {
    const scope = /** @type {HTMLInputElement|null} */ ($('input[name="bind-scope"]:checked', box));
    if (!scope || scope.value === bind.scope) return;
    if (scope.value === 'local' && !confirm(AUTH_BIND_CONFIRM_LOCAL)) return;
    try {
      /** The title of a choice. */
      const shown = (/** @type {string} */ v) => (v === 'local' ? '„Nur dieser PC“' : '„Im Heimnetz“');
      /** The value as the server holds it now. */
      const load = async () => (await api('GET', 'auth/bind')).scope;
      if (!await formChangesOne('Wer Layerholm aufrufen darf', { typed: scope.value, seen: bind.scope, load, shown })) return;
      await api('PUT', 'auth/bind', { scope: scope.value });
      toast('Gespeichert');
      authBindSection(box);
    } catch (err) { fail(err); }
  }));
}

// Setup wizard (authMaybeWizard …) and shortcut for first-time users (the quick-start functions): setup.js
