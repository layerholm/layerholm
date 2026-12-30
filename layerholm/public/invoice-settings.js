'use strict';
/* Layerholm – invoices, settings › invoice details: sender, tax, bank, e-invoice, logo, check of the
   mandatory details and the text snippets for sending (feature "email").
   Depends on: basics.js (api, esc, toast, fail, state, $, $$, fileAsDataUrl), router.js (route, at runtime);
   at runtime settings.js (draws invoiceBizSettingsHtml/invoiceTplSettingsHtml, calls invoiceWireBizSettings/invoiceWireTplSettings).
   Provides: invoiceBizSettingsHtml, invoiceWireBizSettings, invoiceTplSettingsHtml, invoiceWireTplSettings, invoiceTplFill (also invoice-mail.js).
   Part of invoice.js (same prefix re). */
// Prefix: invoice – global names of this file are called invoice… or INVOICE_… (tools/global-names.mjs checks this)

const INVOICE_LOGO_MAX_SIDE = 600; // const INVOICE_LOGO_MAX_SIDE = 600; // pixels, longest side
const INVOICE_LOGO_MAX_DATA_URL = 400000; // const INVOICE_LOGO_MAX_DATA_URL = 400000; // characters of the data: URL – larger does not sensibly fit in settings and PDF
const INVOICE_LOGO_MAX_FILE_BYTES = 2 * 1024 * 1024;

/* ---------- Settings › Invoice details ---------- */
const INVOICE_BIZ_HELP_HTML = `<details class="small" data-css="margin-top:8px"><summary>Pflichtangaben und E-Rechnung</summary>
      <ul data-css="margin:6px 0 0 18px;padding:0">
        <li><b>Pflichtangaben</b> (§ 14 UStG): Name und Anschrift von dir und vom Kunden, Steuernummer oder USt-IdNr., Rechnungsdatum, fortlaufende Rechnungsnummer,
          Menge und Art der Leistung, Leistungsdatum, Netto, Steuersatz und Steuer (oder Hinweis auf § 19 UStG). Die App prüft das vor dem Stellen.</li>
        <li><b>Kleinbetragsrechnung</b> bis 250 € brutto (§ 33 UStDV): Kunde und Steuernummer dürfen fehlen, auch wenn du Kleinunternehmer bist. Steuerfreie
          Lieferungen ins Ausland brauchen immer alle Angaben, eine E-Rechnung auch deine Steuernummer oder USt-IdNr.</li>
        <li><b>E-Rechnung (XRechnung)</b>: Seit 2025 muss jedes Unternehmen E-Rechnungen <i>empfangen</i> können. <i>Ausstellen</i> müssen sie bei Rechnungen an
          Firmen im Inland ab 2027 Unternehmen mit mehr als 800.000 € Vorjahresumsatz, ab 2028 alle. Ausgenommen sind Kleinunternehmer, Kleinbeträge bis 250 € und
          Rechnungen an Privatleute. Ein PDF ist keine E-Rechnung. Dafür gibt es bei jeder Rechnung „XRechnung“ (Datendatei) und „ZUGFeRD“ (PDF mit Daten).
            Als Kleinunternehmer eine E-Rechnung zu
          schicken, setzt laut Finanzverwaltung die Zustimmung des Empfängers voraus (umstritten). Frag im Zweifel vorher nach.</li>
        <li>Als <b>Einzelunternehmer</b> ohne Handelsregister gehört neben einem Firmennamen auch dein Vor- und Nachname auf die Rechnung. Fülle dafür das Feld „Inhaber“
          aus.</li>
        <li>Für die XRechnung braucht es zusätzlich deine E-Mail und Telefonnummer sowie E-Mail und Anschrift des Kunden.</li>
        <li>Layerholm ersetzt keine Steuerberatung. Frag im Zweifel bei der Steuerberatung nach.</li>
      </ul></details>`;

/**
 * Input field of the invoice details; extra: 'full' = full width, 'mail' = e-mail field.
 * @param {Object<string, *>} st settings (GET settings; values differ per key, as getSettings on the server)
 * @param {string} key name of the field
 * @param {string} label label (HTML)
 * @param {string} [placeholder='']
 * @param {string} [extra='']
 * @returns {string} HTML
 */
function invoiceBizFieldHtml(st, key, label, placeholder = '', extra = '') {
  return `<label class="field${extra.includes('full') ? ' full' : ''}">${label}<input name="${key}" value="${esc(st[key] ?? '')}" placeholder="${esc(
    placeholder)}" autocomplete="off"${extra.includes('mail') ? ' type="email"' : ''}></label>`;
}
/**
 * Form for invoice details (sender, tax, bank, e-invoice).
 * @param {Object<string, *>} st settings (GET settings; values differ per key, as getSettings on the server)
 * @returns {string} HTML
 */
function invoiceBizSettingsHtml(st) {
  const f = (key, label, placeholder, extra) => invoiceBizFieldHtml(st, key, label, placeholder, extra);
  // older installations still have the address as free text – show it for transferring
  const hasLegacyAddress = !st.biz_street && !st.biz_city && st.biz_address;
  return `<form id="biz-form" class="card card-pad" data-css="margin-top:10px">
    <div class="section-title" data-css="margin-top:0"><span>${iconHtml('invoices')} Rechnungsangaben</span></div><p class="muted small" data-beta="billing">${
      TERMS_BILLING_BETA}</p>
    <div id="biz-check" class="small" data-css="margin-bottom:8px"></div>
    <div class="form-grid">
      <div class="full small muted"><b>Absender</b>: steht oben auf Angebot und Rechnung</div>
      ${f('biz_name', 'Name / Firma', 'z. B. Max Muster 3D-Druck', 'full')}${f('biz_owner', 'Inhaber / Ansprechpartner', 'Vor- und Nachname')}
      ${f('biz_street', 'Straße und Hausnummer', 'Werkstattweg 1')}${f('biz_zip', 'PLZ', '12345')}${f('biz_city', 'Ort', 'Musterstadt')}${f('biz_country', 'Land (Kürzel)', 'DE')}
      ${f('biz_email', 'E-Mail', 'rechnung@…', 'mail')}${f('biz_phone', 'Telefon')}${f('biz_web', 'Webseite <small class="muted">optional</small>')}
      ${hasLegacyAddress ? `<div class="field full small warn-txt">Bisherige Anschrift (Freitext): ${esc(st.biz_address).replace(/\n/g,
        ', ')}. Übertrage sie oben in die Felder.</div>` : ''}
      ${invoiceBizTaxBankHtml(st)}
      <div class="field full small muted" data-css="margin-top:6px"><b>E-Rechnung</b></div>
      ${invoiceBizEinvoiceHtml(st)}
    </div>
    ${INVOICE_BIZ_HELP_HTML}
    <button class="btn primary" type="submit" data-css="margin-top:10px">Rechnungsangaben speichern</button></form>`;
}
/**
 * Sections "Tax" and "Bank details and payment" of the invoice details.
 * @param {Object<string, (string|number)>} st  settings
 * @returns {string} HTML
 */
function invoiceBizTaxBankHtml(st) {
  const f = (key, label, placeholder, extra) => invoiceBizFieldHtml(st, key, label, placeholder, extra);
  return `<div class="field full small muted" data-css="margin-top:6px"><b>Steuer</b></div>
      <label class="check full"><input type="checkbox" name="biz_small" value="1"${['1', 'on', 'true'].includes(String(st.biz_small))
        ? ' checked' : ''}> Kleinunternehmer nach § 19 UStG: keine Umsatzsteuer auf der Rechnung (die App druckt den Hinweis mit)</label>
      ${f('biz_taxno', 'Steuernummer', '12/345/67890')}${f('biz_vatid', 'USt-IdNr. <small class="muted">falls vorhanden</small>', 'DE123456789')}
      ${f('biz_register', 'Handelsregister <small class="muted">nur Firmen, z. B. „Amtsgericht X, HRB 1234“</small>', '', 'full')}
      <div class="field full small muted" data-css="margin-top:6px"><b>Bankverbindung und Zahlung</b></div>
      ${f('biz_iban', 'IBAN', 'DE…')}${f('biz_bic', 'BIC <small class="muted">optional</small>')}${f('biz_bank', 'Bank <small class="muted">optional</small>')}${f('biz_holder',
        'Kontoinhaber <small class="muted">leer = Name</small>')}
      <label class="field">Zahlungsziel (Tage)<input type="number" inputmode="numeric" min="0" max="120" name="biz_pay_days" value="${esc(st.biz_pay_days ?? 14)}"></label>
      <label class="field full">Fußzeile <small class="muted">optional, z. B. Dank, Hinweise</small><textarea name="biz_footer" rows="2">${esc(st.biz_footer
        || '')}</textarea></label>`;
}
/**
 * Default format of the e-invoice and logo
 * @param {Object<string, *>} st settings (GET settings; values differ per key, as getSettings on the server)
 * @returns {string} HTML
 */
function invoiceBizEinvoiceHtml(st) {
  const zugferd = st.einvoice_format === 'zugferd';
  return `<label class="field full">Standardformat <small class="muted">für Mail und Belegarchiv; beim Mailen änderbar</small><select name="einvoice_format">
        <option value="xrechnung"${zugferd ? '' : ' selected'}>XRechnung: nur XML (Behörden)</option>
        <option value="zugferd"${zugferd ? ' selected' : ''}>ZUGFeRD: PDF zum Lesen, die XML steckt darin (Profil EN 16931)</option></select></label>
      <div class="field full">Logo <small class="muted">PNG, JPEG, SVG oder WebP; die App wandelt es für PDF und ZUGFeRD passend um</small>` +
        `<div class="btn-row">${st.biz_logo ? `<img src="${esc(
          st.biz_logo)}" alt="" data-css="max-height:40px">` : ''}<label class="btn sm">` +
            `Bild wählen<input type="file" id="biz-logo" accept="image/png,image/jpeg,image/svg+xml,image/webp" hidden></label>${st.biz_logo
              ? '<button type="button" class="btn sm danger" id="biz-logo-del">Entfernen</button>' : ''}</div></div>`;
}

/**
 * What is still missing for invoice, XRechnung and ZUGFeRD?
 * @param {InvoiceBizCheck} r
 * @returns {string} HTML
 */
function invoiceBizCheckHtml(r) {
  if (r.invoice.length) return `<div class="notice warn">Für Rechnungen fehlt noch: ${r.invoice.map(esc).join(' · ')}</div>${(r.hints || []).map((h) => `<div class="muted">${esc(
    h)}</div>`).join('')}`;
  const xml = r.xml.length ? `<div class="muted">Für die XRechnung fehlt noch: ${r.xml.map(esc).join(' · ')}</div>` : ', auch für die XRechnung';
  let zugferd = '';
  if (r.zugferd && r.zugferd.length) zugferd = `<div class="muted">Für ZUGFeRD fehlt noch: ${r.zugferd.map(esc).join(' · ')}</div>`;
  // „und ZUGFeRD“ continues „auch für die XRechnung“; behind the line of what is missing it would read as missing too
  else if (r.zugferd) zugferd = r.xml.length ? '<div class="good-txt">✓ auch für ZUGFeRD</div>' : ' und ZUGFeRD';
  return `<div class="good-txt">✓ Pflichtangaben für Rechnungen vollständig${xml}${zugferd}</div>${(r.hints || []).map((h) => `<div class="muted">${esc(h)}</div>`).join('')}`;
}
/** Load the check of the invoice details and show it at the top of the form. @returns {Promise<void>} */
async function invoiceBizCheckDraw() {
  const box = $('#biz-check');
  if (!box) return;
  try {
    const r = await api('GET', 'invoices/check');
    box.innerHTML = invoiceBizCheckHtml(r);
    if (r.pdf_font === false) box.insertAdjacentHTML('beforeend',
      `<div class="warn-txt">PDF-Belege und ZUGFeRD brauchen eine Schrift auf dem Server. Installiere sie im Container mit „apt install fonts-dejavu-core“
        (das nächste Update macht es von selbst).</div>`);
  } catch { box.innerHTML = ''; } // without a check no hint – the server checks on issuing anyway
}
/**
 * Image (data: URL, also SVG/WebP) → PNG, longest side at most INVOICE_LOGO_MAX_SIDE points; transparency is preserved.
 * @param {string} url data: URL
 * @returns {Promise<string>} PNG as data: URL
 */
async function invoiceLogoToPng(url) {
  const img = new Image();
  await new Promise((ok, bad) => {
    img.onload = ok;
    img.onerror = () => bad(new Error('Bild nicht lesbar'));
    img.src = url;
  });
  const width = img.naturalWidth || 600, height = img.naturalHeight || 200;
  const scale = Math.min(1, INVOICE_LOGO_MAX_SIDE / Math.max(width, height));
  const canvas = document.createElement('canvas');
  canvas.width = Math.round(width * scale);
  canvas.height = Math.round(height * scale);
  canvas.getContext('2d').drawImage(img, 0, 0, canvas.width, canvas.height);
  const png = canvas.toDataURL('image/png');
  if (png.length > INVOICE_LOGO_MAX_DATA_URL) throw new Error('Logo ist auch verkleinert zu groß. Nimm ein einfacheres Bild');
  return png;
}
/**
 * Logo: convert SVG, WebP (or too large images) to a PNG in the browser – only PNG and JPEG appear in the PDF/ZUGFeRD
 * @param {File|undefined} file
 * @returns {Promise<void>}
 */
async function invoiceSaveLogo(file) {
  if (!file) return;
  if (file.size > INVOICE_LOGO_MAX_FILE_BYTES) { toast('Logo zu groß (höchstens 2 MB)'); return; }
  try {
    let url = await fileAsDataUrl(file);
    // always re-encode PNGs: 16 bit, interlacing or 1/2/4-bit palettes (e.g. after optipng) cannot be handled by the PDF
    // – after the canvas it is a plain 8-bit RGBA PNG. JPEG stays if it is small enough.
    if (!/^data:image\/jpeg/.test(url) || url.length > INVOICE_LOGO_MAX_DATA_URL) url = await invoiceLogoToPng(url);
    state.settings = await api('PUT', 'settings', { biz_logo: url });
    toast('Logo gespeichert');
    route();
  } catch (e) { fail(e); }
}
/** Wire up the invoice details form: save, choose and remove logo. @returns {void} */
function invoiceWireBizSettings() {
  testModeWireSettings().catch(fail);
  const form = $('#biz-form');
  if (!form) return;
  invoiceBizCheckDraw();
  const seen = { ...state.settings };
  form.addEventListener('submit', lockedSubmit(async (ev) => {
    ev.preventDefault();
    try {
      /** The small-business tick as 1 or nothing. */
      const build = (/** @type {Object<string, any>} */ d) => ({ ...d, biz_small: d.biz_small ? '1' : '' });
      if (!(await formChangesSettings(/** @type {HTMLFormElement} */ (ev.target), build, seen))) return;
      toast('Rechnungsangaben gespeichert');
      invoiceBizCheckDraw();
      invoiceBizReturnShow(form);
    } catch (e) { fail(e); }
  }));
  $('#biz-logo')?.addEventListener('change', (ev) => invoiceSaveLogo(/** @type {HTMLInputElement} */ (ev.target).files[0]));
  $('#biz-logo-del')?.addEventListener('click', lockedClick(async () => {
    try {
      state.settings = await api('PUT', 'settings', { biz_logo: '' });
      route();
    } catch (e) { fail(e); }
  }));
}

/* ---------- Text snippets for sending (settings › invoice details, feature "email") ---------- */
// placeholders in the text: filled with the document's data when selecting
const INVOICE_TPL_VARS = [['kunde', 'Name des Kunden'], ['ansprechpartner', 'Ansprechpartner'], ['anrede', '„Hallo Name“ bzw. „Hallo“'], ['beleg', 'z. B. „Rechnung 2026-004“'],
  ['nummer', 'Belegnummer'], ['projekt', 'Projekt'], ['betrag', 'Betrag'], ['faellig', 'fällig am'], ['datum', 'Belegdatum'], ['firma', 'deine Firma'], ['inhaber', 'Inhaber']];
const INVOICE_TPL_KINDS = { all: 'alle Belege', invoice: 'Rechnung', cancellation: 'Stornorechnung', credit_note: 'Gutschrift', quote: 'Angebot' };
const INVOICE_TPL_NEW_TEXT = '{anrede},\n\nanbei {beleg} für „{projekt}“ über {betrag}.\n\nViele Grüße\n{inhaber}';
/** Text of the due date placeholder. @param {ReceiptRecord} d @returns {string} */
const invoiceTplDue = (d) => (d.paid_on ? 'schon bezahlt' : d.due_date ? fmtDate(d.due_date) : '');
/** Fill the placeholders (customer, amount …) with the document's data; unknown ones stay. @param {string} text @param {ReceiptRecord} d @returns {string} */
function invoiceTplFill(text, d) {
  const to = d.to || {}, from = d.from || {};
  const values = { kunde: to.name || '', ansprechpartner: to.contact_person || '', anrede: `Hallo${to.contact_person ? ` ${to.contact_person}` : ''}`, beleg: d.type === 'quote'
    ? 'Angebot' : `${d.title} ${d.no}`,
    nummer: d.no || '', projekt: d.project || '', betrag: fmtEur(d.total), faellig: invoiceTplDue(d), datum: fmtDate(d.date), firma: from.name || '',
      inhaber: from.owner || from.name || '' };
  return String(text || '').replace(/\{(\w+)\}/g, (m, k) => (k in values ? values[k] : m));
}
/**
 * Section text snippets (only with feature "email").
 * @param {Object<string, *>} st settings (GET settings; values differ per key, as getSettings on the server)
 * @returns {string} HTML
 */
function invoiceTplSettingsHtml(st) {
  if (!feat('email')) return '';
  return `<div class="card card-pad" data-css="margin-top:10px" id="tpl-set"><div class="section-title" data-css="margin-top:0"><span>${
    iconHtml('mail')} Textbausteine für den Versand</span></div>
    <p class="small muted" data-css="margin-top:0">` +
      `Beim Verschicken von Rechnung, Storno, Gutschrift oder Angebot wählst du einen Baustein oder schreibst frei. Platzhalter: ${INVOICE_TPL_VARS.map(([k, l]) => `<code title="${
        esc(
        l)}">{${k}}</code>`).join(' ')}</p>
    <div id="tpl-rows"></div><div class="btn-row"><button type="button" class="btn sm" id="tpl-add">+ Baustein</button>` +
      `<button type="button" class="btn sm primary" id="tpl-save">Speichern</button></div></div>`;
}
/**
 * Input rows of one text template.
 * @param {InvoiceMailTemplate} t
 * @param {number} i
 * @returns {string} HTML
 */
function invoiceTplRowHtml(t, i) {
  return `<div class="form-grid" data-css="border-bottom:1px solid var(--line);padding-bottom:8px;margin-bottom:8px" data-ti="${i}">
      <label class="field">Name<input data-t="name" value="${esc(t.name || '')}" maxlength="60" placeholder="z. B. Rechnung Verein"></label>
      <label class="field">Für<select data-t="kind">${Object.entries(INVOICE_TPL_KINDS).map(([k, l]) => `<option value="${k}"${(t.kind || 'all') === k
        ? ' selected' : ''}>${l}</option>`).join('')}</select></label>
      <label class="field full">Betreff <small class="muted">leer = Belegname</small><input data-t="subject" value="${esc(t.subject
        || '')}" maxlength="200" placeholder="{beleg} – {projekt}"></label>
      <label class="field full">Text<textarea data-t="text" rows="5">${esc(t.text || '')}</textarea></label>
      <div class="field"><button type="button" class="btn sm danger" data-tdel="${i}">Entfernen</button></div></div>`;
}
/** Save the text snippets if they were changed. @returns {Promise<boolean>} true = saved */
async function invoiceSaveTpl(rows, seen) {
  /** The server's snippets. @returns {Promise<any>} */
  const load = async () => (await api('GET', 'settings')).mail_templates || [];
  try {
    if (!(await formChangesList(rows, { page: seen, stored: seen }, load))) return false;
    state.settings = await api('PUT', 'settings', { mail_templates: rows });
    return true;
  } catch (e) { fail(e); return false; }
}
/** Edit, add, remove and save the text snippets. @returns {void} */
function invoiceWireTplSettings() {
  const box = $('#tpl-set');
  if (!box) return;
  const copyTemplates = () => ((state.settings || {}).mail_templates || []).map((t) => ({ ...t }));
  let rows = copyTemplates();
  /** Draw and wire up text templates. */
  const draw = () => {
    $('#tpl-rows', box).innerHTML = rows.map(invoiceTplRowHtml).join('') || '<p class="small muted">Noch keine Bausteine.</p>';
    $$('[data-ti]', box).forEach((row) => /** @type {HTMLInputElement[]} */ ($$('[data-t]', row)).forEach((el) => el.addEventListener('input', () => { rows[Number(row.dataset.ti)][
      el.dataset.t] = el.value; })));
    $$('[data-tdel]', box).forEach((b) => b.addEventListener('click', () => { rows.splice(Number(b.dataset.tdel), 1); draw(); }));
  };
  draw();
  $('#tpl-add', box).addEventListener('click', () => { rows.push({ name: '', kind: 'all', subject: '', text: INVOICE_TPL_NEW_TEXT }); draw(); });
  let seen = copyTemplates();
  $('#tpl-save', box).addEventListener('click', lockedClick(async () => {
    if (!(await invoiceSaveTpl(rows, seen))) return;
    seen = copyTemplates();
    rows = copyTemplates();
    draw();
    toast('Textbausteine gespeichert');
  }));
}
