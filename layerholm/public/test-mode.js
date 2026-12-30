'use strict';
/* Layerholm – test mode for selling: try invoices, reminders and customers before the first real document.
   The server marks everything created during the test and deletes it when the admin goes live (lib/billing/test-data.js).
   Here: the windows before the start and before going live, the notice on every affected page and window, and the switch. */
// Prefix: testMode – global names in this file are named testMode… or TEST_MODE_… (checked by tools/global-names.mjs)

/** Pages that show the notice. */
const TEST_MODE_ROUTES = new Set(['invoices', 'dunnings', 'customers', 'board', 'settings']);
/** Window titles that show the notice (invoice, quote, credit note, cancellation, payment, reminder, customer, receipt, mail). */
const TEST_MODE_WINDOWS = /rechnung|angebot|gutschrift|storn|zahlung|mahn|kunde|beleg|mail|K\d{4}/i; // K0001: the customer window
/** What the start window explains. */
const TEST_MODE_EXPLAIN = '<p data-css="margin-top:0">Im Test spielst du alles durch: Kunde, Angebot, Rechnung, Zahlung, Storno, Gutschrift und Mahnungen.</p>'
  + '<ul class="small" data-css="padding-left:18px"><li>Testnummern beginnen mit <b>TEST-</b>. Deine echten Nummern bleiben frei.</li>'
  + '<li>Auf PDF und E-Rechnung steht <b>TEST, keine gültige Rechnung</b>.</li><li>Mails gehen nur an deine eigene Adresse.</li>'
  + '<li>Das Belegarchiv speichert keine Testbelege.</li></ul>'
  + '<p class="small"><b>Beim Umstellen löscht die App:</b> Testrechnungen, Gutschriften, Stornos, Zahlungen, Mahnungen und Testkunden.</p>'
  + '<p class="small" data-css="margin-bottom:0"><b>Es bleiben:</b> Projekte, Drucke, Rollen, Wünsche, deine bisherigen Kunden und deine Einstellungen wie '
  + 'Firmendaten, Logo, Texte und Fristen.</p>';

/** Is the test running? @returns {boolean} */
const testModeOn = () => !!(state.settings && state.settings.invoice_test === true);

/**
 * Own window on top of anything that is open (setup wizard, edit window).
 * @param {{ id: string, title: string, body: string, submit: string, cancel?: string }} spec cancel '' = only one button
 * @returns {Promise<FormData|null>} form values, null = canceled (button, close or Esc)
 */
function testModeDialog({ id, title, body, submit, cancel = 'Abbrechen' }) {
  return new Promise((done) => {
    const dlg = document.createElement('dialog');
    dlg.className = 'modal';
    dlg.id = id;
    dlg.innerHTML = formAppModalHtml(title, body, false, submit, cancel);
    /** @type {FormData|null} */
    let values = null;
    $$('[data-close]', dlg).forEach((b) => b.addEventListener('click', () => dlg.close()));
    dlg.querySelector('form').addEventListener('submit', (ev) => { ev.preventDefault(); values = new FormData(dlg.querySelector('form')); dlg.close(); });
    dlg.addEventListener('close', () => { dlg.remove(); done(values); });
    document.body.appendChild(dlg);
    dlg.showModal();
  });
}
/** Read the settings again and redraw the notice. @returns {Promise<void>} */
async function testModeReload() {
  state.settings = await api('GET', 'settings');
  testModeBanner();
}
/** Switch the test on. @returns {Promise<void>} */
async function testModeStart() {
  await api('POST', 'invoices/test-mode', { action: 'start' });
  await testModeReload();
  toast('Testmodus ist an');
}
/**
 * After choosing "I sell": try first (preselected) or start for real right away.
 * @returns {Promise<void>}
 */
async function testModeOffer() {
  let st;
  try { st = await api('GET', 'invoices/test-mode'); } catch { return; } // no invoicing: nothing to try
  if (st.on || !st.allowed) return;
  /** One of the two ways. */
  const choice = (value, title, text) => `<label class="feat-row"><input type="radio" name="way" value="${value}"${value === 'test' ? ' checked' : ''}>
    <span class="grow"><b>${title}</b><div class="line2 small muted">${text}</div></span></label>`;
  const values = await testModeDialog({ id: 'test-mode-offer', title: 'Erst testen?', submit: 'Weiter', cancel: 'Später',
    body: `<div class="card">${choice('test', 'Erst testen', 'Alles ausprobieren, später mit einem Klick richtig starten.')}
      ${choice('live', 'Gleich richtig starten', 'Die erste Rechnung ist sofort echt.')}</div>${TEST_MODE_EXPLAIN}` });
  if (!values || values.get('way') !== 'test') return;
  try { await testModeStart(); } catch (e) { fail(e); }
}
/** The explanation before the switch in the settings starts the test. @returns {Promise<boolean>} true = started */
async function testModeAskStart() {
  if (!(await testModeDialog({ id: 'test-mode-start', title: 'Testmodus einschalten', body: TEST_MODE_EXPLAIN, submit: 'Test starten' }))) return false;
  try { await testModeStart(); return true; } catch (e) { fail(e); return false; }
}
/**
 * "3 Rechnungen", "1 Mahnung" …
 * @param {{ invoices: number, corrections: number, payments: number, dunnings: number, customers: number }} c counts from the server
 * @returns {string} HTML list
 */
function testModeCountsHtml(c) {
  /** One line with singular or plural. */
  const row = (n, one, many) => `<li><b>${n}</b> ${n === 1 ? one : many}</li>`;
  return `<ul data-css="margin:4px 0 8px;padding-left:18px">${row(c.invoices, 'Testrechnung', 'Testrechnungen')}${row(c.corrections,
    'Gutschrift oder Storno', 'Gutschriften und Stornos')}${row(c.payments, 'Zahlung', 'Zahlungen')}${row(c.dunnings, 'Mahnung', 'Mahnungen')}${row(c.customers,
    'Testkunde', 'Testkunden')}</ul>`;
}
/**
 * Going live: numbers, what is deleted, what stays, confirmation; then delete and report.
 * @returns {Promise<boolean>} true = the test is over
 */
async function testModeFinish() {
  let st;
  try { st = await api('GET', 'invoices/test-mode'); } catch (e) { fail(e); return false; }
  if (!st.on) { await testModeReload(); return true; }
  const body = `<p data-css="margin-top:0"><b>Das löscht die App:</b></p>${testModeCountsHtml(st.counts)}
    <p class="small"><b>Es bleiben:</b> Projekte, Drucke, Rollen, Wünsche, deine bisherigen Kunden und deine Einstellungen wie Firmendaten, Logo, Texte und
      Fristen.</p>
    <p class="small">An Projekten setzt die App Rechnungsnummer, „bezahlt“, Stufe und Testkunde auf den Stand vor dem Test zurück. Was du danach selbst
      geändert hast, bleibt.</p>
    <p class="small notice warn">Vorher legt die App eine Sicherung an. Nach deiner ersten echten Rechnung kannst du nicht mehr testen.</p>
    <label class="check"><input type="checkbox" name="confirm" required> Ja, lösche die Testdaten</label>`;
  if (!(await testModeDialog({ id: 'test-mode-finish', title: 'Jetzt richtig starten?', body, submit: 'Testdaten löschen und starten' }))) return false;
  let result;
  try { result = await api('POST', 'invoices/test-mode', { action: 'finish', confirm: true }); } catch (e) { fail(e); return false; }
  await testModeDialog({ id: 'test-mode-done', title: 'Du startest jetzt richtig', submit: 'Alles klar', cancel: '',
    body: `<p data-css="margin-top:0"><b>Gelöscht:</b></p>${testModeCountsHtml(result.deleted)}<p class="small" data-css="margin-bottom:0">Deine nächste
      Rechnung bekommt eine echte Nummer.</p>` });
  location.reload(); // lists, projects and customers in memory still show the deleted test data
  return true;
}
/**
 * The notice itself; admins get the button to go live.
 * @returns {string} HTML
 */
function testModeNoteHtml() {
  if (!testModeOn()) return '';
  return `<div class="notice warn test-note"><span><b>Testmodus.</b> Rechnungen, Mahnungen und neue Kunden sind nur zur Probe. Beim Umstellen löscht die App sie.</span>${isAdmin()
    ? '<button type="button" class="btn sm" data-test-live>Richtig starten</button>' : ''}</div>`;
}
/** Wire the buttons of the notices inside an element. @param {ParentNode} box @returns {void} */
function testModeWireNote(box) {
  $$('[data-test-live]', box).forEach((b) => b.addEventListener('click', () => testModeFinish()));
}
/** Show or hide the notice above the page (called on every page change). @returns {void} */
function testModeBanner() {
  const box = $('#test-banner');
  if (!box) return;
  const name = (location.hash || '#stock').slice(1).split('?')[0];
  const show = testModeOn() && TEST_MODE_ROUTES.has(name);
  box.hidden = !show;
  box.innerHTML = show ? testModeNoteHtml() : '';
  testModeWireNote(box);
}
/**
 * Put the notice on top of an invoice, payment, reminder or customer window.
 * @param {HTMLElement} dialog window that was just opened
 * @param {string} title its title
 * @returns {void}
 */
function testModeWindow(dialog, title) {
  const body = dialog.querySelector('.m-body');
  if (!testModeOn() || !body || !TEST_MODE_WINDOWS.test(title) || body.querySelector('.test-note')) return;
  body.insertAdjacentHTML('afterbegin', testModeNoteHtml());
  testModeWireNote(body);
}
/** Card with the switch in the invoice settings (admins only), filled by testModeWireSettings. @returns {string} HTML */
const testModeCardHtml = () => (isAdmin() ? '<div class="card card-pad" id="test-mode-card" data-css="margin-top:10px"></div>' : '');
/**
 * The switch with its reason when it is locked.
 * @param {{ on: boolean, allowed: boolean, reason: string }} st state from the server
 * @returns {string} HTML
 */
function testModeSwitchHtml(st) {
  const locked = !st.on && !st.allowed;
  return `<div class="section-title" data-css="margin-top:0"><span>${iconHtml('flask')} Testmodus</span></div>
    <label class="check"><input type="checkbox" id="test-mode-switch"${st.on ? ' checked' : ''}${locked ? ' disabled' : ''}> Rechnungen zur Probe</label>
    <p class="small muted" data-css="margin:4px 0 0">${locked ? esc(st.reason) : st.on
    ? 'Der Test läuft. Schalte ihn aus, wenn du richtig starten willst. Vorher zeigt dir die App, was sie löscht.'
    : 'Alles ausprobieren, bevor die erste echte Rechnung rausgeht.'}</p>`;
}
/** Fill the card and wire the switch. @returns {Promise<void>} */
async function testModeWireSettings() {
  const card = $('#test-mode-card');
  if (!card) return;
  let st;
  try { st = await api('GET', 'invoices/test-mode'); } catch { card.remove(); return; }
  card.innerHTML = testModeSwitchHtml(st);
  $('#test-mode-switch', card)?.addEventListener('change', async (ev) => {
    const box = /** @type {HTMLInputElement} */ (ev.target);
    const done = box.checked ? await testModeAskStart() : await testModeFinish();
    if (!done) box.checked = !box.checked; // canceled or refused: the switch shows what is true
    else await testModeWireSettings();
  });
}
