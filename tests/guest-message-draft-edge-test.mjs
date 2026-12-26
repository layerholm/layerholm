// Guest page in headless Edge with a real gateway: an unsent message text is still there after leaving the wish, going back and reloading, per account and
// wish; after sending or signing out it is gone.
import { ok } from './helpers.mjs';
import { waitInPage } from './edge-page.mjs';
import { guestEdgeStart, PASSWORD } from './guest-edge-setup.mjs';
import { edgeStop, edgeOpen } from './edge-cdp.mjs';

const { s, token, guest, begun, edge, inPage, button, press, cookie } = await guestEdgeStart('guestmessage', {});
/** @param {string} ready */
const shows = (ready) => waitInPage(edge, ready);
/** Load the start page of the guest. */
const startPage = async () => ok(await edgeOpen(edge, `${s.G}/guest`, `!!${button('Neuer Wunsch')}`), 'start page');
/** Open the wish with this title from the list. @param {string} title */
const open = async (title) => {
  const card = `[...document.querySelectorAll('button.wish')].find((b) => b.textContent.includes(${JSON.stringify(title)}))`;
  ok(await shows(`!!${card}`), `wish ${title} in the list`);
  await inPage(`(${card}.click(), true)`);
  ok(await shows(`!!document.querySelector('#guest-message') && document.querySelector('h1').textContent === ${JSON.stringify(title)}`), `${title} open`);
};
/** Text in the message field. */
const field = () => inPage("document.querySelector('#guest-message').value");
/** @param {string} text */
const type = (text) => inPage(`(() => { const f = document.querySelector('#guest-message'); f.value = ${JSON.stringify(text)};
  f.dispatchEvent(new Event('input', { bubbles: true })); return true; })()`);
/** Keys of kept message texts in this browser. */
const kept = async () => JSON.parse(await inPage("JSON.stringify(Object.keys(localStorage).filter((k) => k.includes(':msg:')))"));

try {
  ok(await edgeOpen(edge, `${s.G}/e/${token}`, "!!document.querySelector('#pw2')"), 'invitation page');
  await inPage(`(() => { for (const f of [document.querySelector('#pw'), document.querySelector('#pw2')]) { f.value = ${JSON.stringify(PASSWORD)};
    f.dispatchEvent(new Event('input', { bubbles: true })); } return true; })()`);
  await press('Konto anlegen');
  ok(await shows("!document.querySelector('#pw2')"), 'account created'); // leaving at once would cancel the request
  for (const title of ['Vase', 'Haken']) ok((await guest('POST', '/api/wishes', { title }, await cookie())).status < 300, `wish ${title}`);
  await startPage();
  await open('Vase');
  await type('Bitte in Blau');
  await press('Zur Übersicht');
  await open('Vase');
  ok(await field() === 'Bitte in Blau', 'there after going back');
  await press('Zur Übersicht');
  await open('Haken');
  ok(await field() === '', 'the other wish has its own, empty field');
  ok((await kept()).every((k) => k.startsWith('guestWishDraft:Anna:msg:')), 'kept under the account');
  await startPage();
  await open('Vase');
  ok(await field() === 'Bitte in Blau', 'there after reloading');
  await press('Senden');
  ok(await shows("document.body.innerText.includes('Nachricht gesendet')"), 'sent');
  ok(await field() === '' && (await kept()).length === 0, 'gone after sending');
  await startPage();
  await open('Haken');
  await type('Noch nicht fertig');
  ok((await kept()).length === 1, 'kept');
  await press('Zur Übersicht');
  await press('Abmelden');
  ok(await shows("!!document.querySelector('input[type=password]')"), 'signed out');
  ok((await kept()).length === 0, 'gone after signing out');
} catch (e) {
  ok(false, `message draft: ${e.message}`);
} finally {
  await edgeStop(begun.start);
  await s.stop();
}
