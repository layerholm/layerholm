'use strict';
/* Layerholm – setup wizard (only on a new, empty installation: features, printer, phone, backup, first
   spool) and a shortcut for first-time users (printer → first spool → storage location).
   Depends on – all only at runtime: basics.js (state, api, esc, $, $$), forms.js (formOpenModal, formModal),
   feature-switches.js (featSettingsHtml, featWireSettings), usage-kind.js (usageQuestionHtml, usageQuestionSave),
   settings.js (settingsFindPrinters), backup.js (backupCodeShow), settings-jump.js (jumpTarget), demo.js (demoSeed),
   status.js (statusUpdateSwitch).
   Provides: authMaybeWizard (router.js), authShortcutToPrinter (settings-events.js),
   authShortcutSpoolOpen (stock.js).
   Part of auth-ui.js: names and prefix auth stay (partial file, partial-files list in tools/global-names.mjs). */
// Prefix: auth – global names in this file are named auth… or AUTH_… (tools/global-names.mjs checks this)

// Address without a name (localhost or IP): look up the network address or mDNS name for the phone (step 3)
const AUTH_LOCAL_HOSTS = ['localhost', '127.0.0.1', '[::1]'];
const AUTH_IPV4_HOST = /^\d{1,3}(\.\d{1,3}){3}$/;

/* ---------- Setup wizard (only on a new, empty installation) ---------- */
const AUTH_WIZARD_STEP_COUNT = 5;
/** Backup step with the password button */
const AUTH_WIZARD_STEP_BACKUP = 4;

/** Keys in sessionStorage: the mark that the wizard is due, and where it stands (step and printer choice, never typed passwords) */
const AUTH_WIZARD_MARK = 'setupWizard';
const AUTH_WIZARD_AT = 'setupWizardAt';
/** Remember the place in the wizard so that a reload carries on there. @param {number} stepNo @returns {void} */
function authWizardRemember(stepNo) {
  const at = { step: stepNo, pick: authPick, byHand: authByHand, reach: authReach };
  try { sessionStorage.setItem(AUTH_WIZARD_AT, JSON.stringify(at)); } catch { /* without sessionStorage: step 1 */ }
}
/** The remembered step; restores the printer choice. @returns {number} 1 when nothing is remembered */
function authWizardRecall() {
  try {
    const at = JSON.parse(sessionStorage.getItem(AUTH_WIZARD_AT) || '{}');
    authPick = at.pick || null;
    authByHand = Boolean(at.byHand);
    authReach = at.reach || 'home';
    return at.step >= 1 && at.step <= AUTH_WIZARD_STEP_COUNT ? at.step : 1;
  } catch { return 1; /* unreadable: start at the front */ }
}
/** The wizard is over: no reload brings it back. @returns {void} */
function authWizardForget() {
  try { [AUTH_WIZARD_MARK, AUTH_WIZARD_AT].forEach((key) => sessionStorage.removeItem(key)); } catch { /* without sessionStorage: nothing was kept */ }
  globalThis.dispatchEvent?.(new Event('screenfree')); // a question of a printer may have waited (ams.js)
}

/** Starts the setup wizard after the first account is created (and again after a reload), but only if there are no spools yet. @returns {Promise<void>} */
async function authMaybeWizard() {
  if (sessionStorage.getItem(AUTH_WIZARD_MARK) !== '1') return authWizardBanner();
  // existing data? Then no wizard (existing installation, only an account was created)
  if (state.spools && state.spools.length) return authWizardDone(null, false);
  const spools = (await api('GET', 'spools').catch(() => [])) || []; // spools unreadable: better to show the wizard, it changes nothing by itself
  if (spools.length) return authWizardDone(null, false);
  authWizardStep(authWizardRecall());
}

/**
 * The wizard is over (finished or skipped): store the answer about new versions, then tell the server that it may look.
 * @param {{ checked: boolean }|null} [updateBox] the box of step 5, if it was on screen
 * @param {boolean} [tour=true] offer the guided tour; false = there is data already, nobody set this up just now
 * @returns {Promise<void>}
 */
async function authWizardDone(updateBox, tour = true) {
  authWizardForget(); // first: the sample data reload the app while the request below runs
  authWizardLaterForget();
  if (tour) tourOffer();
  try {
    if (updateBox) await statusUpdateSwitch(updateBox.checked);
    await api('PUT', 'settings', { setup_wizard_done: true });
  } catch (e) { fail(e); } // not saved: the server waits at most 24 hours anyway
}

/* "Later": Escape and going back put the wizard aside. It stays in localStorage and a line at the top brings it back. */
const AUTH_WIZARD_LATER = 'setupWizardLater';
/** Typed passwords of step 4 while the wizard is put aside: in memory only, never stored */
let authTyped = null;
/** The open step (done = left on purpose: continue, skip or search, so closing does not put the wizard aside) @type {{ done: boolean, step: number }} */
let authLeave = { done: false, step: 1 };
/** A field of the open window. @param {string} selector @returns {HTMLInputElement|null} */
const authField = (selector) => /** @type {HTMLInputElement|null} */ (formModal.querySelector(selector));
/** The record of a wizard put aside, or null. @returns {Record<string, any>|null} */
function authWizardLaterRead() {
  let record = null;
  try { record = JSON.parse(localStorage.getItem(AUTH_WIZARD_LATER) || 'null'); } catch { /* unreadable: as if nothing was put aside */ }
  return record;
}
/** Drop the record and its line. @returns {void} */
function authWizardLaterForget() {
  authTyped = null;
  try { localStorage.removeItem(AUTH_WIZARD_LATER); } catch { /* without localStorage: nothing was kept */ }
  authWizardBanner();
}
/** Keep what was chosen and typed, then show the way back. @param {number} stepNo open step @returns {void} */
function authWizardLater(stepNo) {
  const [pw1, pw2, understood] = [authField('input[name="pw1"]'), authField('input[name="pw2"]'), authField('input[name="understood"]')];
  if (pw1) authTyped = { pw1: pw1.value, pw2: pw2.value, understood: understood.checked };
  const record = { step: stepNo, pick: authPick, byHand: authByHand, reach: authReach, address: authField('#wz-gateway-address')?.value,
    update: authField('input[name="update_check"]')?.checked };
  try { localStorage.setItem(AUTH_WIZARD_LATER, JSON.stringify(record)); } catch { /* without localStorage: no line at the top */ }
  authWizardForget();
  authWizardBanner();
}
/** The line at the top while the setup is put aside (admins only). @returns {void} */
function authWizardBanner() {
  const box = $('#setup-banner');
  if (!box) return;
  box.hidden = !authWizardLaterRead() || !isAdmin();
  box.innerHTML = box.hidden ? '' : `<div class="card card-pad" role="status"><b>Die Einrichtung ist noch offen.</b><div class="btn-row" data-css="margin-top:8px">
    <button type="button" class="btn primary sm" id="setup-resume">Assistent fortsetzen</button>
    <button type="button" class="btn sm" id="setup-dismiss">Nicht mehr zeigen</button></div></div>`;
  $('#setup-resume', box)?.addEventListener('click', lockedClick(async () => authWizardResume()));
  $('#setup-dismiss', box)?.addEventListener('click', lockedClick(() => authWizardDone().then(tourAsk)));
}
/** Open the step again that was put aside, with what was typed there. @returns {void} */
function authWizardResume() {
  const record = authWizardLaterRead();
  if (!record) return;
  try {
    sessionStorage.setItem(AUTH_WIZARD_MARK, '1');
    sessionStorage.setItem(AUTH_WIZARD_AT, JSON.stringify(record));
  } catch { /* without sessionStorage: step 1 */ }
  try { localStorage.removeItem(AUTH_WIZARD_LATER); } catch { /* nothing kept */ }
  authWizardBanner();
  authWizardStep(authWizardRecall());
  authWizardRestore(record);
}
/** Put the typed values back into the reopened step. @param {Record<string, any>} record @returns {void} */
function authWizardRestore(record) {
  const address = authField('#wz-gateway-address'), update = authField('input[name="update_check"]');
  if (address && record.address !== undefined) address.value = record.address;
  if (update && record.update !== undefined) update.checked = record.update;
  if (!authTyped || !authField('input[name="pw1"]')) return;
  authField('input[name="pw1"]').value = authTyped.pw1;
  authField('input[name="pw2"]').value = authTyped.pw2;
  authField('input[name="understood"]').checked = authTyped.understood;
  authField('input[name="pw1"]').dispatchEvent(new Event('input'));
}

/** The cancel button and ✕ end the wizard. Every other way of closing it (Escape, back) means "later". @returns {void} */
function authWizardWireSkip() {
  if (!formModal) return;
  formEl('form', formModal).dataset.ownClose = '1'; // Escape means "later": nothing typed is lost
  /** Skipped: a box already unticked on screen still counts. */
  const skip = () => { authLeave.done = true; void authWizardDone(authField('input[name="update_check"]')).then(tourAsk); };
  $$('[data-close]', formModal).forEach((b) => b.addEventListener('click', skip));
  const leave = authLeave;
  formAfterClose(() => { if (!leave.done) authWizardLater(leave.step); });
}

// Setup wizard on the very first start: features, printer (with network search), phone (QR code), backup, first spools
let authPick = null; // printer found on the network – entered at the end in settings › printer
let authByHand = false; // manual entry chosen (search finds nothing: guest network, router isolation) – L7b-02
let authReach = 'home'; // step 1: who reaches the guest gateway ('home' or 'outside'), saved like on the guests page (PUT gateway/access)

/**
 * Content of all steps (number → title, body, button); the parts follow directly below in flow order.
 * @param {string} phoneUrl address the phone should open
 * @returns {Object<number, { title: string, body: string, next: string }>}
 */
function authWizardStepsTable(phoneUrl) {
  return { ...authWizardStepsSetup(), ...authWizardStepsPhone(phoneUrl), ...authWizardStepsFinish() };
}
/**
 * Block under the question whether you also print for others: guests come in through the guest gate. It appears as soon as the friends-and-acquaintances or the selling option
 * is chosen, asks home network only or also from outside, and then the guest gate address (optional; without it there would later be only half an invitation link).
 * @returns {string} HTML
 */
function authWizardGatewayHtml() {
  return `<div class="card card-pad" id="wz-gateway" hidden data-css="margin-top:10px"><b>Gäste kommen über den Gast-Zugang</b>
    <p class="muted small" data-css="margin:4px 0 8px">Der Gast-Zugang läuft als eigenes kleines Programm. Gäste lädst du danach auf der Seite <b>Gäste</b> ein (Mehr › Gäste).
      Lege fest, wer sie erreicht.</p>
    <label class="check"><input type="radio" name="wz-gateway-reach" value="home" checked> Nur im Heimnetz (Gäste im eigenen WLAN)</label>
    <label class="check"><input type="radio" name="wz-gateway-reach" value="outside"> Auch von außen, mit Zwei-Faktor (dafür brauchst du einen HTTPS-Proxy)</label>
    <p class="muted small" id="wz-gateway-hint" data-css="margin:6px 0 8px"></p>
    <div class="notice small" id="wz-gateway-missing" hidden data-css="margin:0 0 8px"><div>Noch fehlt das Programm für den Gast-Zugang. Ohne es kommt niemand herein.
      Die Seite <b>Gäste</b> zeigt dir, wie du es einschaltest.<br>
      <button type="button" class="btn sm" id="wz-gateway-go" data-css="margin-top:6px">Zur Seite „Gäste“</button></div></div>
    <label class="field">Adresse des Gast-Zugangs für Gäste (freiwillig)<input type="url" id="wz-gateway-address" maxlength="200" placeholder="http://layerholm.local:3100"
      autocomplete="off"><small class="muted">Die Adresse, unter der deine Gäste den Gast-Zugang im Browser öffnen: mit http:// oder https:// davor, ohne Pfad.
      Die App prüft sie hier nicht; ob der Gast-Zugang erreichbar ist, siehst du später auf der Seite „Gäste“.</small></label></div>`;
}
/** Shows the gate block only for a choice other than the only-for-me option. @returns {void} */
function authWizardGatewayShow() {
  const block = $('#wz-gateway');
  const radio = /** @type {HTMLInputElement|null} */ ($('input[name="wz-usage_type"]:checked'));
  if (block) block.hidden = !radio || radio.value === 'personal';
  authWizardGatewayRange();
}
/** Kind of installation whose gateway cannot tell the home network ('' = it can): Docker and add-on, unless the gateway says otherwise (set in step 1) */
let authNoHome = '';
/** No gateway is set up yet: asked in step 1, the block then says so and leads to the guests page */
let authGatewayMissing = false;
/** What the hint under the gateway question says for these */
const AUTH_NO_HOME_HINT = {
  Docker: 'Unter Docker erkennt der Gast-Zugang das Heimnetz nicht. Gäste kommen erst herein, wenn du HTTPS '
    + 'einrichtest und auf der Seite „Gäste“ den Zugang von außen einschaltest.',
  'Home Assistant': 'Im Home-Assistant-Add-on erkennt der Gast-Zugang das Heimnetz nicht. Gäste kommen erst herein, wenn du einen HTTPS-Proxy beim Add-on unter '
    + '„guest_proxy“ einträgst und auf der Seite „Gäste“ den Zugang von außen einschaltest.',
};
/** Ask what kind of installation this is, and the gateway if it is already connected. @returns {Promise<void>} */
async function authWizardHomeLook() {
  /** Without an answer there is no hint; the guests page says it later. @param {string} path @returns {Promise<any>} */
  const ask = (path) => api('GET', path).catch(() => null /* no answer: no hint */);
  const [version, gateway] = await Promise.all([ask('version'), ask('gateway/status')]);
  const kind = Object.keys(AUTH_NO_HOME_HINT).find((k) => k === version?.platform) || '';
  authNoHome = gateway?.home_network_unknown === false ? '' : kind || (gateway?.home_network_unknown ? 'Docker' : '');
  authGatewayMissing = !gateway?.configured;
  authWizardGatewayRange();
}
/** Adapts hint and example address to the choice of home network only or also from outside. @returns {void} */
function authWizardGatewayRange() {
  const outer = /** @type {HTMLInputElement|null} */ ($('input[name="wz-gateway-reach"]:checked'))?.value === 'outside';
  const hint = $('#wz-gateway-hint');
  if (hint) {
    hint.textContent = outer
      ? 'Von außen erreichen Gäste den Gast-Zugang nur über HTTPS. Dafür setzt du einen Proxy davor (Anleitung gateway/HTTPS-GUIDE.md). Am Router gibst du nur Port 443 frei.'
      : 'Du kannst den Gast-Zugang auch nur intern betreiben. Du brauchst dann keinen Proxy und keine Freigabe im Router.';
    if (authNoHome) hint.textContent = AUTH_NO_HOME_HINT[authNoHome];
  }
  const inputEl = /** @type {HTMLInputElement|null} */ ($('#wz-gateway-address'));
  if (inputEl) inputEl.placeholder = outer || authNoHome ? 'https://gast.example.de' : 'http://layerholm.local:3100';
  const missing = $('#wz-gateway-missing');
  if (missing) missing.hidden = !outer || !authGatewayMissing;
}
/**
 * Step 1: save the entered gate address (the app validates the format). Empty, block hidden or left as shown = do nothing.
 * @returns {Promise<boolean>} false = address rejected, window stays open
 */
async function authWizardGatewaySave() {
  const inputEl = /** @type {HTMLInputElement|null} */ ($('#wz-gateway-address'));
  const block = $('#wz-gateway');
  const address = inputEl ? inputEl.value.trim() : '';
  if (!address || !block || block.hidden || address === inputEl.defaultValue) return true;
  try { state.settings = await api('PUT', 'settings', { gateway_guest_address: address }); return true; } catch (e) { fail(e); return false; }
}
/** The stored access of the guest gateway as a choice of the wizard ('' = never chosen). @returns {''|'home'|'outside'} */
function authStoredReach() {
  const value = String(state.settings?.gateway_external ?? '');
  if (value === '') return '';
  return value === '1' ? 'outside' : 'home';
}
/** What the wizard asks before it lets guests in from the internet */
const AUTH_OUTSIDE_QUESTION = 'Gäste kommen dann auch aus dem Internet herein, mit Zwei-Faktor (Passwort und Code aus einer Authenticator-App). '
  + 'Dafür braucht der Gast-Zugang einen HTTPS-Proxy. Willst du das?';
/**
 * Step 1: store who reaches the gateway, the same setting the guests page shows. Opening it to the internet asks first;
 * a choice that is stored already stays, so a stricter or looser password rule set there is not changed.
 * @returns {Promise<boolean>} false = the question was answered with no or saving failed, the window stays open
 */
async function authWizardReachSave() {
  const block = $('#wz-gateway');
  if (!block || block.hidden || !feat('guest_gateway') || authReach === authStoredReach()) return true;
  const outer = authReach === 'outside';
  if (outer && !confirm(AUTH_OUTSIDE_QUESTION)) return authWizardReachHome();
  try {
    await api('PUT', 'gateway/access', { choice: outer ? 'two_factor' : 'off', confirmed: true });
    state.settings = { ...state.settings, gateway_external: outer ? '1' : '0' };
    return true;
  } catch (e) { fail(e); return false; }
}
/** The answer was no: back to the home network only, the window stays open. @returns {false} */
function authWizardReachHome() {
  authReach = 'home';
  const radio = authField('input[name="wz-gateway-reach"][value="home"]');
  if (radio) radio.checked = true;
  authWizardRemember(1);
  authWizardGatewayRange();
  return false;
}
/** Save step 1 and open the guests page; the wizard waits behind its line at the top. @returns {Promise<void>} */
async function authWizardToGuests() {
  if (!(await authWizardGatewaySave())) return;
  await authWizardKeepUsage();
  if (!(await authWizardReachSave())) return;
  formModal.close();
  location.hash = '#guests';
}
/** Steps 1 and 2 of the wizard: choose features, connect the printer. @returns {Object<number, {title: string, body: string, next: string}>} */
function authWizardStepsSetup() {
  return {
    1: { title: 'Was möchtest du nutzen?',
      body: `${usageQuestionHtml()}${authWizardGatewayHtml()}<details data-css="margin-top:10px"><summary class="small"><b>Einzelne Funktionen wählen</b> (optional)</summary>
        <p class="muted small">Layerholm blendet aus, was du nicht brauchst. Du änderst das später unter Einstellungen › Funktionen.</p>
        <div id="wz-feat">${featSettingsHtml()}</div></details>`, next: 'Weiter' },
    2: { title: 'Drucker verbinden',
      body: `<p data-css="margin-top:0">Layerholm sucht deinen Drucker im Heimnetz:
        <b>Bambu Lab</b>, <b>Klipper</b> (Mainsail/Fluidd), <b>OctoPrint</b> und <b>Prusa</b> (PrusaLink). Danach trägst du Zugangscode, API-Key oder
        Passwort ein.</p>
        <p class="small muted">Klipper, OctoPrint, PrusaLink und alle Bambu-Modelle außer dem H2C: ⚠ ${TERMS_UNCHECKED}</p>
        <button type="button" class="btn primary block" id="wz-find">${iconHtml('radar')} Drucker im Netz suchen</button>
        <button type="button" class="btn block" id="wz-hand" data-css="margin-top:8px">${iconHtml('pencil')} Von Hand eintragen (Adresse und Code)</button>
        <div id="wz-found" class="small" data-css="margin-top:8px"></div>
        <p class="muted small">Ohne Drucker arbeitet die App als Filamentlager. Den Drucker trägst du später in den Einstellungen ein.</p>`,
          next: 'Weiter' },
  };
}
/**
 * Step 3 of the wizard: get Layerholm onto the phone via QR code.
 * @param {string} phoneUrl address the phone should open
 * @returns {Object<number, {title: string, body: string, next: string}>}
 */
function authWizardStepsPhone(phoneUrl) {
  return {
    3: { title: 'Aufs Handy holen', body: `<p class="wz-phone" data-css="margin-top:0">Scanne den Code mit der Handy-Kamera, dann öffnet sich Layerholm auf dem Handy:</p>
        <div data-css="text-align:center"><img id="wz-qr" src="/api/ui/qr?text=${encodeURIComponent(
          phoneUrl)}" alt="QR-Code" width="200" height="200" data-css="border-radius:8px;background:#fff;padding:6px"></div>
        <p class="small" data-css="text-align:center;margin:6px 0"><b id="wz-url">${esc(phoneUrl)}</b><span id="wz-local"></span></p>
        <p class="muted small wz-phone">Wähle danach im Browser-Menü
          <b>„Zum Startbildschirm“</b> (iPhone: Teilen-Knopf) oder <b>„App installieren“</b> (Android). Dann sieht Layerholm
          aus wie eine App. Das Handy muss im selben WLAN sein. Beginnt die Adresse mit „http“ statt „https“, legt das Handy nur ein Lesezeichen an.
          Als eigene App mit Offline-Lesen geht es erst mit HTTPS.</p>`, next: 'Weiter' },
  };
}
/**
 * Question about the search for new versions (step 5): ticked unless it was switched off before.
 * @returns {string} HTML
 */
const authWizardUpdateCard = () => `<div class="card card-pad" data-css="margin-top:10px"><b>Neue Versionen</b>
  <p class="muted small" data-css="margin:4px 0 8px">Layerholm schaut zweimal am Tag bei GitHub nach. GitHub sieht dabei nur deine Internet-Adresse
  und dass Layerholm fragt. Layerholm installiert nichts von selbst.</p>
  <label class="check"><input type="checkbox" name="update_check"${feat('update_check') ? ' checked' : ''}> Nach neuen Versionen suchen</label></div>`;

/** Step 4: short enough for a phone, the details of the nightly backup are folded. @returns {string} HTML */
const authWizardBackupHtml = () => `<div class="wz-backup"><p data-css="margin-top:0">Layerholm sichert <b>jede Nacht</b> von selbst.</p>
  <div class="card card-pad"><b>Sicherungen verschlüsseln</b>
    <p class="muted small" data-css="margin:4px 0 8px">Mindestens 10 Zeichen.
      <b>Später entscheiden:</b> Lass beide Felder leer.
      <b>Assistent beenden</b> speichert kein Passwort und lässt die übrigen Schritte aus.</p>
    <label class="field">Passwort<input type="password" name="pw1" autocomplete="new-password"></label>
    <label class="field">Passwort noch einmal<input type="password" name="pw2" autocomplete="new-password"></label>
    <label class="check"><input type="checkbox" name="understood"> Ich habe verstanden: Passwort und Wiederherstellungscode weg = Sicherung weg.</label></div>
  ${foldHowtoHtml(`Verschlüsseln lohnt sich für NAS oder Cloud. Danach druckst du den Wiederherstellungscode aus. Die Sicherungen bleiben gestaffelt
    erhalten (7 Tage, 4 Wochen, 12 Monate). Die Kopie auf dein NAS oder einen anderen PC richtest du später ein:
    <b>Einstellungen › Datensicherung &amp; Export</b>.`, 'Mehr dazu und zur Kopie aufs NAS')}</div>`;

/** Steps 4 and 5 of the wizard: backup, first spools (or sample data). @returns {Object<number, {title: string, body: string, next: string}>} */
function authWizardStepsFinish() {
  return {
    4: { title: 'Sicherung', body: authWizardBackupHtml(), next: 'Später entscheiden' },
    5: { title: 'Erste Rolle',
      body: `<p data-css="margin-top:0">Gleich geht es weiter: ${authPick || authByHand ? 'erst deinen <b>Drucker</b> eintragen, dann ' : ''}deine <b>erste Rolle</b> anlegen.
        Den <b>Lagerort</b> legst du dabei mit an. Viele Rollen auf einmal (z. B. eine Bestellung) später über <b>Einkauf › Ware einbuchen</b>.</p>
        <div class="card card-pad" data-css="margin-top:10px"><b>Beispieldaten zum Ausprobieren</b><p class="muted small" data-css="margin:4px 0 8px">Die App legt
          erfundene Daten an,
          passend zu deiner
          Nutzungsart. Die Beispieldrucker starten nichts. Unter <i>Einstellungen › Datensicherung &amp; Export › Beispieldaten</i> entfernst du alles mit
          einem Klick wieder. Deine eigenen Einträge bleiben.</p>
        <button type="button" class="btn block" id="wz-demo">${iconHtml('flask')} Beispieldaten laden</button></div>${authWizardUpdateCard()}`, next: 'Los geht’s' },
  };
}

/**
 * Step 4: check the password and enable encryption; then show the recovery code. Empty fields = decide later (state stays open).
 * @param {HTMLFormElement} form step 4
 * @returns {Promise<boolean>} false = input incomplete, window stays open
 */
async function authWizardEncrypt(form) {
  /** @param {string} n @returns {HTMLInputElement} */
  const inputEl = (n) => /** @type {HTMLInputElement} */ (form.elements.namedItem(n));
  const pw = inputEl('pw1').value;
  if (!pw && !inputEl('pw2').value) return true;
  if (pw !== inputEl('pw2').value) { toast('Die beiden Passwörter sind nicht gleich'); return false; }
  if (!inputEl('understood').checked) { toast('Bestätige: Passwort und Wiederherstellungscode weg = Sicherung weg'); return false; }
  const answer = await api('POST', 'backup-plan/encryption-setup', { password: pw, confirmed: true });
  authWizardRemember(AUTH_WIZARD_STEP_BACKUP + 1); // done: a reload must not ask for the password again
  if (answer && answer.code) await backupCodeShow(answer.code);
  toast('Verschlüsselung eingeschaltet');
  return true;
}

/**
 * Step 4: the button says what it does – decide later for empty fields, encrypt and continue once a password is entered (l2d2-14).
 * @returns {void}
 */
function authWizardWireEncryptButton() {
  const buttonEl = /** @type {HTMLButtonElement|null} */ (formModal.querySelector('button[type=submit]'));
  const fields = /** @type {HTMLInputElement[]} */ ([...formModal.querySelectorAll('input[name="pw1"], input[name="pw2"]')]);
  if (!buttonEl || !fields.length) return;
  /** Button text according to the content of the fields. */
  function update() { buttonEl.textContent = fields.some((f) => f.value) ? 'Verschlüsseln und weiter' : 'Später entscheiden'; }
  fields.forEach((f) => f.addEventListener('input', update));
  update();
}

/** Remember the found printer for settings › printer (the page reads pfPick on opening) @returns {void} */
function authWizardRememberPrinter() {
  if (!authPick && !authByHand) return;
  try { sessionStorage.setItem('pfPick', JSON.stringify(authPick || { manual: true })); } catch { /* without sessionStorage: just enter the printer by hand */ }
}

/**
 * Next step; after the last one to the printer entry or to goods receipt.
 * @param {number} stepNo step just completed
 * @returns {void}
 */
function authWizardNext(stepNo) {
  if (stepNo < AUTH_WIZARD_STEP_COUNT) { setTimeout(() => authWizardStep(stepNo + 1), 0); return; }
  // Shortcut (audit run 6, Lb6-0/Lb6-5, decision 9): enter the found printer right away, then the first spool with storage location –
  // without a found printer straight to the first spool (formerly: goods receipt with shop, shipping, order number)
  if (authPick || authByHand) {
    authWizardRememberPrinter();
    authShortcutSet('printer');
    location.hash = jumpTarget('printer'); // group „Drucker“ expanded right away (settings-jump.js)
  } else authShortcutToStock();
}

// ---------- Shortcut for first-time users: printer → first spool → location (step in sessionStorage, valid in this tab only) ----------
const AUTH_SHORTCUT_KEY = 'shortcut';
/** Remember the next step of the shortcut ('' = done). @param {''|'printer'|'role'} stage @returns {void} */
function authShortcutSet(stage) {
  try {
    if (stage) sessionStorage.setItem(AUTH_SHORTCUT_KEY, stage); else sessionStorage.removeItem(AUTH_SHORTCUT_KEY);
  } catch { /* without sessionStorage: no shortcut */ }
}
/** Current step of the shortcut. @returns {string} */
function authShortcutStep() {
  try { return sessionStorage.getItem(AUTH_SHORTCUT_KEY) || ''; } catch { return ''; }
}
/**
 * After saving the printer (settings): a continue-to-first-spool card with a button to the first spool.
 * @param {HTMLFormElement} form printer card
 * @returns {void}
 */
function authShortcutToPrinter(form) {
  if (authShortcutStep() !== 'printer' || form.querySelector('.shortcut')) return;
  // right above the save-and-connect button: under the row stand six more buttons on a phone, at the very bottom nobody would see it
  const row = form.querySelector('button[type=submit]')?.closest('.btn-row');
  (row || form).insertAdjacentHTML(row ? 'beforebegin' : 'beforeend', `<div class="card card-pad shortcut" role="status"><b>✓ Drucker gespeichert.</b>
    Weiter geht es mit deiner ersten Rolle. Den Lagerort legst du dabei mit an.<div class="btn-row" data-css="margin-top:8px">
    <button type="button" class="btn primary" data-shortcut="role">Erste Rolle anlegen →</button></div></div>`);
  const card = form.querySelector('.shortcut');
  card?.scrollIntoView({ block: 'center', behavior: 'smooth' });
  card?.querySelector('[data-shortcut="role"]')?.addEventListener('click', authShortcutToStock);
}
/** Next stop: the first spool. The stock page draws the card, also when it is open already. @returns {void} */
function authShortcutToStock() {
  authShortcutSet('role');
  if (location.hash === '#stock') route();
  else location.hash = '#stock';
}
/** On the stock page: in the shortcut open the new-spool window once, with a hint pointing to the new-storage-location button. @returns {void} */
function authShortcutSpoolOpen() {
  if (authShortcutStep() !== 'role') return;
  authShortcutSet('');
  const buttonEl = /** @type {HTMLButtonElement|null} */ ($('#add-single'));
  if (!buttonEl) return;
  // first a card with the route, then the form on button press – not the full spool form out of the blue (audit run 11)
  view.insertAdjacentHTML('afterbegin', `<div class="card card-pad shortcut" role="status"><b>Fast geschafft: deine erste Rolle.</b>
    Im Formular legst du beim <b>Lagerort</b> mit „+ Neuer Lagerort …“ deinen eigenen an (z. B. „Regal Keller“).
    <div class="btn-row" data-css="margin-top:8px"><button type="button" class="btn primary" id="shortcut-role">Erste Rolle anlegen</button>
    <button type="button" class="btn" id="shortcut-later">Später</button></div></div>`);
  // The card already leads to the first spool: the same route in the empty stock is not shown twice below meanwhile (l12-13)
  const duplicate = /** @type {HTMLElement|null} */ ($('#stock-first-block'));
  if (duplicate) duplicate.hidden = true;
  $('#shortcut-role')?.addEventListener('click', () => {
    if (duplicate) duplicate.hidden = false;
    $('#shortcut-role')?.closest('.shortcut')?.remove();
    buttonEl.click();
    $('#modal .m-body')?.insertAdjacentHTML('afterbegin', `<p class="card card-pad shortcut" role="status"><b>Fast geschafft:</b> deine erste Rolle eintragen. Beim <b>Lagerort</b>
      legst du mit „+ Neuer Lagerort …“ deinen eigenen an (z. B. „Regal Keller“).</p>`);
  });
  $('#shortcut-later')?.addEventListener('click', () => {
    if (duplicate) duplicate.hidden = false;
    $('#shortcut-later')?.closest('.shortcut')?.remove();
  });
}

/** Shows the already found printer in step 2. @returns {void} */
function authWizardShowFoundPrinter() {
  const box = $('#wz-found');
  const without = ' <button type="button" class="linkbtn" id="wz-without">Doch ohne Drucker weitermachen</button>';
  if (box && authByHand && !authPick) box.innerHTML = `✓ Gemerkt. Tipp auf <b>Weiter</b>: Nach dem letzten Schritt öffnet sich die Druckerkarte für Adresse und Code.${without}`;
  if (!box || !authPick) { authWizardWireWithoutPrinter(); return; }
  const credentials = (authPick.iface || 'bambu') === 'bambu' ? 'den Zugangscode' : 'die Zugangsdaten';
  box.innerHTML = `✓ <b>${esc(authPick.name || 'Drucker')}</b> (${esc(authPick.ip)}). Layerholm trägt ihn am Ende ein, du gibst dann ${credentials} ein.${without}`
    + helpAccessCodeHtml(authPick.iface || 'bambu');
  authWizardWireWithoutPrinter();
}
/** Continue-without-printer button (step 2): forgets the selection and manual entry, the wizard continues without a printer card (l2d2-15). @returns {void} */
function authWizardWireWithoutPrinter() {
  $('#wz-without')?.addEventListener('click', () => {
    authPick = null; authByHand = false;
    authWizardRemember(2);
    const box = $('#wz-found');
    if (box) box.innerHTML = '✓ Weiter ohne Drucker. Du trägst ihn später in den Einstellungen beim Drucker ein.';
  });
}

/** The search opens its own window; afterwards the flow continues here at step 2 @returns {void} */
function authWizardSearchPrinters() {
  authLeave.done = true; // the search window takes its place
  formModal.close();
  settingsFindPrinters((printer) => {
    authPick = printer;
    setTimeout(() => authWizardStep(2), 0);
  });
  // search closed without a selection: reopen step 2 unless another window is open
  /** Printer search closed without a selection: show step 2 again. */
  const reopenAfterClose = () => {
    if (authPick) return;
    setTimeout(() => { if (!$('#modal[open]')) authWizardStep(2); }, 0);
  };
  formAfterClose(reopenAfterClose);
}

/** Wires the printer search to step 2. @returns {void} */
function authWizardWirePrinterSearch() {
  authWizardShowFoundPrinter();
  $('#wz-find').addEventListener('click', authWizardSearchPrinters);
  $('#wz-hand').addEventListener('click', () => {
    authByHand = true; authWizardRemember(2); authWizardShowFoundPrinter();
    /** @type {HTMLElement|null} */ ($('#modal form [type="submit"]'))?.focus(); // nothing else happens here: lead to the way on
  });
}

/** Wires the start-with-sample-data button in step 5. @returns {void} */
function authWizardWireDemo() {
  $('#wz-demo')?.addEventListener('click', lockedClick((e) => {
    const button = /** @type {HTMLButtonElement} */ (e.target);
    // remember the found printer anyway, then load sample data (reloads the app)
    authWizardRememberPrinter();
    authLeave.done = true;
    authWizardDone(/** @type {HTMLInputElement|null} */ (formModal.querySelector('input[name="update_check"]'))); // runs beside the seeding, the reload comes later
    return demoSeed(button);
  }));
}

/**
 * Sets the QR code and the displayed address for the phone.
 * @param {string} url address the phone should open
 * @returns {void}
 */
function authWizardShowPhoneUrl(url) {
  const qrImage = /** @type {HTMLImageElement} */ ($('#wz-qr'));
  const urlLabel = $('#wz-url');
  if (qrImage) qrImage.src = `/api/ui/qr?text=${encodeURIComponent(url)}`;
  if (urlLabel) urlLabel.textContent = url;
}

/**
 * Replaces localhost with the network address and adds the mDNS name.
 * @param {{ ips?: string[], host?: string, only_this_pc?: boolean }} addresses response of GET ui/addresses
 * @param {boolean} isLocalhost app is currently running on localhost
 * @returns {void}
 */
function authWizardApplyAddresses(addresses, isLocalhost) {
  const port = location.port ? `:${location.port}` : '';
  if (addresses.only_this_pc) return authWizardNoPhone();
  // opened on the same PC as localhost: use this PC's network address for the phone
  if (isLocalhost && addresses.ips && addresses.ips.length) {
    const host = String(addresses.ips[0]).replace(/^https?:\/\//, '').replace(/:\d+$/, '');
    authWizardShowPhoneUrl(`${location.protocol}//${host}${port}`);
  }
  // add the name for the home network (mDNS), except on Windows/as localhost – the network usually does not know it there
  const localNameBox = $('#wz-local');
  if (localNameBox && addresses.host && !isLocalhost) localNameBox.innerHTML = `<br><span class="muted">oder</span> <b>http://${esc(addresses.host)}.local${esc(port)}</b>`;
}

/** The app listens on this PC only: no code and no address a phone could not open @returns {void} */
function authWizardNoPhone() {
  for (const el of [$('#wz-qr'), ...$$('.wz-phone')]) if (el) el.hidden = true;
  const label = $('#wz-url');
  if (label) label.style.fontWeight = 'normal'; // a sentence now, not an address
  if (label?.parentElement) label.parentElement.style.textAlign = 'left'; // no code above it to be centred under
  if (label) label.textContent = 'Layerholm ist gerade nur auf diesem PC erreichbar. Fürs Handy unter Einstellungen › Konto & Benutzer › Erreichbar '
    + '„Im Heimnetz“ wählen und Layerholm neu starten.';
}

/** Only needed for localhost or an IP address – under a name the phone can open the address directly @returns {void} */
function authWizardFillPhoneAddress() {
  const isLocalhost = AUTH_LOCAL_HOSTS.includes(location.hostname);
  if (!isLocalhost && !AUTH_IPV4_HOST.test(location.hostname)) return;
  api('GET', 'ui/addresses')
    .then((addresses) => authWizardApplyAddresses(addresses, isLocalhost))
    .catch(() => { /* without an address list the current address stays in the QR code – often works anyway */ });
}

/**
 * Step 1: save the only-for-me choice right away (sets the switch defaults), any other choice immediately; then
 * redraw the feature list – so the usage kind does not overwrite individual switches chosen afterwards.
 * @returns {Promise<void>}
 */
async function authWizardWireUsage() {
  /** Redraw and wire up the feature list in the wizard. */
  const fresh = () => { const box = $('#wz-feat'); if (box) { box.innerHTML = featSettingsHtml(); featWireSettings(box); } };
  featWireSettings($('#wz-feat'));
  $$('input[name="wz-gateway-reach"]').forEach((radio) => radio.addEventListener('change', () => {
    authReach = /** @type {HTMLInputElement} */ (radio).value;
    authWizardRemember(1);
    authWizardGatewayRange();
  }));
  authWizardShowStored();
  $('#wz-gateway-go')?.addEventListener('click', lockedClick(authWizardToGuests));
  /** After the answer the gate block follows the radio, which a canceled question puts back. */
  const chosen = async () => { authWizardGatewayShow(); await usageQuestionSave(); authWizardGatewayShow(); fresh(); };
  $$('input[name="wz-usage_type"]').forEach((radio) => radio.addEventListener('change', chosen));
  authWizardGatewayShow(); // nothing is saved on opening: only a tap or "continue" stores an answer
  await authWizardHomeLook();
}
/** Step 1 after a reload: the stored gateway address and the chosen reach. @returns {void} */
function authWizardShowStored() {
  const address = authField('#wz-gateway-address');
  if (address) address.defaultValue = state.settings?.gateway_guest_address || '';
  authReach = authStoredReach() || authReach;
  const reach = authField(`input[name="wz-gateway-reach"][value="${authReach}"]`);
  if (reach) reach.checked = true;
}
/** "Continue" at step 1 without a tap on the question: the answer on screen counts. Switches set below it stay. @returns {Promise<void>} */
async function authWizardKeepUsage() {
  if (state.settings?.usage_type) return;
  const own = Object.fromEntries(featDeviations().map((k) => [k, feat(k)]));
  await usageQuestionSave();
  if (!Object.keys(own).length) return;
  try { state.settings = await api('PUT', 'settings', { ui: { features: own } }); applyFeatures(); } catch (e) { fail(e); }
}

/**
 * Show one step of the setup wizard.
 * @param {number} stepNo 1 … AUTH_WIZARD_STEP_COUNT
 * @returns {void}
 */
function authWizardStep(stepNo) {
  // Address for the phone: the one the app is currently open under – for an IP additionally the name <hostname>.local
  const step = authWizardStepsTable(location.origin)[stepNo];
  authWizardRemember(stepNo);
  const leave = /** @type {{ done: boolean, step: number }} */ (authLeave = { done: false, step: stepNo });
  formOpenModal({
    title: `${step.title} (${stepNo}/${AUTH_WIZARD_STEP_COUNT})`, body: step.body, submitLabel: step.next, cancelLabel: 'Assistent beenden',
    /** Continue; in step 4 process the password first. @param {any} _d @param {HTMLFormElement} form @returns {Promise<boolean>} false = window stays open */
    async onSubmit(_d, form) {
      if (stepNo === 1 && !(await authWizardGatewaySave())) return false;
      if (stepNo === 1 && !(await authWizardKeepUsage().then(authWizardReachSave))) return false;
      if (stepNo === 4 && !(await authWizardEncrypt(form))) return false;
      if (stepNo === AUTH_WIZARD_STEP_COUNT) await authWizardDone(form.update_check);
      leave.done = true;
      authWizardNext(stepNo);
      return true;
    },
  });
  authWizardWireSkip();
  if (stepNo === 1) authWizardWireUsage();
  if (stepNo === AUTH_WIZARD_STEP_BACKUP) authWizardWireEncryptButton();
  if (stepNo === 5) authWizardWireDemo();
  if (stepNo === 2) authWizardWirePrinterSearch();
  if (stepNo === 3) authWizardFillPhoneAddress();
}
