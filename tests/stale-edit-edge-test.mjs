// Audit run 14 (p15g), two sessions, real clicks in Edge (375 and 1280 px, light and dark):
// "Edit" sends only what was changed in the window and asks when that changed elsewhere meanwhile; a deleted entry keeps the input;
// a session that runs out shows the sign-in above the open window (also with the second factor, another account closes the window);
// "undo" is not pushed away by the next notice; an unreachable server is reported in German. With EDGE_SHOTS=<folder> a PNG per state.
// Without Edge: skipped.
import crypto from 'node:crypto';
import path from 'node:path';
import { eachScreen } from './edge-cdp.mjs';
import { edgeSession, requireEdge } from './edge-page.mjs';
import { ok, startServer, client, totp, setFeatures, fixedPort, tempDir, waitUntil } from './helpers.mjs';
import { run, start } from './gateway-helpers.mjs';

requireEdge();
const data = tempDir('lh-stale-gateway-'); // the address of the gateway is shown only with a connected one
run(data, {}, '--create-key');
const gateway = await start(data, { GATEWAY_PORT: String(await fixedPort()), GATEWAY_SYNC_PORT: String(await fixedPort()) });
const server = await startServer({ env: { GATEWAY_URL: gateway.I, GATEWAY_KEY_FILE: path.join(data, 'sync-key.json'), GATEWAY_INTERVAL_MS: '200' } });
const call = client(server.H);
const PASSWORD = crypto.randomBytes(12).toString('hex');
await call('POST', 'auth/setup', { name: 'chef', password: PASSWORD });
await call('POST', 'users', { name: 'kollege', password: PASSWORD, role: 'admin' });
await setFeatures(call, { customers: true, guest_gateway: true, email: true, shipments: true });
await call('PUT', 'settings', { usage_type: 'selling', liability_confirmed: true });
ok(await waitUntil(async () => (await call('GET', 'gateway/status')).body.connected === true, 40000, 150), 'Pforte verbunden');
await call('POST', 'auth/login', { name: 'kollege', password: PASSWORD }, 'k'); // the second session
/** The second session. @param {string} method @param {string} path @param {object} [body] @returns {Promise<any>} */
const other = async (method, path, body) => (await call(method, path, body, 'k')).body;

/** The page helpers and the Edge connection of this run. */
let page, edge;
/** Click with the mouse (a real event). @param {string} expression element @returns {Promise<boolean>} */
async function tap(expression) {
  if (!await page.waitFor(`(${expression})`)) return false;
  // sections that load late still move the page: measure until the element stays where it is
  const at = JSON.parse(await page.inPage(`(async () => { const spot = () => { const e = ${expression}; e.scrollIntoView({ block: 'center', behavior: 'instant' });
      const r = e.getBoundingClientRect(); return JSON.stringify({ x: r.x + r.width / 2, y: r.y + r.height / 2 }); };
    let last = spot();
    for (let i = 0; i < 40; i++) { await new Promise((done) => setTimeout(done, 150)); const now = spot(); if (now === last) break; last = now; } // time matters: two looks apart
    return last; })()`));
  for (const type of ['mousePressed', 'mouseReleased']) await edge.dispatch('Input.dispatchMouseEvent', { type, ...at, button: 'left', clickCount: 1 });
  return true;
}
/** Element by selector as expression. @param {string} selector @returns {string} */
const q = (selector) => `document.querySelector(${JSON.stringify(selector)})`;
/** Click into a field and replace its text by typing. @param {string} selector @param {string} text @returns {Promise<void>} */
async function type(selector, text) {
  await tap(q(selector));
  await page.inPage(`(${q(selector)}.select(), true)`);
  await edge.dispatch('Input.insertText', { text });
}
/** Press the window's save button. @returns {Promise<boolean>} */
const save = () => tap(q('#modal button[type=submit]'));
/** Wait until the window is gone. @returns {Promise<boolean>} */
const closed = () => page.waitFor('!document.querySelector("#modal[open]")');
/** Record requests and questions from here on. @param {boolean} [yes] answer to questions @returns {Promise<any>} */
const watch = (yes = false) => page.inPage(`(() => { window.__asked = []; window.__sent = []; window.confirm = (m) => (window.__asked.push(m), ${yes});
  if (!window.__fetch) { window.__fetch = window.fetch; window.fetch = (u, o) => {
    if (o && o.method && o.method !== 'GET') window.__sent.push(o.method + ' ' + u + ' ' + (o.body || ''));
    return window.__fetch(u, o); }; } return true; })()`);
/** Requests that changed something since watch(). @returns {Promise<string>} */
const sent = async () => String(await page.inPage('window.__sent.join("\\n")'));
/** Questions asked since watch(). @returns {Promise<string>} */
const asked = async () => String(await page.inPage('window.__asked.join(" | ")'));
/** Text of the notice. @returns {Promise<string>} */
const toastText = () => page.inPage('document.querySelector("#toast").textContent');
/** A new spool. @param {object} [fields] @returns {Promise<any>} */
const newSpool = (fields = {}) => other('POST', 'spools', { manufacturer: 'Sunlu', material: 'PETG', color: 'Orange', weight_g: 1000, status: 'opened',
  remaining_g: 500, ...fields });
/** Open the edit window of a record, as the button "Bearbeiten" does. @param {any} record @param {string} [table] @returns {Promise<void>} */
async function editWindow(record, table = 'spools') {
  await page.inPage(`(formEditRecord('${table}', ${JSON.stringify(record)}, () => {}), true)`);
  await page.waitFor('document.querySelector("#modal[open] [name=notes]")');
}

/** Nothing changed; only the note changed while the other session books. @param {string} tag @returns {Promise<any>} the spool */
async function oneSideChanged(tag) {
  const s = await newSpool();
  await page.open('#stock', 'typeof formEditRecord === "function" && document.querySelector("#view button")');
  await watch();
  await editWindow(s);
  await save();
  ok(await closed() && await sent() === '', `${tag}: nichts geändert: nichts gesendet, Fenster zu (${await sent()})`);

  await watch();
  await editWindow(s);
  await other('PUT', `spools/${s.id}`, { remaining_g: 300 });
  await type('#modal [name=notes]', 'Regal 3');
  await save();
  await closed();
  let now = await other('GET', `spools/${s.id}`);
  ok(now.remaining_g === 300 && now.notes === 'Regal 3', `${tag}: nur die Notiz gesendet, die Buchung bleibt (${now.remaining_g} g, ${now.notes}; ${await sent()})`);
  ok(await asked() === '', `${tag}: ohne Überschneidung keine Rückfrage`);
  return now;
}
/** Both change the rest. @param {any} s spool @param {string} tag @param {number} width @returns {Promise<void>} */
async function bothChanged(s, tag, width) {
  await watch(false);
  await editWindow(s);
  await other('PUT', `spools/${s.id}`, { remaining_g: 250 });
  await type('#modal [name=remaining_g]', '400');
  await save();
  ok(await page.waitFor('window.__asked.length === 1'), `${tag}: beide ändern den Rest: Rückfrage`);
  const question = await asked();
  ok(question.includes('250') && question.includes('400') && question.includes('Restgewicht'), `${tag}: beide Werte genannt: ${question.replaceAll('\n', ' ')}`);
  await page.settled();
  ok((await other('GET', `spools/${s.id}`)).remaining_g === 250 && await page.inPage('!!document.querySelector("#modal[open]")'),
    `${tag}: „Abbrechen“: nichts überschrieben, Fenster offen`);
  await page.shot(`stale-question-${width}`);
  await watch(true);
  await save();
  await closed();
  ok((await other('GET', `spools/${s.id}`)).remaining_g === 400, `${tag}: „OK“: der eigene Wert steht`);
}
/** The other session deletes the spool. @param {string} tag @param {number} width @returns {Promise<void>} */
async function deletedElsewhere(tag, width) {
  const s = await newSpool();
  await watch();
  await editWindow(s);
  await other('DELETE', `spools/${s.id}`);
  await type('#modal [name=notes]', 'nicht verlieren');
  await page.inPage('(window.__errors.length = 0, true)');
  await save();
  ok(await page.waitFor('document.querySelector("#toast").textContent.includes("gelöscht")'), `${tag}: gelöschter Eintrag: ${await toastText()}`);
  await page.settled();
  ok(await page.inPage('document.querySelector("#modal[open] [name=notes]")?.value === "nicht verlieren"'), `${tag}: Eingabe bleibt stehen`);
  await page.inPage('(window.__errors.length = 0, true)');
  await page.check(tag, 'gelöschter Eintrag', width);
  await page.inPage('formModal.close()');
}

/** The customer card has its own way of saving. @param {string} tag @returns {Promise<void>} */
async function customerCard(tag) {
  const c = await other('POST', 'customers', { name: 'Muster', phone: '111' });
  await page.open('#stock', 'typeof salesEditCustomer === "function" && document.querySelector("#view button")');
  await watch();
  await page.inPage(`(salesEditCustomer(${JSON.stringify(await other('GET', `customers/${c.id}`))}), true)`);
  await other('PUT', `customers/${c.id}`, { name: 'Muster GmbH' });
  await type('#modal [name=phone]', '222');
  await save();
  await closed();
  const now = await other('GET', `customers/${c.id}`);
  ok(now.name === 'Muster GmbH' && now.phone === '222', `${tag}: Kundenfenster: ${now.name}, ${now.phone}`);
}
/** The settings form of the print costs. @param {string} tag @returns {Promise<void>} */
async function costForm(tag) {
  await other('PUT', 'settings', { power_price: 0.3, drying_weeks: 8 });
  await page.open('#settings?g=costs', 'document.querySelector("#set-form")');
  await page.waitFor('routerRouteDone === routerRouteSeq');
  await page.settled();
  await page.inPage('[(document.querySelector("#set-form").closest("details") || {}), ...document.querySelectorAll("#set-form details")].forEach((d) => { d.open = true; })');
  await page.settled();
  await watch();
  await other('PUT', 'settings', { power_price: 0.45 });
  await type('#set-form [name=drying_weeks]', '12');
  await tap(q('#set-form button[type=submit]'));
  ok(await page.waitFor('window.__sent.length === 1'), `${tag}: Einstellungen gesendet: ${await sent()}`);
  await page.settled();
  const st = await other('GET', 'settings');
  ok(Number(st.power_price) === 0.45 && Number(st.drying_weeks) === 12, `${tag}: Strompreis der anderen Sitzung bleibt (${st.power_price}, ${st.drying_weeks})`);
}

/** The session runs out with a window open. @param {string} tag @param {number} width @param {{ name: string, secret?: string }} who @returns {Promise<void>} */
async function expired(tag, width, who) {
  const s = await newSpool();
  await page.open('#stock', 'typeof formEditRecord === "function" && document.querySelector("#view button")');
  await watch();
  await editWindow(s);
  await type('#modal [name=notes]', 'bleibt stehen');
  await page.inPage('api("POST", "auth/logout").then(() => true)');
  await save();
  ok(await page.waitFor('document.querySelector("#auth-name")'), `${tag}: Anmeldung erscheint`);
  ok(await page.inPage(`(() => { const e = document.querySelector('#auth-name'), r = e.getBoundingClientRect();
    return document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2) === e; })()`), `${tag}: Anmeldung liegt über dem Fenster und lässt sich antippen`);
  await page.shot(`stale-login-${width}-${who.name}`);
  await edge.dispatch('Input.dispatchKeyEvent', { type: 'keyDown', key: 'Escape', code: 'Escape', windowsVirtualKeyCode: 27 });
  await edge.dispatch('Input.dispatchKeyEvent', { type: 'keyUp', key: 'Escape', code: 'Escape', windowsVirtualKeyCode: 27 });
  ok(await page.inPage('!!document.querySelector("#auth-name")'), `${tag}: Esc schließt die Anmeldung nicht`);
  await page.waitFor('document.activeElement?.id === "auth-name"'); // the sign-in focuses it a moment later, typing before could land elsewhere
  await type('#auth-name', who.name); await type('#auth-form [name=password]', PASSWORD);
  await tap(q('#auth-form button[type=submit]'));
  if (who.secret) {
    ok(await page.waitFor('document.querySelector("#auth-code-wrap") && !document.querySelector("#auth-code-wrap").hidden'), `${tag}: zweiter Faktor gefragt`);
    await type('#auth-code', totp(who.secret, 1));
    await tap(q('#auth-form button[type=submit]'));
  }
  return s;
}
/** Same account: go on in the window. @param {string} tag @param {number} width @returns {Promise<void>} */
async function sameAccount(tag, width) {
  const s = await expired(tag, width, { name: 'chef' });
  ok(await page.waitFor('!document.querySelector("#auth-screen")'), `${tag}: angemeldet`);
  ok(await page.inPage('document.querySelector("#modal[open] [name=notes]")?.value === "bleibt stehen"'), `${tag}: Fenster und Eingabe sind noch da`);
  await save();
  await closed();
  ok((await other('GET', `spools/${s.id}`)).notes === 'bleibt stehen', `${tag}: danach gespeichert`);
}

/** Offer to undo and a second notice; server not reachable. @param {string} tag @param {number} width @returns {Promise<void>} */
async function notices(tag, width) {
  const s = await newSpool({ status: 'new', remaining_g: null, color: `Blau ${tag}` });
  await page.open('#stock', 'document.querySelector("#view button")');
  await watch(true);
  await page.inPage('(undoChange("Angebrochen", [{ id: 0, was: {}, now: {} }]), amsPlaceIn({ id: 0 }, {}), true)');
  ok(await page.waitFor('document.querySelector("#toast").textContent.includes("Noch keine AMS")'), `${tag}: Folgemeldung erscheint`);
  ok(await page.inPage('!!document.querySelector("#toast.show .toast-undo")'), `${tag}: „Rückgängig“ bleibt erreichbar (${await toastText()})`);
  await page.check(tag, 'zwei Meldungen', width);
  await page.shot(`stale-toast-${width}`);

  await editWindow(s);
  await type('#modal [name=notes]', 'offline getippt');
  await edge.dispatch('Network.setBlockedURLs', { urls: ['*/api/*'] });
  await page.inPage('(document.querySelector("#toast").className = "toast", window.__errors.length = 0, true)');
  await save();
  ok(await page.waitFor('document.querySelector("#toast").textContent.includes("Keine Verbindung")'), `${tag}: deutsche Meldung: ${await toastText()}`);
  ok(await page.inPage('document.querySelector("#modal[open] [name=notes]")?.value === "offline getippt"'), `${tag}: Eingabe bleibt`);
  await edge.dispatch('Network.setBlockedURLs', { urls: [] });
  ok(await page.inPage('(() => { const e = new Event("beforeunload", { cancelable: true }); dispatchEvent(e); return e.defaultPrevented; })()'),
    `${tag}: Neuladen und Schließen fragen bei ungespeicherter Eingabe`);
  await page.inPage('formModal.close()');
  ok(await page.inPage('(() => { const e = new Event("beforeunload", { cancelable: true }); dispatchEvent(e); return !e.defaultPrevented; })()'),
    `${tag}: ohne offenes Fenster keine Frage`);
}

/** A button of the accessory card opens another window: typed input is asked about first. @param {string} tag @returns {Promise<void>} */
async function accessoryCard(tag) {
  const item = await other('POST', 'accessories', { description: `Nadeln ${tag}`, category: 'Zubehör', date: '2026-12-01', price: '3', pack_qty: 5 });
  await other('POST', 'accessories', { description: `Zweite ${tag}`, category: 'Zubehör', date: '2026-12-01', price: '3', pack_qty: 5 }); // to merge into
  for (const button of ['#accessories-rename', '#accessories-pack', '#accessories-merge', '[data-zubrow]']) {
    await page.open(`#accessories?id=${item.id}`, 'document.querySelector("#modal[open] #accessories-rename")');
    await page.settled();
    await watch(false);
    await type('#modal [name=qty]', '3');
    await tap(q(`#modal ${button}`));
    ok(await page.waitFor('window.__asked.length === 1'), `${tag}: ${button}: Rückfrage vor dem Verlassen`);
    ok(await page.inPage('document.querySelector("#modal[open] [name=qty]")?.value === "3"'), `${tag}: ${button}: „Abbrechen“ behält die Eingabe`);
    await watch(true);
    await tap(q(`#modal ${button}`));
    ok(await page.waitFor('!document.querySelector("#modal #accessories-rename")'), `${tag}: ${button}: „OK“ geht weiter`);
  }
}
/** Settings page of its own route: the address of the gateway was changed elsewhere. @param {string} tag @returns {Promise<void>} */
async function gatewayAddress(tag) {
  await other('PUT', 'settings', { gateway_guest_address: 'https://alt.example.de' });
  await page.open('#guests', 'document.querySelector("#guest-admin-adr-change")');
  await page.settled();
  await watch(false);
  await tap(q('#guest-admin-adr-change'));
  await type('#guest-admin-adr-new', 'https://neu.example.de');
  await other('PUT', 'settings', { gateway_guest_address: 'https://dort.example.de' });
  await tap(q('#guest-admin-adr-save'));
  ok(await page.waitFor('window.__asked.length === 1'), `${tag}: Adresse der Pforte: Rückfrage (${await asked()} ${await toastText()})`);
  const now = (await other('GET', 'settings')).gateway_guest_address;
  ok(now === 'https://dort.example.de', `${tag}: Adresse der Pforte: „Abbrechen“ lässt die andere Änderung stehen (${now})`);
}

/** A form of its own route: the mail server was changed elsewhere, here only the sender's name. @param {string} tag @returns {Promise<void>} */
async function mailServer(tag) {
  const base = { host: 'smtp.alt.example', port: '587', secure: 'starttls', user: '', pass: '', from: 'ich@example.de', from_name: 'Alt' };
  await other('PUT', 'mail/config', base);
  await page.open('#settings?g=notify&f=mail-settings', 'document.querySelector("#mail-form [name=host]")?.value === "smtp.alt.example"');
  await page.settled();
  await watch(false);
  await type('#mail-form [name=from_name]', 'Werkstatt');
  await other('PUT', 'mail/config', { ...base, host: 'smtp.dort.example' });
  await tap(q('#mail-form button[type=submit]'));
  ok(await page.waitFor('window.__sent.length === 1'), `${tag}: Mailserver: gespeichert (${await toastText()})`);
  await page.settled();
  const now = await other('GET', 'mail/config');
  ok(now.host === 'smtp.dort.example' && now.from_name === 'Werkstatt', `${tag}: Mailserver: der andere Server bleibt (${now.host}, ${now.from_name}; ${await sent()})`);
}

/** The role as the server holds it. @param {number} id account @returns {Promise<string|undefined>} */
const storedUserRole = async (id) => (await other('GET', 'users')).users.find((u) => u.id === id)?.role;
/** Choose a role in the window, touching the field first as a finger does. @param {string} userRole @returns {Promise<any>} */
const pickUserRole = (userRole) => page.inPage(`(() => { const e = document.querySelector('#modal [name=role]');
  e.dispatchEvent(new Event('pointerdown', { bubbles: true })); e.value = '${userRole}'; e.dispatchEvent(new Event('change', { bubbles: true })); return true; })()`);
/** The window of an account, as its button in the list opens it. @param {number} id @returns {Promise<any>} */
const accountWindow = (id) => page.inPage(`(async () => { const info = await api('GET', 'users'); info.starts = await api('GET', 'comfort/startpage?all=1');
  authUserDialog(info, info.users.find((u) => u.id === ${id}), () => {}); return true; })()`);
/** Accounts: another admin changed the role while the window is open. @param {string} tag @param {number} width @returns {Promise<{ id: number, name: string }>} */
async function accountBoth(tag, width) {
  const name = `helfer-${crypto.randomBytes(3).toString('hex')}`;
  await other('POST', 'users', { name, password: PASSWORD, role: 'workshop' });
  const { id } = (await other('GET', 'users')).users.find((u) => u.name === name);
  await page.open('#settings?g=account', 'typeof authUserDialog === "function" && document.querySelector("#view button")');
  await page.settled();
  await watch(false);
  await accountWindow(id);
  await other('PUT', `users/${id}`, { role: 'admin' });
  await pickUserRole('view');
  await save();
  ok(await page.waitFor('window.__asked.length === 1'), `${tag}: Benutzer: beide ändern die Rolle: Rückfrage (${(await asked()).replaceAll('\n', ' ')})`);
  await page.settled();
  ok(await storedUserRole(id) === 'admin' && await page.inPage('!!document.querySelector("#modal[open]")'), `${tag}: Benutzer: „Abbrechen“ überschreibt nichts, Fenster offen`);
  await page.shot(`stale-account-${width}`);
  await watch(true);
  await save();
  ok(await closed() && await storedUserRole(id) === 'view', `${tag}: Benutzer: „OK“: die eigene Rolle steht`);
  return { id, name };
}
/**
 * Only the password here, the role elsewhere: no question, both stay. Then the account is deleted elsewhere.
 * @param {string} tag
 * @param {{ id: number, name: string }} account
 * @returns {Promise<void>}
 */
async function accountPassword(tag, { id, name }) {
  await watch(false);
  await accountWindow(id);
  await other('PUT', `users/${id}`, { role: 'workshop' });
  await type('#modal [name=password]', `${PASSWORD}x`);
  await save();
  ok(await closed() && await asked() === '' && await storedUserRole(id) === 'workshop', `${tag}: Benutzer: neues Passwort lässt die andere Rolle stehen (${await asked()})`);
  ok((await call('POST', 'auth/login', { name, password: `${PASSWORD}x` }, 'h')).status === 200, `${tag}: Benutzer: neues Passwort gilt`);
  await accountWindow(id);
  await other('DELETE', `users/${id}`);
  await pickUserRole('admin');
  await save();
  ok(await page.waitFor('document.querySelector("#toast").textContent.includes("Konto gibt es nicht mehr")') && await page.inPage('!!document.querySelector("#modal[open]")'),
    `${tag}: Benutzer: gelöschtes Konto wird gemeldet, Fenster offen: ${await toastText()}`);
  await page.inPage('(window.__errors.length = 0, formModal.close(), true)');
}

/** Incoming: the date was set elsewhere while the window is open, here only a note. @param {string} tag @returns {Promise<void>} */
async function incomingExpected(tag) {
  const draft = { date: '2026-12-20', shop: `Laden ${tag}`, items: [{ kind: 'expense', description: 'Düse', price: '4' }] };
  const entry = await other('POST', 'incoming', { draft, expected: '2027-01-05' });
  await page.open('#inflow', `document.querySelector('[data-inflowexpected="${entry.id}"]')`);
  await page.settled();
  await watch(false);
  await tap(q(`[data-inflowexpected="${entry.id}"]`));
  await page.waitFor('document.querySelector("#modal[open] [name=note]")');
  await other('PUT', `incoming/${entry.id}`, { draft, expected: '2027-01-12' });
  await type('#modal [name=note]', 'beim Nachbarn');
  await save();
  ok(await closed(), `${tag}: Zulauf: Fenster zu (${await toastText()})`);
  const now = (await other('GET', 'incoming')).find((x) => x.id === entry.id);
  ok(now.expected === '2027-01-12' && now.note === 'beim Nachbarn', `${tag}: Zulauf: das andere Datum bleibt (${now.expected}, ${now.note}; ${await sent()})`);
}

/** Uploads run over XMLHttpRequest: a broken connection is reported in German there too. @returns {Promise<void>} */
async function brokenUploads() {
  await page.open('#stock', 'typeof libraryUploadFile === "function"');
  const messages = await page.inPage(`(async () => {
    const open = XMLHttpRequest.prototype.open;
    XMLHttpRequest.prototype.open = function (method) { return open.call(this, method, 'http://127.0.0.1:1/'); };
    const file = new File(['x'], 'a.stl');
    const calls = [libraryUploadFile(file, '/x', () => {}), wishFileUpload(1, file, null), authMigrationUpload(file, () => {})];
    const out = await Promise.all(calls.map((c) => c.then(() => 'gesendet', (e) => e.message)));
    XMLHttpRequest.prototype.open = open;
    return out.join('|');
  })()`);
  ok(String(messages).split('|').every((m) => m.startsWith('Keine Verbindung zu Layerholm')), `Uploads bei Abbruch: deutsche Meldung (${messages})`);
}

await edgeSession('edge-stale-', server, call, async (helpers, connection) => {
  page = helpers; edge = connection;
  await eachScreen(edge, async ({ tag, width }) => {
    await bothChanged(await oneSideChanged(tag), tag, width);
    await deletedElsewhere(tag, width);
    await customerCard(tag);
    await costForm(tag);
    await accessoryCard(tag);
    await gatewayAddress(tag);
    await mailServer(tag);
    await incomingExpected(tag);
    await accountPassword(tag, await accountBoth(tag, width));
    await sameAccount(tag, width);
    await notices(tag, width);
  });

  await brokenUploads();

  // another account and the second factor, once each
  const setup = (await call('POST', 'auth/2fa/setup', {}, 'k')).body;
  await call('POST', 'auth/2fa/enable', { password: PASSWORD, code: totp(setup.secret) }, 'k');
  await expired('zweiter Faktor, anderes Konto', 1280, { name: 'kollege', secret: setup.secret });
  ok(await page.waitFor('!document.querySelector("#auth-screen") && typeof me === "object" && me?.name === "kollege"'), 'anderes Konto: angemeldet');
  ok(await page.inPage('!document.querySelector("#modal[open]") && !document.querySelector("#modal [name=notes]")?.value'), 'anderes Konto: das Fenster ist weg');
});
await gateway.stop();
