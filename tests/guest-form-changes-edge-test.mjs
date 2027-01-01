// Guest pages in Edge at 375 and 1280 px, light and dark, with a real gateway: the workshop changes its questions, colors and second factor while a
// guest is busy. Every click is checked on the screen and on the server. With EDGE_SHOTS=<folder> a PNG per state. Without Edge: skipped.
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { ok, tempDir } from './helpers.mjs';
import { run, sendCommand, start, accountPerCommand, guestPort } from './gateway-helpers.mjs';
import { requireEdge, waitInPage, shotOf, checkPage } from './edge-page.mjs';
import { edgeBegin, edgeCookie, edgeStop, edgeOpen, eachScreen, ERROR_CATCHER } from './edge-cdp.mjs';

requireEdge();
const PASSWORD = 'Lila-Pinguin-Tanzt-77!';
const data = tempDir('lh-form-changes-');
run(data, {}, '--create-key');
const KEY = Buffer.from(JSON.parse(fs.readFileSync(path.join(data, 'sync-key.json'), 'utf8')).key, 'hex');
let s = await start(data);
let guest = guestPort(s.G);
let counter = 0;
/** Signed command of the app. @param {string} kind @param {Record<string, unknown>} fields */
const command = async (kind, fields) => {
  const r = await sendCommand(s.I, KEY, ++counter, kind, fields);
  ok(r.status === 200, `Befehl ${kind} (${r.status})`);
};

const COLORS = [{ name: 'Gelb', hex: '#f2c200' }, { name: 'Lila', hex: '#7b2d8b' }, { name: 'Blau', hex: '#1f5fbf' }, { name: 'Rot', hex: '#cc2222' }];
const answers = [{ id: 'a', text: 'Ja', points: { PLA: 3 } }, { id: 'b', text: 'Nein', points: { PETG: 3 } }];
/** Set the question catalog of the workshop. @param {string[]} ids */
const catalog = (ids) => command('catalog_set', { catalog: { version: 2, questions: ids.map((id) => ({ id, text: `Frage zu ${id}?`, answers })) } });
/** Offer and switches of the workshop. @param {object[]} colors @param {boolean} multicolor */
const stock = async (colors, multicolor) => {
  await command('offer_set', { materials: ['PLA', 'PETG'], colors });
  await command('features_set', { pickup: false, catalog: true, wishes: true, multicolor });
};

let edge, begun;
/** @param {string} code */
const inPage = (code) => edge.evalInPage(code);
/** @param {string} ready */
const shows = (ready) => waitInPage(edge, ready);
/** @param {string} text */
const says = (text) => `document.body.innerText.includes(${JSON.stringify(text)})`;
/** Click the button with this text. @param {string} text */
const press = async (text) => {
  ok(await shows(`[...document.querySelectorAll('button')].some((b) => b.textContent === ${JSON.stringify(text)} && !b.disabled)`), `Knopf „${text}“`);
  await inPage(`[...document.querySelectorAll('button')].find((b) => b.textContent === ${JSON.stringify(text)}).click()`);
};
/** @param {string} selector @param {string} value */
const type = (selector, value) => inPage(`(() => { const e = document.querySelector('${selector}'); e.value = ${JSON.stringify(value)};
  e.dispatchEvent(new Event('input', { bubbles: true })); })()`);
/** Tick the radio or checkbox. @param {string} selector */
const tick = (selector) => inPage(`document.querySelector('${selector}').click()`);
/** Screenshot and the checks of a page. @param {{ tag: string, width: number }} at @param {string} name @param {string} what */
async function look(at, name, what) {
  await checkPage(edge, at.tag, what, at.width);
  await shotOf(edge, `${name}-${at.tag.replace(/ /g, '')}`);
}
/** Sign the browser in as this guest and open the guest page. @param {string} cookie */
async function signedIn(cookie) {
  await edge.dispatch('Network.clearBrowserCookies');
  await edgeCookie(edge, cookie, s.G);
  ok(await edgeOpen(edge, `${s.G}/guest`, says('Neuer Wunsch')), 'Gast-Seite geladen');
}

/** M1: the workshop removes an answered question while the guest answers, and again while the draft waits. */
async function questionsChange(at, cookie) {
  await stock(COLORS, true);
  await catalog(['place', 'load']);
  await signedIn(cookie);
  await inPage('sessionStorage.clear()');
  await press('Neuer Wunsch');
  ok(await shows("document.querySelector('#guest-title')"), 'Schritt 1');
  await type('#guest-title', 'Haken');
  await press('Weiter');
  await press('Weiter');
  ok(await shows("document.querySelector('input[name=guest-material]')"), 'Schritt 3');
  await tick('input[value=advise]');
  await press('Weiter');
  await tick('input[name=guest-question]');
  await press('Weiter');
  await tick('input[name=guest-question]');
  await catalog(['load', 'color']);
  await press('Vorschlag zeigen');
  ok(await shows(says('Fragen zum Material geändert')), `${at.tag}: Grund steht da`);
  ok(await shows(says('Frage zu color?')), `${at.tag}: erste offene Frage`);
  await look(at, 'm1-asked-again', 'Beratung nach Katalogwechsel');
  await tick('input[name=guest-question]');
  await press('Vorschlag zeigen');
  await press('Vorschlag übernehmen');
}

/** M1, continued: the questions change while the draft of the guest waits; then the wish is sent. */
async function draftAfterChange(at) {
  await catalog(['extra']);
  ok(await edgeOpen(edge, `${s.G}/guest`, says('Neuer Wunsch')), 'neu geladen');
  await press('Neuer Wunsch');
  ok(await shows(`${says('Frage zu extra?')} && ${says('Fragen zum Material geändert')}`), `${at.tag}: Entwurf nach Neuladen`);
  await tick('input[name=guest-question]');
  await press('Vorschlag zeigen');
  await press('Vorschlag übernehmen');
  await press('Wunsch absenden');
  ok(await shows(says('Dein Wunsch ist angekommen')), `${at.tag}: Absenden klappt`);
  ok(await shows(says('Haken')), `${at.tag}: Titel blieb`);
}

/** M3 and N4: colors that are gone stay, several colors stay on a wish, a draft is told at once. */
async function colorsChange(at, cookie) {
  await stock(COLORS, true);
  const made = await guest('POST', '/api/wishes', { title: 'Vase', colors: COLORS.slice(0, 3), quantity: 1 }, cookie);
  await stock(COLORS.slice(2), false);
  await signedIn(cookie);
  await inPage('sessionStorage.clear()');
  await inPage(`guestDetail('${made.data.ref}')`);
  await press('Wunsch ändern');
  ok(await shows("document.querySelector('button[aria-label=\"Anzahl ändern\"]')"), `${at.tag}: Zusammenfassung`);
  await inPage("document.querySelector('button[aria-label=\"Anzahl ändern\"]').click()");
  ok(await shows("document.querySelectorAll('input[type=checkbox]:checked').length === 3"), `${at.tag}: drei Farben angehakt`);
  await look(at, 'm3-colors', 'Farben nach Lagerwechsel');
  await type('#guest-quantity', '2');
  await press('Übernehmen');
  await press('Änderung speichern');
  ok(await shows(says('Deine Änderung ist gespeichert')), `${at.tag}: gespeichert`);
  const saved = await guest('GET', `/api/wishes/${made.data.ref}`, undefined, cookie);
  ok(saved.data.colors.map((c) => c.name).join() === 'Gelb,Lila,Blau' && saved.data.quantity === 2,
    `${at.tag}: Farben und Reihenfolge blieben (${JSON.stringify(saved.data.colors)})`);
  await inPage(`sessionStorage.setItem('guestWishDraft', JSON.stringify({ title: 'Dose', step: 4, colors: ${JSON.stringify(COLORS.slice(2))} }))`);
  ok(await edgeOpen(edge, `${s.G}/guest`, says('Neuer Wunsch')), 'neu geladen');
  await press('Neuer Wunsch');
  ok(await shows(`${says('druckt gerade nur einfarbig')} && ${says('Schritt 2 von 4')}`), `${at.tag}: Hinweis gleich beim Öffnen`);
  await look(at, 'n4-draft', 'Entwurf mit zwei Farben');
}

/** M2: invitation at home with two-factor demanded from outside, a code in a closed block, and the message from outside. */
async function secondFactor(at, index) {
  await command('settings_set', { from_outside: true, protection: 'two_factor' });
  await command('access_reset_set', { enabled: index % 2 === 0 });
  const token = crypto.randomBytes(18).toString('base64url');
  const name = `Gast${index}zwei`;
  await command('account_create_invitation', { token_hash: crypto.createHash('sha256').update(token).digest('hex'), name, ext_id: 500 + index,
    valid_until: Math.floor(Date.now() / 1000) + 3600, account_expires_at: null, permanent: 1 });
  await edge.dispatch('Network.clearBrowserCookies');
  ok(await edgeOpen(edge, `${s.G}/e/${token}`, "document.querySelector('details[open] #code')"), `${at.tag}: Block offen`);
  ok(await shows(`${says('für unterwegs nötig')} && ${says('Ohne sie kannst du dich von unterwegs nicht anmelden')}`), `${at.tag}: Grund steht da`);
  await look(at, 'm2-invitation', 'Einladung mit Zwei-Faktor von außen');
  await type('#pw', PASSWORD);
  await type('#pw2', PASSWORD);
  await type('#code', '123456');
  await inPage("document.querySelector('#code').closest('details').open = false");
  await press('Konto anlegen');
  ok(await shows(says('wieder zugeklappt')), `${at.tag}: Nachfrage`);
  await look(at, 'm2-ask', 'Nachfrage zum Code');
  await press('Ohne Zwei-Faktor-Anmeldung');
  ok(await shows(says('Neuer Wunsch')), `${at.tag}: Konto ohne Zwei-Faktor, ausdrücklich gewählt`);
  return name;
}

/** M2: the reset page is the same form: open block, and the question about a code in a closed block. */
async function resetPage(at, index) {
  await command('access_reset_set', { enabled: true });
  const token = crypto.randomBytes(18).toString('base64url');
  await command('access_reset_create', { ext_id: 500 + index, token_hash: crypto.createHash('sha256').update(token).digest('hex'),
    until: Math.floor(Date.now() / 1000) + 3600, created_by: 'chef' });
  await edge.dispatch('Network.clearBrowserCookies');
  ok(await edgeOpen(edge, `${s.G}/reset/${token}`, "document.querySelector('details[open] #code')"), `${at.tag}: Zurücksetzen, Block offen`);
  ok(await shows(says('Ohne sie kannst du dich von unterwegs nicht anmelden')), `${at.tag}: Zurücksetzen, Grund steht da`);
  await look(at, 'm2-reset', 'Zurücksetzen mit Zwei-Faktor von außen');
  await type('#pw', PASSWORD);
  await type('#pw2', PASSWORD);
  await type('#code', '123456');
  await inPage("document.querySelector('#code').closest('details').open = false");
  await press('Neues Passwort speichern');
  ok(await shows(says('wieder zugeklappt')), `${at.tag}: Zurücksetzen, Nachfrage`);
  await look(at, 'm2-reset-ask', 'Zurücksetzen, Nachfrage');
}

/** M2: the message from outside (the gateway runs behind a proxy now, every request counts as outside). */
async function fromOutside(at, name) {
  await edge.dispatch('Network.clearBrowserCookies');
  await edge.dispatch('Network.setExtraHTTPHeaders', { headers: { 'X-Forwarded-For': '203.0.113.9', 'X-Forwarded-Proto': 'https' } });
  ok(await edgeOpen(edge, `${s.G}/guest`, "document.querySelector('input[type=password]')"), `${at.tag}: Anmeldung von außen`);
  await inPage(`(() => { document.querySelector('input[type=text]').value = '${name}'; document.querySelector('input[type=password]').value = '${PASSWORD}'; })()`);
  await press('Anmelden');
  ok(await shows(says('bitte die Werkstatt um einen neuen Link')), `${at.tag}: Meldung nennt den Link`);
  await look(at, 'm2-outside', 'Meldung von außen');
}

if (!s.running) ok(false, `Pforte startet nicht: ${s.log()}`);
else {
  try {
    begun = await edgeBegin('edge-form-changes-');
    edge = begun.edge;
    await edge.dispatch('Page.addScriptToEvaluateOnNewDocument', { source: ERROR_CATCHER });
    await command('settings_set', { from_outside: false, protection: 'two_factor' });
    let index = 0;
    const names = [];
    await eachScreen(edge, async (at) => {
      index += 1;
      const cookie = await accountPerCommand(guest, command, `Gast${index}`, 100 + index);
      ok(cookie.includes('='), `${at.tag}: Konto angelegt`);
      await questionsChange(at, cookie);
      await draftAfterChange(at);
      await colorsChange(at, cookie);
      names.push(await secondFactor(at, index));
      await resetPage(at, index);
      await command('settings_set', { from_outside: false, protection: 'two_factor' });
    });
    await command('settings_set', { from_outside: true, protection: 'two_factor' });
    await command('access_reset_set', { enabled: true });
    await s.stop();
    s = await start(data, { GATEWAY_PROXY: '1' });
    await eachScreen(edge, async (at) => fromOutside(at, names[0]));
  } finally {
    if (begun) await edgeStop(begun.start);
    await s.stop();
  }
}
