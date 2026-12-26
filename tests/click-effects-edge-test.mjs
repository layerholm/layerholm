// Clicks with their effect, in Edge at 375 and 1280 px, light and dark (app and guest gateway as real processes):
//   app:   „Ablehnen“ of a wish (with reason), delete a wish (question answered no, then yes)
//   guest: „Code nicht gefunden?“, „Später weitermachen“, „Passt“, „Als Datei speichern“, „Konto löschen“ (wrong, then right password)
// Every click is checked on the server and on the screen. With EDGE_SHOTS=<folder> a PNG per state. Without Edge: skipped.
import { ok, setFeatures, lineRead, APP_URL } from './helpers.mjs';
import { startWithApp, setupConnected, guestInvite } from './gateway-helpers.mjs';
import { requireEdge, waitInPage, shotOf, checkPage } from './edge-page.mjs';
import { edgeBegin, edgeCookie, edgeStop, edgeOpen, eachScreen, ERROR_CATCHER, settled } from './edge-cdp.mjs';
import { localDay } from './local-day.mjs';

requireEdge();
const { DELETIONS_PER_HOUR } = await import(`${APP_URL}/lib/gateway/gateway-guest-delete.js`);
let deletions = 0;
const PASSWORD = 'Lila-Pinguin-Tanzt-77!';
const h = await startWithApp('lh-clicks-');
const { call, guest } = h;
let edge, start;

/** Evaluate in the page. @param {string} code @returns {Promise<any>} */
const inPage = (code) => edge.evalInPage(code);
/** Wait until the expression is true in the page. @param {string} ready @returns {Promise<boolean>} */
const shows = (ready) => waitInPage(edge, ready);
/** Click the first element of the selector (and with this exact text, if given). @param {string} selector @param {string} [text] @returns {Promise<boolean>} */
const click = (selector, text) => inPage(`(() => { const el = [...document.querySelectorAll(${JSON.stringify(selector)})]
  .find((e) => ${text === undefined} || e.textContent.trim() === ${JSON.stringify(text || '')}); if (el) el.click(); return !!el; })()`);
/** Visible text of the page contains the word. @param {string} text @returns {string} */
const says = (text) => `document.body.innerText.includes(${JSON.stringify(text)})`;
// the account area comes last: the headline alone is there before the page is complete
const OVERVIEW = "[...document.querySelectorAll('summary')].some((s) => s.textContent === 'Mein Konto')";
/** The wish in the app, or undefined. */
const appWish = h.appWish;

/**
 * A guest with an account that the app knows.
 * @param {string} name
 * @returns {Promise<{ id: number, cookie: string }>}
 */
async function newGuest(name) {
  const person = await guestInvite(call, guest, name);
  await h.waitUntil(async () => (await call('GET', 'gateway/guests')).body.guests.find((/** @type {any} */ g) => g.user_id === person.id)?.state === 'active');
  return person;
}
/**
 * A wish of the guest that has arrived in the app.
 * @param {string} cookie
 * @param {string} title
 * @returns {Promise<any>}
 */
async function newWish(cookie, title) {
  await guest('POST', '/api/wishes', { title, material: 'PLA', colors: [{ name: 'Rot', hex: '#ff0000' }], quantity: 1 }, cookie);
  await h.waitUntil(async () => !!(await appWish(title)));
  return appWish(title);
}

/**
 * App: delete a wish, first answering the question with no.
 * @param {string} tag screen label
 * @param {any} remove the wish
 * @returns {Promise<void>}
 */
async function deleteClicks(tag, remove) {
  const button = `#wish-card-${remove.id} [data-wdel]`;
  await inPage('window.confirm = () => false');
  await click(button);
  await settled(edge); // a delete request would have been sent and answered by now
  ok((await appWish(remove.title)) && await inPage(`!!document.querySelector('#wish-card-${remove.id}')`), `${tag}: Löschen mit „Abbrechen“: der Wunsch bleibt`);
  await inPage('window.confirm = () => true');
  ok(await click(button), `${tag}: Löschen: Knopf da`);
  ok(await h.waitUntil(async () => !(await appWish(remove.title))), `${tag}: Löschen: der Wunsch ist auf dem Server weg`);
  ok(await shows(`!document.querySelector('#wish-card-${remove.id}')`), `${tag}: Löschen: die Karte ist weg`);
}

/**
 * App: reject one wish, delete another.
 * @param {string} tag screen label
 * @param {number} width
 * @param {{ cookie: string }} person
 * @param {string} n suffix of the titles
 * @returns {Promise<void>}
 */
async function appClicks(tag, width, person, n) {
  const reject = await newWish(person.cookie, `Ablehnvase ${n}`), remove = await newWish(person.cookie, `Loeschbox ${n}`);
  await edgeCookie(edge, call.jar.a, h.app.H);
  // the first visit of a new browser asks for the device; that window is not what is tested here
  await edgeOpen(edge, `${h.app.H}/#stock`, "document.getElementById('view')?.innerText.length > 0");
  await click('#modal button', 'Später');
  ok(await edgeOpen(edge, `${h.app.H}/#wishes`, `document.querySelector('#wish-card-${reject.id}')`), `${tag}: Wünsche geladen`);
  await click(`#wish-card-${reject.id} [data-wst][data-s="rejected"]`);
  ok(await shows("document.querySelector('#modal textarea[name=reason]')"), `${tag}: Ablehnen: Fenster mit Grund`);
  await shotOf(edge, `app-reject-dialog-${n}`);
  await inPage("document.querySelector('#modal textarea[name=reason]').value = 'Passt nicht zum Drucker'");
  await click('#modal button[type=submit]');
  ok(await h.waitUntil(async () => (await appWish(reject.title))?.status === 'rejected'), `${tag}: Ablehnen: der Server führt den Wunsch als abgelehnt`);
  // rejected wishes move into the closed group „Erledigt / abgelehnt“
  ok(await shows(`document.querySelector('#wish-card-${reject.id}')?.closest('details')`), `${tag}: Ablehnen: die Karte wandert in „Erledigt / abgelehnt“`);
  await inPage(`document.querySelector('#wish-card-${reject.id}').closest('details').open = true`);
  ok(await shows(`document.querySelector('#wish-card-${reject.id}').innerText.toLowerCase().includes('abgelehnt')`), `${tag}: Ablehnen: die Karte zeigt „abgelehnt“`);
  ok(await h.waitUntil(async () => JSON.stringify(await h.gatewayWish(person.cookie, reject.gateway_ref)).includes('Passt nicht zum Drucker')),
    `${tag}: Ablehnen: der Gast liest den Grund`);
  await checkPage(edge, tag, 'Wunschliste nach dem Ablehnen', width);
  await shotOf(edge, `app-rejected-${n}`);

  await deleteClicks(tag, remove);
}

/**
 * Guest: the hint below the login form.
 * @param {string} tag
 * @param {number} width
 * @param {string} n
 * @returns {Promise<void>}
 */
async function codeHint(tag, width, n) {
  await edge.dispatch('Network.clearBrowserCookies');
  ok(await edgeOpen(edge, `${h.gateway.G}/`, "document.querySelector('details.code-not-found summary')"), `${tag}: Anmeldeseite geladen`);
  const height = "document.querySelector('details.code-not-found ul').checkVisibility()";
  ok((await inPage(height)) === false, `${tag}: „Code nicht gefunden?“ ist zu`);
  await click('details.code-not-found summary');
  ok(await shows(`${height} && document.querySelectorAll('details.code-not-found li').length >= 2`), `${tag}: „Code nicht gefunden?“ klappt die Hinweise auf`);
  await checkPage(edge, tag, 'Anmeldeseite mit Hinweisen', width);
  await shotOf(edge, `guest-code-${n}`);
}

/**
 * Guest: a started wish stays as a draft.
 * @param {string} tag
 * @param {number} width
 * @param {string} n
 * @returns {Promise<void>}
 */
async function draftKept(tag, width, n) {
  await click('button', 'Neuer Wunsch');
  ok(await shows("document.querySelector('#guest-title')"), `${tag}: Neuer Wunsch: Formular offen`);
  await inPage("(() => { const i = document.querySelector('#guest-title'); i.value = 'Entwurfshaken'; i.dispatchEvent(new Event('input', { bubbles: true })); })()");
  await click('button', 'Weiter');
  await shows("!document.querySelector('#guest-title')");
  await checkPage(edge, tag, 'zweiter Schritt', width);
  await shotOf(edge, `guest-step2-${n}`);
  ok(await click('button', 'Später weitermachen'), `${tag}: „Später weitermachen“ ist da`);
  ok(await shows(OVERVIEW), `${tag}: „Später weitermachen“ führt zur Übersicht`);
  await click('button', 'Neuer Wunsch');
  ok(await shows(`${says('Farben und Anzahl')} || document.querySelector('#guest-title')?.value === 'Entwurfshaken'`), `${tag}: der Entwurf ist wieder da`);
  await click('button', 'Zurück');
  ok(await shows("document.querySelector('#guest-title')?.value === 'Entwurfshaken'"), `${tag}: der Titel ist erhalten`);
  await click('button', 'Später weitermachen');
  await shows(OVERVIEW);
}

/**
 * Guest: accept the pickup appointment of the workshop.
 * @param {string} tag
 * @param {number} width
 * @param {{ cookie: string }} person
 * @param {string} n
 * @returns {Promise<void>}
 */
async function accept(tag, width, person, n) {
  const title = `Terminvase ${n}`, w = await newWish(person.cookie, title);
  await call('POST', `wishes/${w.id}/plan`);
  await call('PUT', `wishes/${w.id}`, { status: 'printed' });
  await h.waitUntil(async () => (await h.gatewayWish(person.cookie, (await appWish(title)).gateway_ref)).state === 'finished');
  const pick = await call('PUT', `gateway/wish/${w.id}/pickup`, { ready_for_pickup: true, pickup_hint: 'Bitte klingeln', appointment: { day: localDay(2), time: '16:30' } });
  ok(pick.status === 200 && pick.body.appointment?.state === 'proposed', `${tag}: Termin vorgeschlagen`);
  const ref = (await appWish(title)).gateway_ref;
  await h.waitUntil(async () => (await h.gatewayWish(person.cookie, ref)).appointment?.state === 'proposed');
  await edgeOpen(edge, `${h.gateway.G}/`, says(title));
  await inPage(`[...document.querySelectorAll('button.wish')].find((b) => b.innerText.includes(${JSON.stringify(title)})).click()`);
  ok(await shows("[...document.querySelectorAll('#guest-pickup button')].some((b) => b.textContent === 'Passt')"), `${tag}: der Knopf „Passt“ ist da`);
  await shotOf(edge, `guest-appointment-${n}`);
  await click('#guest-pickup button', 'Passt');
  ok(await h.waitUntil(async () => (await call('GET', `gateway/wish/${w.id}/pickup`)).body.appointment?.state === 'confirmed'),
    `${tag}: „Passt“: die App führt den Termin als bestätigt`);
  ok(await shows("![...document.querySelectorAll('#guest-pickup button')].some((b) => b.textContent === 'Passt') && document.querySelector('#guest-pickup-info')"),
    `${tag}: „Passt“: der Knopf ist weg, die Karte bleibt`);
  await checkPage(edge, tag, 'Wunsch nach „Passt“', width);
  await shotOf(edge, `guest-accepted-${n}`);
  await click('button', 'Zur Übersicht');
  await shows(OVERVIEW);
}

/**
 * Guest: the disclosure as a file.
 * @param {string} tag
 * @param {number} width
 * @param {string} name account name
 * @param {string} n
 * @returns {Promise<void>}
 */
async function saveData(tag, width, name, n) {
  await click('summary', 'Mein Konto');
  await click('button', 'Meine Daten (Auskunft)');
  ok(await shows("[...document.querySelectorAll('button')].some((b) => b.textContent === 'Als Datei speichern')"), `${tag}: Auskunft angezeigt`);
  // the download itself is the browser's job: keep what the link would save (the page's CSP forbids fetching the blob address)
  await inPage(`(() => { const make = URL.createObjectURL.bind(URL); URL.createObjectURL = (blob) => { window.__blob = blob; return make(blob); };
    HTMLAnchorElement.prototype.click = function () { window.__savedName = this.download; }; })()`);
  await click('button', 'Als Datei speichern');
  const saved = { name: await inPage('window.__savedName'), t: await inPage('window.__blob.text()') };
  ok(saved.name === 'my-data.json' && JSON.stringify(JSON.parse(saved.t)).includes(name), `${tag}: „Als Datei speichern“: Datei mit den Daten von ${name}`);
  ok(await shows(says('Gespeichert als „my-data.json“')), `${tag}: „Als Datei speichern“: die Seite sagt es`);
  await checkPage(edge, tag, 'Auskunft', width);
  await shotOf(edge, `guest-data-${n}`);
  await click('button', 'Zurück');
  await shows(OVERVIEW);
}

/**
 * Guest: delete the own account.
 * @param {string} tag
 * @param {number} width
 * @param {{ id: number }} person
 * @param {string} name
 * @param {string} n
 * @returns {Promise<void>}
 */
async function deleteAccount(tag, width, person, name, n) {
  await click('summary', 'Mein Konto');
  await click('button', 'Konto löschen …');
  ok(await shows("document.querySelector('#delete-pw')"), `${tag}: Rückfrage zum Löschen`);
  await inPage("document.querySelector('#delete-pw').value = 'not-the-password'");
  await click('button', 'Konto endgültig löschen');
  ok(await shows("document.querySelector('#delete-pw') && [...document.querySelectorAll('.error')].some((e) => e.textContent.trim())"),
    `${tag}: falsches Passwort: Meldung, nichts passiert`);
  ok((await guest('POST', '/api/auth/login', { name, password: PASSWORD })).status === 200, `${tag}: das Konto besteht noch`);
  await shotOf(edge, `guest-delete-wrong-${n}`);
  await inPage(`document.querySelector('#delete-pw').value = ${JSON.stringify(PASSWORD)}`);
  await click('button', 'Konto endgültig löschen');
  ok(await shows(says('Dein Konto ist gelöscht')), `${tag}: die Seite meldet die Löschung`);
  await checkPage(edge, tag, 'Konto gelöscht', width);
  await shotOf(edge, `guest-deleted-${n}`);
  ok((await guest('POST', '/api/auth/login', { name, password: PASSWORD })).status === 401, `${tag}: Anmelden geht nicht mehr`);
  /** No wish of this account is left in the app. */
  const gone = async () => !((await call('GET', 'wishes')).body.items || []).some((/** @type {any} */ w) => w.user_id === person.id);
  // protection against a taken-over gateway: the app deletes only a few self-deletions per hour at once, the others wait
  if (++deletions <= DELETIONS_PER_HOUR) ok(await h.waitUntil(gone), `${tag}: die App löscht die Wünsche des Kontos`);
  else ok(await h.waitUntil(() => !!lineRead(h.app.data, 'SELECT 1 FROM gateway_delete_pending WHERE user_id = ?', person.id)) && !(await gone()),
    `${tag}: über der Grenze von ${DELETIONS_PER_HOUR} je Stunde merkt die App die Löschung vor`);
  await click('button', 'Zur Startseite');
  ok(await shows("document.querySelector('details.code-not-found')"), `${tag}: „Zur Startseite“ führt zur Anmeldung`);
}

try {
  await setupConnected(h, setFeatures);
  await call('POST', 'spools', { manufacturer: 'Test', material: 'PLA', color: 'Rot', color_hex: '#ff0000', weight_g: 1000, price: 20 });
  await setFeatures(call, { guest_gateway_pickup: true, guest_gateway_catalog: true });
  ({ start, edge } = await edgeBegin('edge-clicks-'));
  await edge.dispatch('Page.addScriptToEvaluateOnNewDocument', { source: ERROR_CATCHER });
  let nr = 0;
  await eachScreen(edge, async ({ tag, width, dark }) => {
    const n = `${width}-${dark ? 'dark' : 'light'}`, name = `Gast ${nr += 1}`;
    await edge.dispatch('Network.clearBrowserCookies');
    const person = await newGuest(name);
    await appClicks(tag, width, person, n);
    await codeHint(tag, width, n);
    await edgeCookie(edge, person.cookie, h.gateway.G);
    ok(await edgeOpen(edge, `${h.gateway.G}/`, OVERVIEW), `${tag}: Gast angemeldet`);
    await draftKept(tag, width, n);
    await accept(tag, width, person, n);
    await saveData(tag, width, name, n);
    await deleteAccount(tag, width, person, name, n);
  });
} catch (err) {
  ok(false, `error: ${/** @type {Error} */ (err).stack}`);
} finally {
  if (edge) edge.closeEdge();
  if (start) await edgeStop(start);
  const errors = process.exitCode ? [...h.app.log().split('\n'), ...h.gateway.log().split('\n')] : [];
  for (const line of errors.filter((l) => /error|fehler/i.test(l)).slice(-10)) console.log(`server log: ${line}`);
  await h.stopServers();
}
