'use strict';
/* Layerholm – usage type “Do you also print for others?” (Settings › Printing for others, and the first question of the
   setup). Three names, no numbers: Only for me · For friends and acquaintances · I sell (previous scope).
   The server stores the choice (setting usage_type) and applies the defaults of the feature switches
   (usageDefaults in lib/core/features.js, also here as gen/features.js). If a switch deviates: “(customized)”. */
// Prefix: usage – global names in this file are named usage… or USAGE_… (checked by tools/global-names.mjs)

/** Order of the usage types (to detect a downgrade) */
const USAGE_RANK = { personal: 0, friends: 1, selling: 2 };
/**
 * Key of a usage kind as the server lists it (USAGE_KINDS): the old or the new spelling, whichever the server uses.
 * @param {string} kind usage kind (new spelling)
 * @returns {string} key for the server
 */
const usageServerKey = (kind) => (USAGE_KINDS.find((n) => legacyValue('usage', n.key) === kind) || { key: kind }).key;
/** Notice for “For friends and acquaintances” (one-time, can be turned off) */
const USAGE_OVERHEAD_HINT = 'Bekommst du gelegentlich nur deine Kosten erstattet, ist das in der Regel keine unternehmerische Tätigkeit. Druckst du '
  + 'regelmäßig gegen Geld, auch zum Selbstkostenpreis, kann das für die Umsatzsteuer unternehmerisch sein. Dann wähle ‚Ich verkaufe‘.';

/**
 * Choice of the usage type as a radio list; the current one carries “(customized)” if a switch deviates from its defaults.
 * @param {string} name Name of the radio group
 * @param {string} [chosen] preselected type (otherwise the current one)
 * @returns {string} HTML
 */
function usageSelectionHtml(name, chosen) {
  const current = chosen || featUsageKind();
  const adjusted = !chosen && featDeviations().length > 0;
  return USAGE_KINDS.map((n) => `<label class="feat-row"><input type="radio" name="${name}" value="${n.key}"${legacyValue('usage', n.key) === current
    ? ' checked' : ''}>
    <span class="grow"><b>${esc(n.title)}</b>${legacyValue('usage', n.key) === current && adjusted ? ' <span class="pill">angepasst</span>' : ''}
    <div class="line2 small muted">${esc(n.description)}</div></span></label>`).join('');
}
/** Name of a usage kind. @param {string} kind @returns {string} */
const usageTitle = (kind) => (USAGE_KINDS.find((n) => legacyValue('usage', n.key) === kind) || { title: kind }).title;
/**
 * Section under Settings › Printing for others.
 * @returns {string} HTML
 */
function usageSettingsHtml() {
  const abw = featDeviations();
  const kind = featUsageKind();
  return `<p class="muted small" data-css="margin:0 0 8px">Druckst du auch für andere? Die Wahl schaltet passende Funktionen ein oder aus. Du änderst sie
      einzeln unter <a href="${jumpTarget('features')}">Funktionen</a>. Deine Daten bleiben erhalten.</p>
    ${feat('wishes') ? '' : `<p class="small notice info" id="usage-wishes-off" data-css="display:block">Druckwünsche und Gäste sind ab Werk <b>aus</b>.
      Mit „Für Freunde und Bekannte“ gehen sie an, sonst schaltest du sie einzeln unter
      <a href="${jumpTarget('features')}">Funktionen</a> ein („Druckwünsche“, „Gast-Zugang“).</p>`}
    <div class="card" id="usage-choice">${usageSelectionHtml('usage_type')}</div>
    ${abw.length ? `<div class="small muted" id="usage-adjusted"><b>${abw.length === 1 ? 'Eine Funktion ist' : `${abw.length} Funktionen sind`} anders ein- oder ausgeschaltet,
      als „${esc(usageTitle(kind))}“ es vorsieht:</b>
      <ul data-css="margin:4px 0 6px;padding-left:18px">${abw.map((k) => `<li>${esc(featTitle(k))}: ${feat(k) ? 'an' : 'aus'}</li>`).join('')}</ul>
      <span>Die Liste zeigt, wo der Stand von den Vorgaben abweicht
        (z. B. nach einzelnen Schaltern unter Funktionen).</span>
      <button type="button" class="btn sm" id="usage-back">Vorgaben wieder setzen</button></div>` : ''}
    ${kind === 'friends' ? overheadHintHtml() : ''}
    ${kind !== 'selling' && usageHasReceipts() ? `<p class="small">Frühere Rechnungen bleiben lesbar:
      <a href="#invoices?read=1">Alte Rechnungen ansehen (nur lesen)</a></p><p class="small" id="usage-open" hidden></p>` : ''}
    ${usageGuestHtml()}${isAdmin() && feat('guest_gateway') ? `${legalSectionHtml(state.settings || {})}${usageGatewayHintHtml()}` : ''}
    ${isAdmin() ? usageNamesHtml() : ''}`;
}
/**
 * Link to the guests page (inviting, deadlines and deletions, material advice): it is not part of this long page.
 * @returns {string} HTML
 */
function usageGatewayHintHtml() {
  return `<div class="section-title" data-css="margin-top:12px"><span>Gäste</span></div>
    <p class="small" data-css="margin:0 0 8px">Gäste einladen, Fristen, Löschprotokoll und Materialberatung stehen auf einer eigenen Seite.</p>
    <a class="btn primary" id="usage-to-guests" href="#guests">Zu den Gästen</a>`;
}
/**
 * Workshop name, privacy contact and material help for requests (settings biz_name, guest_privacy_contact, material_help).
 * @returns {string} HTML
 */
function usageGuestHtml() {
  const s = state.settings || {};
  const help = { ...(s.material_help_default || {}), ...(s.material_help || {}) };
  const rows = Object.entries(help).map(([k, v]) => `${k}: ${v}`).join('\n');
  return `<div class="section-title" data-css="margin-top:12px"><span>Texte für Gäste</span></div>
    <div class="form-grid">
      <label class="field full" data-jump="biz_name">Name deiner Werkstatt<input id="usage-workshop" maxlength="120" placeholder="z. B. Druckecke Muster"
        value="${esc(s.biz_name || '')}"><small class="muted">steht groß im Gast-Zugang, in Einladungen und bei deinen Nachrichten an Gäste (bei
        „Ich verkaufe“ auch als Absender auf Rechnungen)</small></label>
      <label class="field full">Kontakt für Datenschutzfragen${feat('guest_gateway') ? '' : ' (freiwillig)'}<input id="usage-contact" maxlength="300"
        placeholder="z. B. Name, E-Mail oder Anschrift" value="${esc(s.guest_privacy_contact || '')}"><small class="muted">steht im Datenschutzhinweis
        der Einladung und im Gast-Zugang; leer: „frag die Person, die dich eingeladen hat“</small></label>
      <label class="field full">Material-Hilfe für Wünsche <small class="muted">(eine Zeile je Material: „PLA: Deko, drinnen“; leerer Text = keine Hilfe;
        weitere Materialarten ergänzen)</small><textarea id="usage-help" rows="6">${esc(rows)}</textarea></label></div>
    <p class="small muted" data-css="margin:4px 0 0">Die Fristen der Gast-Konten legst du beim Einladen fest (Seite Gäste, Reiter „Fristen und Löschungen“).</p>
    <button type="button" class="btn sm" id="usage-guest-save">Speichern</button>`;
}
/**
 * Privacy: search a name in free texts (information request) and remove it (audit run 8, K8-04) – admin only.
 * @returns {string} HTML
 */
function usageNamesHtml() {
  return `<div class="section-title" data-css="margin-top:12px"><span>Datenschutz: Namen in Freitexten</span></div>
    <p class="small muted" data-css="margin-top:0">Fragt jemand nach den eigenen Daten oder will gelöscht werden, hilft diese Suche. Sie findet den Namen
      in den Freitexten der App, zum Beispiel in „für wen“, in Notizen und in den Namen von Drucken, Projekten und Warteschlange. Kunden
      (Auskunft, Anonymisieren) und Gäste (Auskunft herunterladen, löschen) haben eigene Knöpfe. Rechnungen bleiben unverändert.</p>
    <div data-css="display:flex;flex-wrap:wrap;gap:8px;align-items:end">
      <label class="field" data-css="flex:1;min-width:0">Name<input id="usage-names-q" maxlength="200" autocomplete="off" placeholder="z. B. Erika Muster"></label>
      <button type="button" class="btn sm" id="usage-names-search">Suchen</button></div>
    <div id="usage-names-result" aria-live="polite"></div>`;
}
/**
 * Show the matches, below them “Remove” with a confirmation word.
 * @param {HTMLElement} target
 * @param {{ name: string, count: number, fields: Array<{ title: string, count: number, shown?: boolean,
 *   hits: Array<{ value: string, label: string }> }> }} r
 * @returns {void}
 */
function usageNamesShow(target, r) {
  if (!r.count) { target.innerHTML = `<p class="small">„${esc(r.name)}“ steht in keinem dieser Freitexte.</p>`; return; }
  const list = r.fields.map((f) => `<li><b>${esc(f.title)}</b> (${f.count}${f.shown ? ', bleibt stehen' : ''}): ${f.hits.slice(0, 5)
    .map((t) => esc(`${t.label ? `${t.label}: ` : ''}${t.value}`)).join(' · ')}${f.count > 5 ? ' …' : ''}</li>`).join('');
  const kept = r.fields.some((f) => f.shown) ? `<p class="small muted" data-css="margin:0 0 8px">„Bleibt stehen“: Die App ändert dort nichts. Dateien,
    Lagerorte und Geräte benennst du selbst um. Für Kunden und Gäste gibt es eigene Knöpfe. Der Papierkorb leert sich nach 30 Tagen.</p>` : '';
  const found = `<p class="small">„${esc(r.name)}“ steht ${r.count}× in Freitexten:</p>
    <ul class="small" data-css="margin:4px 0 8px;padding-left:18px;overflow-wrap:anywhere">${list}</ul>${kept}`;
  if (r.fields.every((f) => f.shown)) { target.innerHTML = found; return; }
  target.innerHTML = `${found}
    <div data-css="display:flex;flex-wrap:wrap;gap:8px;align-items:end"><label class="field" data-css="flex:1;min-width:0">Zum Entfernen ENTFERNEN eintippen
      <input id="usage-names-ok" maxlength="20" autocomplete="off"></label><button type="button" class="btn sm danger" id="usage-names-remove">Überall entfernen</button></div>
    <p class="small muted" data-css="margin:4px 0 0">Enthält ein Feld nur den Namen, leert die App es (nicht bei Namen und Titeln). Sonst steht dort „[entfernt]“.</p>`;
  $('#usage-names-remove', target)?.addEventListener('click', lockedClick(() => usageNamesRemove(target, r.name).catch(fail)));
}
/** Search names. @returns {Promise<void>} */
async function usageNamesSearch() {
  const target = $('#usage-names-result');
  if (!target) return;
  usageNamesShow(target, await api('GET', `sales/names?q=${encodeURIComponent(inputValue('#usage-names-q').trim())}`));
}
/** Remove the name everywhere (the server checks the confirmation word). @param {HTMLElement} target @param {string} name @returns {Promise<void>} */
async function usageNamesRemove(target, name) {
  const r = await api('POST', 'sales/names', { q: name, confirmation: inputValue('#usage-names-ok') });
  toast(`In ${r.changed} Freitext(en) entfernt`);
  target.innerHTML = `<p class="small">Entfernt: „${esc(name)}“ in ${r.changed} Freitext(en).</p>`;
}
/** Read material help from the lines “MATERIAL: text”. @param {string} text @returns {Record<string, string>} */
function usageHelpRead(text) {
  /** @type {Record<string, string>} */
  const out = {};
  for (const row of text.split('\n')) {
    const [k, ...rest] = row.split(':');
    if (k.trim()) out[k.trim().toUpperCase()] = rest.join(':').trim();
  }
  return out;
}
/** Save texts for guests and material help. @returns {Promise<void>} */
async function usageGuestSave(seen) {
  try {
    const body = await formChangesTexts({ biz_name: inputValue('#usage-workshop').trim(), guest_privacy_contact: inputValue('#usage-contact'),
      material_help: usageHelpRead(inputValue('#usage-help')) },
    { biz_name: $('#usage-workshop'), guest_privacy_contact: $('#usage-contact'), material_help: $('#usage-help') }, seen);
    if (!body) return;
    if (Object.keys(body).length) state.settings = await api('PUT', 'settings', body);
    Object.assign(seen, state.settings);
    ['#usage-workshop', '#usage-contact', '#usage-help'].forEach((id) => formChangesRemember($(id).parentElement));
    toast(Object.keys(body).length ? 'Gespeichert' : 'Nichts geändert');
    usageUpdate();
  } catch (e) { fail(e); }
}
/**
 * Notice “You still have X open invoices” (admins only, only without the invoicing feature): these can still be booked as paid
 * and reminded via the invoice ledger (phase-out mode, permission check in lib/http/routes-sales.js).
 * @param {HTMLElement} box Section “Printing for others”
 * @returns {Promise<void>}
 */
async function usageOpenShow(box) {
  const target = $('#usage-open', box);
  if (!target || !isAdmin() || feat('invoicing')) return;
  let count = 0;
  try { count = (await api('GET', 'invoices/open')).count || 0; } catch { return; } // without an answer the hint stays away (informative only)
  if (!count) return;
  target.innerHTML = `Du hast noch <b>${count} ${count === 1 ? 'offene Rechnung' : 'offene Rechnungen'}</b>. Zahlungen eintragen und mahnen geht weiter:
    <a href="#invoices?read=1">Rechnungen öffnen</a> › Rechnung antippen.`;
  target.hidden = false;
}
/** Do invoices already exist (number ranges in the settings)? Then they stay readable after the downgrade. @returns {boolean} */
const usageHasReceipts = () => Object.keys(state.settings || {}).some((k) => /^invoice_seq_\d{4}$/.test(k) && Number(state.settings[k]) > 0);
/** Liability notice for “I sell” (owner's decision): text of the window. */
const USAGE_LIABILITY_HTML = '<p data-css="margin-top:0"><b>Layerholm ist kostenlos und wird privat ohne Gewähr bereitgestellt.</b> '
  + 'Wenn du damit verkaufst, tust du das auf eigenes Risiko. '
  + 'Für Rechnungen, Steuern, Datenschutz und die verkauften Teile bist allein du verantwortlich.</p>'
  + '<p class="small">Mehr dazu im <a href="/#help" target="_blank" rel="noopener" id="liability-link">Haftungshinweis in der Hilfe</a>.</p>';
/** Liability notice already confirmed (setting sale_liability: who and when)? @returns {boolean} */
const usageLiabilityConfirmed = () => !!(state.settings && state.settings.sale_liability);
/**
 * Own window with the liability notice (no confirm()); sits above an open window, e.g. the assistant.
 * @returns {Promise<boolean>} true = confirmed, false = canceled (button, close or Esc)
 */
function usageLiabilityQuestion() {
  return new Promise((done) => {
    const dlg = document.createElement('dialog');
    dlg.className = 'modal';
    dlg.id = 'liability-dlg';
    dlg.innerHTML = formAppModalHtml('Bevor du verkaufst', USAGE_LIABILITY_HTML, false, 'Verstanden, weiter', 'Abbrechen');
    let yesButton = false;
    $$('[data-close]', dlg).forEach((b) => b.addEventListener('click', () => dlg.close()));
    dlg.querySelector('form').addEventListener('submit', (ev) => { ev.preventDefault(); yesButton = true; dlg.close(); });
    dlg.addEventListener('close', () => { dlg.remove(); done(yesButton); });
    document.body.appendChild(dlg);
    dlg.showModal();
  });
}
/**
 * Body for PUT settings: on the first confirmation of “I sell” with the liability-confirmed flag (the server sets name and time).
 * @param {string} kind Usage type
 * @returns {{ usage_type: string, liability_confirmed?: boolean }} body
 */
function usageBody(kind) {
  return kind === 'selling' && !usageLiabilityConfirmed() ? { usage_type: usageServerKey(kind), liability_confirmed: true } : { usage_type: usageServerKey(kind) };
}
/**
 * For “I sell”, have the liability notice confirmed once.
 * @param {string} kind chosen usage type
 * @returns {Promise<boolean>} true if it may continue (nothing needed or confirmed)
 */
async function usageLiabilityCheck(kind) {
  return kind !== 'selling' || usageLiabilityConfirmed() || usageLiabilityQuestion();
}
/** Window with the question about the tax rate: nothing is preselected. */
const USAGE_VAT_HTML = `<p data-css="margin-top:0">Angebote und Rechnungen rechnen mit diesem Satz.</p>
  <div class="card">${[['19', '19 % Umsatzsteuer'], ['7', '7 % Umsatzsteuer'], ['small', 'Kleinunternehmer ohne Umsatzsteuer (§ 19 UStG)'], ['own', 'Eigener Satz']]
    .map(([value, title]) => `<label class="feat-row"><input type="radio" name="vat" value="${value}" required><span class="grow"><b>${title}</b></span></label>`).join('')}</div>
  <label class="field" data-css="margin-top:8px">Eigener Satz in %<input type="text" inputmode="decimal" name="vat_own" maxlength="6" disabled></label>
  <p class="small bad-txt" id="vat-error" role="alert" hidden>Trag einen Satz von 1 bis 100 ein.</p>
  <p class="small muted">Du änderst das später: den Satz unter Einstellungen › Preise für die Berechnung (MwSt. in der Kalkulation), den Haken für Kleinunternehmer unter
    Einstellungen › Rechnungen &amp; Angebote. Bist du unsicher, frag deine Steuerberatung.</p>`;
/**
 * Settings that store the answer where the invoice reads it.
 * @param {string} choice radio value
 * @param {string} own typed rate
 * @returns {{ biz_small: string, quote_vat_pct: number }|null} null = no usable rate
 */
function usageVatValue(choice, own) {
  if (choice === 'small') return { biz_small: '1', quote_vat_pct: 0 };
  const rate = Number(String(choice === 'own' ? own : choice).trim().replace(',', '.'));
  return rate >= INVOICE_VAT_MIN && rate <= INVOICE_VAT_MAX ? { biz_small: '', quote_vat_pct: rate } : null;
}
/**
 * Own window with the tax question (sits above the assistant).
 * @returns {Promise<{ biz_small: string, quote_vat_pct: number }|null>} null = canceled
 */
function usageVatQuestion() {
  return new Promise((done) => {
    const dlg = document.createElement('dialog');
    dlg.className = 'modal';
    dlg.id = 'vat-dlg';
    dlg.innerHTML = formAppModalHtml('Welchen Steuersatz berechnest du?', USAGE_VAT_HTML, false, 'Weiter', 'Abbrechen');
    let answer = null;
    const form = dlg.querySelector('form');
    const own = /** @type {HTMLInputElement} */ (form.elements.namedItem('vat_own'));
    /** Value of the chosen option. @returns {string} */
    const chosen = () => /** @type {RadioNodeList} */ (form.elements.namedItem('vat')).value;
    form.addEventListener('change', () => { own.disabled = chosen() !== 'own'; own.required = !own.disabled; });
    $$('[data-close]', dlg).forEach((b) => b.addEventListener('click', () => dlg.close()));
    form.addEventListener('submit', (ev) => {
      ev.preventDefault();
      answer = usageVatValue(chosen(), own.value);
      if (answer) dlg.close(); else $('#vat-error', dlg).hidden = false;
    });
    dlg.addEventListener('close', () => { dlg.remove(); done(answer); });
    document.body.appendChild(dlg);
    dlg.showModal();
  });
}
/**
 * On the way to “I sell”, ask for the tax rate unless it was answered before (lib/billing/invoice-basics.js vatAnswered).
 * @param {string} kind chosen usage type
 * @returns {Promise<Record<string, any>|null>} settings to save along; null = canceled, nothing changes
 */
async function usageVatAnswer(kind) {
  if (kind !== 'selling' || featUsageKind() === 'selling' || state.settings?.vat_answered) return {};
  return usageVatQuestion();
}
/**
 * Existing installation with “I sell” without confirmation: ask once when opening the settings (at most once per session,
 * so that a cancel does not come back on every redraw). Canceling changes nothing.
 * @returns {Promise<boolean>} true if confirmed now (then redraw the section)
 */
async function usageLiabilityCatchUp() {
  if (featUsageKind() !== 'selling' || usageLiabilityConfirmed() || !isAdmin() || sessionStorage.getItem('liabilityAsked') === '1') return false;
  sessionStorage.setItem('liabilityAsked', '1');
  if (!(await usageLiabilityQuestion())) return false;
  state.settings = await api('PUT', 'settings', { liability_confirmed: true });
  return true;
}
/**
 * Save the usage type; the server applies the switch defaults. Ask first when downgrading.
 * @param {string} kind usage type value (only me, friends, or selling)
 * @returns {Promise<boolean>} true if saved
 */
async function usageSwitch(kind) {
  const downgrade = (USAGE_RANK[kind] ?? 0) < (USAGE_RANK[featUsageKind()] ?? 0);
  if (downgrade && !confirm('Weniger Funktionen zeigen?\n\nDeine Daten bleiben erhalten. Neues anlegen geht dann nicht mehr; alte Rechnungen und Belege '
    + 'bleiben lesbar, offene Rechnungen kannst du weiter als bezahlt buchen und mahnen. Du kannst jederzeit zurückwechseln.')) {
    toast(`Nicht gewechselt. Es bleibt bei „${usageTitle(featUsageKind())}“`); // otherwise the click seems to have done nothing (l10-04)
    return false;
  }
  const vat = (await usageLiabilityCheck(kind)) ? await usageVatAnswer(kind) : null;
  if (!vat) {
    toast(`Nicht gewechselt. Es bleibt bei „${usageTitle(featUsageKind())}“`);
    return false;
  }
  const before = featUsageKind();
  try {
    state.settings = await api('PUT', 'settings', { ...usageBody(kind), ...vat });
    applyFeatures();

    toast(`${usageTitle(kind)} gewählt`);
    if (kind === 'selling' && before !== 'selling' && typeof testModeOffer === 'function' && isAdmin()) await testModeOffer();
    return true;
  } catch (e) { fail(e); return false; }
}
/** Redraw the “Printing for others” group and the feature list (after a switch or a single toggle). @returns {void} */
function usageUpdate() {
  const box = $('#set-usage');
  if (box) { box.innerHTML = usageSettingsHtml(); usageWire(box); }
}
/**
 * Save the switch “Guests are also customers”; the example texts only appear in the settings after “Save texts”.
 * @param {boolean} on new state
 * @returns {Promise<void>}
 */
async function usageCustomersSwitch(on) {
  try {
    state.settings = await api('PUT', 'settings', { guest_customers: on ? 1 : 0 });
    toast(on ? 'Gäste sind auch Kunden: Texte unten anpassen und speichern' : 'Impressum und Datenschutzerklärung sind im Gast-Zugang nicht mehr sichtbar');
  } catch (e) { fail(e); }
  usageUpdate();
}
/** The legal texts that only the page shows so far (the examples): saving stores them too. @returns {string[]} */
const usageLegalUnstored = (/** @type {Object<string, any>} */ values, /** @type {Object<string, any>} */ seen) => Object.keys(values)
  .filter((k) => values[k].trim() && !String(seen[k] || '').trim());
/** Save imprint and privacy policy (the gateway gets them at the next sync). @param {Object<string, any>} seen settings as drawn */
async function usageLegalSave(seen) {
  try {
    const values = { guest_imprint: inputValue('#legal-imprint'), guest_privacy_policy: inputValue('#legal-privacy') };
    const fields = { guest_imprint: $('#legal-imprint'), guest_privacy_policy: $('#legal-privacy') };
    const body = await formChangesTexts(values, fields, seen, usageLegalUnstored(values, seen));
    if (!body) return;
    if (!Object.keys(body).length) { toast('Nichts geändert'); return; }
    state.settings = await api('PUT', 'settings', body);
    Object.assign(seen, state.settings);
    ['#legal-imprint', '#legal-privacy'].forEach((id) => formChangesRemember($(id).parentElement));
    toast(legalHintHtml(state.settings) ? 'Gespeichert. Es stehen noch Platzhalter im Text' : 'Gespeichert');
  } catch (e) { fail(e); }
  usageUpdate();
}
/** Attaches the choice and “Restore defaults” to the section. @param {HTMLElement|null} box @returns {void} */
function usageWire(box) {
  if (!box) return;
  /** After saving: redraw the feature list and section, otherwise show the old choice again. */
  const after = async (ok) => {
    const features = $('#set-features');
    if (ok && features) { features.innerHTML = featSettingsHtml(); featWireSettings(features); }
    usageUpdate();
    if (ok) await featPageNew(); // the other groups also depend on the features
  };
  /** @type {HTMLInputElement[]} */ ($$('input[name="usage_type"]', box)).forEach((radio) => radio.addEventListener('change', async () => {
    after(await usageSwitch(legacyValue('usage', radio.value)));
  }));
  $('#usage-back', box)?.addEventListener('click', lockedClick(async () => after(await usageSwitch(featUsageKind()))));
  overheadWireHint(box); // one-time notice about the expense contribution, “Do not show again”
  const seen = { ...state.settings }; // what the server held when the texts were drawn
  $('#usage-guest-save', box)?.addEventListener('click', lockedClick(() => usageGuestSave(seen)));
  $('#legal-customers', box)?.addEventListener('change', (e) => usageCustomersSwitch(/** @type {HTMLInputElement} */ (e.target).checked));
  $('#legal-save', box)?.addEventListener('click', lockedClick(() => usageLegalSave(seen)));
  $('#usage-names-search', box)?.addEventListener('click', () => usageNamesSearch().catch(fail));
  $('#usage-names-q', box)?.addEventListener('keydown', (e) => { if (/** @type {KeyboardEvent} */ (e).key === 'Enter') usageNamesSearch().catch(fail); });
  usageOpenShow(box).catch(fail);
  usageLiabilityCatchUp().then((fresh) => { if (fresh) usageUpdate(); }).catch(fail);
}
/**
 * First question of the setup: “Do you also print for others?”. Preselected is what applies now (on a new installation: only for me).
 * @returns {string} HTML
 */
function usageQuestionHtml() {
  return `<p data-css="margin-top:0"><b>Druckst du auch für andere?</b></p>
    <div class="card" id="wz-usage">${usageSelectionHtml('wz-usage_type', featUsageKind())}</div>
    <p class="muted small">Du änderst das später unter Einstellungen › Drucken für andere.</p>`;
}
/** Save the chosen answer to the setup question (applies the switch defaults). A canceled follow-up question saves nothing. @returns {Promise<void>} */
async function usageQuestionSave() {
  const radio = /** @type {HTMLInputElement|null} */ ($('input[name="wz-usage_type"]:checked'));
  let kind = radio ? legacyValue('usage', radio.value) : 'personal';
  let vat = (await usageLiabilityCheck(kind)) ? await usageVatAnswer(kind) : null;
  if (!vat) { // canceled: the previous choice stays, also in the select field
    const back = /** @type {HTMLInputElement|null} */ ($(`input[name="wz-usage_type"][value="${usageServerKey(featUsageKind())}"]`));
    if (back) back.checked = true;
    return;
  }
  const before = featUsageKind();
  try {
    state.settings = await api('PUT', 'settings', { ...usageBody(kind), ...vat });
    applyFeatures();
    if (kind === 'selling' && before !== 'selling' && typeof testModeOffer === 'function' && isAdmin()) await testModeOffer();
  } catch (e) { fail(e); }
}
