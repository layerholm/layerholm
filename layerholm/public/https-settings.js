/* HTTPS section of the account settings (admin, only on Windows without a container): own HTTPS with the user's certificate, beside the reach setting.
   The app keeps the PATHS of the two PEM files on the PC it runs on; nothing is uploaded. Server side: lib/http/https-route.js.
   Entry: httpsSettingsSection(box), called by authWireAccountSettings (auth-ui.js).
   Prefix: httpsSettings */

/**
 * @typedef {{ available: boolean, on: boolean, port: number, cert: string, key: string, source: string, running_port: number|null,
 *   status: ['ok'|'warn'|'error', string]|null, address: string, http_port: number, local_only: boolean, command: string }} HttpsInfo
 */

/** Takes the section away with its heading (or its fold row). @param {HTMLElement} box */
function httpsSettingsRemove(box) {
  const fold = box.closest('.sub-fold'), title = box.previousElementSibling;
  if (title && title.matches('.section-title')) title.remove();
  (fold || box).remove();
}
/** Port of https:// without a number in the address */
const HTTPS_WEB_PORT = 443;
/** Port the form starts with */
const HTTPS_USUAL_PORT = 8443;

/** Is this page open over the own HTTPS of the app? @param {HttpsInfo} info @returns {boolean} */
function httpsSettingsHere(info) {
  return location.protocol === 'https:' && Number(location.port || HTTPS_WEB_PORT) === info.running_port;
}

/** The address over http. @param {HttpsInfo} info @returns {string} */
const httpsSettingsHttpAddress = (info) => `http://${location.hostname}:${info.http_port}`;

/** A link that opens in the same tab. @param {string} address @returns {string} HTML */
const httpsSettingsLink = (address) => `<a href="${esc(address)}">${esc(address)}</a>`;

/** Current state and the address to open. @param {HttpsInfo} info @returns {string} HTML */
function httpsSettingsStateHtml(info) {
  const text = info.status ? info.status[1] : 'HTTPS ist aus';
  const color = !info.status || info.status[0] === 'ok' ? 'muted' : 'warn-txt';
  return `<p class="small ${color}" data-css="margin:10px 0 0">Stand: ${esc(text)}</p>${info.address
    ? `<p class="small" data-css="margin:4px 0 0">Adresse zum Öffnen: ${httpsSettingsLink(info.address)}</p>` : ''}`;
}

/** What Windows needs so that other devices get through. @param {HttpsInfo} info @returns {string} HTML */
function httpsSettingsFirewallHtml(info) {
  if (!info.running_port) return '';
  if (info.local_only) return '<p class="small muted" data-css="margin:8px 0 0">Layerholm ist nur auf diesem PC erreichbar. Eine Freigabe in der Firewall brauchst du nicht.</p>';
  return `<p class="small muted" data-css="margin:8px 0 0">Der PC mit Layerholm erreicht die Adresse sofort. Andere Geräte brauchen eine Freigabe in der Windows-Firewall.
    Öffne dafür auf diesem PC PowerShell als Administrator, füg den Befehl ein und drück Enter. Du kannst HTTPS stattdessen auch im Setup einschalten.</p>
    <textarea readonly rows="4" id="https-command" aria-label="Befehl für die Firewall">${esc(info.command)}</textarea>
    <button type="button" class="btn small" id="https-copy">Befehl kopieren</button>`;
}

/** One text field. @param {string} id @param {string} label @param {string} value @param {string} extra attributes @returns {string} HTML */
const httpsSettingsField = (id, label, value, extra) => `<label class="field">${label}<input id="${id}" value="${esc(value)}" ${extra}></label>`;

/** The content of the card. @param {HttpsInfo} info @returns {string} HTML */
function httpsSettingsHtml(info) {
  const path = 'autocomplete="off" autocapitalize="off" spellcheck="false"';
  return `
    <p data-css="margin-top:0">Soll Layerholm zusätzlich verschlüsselt erreichbar sein? Die meisten brauchen das nicht. Du brauchst dafür ein eigenes Zertifikat:
      zwei PEM-Dateien auf dem PC, auf dem Layerholm läuft. Nur fürs Heimnetz: Der Port ist die Zahl hinter dem Doppelpunkt der Adresse. Gib ihn nie im Router frei.</p>
    <label class="check"><input type="checkbox" id="https-on"${info.on ? ' checked' : ''}> HTTPS einschalten</label>
    <div data-css="margin-top:8px">
      ${httpsSettingsField('https-port', `Port (normal ${HTTPS_USUAL_PORT})`, String(info.port), `type="number" min="${HTTPS_WEB_PORT}" max="65535" inputmode="numeric"`)}
      ${httpsSettingsField('https-cert', 'Pfad zum Zertifikat (z. B. C:\\Zertifikate\\fullchain.pem)', info.cert, path)}
      ${httpsSettingsField('https-key', 'Pfad zum Schlüssel (z. B. C:\\Zertifikate\\privkey.pem)', info.key, path)}
    </div>
    <p class="small muted" data-css="margin:6px 0 0">Layerholm liest die Dateien dort, wo sie liegen. Eine erneuerte Datei gilt von selbst.</p>
    <p class="small warn-txt" id="https-error" role="alert" data-css="margin:8px 0 0"></p>
    ${httpsSettingsStateHtml(info)}${httpsSettingsFirewallHtml(info)}
    <button class="btn small" id="https-save" type="button" data-css="margin-top:8px">Speichern</button>`;
}

/** What the form says. @param {HTMLElement} box @returns {{ on: boolean, port: string, cert: string, key: string }} */
function httpsSettingsForm(box) {
  /** @param {string} id */
  const field = (id) => /** @type {HTMLInputElement} */ ($(id, box));
  return { on: field('#https-on').checked, port: field('#https-port').value, cert: field('#https-cert').value, key: field('#https-key').value };
}

/** Whoever is on HTTPS and takes it away gets the other address first. @param {HttpsInfo} info @param {{ on: boolean, port: string }} form */
function httpsSettingsMayLeave(info, form) {
  if (!httpsSettingsHere(info) || (form.on && Number(form.port || HTTPS_USUAL_PORT) === info.running_port)) return true;
  const next = form.on ? `https://${location.hostname}:${Number(form.port || HTTPS_USUAL_PORT)}` : httpsSettingsHttpAddress(info);
  return confirm(`Du bist gerade über HTTPS angemeldet. Danach erreichst du Layerholm unter:\n${next}\nVielleicht musst du dich dort neu anmelden. Weiter?`);
}

/** The choice as one text, for the question whether it was changed elsewhere. @param {{ on: boolean, port: string|number, cert: string, key: string }} v */
const httpsSettingsText = (v) => [Number(v.on), v.port, v.cert, v.key].join('\n');

/** Save; if the page itself was on the old address, only say where to go. @param {HTMLElement} box @param {HttpsInfo} info @returns {Promise<void>} */
async function httpsSettingsSave(box, info) {
  const form = httpsSettingsForm(box), error = $('#https-error', box);
  if (!httpsSettingsMayLeave(info, form)) return;
  error.textContent = '';
  // the same choice goes again only while HTTPS is stored as on and does not run (a file is back, the port is free)
  const retry = info.on && !info.running_port, load = async () => httpsSettingsText(await api('GET', 'auth/https'));
  /** Saved state in words, for comparing. @param {string} v @returns {string} */
  const shown = (/** @type {string} */ v) => (v.startsWith('1') ? `„HTTPS an, Port ${v.split('\n')[1]}“` : '„HTTPS aus“');
  if (!retry && !await formChangesOne('HTTPS', { typed: httpsSettingsText(form), seen: httpsSettingsText(info), load, shown })) return;
  /** @type {HttpsInfo} */
  let next;
  try { next = await api('PUT', 'auth/https', form); } catch (e) { error.textContent = e.message; return; }
  toast('Gespeichert');
  if (!httpsSettingsHere(info) || next.running_port === info.running_port) { httpsSettingsDraw(box, next); return; }
  const address = next.running_port ? `https://${location.hostname}:${next.running_port}` : httpsSettingsHttpAddress(info);
  box.innerHTML = `<p data-css="margin:0">Gespeichert. Öffne Layerholm jetzt unter ${httpsSettingsLink(address)}.</p>`;
}

/** Draw the card and connect its buttons. @param {HTMLElement} box @param {HttpsInfo} info @returns {void} */
function httpsSettingsDraw(box, info) {
  box.innerHTML = httpsSettingsHtml(info);
  $('#https-save', box).addEventListener('click', lockedClick(() => httpsSettingsSave(box, info)));
  const copy = $('#https-copy', box);
  if (copy) copy.addEventListener('click', async () => {
    try { await navigator.clipboard.writeText(info.command); toast('Kopiert'); } catch { toast('Text markieren und kopieren'); } // http has no clipboard access
  });
}

/**
 * Loads and draws the HTTPS section; nothing where the app cannot do it (not Windows, or in a container).
 * @param {HTMLElement} box place of the section
 * @returns {Promise<void>}
 */
async function httpsSettingsSection(box) {
  /** @type {HttpsInfo} */
  let info;
  try { info = await api('GET', 'auth/https'); } catch (e) {
    box.innerHTML = `<div class="muted small">${esc(e.message)}</div>`;
    return;
  }
  if (info.available) httpsSettingsDraw(box, info);
  else httpsSettingsRemove(box);
}
