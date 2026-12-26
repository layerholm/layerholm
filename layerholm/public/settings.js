'use strict';
/* Layerholm – Settings page, structure (HTML): network printer search and printer cards, collapsible groups
   (costs, printers, storage, power/outlets, notifications, backup, migration …) and loading the data for them.
   Provides: renderSettings, settingsFindPrinters, settingsApplyPrinterPick, settingsPrinterPreviewSvg, settingsPrinterCardHtml, settingsIsAdminUser,
   settings…Html, settingsBackupDateOf, SETTINGS_DE_DATE_TIME …
   Depends on: basics.js, pages.js; at runtime settings-events.js (wire…), locations.js (locationsCapBar),
   printer-drawings.js, appearance.js, feature-switches.js, auth-ui.js, invoice-settings.js, extra-fields.js.
   Classic script: all top-level names are global (other scripts use them) – do not rename. */
// Prefix: settings – global names in this file are called settings… or SETTINGS_… (tools/global-names.mjs checks this)

/* ================= Settings ================= */
/**
 * small preview of the printer drawing for a model (currently printing, 60 %)
 * @param {string} model Model ID, e.g. "H2C"
 * @returns {string} SVG
 */
function settingsPrinterPreviewSvg(model) {
  return printerType({ model, plateCol: '#3d4249', nozzles: (drawingModel(model).nozzles === 2 ? [{ id: 1 }, { id: 0, active: true }] : [{ id: 0, active: true }]),
    trayOf: () => ({ color: '#2bb3a3' }), printing: true, pct: 60, colorLog: [[0, '#2bb3a3']], objCol: '#2bb3a3' });
}
// Settings: one card per printer
/**
 * Search the home network for printers and let the user pick one. Bambu printers announce themselves (the app listens for about 6 s);
 * with the "network_search" feature the app also briefly queries Klipper/Moonraker, OctoPrint, PrusaLink and Creality.
 * @param {(found: object) => void} onPick
 * @param {string} [net] other home network (CIDR)
 * @returns {Promise<void>}
 */
async function settingsFindPrinters(onPick, net = '') {
  const others = feat('network_search');
  formOpenModal({ title: '📡 Drucker im Netz suchen', body: settingsFindPrintersSearchingHtml(others), submitLabel: 'Schließen', cancelLabel: 'Abbrechen',
    onSubmit() {} });
  let list;
  try { list = await api('GET', `printer/discover${net ? `?net=${encodeURIComponent(net)}` : ''}`); } catch (e) {
    const b = $('#pf-box');
    if (b) b.innerHTML = `<div class="notice warn">${esc(e.message)}</div>`;
    return;
  }
  const box = $('#pf-box');
  if (!box) return;
  const netForm = settingsFindPrintersNetFormHtml(others, net);
  if (!list.length) {
    box.innerHTML = settingsFindPrintersNoneHtml(others, netForm);
    $('#pf-again').addEventListener('click', () => { formModal.close(); settingsFindPrinters(onPick, net); });
    settingsFindPrintersWireNet(onPick);
    return;
  }
  box.innerHTML = `<p class="muted small" data-css="margin-top:0">Antippen übernimmt Art, Adresse und, soweit bekannt, das Modell. Zugangscode, API-Key oder Passwort
    trägst du danach ein.</p>
    <div class="card">${list.map(settingsFoundPrinterItemHtml).join('')}</div>${netForm}`;
  $$('#pf-box [data-pf]').forEach((b) => b.addEventListener('click', () => { const x = list[Number(b.dataset.pf)]; formModal.close(); onPick(x); }));
  settingsFindPrintersWireNet(onPick);
}
/**
 * Content of the search dialog while the search is running.
 * @param {boolean} others also search for Klipper, OctoPrint, PrusaLink (and Creality)
 * @returns {string} HTML
 */
function settingsFindPrintersSearchingHtml(others) {
  return `<div id="pf-box"><p class="muted" data-css="margin-top:0">Suche läuft … (etwa ${others
    ? '10' : '6'} Sekunden)</p><div class="small muted">Der Drucker muss eingeschaltet und im selben WLAN bzw. Netz sein.${others
      ? ' Gesucht werden Bambu Lab, Klipper (Moonraker), OctoPrint, PrusaLink' + (feat('creality') ? ' und Creality K1/K2' : '') +
        '.' : ' Gesucht werden nur Bambu-Lab-Drucker (Funktion „Druckersuche auch für Klipper …“ ist aus).'}</div></div>`;
}
/**
 * Collapsible field "search another home network" (only with the "network_search" feature).
 * @param {boolean} others
 * @param {string} net last searched network
 * @returns {string} HTML
 */
function settingsFindPrintersNetFormHtml(others, net) {
  return others
    ? `<details class="small" data-css="margin-top:8px"><summary>Anderes Heimnetz durchsuchen</summary><p class="muted">Nötig z. B. in Docker, wenn die App nur ihr
      eigenes Netz sieht. Nur private Netze, je 254 Adressen.</p>
    <div class="btn-row"><input type="text" id="pf-net" placeholder="192.168.178.0/24" value="${esc(
      net)}" spellcheck="false" data-css="max-width:14em"><button type="button" class="btn" id="pf-net-go">Suchen</button></div></details>` : '';
}
/**
 * "No printer found" result with tips and a "search again" button.
 * @param {boolean} others
 * @param {string} netForm HTML from settingsFindPrintersNetFormHtml
 * @returns {string} HTML
 */
function settingsFindPrintersNoneHtml(others, netForm) {
  return `<p data-css="margin-top:0"><b>Kein Drucker gefunden.</b></p><ul class="small"><li>Ist der Drucker eingeschaltet und im selben Netz?</li><li>` +
    `Läuft Layerholm in Docker, kommen die Meldungen der Drucker oft nicht an. Gib dann unten das Heimnetz an oder lies die IP vom Drucker-Display ab.</li><li>` +
      `Unter Windows: Windows-Firewall für Layerholm im <i>privaten</i> Netz erlauben.</li>${others
        ? '' : '<li>Klipper, OctoPrint, Prusa: Funktion „Druckersuche auch für Klipper …“ einschalten oder Adresse von Hand eintragen.</li>'}</ul` +
          `>${netForm}<button type="button" class="btn" id="pf-again">Noch einmal suchen</button>`;
}
/** Wire up the "search" button for another network: close the dialog and search again there. @param {(found: object) => void} onPick @returns {void} */
function settingsFindPrintersWireNet(onPick) {
  const go = $('#pf-net-go');
  if (!go) return;
  go.addEventListener('click', () => {
    const v = inputValue('#pf-net').trim();
    formModal.close();
    settingsFindPrinters(onPick, v);
  });
}
/**
 * Row of a found printer in the search dialog.
 * @param {FoundPrinter} x
 * @param {number} i index in the list
 * @returns {string} HTML
 */
function settingsFoundPrinterItemHtml(x, i) {
  const ifName = drawingIface(x.iface || 'bambu').name;
  const modelName = x.model ? drawingModel(x.model).name : (x.model_code || '');
  const crealityOff = x.iface === 'creality' && !feat('creality');
  return `<button type="button" class="item pick" data-pf="${i}"${crealityOff ? ' disabled' : ''}>
      <span class="grow"><b>${esc(x.name || 'Drucker')}</b> <span class="pill">${esc(ifName)}</span>${x.printer_id ? ' <span class="pill new">schon eingetragen</span>' : ''}
        <div class="line2">${[x.ip, modelName, x.serial].filter(Boolean).map(esc).join(' · ')}${x.hint ? ` · <span class="muted">${esc(x.hint)}</span>` : ''}${crealityOff
          ? ' · <span class="muted">erst die Funktion „Creality K1/K2“ einschalten</span>' : ''}</div></span></button>`;
}
// What is still missing after adoption, per interface (every type from lib/printers/printer-types.js – tests/unit/printer-types.test.mjs checks this)
const SETTINGS_PRINTER_PICK_MISSING = { bambu: 'den Zugangscode vom Drucker-Display', octoprint: 'den API-Key aus OctoPrint', prusalink:
  'Benutzer und Passwort vom Drucker-Display',
  moonraker: 'falls nötig den API-Key', creality: '', raise3d: 'das Zugriffspasswort vom Drucker (Machine › Developer › Access password)' };
// adopt a found printer into a printer card
/**
 * Adopt a found printer into a printer card (type, address, serial number, name if applicable).
 * @param {HTMLFormElement} f printer card
 * @param {object} x found printer
 * @param {boolean} always always adopt the name
 * @returns {void}
 */
function settingsApplyPrinterPick(f, x, always) {
  const ifc = x.iface || 'bambu';
  // different type than entered before → the old name no longer fits either
  if (f.iface && f.iface.value !== ifc && [...f.iface.options].some((o) => o.value === ifc)) {
    f.iface.value = ifc;
    f.iface.dispatchEvent(new Event('change'));
    always = true;
  }
  f.ip.value = x.ip;
  if (f.serial) f.serial.value = x.serial || '';
  if (x.model && [...f.model.options].some((o) => o.value === x.model)) { f.model.value = x.model; f.model.dispatchEvent(new Event('change')); }
  // f.name is the field "name" here (named fields shadow properties of the form), not the form name
  const nameField = /** @type {HTMLInputElement} */ (/** @type {unknown} */ (f.name));
  if (x.name && (always || !nameField.value || /^Drucker( \d+)?$/i.test(nameField.value))) nameField.value = x.name;
  f.enabled.checked = true;
  const missing = SETTINGS_PRINTER_PICK_MISSING[ifc];
  if (missing) f.code.focus();
  toast(missing ? `Übernommen. Trag noch ${missing} ein und speichere` : 'Übernommen, jetzt speichern');
}
/**
 * Text field for decimal numbers (comma instead of period).
 * @param {string} k field name
 * @param {string} l label
 * @param {number|string|null} v value
 * @returns {string} HTML
 */
const settingsDecimalField = (k, l, v) => `<label class="field">${l}<input type="text" inputmode="decimal" name="${k}" value="${esc(String(v ?? '').replace('.', ','))}"></label>`;
/**
 * Selection fields "type / interface" and "model" of a printer card.
 * @param {string} ifc selected interface
 * @param {string} model selected model
 * @returns {string} HTML
 */
function settingsPrinterTypeFieldsHtml(ifc, model) {
  const ifaces = DRAWING_IFACES.filter((x) => !x.feat || feat(x.feat) || x.id === ifc);
  return `<label class="field full">Typ / Schnittstelle<select name="iface">${ifaces.map((x) => `<option value="${x.id}"${ifc === x.id ? ' selected' : ''}>${esc(
          x.pickLabel || x.name)}</option>`).join('')}</select></label>
        <label class="field full">Modell<select name="model">${settingsModelOptionsHtml(ifc, model)}</select></label>`;
}
/**
 * Note "Not tested on a real device." for the selected printer model (empty without a model or for a tested model).
 * @param {string} model model identifier ('' = none yet)
 * @param {string} [ifc] interface; if its hint already says it, this stays empty
 * @returns {string} HTML or ''
 */
function settingsModelHintHtml(model, ifc) {
  const alreadyInNote = !!ifc && (drawingIface(ifc).hint || '').includes(TERMS_UNCHECKED); // the interface hint already says it
  return model && !alreadyInNote ? termsUncheckedHtml('printer', model) : '';
}
/**
 * Models of the interface (Bambu Lab or others, never mixed, audit run 7 L7b-03); without a model "please choose" comes first.
 * @param {string} ifc
 * @param {string} model selected model ('' = none yet)
 * @returns {string} HTML of the options
 */
function settingsModelOptionsHtml(ifc, model) {
  const bambu = ifc === 'bambu';
  const items = DRAWING_MODELS.filter((m) => (m.brand !== 'other') === bambu || m.id === model);
  return (model ? '' : '<option value="" selected>Modell wählen</option>')
    + items.map((m) => `<option value="${m.id}"${model === m.id ? ' selected' : ''}>${esc(m.name)}</option>`).join('') + formKeptOption(model, items.map((m) => m.id),
      `${model} (unbekannt)`);
}
/**
 * Collapsible area "costs of this printer" (content): purchase price, lifetime, power, in operation.
 * @param {object} p printer
 * @returns {string} HTML
 */
function settingsPrinterCostFieldsHtml(p) {
  return `<div class="form-grid" data-css="margin-top:6px">${settingsDecimalField('price', 'Kaufpreis (€)', p.price)}${settingsDecimalField('lifetime',
    'Lebensdauer (Druckstunden)',
        p.lifetime_hours)}${settingsDecimalField('power', 'Ø Leistung (Watt)', p.power_w)}
        <label class="check"><input type="checkbox" name="active"${p.active ? ' checked' : ''}> in Betrieb</label></div>`;
}
/**
 * Form card of a printer: name, type, model, connection, costs, purchase receipt, buttons, then e.g. its AMS.
 * @param {object} p printer (printers + connection data)
 * @param {string} [extra=''] HTML at the end of the card (AMS of this printer, settings-printer.js)
 * @returns {string} form card
 */
function settingsPrinterCardHtml(p, extra = '') {
  const ifc = p.iface || 'bambu';
  const model = prnSetModelOf(p); // not set up yet: nothing preselected
  return `<form class="card card-pad prn-card" data-prn="${p.id}" data-css="margin-bottom:10px">
    <div class="prn-card-top">
      <div class="prn-prev" id="prn-prev-${p.id}">${settingsPrinterPreviewSvg(model || 'BOX')}</div>
      <div class="form-grid grow">
        <label class="field full">Name<input type="text" name="name" value="${esc(p.name || '')}"></label>
        ${settingsPrinterTypeFieldsHtml(ifc, model)}
        <div class="small full" id="prn-status-${p.id}"></div>
      </div>
    </div>
    <p class="muted small" data-ifhint data-css="margin:8px 2px 0"></p>
    <p data-modellhint data-css="margin:2px 2px 0">${settingsModelHintHtml(model, ifc)}</p>
    ${settingsPrinterConnectionFieldsHtml(p)}
    <details data-css="margin-top:6px"><summary class="small">Kosten dieses Druckers</summary>
      ${settingsPrinterCostFieldsHtml(p)}</details>
    <div data-jump="purchase-receipt">${purchaseReceiptSummaryHtml('printer', p.id, true)}</div><div id="prn-cam-${p.id}"></div>
    <div class="btn-row" data-css="margin-top:10px;flex-wrap:wrap"><button class="btn primary" type="submit">Speichern & verbinden</button>` +
      `<button class="btn" type="button" data-pfind="${p.id}">📡 Im Netz suchen</button><button class="btn" type="button" data-camtest="${p.id}">📷 Kamera testen</button>` +
        `<button class="btn" type="button" data-praw="${p.id}">🔍 Rohdaten</button>${diagButtonHtml(p.id)}${repButtonHtml('printer', p.id)}${settingsEvCodeDeleteHtml(p)}</div>
    ${extra}
  </form>`;
}
const SETTINGS_TRACK_SWITCH_OPTIONS = [['', 'automatisch erkennen'], ['yes', 'vorhanden: jedes AMS kann beide Düsen beliefern'], ['no', 'keine: jedes AMS fest an einer Düse']];
/**
 * Connection fields of the printer card (IP, serial number, user, access code, enable toggle).
 * @param {PrinterConfig} p
 * @returns {string} HTML
 */
function settingsPrinterConnectionFieldsHtml(p) { const trackSwitchNow = legacyValue('trackSwitch', p.track_switch || '');
  return `<div class="form-grid" data-css="margin-top:8px">
      <label class="field"><span data-iflabel="addr">IP-Adresse</span><input type="text" name="ip" value="${esc(p.ip || '')}" autocomplete="off" spellcheck="false"></label>
      <label class="field" data-ifonly="serial">Seriennummer<input type="text" name="serial" value="${esc(p.serial || '')}" autocomplete="off" spellcheck="false"></label>
      <label class="field" data-ifonly="login">Benutzer<input type="text" name="login" value="${esc(p.login
        || '')}" autocomplete="off" spellcheck="false" placeholder="maker"></label>
      <label class="field"><span data-iflabel="code">Zugangscode</span><input type="password" name="code" value="" autocomplete="new-password" data-set="${p.code_set
        ? 1 : ''}" placeholder="${p.code_set ? 'gespeichert, leer lassen' : '8 Zeichen vom Display'}"></label>
      <label class="check"><input type="checkbox" name="enabled"${p.live ? ' checked' : ''}> mitlesen</label>
      <label class="check full"><input type="checkbox" name="fetch"${p.fetch ? ' checked' : ''}> Druckdatei beim Start vom Drucker holen</label>
      ${feat('extra_camera') ? `<label class="field full">Zusatzkamera <span class="muted small">(Einzelbild-Adresse einer eigenen Kamera neben dem Drucker, z. B. ` +
        `http://192.168.1.50/?action=snapshot; ersetzt das Kamerabild des Druckers)</span><input type="url" name="camera_url" value="${esc(p.camera_url
        || '')}" autocomplete="off" spellcheck="false" placeholder="leer = Kamera des Druckers"></label>` : ''}
      <label class="field full" data-ifonly="serial">Filamentweiche <span class="muted small">(nur bei zwei Düsen, z. B. H2D)</span>` +
        `<select name="track_switch">${SETTINGS_TRACK_SWITCH_OPTIONS.map(([v, t]) => `<option value="${v}"${trackSwitchNow === v ? ' selected' : ''}>${t}</option>`).join(
          '')}</select></label>
    </div>`;
}

/* ---- Settings: page ---- */
/**
 * Settings: collapsible groups (account, appearance, costs, printers, storage, power, notifications, backup …).
 * Workshop / view-only: own account and the view of this device (everything else applies to everyone and an admin changes it).
 * @param {URLSearchParams|null} [params] query of the address (jump target g, f, printer); own calls without
 * @returns {Promise<void>}
 */
async function renderSettings(params = null) {
  routerSetTitle('Einstellungen');
  routerSetTopinfo('');
  const target = jumpRead(params); // jump target from a hint (group g, field f, printer – settings-jump.js)
  if (!isAdmin()) { settingsRenderOwnAccount(); if (target) jumpRun(target); return; }
  // purchase receipts and open repairs for the printer and AMS rows
  const [data] = await Promise.all([settingsLoadData(), purchaseReceiptLoad(), repLoadOpen()]);
  view.innerHTML = settingsPageHtml(data);
  purchaseReceiptWireCopy(view, renderSettings);
  state.settings = data.st;
  settingsEvWireSections();
  settingsEvWirePrinter(data.printers);
  // sender for quote/invoice
  invoiceWireBizSettings(); invoiceWireTplSettings(); taxRateWireSettings(); chnlWireSettings(); // invoice details, text blocks, tax rates
  settingsEvWireTimelapseAndQuiet(); slightWire().catch((e) => toast(e.message));
  settingsEvWireSmokeDetector();
  settingsEvWirePowerOutlet(data.pw, data.units);
  settingsEvWireIdle(); heatWireSettings();
  settingsEvWireShellyCloud();
  settingsEvWireNotify(data.nf);
  settingsEvWireStock();
  prnSetWire(data.printers, data.units); // printer cards open/closed, AMS per printer, report defect (settings-printer.js)
  settingsEvWireBackup(); settingsWireSearch(); // backup; section headings and search field at the top
  if (target) jumpRun(target);
}
/** Settings without admin right: "My account" and the view of this device (stored in this browser only). @returns {void} */
function settingsRenderOwnAccount() {
  view.innerHTML = `${grpOpen('account', '👤', 'Mein Konto', 'Passwort ändern, abmelden')}${authAccountSettingsHtml()}${grpClose}${displayOwnGroupHtml()}
      <p class="muted small" data-css="margin:10px 2px 0">Die Einstellungen für die ganze Werkstatt ändert nur ein Admin.</p>`;
  grpWire(); authWireAccountSettings(); displayWireDevice($('#set-display'));
}
/** Loads everything the settings page needs, in parallel (outlets and QR codes with fallback; "not found" = no outlet function is on). @returns {Promise<SettingsPageData>} */
async function settingsLoadData() {
  const [st, printers, rates, units, backups, pre, prn, nf, qrCodes, partList, spools] = await Promise.all([api('GET', 'settings'), api('GET', 'printers'),
    api('GET', 'costrates'), api('GET',
    'ams_units'), api('GET', 'backups'), api('GET', 'backups/pre'), api('GET', 'printer/config'), api('GET', 'notify/config'), api('GET', 'labels/codes').catch(() => []),
    api('GET', 'parts').then((/** @type {any} */ r) => r.items).catch(() => []), api('GET', 'spools')]); // all spools are the biggest answer: not after the others
  const pw = await api('GET', 'power/config').catch((e) => ({ strips: [], map: {}, outlets: [], errors: [], failed: e.status !== FORM_CHANGES_NOT_FOUND && e }));
  await loadSuggest();
  state.spools = spools;
  const hotends = feat('hotends') ? await api('GET', 'hotends').catch(() => []) : [];
  return { st, printers, rates, units, backups, pre, prn, nf, qrCodes, pw, hotends, parts: partList };
}
/**
 * Text field for decimal numbers with optional hint (comma instead of period).
 * @param {string} k field name
 * @param {string} l label
 * @param {number|string|null} v value
 * @param {string} [hint=''] small hint
 * @returns {string} HTML
 */
const settingsNum = (k, l, v, hint = '') => `<label class="field">${l}${hint
  ? ` <small class="muted">${hint}</small>` : ''}<input type="text" inputmode="decimal" name="${k}" value="${esc(String(v ?? '').replace('.', ','))}"></label>`;
/** Is the signed-in user an admin? @returns {boolean} */
const settingsIsAdminUser = () => me && me.role === 'admin';
/**
 * All collapsible groups of the settings page.
 * @param {SettingsPageData} data
 * @returns {string} HTML
 */
function settingsPageHtml(data) {
  return `${settingsSearchHtml()}
    ${settingsHead('Konto & App')}
    ${grpOpen('account', '👤', 'Konto & Benutzer', 'Passwort, abmelden, weitere Benutzer mit Rollen')}${authAccountSettingsHtml()}${grpClose}
    ${grpOpen('display', '🎨', 'Darstellung', 'Hell/Dunkel, Glas-Stil, Leiste unten, Drucker-Grafik, Emoji')}<div id="set-display">${displaySettingsHtml()}</div>${grpClose}
    ${grpOpen('others', '🤝', 'Drucken für andere', 'Nur für mich, für Freunde und Bekannte oder „Ich verkaufe“: passende Funktionen auf einmal')}
    <div id="set-usage">${usageSettingsHtml()}</div>${grpClose}
    ${grpOpen('features', '🧩', 'Funktionen', `Was die App zeigt: Unbenutztes ausblenden, z. B. ${featSlim() ? 'Bibliothek, Wartung, Waage'
      : 'Kunden, Rechnungen, Bibliothek'}`)}
    <div id="set-features">${featSettingsHtml()}</div>${grpClose}
    ${settingsDeviceGroupsHtml(data)}
    ${settingsHead('Lager')}
    ${grpOpen('stock', '📦', 'Lager', 'Lagerorte, QR-Codes und NFC, Leerspulen, Strichcodes, Filamentprofile aus dem Slicer, eigene Felder')}
    ${settingsStockGroupHtml(data)}
    ${grpClose}
    ${grpOpen('purchase', '🛒', 'Einkauf & Bestellwesen', 'Einkaufszettel, Wunschzettel, Preisprüfung, Wareneingang, Bestellmails, Bestellvorschlag')}
    ${settingsBuyGroupHtml(data.st)}
    ${grpClose}
    ${settingsMoneyGroupsHtml(data)}
    ${settingsLinkGroupsHtml(data.nf)}
    ${settingsSystemGroupsHtml(data)}`;
}
/**
 * Heading above several settings groups; disappears when all groups below it are hidden.
 * @param {string} title heading text
 * @returns {string} HTML
 */
const settingsHead = (title) => `<div class="section-title" data-set-head><span>${title}</span></div>`;
/**
 * Search field at the top of the settings page (searches titles and contents of all groups).
 * @returns {string} HTML
 */
const settingsSearchHtml = () => `<div class="help-search card card-pad"><label class="help-q"><span aria-hidden="true">🔎</span>
  <input type="search" id="set-search" aria-label="Einstellung suchen" placeholder="Einstellung suchen" autocomplete="off"></label>
  <div class="muted small" id="set-search-none" hidden data-css="margin-top:6px">Keine Einstellung gefunden.</div></div>`;
/**
 * Devices section: printers & AMS, power, PV, NFC, scale.
 * @param {SettingsPageData} data
 * @returns {string} HTML
 */
function settingsDeviceGroupsHtml(data) { const { st } = data;
  return `${settingsHead('Geräte')}
    ${grpOpen('printer', '🖨', 'Drucker & ' + terms('Mehrfarb-Einheiten'),
      'Modell, IP, Zugangscode, ' + terms('Mehrfarb-Einheit') + ' mit Seriennummer und Kaufbeleg, automatisch buchen, Kamera',
    'printer_link,ams')}
    ${settingsPrinterGroupHtml(st, data.printers, data.units, data.hotends)}
    ${grpClose}
    ${grpOpen('power', '⚡', 'Strom & Steckdosen', 'Steckdosen (Shelly, Tasmota, FRITZ!DECT, Home Assistant), Leerlauf, Heiz-Warnung',
      'power_meter,heat_warning,humidity,homeassistant')}
    ${settingsPowerGroupHtml(data.pw, data.nf)}
    ${grpClose}
    ${grpOpen('pv', '☀️', 'PV-Anlage', 'Home Assistant: nur Netzstrom kostet voll', 'pv')}${pvSettingsHtml(st)}${grpClose}
    ${grpOpen('scale', '⚖', 'Waage', 'ESP32 mit Wägezelle und NFC-Leser', 'scale')}${scaleSettingsHtml()}${grpClose}${scaleKitSettingsGroupHtml()}`;
}
/**
 * Section costs & accounting: print costs as well as invoice details and text blocks (own group).
 * @param {SettingsPageData} data
 * @returns {string} HTML
 */
function settingsMoneyGroupsHtml(data) { const { st } = data;
  return `${settingsHead(feat('invoicing') ? 'Kosten & Buchhaltung' : 'Kosten')}
    ${grpOpen('costs', '💶', 'Druckkosten', 'Strompreis, Verbrauchsmaterial, Fehldruck-Aufschlag, Abschreibung, Trocknen')}
    ${settingsCostFormHtml(st, data.rates)}
    ${grpClose}
    ${grpOpen('invoice', '🧾', 'Rechnungen & Angebote', 'Absender, Steuernummer, Kleinunternehmer, Steuersätze, Bank, E-Rechnung, Textbausteine', 'invoicing')}
    ${feat('invoicing') ? testModeCardHtml() + invoiceBizSettingsHtml(st) + taxRateSettingsHtml() + chnlSettingsHtml() + invoiceTplSettingsHtml(st) : ''}
    ${grpClose}`;
}
/**
 * Section notifications & connections: notifications, email, Home Assistant, Spoolman, AI (content partly loaded later).
 * @param {NotifyConfig} nf notification settings
 * @returns {string} HTML
 */
function settingsLinkGroupsHtml(nf) {
  const loading = (id) => `<div id="${id}"><div class="empty">Lädt …</div></div>`;
  return `${settingsHead('Meldungen & Verbindungen')}
    ${grpOpen('notify', '🔔', 'Benachrichtigungen & E-Mail', 'ntfy, Telegram oder E-Mail, was gemeldet wird, Ruhezeit, Mailserver', 'notify,email')}
    ${settingsNotifyFormHtml(nf)}
    ${feat('email') && settingsIsAdminUser()
      ? `<div class="section-title"><span>E-Mail-Versand (Mailserver)</span></div>${loading('mail-settings')}` : ''}
    ${grpClose}
    ${grpOpen('homeassistant', '🏠', 'Home Assistant', 'Lager, Fächer, Drucker und Wartung als Sensoren', 'homeassistant')}${loading('ha-settings')}${grpClose}
    ${grpOpen('spoolman', '🧵', 'Spoolman-Schnittstelle', 'Klipper/Moonraker, OctoPrint, OrcaSlicer lesen Rollen und melden Verbrauch', 'spoolman')}
    ${loading('spoolman-settings')}${grpClose}
    ${grpOpen('ki', '🤖', 'KI', 'Bestellmails, Belege, Etiketten, Bot-Fragen, Preise: eigene KI, Claude oder OpenAI', grpAiNeeds(nf))}${loading('ki-settings')}${grpClose}`;
}
/**
 * Section system: data backup, disk space, model library.
 * @param {SettingsPageData} data
 * @returns {string} HTML
 */
function settingsSystemGroupsHtml(data) {
  return `${settingsHead('System')}${grpOpen('backup', '💾', 'Datensicherung & Export', 'Nächtliche Kopien, NAS, Zurückspielen, CSV')}
    ${settingsBackupGroupHtml(data.st, data.backups, data.pre)}
    ${grpClose}
    ${grpOpen('time', '🕒', 'Zeitzone', 'Tagesdatum, Nachtsicherung und Zeitpläne richten sich danach')}${settingsZoneHtml(data.st)}${grpClose}
    ${grpOpen('storage', '🗄', 'Speicherplatz', 'Freier Platz, was wie viel braucht, Aufräumen')}<div id="storage-settings"><div class="empty">Lädt …</div></div>${grpClose}
    ${grpOpen('libset', '🧊', 'Modell-Bibliothek', 'Ablageort ändern, vorhandene Ordner verknüpfen oder übernehmen',
      'library')}<div id="lib-settings"><div class="empty">Lädt …</div></div>${grpClose}`;
}
/** Hides headings with no visible group below them (up to the next heading). @returns {void} */
function settingsUpdateHeads() {
  /** @type {HTMLElement[]} */ ($$('[data-set-head]')).forEach((h) => {
    let el = /** @type {HTMLElement|null} */ (h.nextElementSibling), any = false;
    while (el && !el.hasAttribute('data-set-head')) {
      if (el.matches('.set-grp') && !el.hidden) any = true;
      el = /** @type {HTMLElement|null} */ (el.nextElementSibling);
    }
    h.hidden = !any;
  });
}
/**
 * Search: in a matching group, expand the sub-items that contain the search text.
 * @param {HTMLDetailsElement} grp
 * @param {string} q search text in lower case
 * @returns {void}
 */
function settingsOpenSubHits(grp, q) {
  /** @type {HTMLDetailsElement[]} */ ($$('.sub-fold', grp)).forEach((s) => { if ((s.textContent || '').toLowerCase().includes(q)) s.open = true; });
}
/** Is the search text in the title (header) of the group? @param {HTMLElement} d @param {string} q search text in lowercase @returns {boolean} */
function settingsGroupTitleHit(d, q) { return ((d.querySelector('summary') || {}).textContent || '').toLowerCase().includes(q); }
/**
 * Search on the settings page: groups whose title or content matches stay visible and expand.
 * Disabled groups (data-need) stay hidden; an empty search field restores the previous state.
 * @returns {void}
 */
function settingsWireSearch() {
  grpSubFoldAll(); // groups with several subsections: make the subsections collapsible (settings-groups.js)
  settingsUpdateHeads();
  const inp = /** @type {HTMLInputElement|null} */ ($('#set-search'));
  if (!inp) return;
  const groups = /** @type {HTMLDetailsElement[]} */ ($$('.set-grp'));
  const wasOpen = new Map(groups.map((d) => [d, d.open])), off = new Set(groups.filter((d) => d.hidden));
  inp.addEventListener('input', () => {
    const q = inp.value.trim().toLowerCase();
    let hits = 0;
    // If the search text is in a group's title, only that one expands; matches in other groups' content stay visible but closed (l2d2-10: "scale" opened account)
    const titleOnly = !!q && groups.some((d) => !off.has(d) && settingsGroupTitleHit(d, q));
    for (const d of groups) {
      if (off.has(d)) continue;
      const hit = !q || (d.textContent || '').toLowerCase().includes(q);
      d.hidden = !hit; if (hit) hits++;
      const openIt = q ? hit && (!titleOnly || settingsGroupTitleHit(d, q)) : !!wasOpen.get(d);
      d.open = openIt;
      if (q && openIt) settingsOpenSubHits(d, q);
    }
    const none = $('#set-search-none'); if (none) none.hidden = hits > 0;
    settingsUpdateHeads();
  });
}
/**
 * Print costs form with current rates per print hour.
 * @param {SettingsView} st
 * @param {CostRates} rates
 * @returns {string} HTML
 */
function settingsCostFormHtml(st, rates) { const num = settingsNum, real = legacyValue('consumablesSource', rates.consumables_source) === 'real';
  return `<form id="set-form" class="card card-pad">
      <div class="section-title" data-css="margin-top:0"><span>Druckkosten</span></div>
      <p class="muted small" data-css="margin:0 0 6px">Kaufpreis, Lebensdauer und Leistung je Drucker stehen unter <b>Drucker</b> (aufklappen: „Kosten dieses Druckers“).</p>
      <div class="form-grid">
        ${num('power_price', 'Strompreis (€/kWh)', st.power_price)}
        ${num('consumables_default_per_h', 'Verbrauchsmaterial-Pauschale (€/h)', st.consumables_default_per_h)}
        ${num('consumables_min_hours', 'Echte Kosten ab … Druckstunden', st.consumables_min_hours)}
        ${num('failure_markup_pct', 'Fehldruck-Aufschlag (%)', st.failure_markup_pct)}
        ${featSlim() ? '' : num('default_margin_pct', 'Marge bei Verkauf (%)', st.default_margin_pct, 'nur für Drucke mit Zweck „Verkauf“')}
        ${feat('quotation') ? `${num('quote_hourly_rate', 'Stundensatz Kalkulation (€)', st.quote_hourly_rate ?? 20, 'eigene Arbeit: Nacharbeit, Konstruktion')}
        ${featSlim() ? '' : settingsVatFieldHtml(st)}` : ''}
      </div>
      <div class="muted small" data-css="margin-top:8px">Aktuell pro Druckstunde: ${rates.per_printer?.length ? `<br>${analysisPrinterRatesHtml(rates.per_printer)}<br>`
        : `Abschreibung ${fmtEur(rates.depreciation_per_h)} · Strom ${fmtEur(rates.power_per_h)} · `}Verbrauchsmaterial ${fmtEur(rates.consumables_per_h)}
        (${real ? `aus ${fmtEur(rates.consumables_sum)} markierten Kosten / ${fmtNum(rates.consumables_hours, 1)} h` : `Pauschale, bisher ${fmtNum(
          rates.consumables_hours, 1)} h erfasst`}).
        Welche Kosten zählen, legst du bei ${featPageLink('#costs?cat=Verbrauchsmaterial', 'Kosten')} mit dem Haken „zählt zu den Druckkosten“ fest.</div>
${settingsDryingAndPriceHtml(st)}
      <button class="btn primary block" type="submit" data-css="margin-top:12px">Einstellungen speichern</button>
    </form>`;
}
/**
 * Drying section of the costs form.
 * @param {SettingsView} st
 * @returns {string} HTML
 */
function settingsDryingAndPriceHtml(st) { const num = settingsNum;
  return `
      <div class="section-title"><span>Trocknen</span></div>
      <div class="form-grid">
        <label class="field full">Feuchteempfindliche Materialien<input type="text" name="hygroscopic" value="${esc(st.hygroscopic || '')}"></label>
        ${num('drying_weeks', 'Hinweis nach … Wochen', st.drying_weeks)}
        ${num('ams_hum_max', terms('Mehrfarb-Einheit') + ' feucht ab … % Luftfeuchte', st.ams_hum_max ?? 40)}
        ${num('shelf_days', 'Ladenhüter: offen und unbenutzt seit … Tagen', st.shelf_days ?? 90)}
        <p class="full muted small" data-css="margin:0">Wochen je Material sind fest hinterlegt: TPU, PVA, PA 1 · PC 2 · PETG 4 · ASA/ABS 6; alles andere nach dem Wert oben.</p>
        <label class="field full">Über 65 °C getrocknet (hitzefester Deckel)<input type="text" name="hot_dry_materials" value="${esc(st.hot_dry_materials
          || 'ASA, ABS, PA, PC, PPS, PPA, PET-CF, PAHT')}"></label>
      </div>`;
}
/**
 * Group "purchasing & ordering": switches for the purchasing features, price check, lead time for the order suggestion.
 * @param {SettingsView} st
 * @returns {string} HTML
 */
function settingsBuyGroupHtml(st) {
  const num = settingsNum;
  const rows = FEAT_INFOS.filter((f) => featGroupOf(f) === 'purchasing').map((f) => featRowHtml(f, 'Einkauf')).join('');
  return `<div class="card card-pad"><div class="section-title" data-css="margin-top:0"><span>Was du im Einkauf nutzt</span></div>
      <p class="muted small" data-css="margin:0 0 6px">Dieselben Schalter wie unter Funktionen › Einkauf.</p>${rows}</div>
    <form id="buy-form" class="card card-pad" data-css="margin-top:10px">
      <div class="section-title" data-css="margin-top:0"><span>Preisprüfung</span></div>
      <div class="form-grid">
        <label class="check full"><input type="checkbox" name="price_check_enabled"${Number(st.price_check_enabled ?? 1) ? ' checked' : ''}> Preise auf dem
          Einkaufszettel automatisch prüfen</label>
        ${num('price_check_hours', 'höchstens alle … Stunden', st.price_check_hours)}
        ${num('default_shipping', 'Versand geschätzt (€), wenn unbekannt', st.default_shipping ?? 4.95)}
        <label class="check full"><input type="checkbox" name="price_ki"${Number(st.price_ki ?? 1)
          ? ' checked' : ''}> KI (Einstellungen › KI) liest Preise, wo der Shop sie nicht maschinenlesbar angibt (langsamer, nur im Hintergrund)</label>
      </div>
      ${suggestionSettingsHtml(st, num)}
      <button class="btn primary block" type="submit" data-css="margin-top:10px">Speichern</button></form>`;
}
/**
 * Form "global printer options" (book automatically, camera image, create spools, camera gate).
 * @param {SettingsView} st
 * @returns {string} HTML
 */
function settingsPrinterGlobalFormHtml(st) {
  const choice = st.multicolor_name || 'auto';
  const autoName = termsNameDetermine((state.printers || []).map((p) => p.model), 'auto');
  return `<form id="prn-global" class="card card-pad">
    <div class="form-grid">
      <label class="field full">Name der Mehrfarb-Einheit<select name="multicolor_name">
        ${[['auto', `Automatisch: ${autoName}`], ['ams', 'AMS'], ['cfs', 'CFS'], ['neutral', TERMS_NEUTRAL]]
          .map(([k, t]) => `<option value="${k}"${choice === k ? ' selected' : ''}>${esc(t)}</option>`).join('')}</select>
        <small class="muted">So heißt die Einheit in Reitern, Knöpfen, Hilfe und Meldungen. Automatisch: nur Bambu → AMS,
          nur Creality mit CFS → CFS, gemischt → Mehrfarb-Einheit.</small></label>
      <label class="check full"><input type="checkbox" name="auto_book"${Number(st.auto_book ?? 1)
        ? ' checked' : ''}> Druck beim Start automatisch buchen (die App zieht das Filament gleich ab, am Ende bewertest du nur noch)</label>
      <label class="check full"><input type="checkbox" name="snapshot"${Number(st.printer_snapshot ?? 1)
        ? ' checked' : ''}> Kamerabild bei Druckende und Pause mitschicken (am Drucker „LAN-Liveview“ einschalten)</label>
      <label class="check full"><input type="checkbox" name="rfid_autocreate"${Number(st.rfid_autocreate ?? 0)
        ? ' checked' : ''}> Unbekannte Bambu-Rollen (Chip im AMS) automatisch als neue Rolle anlegen</label>
      <label class="check full"><input type="checkbox" name="camera_gate"${Number(st.camera_gate ?? 1)
        ? ' checked' : ''}> Kamera schonen: pro Drucker nur eine Abfrage gleichzeitig, Pause nach Fehlern</label>
      ${settingsNum('camera_gap_s', 'Kamerabild höchstens alle … Sekunden', st.camera_gap_s ?? SETTINGS_CAMERA_SPACING_STANDARD, '1 bis 600')}
      <p class="muted small full" data-css="margin:0">Tablet, Zeitraffer, Telegram und Druckende-Foto teilen sich ein Bild je Drucker. Das schont
        Kameras, die nur wenige Verbindungen vertragen (z. B. H2C). Aus = jeder Aufruf fragt den Drucker selbst.</p>
    </div>
    <button class="btn" type="submit" data-css="margin-top:8px">Speichern</button>
  </form>`;
}
/**
 * Group printers: printer cards (collapsed from two printers on, with their AMS), global printer options, timelapse, quiet hours.
 * @param {SettingsView} st
 * @param {PrinterConfig[]} printers
 * @param {AmsUnit[]} units AMS units and holders
 * @param {AppHotend[]} [hotends] all hotends (section "installed hotends" per printer)
 * @returns {string} HTML
 */
function settingsPrinterGroupHtml(st, printers, units, hotends = []) {
  return `<p class="muted small" data-css="margin:0 2px 8px">Die App liest im Heimnetz mit, was ${terms('in der Mehrfarb-Einheit')} steckt und was jeder Drucker gerade macht. Sie
  steuert nichts,
    außer du schaltest unter Funktionen die Live-Steuerung ein (auf eigene Gefahr). Je Drucker wählst du den Typ: Bambu Lab (LAN), Klipper (Moonraker), OctoPrint
    oder PrusaLink. Zugangscode, API-Key und Passwort bleiben auf dem Rechner der App und werden nie angezeigt. Seriennummer und Kaufbeleg ${terms('der Mehrfarb-Einheiten')} stehen
    in der Karte
    ihres Druckers.</p>
    ${prnSetCardsHtml(printers, units, hotends)}
    <div class="btn-row" data-css="margin-bottom:12px"><button type="button" class="btn" id="prn-add">+ Weiteren Drucker hinzufügen</button>
      <button type="button" class="btn" data-uadd="">+ ${terms('Mehrfarb-Einheit')} / Halterung anlegen</button></div>
    ${settingsPrinterGlobalFormHtml(st)}
    ${settingsTimelapseFormHtml(st)}
    ${feat('quiet_hours') || feat('solar_printing') ? settingsQuietFormHtml(st, printers) : ''}${feat('status_light') ? '<div id="slight-card"></div>' : ''}`;
}
// minimum gap of the camera gate while nothing is set (same value as in lib/camera/camera-gate.js)
const SETTINGS_CAMERA_SPACING_STANDARD = 10;
// defaults of the timelapse while nothing is set (same values as on the server)
const SETTINGS_TIMELAPSE_DEFAULT_INTERVAL_S = 30;
const SETTINGS_TIMELAPSE_DEFAULT_KEEP_DAYS = 30;
/**
 * "Timelapse" form (only with the feature switched on).
 * @param {SettingsView} st
 * @returns {string} HTML
 */
function settingsTimelapseFormHtml(st) {
  return feat('timelapse') ? `<form id="tl-form" class="card card-pad" data-css="margin-top:10px">
      <div class="section-title" data-css="margin-top:0"><span>🎞 Zeitraffer</span></div><p id="tl-state" class="small muted wrap-any" data-css="margin:0 0 6px"></p>
      <p class="muted small" data-css="margin:0 0 6px">Während des Drucks ein Kamerabild alle paar Sekunden, am Ende ein kurzes Video (ca. 15 s) beim Druck und per
        Telegram. Braucht <b>ffmpeg</b>: Docker und das Home-Assistant-Add-on bringen es mit, unter Linux und Proxmox hilft <code>apt install ffmpeg</code>,
        unter Windows installierst du es selbst. Vorübergehend ca. 35–90 MB je 3-Stunden-Druck, das Video selbst 2–5 MB.</p>
      <div class="form-grid">${settingsNum('timelapse_interval', 'Bild alle … Sekunden', st.timelapse_interval ?? SETTINGS_TIMELAPSE_DEFAULT_INTERVAL_S)}${settingsNum(
        'timelapse_keep_days', 'Videos behalten (Tage)', st.timelapse_keep_days ?? SETTINGS_TIMELAPSE_DEFAULT_KEEP_DAYS)}</div>
      <button class="btn" type="submit" data-css="margin-top:8px">Speichern</button></form>` : '';
}
/**
 * Quiet hours form (all printers or per printer) and sun hours.
 * @param {SettingsView} st
 * @param {PrinterConfig[]} printers
 * @returns {string} HTML
 */
function settingsQuietFormHtml(st, printers) {
  const activePrinters = printers.filter((p) => p.active);
  const quiet = st.quiet_hours || {};
  return `<form id="quiet-form" class="card card-pad" data-css="margin-top:10px">
      <div class="section-title" data-css="margin-top:0"><span>🌙 Ruhezeiten und 🌞 Sonnenstunden</span></div>
      ${feat('quiet_hours')
        ? `<p class="muted small" data-css="margin:0 0 6px">Zeiten, in denen nicht gedruckt werden soll (z. B. nachts im Nebenraum). Der Zeitplan der Warteschlange legt keinen
          Druck hinein, und startet ein Druck darin, kommt ein Hinweis. Mehrere Zeiten mit Komma, z. B. „22:00-07:00, 13:00-15:00“.</p>
      <div class="form-grid"><label class="field full">Alle Drucker<input name="q_all" value="${esc(quiet.all || '')}" placeholder="z. B. 22:00-07:00"></label>
        ${activePrinters.filter((p) => activePrinters.length > 1 || quiet[p.id]).map((p) => `<label class="field">${esc(
          p.name)} <small class="muted">leer = wie alle</small><input name="q_${p.id}" value="${esc(quiet[p.id] || '')}"></label>`).join('')}</div>` : ''}
      ${feat('solar_printing')
        ? `<label class="field full" data-css="margin-top:8px">Sonnenstunden (meist mit PV-Überschuss)
          <small class="muted">für Drucke ab 2 h</small><input name="pv_window" value="${esc(st.pv_window || '')}" placeholder="10:00-16:00"></label>` : ''}
      <button class="btn" type="submit" data-css="margin-top:8px">Speichern</button></form>`;
}
/**
 * "QR codes and NFC" section: the address that goes into new lids, compartment labels and NFC chips.
 * @param {SettingsView} st
 * @returns {string} HTML
 */
function settingsQrBaseHtml(st) {
  return `<div class="section-title"><span>QR-Codes und NFC</span></div>
    <div class="card card-pad">
      <p class="muted small" data-css="margin-top:0">Diese Adresse kommt in alle <b>neuen</b> QR-Deckel, Fach-Etiketten und NFC-Chips. Am besten ein Name, der sich
        nie ändert, z. B. <code>https://layerholm.meinname.ddnss.de</code> oder <code>http://layerholm.home</code>, keine IP (die kann sich ändern). Leer = die
        Adresse, unter der die App gerade geöffnet ist (jetzt: <code>${esc(
            location.origin)}</code>). Bereits gedruckte Deckel behalten ihre Adresse; der Scanner in der App liest alle.</p>
      <div class="row" data-css="gap:8px;flex-wrap:wrap"><input type="text" id="qr-base" value="${esc(st.qr_base || '')}" placeholder="${esc(
        location.origin)}" data-css="flex:1;min-width:220px"><button type="button" class="btn primary" id="qr-base-save">Speichern</button></div>
      <div class="small muted" id="qr-base-hint" data-css="margin-top:6px">${st.qr_base ? `Neue Codes: <code>${esc(String(st.qr_base).toUpperCase())}/R/7</code>` : ''}</div>
    </div>`;
}
/**
 * Group storage: label printer, own fields, QR address, storage locations, AMS, empty spools, barcodes.
 * @param {SettingsPageData} options
 * @returns {string} HTML
 */
function settingsStockGroupHtml({ st, units, qrCodes, parts: partList, hotends }) {
  return `${feat('label_printer') && settingsIsAdminUser()
    ? '<div class="section-title"><span>Etikettendrucker</span></div><div id="lp-settings"><div class="empty">Lädt …</div></div>' : ''}
    ${feat('custom_fields') && settingsIsAdminUser() ? `<div class="section-title"><span>Eigene Felder</span></div>${xfSettingsHtml()}` : ''}
    ${settingsQrBaseHtml(st)}
    <div class="section-title"><span>Lagerorte</span><span>${state.locations.length + state.accessoryLocations.length}</span></div>
    <p class="muted small" data-css="margin:0 2px 6px">„trocken“ = Trockenschrank, dort gibt es keinen Trocknen-Hinweis. Über ✎ legst du fest, wie viele Rollen
      hineinpassen, ob der Ort in einem anderen liegt (z. B. Probenfach im Filamentregal) und welche QR-Etiketten (z. B. K-2) zu ihm führen.
      Die Art „Zubehör und Ersatzteile“ (z. B. Schublade der Panda-Station)
      nimmt kein Filament auf; dort lagern Düsen und Kleinteile.</p>
    <div class="card" id="loc-list">${locTree(true).map(({ l, depth }) => settingsLocationRowHtml(l, depth, qrCodes, { parts: partList, hotends })).join('')}</div>
    <button class="btn block" id="loc-add">+ Lagerort anlegen</button>

    ${settingsAmsUnitsHtml(units)}

    ${settingsTareFormHtml()}
    <div class="section-title"><span>Gemerkte Strichcodes</span></div>
    <div class="card card-pad"><p class="muted small" data-css="margin-top:0">Karton-Strichcodes und eingetippte Nummern, die einer Sorte zugeordnet sind.</p>
      <button type="button" class="btn" id="set-codes">Ansehen / falsche löschen</button></div>
    ${profSettingsHtml()}`;
}
/**
 * Row of a storage location with occupancy, parent location, QR labels, "dry" and buttons.
 * @param {StorageLocation} l
 * @param {number} depth depth in the tree
 * @param {LabelCode[]} qrCodes QR compartment codes
 * @param {{ parts?: WbPart[], hotends?: AppHotend[] }} [body] small parts and nozzles (for locations only for accessories and spare parts)
 * @returns {string} HTML
 */
function settingsLocationRowHtml(l, depth, qrCodes, body = {}) {
  if (l.only_accessories) return settingsAccessoriesLocationRowHtml(l, depth, qrCodes, body);
  const u = locUsage(l.name);
  const parent = locById(l.parent_id);
  const qr = qrCodes.filter((c) => c.location === l.name).map((c) => c.code);
  const slots = l.only_status === 'sample' ? 0 : l.parent_slots ?? 1; // sample drawer counts separately in the parent location
  const sub = [parent ? `liegt in ${parent.name} · belegt ${slots === 0 ? 'keinen Platz' : `${slots} ${slots === 1 ? 'Platz' : 'Plätze'}`}` : '',
    u.cap !== null ? `${u.used} von ${u.cap} belegt` : `${u.direct} ${u.direct === 1 ? 'Rolle' : 'Rollen'}${u.kids ? ` + ${u.kids} Platz für Unterorte` : ''}`,
    locationsSamplesText(u),
    qr.length ? `QR: ${qr.join(', ')}` : '', feat('storage_rules') ? locationsRuleText(l) : ''].filter(Boolean).join(' · ');
  return `
      <div class="item"${settingsLocationMoveIn(depth)}>
        <span class="grow"><b>${depth ? '› ' : ''}${esc(l.name)}</b><div class="line2">${esc(sub)}</div>${u.cap !== null ? locationsCapBar(u) : ''}</span>
        <label class="check small"><input type="checkbox" data-dry="${l.id}"${locationIsDry(l) ? ' checked' : ''}> trocken</label>
        <button class="icon-btn" data-ren="${l.id}" aria-label="Bearbeiten">${ICON.edit}</button>
        <button class="icon-btn" data-ldel="${l.id}" aria-label="Löschen">${ICON.trash}</button>
      </div>`;
}
/** Indentation of a storage location row in the tree as a data-css attribute (empty without depth). @param {number} depth @returns {string} */
const settingsLocationMoveIn = (depth) => (depth ? ` data-css="padding-left:${12 + depth * PAGES_INDENT_PX_PER_LEVEL}px"` : '');
/**
 * Row of a storage location only for accessories and spare parts: what is stored there (small parts, nozzles), no filament, no occupancy.
 * @param {StorageLocation} l
 * @param {number} depth depth in the tree
 * @param {LabelCode[]} qrCodes QR compartment codes
 * @param {{ parts?: WbPart[], hotends?: AppHotend[] }} body small parts and nozzles
 * @returns {string} HTML
 */
function settingsAccessoriesLocationRowHtml(l, depth, qrCodes, body) {
  const parent = locById(l.parent_id);
  const partList = (body.parts || []).filter((p) => p.location === l.name).length;
  const nozzles = (body.hotends || []).filter((h) => h.location === l.name).length;
  const qr = qrCodes.filter((c) => c.location === l.name).map((c) => c.code);
  const sub = ['Zubehör und Ersatzteile, kein Filament', parent ? `liegt in ${parent.name}` : '', `${partList} ${partList === 1 ? 'Kleinteil' : 'Kleinteile'}`,
    `${nozzles} ${nozzles === 1 ? 'Düse' : 'Düsen'}`, qr.length ? `QR: ${qr.join(', ')}` : ''].filter(Boolean).join(' · ');
  return `
      <div class="item"${settingsLocationMoveIn(depth)}>
        <span class="grow"><b>${depth ? '› ' : ''}${esc(l.name)}</b><div class="line2">${esc(sub)}</div></span>
        <button class="icon-btn" data-ren="${l.id}" aria-label="Bearbeiten">${ICON.edit}</button>
        <button class="icon-btn" data-ldel="${l.id}" aria-label="Löschen">${ICON.trash}</button>
      </div>`;
}
/**
 * AMS in storage: only a hint with a jump to the printer (the units with serial number and purchase receipt are listed there). If the
 * "printers" group is hidden (features "printer_link" and "ams" off), the list stays here.
 * @param {AmsUnit[]} units
 * @returns {string} HTML
 */
function settingsAmsUnitsHtml(units) {
  if (!feat('printer_link') && !feat('ams')) return prnSetAmsListHtml(units, null, terms('Mehrfarb-Einheiten'));
  return `<div class="section-title"><span>${terms('Mehrfarb-Einheiten')}</span><span>${units.length}</span></div>
    <p class="muted small" data-css="margin:0 2px 6px">Rollen ${terms('in der Mehrfarb-Einheit')} zählen zum Lager
      (Filter „${terms('In der Mehrfarb-Einheit')}“ in der Lagerliste, „Wo ist noch
    Platz?“). Die Einheiten
      selbst (Typ, Fächer, Seriennummer, Kaufbeleg, Defekt melden) stehen beim jeweiligen Drucker: ${jumpLinkHtml('Einstellungen › Drucker & ' + terms('Mehrfarb-Einheiten'),
      'printer')}.</p>`;
}
/**
 * Note "Not tested on a real device." for the selected unit type (empty for a tested type and for "external", which is only a holder).
 * @param {string} type unit type
 * @returns {string} HTML or ''
 */
function settingsUnitHintHtml(type) {
  return type === 'Extern' ? '' : termsUncheckedHtml('unit', type);
}
/**
 * Form of an AMS unit: name, type, slots, serial number, printer; for existing units a "purchase receipt" button.
 * @param {Partial<AmsUnit>} u
 * @param {PrinterConfig[]} activePrinters printers in operation
 * @param {string[]} types selectable types
 * @param {number} defaultSlots slots of a new unit
 * @returns {string} HTML
 */
function settingsAmsUnitFormHtml(u, activePrinters, types, defaultSlots) {
  const type = u.type || 'AMS 2 Pro';
  const receipt = u.id && feat('purchase_receipts')
    ? '<button type="button" class="btn sm full" data-amskb data-leave>🧾 Kaufbeleg (Datum, Händler, Preis, Garantie, Datei)</button>' : '';
  return `<div class="form-grid">
        ${formFieldHtml({ k: 'name', l: 'Name', req: true, full: true }, u.name)}
        <label class="field">Typ<select name="type">${types.map((t) => `<option${t === type ? ' selected' : ''}>${t}</option>`).join('')}</select></label>
        ${formFieldHtml({ k: 'slots', l: 'Fächer', type: 'number' }, u.slots ?? defaultSlots)}
        <p class="full" data-typhinweis data-css="margin:0">${settingsUnitHintHtml(type)}</p>
        <label class="field full">Seriennummer <small class="muted">steht unten an der Einheit; meldet der Drucker sie, trägt die App sie selbst
          ein</small><input type="text" name="serial" value="${esc(u.serial || '')}" maxlength="40" autocomplete="off" spellcheck="false"></label>
        ${activePrinters.length > 1 ? `<label class="field full">Gehört zu Drucker<select name="printer_id">${activePrinters.map((p) => `<option value="${p.id}"${(u.printer_id
          ?? activePrinters[0].id) === p.id ? ' selected' : ''}>${esc(p.name)}</option>`).join('')}</select></label>` : ''}
        ${receipt}
      </div>`;
}
/**
 * Form for empty spool weight per manufacturer and spool size.
 * @returns {string} HTML
 */
function settingsTareFormHtml() {
  return `<div class="section-title"><span>Leerspulen</span></div>
    <form id="tare-form" class="card card-pad">
      <p class="muted small" data-css="margin-top:0">Gewicht der leeren Spule je Hersteller. Beim Wiegen zieht die App es automatisch ab („Mit Spule gewogen“). Große
        Rollen (z. B. 3 kg oder 5 kg) haben eine eigene Zeile, weil ihre Spule viel mehr wiegt. Ist kein eigener Wert eingetragen, nimmt die App den häufigsten Wert
        aus der Filament-Datenbank für genau diese Größe (grau im Feld). Ein selbst gewogener Wert hat immer Vorrang. Einzelne Rollen mit anderer Spule bekommen beim
        Bearbeiten einen eigenen Wert.</p>
      <div class="form-grid">${(state.tare || []).map((t, i) => `<label class="field">${esc(t.manufacturer)}${(t.weight_g || DEFAULT_SPOOL_G) !== DEFAULT_SPOOL_G
        ? ` <b>· ${fmtWeight(t.weight_g)} Rolle</b>` : ''} <small class="muted">${t.spools ? `${t.spools} ${t.spools === 1 ? 'Rolle' : 'Rollen'}` : ''}</small>
        <input type="text" ${QUANTITY_ATTRS} name="t${i}" value="${numberText(t.own)}" placeholder="${t.db != null
          ? `${fmtNum(t.db)} g aus Filament-Datenbank` : 'noch nicht gewogen'}">${t.db != null && t.own == null && t.db_variants > 1
            ? '<small class="muted">mehrere Spulenarten bekannt, im Zweifel einmal wiegen</small>' : ''}</label>`).join('')}</div>
      <button class="btn block" type="submit" data-css="margin-top:12px">Leerspulen speichern</button>
    </form>`;
}
/** Group power: smoke detector, outlets, idle, Shelly Cloud. @param {PowerConfig} pw @param {NotifyConfig} nf @returns {string} */
function settingsPowerGroupHtml(pw, nf) {
  return `${feat('smoke_alarm') ? `<form id="smoke-form" class="card card-pad" data-css="margin-bottom:10px">
      <div class="section-title" data-css="margin-top:0"><span>🔥 Rauch- und Temperaturmelder</span></div>
      <p class="warn-txt small" data-css="margin:0 0 6px">` +
        `Zusatz, kein Ersatz für echte Rauchmelder. Schlägt ein Melder an, schaltet die App alle Drucker- und Trockner-Steckdosen aus und meldet sich sofort.</p>` +
        `<p class="muted small">⚠ ${TERMS_UNCHECKED}</p>${settingsEvSmokeReachHtml(nf)}
      <label class="field full">Melder in Home Assistant <small class="muted">(Entitäten, mit Komma)</small>` +
        `<input name="entities" id="smoke-ent" placeholder="binary_sensor.rauchmelder_werkstatt" autocomplete="off" spellcheck="false"></label>
      <label class="field full">Gilt als Alarm, wenn der Zustand … ist<input name="states" id="smoke-states" placeholder="on, detected, smoke, alarm, triggered"></label>
      <div class="btn-row"><button type="submit" class="btn primary">Speichern</button><button type="button" class="btn" id="smoke-test">Jetzt abfragen</button></div>
      <div class="small muted" id="smoke-out" data-css="margin-top:6px"></div></form>` : ''}
    ${settingsOutletFormHtml(pw)}
    ${settingsIdleFormHtml()}${heatSettingsHtml()}
    ${settingsShellyCloudFormHtml()}`;
}
/**
 * Outlets form with instructions and credentials.
 * @param {PowerConfig} pw
 * @returns {string} HTML
 */
function settingsOutletFormHtml(pw) {
  return `<form id="pw-form" class="card card-pad">
      <div class="section-title" data-css="margin-top:0"><span>Steckdosen</span></div>
      <p class="muted small" data-css="margin-top:0">` +
        `Steckdosen mit Strommessung liefern den Strom je Druck (Drucker-Dose) und je Trocknen (Dosen ${terms('der Mehrfarb-Einheiten')}),
        Du siehst ihn in den Meldungen und in der Fächer-Ansicht.
        Steckdosen ohne Messung kann die App nur schalten. Das lief bisher nur mit nachgebauten Steckdosen.<br>Die App schaltet die ` +
          `Drucker-Dose nur, wenn du es bei „Leerlauf“ erlaubst oder selbst tippst. Notfall-Knopf und Rauchmelder schalten sie auch ab.<br>` +
            `Welche Dose zu welcher ${
              terms('Mehrfarb-Einheit')} gehört, erkennt die App selbst, sobald eine Einheit allein trocknet (Meldung „Steckdose erkannt“). Du kannst es hier
            auch von Hand ` +
              `wählen.</p>
      <label class="field">` +
        `Steckdosen (eine pro Zeile oder mit Komma)<textarea name="strips" rows="4" ` +
          `placeholder="192.168.1.50&#10;tasmota:192.168.1.51&#10;fritz&#10;ha:sensor.drucker_leistung|switch.drucker" autocomplete="off" spellcheck="false">${esc(pw.strips.join(
            '\n'))}</textarea></label>
      <details class="small" data-css="margin-top:6px"><summary>Welche Steckdosen gehen? So trägst du sie ein</summary>
        <table class="outlet-kinds" data-css="margin-top:6px"><tbody>${settingsOutletKindRows().join('')}</tbody></table>
      </details>
      ${settingsPowerAccessHtml()}
      <div id="pw-outlets" class="small" data-css="margin-top:8px"></div>
      <div class="btn-row" data-css="margin-top:12px"><button class="btn" type="button" id="pw-scan">↻ Dosen abfragen</button>` +
        `<button class="btn" type="button" id="pw-ha-pick">🏠 Aus Home Assistant wählen</button><button class="btn primary" type="submit">Speichern</button></div>
    </form>`;
}
/** Explanation row per outlet type; Home Assistant first as soon as credentials exist (then it is the central route). */
const SETTINGS_OUTLET_KIND_ROWS = {
  ha: '<tr><td><b>Home Assistant</b>: jede Steckdose, die HA kennt (Zigbee, TP-Link Tapo/Kasa, Eve, myStrom, Shelly …)</td><td>Am einfachsten über <b>🏠 Aus Home ' +
    'Assistant wählen</b>. Von Hand mit Messung: <code>ha:sensor.drucker_leistung</code> (Leistung in W), dazu nach Wunsch <code>|sensor.drucker_energie</code> (kWh) und ' +
      '<code>|switch.drucker</code> zum Schalten. Ohne Messung: <code>ha:switch.drucker</code> (auch <code>light.</code> und <code>input_boolean.</code>). ' +
      'Zugang unten eintragen (als Home-Assistant-Add-on nicht nötig).</td></tr>',
  shelly: '<tr><td><b>Shelly</b> (Plug S, Plus, Pro, Leisten; Gen2 oder neuer, mit oder ohne Messung)</td><td><code>192.168.1.50</code>: ' +
    'IP-Adresse, alle Dosen der Leiste erscheinen einzeln</td></tr>',
  tasmota: '<tr><td><b>Tasmota</b> (z. B. Nous A1T, Athom, mit oder ohne Messung)</td><td><code>tasmota:192.168.1.51</code></td></tr>',
  fritz: `<tr><td><b>FRITZ!DECT 200/210</b></td><td><code>fritz</code> = alle Steckdosen der FRITZ!Box, oder einzeln
    <code>fritz:11630 0123456</code> (AIN). Zugang unten eintragen.</td></tr>`,
};
/**
 * Rows of the explanation table in a sensible order.
 * @returns {string[]} HTML rows
 */
function settingsOutletKindRows() {
  const settings = state.settings || {};
  const haFirst = !!(settings.ha_url && settings.ha_token_set);
  const order = haFirst ? ['ha', 'shelly', 'tasmota', 'fritz'] : ['shelly', 'tasmota', 'fritz', 'ha'];
  // per type the note "Not tested on a real device." (Shelly is tested, then empty)
  return order.map((kind) => {
    const hint = termsUncheckedHtml('outlet', kind);
    return hint ? SETTINGS_OUTLET_KIND_ROWS[kind].replace(/<\/td><\/tr>$/, `<br>${hint}</td></tr>`) : SETTINGS_OUTLET_KIND_ROWS[kind];
  });
}

/**
 * Credentials for FRITZ!Box and Home Assistant (passwords are never shown).
 * @returns {string} HTML
 */
function settingsPowerAccessHtml() {
  const s = state.settings;
  return `<details class="small" data-css="margin-top:6px" id="pw-access"><summary>Zugänge (FRITZ!Box, Home Assistant)</summary>
        <div class="form-grid" data-css="margin-top:6px">
          <label class="field">FRITZ!Box-Adresse<input type="text" name="fritz_host" value="${esc(s.fritz_host
            || '')}" placeholder="fritz.box" autocomplete="off" spellcheck="false"></label>
          <label class="field">FRITZ!Box-Benutzer<input type="text" name="fritz_user" value="${esc(s.fritz_user
            || '')}" placeholder="z. B. layerholm" autocomplete="off" spellcheck="false"></label>
          <label class="field full">FRITZ!Box-Passwort <small class="muted">(eigener Benutzer mit Recht „Smart Home“ empfohlen)</small>` +
            `<input type="password" name="fritz_pass" autocomplete="new-password" placeholder="${s.fritz_pass_set ? 'gespeichert, leer lassen' : ''}"></label>
          <label class="field full">Home Assistant: Adresse<input type="text" name="ha_url" value="${esc(s.ha_url
            || '')}" placeholder="http://192.168.178.50:8123" autocomplete="off" spellcheck="false"></label>
          <label class="field full">Home Assistant: langlebiger Zugangsschlüssel <small class="muted">(HA › Profil › Sicherheit)</small>` +
            `<input type="password" name="ha_token" autocomplete="new-password" placeholder="${s.ha_token_set ? 'gespeichert, leer lassen' : 'eyJhbGciOi…'}"></label>
          <p class="full muted small" data-css="margin:0">` +
            `Passwort und Schlüssel bleiben auf dem Rechner der App und die App zeigt sie nicht wieder an. Home Assistant gilt auch für die PV-Anlage.</p>
          ${settingsEvAccessDeleteHtml(s)}</div>
      </details>`;
}
/**
 * Idle form (hint, automatically off).
 * @returns {string} HTML
 */
function settingsIdleFormHtml() {
  return `<form id="idle-form" class="card card-pad" data-css="margin-top:8px">
      <div class="section-title" data-css="margin-top:0"><span>Leerlauf: Drucker an, aber kein Druck</span></div>
      <div class="form-grid">
        <label class="field">Hinweis nach (min)<input type="number" inputmode="numeric" name="min" min="5" value="30"></label>
        <label class="field">Automatisch aus nach (min)<input type="number" inputmode="numeric" name="off_min" min="10" value="60"></label>
        <label class="check full"><input type="checkbox" name="off"> Drucker-Dose nach dieser Zeit automatisch ausschalten</label>
        <p class="full muted small" data-css="margin:0">${TERMS_UNCHECKED_IDLE_OFF} Nie, solange er druckt,
          ${terms('eine Mehrfarb-Einheit')} trocknet (das braucht den Drucker-Strom) oder eine Düse, das Bett oder ein anderer Heizer über 50 °C liegt. Von selbst schaltet die App
          nur aus, wenn der Drucker seinen Zustand und alle Temperaturen meldet (über PrusaLink geht das nicht). In der Telegram-Meldung gibt es außerdem Knöpfe
          „ausschalten“ / „wieder einschalten“. Die App meldet den Leerlauf immer, solange unter Benachrichtigungen „Drucker im Leerlauf“ angehakt ist.</p>
      </div>
      <div id="idle-state" class="small muted" data-css="margin-top:6px"></div>
      <button class="btn block" type="submit" data-css="margin-top:10px">Leerlauf speichern</button>
    </form>`;
}
/**
 * Form for the one-time import of old power data from the Shelly Cloud.
 * @returns {string} HTML
 */
function settingsShellyCloudFormHtml() {
  return `<form id="cloud-form" class="card card-pad" data-css="margin-top:8px">
      <div class="section-title" data-css="margin-top:0"><span>Alte Stromdaten aus der Shelly Cloud</span></div>
      <p class="muted small" data-css="margin:0 0 6px">Einmalig holen, für die Zeit vor der eigenen Aufzeichnung.</p>
      <p class="muted small" data-css="margin-top:0">` +
        `Shelly-App › Benutzereinstellungen › Cloud-Autorisierungsschlüssel: dort stehen Server und Schlüssel. Der Schlüssel bleibt auf dem Rechner der App und wird nie an den ` +
          `Browser zurückgegeben.</p>
      <div class="form-grid">
        <label class="field full">Server<input type="text" name="server" placeholder="shelly-136-eu.shelly.cloud" autocomplete="off" spellcheck="false"></label>
        <label class="field full">Schlüssel<input type="password" name="key" autocomplete="new-password"></label>
        <label class="field">Ab Datum<input type="date" name="from" value="2024-01-01"${dateAttrs()}></label>
      </div>
      <div id="cloud-state" class="small" data-css="margin-top:6px"></div>
      <div class="btn-row" data-css="margin-top:10px"><button class="btn" type="submit">Speichern</button><button class="btn" type="button" id="cloud-test">Testen</button>` +
        `<button class="btn primary" type="button" id="cloud-import">Importieren</button>${secretDeleteHtml('cloud-key', 'Schlüssel löschen', false)}</div>
    </form>`;
}
/**
 * Attributes of a channel box: only the selected channel is visible.
 * @param {NotifyConfig} nf
 * @param {string} channel channel (ntfy, telegram, email)
 * @returns {string} HTML-Attribute
 */
const settingsNotifyChannelBox = (nf, channel) => `data-nfbox="${channel}"${nf.channel === channel ? '' : ' hidden'}`;
/**
 * Channel ntfy: topic and server.
 * @param {NotifyConfig} nf
 * @returns {string} HTML
 */
function settingsNtfyBoxHtml(nf) {
  return `<div ${settingsNotifyChannelBox(nf, 'ntfy')}>
        <p class="muted small" data-css="margin-top:0">Installiere die App <b>ntfy</b>` +
          ` (Android: Play Store, iPhone: App Store). Tippe dort auf „+“ und trag diesen Namen als Thema ein. Wer den Namen kennt, kann mitlesen.</p>
        <div class="form-grid">
          <label class="field full">Thema<span class="hexrow"><input type="text" name="ntfy_topic" value="${esc(
            nf.ntfy_topic)}" placeholder="z. B. layerholm-x7k2q9" autocomplete="off" spellcheck="false"><button type="button" class="btn sm" id="nf-rand">Zufällig</button>` +
              `</span></label>
          <label class="field full">Server <small class="muted">(nur ändern, wenn du ntfy selbst betreibst)</small><input type="text" name="ntfy_server" value="${esc(
            nf.ntfy_server)}"></label>
        </div>
      </div>`;
}
/**
 * Email in the notifications (only with the "email" feature): as its own channel or in addition to ntfy/Telegram, plus the recipient.
 * Sits outside the channel boxes; settingsEvWireNotify shows or hides the parts depending on the channel.
 * @param {NotifyConfig} nf
 * @returns {string} HTML
 */
function settingsEmailBoxHtml(nf) {
  if (!feat('email')) return '';
  const extra = ['ntfy', 'telegram'].includes(nf.channel);
  return `<div data-nfmail>${settingsEvMailNoteHtml(nf)}
        <label class="check full" data-nfmail="extra"${extra ? '' : ' hidden'}>
          <input type="checkbox" name="email_extra"${nf.email_extra ? ' checked' : ''}> Meldungen zusätzlich per E-Mail</label>
        <div data-nfmail="to"${nf.channel === 'email' || (extra && nf.email_extra) ? '' : ' hidden'}>
          <p class="muted small" data-css="margin:6px 0">Die Mail hat die Meldung als Betreff, ein Kamerabild hängt an. Bei ntfy und Telegram geht sie zusätzlich
            zur Meldung raus, Ruhezeit und Meldungsarten gelten für beide. Den Mailserver richtest du unten unter „E-Mail-Versand“ ein.</p>
          <div class="form-grid"><label class="field full">Meldungen an<input type="email" name="email_to" value="${esc(nf.email_to
            || '')}" placeholder="leer = Absender-Adresse" autocomplete="off"></label></div>
        </div>
      </div>`;
}
/**
 * Form notifications: channel choice, channel settings, notification types.
 * @param {NotifyConfig} nf
 * @returns {string} HTML
 */
function settingsNotifyFormHtml(nf) {
  const channels = [['off', 'Aus'], ['ntfy', 'ntfy'], ['telegram', 'Telegram'], ...(feat('email') ? [['email', 'E-Mail']] : [])];
  return `<form id="nf-form" class="card card-pad">
      <span class="seg block-seg" data-css="margin-bottom:10px">${channels.map(([k, t]) => `<button type="button" data-nfch="${k}" class="${nf.channel === k
        ? 'on' : ''}">${t}</button>`).join('')}</span>
      ${settingsNtfyBoxHtml(nf)}
      ${settingsTelegramBoxHtml(nf)}
      ${settingsEmailBoxHtml(nf)}
      ${settingsNotifyTypesHtml(nf)}
      ${nf.last_error ? `<div class="small bad-txt" data-css="margin-top:8px">Letzter Fehler: ${esc(nf.last_error)}</div>` : ''}
      <div class="btn-row" data-css="margin-top:12px"><button class="btn primary" type="submit">Speichern</button>` +
        `<button class="btn" type="button" id="nf-test"${nf.channel === 'off' ? ' disabled' : ''}>Testnachricht senden</button></div>
    </form>`;
}
/**
 * Channel Telegram: bot token, find chat, commands, group.
 * @param {NotifyConfig} nf
 * @returns {string} HTML
 */
function settingsTelegramBoxHtml(nf) {
  return `<div ${settingsNotifyChannelBox(nf, 'telegram')}>
        <p class="muted small" data-css="margin-top:0">In Telegram <b>@BotFather</b> öffnen → <code>/newbot</code>` +
          ` → Namen vergeben → den angezeigten Token hier eintragen und speichern. Dann deinem neuen Bot einmal „Hallo“ schreiben und hier „Chat finden“ tippen.</p>
        <div class="form-grid">
          <label class="field full">Bot-Token<input type="password" name="tg_token" value="" autocomplete="new-password" placeholder="${nf.tg_token_set
            ? 'gespeichert, leer lassen' : '123456789:ABC…'}"></label>
          <div class="field full">Chat<span class="hexrow"><span class="grow small">${nf.tg_chat ? `✓ ${esc(nf.tg_name || 'gefunden')} <span class="muted">(${esc(
            nf.tg_chat)})</span>` : '<span class="muted">noch nicht gefunden</span>'}</span><button type="button" class="btn sm" id="nf-tgfind">Chat finden</button></span></div>
        </div>${settingsEvTokenDeleteHtml(nf)}
        <p class="muted small" data-css="margin:8px 0 0">Du kannst dem Bot auch schreiben: <b>/hilfe</b>` +
          ` zeigt alle Befehle (/bestand, /rolle, /ams, /drucker, /bild, /angebote, /warenkorb, /knapp, /kosten). „Wo ist PETG schwarz?“ oder „petg schwarz“ sucht ` +
            `sofort. Andere Fragen beantwortet die KI (eine eigene braucht ca. 1 Minute).${feat('tg_file')
              ? ' Eine geslicte Druckdatei (bis 20 MB) an den Bot geschickt landet in der Warteschlange.' : ''}</p>
        ${feat('tg_group') ? settingsTelegramGroupHtml(nf) : ''}
      </div>`;
}
/**
 * State of the Telegram group: set up (with selection), reported (adopt) or none.
 * @param {NotifyConfig} nf
 * @returns {string} HTML
 */
function settingsTelegramGroupStateHtml(nf) {
  if (nf.tg_group) {
    return `<div class="small">✓ <b>${esc(nf.tg_group_name || 'Gruppe')}</b></div>
            <div class="field full" data-css="margin-top:6px">In die Gruppe schicken:</div>${SETTINGS_EV_GROUP_SAFETY_HTML}
            ${settingsEvSwitchableKinds(nf).map(([k, l]) => `<label class="check full"><input type="checkbox" data-tgtype="${k}"${(nf.tg_group_types || []).includes(k)
              ? ' checked' : ''}> ${esc(l.replace(' (mit Knöpfen zum Buchen)', ''))}</label>`).join('')}
            <div class="btn-row" data-css="margin-top:6px"><button type="button" class="btn sm" id="tgg-save">Auswahl speichern</button>` +
              `<button type="button" class="btn sm" id="tgg-del">Gruppe entfernen</button></div>`;
  }
  if (nf.tg_group_pending) {
    const pending = nf.tg_group_pending;
    return `<div class="small">Gemeldet: <b>${esc(pending.title)}</b> <span class="muted">(Chat-ID ${esc(pending.chat)}, ${esc(new Date(pending.at).toLocaleString(
      'de-DE'))})</span>. Übernimm nur, wenn du selbst gerade /gruppe geschrieben hast.</div>
            <div class="btn-row" data-css="margin-top:6px"><button type="button" class="btn sm primary" id="tgg-ok">Übernehmen</button></div>`;
  }
  return '<div class="muted small">Noch keine Gruppe gemeldet.</div>';
}
/**
 * Telegram group box with instructions.
 * @param {NotifyConfig} nf
 * @returns {string} HTML
 */
function settingsTelegramGroupHtml(nf) {
  return `<div class="card card-pad" data-css="margin-top:10px" id="tg-group-box"><b>Telegram-Gruppe</b> <span class="muted small">(z. B. Familie oder Werkstatt)</span>
          <p class="muted small" data-css="margin:4px 0">Bot in die Gruppe holen (Gruppe › Mitglieder hinzufügen › Bot suchen), dort
            <b>selbst</b> <code>/gruppe</code> schreiben (von deinem eigenen Telegram-Konto) und hier bestätigen. In der Gruppe gehen /drucker, /bestand, /rolle,
            /ams, /warteschlange, /knapp und /wuensche, aber Kamerabild, Kosten, Protokoll und KI gibt es dort nicht. Ausgewählte Meldungen kommen zusätzlich dorthin,
            ohne Knöpfe zum Buchen.</p>
          ${settingsTelegramGroupStateHtml(nf)}</div>`;
}
/**
 * Notification types, thresholds and quiet time of the notifications.
 * @param {NotifyConfig} nf
 * @returns {string} HTML
 */
function settingsNotifyTypesHtml(nf) {
  const chosen = settingsEvSwitchableKinds(nf); return `${settingsEvSafetyAlwaysHtml(nf)}<div data-nfbox="on"${nf.channel === 'off' ? ' hidden' : ''}>
        <details class="sub-fold" data-css="margin-top:8px"><summary class="section-title"><span>Gemeldete Ereignisse (${
          chosen.filter(([k]) => nf.types[k]).length} von ${chosen.length})</span><span class="chev">›</span></summary>
        ${chosen.map(([k, l]) => `<label class="check full"><input type="checkbox" name="t_${k}"${nf.types[k] ? ' checked' : ''}> ${esc(
          l)}</label>`).join('')}</details>
        <div class="form-grid" data-css="margin-top:6px">
          <label class="field">„Fast leer“ ab (g), höchstens ¼ der Rolle<input type="text" ${QUANTITY_ATTRS} name="low_g" value="${numberText(nf.low_g)}"></label>
          <label class="field">Adresse der App <small class="muted">(für Links)</small><input type="text" name="app_url" value="${esc(nf.app_url
            || `${location.protocol}//${location.host}`)}"></label>
          <label class="field">Bett abgekühlt bei (°C)<input type="number" inputmode="numeric" name="cool_c" value="${nf.cool_c ?? 35}"></label>
          <div class="field">Ruhezeit (Uhr)<span class="hexrow"><input type="number" name="quiet_from" min="0" max="23" inputmode="numeric" value="${nf.quiet_from
            ?? ''}" placeholder="22" aria-label="von"><span class="unit">bis</span><input type="number" name="quiet_to" min="0" max="23" inputmode="numeric" value="${nf.quiet_to
              ?? ''}" placeholder="7" aria-label="bis"></span></div>
          <p class="full muted small" data-css="margin:0">Leer = keine Ruhezeit. In der Ruhezeit kommt nur Dringendes sofort: Druckerfehler, Pausen, Abbrüche,
             Warnungen beim Druckstart, Sicherheitsmeldungen (Rauchmelder, Notfall-Knopf, Trockner geht nicht aus), Virenfund,
             abweichendes Drucker-Zertifikat, fast voller Speicher, Probleme mit Sicherung oder Belegarchiv, geänderte Sicherungsverschlüsselung,
             Ausfall und Sicherheit der Gast-Pforte. Den Rest schickt die App danach.</p>
        </div>
      </div>`;
}
/**
 * Backup files are named "layerholm-YYYY-MM-DD.tar" (package) or "….db" (earlier versions; older names carry an earlier prefix);
 * the earlier daily package after "back up now" still carries the time: "layerholm-YYYY-MM-DD-HHMM.tar" (BT9c-07) – it does not count here.
 * @param {string} name file name
 * @returns {string} date JJJJ-MM-TT
 */
const settingsBackupDateOf = (name) => (/\d{4}-\d{2}-\d{2}/.exec(name) || [name])[0];
/** @type {Intl.DateTimeFormatOptions} */
const SETTINGS_DE_DATE_TIME = { day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' };
/**
 * Row of a backup with download and restore.
 * @param {BackupFile} b
 * @returns {string} HTML
 */
function settingsBackupRowHtml(b) {
  const when = b.pre ? `${new Date(b.mtime).toLocaleString('de-DE', SETTINGS_DE_DATE_TIME)} Uhr · ` : `${pagesTimeHhmm(b.mtime)} Uhr · `;
  const earlier = /-\d{4}\.tar$/.test(b.name) ? ' · früherer Stand' : ''; // daily package set aside after „Jetzt sichern“ (BT9c-07)
  const title = b.pre ? 'Stand vorher' : `${b.media ? '🖼 Medienpaket · ' : ''}${fmtDate(settingsBackupDateOf(b.name))}${earlier}`;
  const content = b.pre ? '' : b.media ? ' · nur Fotos und Clips (Daten bleiben beim Einspielen unverändert)'
    : b.name.endsWith('.tar') ? ' · Datenbank, Belege' : ' · nur Datenbank';
  const plainText = ' · ⚠ NICHT verschlüsselt (Verschlüsselung ist eingeschaltet; vor dem Einschalten entstanden oder fremd abgelegt)';
  const marken = `${b.media ? ' data-backupmedia="1"' : ''}${b.encrypted ? ' data-backupenc="1"' : ''}${b.plaintext ? ' data-backupplain="1"' : ''}`;
  const lockNote = b.encrypted ? ' · 🔒 verschlüsselt (Passwort nötig)' : b.plaintext ? plainText : '';
  return `
      <div class="item backup-row"><span class="grow"><b>${title}</b>
        <div class="line2">${when}${fmtBytes(b.size)}${content}${lockNote}</div></span>
        <a class="btn sm" href="/api/backups/${encodeURIComponent(b.name)}">Download</a>
        <button type="button" class="btn sm" data-backuprestore="${esc(b.name)}"${marken}>Zurückspielen</button></div>`;
}
/**
 * List of backups in the container (first "state before"); settingsEvReloadBackupList reloads it after backing up.
 * @param {BackupFile[]} backups
 * @param {BackupFile[]} pre states before the restore
 * @returns {string} HTML
 */
function settingsBackupListHtml(backups, pre) {
  const all = [...pre.map((b) => ({ ...b, pre: true })), ...backups].sort((a, b) => settingsListTime(b.mtime) - settingsListTime(a.mtime)); // newest first
  return all.length ? `<div class="card">${settingsListShortHtml('backup', all, settingsBackupRowHtml)}</div>` : '<div class="muted small">Noch keine Kopie.</div>';
}
/**
 * Group data backup: backups, migration, NAS copy, import, export.
 * @param {SettingsView} st
 * @param {BackupFile[]} backups
 * @param {BackupFile[]} pre states before the restore
 * @returns {string} HTML
 */
function settingsBackupGroupHtml(st, backups, pre) {
  return `<div class="section-title"><span>Datensicherung</span><a class="small" href="#trash">🗑 Papierkorb ›</a></div>
    <div id="backup-unencrypted" aria-live="polite"></div>
    <div class="card card-pad">
      <p class="muted small" data-css="margin-top:0">Jede Nacht legt die App eine Sicherung an (Datenbank, Kaufbelege; wie lange sie bleiben, steht unten unter
        „Aufbewahrung“). Ohne Komplettsicherung packt die App Fotos und Clips einmal pro Woche in ein eigenes <b>Medienpaket</b>.
        Die zwei neuesten bleiben. Liegt das neueste schon auf dem NAS, bleibt hier nur eins.
        Wiederherstellen: erst die Sicherung zurückspielen. Fotos und Clips holst du aus der Komplettsicherung, ohne sie aus dem Medienpaket.
        Läuft Layerholm in Proxmox, kannst du zusätzlich den ganzen Container sichern.
        Einzelne gelöschte Einträge holst du aus dem <a href="#trash">Papierkorb</a>.</p>
      <div class="btn-row"><button class="btn" id="backup-now">Jetzt sichern</button><a class="btn" href="/api/backup">Aktuelle Datenbank herunterladen</a></div>
      ${feat('backup_test') ? '<div id="backup-check" class="small" data-css="margin-top:10px"></div>' : ''}
    </div>
    <div id="backup-list">${settingsBackupListHtml(backups, pre)}</div>

    ${SETTINGS_MOVE_IMPORT_HTML}
    ${settingsExportHtml()}`;
}
// Fixed sections below the data backup: migration, copy to the NAS, import (contents are loaded by the scripts later)
const SETTINGS_MOVE_IMPORT_HTML = `<div class="section-title"><span>Umziehen (andere Installation)</span></div>
    <div class="card card-pad">
      <p class="muted small" data-css="margin-top:0">In <b>einer Datei</b>: Datenbank mit Konten und Einstellungen, Modell-Bibliothek, Druckarchiv, Warteschlange, Fotos,
        Kaufbelege, Wunschdateien, Hintergrundbild und Druckgrafik. Nicht dabei: Papierkorb, Änderungsprotokoll, eigene Etiketten-Clips, Zeitraffer, Dateien im Druckordner.
        „Nur Datenbank“ enthält keine Dateien. Neu installiert? Wähle dort <i>Daten einspielen</i>. Die Datei enthält auch Zugangsdaten, bewahre sie gut auf.</p>
      <div class="btn-row" data-css="flex-wrap:wrap">
        <a class="btn primary" href="/api/migration/export">📦 Umzugspaket herunterladen</a>
        <a class="btn" href="/api/migration/export?only=db">Nur Datenbank (klein)</a>
        <label class="btn">⬆ Umzugspaket einspielen<input type="file" id="move-in" accept=".tar,.db" hidden></label>
      </div>
      <div class="small" id="move-prog"></div>
    </div>

    <div class="section-title"><span>Kopie auf Netzlaufwerk / NAS</span></div>
    <div id="offsite-settings"><div class="empty">Lädt …</div></div>

    <div class="section-title"><span>Was ist wo gesichert · Komplettsicherung · Aufbewahrung</span></div>
    <div id="backup-settings"><div class="empty">Lädt …</div></div>

    <div class="section-title" id="receipt-archive-title"><span>Aufbewahrung und Belegarchiv</span></div>
    <div id="receipt-archive-settings"><div class="empty">Lädt …</div></div>

    <div class="section-title"><span>Import (Excel / CSV / Spoolman)</span></div>
    <div id="import-settings"><div class="empty">Lädt …</div></div>`;
/**
 * Cards "everything at once" (ZIP) and "monthly report" – depending on the enabled feature.
 * @returns {string} HTML
 */
function settingsExportCardsHtml() {
  return `${feat('export')
      ? `<div class="card card-pad" data-css="margin-bottom:8px"><b>Alles auf einmal</b><div class="muted small">ZIP mit einer Excel-Mappe (ein Blatt je Bereich:
        Rollen, Drucke, Kosten, Projekte …) und denselben Daten als CSV. Ohne Zugangsdaten, Fotos und Druckdateien.</div>
      <div class="btn-row" data-css="margin-top:6px"><a class="btn primary" href="/api/comfort/all.zip">⬇ Alles als ZIP (Excel + CSV)</a></div></div>` : ''}
    ${feat('monthly_report')
      ? `<div class="card card-pad" data-css="margin-bottom:8px"><b>Monatsbericht</b><div class="muted small">` +
        `Am 1. jedes Monats kommt eine kurze Zusammenfassung des Vormonats per Telegram, ntfy oder E-Mail (Benachrichtigungsart „Monatsbericht“).</div>
      <div class="btn-row" data-css="margin-top:6px"><button type="button" class="btn sm" id="mb-show">Letzten Monat ansehen</button>` +
        `<button type="button" class="btn sm" id="mb-send">Jetzt schicken</button></div><div id="mb-out" class="small" data-css="white-space:pre-line;margin-top:6px"></div>` +
          `</div>` : ''}`;
}
/**
 * Section export: ZIP, monthly report, CSV lists, measurements, API, sample data.
 * @returns {string} HTML
 */
function settingsExportHtml() {
  const year = new Date().getFullYear();
  return `
    <div class="section-title"><span>Export (Excel / CSV)</span></div>
    ${settingsExportCardsHtml()}
    <div class="btn-row"><a class="btn" href="/api/export/stock.csv">Lager</a><a class="btn" href="/api/export/costs.csv">Kosten</a>` +
      `<a class="btn" href="/api/export/prints.csv">Drucke</a>
      ${feat('yearly_list')
        ? `<a class="btn" href="/api/sales/year.csv?year=${year}">Einnahmen & Ausgaben ${year}</a>` +
          `<a class="btn" href="/api/sales/year.csv?year=${year - 1}">… ${year - 1}</a>` : ''}</div>
    ${feat('yearly_list')
      ? '<p class="muted small" data-css="margin:4px 0 0">Einnahmen nach Zahlungseingang (Rechnungsbuch; Aufträge ohne Rechnung, wenn „bezahlt“), Ausgaben = Kosten, ' +
        'gekaufte Rollen, Hotends und Druckplatten sowie nicht verteilter Versand. Nur eine Aufstellung, keine Steuerberatung.</p>' +
        '<p class="small warn-txt" id="year-hint" data-css="margin:4px 0 0" hidden></p>' : ''}
    ${feat('prometheus') ? '<div class="section-title"><span>Messwerte für Grafana / Prometheus</span></div><div id="metrics-settings"><div class="empty">Lädt …</div></div>' : ''}
    ${feat('api_keys') ? '<div class="section-title"><span>API-Schlüssel und Webhooks</span></div><div id="api-settings"><div class="empty">Lädt …</div></div>' : ''}
    <div class="section-title"><span>Beispieldaten & Zurücksetzen</span></div>
    <div id="demo-settings"><div class="empty">Lädt …</div></div>`;
}
