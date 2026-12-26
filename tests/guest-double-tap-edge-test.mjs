// Guest pages: a double tap on a button that sends acts once. Real gateway, headless Edge; the page holds every changing request for
// 700 ms and the second tap comes 150 ms after the first, so no request may leave the page twice. Without Edge: skipped.
import { ok } from './helpers.mjs';
import { appRequest } from './gateway-helpers.mjs';
import { localDay } from './local-day.mjs';
import { waitInPage } from './edge-page.mjs';
import { guestEdgeStart, PASSWORD } from './guest-edge-setup.mjs';
import { edgeStop, edgeOpen } from './edge-cdp.mjs';

const { s, KEY, token, guest, begun, edge, inPage, button, press, cookie } = await guestEdgeStart('guesttap', { pickup: true });
/** @param {Record<string, string>} values by selector */
const fill = async (values) => {
  ok(await waitInPage(edge, `!!document.querySelector(${JSON.stringify(Object.keys(values)[0])})`), `field ${Object.keys(values)[0]}`);
  await inPage(`(() => { for (const [selector, value] of Object.entries(${JSON.stringify(values)})) { const e = document.querySelector(selector); e.value = value;
    e.dispatchEvent(new Event('input', { bubbles: true })); } return true; })()`);
};
const HOLD = `(() => {
  sessionStorage.removeItem('tap-sent');
  if (window.__held) return true;
  const real = window.__held = window.fetch.bind(window);
  window.fetch = async (url, options = {}) => {
    const method = (options.method || 'GET').toUpperCase();
    if (method === 'GET' || String(url).includes('password-rules')) return real(url, options); // the rules check runs while typing
    sessionStorage.setItem('tap-sent', JSON.stringify([...JSON.parse(sessionStorage.getItem('tap-sent') || '[]'), method + ' ' + url]));
    await new Promise((r) => setTimeout(r, 700)); // a slow server: the request is still open at the second tap
    return real(url, options);
  };
  return true;
})()`;
/** Tap the button twice and look what left the page. @param {string} text */
async function tapTwice(text) {
  ok(await waitInPage(edge, `!!${button(text)}`), `button „${text}“`);
  await inPage(HOLD);
  await inPage(`(() => { const b = ${button(text)}; b.click(); setTimeout(() => b.click(), 150); return true; })()`); // the time between two taps of a person is what is tested
  await new Promise((r) => setTimeout(r, 2500)); // both taps made and the held requests answered: a second request would be there by now
  const sent = await inPage("JSON.parse(sessionStorage.getItem('tap-sent') || '[]')"); // survives a page that loads anew
  ok(sent.length === 1, `„${text}“: a double tap sends once (${sent.join(', ')})`);
}
/** The guest's wishes. */
const wishes = async () => (await guest('GET', '/api/wishes', undefined, await cookie())).data.wishes;

const STL = JSON.stringify(['solid a', 'facet normal 0 0 1', 'outer loop', 'vertex 0 0 0', 'vertex 1 0 0', 'vertex 0 1 0', 'endloop', 'endfacet', 'endsolid a'].join('\n'));
/** Page script: choose a file in the first file field of this kind, as the guest would. @param {string} kind */
const choose = (kind) => `(async () => { const field = document.querySelector('input[type=file][accept${kind === 'model' ? '*=".stl"' : '^="image"'}]');
  if (!field) return false;
  const canvas = Object.assign(document.createElement('canvas'), { width: 4, height: 4 });
  canvas.getContext('2d').fillRect(0, 0, 4, 4);
  const file = ${kind === 'model'} ? new File([${STL}], 'a.stl')
    : new File([await new Promise((done) => canvas.toBlob(done))], 'a.png', { type: 'image/png' });
  const list = new DataTransfer();
  list.items.add(file);
  field.files = list.files;
  field.dispatchEvent(new Event('change', { bubbles: true }));
  return true; })()`;
const attached = new Set();
/** Add a model and a photo where the form offers it, and remove each with a double tap. */
async function removeTwice() {
  for (const [kind, text] of [['model', 'Datei entfernen'], ['photo', 'Entfernen']]) {
    if (attached.has(kind) || !await inPage(choose(kind))) continue;
    attached.add(kind);
    ok(await waitInPage(edge, `!!${button(text)} && !${button(text)}.hidden`), `the upload is there: ${kind}`);
    await tapTwice(text);
  }
}
/** Pickup appointment: the guest proposes a day, then accepts the proposal of the workshop. */
async function appointment() {
  const app = appRequest(s.I, KEY);
  const made = await guest('POST', '/api/wishes', { title: 'Dose' }, await cookie());
  ok((await app('POST', '/sync/state', { ref: made.data.ref, state: 'ready_for_pickup' })).status === 200, 'the workshop reports the wish ready');
  /** Open the detail of the wish. */
  const open = async () => {
    ok(await edgeOpen(edge, `${s.G}/guest`, `!!document.querySelector('button.wish')`), 'wish list');
    await inPage(`([...document.querySelectorAll('button.wish')].find((b) => b.textContent.includes('Dose')).click(), true)`);
  };
  await open();
  await fill({ '#guest-appointment-day': localDay(1) });
  await tapTwice('Termin vorschlagen');
  const proposal = { ref: made.data.ref, appointment_day: localDay(2), appointment_by: 'workshop', appointment_state: 'proposed' };
  ok((await app('POST', '/sync/state', proposal)).status === 200, 'the workshop proposes another day');
  await open();
  await tapTwice('Passt');
  const stored = (await guest('GET', `/api/wishes/${made.data.ref}`, undefined, await cookie())).data.appointment;
  ok(stored.state === 'confirmed' && stored.day === localDay(2), `the appointment is fixed (${JSON.stringify(stored)})`);
}
/** Signed out: a double tap on "Anmelden" signs in once. */
async function signIn() {
  await edge.dispatch('Network.clearBrowserCookies');
  ok(await edgeOpen(edge, `${s.G}/guest`, `!!${button('Anmelden')}`), 'login page');
  await fill({ '#name': 'Anna', '#pw': PASSWORD });
  await tapTwice('Anmelden');
}

try {
  ok(await edgeOpen(edge, `${s.G}/e/${token}`, `!!document.querySelector('#pw2')`), 'invitation page');
  await fill({ '#pw': PASSWORD, '#pw2': PASSWORD });
  await tapTwice('Konto anlegen');
  ok(await edgeOpen(edge, `${s.G}/guest`, `!!${button('Neuer Wunsch')}`), 'signed in after the invitation');
  await signIn();
  ok(await waitInPage(edge, `!!${button('Neuer Wunsch')}`), 'signed in');

  await press('Neuer Wunsch');
  await fill({ '#guest-title': 'Haken' });
  for (let step = 0; step < 6 && !await inPage(`!!${button('Wunsch absenden')}`); step++) {
    await removeTwice();
    await press('Weiter');
    await inPage(`(document.querySelector('input[name=guest-material]:not(:checked)')?.click(), true)`);
  }
  await tapTwice('Wunsch absenden');
  ok((await wishes()).length === 1, 'one wish on the server');

  await fill({ '#guest-message': 'Geht das bis Freitag?' });
  await tapTwice('Senden');
  const ref = (await wishes())[0].ref;
  const messages = (await guest('GET', `/api/wishes/${ref}`, undefined, await cookie())).data.messages;
  ok(messages.length === 1, `one message on the server (${messages.length})`);

  await appointment();
  ok(attached.size === 2, `model and photo were removed (${[...attached]})`);
  ok(await edgeOpen(edge, `${s.G}/guest`, `!!document.querySelector('button.wish')`), 'wish list');
  await inPage(`([...document.querySelectorAll('button.wish')].find((b) => b.textContent.includes('Haken')).click(), true)`);
  await press('Wunsch zurückziehen');
  await tapTwice('Ja, zurückziehen');

  ok(await edgeOpen(edge, `${s.G}/guest`, `!!${button('Neuer Wunsch')}`), 'back on the list');
  await fill({ '#old-password': PASSWORD, '#new-password': 'Gruener-Kaktus-Singt-88!', '#repeat-password': 'Gruener-Kaktus-Singt-88!' });
  await tapTwice('Passwort ändern');

  await press('Konto löschen …');
  await fill({ '#delete-pw': 'Gruener-Kaktus-Singt-88!' });
  await tapTwice('Konto endgültig löschen');
} catch (e) {
  ok(false, `guest pages: ${e.message}`);
} finally {
  await edgeStop(begun.start);
  await s.stop();
}
