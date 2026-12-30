'use strict';
/* Layerholm – guests (feature "guest_gateway", server: lib/gateway/gateway-guests.js), admin only. Guests exist only through the guest gateway. Own page with tabs
   (guests, deadlines and deletions, material advice). "Guests" tab: invite a guest (name, link validity, account expiry or permanent; the link comes
   in full with copy, share and WhatsApp – it is shown only right after creating it –, if the gateway address is missing the app asks for it here),
   list of guests with block, unblock, extend, permanent/time-limited and delete. Plus the "access from outside" section (off, two-factor, secure password;
   loosening only after confirmation in the page content, server: gateway/access) and the "emergency: data breach" section (gateway-emergency.js).
   Without a connection to the gateway only what the server accepts then: block (queued), taking a queued block back, delete (queued).
   If the gateway is not running (feature off, not set up), the page explains in plain words how to switch it on depending on the installation type. */
// Prefix: guestAdmin – global names in this file are called guestAdmin… or GUEST_ADMIN_… (tools/global-names.mjs checks this)

/**
 * Guest in the list (GET gateway/guests).
 * @typedef {{ user_id: number, name: string, state: 'invited'|'active'|'blocked'|'expired'|'deletion_pending', invitation_until: number,
 *   expires_at: number|null, permanent: boolean, block_pending?: boolean, block_unsent?: boolean,
 *   reset_possible?: boolean, reset_until?: number, reset_by?: string }} GuestAdminGuest
 */
/**
 * State of the connection (GET gateway/status).
 * @typedef {{ enabled: boolean, configured: boolean, connected: boolean, guest_address: string, last_error: string, version_mismatch?: boolean,
 *   gateway_files?: boolean|null, home_network_unknown?: boolean|null, state_rejected?: number, delete_queued?: boolean,
 *   self_test: { permission_system: boolean|null, separation: 'ok'|'readable'|'unknown', checked_at: number|null }|null, guest_page?: string }} GuestAdminStatus
 */
/**
 * Access from outside (GET and PUT gateway/access): the app's choice, what the gateway has set, note text.
 * @typedef {{ choice: 'off'|'two_factor'|'strong_password'|null, gateway: 'off'|'two_factor'|'strong_password'|'none'|null, adopted: boolean, rejected: string,
 *   hint: string }} GuestAdminAccess
 */
/**
 * Invitation just created (response of POST gateway/guests, plus the name); guest = show it at this guest's card.
 * @typedef {{ name: string, url: string|null, link_days?: number, guest_address?: string, guest_page?: string, reset?: boolean, path?: string, guest?: string }} GuestAdminLink
 */
/** Choice for the link validity in days (1–30) and the default */
const GUEST_ADMIN_LINK_DAYS = [1, 3, 7, 14, 30];
const GUEST_ADMIN_LINK_DAYS_DEFAULT = 7;
/** Choice for the account duration in days and the default */
const GUEST_ADMIN_ACCOUNT_DAYS = [7, 30, 90, 180, 365];
const GUEST_ADMIN_ACCOUNT_DAYS_DEFAULT = 30;
/** Access from outside: choice, label, explanation; from strict to loose */
const GUEST_ADMIN_ACCESS = [
  ['off', 'Aus (nur Heimnetz)', 'Gäste kommen nur aus deinem WLAN herein. Das ist die Vorgabe.'],
  ['two_factor', 'An, mit Zwei-Faktor (empfohlen)', 'Gäste melden sich mit Passwort und einem 6-stelligen Code aus einer Authenticator-App an.'],
  ['strong_password', 'An, mit sicherem Passwort (ohne Zwei-Faktor)', 'Gäste brauchen ein langes Passwort, aber keinen Code. Das ist weniger sicher.'],
];
/** The higher, the stricter (like the server) */
const GUEST_ADMIN_ACCESS_STRICTNESS = { off: 3, two_factor: 2, strong_password: 1 };
/** The "off" choice when the gateway cannot tell the home network (Docker, add-on): it then lets nobody in */
const GUEST_ADMIN_ACCESS_NO_HOME = ['off', 'Aus', 'So kommt kein Gast herein: Dein Gast-Zugang erkennt das Heimnetz nicht.'];
/** Display of what the gateway has set */
const GUEST_ADMIN_ACCESS_GATEWAY = { off: 'nur Heimnetz', two_factor: 'von außen mit Zwei-Faktor', strong_password: 'von außen mit sicherem Passwort',
  none: 'von außen ohne Zwei-Faktor und ohne Passwortregel (alte Einstellung, wähle oben eine der drei Möglichkeiten)' };
/** Days by which "extend" extends an account */
const GUEST_ADMIN_EXTEND_DAYS = 30;
/** Display of the state: text and pill class */
const GUEST_ADMIN_STATE = { invited: ['eingeladen', 'waiting'], active: ['aktiv', 'new'], blocked: ['gesperrt', 'empty'], expired: ['abgelaufen', 'empty'],
  deletion_pending: ['Löschung ausstehend', 'empty'] };
/** Time in milliseconds after which the list refreshes itself while a deletion is pending */
const GUEST_ADMIN_REFRESH_MS = 10000;
/** Gateway not yet connected: how often the page checks */
const GUEST_ADMIN_WAITING_MS = 4000;
/** Explanation for "deletion pending" */
const GUEST_ADMIN_DELETION_TEXT = 'Die App holt das Löschen nach, sobald der Gast-Zugang erreichbar ist. Bis der Gast-Zugang es bestätigt, kann sich der Gast dort noch anmelden. '
  + 'Die Liste aktualisiert sich von selbst.';
/** When the separation was checked, but no result is there: who runs the check depends on the installation (platform as GET version reports it) */
const GUEST_ADMIN_UNCHECKED = {
  Windows: 'Unter Windows prüft Layerholm nicht selbst, ob der Gast-Zugang Daten der App lesen kann. Das Setup sperrt dem Dienst des Gast-Zugangs den Datenordner',
  Linux: 'Layerholm prüft bei jeder Installation und jedem Update, ob der Gast-Zugang Daten der App lesen kann. Ein Ergebnis liegt noch nicht vor, ' +
    'es kommt mit dem nächsten Update',
  Docker: 'Layerholm prüft beim Start des Containers, ob der Gast-Zugang Daten der App lesen kann. Ein Ergebnis liegt noch nicht vor. Läuft der Gast-Zugang in einem eigenen '
    + 'Container, gibt es diese Prüfung nicht',
};
GUEST_ADMIN_UNCHECKED['Home Assistant'] = 'Layerholm prüft beim Start des Add-ons, ob der Gast-Zugang Daten der App lesen kann. Ein Ergebnis liegt noch nicht vor. '
  + 'Starte das Add-on neu';
/** Explanation for a queued block */
const GUEST_ADMIN_BLOCK_WAITING_TEXT = 'Sperre vorgemerkt: Die App holt sie nach, sobald der Gast-Zugang erreichbar ist. Bis dahin kann sich der Gast dort noch anmelden.';
/** Timer of the refresh (at most one runs) */
let guestAdminTimer = 0;
/** Actions per button: name in the data attribute → action and extra details for the server */
const GUEST_ADMIN_ACTIONS = {
  lock: { action: 'block' }, release: { action: 'release' }, permanent: { action: 'permanent' },
  limit: { action: 'limit', days: GUEST_ADMIN_ACCOUNT_DAYS_DEFAULT }, longer: { action: 'extend', days: GUEST_ADMIN_EXTEND_DAYS },
};

/** Milliseconds per second */
const GUEST_ADMIN_MS_PER_SEC = 1000;
/** Confirmation before deleting */
const GUEST_ADMIN_REMOVE_QUESTION = ['Gast löschen?',
  'Die App löscht das Konto im Gast-Zugang und in der App, seine Sitzungen und Einladungen sowie alle seine Wünsche, '
  + 'auch die angenommenen (mit Nachricht, Link, Verlauf, Foto, Datei, der Kopie in der Bibliothek und noch nicht gedruckten Einträgen in der Warteschlange).',
  'Projekte und gedruckte Teile im Druckarchiv bleiben als Einträge deiner Werkstatt bestehen, aber ohne den Namen des Gasts, ohne seinen Wunsch und ohne seine Dateien. '
  + 'Was du selbst mit dem Namen eingetippt hast, bleibt stehen, zum Beispiel in Notizen oder bei einer verliehenen Rolle. '
  + 'Such danach unter Einstellungen › Drucken für andere bei „Datenschutz: Namen in Freitexten“. '
  + 'Auch Projekte und Drucke, die du selbst von Hand mit dem Namen angelegt hast, bleiben: Die App verknüpft nichts nach Namen. Ändere sie bei Bedarf selbst.',
  'Das lässt sich nicht rückgängig machen.'].join('\n\n');
/** Confirmation before deleting while no gateway runs */
const GUEST_ADMIN_REMOVE_HERE_QUESTION = ['Gast löschen?',
  'Die App löscht sofort sein Konto in der App und alle seine Wünsche, auch die angenommenen (mit Nachricht, Link, Verlauf, Foto, Datei, '
  + 'der Kopie in der Bibliothek und noch nicht gedruckten Einträgen in der Warteschlange).',
  'Im Gast-Zugang löscht sie das Konto, sobald er wieder verbunden ist. Läuft der Gast-Zugang noch, kann sich der Gast dort bis dahin anmelden.',
  'Das lässt sich nicht rückgängig machen.'].join('\n\n');

/** Question before inviting while no guest can get in */
const GUEST_ADMIN_CLOSED_INVITE = 'So kommt gerade kein Gast herein. Die Einladung lässt sich noch nicht einlösen, oben auf der Seite steht warum. '
  + 'Trotzdem einladen?';

/** The gateway cannot tell the home network (older gateways do not say). @param {GuestAdminStatus} s @returns {boolean} */
const guestAdminNoHome = (s) => s.home_network_unknown === true;
/** Access from outside as it holds now: what the gateway has set, else the choice of the app. @param {GuestAdminAccess} z @returns {string} */
const guestAdminAccessNow = (z) => legacyValue('protection', z.gateway) || legacyValue('protection', z.choice) || 'off';
/** Why nobody gets in and what to do, per installation: the add-on takes the proxy in an option, Docker in the compose file */
const GUEST_ADMIN_CLOSED_ADDON = 'Der Gast-Zugang im Home-Assistant-Add-on erkennt das Heimnetz nicht und behandelt jeden Gast wie einen von außen. Richte zuerst einen '
  + 'HTTPS-Proxy ein und trag seine Adresse beim Add-on unter Konfiguration bei <code>guest_proxy</code> ein. Schalte dann unten bei <b>Zugang von außen</b> '
  + 'eine der beiden Möglichkeiten ein.';
const GUEST_ADMIN_CLOSED_DOCKER = 'Dein Gast-Zugang läuft unter Docker und erkennt das Heimnetz nicht. Er behandelt jeden Gast wie einen von außen. Richte zuerst HTTPS ein '
  + '(Anleitung <code>gateway/HTTPS-GUIDE.md</code> im Paket). Schalte dann unten bei <b>Zugang von außen</b> eine der beiden Möglichkeiten ein.';
/**
 * Notice when the gateway cannot tell the home network: nobody gets in while access is off (in the add-on: never), and everyone needs HTTPS.
 * @param {GuestAdminStatus} s
 * @param {GuestAdminAccess} z
 * @param {string} [platform] kind of installation of the app
 * @returns {string} HTML (empty when the gateway knows the home network)
 */
function guestAdminNoHomeHtml(s, z, platform) {
  if (!guestAdminNoHome(s)) return '';
  const addon = platform === 'Home Assistant';
  const plain = /^http:/i.test(s.guest_address || '') ? guestAdminWarning('Die Adresse des Gast-Zugangs für Gäste beginnt mit http. Gäste brauchen eine mit https.') : '';
  if (guestAdminAccessNow(z) !== 'off') {
    return `<p class="small muted" id="guest-admin-no-home" data-css="margin:0 0 6px">Dein Gast-Zugang läuft
      ${addon ? 'im Home-Assistant-Add-on' : 'unter Docker'} und erkennt das Heimnetz nicht. Jeder Gast braucht HTTPS, auch im eigenen WLAN.</p>${plain}`;
  }
  return `<div class="notice small" id="guest-admin-closed" role="status" data-css="margin:8px 0"><b>So kommt gerade kein Gast herein.</b>
    ${addon ? GUEST_ADMIN_CLOSED_ADDON : GUEST_ADMIN_CLOSED_DOCKER}</div>${plain}`;
}
/** Date from seconds. @param {number} sec @returns {string} */
const guestAdminDate = (sec) => fmtDate(new Date(sec * GUEST_ADMIN_MS_PER_SEC).toLocaleDateString('sv-SE'));
/**
 * Second line of a guest: account expiry or link validity.
 * @param {GuestAdminGuest} g
 * @returns {string} Text
 */
function guestAdminRow2(g) {
  if (g.state === 'deletion_pending') return GUEST_ADMIN_DELETION_TEXT;
  if (g.state === 'invited') {
    const isExpired = g.invitation_until * GUEST_ADMIN_MS_PER_SEC <= Date.now();
    return `${isExpired ? 'Link abgelaufen am' : 'Link gültig bis'} ${guestAdminDate(g.invitation_until)}`;
  }
  const word = g.expires_at * GUEST_ADMIN_MS_PER_SEC <= Date.now() ? 'Konto abgelaufen am' : 'Konto läuft ab am';
  const own = g.permanent ? 'Konto läuft nicht ab' : (g.expires_at ? `${word} ${guestAdminDate(g.expires_at)}` : '');
  return [own, guestResetNote(g)].filter(Boolean).join(' · ');
}
/** Button "block". @param {number} id @returns {string} HTML */
const guestAdminLockButton = (id) => `<button type="button" class="btn sm" data-guest-admin-lock="${id}">Sperren</button>`;
/** Button "release". @param {number} id @returns {string} HTML */
const guestAdminReleaseButton = (id) => `<button type="button" class="btn sm" data-guest-admin-release="${id}">Freigeben</button>`;
/**
 * Buttons without a connection: queue a block, take a block back that was never sent, delete (only with the deletion queue).
 * @param {GuestAdminGuest} g
 * @param {string} remove delete button, empty if the deletion queue is off
 * @returns {string} HTML
 */
function guestAdminOfflineButtonsHtml(g, remove) {
  if (g.state === 'invited') return remove;
  if (g.state !== 'blocked') return `${guestAdminLockButton(g.user_id)}${remove}`;
  return `${g.block_unsent ? guestAdminReleaseButton(g.user_id) : ''}${remove}`;
}
/**
 * Buttons of a guest (without a connection only those the server accepts then; a guest who has not accepted has no account to lock or extend).
 * @param {GuestAdminGuest} g
 * @param {GuestAdminStatus} s
 * @returns {string} HTML
 */
function guestAdminButtonsHtml(g, s) {
  const id = g.user_id;
  const remove = `<button type="button" class="btn sm" data-guest-admin-remove="${id}">${ICON.trash} Löschen</button>`;
  if (g.state === 'deletion_pending') return ''; // the deletion is already running; nothing left to operate
  if (!s.connected) return guestAdminOfflineButtonsHtml(g, s.delete_queued ? remove : '');
  // a guest who has not signed up yet gets a new link (the old one stops working) or is deleted; there is no account to lock or extend
  if (g.state === 'invited') return `<button type="button" class="btn sm" data-guest-admin-link="${id}" data-guest-admin-name="${esc(g.name)}">Neuen Link schicken</button>${
    remove}`;
  const lock = g.state === 'blocked' ? guestAdminReleaseButton(id) : guestAdminLockButton(id);
  const deadline = g.permanent ? `<button type="button" class="btn sm" data-guest-admin-limit="${id}">Auf ${GUEST_ADMIN_ACCOUNT_DAYS_DEFAULT} Tage befristen</button>`
    : `<button type="button" class="btn sm" data-guest-admin-longer="${id}">${GUEST_ADMIN_EXTEND_DAYS} Tage verlängern</button>
      <button type="button" class="btn sm" data-guest-admin-permanent="${id}">Dauerhaft</button>`;
  // reset comes after the deadline: it appears only for an active account and must not push "verlängern" away under the finger
  return `${lock}${deadline}${guestResetButtonsHtml(g)}${remove}`;
}
/** Download of the disclosure (Art. 15 GDPR) of a guest; offered in every state, the data is stored in each. @param {number} id @returns {string} HTML */
const guestAdminInfoLink = (id) => `<a class="btn sm" data-guest-admin-info="${id}" href="/api/wishes/data-info/${id}" download>Auskunft herunterladen</a>`;
/**
 * Row of one guest.
 * @param {GuestAdminGuest} g
 * @param {GuestAdminStatus} s
 * @returns {string} HTML
 */
function guestAdminRowHtml(g, s) {
  const [text, cssClass] = GUEST_ADMIN_STATE[g.state] || [g.state, 'empty'];
  return `<div class="item"><span class="grow"><b>${esc(g.name)}</b> <span class="pill ${cssClass}">${text}</span>
    <div class="line2">${esc(guestAdminRow2(g))}</div>${g.block_pending && g.state === 'blocked'
      ? `<div class="line2 guest-admin-waiting">${GUEST_ADMIN_BLOCK_WAITING_TEXT}</div>` : ''}
    <div class="guest-admin-buttons">${guestAdminButtonsHtml(g, s)}${guestAdminInfoLink(g.user_id)}</div><div class="guest-admin-link-ask"
      aria-live="polite"></div></span></div>`;
}
/**
 * Row of a stored guest while no gateway runs: only what works without it (disclosure and delete).
 * @param {GuestAdminGuest} g
 * @returns {string} HTML
 */
function guestAdminStoredRowHtml(g) {
  const [text, cssClass] = GUEST_ADMIN_STATE[g.state] || [g.state, 'empty'];
  const line = g.state === 'deletion_pending' ? 'Die Löschung im Gast-Zugang steht noch aus. „Löschen“ entfernt die Daten in der App sofort.' : guestAdminRow2(g);
  return `<div class="item"><span class="grow"><b>${esc(g.name)}</b> <span class="pill ${cssClass}">${text}</span><div class="line2">${esc(line)}</div>
    <div class="guest-admin-buttons"><button type="button" class="btn sm" data-guest-admin-remove="${g.user_id}">${ICON.trash} Löschen</button>${
      guestAdminInfoLink(g.user_id)}</div></span></div>`;
}
/**
 * Stored guests below the instructions for switching the gateway on: the data stays stored, so disclosure and deletion stay reachable.
 * @param {GuestAdminGuest[]} guests
 * @returns {string} HTML (empty without guests)
 */
function guestAdminStoredHtml(guests) {
  if (!guests.length) return '';
  return `<div class="section-title" data-css="margin-top:12px"><span>Gespeicherte Gäste (${guests.length})</span></div>
    <p class="small muted" id="guest-admin-stored-hint" data-css="margin:0 0 6px">Die Daten dieser Gäste liegen weiter in der App. Du kannst für jeden die Auskunft
      herunterladen oder ihn löschen.</p><div class="card">${guests.map(guestAdminStoredRowHtml).join('')}</div>`;
}
/** Delete buttons of the stored guests. @returns {void} */
function guestAdminStoredWire() {
  $$('[data-guest-admin-remove]', view).forEach((b) => b.addEventListener('click', lockedClick(async () => {
    if (!confirm(GUEST_ADMIN_REMOVE_HERE_QUESTION)) return;
    try {
      await api('DELETE', `gateway/guests/${b.dataset.guestAdminRemove}`);
      toast('Gast gelöscht');
      await guestAdminPage(null);
    } catch (e) { fail(e); }
  })));
}
/**
 * Options for a select field with days.
 * @param {number[]} days
 * @param {number} preset
 * @returns {string} HTML
 */
const guestAdminDaysOptions = (days, preset) => days.map((t) => `<option value="${t}"${t === preset ? ' selected' : ''}>${t} Tag${t === 1 ? '' : 'e'}</option>`).join('');
/**
 * Fixed sign-in address for guests while it is entered: to copy and change (the invitation link works only once, this address stays).
 * @param {GuestAdminStatus} s
 * @returns {string} HTML (empty without a registered address)
 */
function guestAdminAddressHtml(s) {
  if (!s.guest_address) return '';
  return `<div class="section-title"><span>Anmeldeseite für Gäste</span></div>
    <div class="card card-pad" id="guest-admin-adr">
      <p class="small muted" data-css="margin:0 0 6px">Hier melden sich deine Gäste später an. Gib ihnen diese Adresse mit. Sie können sie als Lesezeichen speichern.</p>
      <div class="row wrap" data-css="gap:8px;align-items:center">
        <code id="guest-admin-adr-text" data-css="overflow-wrap:anywhere">${esc(inviteLoginUrl(s.guest_address, s.guest_page))}</code>
        <button type="button" class="btn sm" id="guest-admin-adr-copy">${iconHtml('link')} Kopieren</button>
        <button type="button" class="btn sm" id="guest-admin-adr-change">Ändern</button></div>
      <div id="guest-admin-adr-form" hidden data-css="margin-top:8px">
        <label class="field full">Adresse des Gast-Zugangs für Gäste
          <input type="url" id="guest-admin-adr-new" maxlength="200" value="${esc(s.guest_address)}" placeholder="https://gast.example.de">
          <small class="muted">Nur Protokoll, Rechner und Port, ohne Pfad. Die Anmeldeseite hängt die App selbst an (${esc(s.guest_page)}).</small></label>
        <div class="row wrap" data-css="gap:8px;margin-top:6px"><button type="button" class="btn primary" id="guest-admin-adr-save">Speichern</button>
          <button type="button" class="btn" id="guest-admin-adr-cancel">Abbrechen</button></div></div></div>`;
}
/**
 * Copy the address (otherwise select the text so one can copy it oneself) and change it.
 * @param {HTMLElement} box
 * @returns {void}
 */
function guestAdminAddressWire(box) {
  const text = $('#guest-admin-adr-text', box);
  if (!text) return;
  $('#guest-admin-adr-copy', box).addEventListener('click', async () => {
    try { await navigator.clipboard.writeText(text.textContent || ''); toast('Adresse kopiert'); } catch {
      const sel = window.getSelection(), r = document.createRange();
      r.selectNodeContents(text);
      sel?.removeAllRanges();
      sel?.addRange(r);
      toast('Adresse markiert, kopiere sie von Hand');
    }
  });
  const form = $('#guest-admin-adr-form', box);
  $('#guest-admin-adr-change', box).addEventListener('click', () => { form.hidden = false; $('#guest-admin-adr-new', box).focus(); });
  $('#guest-admin-adr-cancel', box).addEventListener('click', () => { form.hidden = true; });
  $('#guest-admin-adr-save', box).addEventListener('click', lockedClick(() => guestAdminAddressSave(box)));
}
/** The address of the gateway as the server holds it now. @returns {Promise<string>} */
const guestAdminAddressNow = async () => (await api('GET', 'settings')).gateway_guest_address || '';
/** Save a changed address of the gateway; asks if it was changed elsewhere meanwhile. @param {HTMLElement} box @returns {Promise<void>} */
async function guestAdminAddressSave(box) {
  const input = /** @type {HTMLInputElement} */ ($('#guest-admin-adr-new', box)), fresh = input.value.trim();
  if (!fresh) { toast('Trag eine Adresse ein'); return; }
  if (!await formChangesOne('Adresse des Gast-Zugangs für Gäste', { typed: fresh, seen: input.defaultValue, load: guestAdminAddressNow })) return;
  await api('PUT', 'settings', { gateway_guest_address: fresh });
  await guestAdminArea(box);
  toast('Adresse gespeichert');
}
/**
 * Form for a new guest.
 * @param {GuestAdminStatus} s
 * @returns {string} HTML
 */
function guestAdminFormHtml(s) {
  const address = s.guest_address ? '' : `<div class="notice small full" id="guest-admin-address-hint"><b>Erst die Adresse des Gast-Zugangs für Gäste eintragen.</b>
      Ohne sie gäbe es nur den hinteren Teil des Links, den niemand öffnen kann.
      <label class="field full">Adresse des Gast-Zugangs für Gäste
      <input type="url" id="guest-admin-address" maxlength="200" placeholder="https://gast.example.de"><small class="muted">So erreichen deine Gäste den Gast-Zugang, ohne Pfad.
      ${guestAdminNoHome(s) ? 'Dein Gast-Zugang braucht eine Adresse mit HTTPS, zum Beispiel <code>https://gast.example.de</code>.'
    : `Von außen ist das deine Adresse mit HTTPS. Nur im Heimnetz die Adresse dieses Rechners mit dem Port des Gast-Zugangs, zum Beispiel
      <code>http://192.168.1.20:3100</code>.`} Die App merkt sie sich; du änderst sie später hier.</small></label></div>`;
  return `<div class="section-title"><span>Gast einladen</span></div>
    <p class="small muted" data-css="margin:0 0 6px">Gäste legen ihr Konto im Gast-Zugang an. Einen anderen Weg zum Einladen gibt es nicht.</p>
    <div class="form-grid">${address}
      <label class="field">Für wen?<input type="text" id="guest-admin-name" maxlength="32" placeholder="z. B. Anna"></label>
      <label class="field">Link gültig<select id="guest-admin-link-days">${guestAdminDaysOptions(GUEST_ADMIN_LINK_DAYS, GUEST_ADMIN_LINK_DAYS_DEFAULT)}</select></label>
      <label class="field">Konto läuft ab nach<select id="guest-admin-account-days">${guestAdminDaysOptions(GUEST_ADMIN_ACCOUNT_DAYS, GUEST_ADMIN_ACCOUNT_DAYS_DEFAULT)}
        <option value="0">nie (dauerhaft)</option></select></label></div>
    <p class="small muted" data-css="margin:6px 0 0">Der Link dient nur dazu, das Konto anzulegen, und lässt sich einmal benutzen. Läuft das Konto ab, löscht der Gast-Zugang es,
      und der Gast braucht eine neue Einladung.</p>
    <button type="button" class="btn primary" id="guest-admin-new" data-css="margin-top:8px">＋ Gast einladen</button><div id="guest-admin-link" aria-live="polite"></div>`;
}
/** Warning row with pill. @param {string} text @returns {string} HTML */
const guestAdminWarning = (text) => `<p class="small" data-css="margin:0 0 6px"><span class="pill empty">Achtung</span> ${text}</p>`;
/**
 * Row for the self-test of the separation (M5): warning if the gateway could read data of the app or the permission system is missing; otherwise a calm note.
 * @param {GuestAdminStatus} s
 * @param {string} [platform] kind of installation of the app
 * @returns {string} HTML (empty without connection)
 */
function guestAdminSeparationHtml(s, platform = 'Linux') {
  const t = s.self_test;
  if (!s.connected || !t) return '';
  if (t.separation === 'readable') return guestAdminWarning('Der Gast-Zugang kann Daten der App lesen. Ordnerrechte prüfen (Anleitung, Kapitel Gast-Zugang).');
  if (t.permission_system === false) return guestAdminWarning('Das Rechtesystem von Node ist im Gast-Zugang aus (Start ohne <code>--permission</code>).');
  const checked = t.separation === 'ok' ? 'Sicherheitsprüfung bestanden: Der Gast-Zugang kann deine Daten in der App nicht lesen'
    : GUEST_ADMIN_UNCHECKED[platform] || GUEST_ADMIN_UNCHECKED.Linux;
  return `<p class="small muted" data-css="margin:0 0 6px">${checked}.</p>`;
}
/**
 * Note when the gateway rejected the state of requests: the guest keeps seeing the old state there (j11-13).
 * @param {GuestAdminStatus} s
 * @returns {string} HTML (empty without rejections)
 */
function guestAdminRejectedHtml(s) {
  const n = Number(s.state_rejected || 0);
  if (!n) return '';
  return guestAdminWarning(`Der Gast-Zugang hat den Stand von ${n} ${n === 1 ? 'Wunsch' : 'Wünschen'} abgelehnt. Die Gäste sehen dort weiter den alten Stand. `
    + 'Ändere den Stand in der App noch einmal oder schau ins Ereignisprotokoll (Bereich Gast-Zugang).');
}
/** Note when the contact is missing in the gateway's privacy notice. @returns {string} HTML */
function guestAdminContactHtml() {
  if (String((state.settings || {}).guest_privacy_contact || '').trim()) return '';
  return guestAdminWarning(`Im Datenschutzhinweis des Gast-Zugangs fehlt dein Kontakt für Datenschutzfragen. Trag ihn unter
    <a href="${jumpTarget('others', 'usage-contact')}">Einstellungen › Drucken für andere › Texte für Gäste</a> ein (Feld „Kontakt für Datenschutzfragen“).`);
}
/** The radio buttons of the access section. @param {string} choice @param {boolean} noHome @returns {string} HTML */
function guestAdminAccessOptions(choice, noHome) {
  return GUEST_ADMIN_ACCESS.map((o) => (noHome && o[0] === 'off' ? GUEST_ADMIN_ACCESS_NO_HOME : o)).map(([k, title, text]) => `<label class="check radio-row">
    <input type="radio" name="guest-admin-access" value="${k}"${k === choice ? ' checked' : ''}><span><b>${title}</b><br><span class="small muted">${
      text}</span></span></label>`).join('');
}
/**
 * "Access from outside" section: three options for what the gateway has currently set, short note.
 * @param {GuestAdminAccess} z
 * @param {boolean} [noHome] the gateway cannot tell the home network
 * @returns {string} HTML
 */
function guestAdminAccessHtml(z, noHome = false) {
  const choice = legacyValue('protection', z.choice) || 'off';
  const options = guestAdminAccessOptions(choice, noHome);
  const gatewayKind = legacyValue('protection', z.gateway);
  const shown = noHome && gatewayKind === 'off' ? 'aus, so kommt kein Gast herein' : GUEST_ADMIN_ACCESS_GATEWAY[gatewayKind] || z.gateway;
  const situation = z.gateway ? `<p class="small" data-css="margin:6px 0 0">${z.adopted ? 'Zurzeit gilt' : 'Die Gast-Seite nutzt noch'}: ${esc(shown)}.</p>` : '';
  // the server's note for "nothing chosen" promises guests from the home network
  const hint = z.hint && !(noHome && !z.choice) ? `<p class="small" data-css="margin:6px 0 0" role="status">${esc(z.hint)}</p>` : '';
  return `<div class="section-title"><span>Zugang von außen</span></div>
    <div class="card card-pad" id="guest-admin-access" data-guest-admin-before="${choice}">${options}
    <button type="button" class="btn primary" id="guest-admin-access-save" data-css="margin-top:6px">Speichern</button>
    <div id="guest-admin-access-question" aria-live="polite"></div>${situation}${hint}
    <p class="small muted" data-css="margin:8px 0 0">Von außen erreichen Gäste den Gast-Zugang nur über einen HTTPS-Proxy (Anleitung: <code>gateway/HTTPS-GUIDE.md</code> im Paket).
      Zwei-Faktor heißt: ein 6-stelliger Code aus einer Authenticator-App. Passkeys und die Anmeldung per Fingerabdruck gibt es noch nicht.</p></div>`;
}
/**
 * Note on the guests' models (l12-4): in its response to the app's query, the gateway says whether it accepts files (its accepts-files flag).
 * If on there, one sentence is enough; otherwise the instructions are shown collapsed, and the headline says whether it is off or unknown (older gateway).
 * Only with the "guests' models" feature switched on.
 * @param {GuestAdminStatus} s
 * @returns {string} HTML
 */
function guestAdminFilesNoteHtml(s) {
  if (!feat('guest_gateway_files')) return '';
  if (s.gateway_files === true) return '<p class="small muted" id="guest-admin-files-hint" data-css="margin:8px 0">Der Gast-Zugang nimmt Dateien von Gästen an.</p>';
  const from = s.gateway_files === false;
  const head = from ? 'Dateien sind im Gast-Zugang noch aus' : 'Gast sieht keinen Knopf zum Hochladen?';
  const record = from ? 'Die Funktion in der App ist an, aber der Gast-Zugang nimmt noch keine Dateien an. Darum sehen Gäste keinen Dateiknopf. So schaltest du es ein:'
    : 'Die Funktion in der App reicht nicht. Auch der Gast-Zugang muss Dateien annehmen. Die App weiß es gerade nicht. Ist es dort aus, bekommen Gäste keinen Dateiknopf.';
  return `<details class="card card-pad" id="guest-admin-files-hint" data-css="margin:8px 0">
    <summary><b>${head}</b></summary>
    <p class="small" data-css="margin:6px 0">${record}</p>
    <ul class="small" data-css="margin:4px 0 0;padding-left:20px">
      <li><b>Linux, Proxmox, Raspberry Pi:</b> trag die Zeile <code>GATEWAY_FILES=1</code> in
        <code>/var/lib/layerholm-gateway/gateway.env</code> ein. Dann führst du <code>systemctl restart layerholm-gateway</code> aus.</li>
      <li><b>Docker:</b> setz in der <code>docker-compose.yml</code> unter <code>environment</code> die Zeile
        <code>GATEWAY_FILES: "1"</code>. Dann führst du <code>docker compose up -d</code> aus.</li>
      <li><b>Windows (Setup):</b> öffne die Dienstverwaltung und die Datei <code>layerholm-gateway-service.xml</code> im Programmordner. Füge unter <code>env</code> die Zeile
        <code>&lt;env name="GATEWAY_FILES" value="1"/&gt;</code> ein und starte den Dienst „Layerholm Gast-Pforte“ neu.
        Ein Update mit dem Setup schreibt die Datei neu, dann trägst du die Zeile wieder ein. Das ist an einem echten Windows nicht geprüft.</li>
      <li><b>Home-Assistant-Add-on:</b> dafür gibt es keine Option. Nimm die Docker-Installation.</li>
    </ul></details>`;
}
/**
 * Note with button when the "print requests" feature is off: the app then shows no requests, and it tells the gateway not to accept any.
 * @returns {string} HTML
 */
function guestAdminWishesOffHtml() {
  if (feat('wishes')) return '';
  return `<div class="notice small" id="guest-admin-wishes-off" data-css="margin:8px 0" role="status"><b>Druckwünsche sind aus.</b>
    Gäste können dir keine Wünsche schicken, solange die Funktion aus ist. Schalte sie ein, wenn Gäste etwas von dir drucken lassen sollen.
    <div data-css="margin-top:6px"><button type="button" class="btn sm primary" id="guest-admin-wishes-on">Druckwünsche einschalten</button></div></div>`;
}
/** State of the connection next to the first line. @param {GuestAdminStatus} s @returns {string} HTML */
function guestAdminSituationHtml(s) {
  if (s.connected) return '<span class="pill new">Gast-Zugang verbunden</span>';
  if (s.version_mismatch) return '<span class="pill empty">Versionen passen nicht, bitte App und Gast-Zugang aktualisieren</span>';
  return `<span class="pill empty">Gast-Zugang nicht erreichbar</span>
      <span class="small muted">${esc(s.last_error || '')}</span>`;
}
/**
 * "Guests" tab: inviting a guest is at the top, the list below.
 * @param {{ guests: GuestAdminGuest[], status: GuestAdminStatus, access: GuestAdminAccess, platform?: string }} data
 * @returns {string} HTML
 */
function guestAdminAreaHtml(data) {
  const { guests, status: s, access, platform } = data;
  const offline = s.connected ? '' : `<p class="small" id="guest-admin-offline" data-css="margin:0 0 6px">Du kannst Gäste jetzt sperren${s.delete_queued
    ? ' und löschen' : ''}. Die App holt das nach, sobald der Gast-Zugang erreichbar ist. Alles andere geht erst, wenn er antwortet.</p>`;
  const form = s.connected ? guestAdminFormHtml(s) : '';
  return `<p class="small muted" data-css="margin:0 0 6px">Gäste kommen über den Gast-Zugang herein.
      <span id="guest-admin-situation">${guestAdminSituationHtml(s)}</span></p>${offline}${guestAdminSeparationHtml(s, platform)}
    ${guestAdminNoHomeHtml(s, access, platform)}${guestAdminRejectedHtml(s)}${guestAdminContactHtml()}${guestAdminWishesOffHtml()}
    ${form}
    <div id="emergency-area" data-css="margin:8px 0"${guestAdminNoHome(s) ? ' data-no-home="1"' : ''}></div>
    ${guestAdminAccessHtml(access, guestAdminNoHome(s))}
    ${guestAdminFilesNoteHtml(s)}
    ${guestAdminAddressHtml(s)}
    <div class="section-title" data-css="margin-top:12px"><span>Gäste (${guests.length})</span></div>
    <div class="card">${guests.map((g) => guestAdminRowHtml(g, s)).join('') || '<div class="empty small">Noch kein Gast eingeladen.</div>'}</div>`;
}
/**
 * Show the new link (visible only now) below the form: the full link wraps, plus copy, share, WhatsApp and mail (as with every invitation).
 * @param {HTMLElement} box
 * @param {GuestAdminLink} e
 * @returns {void}
 */
function guestAdminLinkShow(box, e) {
  if (e.reset) { guestResetShow(box, e); return; } // link for resetting (gateway-reset.js)
  const link = e.url || e.path || '';
  const share = e.url ? inviteShareHtml({ name: e.name, url: e.url, days: e.link_days, login: inviteLoginUrl(e.guest_address, e.guest_page) }) : '';
  const slot = guestAdminLinkSlot(box, e.guest);
  slot.innerHTML = `<div class="notice small invite-link" role="status" data-css="margin-top:8px">Einladung für <b>${esc(e.name)}</b>: <code>${esc(
    link)}</code><br>
    Du siehst den Link nur jetzt. Er gilt ${e.link_days} ${plural(e.link_days,
        'Tag', 'Tage')}, einmalig.${e.url ? '' : ' Die Adresse des Gast-Zugangs für Gäste fehlt noch: Trag sie vorher ein.'}
    ${share || '<div class="row wrap" data-css="gap:6px;margin-top:6px"><button type="button" class="btn sm" id="invite-copy">' + iconHtml('link') +
      ' Kopieren</button></div>'}</div>`;
  $('#invite-copy', box).addEventListener('click', () => inviteCopy(link));
  const text = inviteText({ name: e.name, url: link, days: e.link_days, login: inviteLoginUrl(e.guest_address, e.guest_page) });
  $('#invite-share', box)?.addEventListener('click', () => navigator.share({ title: 'Einladung zu Layerholm', text })
    .catch(() => {})); // sharing cancelled
  slot.scrollIntoView?.({ block: 'nearest' });
}
/**
 * Where a fresh link shows: at the card of its guest; a new invitation shows below the form.
 * @param {HTMLElement} box
 * @param {string|undefined} id guest
 * @returns {HTMLElement}
 */
function guestAdminLinkSlot(box, id) {
  const button = id ? box.querySelector(`[data-guest-reset-ask="${id}"], [data-guest-admin-link="${id}"]`) : null;
  return /** @type {HTMLElement} */ (button?.closest('.item')?.querySelector('.guest-admin-link-ask') || $('#guest-admin-link', box));
}
/**
 * Without the address of the gateway a link is no use: while it is missing, ask for it first (the field sits at the invitation), then save it.
 * @param {HTMLElement} box
 * @returns {Promise<boolean>} false: the address is still missing
 */
async function guestAdminAddressReady(box) {
  const address = /** @type {HTMLInputElement|null} */ ($('#guest-admin-address', box));
  if (!address) return true;
  if (!address.value.trim()) {
    toast('Trag zuerst die Adresse des Gast-Zugangs für Gäste ein');
    address.focus();
    return false;
  }
  const typed = address.value.trim();
  if (!await formChangesOne('Adresse des Gast-Zugangs für Gäste', { typed, seen: '', load: guestAdminAddressNow })) return false;
  await api('PUT', 'settings', { gateway_guest_address: typed });
  return true;
}
/**
 * Invite a new guest, redraw the list and show the link.
 * @param {HTMLElement} box
 * @returns {Promise<void>}
 */
async function guestAdminInvite(box) {
  const account = Number(inputValue('#guest-admin-account-days', box));
  if ($('#guest-admin-closed', box) && !confirm(GUEST_ADMIN_CLOSED_INVITE)) return;
  if (!await guestAdminAddressReady(box)) return; // no half link without an address
  const e = await api('POST', 'gateway/guests', { name: inputValue('#guest-admin-name', box).trim(), link_days: Number(inputValue('#guest-admin-link-days', box)),
    permanent: account === 0, ...(account ? { account_days: account } : {}) });
  await guestAdminArea(box, { name: e.guest.name, url: e.url, path: e.path, link_days: e.link_days, guest_address: e.guest_address });
}
/**
 * Confirmation in the page content (no browser dialog), then generate a new link: the old one stops working at once, the new one appears at the guest's card.
 * @param {HTMLElement} box
 * @param {HTMLElement} buttonEl "send new link" button of the guest
 * @returns {void}
 */
function guestAdminLinkAsk(box, buttonEl) {
  const slot = /** @type {HTMLElement} */ (buttonEl.closest('.item')).querySelector('.guest-admin-link-ask');
  if (!slot) return;
  const id = buttonEl.dataset.guestAdminLink, name = buttonEl.dataset.guestAdminName || '';
  const closed = $('#guest-admin-closed', box) ? ' <b>So kommt gerade kein Gast herein.</b> Oben auf der Seite steht warum.' : '';
  slot.innerHTML = `<div class="notice small" role="alert" data-css="margin-top:8px"><b>Neuen Link für ${esc(name)} erzeugen?</b>
    Der bisherige Link funktioniert danach nicht mehr. Der neue gilt ${GUEST_ADMIN_LINK_DAYS_DEFAULT} Tage und einmal. Du siehst ihn nur jetzt.${closed}
    <div class="row wrap" data-css="gap:8px;margin-top:6px"><button type="button" class="btn primary" data-guest-admin-link-yes>Ja, neuen Link</button>
    <button type="button" class="btn" data-guest-admin-link-no>Abbrechen</button></div></div>`;
  $('[data-guest-admin-link-no]', slot).addEventListener('click', () => { slot.innerHTML = ''; });
  const yesButton = /** @type {HTMLButtonElement} */ ($('[data-guest-admin-link-yes]', slot));
  yesButton.addEventListener('click', () => withBusy(yesButton, async () => {
    if (!await guestAdminAddressReady(box)) return;
    const e = await api('POST', `gateway/guests/${id}/link`, { link_days: GUEST_ADMIN_LINK_DAYS_DEFAULT });
    await guestAdminArea(box, { guest: id, name: e.guest.name, url: e.url, path: e.path, link_days: e.link_days, guest_address: e.guest_address });
  }, 'erzeugt …'));
}
/** How long the freshly drawn buttons of the guests take no tap */
const GUEST_ADMIN_SETTLE_MS = 600;
/** The list is drawn anew after an action: the second tap of a double tap must not act on the button that now lies there. @param {HTMLElement} box @returns {void} */
function guestAdminSettle(box) {
  $$('.guest-admin-buttons', box).forEach((row) => {
    row.inert = true;
    setTimeout(() => { row.inert = false; }, GUEST_ADMIN_SETTLE_MS);
  });
}
/**
 * Connect the actions of a row (data-guest-admin-…) with the server.
 * @param {HTMLElement} box
 * @returns {void}
 */
function guestAdminWire(box) {
  /** Run the action, then redraw. @type {(fn: () => Promise<any>) => Promise<void>} */
  const tun = async (fn) => { try { await fn(); await guestAdminArea(box); guestAdminSettle(box); } catch (e) { fail(e); } };
  Object.entries(GUEST_ADMIN_ACTIONS).forEach(([name, body]) => $$(`[data-guest-admin-${name}]`, box).forEach((b) => b.addEventListener('click',
    lockedClick(() => tun(() => api('PUT', `gateway/guests/${b.getAttribute('data-guest-admin-' + name)}`, body))))));
  $$('[data-guest-admin-remove]', box).forEach((b) => b.addEventListener('click', lockedClick(() => {
    return confirm(GUEST_ADMIN_REMOVE_QUESTION) ? tun(() => api('DELETE', `gateway/guests/${b.dataset.guestAdminRemove}`)) : null;
  })));
  $$('[data-guest-admin-link]', box).forEach((b) => b.addEventListener('click', () => guestAdminLinkAsk(box, b)));
  guestResetWire(box);
  $('#guest-admin-new', box)?.addEventListener('click', lockedClick(() => guestAdminInvite(box)));
  $('#guest-admin-wishes-on', box)?.addEventListener('click', lockedClick(() => guestAdminFeaturesOn(['wishes'], 'Druckwünsche eingeschaltet').catch(fail)));
  $('#guest-admin-access-save', box)?.addEventListener('click', lockedClick(() => guestAdminAccessSave(box)));
  guestAdminAddressWire(box);
}
/** Ask if the access was changed elsewhere meanwhile. @returns {Promise<boolean>} true = go on */
function guestAdminAccessFree(choice, seen) {
  /** The title of a choice. */
  const shown = (/** @type {string} */ v) => `„${GUEST_ADMIN_ACCESS.find(([k]) => k === v)?.[1] || v}“`;
  /** The value as the server holds it now. */
  const load = async () => legacyValue('protection', (await api('GET', 'gateway/access')).choice) || 'off';
  return formChangesOne('Zugang von außen', { typed: choice, seen, load, shown });
}
/**
 * Save the chosen access. Loosening first asks in the page content (no browser dialog); the server also requires the confirmation.
 * @param {HTMLElement} box
 * @returns {Promise<void>}
 */
async function guestAdminAccessSave(box) {
  const chosen = /** @type {HTMLInputElement|null} */ ($('input[name="guest-admin-access"]:checked', box));
  const question = $('#guest-admin-access-question', box);
  const alt = /** @type {'off'|'two_factor'|'strong_password'} */ ($('#guest-admin-access', box).dataset.guestAdminBefore || 'off');
  if (!chosen || !question) return;
  const choice = /** @type {'off'|'two_factor'|'strong_password'} */ (chosen.value);
  /** Send to the server, then redraw the section with the gateway's response. @param {boolean} confirmed @returns {Promise<void>} */
  const send = async (confirmed) => {
    try {
      await api('PUT', 'gateway/access', { choice: choice, confirmed });
      await guestAdminArea(box);
      toast('Zugang von außen gespeichert');
    } catch (e) { fail(e); }
  };
  if (!await guestAdminAccessFree(choice, alt)) return;
  if (GUEST_ADMIN_ACCESS_STRICTNESS[choice] >= GUEST_ADMIN_ACCESS_STRICTNESS[alt]) { await send(false); return; }
  const sequence = choice === 'off' ? 'Gäste kommen danach nur noch aus deinem WLAN herein.'
    : alt === 'off' ? 'Gäste kommen danach auch aus dem Internet herein. Der Gast-Zugang muss dafür sicher erreichbar sein (HTTPS-Proxy).'
    : 'Gäste kommen danach ohne Code aus der Authenticator-App herein. Ein erratenes Passwort reicht dann aus.';
  question.innerHTML = `<div class="notice small" role="alert" data-css="margin-top:8px"><b>Das lockert den Zugang.</b> ${sequence} Willst du das?
    <div class="row wrap" data-css="gap:8px;margin-top:6px"><button type="button" class="btn danger" id="guest-admin-access-yes">Ja, lockern</button>
    <button type="button" class="btn" id="guest-admin-access-no">Abbrechen</button></div></div>`;
  $('#guest-admin-access-yes', box).addEventListener('click', lockedClick(() => send(true)));
  $('#guest-admin-access-no', box).addEventListener('click', () => { question.innerHTML = ''; });
}
/**
 * Load, draw and wire up the section (only with feature "guest_gateway", admin only).
 * @param {HTMLElement|null} box container
 * @param {GuestAdminLink|null} [link] just created invitation: show the link below the form
 * @returns {Promise<void>}
 */
async function guestAdminArea(box, link = null) {
  if (!box || !feat('guest_gateway') || !isAdmin()) return;
  let data;
  try { data = await guestAdminData(); } catch { return; /* no permission or feature: section stays empty */ }
  data.platform = (await api('GET', 'version').catch(() => ({}))).platform; // only for the text about the separation check
  guestAdminDraw(box, data, link);
}
/** What the section shows, as the server holds it now. @returns {Promise<any>} */
const guestAdminData = async () => ({ ...await api('GET', 'gateway/guests'), access: await api('GET', 'gateway/access') });
/**
 * Draw the section from loaded data and wire it up.
 * @param {HTMLElement} box
 * @param {any} data as guestAdminData plus platform
 * @param {GuestAdminLink|null} [link]
 * @returns {void}
 */
function guestAdminDraw(box, data, link = null) {
  box.innerHTML = guestAdminAreaHtml(data);
  if (link) guestAdminLinkShow(box, { ...link, guest_page: data.status.guest_page });
  guestAdminWire(box);
  emergencyShow($('#emergency-area', box)).catch(() => {}); // emergency: lock the gateway, text template (gateway-emergency.js)
  guestAdminScheduleRefresh(box, data);
}
/**
 * While the gateway is awaited or a deletion is pending, the section looks again after a short time, as long as it is still on the page.
 * @param {HTMLElement} box
 * @param {any} drawn the data on the page
 * @returns {void}
 */
function guestAdminScheduleRefresh(box, drawn) {
  clearTimeout(guestAdminTimer);
  const { guests, status } = /** @type {{ guests: GuestAdminGuest[], status: GuestAdminStatus }} */ (drawn);
  // gateway set up but (not yet) connected: wait briefly and check so that "gateway connected" appears by itself
  const waiting = status.configured && !status.connected && !status.version_mismatch;
  if (!waiting && !guests.some((g) => g.state === 'deletion_pending')) return;
  /** Fetch again; network briefly gone: again at the next visit. @returns {Promise<void>} */
  const again = async () => {
    const own = guestAdminTimer;
    const fresh = document.body.contains(box) ? await guestAdminData().catch(() => null) : null; // unreadable: as before, again at the next visit
    if (fresh && own === guestAdminTimer) guestAdminUpdate(box, drawn, { ...fresh, platform: drawn.platform }); // else redrawn meanwhile
  };
  guestAdminTimer = window.setTimeout(again, waiting ? GUEST_ADMIN_WAITING_MS : GUEST_ADMIN_REFRESH_MS);
}
/**
 * Redraw only if something changed and nobody is at work in the section; otherwise just the state of the connection, and look again.
 * @param {HTMLElement} box
 * @param {any} drawn the data on the page
 * @param {any} fresh the data now
 * @returns {void}
 */
function guestAdminUpdate(box, drawn, fresh) {
  const changed = JSON.stringify(drawn) !== JSON.stringify(fresh);
  if (changed && !guestAdminBusy(box)) { guestAdminDraw(box, fresh); return; }
  const situation = changed ? $('#guest-admin-situation', box) : null;
  if (situation) situation.innerHTML = guestAdminSituationHtml(fresh.status);
  guestAdminScheduleRefresh(box, drawn);
}
/** An open question or a new link, a field in use or filled in: a redraw would throw it away. @param {HTMLElement} box @returns {boolean} */
function guestAdminBusy(box) {
  if ($$('#guest-admin-access-question, #emergency-question, #guest-admin-link, .guest-admin-link-ask', box).some((e) => e.innerHTML)) return true;
  return $$('input, select, textarea', box).some((f) => f === document.activeElement || guestAdminChanged(f));
}
/** Differs a field from how it was drawn? @param {any} f input, select or textarea @returns {boolean} */
function guestAdminChanged(f) {
  if (f.type === 'radio' || f.type === 'checkbox') return f.checked !== f.defaultChecked;
  if (!f.options) return f.value !== f.defaultValue;
  return f.selectedIndex !== Math.max(0, [...f.options].findIndex((o) => o.defaultSelected));
}

/** The one step that switches the gateway on, per installation type (keys as GET version reports them; more in the manual, chapter "guest gateway"):
 * [name, technical step, the same in everyday words]. Without the third the step is plain already and stands open.
 */
const GUEST_ADMIN_TURN_ON = {
  Linux: ['Linux und Proxmox', 'Trag in der Datei <code>gateway.env</code> (Ordner <code>/var/lib/layerholm-gateway</code>) die Zeile <code>GATEWAY_ENABLED=1</code> ein '
    + 'und gib danach <code>systemctl enable --now layerholm-gateway</code> ein. Dann verbindet sich die App innerhalb weniger Sekunden. '
    + 'Bei einer neuen Installation reicht <code>WITH_GATEWAY=1 bash install.sh</code>.',
  'Schalte den Gast-Zugang auf dem Rechner ein, auf dem Layerholm läuft. Die Befehle stehen unten bei den technischen Schritten.'],
  Windows: ['Windows', 'Starte das Setup noch einmal und wähle die Aufgabe „Gast-Zugang einrichten“.'],
  Docker: ['Docker', 'Setze in der <code>docker-compose.yml</code> <code>GATEWAY_ENABLED: "1"</code>, gib den Port 3100 frei und starte den Container neu.',
    'Schalte den Gast-Zugang in deiner Docker-Einrichtung ein und starte Layerholm neu. Die Zeilen dafür stehen unten bei den technischen Schritten.'],
  'Home Assistant': ['Home-Assistant-Add-on', 'Schalte beim Add-on die Option „guest_gateway“ ein und starte das Add-on neu. '
    + 'Gäste brauchen einen HTTPS-Proxy, dessen Adresse du bei „guest_proxy“ einträgst. '
    + 'Port 3100 gibst du nur frei, wenn der Proxy auf einem anderen Gerät läuft.',
  'Schalte beim Add-on in den Optionen den Gast-Zugang ein und starte das Add-on neu. Was Gäste dafür noch brauchen, steht unten bei den technischen Schritten.'],
};
/** Two ways guests reach the gateway: only in the home network or also from outside */
const GUEST_ADMIN_RANGE_TEXT = `<p class="small" data-css="margin:8px 0 0"><b>Heimnetz oder von außen:</b> Du kannst den Gast-Zugang auch nur intern betreiben.
  Dann erreichen sie nur Gäste in deinem WLAN. Von außen erreichen Gäste sie nur über einen HTTPS-Proxy (Anleitung: <code>gateway/HTTPS-GUIDE.md</code> im Paket).
  Unter Docker und im Home-Assistant-Add-on erkennt der Gast-Zugang das Heimnetz nicht: Dort braucht jeder Gast HTTPS, und du schaltest den Zugang von außen ein.
  Am Router gibst du nur Port 443 frei, nie 3100 oder 3101.</p>`;
/**
 * Instructions when the gateway is not running: in plain words what is missing and the one step for this installation; the rest folded away.
 * @param {GuestAdminStatus|null} s
 * @param {string} platform installation kind (GET version)
 * @returns {string} HTML
 */
function guestAdminWithoutGatewayHtml(s, platform) {
  const off = !s || !s.enabled;
  const [kind, technical, plain] = GUEST_ADMIN_TURN_ON[/** @type {keyof typeof GUEST_ADMIN_TURN_ON} */ (platform)] || GUEST_ADMIN_TURN_ON.Linux;
  const missing = off ? 'Zuerst schaltest du die Funktion „Gast-Zugang“ in der App ein.' : 'Die Funktion ist an, aber das zweite Programm läuft noch nicht.';
  const buttonEl = off ? '<button type="button" class="btn primary" id="guest-admin-on" data-css="margin-top:8px">Funktion „Gast-Zugang“ einschalten</button>' : '';
  return `<div class="card card-pad" id="guest-admin-without"><b>Gäste kommen über den Gast-Zugang</b>
    <p class="small" data-css="margin:6px 0">Damit Gäste dir Druckwünsche schicken können, brauchst du ein zweites, kleines Programm für den Gast-Zugang.
      Gäste öffnen ihn im Browser. An deine App selbst kommen sie nicht. Ohne dieses Programm kannst du niemanden einladen.</p>
    <p class="small" data-css="margin:6px 0">${missing}</p>${buttonEl}
    <p class="small" id="guest-admin-step" data-css="margin:10px 0 0"><b>${off ? 'Danach' : 'Dein nächster Schritt'} (${kind}):</b> ${plain || technical}</p>
    ${guestAdminTechnicalHtml(kind, off)}</div>`;
}
/** Folded away: technical steps of all installation types, settings the app misses, the way from outside. @param {string} own @param {boolean} off @returns {string} HTML */
function guestAdminTechnicalHtml(own, off) {
  // the own installation first, if the open text above only says it in everyday words
  const all = Object.values(GUEST_ADMIN_TURN_ON), first = all.filter(([kind, , plain]) => kind === own && plain);
  const others = [...first, ...all.filter(([kind]) => kind !== own)].map(([kind, text]) => `<li><b>${kind}:</b> ${text}</li>`).join('');
  const lost = off ? '' : '<p class="small">Die App findet den Gast-Zugang nicht. Es fehlen <code>GATEWAY_URL</code> und <code>GATEWAY_KEY_FILE</code>.</p>';
  return `<details class="small" data-css="margin-top:12px"><summary>Technische Schritte und andere Installationsarten</summary>${lost}
    <ul data-css="padding-left:18px;margin:6px 0">${others}</ul>${GUEST_ADMIN_RANGE_TEXT}</details>`;
}
/**
 * Show the instructions and wire up the button that switches the feature on.
 * @param {GuestAdminStatus|null} s
 * @returns {Promise<void>}
 */
async function guestAdminWithoutGatewayShow(s) {
  const version = await api('GET', 'version').catch(() => null); // without an answer: the Linux step
  const { guests } = await api('GET', 'gateway/guests').catch((e) => { fail(e); return { guests: [] }; });
  view.innerHTML = guestAdminWithoutGatewayHtml(s, version?.platform || 'Linux') + guestAdminStoredHtml(guests);
  guestAdminStoredWire();
  $('#guest-admin-on')?.addEventListener('click', lockedClick(() => guestAdminFeaturesOn(['guest_gateway', 'wishes'], 'Gast-Zugang und Druckwünsche eingeschaltet').catch(fail)));
}
/**
 * Switch on features with their prerequisites, save and redraw the page. The guest gateway brings the print requests with it: without it
 * the operator does not see the requests of their guests (l12d2-1).
 * @param {string[]} keys keys of the features
 * @param {string} text message
 * @returns {Promise<void>}
 */
async function guestAdminFeaturesOn(keys, text) {
  const changes = Object.assign({}, ...keys.map((k) => featWithDependent(k, true)));
  state.settings = await api('PUT', 'settings', { ui: { features: changes } });
  Object.entries(changes).forEach(([k, on]) => featSwitchSet(k, on));
  applyFeatures();
  toast(text);
  await guestAdminPage(null);
}
/** Tabs of the "guests" page: key and label (material advice only with the catalog editor) */
const GUEST_ADMIN_TAB = [['guests', 'Gäste'], ['deadlines', 'Fristen und Löschungen'], ['material', 'Material\u00ADberatung']];
/**
 * "Guests" page (tab chosen via query parameter): tabs at the top, the section below. Admins only. Without a running gateway the instructions for switching it on appear here.
 * @param {URLSearchParams|null} qs t = tab
 * @returns {Promise<void>}
 */
async function guestAdminPage(qs) {
  routerSetTitle('Gäste');
  if (!isAdmin()) { view.innerHTML = '<div class="empty">Die Gäste verwalten nur Admins.</div>'; return; }
  /** @type {GuestAdminStatus|null} */
  let st = null;
  try { st = await api('GET', 'gateway/status'); } catch { /* status not readable: then the gateway counts as not set up */ }
  if (!st || !st.enabled || !st.configured) { await guestAdminWithoutGatewayShow(st); return; }
  const tab = GUEST_ADMIN_TAB.filter(([k]) => k !== 'material' || feat('guest_gateway_catalog'));
  const wish = qs ? legacyValue('pageTab', qs.get('t')) : '';
  const active = tab.some(([k]) => k === wish) ? String(wish) : 'guests';
  view.innerHTML = `<div class="seg block-seg guest-admin-tabs" role="tablist">${tab.map(([k, l]) => `<button type="button" role="tab" data-guest-admin-tabs="${k}"
    class="${k === active ? 'on' : ''}" aria-selected="${k === active}">${l}</button>`).join('')}</div><div id="guest-admin-content" role="tabpanel"></div>`;
  $$('[data-guest-admin-tabs]').forEach((b) => b.addEventListener('click', () => { if (b.dataset.guestAdminTabs !== active) location.hash = `#guests?t=${
    b.dataset.guestAdminTabs}`; }));
  const box = $('#guest-admin-content');
  const area = { guests: guestAdminArea, deadlines: rebuildArea, material: catalogArea }[/** @type {'guests'} */ (active)];
  await area(box);
}
ROUTES.guests = guestAdminPage;
