'use strict';
/* Layerholm – settings page, events: wires the groups (wire…) – printers, timelapse/quiet time,
   smoke detectors, outlets and idle shutdown, Shelly Cloud, notifications (ntfy/Telegram), stock, costs, storage locations, AMS units,
   QR address, backup/migration/restore.
   Provides: settingsEvWireSections, settingsEvWirePrinter, settingsEvWireNotify, settingsEvWireBackup …
   Depends on: basics.js, pages.js; at runtime settings.js (renderSettings, settingsFindPrinters …), printer.js
   (printerStatusHtml), locations.js (locationsEdit) and the settings parts of other scripts (appearance.js, feature-switches.js, pv.js, nfc.js, scale.js, mail.js,
   storage.js, offsite.js, demo.js, interface.js, homeassistant.js …, each only if present).
   Classic script: all top-level names are global (other scripts use them) – do not rename. */
// Prefix: settingsEv (settings page events) – global names in this file are called settingsEv… or SETTINGS_EV_… (checked by tools/global-names.mjs)

/* ---- Settings: events ---- */
/** Buttons that delete the stored credentials under the outlets. @param {Record<string, any>} s settings @returns {string} HTML */
const settingsEvAccessDeleteHtml = (s) => `<div class="btn-row full">${secretDeleteHtml('fritz-pass', 'FRITZ!Box-Passwort löschen', s.fritz_pass_set)}${
  secretDeleteHtml('ha-token', 'Home-Assistant-Schlüssel löschen', s.ha_token_set)}</div>`;
/** Button that deletes the access code of a printer. @param {PrinterConfig} p @returns {string} HTML */
const settingsEvCodeDeleteHtml = (p) => secretDeleteHtml('printer-code', 'Gespeicherten Zugang löschen', p.code_set, p.id);
/** Button that deletes the Telegram bot token. @param {NotifyConfig} nf @returns {string} HTML */
const settingsEvTokenDeleteHtml = (nf) => `<div class="btn-row full">${secretDeleteHtml('tg-token', 'Bot-Token löschen', nf.tg_token_set)}</div>`;
/** How the server deletes each secret of the settings page. @type {Record<string, (button: HTMLElement) => Promise<unknown>>} */
const SETTINGS_EV_SECRET_REMOVE = {
  'ha-token': () => api('PUT', 'settings', { ha_token_clear: true }),
  'pv-token': () => api('PUT', 'settings', { ha_token_clear: true }),
  'fritz-pass': () => api('PUT', 'settings', { fritz_pass_clear: true }),
  'tg-token': () => api('PUT', 'notify/config', { tg_token: '-' }),
  'cloud-key': () => api('PUT', 'power/cloud', { key: '-' }),
  'printer-code': (button) => api('PUT', 'printer/config', { id: Number(button.dataset.id), code: '-' }),
};
/** Delete buttons of the settings page: delete, then draw the page again. @returns {void} */
function settingsEvWireSecrets() {
  Object.entries(SETTINGS_EV_SECRET_REMOVE).forEach(([name, remove]) => secretDeleteWire(view, name, async (button) => {
    await remove(button);
    await renderSettings();
  }));
}
/** Sections filled by other scripts (each only if the script is loaded and the placeholder exists) @returns {void} */
function settingsEvWireSections() {
  grpWire(); displayWireSettings($('#set-display')); featWireSettings($('#set-features')); usageWire($('#set-usage'));
  featWireSettings($('.set-grp[data-grp="purchase"]') || document.createElement('div')); authWireAccountSettings(); // purchasing switch, account
  pvWireSettings(); settingsEvWireSecrets();
  if (feat('scale')) scaleWireSettings(); // scale only if enabled – otherwise the server answers with 404
  profWireSettings();
  if ($('#ki-settings')) mailAiSettingsSection($('#ki-settings'));
  if ($('#storage-settings')) storageSettingsSection($('#storage-settings'));
  if ($('#offsite-settings')) offsiteSettingsSection($('#offsite-settings'));
  if ($('#backup-settings')) backupSettingsSection($('#backup-settings'));
  if ($('#receipt-archive-settings')) receiptArchiveSettingsSection($('#receipt-archive-settings'));
  if ($('#demo-settings')) demoSettingsSection($('#demo-settings'));
  if ($('#metrics-settings')) demoMetricsSettingsSection($('#metrics-settings'));
  if ($('#xf-set')) xfWireSettings();
  if ($('#lp-settings')) labelPrinterSettings($('#lp-settings'));
  if ($('#api-settings')) interfaceSection($('#api-settings'));
  if ($('#mail-settings')) interfaceMailSettingsSection($('#mail-settings'));
  if ($('#ha-settings')) haSettingsSection($('#ha-settings'));
  if ($('#spoolman-settings')) haSpoolmanSettingsSection($('#spoolman-settings'));
  if ($('#import-settings')) importSettingsSection($('#import-settings'));
  if ($('#lib-settings') && feat('library')) librarySettingsSection($('#lib-settings')); // off: server blocks library/*
  whenShown($('.set-grp'), api('GET', 'version')).then((v) => { view.insertAdjacentHTML('beforeend', settingsEvVersionHtml(v)); }).catch(() => {}); // then without the version line
}
/**
 * Version line at the bottom of the settings page with links to the license and third-party content.
 * @param {{ version: string, node: string }} v Response of GET /api/version
 * @returns {string} HTML
 */
function settingsEvVersionHtml(v) {
  return `<p class="muted small foot-links" data-css="text-align:center;margin:18px 0 6px">Layerholm · Version ${esc(v.version)} · Node ${esc(v.node)} ·
    <a href="/license" target="_blank" rel="noopener">Lizenz (MIT, ohne Gewähr)</a> ·
    <a href="/third-party" target="_blank" rel="noopener">Fremde Inhalte & Marken</a></p>`;
}
// check the connection status for a few seconds after saving
const SETTINGS_EV_PRINTER_STATUS_RECHECK_MS = [1500, 4000, 8000];
const SETTINGS_EV_PRINTER_PICK_APPLY_DELAY_MS = 300; // only once the cards are in the DOM
const SETTINGS_EV_NEW_LOGIN_MS = 1500; // after restoring a backup, show the message briefly, then go to the login
/**
 * Write a printer's connection status into its card (and into the header of the collapsed card).
 * @param {number} id printer ID
 * @returns {Promise<void>}
 */
async function settingsEvShowPrinterStatus(id) {
  const boxes = [$(`#prn-status-${id}`), $(`#prn-sum-${id}`)].filter(Boolean);
  if (!boxes.length) return;
  try {
    const html = printerStatusHtml(await api('GET', `printer/live?id=${id}`));
    boxes.forEach((box) => { box.innerHTML = html; });
  } catch (e) { boxes.forEach((box) => { box.textContent = e.message; }); }
}
/** Printers: one card per printer (model, connection, costs) @param {PrinterConfig[]} printers @returns {void} */
function settingsEvWirePrinter(printers) {
  printers.forEach((p) => settingsEvShowPrinterStatus(p.id));
  settingsEvApplyPickFromSetupWizard();
  /** @type {HTMLFormElement[]} */ ($$('form[data-prn]')).forEach(settingsEvWirePrinterCard);
  settingsEvWirePrinterTools(printers);
  $('#prn-add').addEventListener('click', lockedClick(async () => {
    try { const p = await api('POST', 'printers', { name: `Drucker ${printers.length + 1}` }); toast('Drucker angelegt. Trag Modell, IP und Zugangscode ein');
      prnSetRememberOpen(p.id); // show the new card expanded
      await renderSettings();
      const f = $(`form[data-prn="${p.id}"]`);
      if (f) jumpShow(f); } catch (e) { fail(e); }
  }));
  const seen = { ...state.settings };
  $('#prn-global').addEventListener('submit', lockedSubmit(async (ev) => {
    ev.preventDefault();
    try {
      if (!(await formChangesSettings(/** @type {HTMLFormElement} */ (ev.target), settingsEvPrinterGlobalBody, seen))) return;
      toolbarTabLabel(); toast('Gespeichert');
    } catch (e) { fail(e); }
  }));
}
/** The settings that apply to all printers. @param {Object<string, any>} d @returns {Object<string, any>} */
function settingsEvPrinterGlobalBody(d) {
  /** 1 or 0 for a tick. @param {unknown} v @returns {number} */
  const tick = (v) => (v === 'on' ? 1 : 0);
  return { multicolor_name: d.multicolor_name, printer_snapshot: tick(d.snapshot), auto_book: tick(d.auto_book), rfid_autocreate: tick(d.rfid_autocreate),
    camera_gate: tick(d.camera_gate), camera_gap_s: d.camera_gap_s };
}
/** Wire the raw data and record-diagnosis buttons of the printer cards. @param {PrinterConfig[]} printers @returns {void} */
function settingsEvWirePrinterTools(printers) {
  // Show a printer's raw data (e.g. for a new model: how does it report its AMS?)
  $$('[data-praw]').forEach((b) => b.addEventListener('click', () => settingsEvShowPrinterRawData(b.dataset.praw)));
  // Record diagnosis (public/diagnosis.js): what the printer sends, anonymized, for download
  $$('[data-pdiag]').forEach((b) => b.addEventListener('click', () => {
    const p = printers.find((x) => String(x.id) === b.dataset.pdiag);
    diagOpen(Number(b.dataset.pdiag), p ? p.name : '');
  }));
}
/** from the setup wizard: take the discovered printer into the first card without an address @returns {void} */
function settingsEvApplyPickFromSetupWizard() {
  let pick = null;
  try { pick = JSON.parse(sessionStorage.getItem('pfPick') || 'null'); sessionStorage.removeItem('pfPick'); } catch { /* without */ }
  if (!pick) return;
  setTimeout(() => {
    const f = /** @type {HTMLFormElement} */ (/** @type {HTMLFormElement[]} */ ($$('form[data-prn]')).find((x) => !x.ip.value) || $('form[data-prn]'));
    if (!f) return;
    formChangesRemember(f); // what is filled in below counts as a change of this card
    f.formChangesTouched = true;
    if (!legacyStored('printerPick', pick, 'manual')) settingsApplyPrinterPick(f, pick, true); // „Von Hand eintragen“: only open the card
    prnSetOpenSection(f);
    if (legacyStored('printerPick', pick, 'manual')) f.ip?.focus();
    jumpShow(f);
  }, SETTINGS_EV_PRINTER_PICK_APPLY_DELAY_MS);
}
/**
 * Save and connect the printer card; then query the status and offer the first spool in the short path.
 * @param {HTMLFormElement} f printer card
 * @param {number} id printer
 * @returns {Promise<void>}
 */
async function settingsEvSavePrinter(f, id) {
  const d = Object.fromEntries(new FormData(f).entries());
  if (!d.model) { toast('Wähle das Modell des Druckers'); f.model.focus(); return; }
  try {
    if (!(await settingsEvSendPrinter(f, id))) return;
    f.code.value = '';
    if (d.code) secretDeleteShow(f, 'printer-code', d.code !== '-');
    if (d.code) { f.code.placeholder = 'gespeichert, leer lassen'; f.code.dataset.set = '1'; } // Lb6-6: the saved code stays on the server, the field only shows that it exists
    const live = await api('GET', `printer/live?id=${id}`); // switched on but with a field empty: name it instead of "connecting"
    toast(live.status === 'off' && live.error ? `Gespeichert. ${live.error}` : 'Gespeichert, verbinde …');
    authShortcutToPrinter(f); // first user: continue to the first spool (auth-ui.js)
    for (const ms of SETTINGS_EV_PRINTER_STATUS_RECHECK_MS) setTimeout(() => settingsEvShowPrinterStatus(id), ms);
  } catch (e) { fail(e); }
}
/** The fields of a printer. @param {Object<string, any>} d @returns {Object<string, any>} */
const settingsEvPrinterBody = (d) => ({ name: d.name, price: d.price, lifetime_hours: d.lifetime, power_w: d.power, active: d.active === 'on' });
/** The connection fields of a printer. @param {Object<string, any>} d @returns {Object<string, any>} */
const settingsEvConnectionBody = (d) => ({ iface: d.iface, model: d.model, ip: d.ip, serial: d.serial, login: d.login, code: d.code, enabled: d.enabled === 'on',
  fetch: d.fetch === 'on', ...('track_switch' in d ? { track_switch: d.track_switch } : {}), ...('camera_url' in d ? { camera_url: d.camera_url } : {}) });
/** Send what was changed on a printer card; without a change the printer only connects again. @returns {Promise<boolean>} false = not saved */
async function settingsEvSendPrinter(f, id) {
  const load = settingsEvPrinterRecords(id), seen = await /** @type {any} */ (f).printerSeen;
  const own = await formChangesCheck(f, { build: settingsEvPrinterBody, seen: seen?.own, load: load.own });
  const link = own && await formChangesCheck(f, { build: settingsEvConnectionBody, seen: seen?.link, load: load.link });
  if (!link) return false;
  if (Object.keys(own.body).length) await api('PUT', `printers/${id}`, own.body);
  await api('PUT', 'printer/config', { id, ...link.body });
  formChangesRemember(f);
  settingsEvPrinterRemember(f, id);
  return true;
}
/** The two records behind a printer card. @param {number} id @returns {{ own: () => Promise<any>, link: () => Promise<any> }} */
const settingsEvPrinterRecords = (id) => ({ own: () => api('GET', `printers/${id}`), link: () => api('GET', `printer/config?id=${id}`) });
/** Keep what the server holds while the card shows it: the question compares with this. Unreadable = the fields count as seen. */
function settingsEvPrinterRemember(f, id) {
  const load = settingsEvPrinterRecords(id);
  // without the records the question compares with what the fields showed
  f.printerSeen = Promise.all([load.own(), load.link()]).then(([own, link]) => ({ own, link })).catch(() => null); // see above
}
/**
 * Wires up a printer card: save & connect, model preview, interface, search, camera.
 * @param {HTMLFormElement} f printer card
 * @returns {void}
 */
function settingsEvWirePrinterCard(f) {
  const id = Number(f.dataset.prn);
  f.addEventListener('submit', lockedSubmit((ev) => { ev.preventDefault(); return settingsEvSavePrinter(f, id); }));
  settingsEvPrinterRemember(f, id);
  // model chosen → preview the graphic immediately
  f.model.addEventListener('change', () => {
    const preview = $(`#prn-prev-${id}`);
    if (preview) preview.innerHTML = settingsPrinterPreviewSvg(f.model.value || 'BOX');
    const hint = f.querySelector('[data-modellhint]'); // hint that the model was not tested on a real device, depending on the model
    if (hint) hint.innerHTML = settingsModelHintHtml(f.model.value, f.iface.value);
  });
  f.iface.addEventListener('change', () => settingsEvApplyPrinterIface(f, true));
  settingsEvApplyPrinterIface(f, false);
  // Find Bambu printers on the home network → take over IP, serial number and model (the access code is typed in by hand)
  $(`[data-pfind="${id}"]`).addEventListener('click', () => settingsFindPrinters((x) => settingsApplyPrinterPick(f, x, false)));
  $(`[data-camtest="${id}"]`).addEventListener('click', (ev) => prnSetTestCamera(id, /** @type {HTMLButtonElement} */ (ev.target)));
}
// default model when the model no longer fits after the interface changes
const SETTINGS_EV_IFACE_DEFAULT_MODEL = { prusalink: 'MK4', creality: 'K1', raise3d: 'PRO2' };
/**
 * Type / interface: matching fields and labels; on change suggest a matching model
 * @param {HTMLFormElement} f printer card
 * @param {boolean} changed changed by the user (then adjust the model if needed)
 * @returns {void}
 */
function settingsEvApplyPrinterIface(f, changed) {
  /** @type {Partial<PrIface>} */
  const x = drawingIface(f.iface.value);
  f.querySelector('[data-iflabel="addr"]').textContent = x.addr;
  f.querySelector('[data-iflabel="code"]').textContent = x.code;
  f.ip.placeholder = x.addrPh || '';
  if (!f.code.dataset.set) f.code.placeholder = x.codePh || '';
  /** @type {NodeListOf<HTMLElement>} */ (f.querySelectorAll('[data-ifonly="serial"]')).forEach((el) => { el.hidden = !x.serial; });
  /** @type {HTMLElement} */ (f.querySelector('[data-ifonly="login"]')).hidden = !x.login;
  f.code.closest('label').hidden = !!x.nocode;
  f.querySelector('[data-ifhint]').textContent = x.hint || '';
  if (!changed) return;
  // the status line applied to the old type (e.g. the Bambu prompt to enter IP, serial number and access code): only real again after saving (l2d2-3)
  const status = $(`#prn-status-${f.dataset.prn}`);
  if (status) status.innerHTML = '<span class="muted">● Typ geändert: Adresse eintragen und speichern, dann prüft die App die Verbindung</span>';
  // Model list for the new interface; if the current model no longer fits, suggest a matching one
  const fits = f.model.value && (drawingModel(f.model.value).brand === 'other') !== (x.id === 'bambu');
  f.model.innerHTML = settingsModelOptionsHtml(x.id, fits ? f.model.value : SETTINGS_EV_IFACE_DEFAULT_MODEL[x.id] || '');
  f.model.dispatchEvent(new Event('change'));
}
/**
 * Shows the printer's raw data (AMS, nozzles) for copying.
 * @param {string} printerId printer ID from data-praw
 * @returns {Promise<void>}
 */
async function settingsEvShowPrinterRawData(printerId) {
  try {
    const r = await api('GET', `printer/raw?id=${printerId}`);
    const txt = JSON.stringify(r, null, 1);
    formOpenModal({ title: 'Rohdaten vom Drucker',
      body: `<p class="muted small" data-css="margin-top:0">` +
        `So meldet der Drucker seine ${terms('Mehrfarb-Einheiten')} und Düsen. Bei einem neuen Modell (z. B. H3C), das noch nicht richtig angezeigt wird: ` +
        `Kopiere die Daten und schick sie dem Entwickler.</p>
        <pre data-css="white-space:pre-wrap;font-size:.72rem;max-height:50vh;overflow:auto;margin:0" id="praw-txt">${esc(txt)}</pre>`,
      submitLabel: 'Kopieren', cancelLabel: 'Schließen',
      /**
       * Copy the printer's raw data to the clipboard; the window stays open.
       * @returns {Promise<false>} false = window stays open
       */
      async onSubmit() {
        try {
          await navigator.clipboard.writeText(txt);
          toast('Kopiert');
        } catch { toast('Kopieren ging nicht. Markiere den Text'); }
        return false;
      } });
  } catch (e) { fail(e); }
}
/** Form fields as object name → value. @param {HTMLFormElement} form @returns {Object<string, FormDataEntryValue>} */
const settingsEvFormValues = (form) => Object.fromEntries(new FormData(form).entries());
/**
 * State line of the time-lapse: running recordings, used space and the last recording that lost camera images.
 * @param {{ ffmpeg: boolean, recording: Array<{ frames: number }>, mb: number,
 *   last_dropout?: { time: string, failed: number, attempts: number, text: string }|null,
 *   last_failure?: { time: string, name: string, text: string, frames: number, folder: string }|null }} s
 * @returns {string} HTML
 */
function settingsEvTimelapseStateHtml(s) {
  if (!s.ffmpeg) return '<span class="bad-txt">ffmpeg fehlt, keine Aufnahme</span>';
  const running = s.recording.length ? `● nimmt auf (${s.recording.map((r) => `${r.frames} ${plural(r.frames, 'Bild', 'Bilder')}`).join(', ')}) · ` : '';
  const lost = s.last_dropout;
  return `${running}${s.mb} MB belegt${lost ? `<br>Letzter Aussetzer: ${fmtDateTime(lost.time)}, ${lost.failed} von ${lost.attempts} ${plural(lost.attempts,
      'Bild', 'Bildern')} fehlten${
    lost.text ? ` (${esc(lost.text)})` : ''}` : ''}${s.last_failure ? settingsEvTimelapseFailureHtml(s.last_failure) : ''}`;
}
/**
 * The last video that was not made: reason and where the single images are.
 * @param {{ time: string, name: string, text: string, frames: number, folder: string }} f
 * @returns {string} HTML
 */
function settingsEvTimelapseFailureHtml(f) {
  return `<br><span class="bad-txt">Kein Video für ${esc(f.name)} (${fmtDateTime(f.time)}): ${esc(f.text)}.</span> ${
    f.frames} ${plural(f.frames, 'Bild liegt', 'Bilder liegen')} noch im Datenordner unter timelapse/${esc(f.folder)}.`;
}
/** Time-lapse; quiet hours per printer and sunshine hours @returns {void} */
function settingsEvWireTimelapseAndQuiet() {
  if ($('#tl-form')) {
    const line = $('#tl-state');
    whenShown(line, api('GET', 'timelapse/status')).then((s) => { line.innerHTML = settingsEvTimelapseStateHtml(s); }).catch((e) => {
      line.textContent = `Stand nicht abrufbar: ${e.message}`; });
    const seen = { ...state.settings };
    $('#tl-form').addEventListener('submit', lockedSubmit(async (ev) => {
      ev.preventDefault();
      try {
        if (await formChangesSettings(/** @type {HTMLFormElement} */ (ev.target), (d) => d, seen)) toast('Gespeichert');
      } catch (e) { fail(e); }
    }));
  }
  const quietSeen = { ...state.settings };
  $('#quiet-form')?.addEventListener('submit', lockedSubmit(async (ev) => {
    ev.preventDefault();
    try {
      if (await formChangesSettings(/** @type {HTMLFormElement} */ (ev.target), settingsEvQuietBody, quietSeen)) toast('Gespeichert');
    } catch (e) { fail(e); }
  }));
}
/** Quiet hours per printer and the sunshine window. @param {Object<string, any>} d @returns {Object<string, any>} */
function settingsEvQuietBody(d) {
  const body = {};
  // printers without a field (out of use) keep their quiet hours
  if ('q_all' in d) body.quiet_hours = { ...state.settings.quiet_hours, ...Object.fromEntries(Object.entries(d).filter(([k]) => k.startsWith('q_'))
    .map(([k, v]) => [k.slice(2), v])) };
  if ('pv_window' in d) body.pv_window = d.pv_window;
  return body;
}
/** Kind of the danger messages (lib/mail/notify-safety.js): no switch. */
const SETTINGS_EV_SAFETY_KIND = 'safety';
/** The kinds with a checkbox. @param {NotifyConfig} nf @returns {[string, string][]} */
const settingsEvSwitchableKinds = (nf) => Object.entries(nf.type_labels).filter(([k]) => k !== SETTINGS_EV_SAFETY_KIND);
/** The safety messages as a fixed line with the reason. @param {NotifyConfig} nf @returns {string} */
const settingsEvSafetyAlwaysHtml = (nf) => `<div class="small" data-css="margin-top:8px" id="nf-safety"><b>${esc(nf.type_labels[SETTINGS_EV_SAFETY_KIND])}</b> ` +
  '<span class="pill">immer an</span><p class="muted" data-css="margin:2px 0 0">Diese Meldungen warnen vor Gefahr. Sie kommen sofort, auch in der Ruhezeit, ' +
  'über jeden Weg, den du eingerichtet hast.</p></div>';
/** Note above the choice for the Telegram group. */
const SETTINGS_EV_GROUP_SAFETY_HTML = '<div class="small muted">Sicherheitsmeldungen kommen immer in die Gruppe.</div>';
/** Warning at the detector while no message would reach anybody (hidden once a way is set up). @param {NotifyConfig} nf @returns {string} */
const settingsEvSmokeReachHtml = (nf) => `<p class="bad-txt small" id="smoke-noreach" data-css="margin:0 0 6px"${nf.safety_reach ? ' hidden' : ''}>` +
  '⚠ Du hast noch keinen Weg für Meldungen eingerichtet. Bei einem Alarm schaltet die App ab, aber du erfährst es nicht. ' +
  '<a href="#settings?g=notify&f=nf-form">Meldungen einrichten</a></p>';
/** Smoke settings under the names of the fields. @param {any} x @returns {{ entities: string, states: string }} */
const settingsEvSmokeValues = (x) => ({ entities: (x.entities || []).join(', '), states: x.states || '' });
/** What is wrong with the detectors: the ones that are out, otherwise the last failed query. @param {any} smoke @returns {string} */
function settingsEvSmokeHintHtml(smoke) {
  const rows = (smoke.outages || []).map((o) => `<div class="bad-txt">⚠ ${esc(o.name)} ist seit ${pagesTimeHhmm(o.since)} ausgefallen: ${esc(o.reason)}</div>`);
  return rows.join('') || (smoke.error ? esc(`Letzte Abfrage: ${smoke.error}`) : '');
}
/** Save the changed smoke settings. @param {HTMLFormElement} smoke @param {{ entities: string, states: string }} seen @returns {Promise<void>} */
async function settingsEvSaveSmoke(smoke, seen) {
  /** The value as the server holds it now. */
  const load = async () => settingsEvSmokeValues((await api('GET', 'safety/status')).smoke);
  /** Store the values; returns what the server holds then. */
  const send = async (body) => { await api('PUT', 'safety/smoke', body); return body; };
  if (await formChangesSave(smoke, { seen, build: (d) => d, load, send })) toast('Gespeichert, Abfrage alle 20 Sekunden');
}
/** Smoke/temperature detectors (Home Assistant) @returns {void} */
function settingsEvWireSmokeDetector() {
  const smoke = formEl('#smoke-form');
  if (!smoke) return;
  const loaded = formAwait(smoke);
  const seen = { entities: '', states: '' };
  whenShown(smoke, api('GET', 'safety/status')).then((s) => {
    Object.assign(seen, settingsEvSmokeValues(s.smoke));
    inputEl('#smoke-ent').value = seen.entities;
    inputEl('#smoke-states').value = seen.states; $('#smoke-out').innerHTML = settingsEvSmokeHintHtml(s.smoke);
    formChangesRemember(smoke); loaded();
  }).catch((e) => formLoadFailed(smoke, e));
  smoke.addEventListener('submit', lockedSubmit(() => settingsEvSaveSmoke(smoke, seen)));
  $('#smoke-test').addEventListener('click', lockedClick(async () => {
    try { const r = await whenShown(smoke, api('POST', 'safety/smoke/test')); $('#smoke-out').innerHTML = r.length ? r.map((x) => `${esc(x.name || x.entity)}: ${x.error
      ? `<span class="bad-txt">${esc(x.error)}</span>` : `<b>${esc(x.state)}</b>`}`).join('<br>') : 'Noch keine Melder eingetragen.'; } catch (e) { fail(e); }
  }));
}
/**
 * Outlet → device: nothing / printer / AMS unit / dryer / other.
 * Printer outlets are "printer:<id>" (the list comes from the server); "printer:ask" = the server cannot tell which printer
 * @param {PowerConfig} pw
 * @param {AmsUnit[]} units
 * @returns {[string, string][]} [role, display text]
 */
function settingsEvOutletRoleOptions(pw, units) {
  const printers = pw.printers || [];
  const printerRoles = /** @type {[string, string][]} */ (printers.map((p) => [p.role, printers.length > 1 ? `Drucker ${p.name}` : 'Drucker']));
  if (pw.ask) printerRoles.push(['printer:ask', 'Drucker wählen']);
  return [['', '–'], ...printerRoles, ...units.filter((u) => !/extern/i.test(u.type) && !/extern/i.test(u.name)).map((u) => /** @type {[string, string]} */ ([`ams:${u.id}`,
    u.name])),
    .../** @type {[string, string][]} */ (feat('dryer') ? [['dryer', 'Filamenttrockner']] : []), ['other', 'Anderes Gerät']];
}
const SETTINGS_EV_OUTLET_ACTIVE_W = 5; // from this power level the outlet counts as running
/**
 * Outlet type from the address prefix.
 * @param {string} ip address, e.g. „tasmota:192.168.1.51“
 * @returns {string}
 */
function settingsEvOutletKind(ip) {
  if (/^tasmota:/.test(ip)) return 'Tasmota';
  if (/^fritz:/.test(ip)) return 'FRITZ!DECT';
  if (/^ha:/.test(ip)) return 'Home Assistant';
  return 'Shelly';
}
/**
 * State of an outlet: watts, "aus", or "an/aus · misst nicht" without measurement.
 * @param {{ w: number|null, on: boolean }} o
 * @returns {string}
 */
const settingsEvOutletState = (o) => (o.w === null ? `${o.on ? 'gerade an' : 'gerade aus'} · misst nicht` : o.on ? `${fmtNum(o.w, 0)} W` : 'aus');
/**
 * The outlets of a strip that report, and those with a device that are silent right now (they must stay visible and keep it).
 * @param {PowerConfig} r
 * @param {string} ip address of the power strip
 * @returns {Array<{ ip: string, ch: number, w?: number|null, on?: boolean, role?: string, silent?: boolean }>}
 */
function settingsEvStripOutlets(r, ip) {
  const fresh = r.outlets.filter((o) => o.ip === ip);
  const silent = r.strips.includes(ip) ? Object.entries(r.map || {}).filter(([key]) => key.split('#')[0] === ip)
    .map(([key, role]) => ({ ip, ch: Number(key.split('#')[1]), role, silent: true })).filter((s) => !fresh.some((o) => o.ch === s.ch)) : [];
  return [...fresh, ...silent].sort((a, b) => a.ch - b.ch);
}
/**
 * One outlet with its selection. The stored assignment stays selectable even if the list no longer offers it.
 * @param {PowerConfig} r
 * @param {{ ip: string, ch: number, w?: number|null, on?: boolean, role?: string, silent?: boolean }} o
 * @param {[string, string][]} roles role selection
 * @param {string} multi what one of several outlets is called, empty = a single one
 * @returns {string} HTML
 */
function settingsEvOutletRowHtml(r, o, roles, multi) {
  const role = o.role || '';
  const known = role === 'printer:ask' ? 'Drucker wählen' : role === 'dryer' ? 'Filamenttrockner' : (r.printers || []).find((p) => p.role === role)?.name;
  const choices = roles.some(([v]) => v === role) ? roles : [...roles, /** @type {[string, string]} */ ([role, known || 'Bisherige Zuordnung'])];
  const state = o.silent ? '<span class="bad-txt">antwortet gerade nicht</span>'
    : `<span class="${o.w >= SETTINGS_EV_OUTLET_ACTIVE_W ? 'good-txt' : 'muted'}">${settingsEvOutletState(/** @type {{ w: number, on: boolean }} */ (o))}</span>`;
  return `<div class="item" data-css="flex-wrap:wrap"><span data-css="flex:0 0 auto;white-space:nowrap">${multi ? `${multi} ${o.ch + 1}` : 'Steckdose'} · ${state}</span>
          <select data-pwkey="${esc(`${o.ip}#${o.ch}`)}" data-was="${esc(role)}" data-css="flex:1 1 9em;min-width:0;width:auto;margin-left:auto;max-width:100%">${choices
    .map(([v, t]) => `<option value="${esc(v)}"${role === v ? ' selected' : ''}>${esc(t)}</option>`).join('')}</select></div>`;
}
/**
 * for each strip its outlets with current power and assignment
 * @param {PowerConfig} r
 * @param {string} ip address of the power strip
 * @param {[string, string][]} roles role selection
 * @returns {string} HTML
 */
function settingsEvOutletStripHtml(r, ip, roles) {
  const err = r.errors.find((e) => e.ip === ip);
  const outlets = settingsEvStripOutlets(r, ip);
  const kind = settingsEvOutletKind(ip);
  const relays = kind === 'Tasmota' && outlets.length > 1, multi = kind === 'Shelly' ? 'Dose' : relays ? 'Relais' : '';
  const name = ip.replace(/^(tasmota|fritz|ha):/, '').replace(/\|.*/, '');
  const mac = r.macs && r.macs[ip];
  return `<div class="card" data-css="margin:6px 0"><div class="item"><b>${kind} ${esc(name)}</b>${mac
    ? `<span class="muted small" data-css="margin-left:auto" title="Ändert sich die IP, findet die App die Leiste an dieser MAC-Adresse wieder">MAC ${esc(
      mac)}</span>` : ''}</div>${err ? `<div class="item bad-txt">${esc(err.error)}${mac
        ? ' (die App sucht die Leiste an ihrer MAC-Adresse im Netz, alle 10 min)' : ''}</div>` : ''}
        ${relays ? settingsEvRelayHintHtml(r, ip, outlets) : ''}${outlets.map((o) => settingsEvOutletRowHtml(r, o, roles, multi)).join('')}</div>`;
}
/**
 * Draws all strips with their outlets; each device on one outlet only.
 * @param {PowerConfig} r
 * @param {[string, string][]} roles role selection
 * @returns {void}
 */
function settingsEvDrawOutlets(r, roles) {
  const box = $('#pw-outlets');
  const ips = [...new Set([...r.strips, ...r.outlets.map((o) => o.ip)])];
  if (!ips.length) { box.innerHTML = '<span class="muted">Noch keine Leiste eingetragen.</span>'; return; }
  /** @type {any} */ (box).pwMap = r.map; // what the server held when the selects were drawn
  const ask = r.ask ? '<div class="item bad-txt">Die App weiß nicht sicher, zu welchem Drucker eine Steckdose gehört, und schaltet sie nicht. '
    + 'Wähle den Drucker und speichere.</div>' : '';
  box.innerHTML = ask + ips.map((ip) => settingsEvOutletStripHtml(r, ip, roles)).join('') + (r.drying && r.drying.length ? `<div class="muted">Gerade trocknet: ${esc(r.drying.join(
    ', '))} . Deren Dose zieht mehr Strom.</div>` : '');
  settingsEvWireRelayOk(box, roles);
  // each device on one outlet only: reset the selection elsewhere
  /** @type {HTMLInputElement[]} */ ($$('[data-pwkey]', box)).forEach((sel) => sel.addEventListener('change', () => {
    if (!sel.value || sel.value === 'other' || sel.value === 'printer:ask') return;
    /** @type {HTMLInputElement[]} */ ($$('[data-pwkey]', box)).forEach((o) => { if (o !== sel && o.value === sel.value) o.value = ''; });
  }));
}
/** Message after saving the outlets. @param {{ from: string, to: string }[]|undefined} moved strips recognised at a new address @returns {string} */
function settingsEvSavedText(moved) {
  if (!moved?.length) return 'Gespeichert';
  return `Gespeichert: ${moved.map((x) => `${x.to} ist die Leiste von ${x.from} (gleiche MAC), Zuordnung übernommen`).join('; ')}`;
}
/** Draw what the server holds after saving the outlets (null = the user keeps the form). @param {HTMLFormElement} pwForm @returns {void} */
function settingsEvShowSaved(pwForm, r, roles) {
  if (!r) return;
  pwForm.strips.value = r.strips.join('\n');
  formChangesRemember(pwForm);
  settingsEvDrawOutlets(r, roles);
  toast(settingsEvSavedText(r.moved));
}
/** Wires up the outlet form (query outlets, save assignment). @param {PowerConfig} pw @param {AmsUnit[]} units @returns {void} */
function settingsEvWirePowerOutlet(pw, units) {
  const pwForm = formEl('#pw-form');
  const roles = settingsEvOutletRoleOptions(pw, units);
  /** @type {any} */ (pwForm).pwSeen = { ...state.settings }; // the question compares with these (settings-hapick.js)
  settingsEvDrawOutlets(pw, roles);
  // saving an empty form after a failed load would remove every strip
  if (pw.failed) formLoadFailed(pwForm, pw.failed);
  $('#pw-scan').addEventListener('click', async () => {
    $('#pw-outlets').textContent = 'Frage die Leisten …';
    try { settingsEvDrawOutlets(await api('GET', `power/scan?ips=${encodeURIComponent(pwForm.strips.value)}`), roles); } catch (e) { $(
      '#pw-outlets').innerHTML = `<span class="bad-txt">${esc(e.message)}</span>`; }
  });
  $('#pw-ha-pick').addEventListener('click', lockedClick(() => settingsPickHaOutlets(pwForm)));
  pwForm.addEventListener('submit', lockedSubmit(async (ev) => {
    ev.preventDefault();
    const map = /** @type {Record<string, string>} */ ({});
    /** @type {HTMLInputElement[]} */ ($$('[data-pwkey]', pwForm)).forEach((s) => { if (s.value !== s.dataset.was) map[s.dataset.pwkey] = s.value; });
    try {
      if (await settingsEvSavePowerAccess(pwForm)) settingsEvShowSaved(pwForm, await settingsEvSavePowerConfig(pwForm, map), roles);
    } catch (e) { fail(e); }
  }));
}
/** Idle: hint and automatic switch-off of the printer outlet @returns {void} */
function settingsEvWireIdle() {
  const idleForm = formEl('#idle-form');
  const loaded = formAwait(idleForm);
  const seen = {};
  whenShown(idleForm, api('GET', 'idle')).then((c) => {
    Object.assign(seen, c);
    idleForm.min.value = c.min;
    idleForm.off_min.value = c.off_min;
    idleForm.off.checked = c.off;
    $('#idle-state').textContent = c.blocked ? `Die App schaltet gerade nicht von selbst aus: ${c.blocked}` : 'Ausschalten wäre gerade möglich.';
    formChangesRemember(idleForm); loaded();
  }).catch((e) => formLoadFailed(idleForm, e));
  idleForm.addEventListener('submit', lockedSubmit(async (ev) => {
    ev.preventDefault();
    try {
      const saved = await formChangesSave(idleForm, { seen, build: (d) => ({ min: d.min, off_min: d.off_min, off: d.off === 'on' }),
        /** The value as the server holds it now. */
        load: () => api('GET', 'idle'), send: async (body) => { await api('PUT', 'idle', body); return body; } });
      if (saved) toast('Gespeichert');
    } catch (e) { fail(e); }
  }));
}
const SETTINGS_EV_SHELLY_IMPORT_POLL_MS = 3000; // check progress of the import
/** Save the changed cloud fields. @param {HTMLFormElement} form @param {{ server: string }} seen @returns {Promise<any>} state; null = the user keeps the form */
async function settingsEvSaveCloud(form, seen) {
  /** Store the values; returns what the server holds then. */
  const send = async (body) => { await api('PUT', 'power/cloud', body); return { server: body.server }; };
  if (!await formChangesSave(form, { seen, build: (d) => ({ server: d.server, key: d.key }), load: () => api('GET', 'power/cloud'), send })) return null;
  form.key.value = '';
  return api('GET', 'power/cloud');
}
/** Shelly Cloud: fetch old daily values once @returns {void} */
function settingsEvWireShellyCloud() {
  const cloudForm = formEl('#cloud-form');
  const seen = { server: '' }, save = () => settingsEvSaveCloud(cloudForm, seen);
  /** Show the state of the cloud import in the form. */
  const showState = (c) => {
    if (!cloudForm.isConnected) return; // left or drawn anew while the answer was on its way: this also ends the asking
    cloudForm.server.value = seen.server = c.server || '';
    formChangesRemember(cloudForm);
    cloudForm.key.placeholder = c.key_set ? 'gespeichert, leer lassen' : 'Schlüssel einfügen'; secretDeleteShow(cloudForm, 'cloud-key', c.key_set);
    $('#cloud-state').innerHTML = [c.running ? '⏳ Import läuft …' : '', c.done ? `✓ ${esc(c.done)}` : '', c.error ? `<span class="bad-txt">${esc(c.error)}</span>` : '',
      ...(c.log || []).map((l) => esc(l))].filter(Boolean).join('<br>');
    if (c.running) setTimeout(() => api('GET', 'power/cloud').then(showState).catch(() => {}), SETTINGS_EV_SHELLY_IMPORT_POLL_MS); // next check in 3 s
  };
  api('GET', 'power/cloud').then(showState).catch(() => {}); // without a state the form stays empty
  cloudForm.addEventListener('submit', lockedSubmit(async (ev) => {
    ev.preventDefault();
    try { const now = await save(); if (!now) return; showState(now); toast('Gespeichert'); } catch (e) { fail(e); }
  }));
  $('#cloud-test').addEventListener('click', (ev) => settingsEvShellyCloudTest(ev, save));
  $('#cloud-import').addEventListener('click', lockedClick(async () => {
    if (!confirm('Alte Tageswerte aller zugeordneten Dosen holen? Das dauert ein paar Minuten (die Cloud erlaubt nur 1 Abruf pro Sekunde).')) return;
    try { if (await save()) showState(await api('POST', 'power/cloud/import', { from: cloudForm.from.value })); } catch (e) { fail(e); }
  }));
}
/**
 * Test Shelly Cloud: save first, then show the retrieval of the last 2 days (or the error).
 * @param {MouseEvent} ev
 * @param {function(): Promise<object>} save
 * @returns {Promise<void>}
 */
async function settingsEvShellyCloudTest(ev, save) {
  $('#cloud-state').textContent = 'Frage die Cloud …';
  await withBusy(/** @type {HTMLButtonElement} */ (ev.target), async () => {
    try {
      if (!await save()) return;
      const r = await api('POST', 'power/cloud/test');
      $('#cloud-state').innerHTML = r.ok
        ? `✓ Cloud antwortet (${esc(r.endpoint)}): ${r.points} ${plural(r.points,
            'Wert', 'Werte')} für die letzten 2 Tage, zusammen ${fmtNum(r.sum, 1)}.<br><span class="muted">Erster: ${esc(
          JSON.stringify(r.first))}</span>`
        : `<span class="bad-txt">Keine Daten: ${esc(r.error)}</span>`;
    } catch (e) { $('#cloud-state').innerHTML = `<span class="bad-txt">${esc(e.message)}</span>`; } // error in the section, not as a hint
  });
}
// ntfy topic: random name without easily confused characters (0/o, 1/l/i)
const SETTINGS_EV_NTFY_TOPIC_ALPHABET = 'abcdefghjkmnpqrstuvwxyz23456789';
const SETTINGS_EV_NTFY_TOPIC_LENGTH = 6;
const SETTINGS_EV_DEFAULT_COOL_C = 35;
/** Wires the notifications form (channel choice, random topic, save, test). @param {NotifyConfig} nf @returns {void} */
function settingsEvWireNotify(nf) {
  const nfForm = formEl('#nf-form');
  const notify = { channel: nf.channel };
  /** Show only the fields of the chosen notification channel. */
  const showChannel = () => {
    $$('[data-nfch]', nfForm).forEach((b) => b.classList.toggle('on', b.dataset.nfch === notify.channel));
    $$('[data-nfbox]', nfForm).forEach((d) => { d.hidden = d.dataset.nfbox === 'on' ? notify.channel === 'off' : d.dataset.nfbox !== notify.channel; });
    buttonEl('#nf-test').disabled = notify.channel === 'off';
    settingsEvShowMail(nfForm, notify.channel);
  };
  $$('[data-nfch]', nfForm).forEach((b) => b.addEventListener('click', () => {
    notify.channel = b.dataset.nfch;
    showChannel();
  }));
  nfForm.email_extra?.addEventListener('change', showChannel); // "also by email" checkbox: show/hide the recipient field
  $('#nf-rand').addEventListener('click', () => {
    const bytes = new Uint8Array(SETTINGS_EV_NTFY_TOPIC_LENGTH); crypto.getRandomValues(bytes);
    nfForm.ntfy_topic.value = `layerholm-${[...bytes].map((x) => SETTINGS_EV_NTFY_TOPIC_ALPHABET[x % SETTINGS_EV_NTFY_TOPIC_ALPHABET.length]).join('')}`;
  });
  const save = () => settingsEvSaveNotifyConfig(nfForm, nf, notify.channel);
  nfForm.addEventListener('submit', lockedSubmit((ev) => settingsEvNotifySubmit(ev, nfForm, notify, save)));
  settingsEvWireTelegram(save);
  $('#nf-test').addEventListener('click', (ev) => settingsEvNotifyTest(ev, save));
  $('#nf-mail-on')?.addEventListener('click', () => { nfForm.email_extra.checked = true; nfForm.requestSubmit(); });
}
/**
 * Next to the email checkbox: why the last additional mail failed, or the offer to switch it on (mail server set up, channel ntfy/Telegram).
 * @param {NotifyConfig} nf
 * @returns {string} HTML
 */
function settingsEvMailNoteHtml(nf) {
  if (nf.mail_error) return `<div class="small bad-txt" id="nf-mail-error" data-css="margin:6px 0">Die E-Mail zur Meldung ging nicht raus: ${esc(nf.mail_error)}</div>`;
  if (!nf.mail_server || nf.email_extra) return '';
  return `<div id="nf-mail-hint" data-css="margin:8px 0"${['ntfy', 'telegram'].includes(nf.channel) ? '' : ' hidden'}>
    <div class="small" data-css="margin-bottom:6px">Dein Mailserver ist eingerichtet, die Meldungen kommen aber nur aufs Handy.</div>
    <button type="button" class="btn sm" id="nf-mail-on">Auch per E-Mail schicken</button></div>`;
}
/**
 * Email for notifications: the "also" checkbox only for ntfy/Telegram, the recipient field for the email channel or when the box is checked.
 * @param {HTMLFormElement} nfForm
 * @param {string} channel chosen channel
 * @returns {void}
 */
function settingsEvShowMail(nfForm, channel) {
  const extra = channel === 'ntfy' || channel === 'telegram';
  const extraRow = $('[data-nfmail="extra"]', nfForm), toRow = $('[data-nfmail="to"]', nfForm);
  if (extraRow) extraRow.hidden = !extra;
  if (toRow) toRow.hidden = !(channel === 'email' || (extra && !!nfForm.email_extra?.checked));
  const hint = $('#nf-mail-hint', nfForm);
  if (hint) hint.hidden = !extra || !!nfForm.email_extra?.checked;
}
/**
 * Save notifications (ntfy needs a topic).
 * @param {Event} ev
 * @param {HTMLFormElement} nfForm
 * @param {{ channel: string }} notify  chosen channel
 * @param {function(): Promise<*>} save
 * @returns {Promise<void>}
 */
async function settingsEvNotifySubmit(ev, nfForm, notify, save) {
  ev.preventDefault();
  try {
    if (notify.channel === 'ntfy' && !nfForm.ntfy_topic.value.trim()) { toast('Trag ein Thema ein (oder „Zufällig“)'); return; }
    await save();
    toast('Gespeichert');
    renderSettings();
  } catch (e) { fail(e); }
}
/** Save and send a test message. @param {MouseEvent} ev @param {function(): Promise<*>} save @returns {Promise<void>} */
async function settingsEvNotifyTest(ev, save) {
  await withBusy(/** @type {HTMLButtonElement} */ (ev.target), async () => {
    await save();
    try { await api('POST', 'notify/test'); } finally { await renderSettings(); } // shows or clears the error of the additional mail
    toast('Testnachricht gesendet, schau aufs Handy');
  });
}
/**
 * Saves the notification settings that were changed in the form.
 * @param {HTMLFormElement} nfForm
 * @param {NotifyConfig} nf previous state (fallback values)
 * @param {string} channel chosen channel
 * @returns {Promise<NotifyConfig>} server response (nothing changed: the previous state)
 */
async function settingsEvSaveNotifyConfig(nfForm, nf, channel) {
  /** The form as the server takes it. */
  const build = (/** @type {Object<string, any>} */ d) => settingsEvNotifyBody(nfForm, nf, d);
  const edit = await formChangesCheck(nfForm, { build, seen: nf, load: () => api('GET', 'notify/config') });
  if (!edit) throw new Error('Nicht gespeichert');
  const body = { ...edit.body, ...(channel === nf.channel ? {} : { channel }) };
  if (!Object.keys(body).length) return nf;
  // the quiet time is one setting with two ends
  if ('quiet_from' in body || 'quiet_to' in body) Object.assign(body, settingsEvQuietEnds(build(formData(nfForm))));
  const saved = await api('PUT', 'notify/config', body);
  formChangesRemember(nfForm);
  Object.assign(nf, saved);
  const noReach = $('#smoke-noreach');
  if (noReach) noReach.hidden = !!saved.safety_reach;
  return saved;
}
/** Both ends of the quiet time. @param {Object<string, any>} d @returns {Object<string, any>} */
const settingsEvQuietEnds = (d) => ({ quiet_from: d.quiet_from, quiet_to: d.quiet_to });
/** The notification form as the server takes it. @returns {Object<string, any>} */
function settingsEvNotifyBody(nfForm, nf, d) {
  const types = Object.fromEntries(Object.keys(nf.type_labels).map((k) => [k, k === SETTINGS_EV_SAFETY_KIND || d[`t_${k}`] === 'on']));
  return { ...('email_to' in d ? { email_to: d.email_to } : {}),
    ...(nfForm.email_extra ? { email_extra: d.email_extra === 'on' } : {}), ntfy_topic: d.ntfy_topic, ntfy_server: d.ntfy_server, tg_token: d.tg_token,
    types, low_g: d.low_g || nf.low_g, app_url: d.app_url,
    cool_c: d.cool_c || nf.cool_c || SETTINGS_EV_DEFAULT_COOL_C, quiet_from: d.quiet_from ?? '', quiet_to: d.quiet_to ?? '' };
}
/**
 * Wires Telegram: accept/remove/select group, find chat.
 * @param {function(): Promise<NotifyConfig>} saveNotify save first
 * @returns {void}
 */
function settingsEvWireTelegram(saveNotify) {
  $('#tgg-ok')?.addEventListener('click', lockedClick(async () => { try {
    await api('POST', 'notify/tg-group', {});
    toast('Gruppe übernommen');
    renderSettings();
  } catch (e) { fail(
    e); } }));
  $('#tgg-del')?.addEventListener('click', lockedClick(async () => {
    try { await api('DELETE', 'notify/tg-group'); toast('Gruppe entfernt'); renderSettings(); } catch (e) { fail(e); }
  }));
  const drawn = settingsEvTgTypes((x) => x.defaultChecked), seen = { page: drawn, stored: drawn };
  $('#tgg-save')?.addEventListener('click', lockedClick(async () => {
    try { if (await settingsEvSaveTgTypes(seen)) toast('Gespeichert'); } catch (e) { fail(e); }
  }));
  $('#nf-tgfind').addEventListener('click', lockedClick(async () => {
    try {
      await saveNotify();
      await api('POST', 'notify/tg-find');
      toast('Chat gefunden');
      renderSettings();
    } catch (e) { fail(e); }
  }));
}
/** Ask before weights that another device changed meanwhile are overwritten. @param {any[]} items what is to be sent @param {any[]} seen */
async function settingsEvTareFree(items, seen) {
  /** Own value of this weight in a list, as text. @param {any[]} list @param {any} item @returns {string} */
  const own = (list, item) => String(list.find((t) => t.manufacturer === item.manufacturer && (t.weight_g || DEFAULT_SPOOL_G) === item.weight_g)?.own ?? '');
  const now = await api('GET', 'spool_tare').catch(() => seen); // unreadable: saving itself reports it
  const lines = items.filter((x) => own(now, x) !== own(seen, x) && own(now, x) !== String(x.grams ?? ''))
    .map((x) => `• ${x.manufacturer} ${x.weight_g} g: dort jetzt ${own(now, x) || '–'}, bei dir ${x.grams || '–'}`);
  return !lines.length || formChangesConfirm(lines);
}
/** Save the empty-spool weights that were changed. @param {Event} ev submit @returns {Promise<void>} */
async function settingsEvSaveTare(ev) {
  ev.preventDefault();
  const form = /** @type {HTMLFormElement} */ (ev.target);
  const changed = formChangesDiff(form, (d) => d);
  const items = state.tare.map((t, i) => ({ manufacturer: t.manufacturer, weight_g: t.weight_g || DEFAULT_SPOOL_G, grams: String(changed[`t${i}`] ?? '').trim() || null }))
    .filter((_t, i) => `t${i}` in changed);
  if (!items.length) { toast('Nichts geändert'); return; }
  try {
    if (!await settingsEvTareFree(items, state.tare)) return;
    state.tare = await api('PUT', 'spool_tare', { items });
    formChangesRemember(form);
    toast('Leerspulen gespeichert');
  } catch (e) { fail(e); }
}
/** Kinds of messages ticked for the Telegram group. @param {(x: HTMLInputElement) => boolean} on @returns {string[]} */
const settingsEvTgTypes = (on) => /** @type {HTMLInputElement[]} */ ($$('[data-tgtype]')).filter(on).map((x) => String(x.dataset.tgtype)).sort();
/** Save the ticked kinds. @param {{ page: string[], stored: string[] }} seen @returns {Promise<boolean>} true = saved */
async function settingsEvSaveTgTypes(seen) {
  const types = settingsEvTgTypes((x) => x.checked), known = settingsEvTgTypes(() => true);
  /** The value as the server holds it now. */
  const load = async () => ((await api('GET', 'notify/config')).tg_group_types || []).filter((t) => known.includes(t)).sort();
  if (!await formChangesList(types, seen, load)) return false;
  await api('PUT', 'notify/tg-group', { types });
  seen.page = seen.stored = types;
  return true;
}
/** Stock: barcodes, empty spools, cost form, storage locations, QR address (AMS units are wired by prnSetWire). @returns {void} */
function settingsEvWireStock() {
  $('#set-codes').addEventListener('click', () => scanEditSortCodes().catch(fail));
  $('#tare-form').addEventListener('submit', lockedSubmit((ev) => settingsEvSaveTare(ev)));
  const seen = { ...state.settings };
  $('#set-form').addEventListener('submit', lockedSubmit((ev) => settingsEvSaveCost(ev, seen)));
  $('#buy-form')?.addEventListener('submit', lockedSubmit((ev) => settingsEvSaveBuy(/** @type {SubmitEvent} */ (ev), seen)));
  $('#zone-form')?.addEventListener('submit', lockedSubmit(settingsEvSaveZone));
  settingsEvWireLocation();
  $('#qr-base-save')?.addEventListener('click', lockedClick(settingsEvSaveQrBase));
}
/**
 * Saves the form for print costs, drying and price check.
 * @param {Event} ev submit
 * @param {Object<string, any>} seen settings as the page showed them
 * @returns {Promise<void>}
 */
async function settingsEvSaveCost(ev, seen) {
  ev.preventDefault();
  try {
    if (!(await formChangesSettings(/** @type {HTMLFormElement} */ (ev.target), settingsEvCostBody, seen))) return;
    toast('Einstellungen gespeichert');
    renderSettings();
  } catch (e) { fail(e); }
}
/** Print costs, quote and drying settings of the form. @param {Object<string, any>} d @returns {Object<string, any>} */
function settingsEvCostBody(d) {
  return {
    power_price: d.power_price, consumables_default_per_h: d.consumables_default_per_h, consumables_min_hours: d.consumables_min_hours,
    failure_markup_pct: d.failure_markup_pct, default_margin_pct: d.default_margin_pct, hygroscopic: d.hygroscopic,
    ...('quote_hourly_rate' in d ? { quote_hourly_rate: d.quote_hourly_rate, quote_vat_pct: d.quote_vat_pct } : {}),
    drying_weeks: d.drying_weeks, ams_hum_max: d.ams_hum_max, shelf_days: d.shelf_days, hot_dry_materials: d.hot_dry_materials,
  };
}
/**
 * Time zone: a choice that persists in the database (an update does not change it). Common zones on top, all zones below.
 * @param {Record<string, any>} st settings (time_zone = choice, time_zone_active = what currently applies)
 * @returns {string} HTML
 */
function settingsZoneHtml(st) {
  const active = st.time_zone_active || { zone: 'Europe/Berlin', source: 'default', env: '', default: 'Europe/Berlin' };
  const common = ['Europe/Berlin', 'Europe/Vienna', 'Europe/Zurich', 'Europe/London', 'UTC', 'America/New_York', 'America/Chicago', 'America/Los_Angeles'];
  const all = typeof Intl.supportedValuesOf === 'function' ? Intl.supportedValuesOf('timeZone').filter((z) => !common.includes(z)) : [];
  const chosen = String(st.time_zone || '');
  /** One row of the selection. @param {string} z IANA-Name @returns {string} HTML */
  const opt = (z) => `<option value="${esc(z)}"${z === chosen ? ' selected' : ''}>${esc(z)}</option>`;
  const from = active.supervisor ? 'Zone des Home-Assistant-Supervisors' : 'aus der Umgebung';
  const auto = active.source === 'env' ? `Automatisch (${active.env}, ${from})` : `Automatisch (${active.default})`;
  const now = new Date().toLocaleString('de-DE', { timeZone: active.zone, dateStyle: 'short', timeStyle: 'short' });
  return `<form id="zone-form" class="card card-pad">
      <label class="field">Zeitzone<select name="time_zone"><option value=""${chosen ? '' : ' selected'}>${esc(auto)}</option>
        <optgroup label="Häufig">${common.map(opt).join('')}</optgroup>${all.length ? `<optgroup label="Alle Zonen">${all.map(opt).join('')}</optgroup>` : ''}${formKeptOption(
          chosen, [...common, ...all], chosen)}</select></label>
      <p class="muted small" data-css="margin:6px 0 0">Gilt jetzt: <b>${esc(active.zone)}</b>, dort ist es ${esc(now)} Uhr. Danach richten sich der Tag bei Buchungen
        und Dateinamen, die nächtliche Sicherung (ab 3 Uhr), die Zeitpläne und die Ruhezeit der Meldungen. Die Änderung gilt sofort, ein Neustart ist nicht nötig.
        Die Uhrzeiten in der Oberfläche zeigt dein Gerät in seiner eigenen Zeitzone.</p>
      <button class="btn primary block" type="submit" data-css="margin-top:10px">Zeitzone speichern</button>
    </form>`;
}
/** Save time zone (takes effect at once). @param {Event} ev submit @returns {Promise<void>} */
async function settingsEvSaveZone(ev) {
  ev.preventDefault();
  const d = settingsEvFormValues(/** @type {HTMLFormElement} */ (ev.target));
  try {
    const form = /** @type {HTMLFormElement} */ (ev.target);
    if (!await formChangesSettings(form, (x) => ({ time_zone: x.time_zone }), { time_zone: state.settings.time_zone || '' })) return;
    toast('Zeitzone gespeichert');
    renderSettings();
  } catch (e) { fail(e); }
}
/** Save purchasing: price check and lead times. @param {SubmitEvent} ev @param {Object<string, any>} seen shown settings @returns {Promise<void>} */
async function settingsEvSaveBuy(ev, seen) {
  ev.preventDefault();
  /** Price check and lead times. @param {Object<string, any>} d @returns {Object<string, any>} */
  const build = (d) => ({ price_check_enabled: d.price_check_enabled === 'on' ? 1 : 0, price_check_hours: d.price_check_hours,
    default_shipping: d.default_shipping, price_ki: d.price_ki === 'on' ? 1 : 0, order_lead_days: d.order_lead_days, shop_lead_days: d.shop_lead_days });
  try {
    if (await formChangesSettings(/** @type {HTMLFormElement} */ (ev.target), build, seen)) toast('Einkauf gespeichert');
  } catch (e) { fail(e); }
}
/** Wires the storage location list (dry, edit, delete with undo, create). @returns {void} */
function settingsEvWireLocation() {
  /** @type {HTMLInputElement[]} */ ($$('[data-dry]', view)).forEach((c) => c.addEventListener('change', async () => {
    try {
      await api('PUT', `locations/${c.dataset.dry}`, { is_dry: locationDryValue(c.checked, locById(Number(c.dataset.dry))?.parent_id) });
      toast('Gespeichert');
      await loadSuggest();
    } catch (e) { fail(e); }
  }));
  $$('[data-ren]', view).forEach((b) => b.addEventListener('click', () => locationsEdit(locById(Number(b.dataset.ren)))));
  $$('[data-ldel]', view).forEach((b) => b.addEventListener('click', lockedClick(async () => {
    const l = locById(Number(b.dataset.ldel));
    if (!confirm(`Lagerort „${l.name}“ löschen? Rollen dort behalten den Eintrag, bis du sie umsortierst. Er liegt 30 Tage im Papierkorb.`)) return;
    try {
      const r = await api('DELETE', `locations/${l.id}`);
      await loadSuggest(); renderSettings();
      undoToast('Gelöscht', r, async () => {
        await loadSuggest();
        renderSettings();
      });
    } catch (e) { fail(e); }
  })));
  $('#loc-add').addEventListener('click', () => locationsEdit({}));
}
/** Saves the address for new QR codes and shows an example. @returns {Promise<void>} */
async function settingsEvSaveQrBase() {
  const v = inputValue('#qr-base').trim();
  try {
    const typed = { typed: v, seen: state.settings.qr_base || '', load: async () => (await api('GET', 'settings')).qr_base || '' };
    if (!await formChangesOne('Adresse für neue QR-Codes', typed)) return;
    state.settings = await api('PUT', 'settings', { qr_base: v });
    $('#qr-base-hint').innerHTML = v ? `Neue Codes: <code>${esc(v.replace(/(?<!\/)\/+$/, '').toUpperCase(
      ))}/R/7</code>. Öffne die Adresse einmal im Browser und prüfe, ob die App kommt.` : 'Leer: Codes bekommen die gerade benutzte Adresse.';
    toast('Gespeichert');
  } catch (e) { fail(e); }
}
const SETTINGS_EV_MIGRATION_RELOAD_MS = 2500; // leave the message up briefly, then reload (new database, new login)
/** Shows under the annual-list links that a row takes today's tax rate, if the list of this or last year has such a row. @returns {Promise<void>} */
async function settingsEvShowYearHint() {
  const box = $('#year-hint');
  if (!box) return;
  const year = new Date().getFullYear();
  try {
    const found = await Promise.all([year, year - 1].map((y) => api('GET', `sales/year-hint?year=${y}`)));
    box.textContent = found.map((r) => r.hint).find(Boolean) || '';
  } catch (e) { fail(e); }
  box.hidden = !box.textContent;
}
/** Wires data backup: back up now, check, monthly report, migration, restore. @returns {void} */
function settingsEvWireBackup() {
  $('#backup-now').addEventListener('click', (ev) => settingsEvBackupNow(/** @type {HTMLButtonElement} */ (ev.currentTarget)));
  // Check backup: last result + button
  const checkBox = $('#backup-check');
  if (checkBox) api('GET', 'backups/check').then((r) => settingsEvShowBackupCheck(checkBox, r)).catch(() => settingsEvShowBackupCheck(checkBox, null));
  settingsEvShowYearHint();
  $('#mb-show')?.addEventListener('click', async () => {
    // r.html comes ready-made from the server (lib/billing/monthly-report.js masks the values) – only therefore without esc()
    try {
      const r = await api('GET', 'comfort/report');
      $('#mb-out').innerHTML = `<b>${esc(r.title)}</b>\n${r.html}`;
    } catch (e) { fail(e); }
  });
  $('#mb-send')?.addEventListener('click', lockedClick(async () => {
    try {
      await api('POST', 'comfort/report', {});
      toast('Monatsbericht verschickt');
    } catch (e) { fail(e); }
  }));
  $('#move-in')?.addEventListener('change', (e) => withBusy(/** @type {HTMLButtonElement} */ (e.currentTarget), // the file field is locked
    () => settingsEvImportMovePackage(e), null, { staysBlocked: true }));
  settingsEvWireBackupRows($('#backup-list'));
}
/**
 * Wire the restore buttons of the backup list.
 * @param {HTMLElement|null} box list (#backup-list)
 * @returns {void}
 */
function settingsEvWireBackupRows(box) {
  if (box) /** @type {HTMLButtonElement[]} */ ($$('[data-backuprestore]', box)).forEach((b) => b.addEventListener('click', () => settingsEvRestoreBackup(b)));
}
const SETTINGS_EV_BACKUP_POLL_MS = 3000; // if the backup runs longer than the request (proxy timeout), check this often …
const SETTINGS_EV_BACKUP_POLL_MAX = 60; // … for three minutes at most
// response did not arrive (proxy timeout, connection dropped) – the backup itself keeps running
const SETTINGS_EV_TIMEOUT_RE = /^Fehler 50[234]$|fetch|network|load failed|abgebrochen/i;
/**
 * State of the list as text (name and time per file) – if it changes, a backup was added or replaced.
 * @param {BackupFile[]} list
 * @returns {string}
 */
const settingsEvBackupState = (list) => list.map((b) => `${b.name}@${b.mtime}`).join('|');
/**
 * Reloads the list of backups (without redrawing the whole page) and the overview of what is backed up where.
 * backup.js also calls this when a background backup has finished.
 * @returns {Promise<BackupFile[]|null>} nightly backups and media packages; null = list not visible
 */
async function settingsEvReloadBackupList() {
  const box = $('#backup-list');
  if (!box) return null;
  const [backups, pre] = await Promise.all([api('GET', 'backups'), api('GET', 'backups/pre')]);
  box.innerHTML = settingsBackupListHtml(backups, pre);
  settingsEvWireBackupRows(box);
  const overview = $('#backup-settings');
  if (overview && typeof backupSettingsSection === 'function') backupSettingsSection(overview);
  return backups;
}
/**
 * "Back up now": create a backup, then reload the list. If the request aborts (large backup, timeout of a
 * proxy), the backup keeps running on the server – then keep checking until it appears in the list.
 * @param {HTMLButtonElement} button
 * @returns {Promise<void>}
 */
async function settingsEvBackupNow(button) {
  await withBusy(button, async () => {
    const before = settingsEvBackupState(await api('GET', 'backups').catch(() => []));
    try {
      await api('POST', 'backups', {});
      toast('Sicherung angelegt');
      await settingsEvReloadBackupList();
    } catch (e) {
      if (!SETTINGS_EV_TIMEOUT_RE.test(e.message)) throw e;
      toast('Sicherung läuft noch im Hintergrund. Die Liste lädt neu, sobald sie fertig ist');
      settingsEvPollBackupList(before, 0);
    }
  }, 'Sichert …');
}
/**
 * Polls until the list of backups has changed (or the page was left).
 * @param {string} before state before backing up
 * @param {number} round attempts so far
 * @returns {void}
 */
function settingsEvPollBackupList(before, round) {
  if (round >= SETTINGS_EV_BACKUP_POLL_MAX) return;
  setTimeout(async () => {
    if (!$('#backup-list')) return;
    const list = await api('GET', 'backups').catch(() => null); // error: the next round asks again
    if (!list || settingsEvBackupState(list) === before) { settingsEvPollBackupList(before, round + 1); return; }
    toast('Sicherung fertig');
    settingsEvReloadBackupList().catch(fail);
  }, SETTINGS_EV_BACKUP_POLL_MS);
}
// What the check-now button does (lib/backup/backup-test.js run): open the newest nightly backup in a copy and check it
const SETTINGS_EV_CHECK_HINT = 'Öffnet die neueste nächtliche Sicherung probeweise (als Kopie, nichts wird zurückgespielt) und prüft, ob sie sich '
  + 'wiederherstellen ließe: Paket vollständig, Datenbank unbeschädigt, alle Tabellen da, Zahl der Rollen und Drucke plausibel. Ist sie kaputt, legt '
  + 'die App sofort eine neue an. Von selbst einmal pro Woche.';
/**
 * Result of the last backup check with a check-now button and a short explanation of what the check does.
 * @param {HTMLElement} box
 * @param {BackupCheck|null} r null = not checked yet or not retrievable
 * @returns {void}
 */
function settingsEvShowBackupCheck(box, r) {
  const when = r && r.at ? new Date(r.at).toLocaleString('de-DE', SETTINGS_DE_DATE_TIME) : '';
  const head = !r || !r.at ? '🔍 Noch nicht geprüft. Das passiert einmal pro Woche von selbst.'
    : r.ok ? `✅ Sicherung <b>${esc(r.file || '')}</b> am ${when} geprüft: in Ordnung${r.counts ? ` (${fmtNum(r.counts.spools || 0)} ${plural(r.counts.spools,
        'Rolle', 'Rollen')}, ${fmtNum(r.counts.prints
      || 0)} ${plural(r.counts.prints,
          'Druck', 'Drucke')})` : ''}.${r.replaced ? ` Die vorherige (${esc(r.replaced)}) war fehlerhaft, die App hat sie durch eine neue ersetzt.` : ''}`
      : `⚠ Prüfung am ${when}: <b>${esc((r.problems || []).join('; '))}</b>`;
  box.innerHTML = `<div>${head}</div><div class="btn-row" data-css="margin-top:6px;align-items:center"><button type="button" class="btn sm" id="backup-check-now">🔍 Jetzt
    prüfen</button><span class="muted small" data-css="flex:1;min-width:200px">${SETTINGS_EV_CHECK_HINT}</span></div>`;
  const check = buttonEl('#backup-check-now', box); // the page may be gone by now: look only inside the section
  check.addEventListener('click', () => withBusy(check, async () => {
    const res = await api('POST', 'backups/check', {});
    settingsEvShowBackupCheck(box, res); // redraws the section including the button
    if (res.replaced) settingsEvReloadBackupList().catch(fail); // broken backup was replaced by a new one
    toast(res.ok ? 'Sicherung ist in Ordnung' : 'Sicherung fehlerhaft, siehe Hinweis');
  }, 'Prüfe …', { staysBlocked: true }));
}
/**
 * Upload and restore the move package, then reload.
 * @param {Event} ev change of the file field
 * @returns {Promise<false|void>} false = nothing restored, the field is released
 */
async function settingsEvImportMovePackage(ev) {
  const f = /** @type {HTMLInputElement} */ (ev.target).files[0]; /** @type {HTMLInputElement} */
  (ev.target).value = '';
  if (!f) return false;
  if (!confirm(`„${f.name}“ einspielen?\n\nDie Daten dieser Installation (Rollen, Drucke, Projekte, Einstellungen …) ersetzt Layerholm durch die aus der Datei. ` +
    'Konten, Passwörter, Zugangsschlüssel, Rechnungen, Papierkorb und Änderungsprotokoll bleiben wie jetzt. Den jetzigen ' +
    `Stand sichert Layerholm vorher; er taucht hier als „Stand vorher“ auf.`)) return false;
  const prog = $('#move-prog');
  try {
    const step = authUploadProgress(prog);
    const r = await authUploadWithPassword((pw, plain) => authMigrationUpload(f, step, pw, plain));
    if (!r) { prog.textContent = ''; return false; }
    // after restoring, the accounts are different, so log in again (F9d-09)
    const notes = backupRestoreNotes(r);
    if (notes) alert(`Eingespielt. ${notes}`); // the page reloads right after
    prog.textContent = `✓ Eingespielt (${r.tables} ${plural(r.tables, 'Tabelle', 'Tabellen')}${r.files ? `, ${r.files} ${plural(r.files,
        'Datei', 'Dateien')}` : ''}). Melde dich mit deinem bisherigen Konto neu an.`;
    setTimeout(() => location.reload(), SETTINGS_EV_MIGRATION_RELOAD_MS);
  } catch (e) {
    prog.innerHTML = `<span class="bad-txt">${esc(e.message)}</span>`;
    return false;
  }
}
/**
 * Confirmation question before restoring a backup.
 * @param {string} name file name of the backup
 * @param {boolean} media media package?
 * @param {string} [photos] sentence that names where photos and clips are
 * @returns {string} text for confirm()
 */
function settingsEvRestoreQuestion(name, media, photos = 'Fotos und Clips stecken nicht in dieser Sicherung.') {
  const when = legacyIsBeforeName(name) ? 'den „Stand vorher“' : `${media ? 'das Medienpaket' : 'die Sicherung'} vom ${fmtDate(settingsBackupDateOf(name))}`;
  const effect = media ? 'Es legt nur Fotos und Clips zurück (gleichnamige ersetzt es). Rollen, Drucke und alle anderen Daten bleiben unverändert.'
    : 'Alles, was du seitdem geändert hast (Rollen, Drucke, Eingänge …), ist danach weg. Den aktuellen Stand sichert Layerholm vorher; er taucht hier als ' +
      `„Stand vorher“ auf. ${photos} Danach meldest du dich (und alle anderen) neu an.\n\n` +
      'Bleiben wie jetzt: Konten, Passwörter, API-Schlüssel und Einladungen, alle Rechnungen samt ihren Projekten und Kunden. Gelöschte Gäste und ' +
      'anonymisierte Kunden bleiben gelöscht.\n\nDateien aus der Sicherung (Kaufbelege, Wunschfotos, eigene Grafiken) ersetzen gleichnamige. Der „Stand vorher“ ' +
      'holt nur die Daten zurück, nicht diese Dateien.';
  return `Willst du ${when} zurückspielen?\n\n${effect}`;
}
/**
 * Where photos and clips are now, asked before the restore question; the button takes no second tap meanwhile.
 * @param {HTMLButtonElement} b button of the row
 * @returns {Promise<string|undefined>} sentence, undefined if the app does not answer
 */
async function settingsEvPhotoNote(b) {
  let note;
  await withBusy(b, async () => {
    note = (await api('GET', 'backup-plan').catch(() => null))?.photo_note; // without an answer the question takes its general sentence
  }, null);
  return note;
}
/**
 * Restores a backup after confirmation.
 * @param {HTMLButtonElement} b button with data-backuprestore
 * @returns {Promise<void>}
 */
async function settingsEvRestoreBackup(b) {
  if (b.disabled) return;
  const name = b.dataset.backuprestore;
  const media = !!b.dataset.backupmedia; // the server recognizes a media package (media-name regex, media flag in the list), the UI knows no name patterns
  const photos = media ? undefined : await settingsEvPhotoNote(b);
  if (!confirm(settingsEvRestoreQuestion(name, media, photos))) return;
  const plain = !!b.dataset.backupplain;
  // a2bd2-1: an unencrypted package with encryption enabled only after a second, explicit confirmation
  if (plain && !backupPlainConfirmed()) return;
  await withBusy(b, /** @returns {Promise<false|void>} */ async () => {
    const password = b.dataset.backupenc ? await backupPasswordQuestion('Diese Sicherung ist verschlüsselt. Passwort der Sicherung (oder Wiederherstellungscode):') : '';
    if (password === null) return false;
    const r = await api('POST', `backups/${encodeURIComponent(name)}/restore`, { ...(password ? { password } : {}), ...(plain ? { plaintext_confirmed: true } : {}) });
    const notes = backupRestoreNotes(r);
    if (notes) alert(`Zurückgespielt. ${notes}`);
    // full backup: the server then logs everyone out (review run 5, BT-2) – go to the login
    if (!media) { toast('Sicherung zurückgespielt, melde dich neu an'); setTimeout(() => location.reload(), SETTINGS_EV_NEW_LOGIN_MS); return; }
    toast('Medienpaket zurückgespielt');
    await loadSuggest();
    purchaseUpdateShopBadge();
    renderSettings();
  }, 'läuft …', { staysBlocked: true });
}
