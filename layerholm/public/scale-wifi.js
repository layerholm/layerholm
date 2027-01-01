'use strict';
/* Layerholm – WLAN of the scale (card on the page "build your own scale"): how to set up or change it, and a QR code that brings a phone
   into the scale's own setup WLAN. The code is made in the browser (/gen/qr.js, the generator of the server): the password is never
   sent, stored or logged. It never asks for the home WLAN: the scale has no camera. */
// Prefix: scaleWifi – global names in this file are called scaleWifi… or SCALE_WIFI_… (tools/global-names.mjs checks this)

/** Name of the setup WLAN in the firmware (scale/firmware/layerholm-scale.yaml) */
const SCALE_WIFI_AP = 'Waage-Einrichtung';
/** Address of the setup page of ESPHome in its own WLAN */
const SCALE_WIFI_PAGE = 'http://192.168.4.1/';
/** The example word of secrets.example.yaml: everyone can read it */
const SCALE_WIFI_EXAMPLE = 'bitte-selbst-ausdenken';
const SCALE_WIFI_SCRIPT = '/gen/qr.js';
const SCALE_WIFI_QUIET = 4;
/** Longest name in bytes and the lengths of a WPA password */
const SCALE_WIFI_NAME_MAX = 32, SCALE_WIFI_PASS_MIN = 8, SCALE_WIFI_PASS_MAX = 63;
/** Characters the format WIFI: needs a backslash for */
const SCALE_WIFI_SPECIAL = /[\\;,:"]/g;

/** Content of a QR code that joins a WLAN (format WIFI:, special characters escaped). @param {string} name @param {string} password @returns {string} */
function scaleWifiPayload(name, password) {
  return `WIFI:T:WPA;S:${name.replace(SCALE_WIFI_SPECIAL, '\\$&')};P:${password.replace(SCALE_WIFI_SPECIAL, '\\$&')};;`;
}

/** Why no code can be made from this input. @param {string} name @param {string} password @returns {string} text, empty if it is fine */
function scaleWifiProblem(name, password) {
  if (!name || new TextEncoder().encode(name).length > SCALE_WIFI_NAME_MAX) return `Der WLAN-Name braucht 1 bis ${SCALE_WIFI_NAME_MAX} Zeichen.`;
  if (password.length < SCALE_WIFI_PASS_MIN || password.length > SCALE_WIFI_PASS_MAX) {
    return `Das Passwort des Waagen-WLANs hat ${SCALE_WIFI_PASS_MIN} bis ${SCALE_WIFI_PASS_MAX} Zeichen.`;
  }
  if (password === SCALE_WIFI_EXAMPLE) return 'Das ist das Beispielwort aus der Vorlage. Jeder kennt es. Denk dir ein eigenes aus und flashe die Waage neu.';
  return '';
}

/** QR code as SVG, black on white in every display style. @param {boolean[][]} matrix @param {string} label @returns {string} */
function scaleWifiSvg(matrix, label) {
  const size = matrix.length + 2 * SCALE_WIFI_QUIET;
  const path = matrix.flatMap((row, y) => row.map((dark, x) => (dark ? `M${x + SCALE_WIFI_QUIET} ${y + SCALE_WIFI_QUIET}h1v1h-1z` : ''))).join('');
  return `<svg class="sw-qr" viewBox="0 0 ${size} ${size}" role="img" aria-label="${esc(label)}" shape-rendering="crispEdges">`
    + `<rect width="${size}" height="${size}" fill="#fff"/><path d="${path}" fill="#000"/></svg>`;
}

/** The two codes with captions: this part is also what gets printed. @param {(text: string) => boolean[][]} make @param {string} name @param {string} payload */
function scaleWifiSheetHtml(make, name, payload) {
  return `<div class="sw-sheet"><b>WLAN der Waage einrichten</b><div class="sw-codes">
    <figure>${scaleWifiSvg(make(payload), `QR-Code für das WLAN ${name}`)}<figcaption>1. Handy verbinden mit „${esc(name)}“</figcaption></figure>
    <figure>${scaleWifiSvg(make(SCALE_WIFI_PAGE), 'QR-Code für die Einrichtungsseite')}<figcaption>2. Öffnet sich nichts: ${SCALE_WIFI_PAGE}</figcaption></figure>
    </div></div>`;
}

/** Read the two fields and show the codes, or say what is wrong. @param {HTMLElement} card @returns {Promise<void>} */
async function scaleWifiShow(card) {
  const name = inputEl('#sw-name').value, password = inputEl('#sw-pass').value;
  const problem = scaleWifiProblem(name, password), out = $('#sw-out', card);
  $('#sw-error', card).textContent = problem;
  out.innerHTML = '';
  if (problem) return;
  try {
    const { qrMatrix } = await import(SCALE_WIFI_SCRIPT);
    out.innerHTML = `${scaleWifiSheetHtml(qrMatrix, name, scaleWifiPayload(name, password))}
      <p class="small warn-txt">Wer Code 1 sieht, kommt ins Waagen-WLAN und kann der Waage dort eine andere Firmware aufspielen. Kleb ihn nur
        dorthin, wo Fremde ihn nicht sehen, zum Beispiel unter die Waage.</p>
      <button type="button" class="btn" id="sw-print">Drucken</button>`;
    $('#sw-print', card).addEventListener('click', () => scaleWifiPrint(card));
  } catch {
    $('#sw-error', card).textContent = 'Der Code ließ sich nicht erzeugen. Name oder Passwort sind zu lang, oder die App ist gerade nicht erreichbar.';
  }
}

/** Print only the two codes (rules in style.css, @media print). @param {HTMLElement} card @returns {void} */
function scaleWifiPrint(card) {
  const sheet = /** @type {HTMLElement} */ ($('.sw-sheet', card).cloneNode(true));
  sheet.classList.add('sw-paper');
  document.body.append(sheet);
  document.body.classList.add('sw-printing');
  window.addEventListener('afterprint', () => { sheet.remove(); document.body.classList.remove('sw-printing'); }, { once: true });
  window.print();
}

/** Steps for a new router or password. @returns {string} HTML */
function scaleWifiStepsHtml() {
  return `<p class="small sk-p">Die Waage bekommt dein WLAN beim Flashen aus <code>secrets.yaml</code>. Findet sie es nicht, öffnet sie nach etwa zwei
      Minuten ihr eigenes WLAN „${SCALE_WIFI_AP}“. Dort trägst du ein neues WLAN ein.</p>
    <h4 class="sk-h">Neuer Router oder neues Passwort</h4>
    <p class="small sk-p">Heißen Netz und Passwort wie vorher, musst du nichts tun.</p>
    <ol class="sk-list"><li>Schalte die Waage ein und warte etwa zwei Minuten.</li>
      <li>Verbinde dein Handy mit „${SCALE_WIFI_AP}“, am schnellsten mit dem QR-Code unten. iPhone: Kamera auf den Code halten und verbinden.
        Android: Kamera oder QR-Scanner nehmen. Das Passwort ist <code>fallback_ap_password</code> aus deiner <code>secrets.yaml</code>.</li>
      <li>Die Einrichtungsseite öffnet sich. Passiert nichts, öffne <code>${SCALE_WIFI_PAGE}</code> im Browser. Hilft das nicht, schalte die mobilen
        Daten kurz aus. Meldet das Handy „kein Internet“, bleib trotzdem verbunden.</li>
      <li>Wähle dein WLAN, trage sein Passwort ein und speichere. Die Waage kann nur WLAN mit 2,4 GHz.</li>
      <li>Trage das neue WLAN auch in <code>secrets.yaml</code> ein. Sonst nimmt die Waage nach dem nächsten Firmware-Update wieder das alte.</li></ol>
    <p class="small sk-p">Hat die App mit dem neuen Router eine andere Adresse bekommen, reicht das nicht: <code>app_url</code> steckt in der Firmware.
      Ändere <code>secrets.yaml</code> und flashe die Waage neu.</p>
    <p class="muted small sk-p">⚠ Diesen Weg hat noch niemand an einer echten Waage erprobt.</p>`;
}

/** Fields for the QR code. Plain text fields on purpose: a password field would invite the browser to fill in the app's own password. @returns {string} */
function scaleWifiFormHtml() {
  return `<h4 class="sk-h">QR-Code für das WLAN der Waage</h4>
    <p class="small sk-p">Der Code bringt dein Handy ins WLAN der Waage. Dein Heim-WLAN steht nicht darin, und du gibst es hier auch nicht ein.
      Der Code entsteht in deinem Browser: Die App sendet und speichert das Passwort nicht.</p>
    <div class="form-grid"><label class="field">Name des Waagen-WLANs
        <input type="text" id="sw-name" value="${SCALE_WIFI_AP}" maxlength="${SCALE_WIFI_NAME_MAX}" autocomplete="off" spellcheck="false"></label>
      <label class="field">Passwort des Waagen-WLANs
        <input type="text" id="sw-pass" maxlength="${SCALE_WIFI_PASS_MAX}" autocomplete="off" autocapitalize="off" spellcheck="false"></label></div>
    <button type="button" class="btn primary" id="sw-make">QR-Code anzeigen</button>
    <div class="small warn-txt" id="sw-error" role="alert"></div><div id="sw-out"></div>`;
}

/** The collapsible card. @param {boolean} open unfolded right away @returns {string} HTML */
function scaleWifiCardHtml(open) {
  return `<details class="card set-grp sk-sec" id="sw-card"${open ? ' open' : ''}><summary><span class="grow">WLAN der Waage einrichten
      <div class="line2">Neuer Router, neues Passwort, QR-Code fürs Handy</div></span><span class="chev">›</span></summary>
    <div class="grp-body">${scaleWifiStepsHtml()}${scaleWifiFormHtml()}</div></details>`;
}

/** Attach the button. A changed field removes the code, which would belong to the old input. @returns {void} */
function scaleWifiWire() {
  const card = $('#sw-card');
  $('#sw-make', card).addEventListener('click', lockedClick(() => scaleWifiShow(card)));
  for (const field of $$('input', card)) field.addEventListener('input', () => { $('#sw-out', card).innerHTML = ''; });
}
