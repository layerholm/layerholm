// "Das hat sich inzwischen anderswo geändert" only comes when the server really holds something else than when the window opened.
// The basis of the comparison is the server's value, never a suggestion, an example or a default the window shows. A suggestion is
// stored even if nobody touches it. Each case with its counter test: somebody else really changes the value, the question comes.
// In Edge against the app on 127.0.0.1; without Edge: skipped. Run: node tests/window-server-values-edge-test.mjs
import crypto from 'node:crypto';
import { ok, startServer, client, setFeatures, waitUntil } from './helpers.mjs';
import { requireEdge, edgeSession, APP_STARTED } from './edge-page.mjs';

requireEdge();
const DAY_MS = 86400000, ISO_DATE_LENGTH = 10;
/** A date in the future. @param {number} days @returns {string} */
const inDays = (days) => new Date(Date.now() + days * DAY_MS).toISOString().slice(0, ISO_DATE_LENGTH);
const WANTED = inDays(20), OTHER = inDays(40);
const S = await startServer();
const api = client(S.H);
await api('POST', 'auth/setup', { name: 'chef', password: crypto.randomBytes(9).toString('hex') });
await api('PUT', 'settings', { usage_type: 'selling', liability_confirmed: true });
await setFeatures(api, { wishes: true, wish_dates: true, delivery_date: true, projects: true, guest_gateway: true });
/** @type {any} */ let page;

/** Record the questions instead of showing them; every one is answered with „Abbrechen“. */
const listen = () => page.inPage('window.__asked = []; window.confirm = (m) => { window.__asked.push(m); return false; }');
/** @returns {Promise<string>} the questions asked since listen() */
const asked = () => page.inPage('window.__asked.join(" | ")');
/** @param {string} route @param {string} ready */
const open = async (route, ready) => {
  ok(await page.open(route, `${APP_STARTED} && ${ready}`), `${route} geladen`);
  await listen();
};
/** @param {string} code an expression that is true once done */
const until = (code) => page.waitFor(code);
const SUBMIT = "document.querySelector('#modal form').requestSubmit()";
const CLOSED = "!document.querySelector('#modal[open]')";
/** The stored project of a wish. @param {string} title */
const project = async (title) => (await api('GET', 'projects')).body.find((p) => p.name.includes(title));
/** Accept the wish as a project: the project window opens with the guest's date in it. @param {string} title */
async function accept(title) {
  await api('POST', 'wishes', { title, wanted_by: WANTED });
  const wish = (await api('GET', 'wishes')).body.items.find((w) => w.title === title);
  const button = `[data-invite-project="${wish.id}"]`;
  await open('#wishes', `!!document.querySelector('${button}')`);
  await page.inPage(`document.querySelector('${button}').click()`);
  ok(await until(`document.querySelector('#modal[open] [name="due_date"]')?.value === '${WANTED}'`), `${title}: Wunschtermin steht im Fenster`);
}

/** The guest's date as a suggestion. */
async function suggestion() {
  await accept('Vase');
  await page.inPage(SUBMIT);
  ok(await until(CLOSED), 'Vorschlag unverändert gespeichert: Fenster zu');
  ok((await asked()) === '', `keine Frage, die niemand verursacht hat: ${await asked()}`);
  ok((await project('Vase'))?.due_date === WANTED, 'der Vorschlag ist als Liefertermin gespeichert');
  await accept('Haken');
  await api('PUT', `projects/${(await project('Haken')).id}`, { due_date: OTHER });
  await page.inPage(SUBMIT);
  ok(await until('window.__asked.length > 0'), 'Gegentest: ein anderer setzt den Termin, die Frage kommt');
  ok(/Liefertermin/.test(await asked()) && (await project('Haken')).due_date === OTHER, 'Abbrechen lässt den fremden Termin stehen');
}
/** Limits of the calendar: the app's settings are older than what the fields show. */
async function limits() {
  await open('#calendar', "!!document.querySelector('#calendar-lim')");
  await api('PUT', 'settings', { cal_max_orders: 5 });
  await page.inPage('renderCalendar()');
  ok(await until("document.querySelector('#calendar-lim') && document.body.innerText.includes('5 Projekte')"), 'Kalender zeigt 5');
  await page.inPage("document.querySelector('#calendar-lim').click()");
  await until("!!document.querySelector('#modal[open] [name=cal_max_orders]')");
  await page.inPage("document.querySelector('#modal [name=cal_max_orders]').value = '7'");
  await page.inPage(SUBMIT);
  ok(await until(CLOSED), 'Grenzen gespeichert');
  ok((await asked()) === '' && (await api('GET', 'settings')).body.cal_max_orders === 7, `keine Frage nach eigener Änderung: ${await asked()}`);
}
/** Put a text into a field of the settings page and press its button. @param {string} field @param {string} value @param {string} button */
const save = (field, value, button) => page.inPage(`(() => { const e = document.querySelector('${field}'); e.value = ${JSON.stringify(value)};
  document.querySelector('${button}').click(); })()`);
/** @param {(s: any) => boolean} test */
const stored = (test) => waitUntil(async () => test((await api('GET', 'settings')).body), 20000, 150);
/** The legal texts show an example while nothing is stored. */
async function legal() {
  await api('PUT', 'settings', { guest_customers: 1, guest_imprint: '', guest_privacy_policy: '' });
  await open('#settings', "!!document.querySelector('#legal-imprint')");
  await save('#legal-imprint', 'Musterwerkstatt, Weg 1', '#legal-save');
  ok(await stored((s) => s.guest_imprint === 'Musterwerkstatt, Weg 1'), 'Impressum gespeichert');
  ok((await asked()) === '', `keine Frage gegen den Beispieltext: ${await asked()}`);
  ok((await api('GET', 'settings')).body.guest_privacy_policy.length > 100, 'der gezeigte Beispieltext ist mitgespeichert');
  await api('PUT', 'settings', { guest_imprint: 'von woanders' });
  await save('#legal-imprint', 'mine', '#legal-save');
  ok(await until('window.__asked.length > 0') && /Impressum/.test(await asked()), 'Gegentest: fremdes Impressum, die Frage kommt');
}
/** The material help is a table on the server and lines in the field. */
async function materialHelp() {
  await api('PUT', 'settings', { material_help: { PLA: 'old' } });
  await open('#settings', "!!document.querySelector('#usage-help')");
  await save('#usage-help', 'PLA: fresh', '#usage-guest-save');
  ok(await stored((s) => s.material_help.PLA === 'fresh'), 'Material-Hilfe gespeichert');
  ok((await asked()) === '', `keine Frage nach eigener Änderung: ${await asked()}`);
  await api('PUT', 'settings', { material_help: { PLA: 'theirs' } });
  await save('#usage-help', 'PLA: mine', '#usage-guest-save');
  ok(await until('window.__asked.length > 0'), 'Gegentest: fremde Material-Hilfe, die Frage kommt');
  ok(!/object|\{/.test(await asked()), `die Frage nennt keine Rohdaten: ${await asked()}`);
}

await edgeSession('edge-server-values-', S, api, async (p) => {
  page = p;
  await suggestion();
  await limits();
  await legal();
  await materialHelp();
});
