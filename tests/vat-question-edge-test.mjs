// The tax question of „Ich verkaufe“ and the locked customer email in Edge (headless, 127.0.0.1 only), with real mouse clicks: setup assistant and
// settings ask once, nothing preselected, no way on without an answer; the workshop role sees the email field locked. Screens at 375 and 1280 px,
// light and dark. Without Edge: skipped.
import crypto from 'node:crypto';
import { ok, startServer, client, waitUntil, setFeatures } from './helpers.mjs';
import { requireEdge, edgeSession, APP_STARTED } from './edge-page.mjs';
import { eachScreen, edgeCookie } from './edge-cdp.mjs';

requireEdge();
const S = await startServer();
const call = client(S.H, { strictMode: true });
let page, cdp;

/** Run code in the page and wait until the page is quiet again. @param {string} code @returns {Promise<any>} */
async function run(code) {
  const value = await page.inPage(code);
  await page.settled();
  return value;
}
/** Click with the mouse on an element (the hit must land on it, like a finger). @param {string} selector @returns {Promise<void>} */
async function click(selector) {
  // scroll, then check in the same step that nothing else lies at the point: settings pages still grow while their parts load
  const spot = `(() => { const e = document.querySelector('${selector}'); if (!e) return null; e.scrollIntoView({ block: 'center', behavior: 'instant' });
    const r = e.getBoundingClientRect(), x = r.x + Math.min(r.width / 2, 20), y = r.y + r.height / 2, hit = document.elementFromPoint(x, y);
    return hit && e.contains(hit) ? [x, y] : null; })()`;
  await page.settled();
  let at = null;
  await waitUntil(async () => { at = await run(spot); return !!at; });
  ok(!!at, `${selector} ist sichtbar`);
  for (const type of ['mousePressed', 'mouseReleased']) await cdp.dispatch('Input.dispatchMouseEvent', { type, x: at[0], y: at[1], button: 'left', clickCount: 1 });
  await page.settled();
}
/** Click the radio of a usage kind in a group. @param {string} name @param {string} kind @returns {Promise<void>} */
async function choose(name, kind) {
  const value = await run(`usageServerKey('${kind}')`);
  await click(`input[name="${name}"][value="${value}"]`);
}
/** Stored settings. @returns {Promise<any>} */
const stored = () => call('GET', 'settings');
/** Is a dialog open? @param {string} id @returns {Promise<boolean>} */
const open = (id) => run(`!!document.querySelector('#${id}[open]')`);
/** Confirm the liability window if it comes, and put the offer of the test mode off. @returns {Promise<void>} */
async function afterChoice() {
  if (await open('test-mode-offer')) await click('#test-mode-offer button[data-close].btn');
}

/** The setup assistant asks: no preselection, „Weiter“ without an answer does nothing, „Abbrechen“ keeps the choice before. @returns {Promise<void>} */
async function assistant() {
  await page.open('#dash', `${APP_STARTED} && typeof authWizardStep === 'function'`);
  await run('authWizardStep(1)');
  ok(await page.waitFor("!!document.querySelector('#wz-usage')"), 'Einrichtung offen');
  await choose('wz-usage_type', 'selling');
  await click('#liability-dlg button[type=submit]');
  ok(await page.waitFor("!!document.querySelector('#vat-dlg[open]')"), 'Einrichtung: die Frage nach dem Steuersatz kommt');
  ok(await run("document.querySelectorAll('#vat-dlg input[name=vat]:checked').length === 0"), 'nichts ist vorgewählt');
  ok(await run("['Einstellungen › Preise für die Berechnung', 'Steuerberatung'].every((w) => document.querySelector('#vat-dlg').textContent.includes(w))"),
    'mit Menüpfad und Hinweis auf die Steuerberatung');
  await click('#vat-dlg button[type=submit]');
  ok(await open('vat-dlg') && (await stored()).usage_type !== 'selling', 'ohne Antwort geht es nicht weiter');
  await click('#vat-dlg .m-foot button[data-close]');
  ok(await run(`!document.querySelector('#vat-dlg') && featUsageKind() === 'personal'
    && document.querySelector('input[name="wz-usage_type"]:checked').value === usageServerKey('personal')`),
    'Abbrechen: es bleibt bei „Nur für mich“');
  ok((await stored()).vat_answered === false, 'nichts beantwortet');
}
/** Still in the assistant: an own rate from 1 to 100 is taken, then the app goes on. @returns {Promise<void>} */
async function ownRate() {
  await choose('wz-usage_type', 'selling');
  if (await open('liability-dlg')) await click('#liability-dlg button[type=submit]');
  await click('#vat-dlg input[value=own]');
  await run("document.querySelector('#vat-dlg [name=vat_own]').value = '150'");
  await click('#vat-dlg button[type=submit]');
  ok(await open('vat-dlg'), 'ein Satz über 100 wird nicht genommen');
  await run("document.querySelector('#vat-dlg [name=vat_own]').value = '10,7'");
  await click('#vat-dlg button[type=submit]');
  await waitUntil(async () => (await stored()).quote_vat_pct === 10.7);
  const st = await stored();
  ok(st.quote_vat_pct === 10.7 && st.biz_small === '' && st.vat_answered, `eigener Satz gespeichert (${st.quote_vat_pct})`);
  await afterChoice();
}
/** Open Settings › Printing for others. @returns {Promise<void>} */
async function usageSettings() {
  await page.open('#settings?g=others', "!!document.querySelector('#usage-choice input') && typeof usageSwitch === 'function'");
  await page.waitFor("!!document.querySelector('.jump-target')");
  await run('jumpRelease()'); // as a touch does: the page no longer follows the place it led to, a click hits what was measured
  await page.settled();
}
/** Away from „Ich verkaufe“ and back: no second question. @returns {Promise<void>} */
async function noSecondQuestion() {
  await usageSettings();
  await run('window.confirm = () => true');
  await choose('usage_type', 'personal');
  await waitUntil(async () => (await stored()).usage_type === 'personal');
  ok((await stored()).usage_type === 'personal', 'gewechselt zu „Nur für mich“');
  await usageSettings();
  await choose('usage_type', 'selling');
  await waitUntil(async () => (await stored()).usage_type === 'selling');
  ok((await stored()).usage_type === 'selling' && !(await open('vat-dlg')), 'zurück zu „Ich verkaufe“: keine zweite Frage');
  await afterChoice();
}
/** Unanswered in the settings: small business is stored where the invoice reads it. @returns {Promise<void>} */
async function settingsSmall() {
  await call('PUT', 'settings', { usage_type: 'personal', quote_vat_pct: 19 });
  await call('PUT', 'settings', { biz_small: '1', quote_vat_pct: 0 });
  await call('PUT', 'settings', { biz_small: '' });
  ok((await stored()).vat_answered === false, 'Ausgangslage: nie beantwortet');
  await usageSettings();
  await choose('usage_type', 'selling');
  ok(await page.waitFor("!!document.querySelector('#vat-dlg[open]')"), 'Einstellungen: die Frage kommt');
  await click('#vat-dlg .m-head button[data-close]');
  ok((await stored()).usage_type === 'personal', 'Schließen mit ✕: nicht gewechselt');
  await choose('usage_type', 'selling');
  await click('#vat-dlg input[value=small]');
  await click('#vat-dlg button[type=submit]');
  await waitUntil(async () => (await stored()).usage_type === 'selling');
  const st = await stored(), check = await call('GET', 'invoices/check');
  ok(st.biz_small === '1' && st.quote_vat_pct === 0 && check.small === true, `Kleinunternehmer steht in den Rechnungsangaben (${st.biz_small})`);
  await afterChoice();
}
/** Calculation: without an answer the quote text is not copied without VAT, with an answer it is. @returns {Promise<void>} */
async function quoteText() {
  await call('PUT', 'settings', { biz_small: '' });
  const project = await call('POST', 'projects', { name: 'Halter', price_agreed: 20 });
  /** Open the project window with the calculation and press the copy button. @returns {Promise<any>} */
  const copy = async () => {
    await page.open('#projects', `${APP_STARTED} && typeof projectEdit === 'function'`);
    await run(`window.__copied = []; navigator.clipboard.writeText = async (t) => { window.__copied.push(t); };
      api('GET', 'projectsummary?id=${project.id}').then((r) => projectEdit(r[0], [])); 0`);
    await page.waitFor("!!document.querySelector('#pj-quote-copy')");
    await run("document.querySelectorAll('#modal details').forEach((d) => { d.open = true; })");
    await click('#pj-quote-copy');
    return run("[window.__copied.length, document.querySelector('#toast').textContent]");
  };
  const open = await copy();
  ok(open[0] === 0 && /Erst den Steuersatz unter .* festlegen/.test(open[1]), `ohne Antwort wird nichts kopiert (${open[1]})`);
  await call('PUT', 'settings', { biz_small: '1' });
  ok((await copy())[0] === 1, 'Kleinunternehmer: der Angebotstext wird kopiert');
}
/** The question at all screens. @param {any} edge @returns {Promise<void>} */
async function screens(edge) {
  await eachScreen(edge, async ({ tag, width }) => {
    const file = tag.replace(/ /g, '-');
    await page.open('#dash', `${APP_STARTED} && typeof usageVatQuestion === 'function'`);
    await run('usageVatQuestion(); 0');
    await page.waitFor("!!document.querySelector('#vat-dlg[open]')");
    await page.check(tag, 'Steuersatz-Frage', width);
    await page.shot(`steuersatz-${file}`);
  });
}
/** Workshop: the email field is locked and says why, the rest saves. The admin may type. @param {any} edge @returns {Promise<void>} */
async function lockedEmail(edge) {
  await setFeatures(call, { customers: true });
  const customer = await call('POST', 'customers', { name: 'Oma Muster', email: 'oma@example.org' });
  const secret = crypto.randomBytes(9).toString('hex');
  await call('POST', 'users', { name: 'shop', password: secret, role: 'workshop' });
  const card = `api('GET', 'sales/customers?id=${customer.id}').then((r) => salesEditCustomer(r[0])); 0`;
  await secondAccountSaves(edge, customer, card, secret);
}
/** Admin first (open), then the workshop account (locked at all screens, saves). @returns {Promise<void>} */
async function secondAccountSaves(edge, customer, card, secret) {
  await page.open('#dash', `${APP_STARTED} && typeof salesEditCustomer === 'function'`);
  await run(card);
  ok(await page.waitFor("!!document.querySelector('#modal [name=email]')") && await run("!document.querySelector('#modal [name=email]').disabled"), 'Admin: Feld offen');
  await call.plain('POST', 'auth/login', { name: 'shop', password: secret }, 'w');
  await edgeCookie(edge, call.jar.w, S.H);
  await eachScreen(edge, async ({ tag, width }) => {
    await page.open('#dash', `${APP_STARTED} && typeof salesEditCustomer === 'function' && !!me && me.role === 'workshop'`);
    await run(card);
    await page.waitFor("!!document.querySelector('#modal [name=email]')");
    ok(await run("document.querySelector('#modal [name=email]').disabled && /nur ein Admin/.test(document.querySelector('#modal').textContent)"),
      `${tag}: Feld gesperrt, mit Grund`);
    await run("document.querySelector('#modal [name=email]').scrollIntoView({ block: 'center' })");
    await page.check(tag, 'Kundenkarte Werkstatt', width);
    await page.shot(`kunde-${tag.replace(/ /g, '-')}`);
  });
  await click('#modal [name=city]');
  await cdp.dispatch('Input.insertText', { text: 'Musterstadt' });
  await click('#modal button[type=submit]');
  await waitUntil(async () => (await call('GET', `customers/${customer.id}`)).city === 'Musterstadt');
  const after = await call('GET', `customers/${customer.id}`);
  ok(after.city === 'Musterstadt' && after.email === 'oma@example.org', 'Werkstatt speichert den Kunden mit unveränderter Adresse');
}

try {
  await call('POST', 'auth/setup', { name: 'inhaber', password: crypto.randomBytes(9).toString('hex') });
  await edgeSession('edge-vat-', S, call, async (p, edge) => {
    page = p; cdp = edge;
    await edge.dispatch('Emulation.setDeviceMetricsOverride', { width: 1280, height: 1400, deviceScaleFactor: 1, mobile: false }); // everything clicked is on screen
    for (const part of [assistant, ownRate, noSecondQuestion, settingsSmall, quoteText, screens, lockedEmail]) {
      try { await part(edge); } catch (e) { ok(false, `${part.name}: ${e.message}`); }
    }
  });
} catch (e) {
  ok(false, `Fehler: ${e.stack}`);
  await S.stop();
}
