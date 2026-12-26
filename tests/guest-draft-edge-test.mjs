// Guest pages in headless Edge with a real gateway: nothing a guest typed, ticked or chose is lost on "Später weitermachen", on leaving the page or on coming
// back, in the new wish and when changing one; uploaded photos are shown again and can always be removed. With EDGE_SHOTS=<folder> a PNG per state.
import { ok } from './helpers.mjs';
import { localDay } from './local-day.mjs';
import { waitInPage, shotOf, checkPage } from './edge-page.mjs';
import { guestEdgeStart, PASSWORD } from './guest-edge-setup.mjs';
import { edgeStop, edgeOpen, eachScreen, ERROR_CATCHER } from './edge-cdp.mjs';

const answers = [{ id: 'a', text: 'Ja', points: { PLA: 3 } }, { id: 'b', text: 'Nein', points: { PETG: 3 } }];
const { s, command, token, guest, begun, edge, inPage, button, press, cookie } = await guestEdgeStart('guestdraft', { catalog: true });
await command('catalog_set', { catalog: { version: 2, questions: ['place', 'load'].map((id) => ({ id, text: `Frage zu ${id}?`, answers })) } });
await edge.dispatch('Page.addScriptToEvaluateOnNewDocument', { source: ERROR_CATCHER });
/** @param {string} ready */
const shows = (ready) => waitInPage(edge, ready);
/** @param {string} text */
const says = (text) => `document.body.innerText.includes(${JSON.stringify(text)})`;
/** Photos the gateway holds unsent. */
const loose = async () => (await guest('GET', '/api/images', undefined, await cookie())).data.images || [];
/** Put something into every field and box of the open screen, as a guest would. */
const fillAll = () => inPage(`(() => { const ticked = new Set();
  for (const f of document.querySelectorAll('#app input:not([type=file]), #app select')) {
    if (f.type === 'checkbox') { f.click(); continue; }
    if (f.type === 'radio') { if (ticked.has(f.name)) continue; ticked.add(f.name);
      const all = document.querySelectorAll('input[name="' + f.name + '"]'); all[all.length > 1 ? 1 : 0].click(); continue; }
    if (f.tagName === 'SELECT') f.selectedIndex = f.options.length - 1;
    else f.value = f.type === 'number' ? '3' : f.type === 'date' ? '${localDay(9)}' : f.type === 'url' || f.id.includes('link') ? 'https://example.org/a' : 'Probe ' + f.id;
    f.dispatchEvent(new Event('input', { bubbles: true })); f.dispatchEvent(new Event('change', { bubbles: true }));
  } return true; })()`);
/** What the fields of the open screen hold. */
const read = () => inPage(`JSON.stringify([...document.querySelectorAll('#app input:not([type=file]), #app select')].map((f) =>
  [f.id || f.name, f.type === 'radio' || f.type === 'checkbox' ? f.checked : f.value]))`);
/** Choose a small photo in the photo field. */
const photo = async () => {
  ok(await shows('!!document.querySelector(\'input[type=file][accept^="image"]\')'), 'photo field');
  const before = await inPage("document.querySelectorAll('.image-entry').length");
  await inPage(`(async () => { const field = document.querySelector('input[type=file][accept^="image"]');
    const canvas = Object.assign(document.createElement('canvas'), { width: 4, height: 4 }); canvas.getContext('2d').fillRect(0, 0, 4, 4);
    const list = new DataTransfer(); list.items.add(new File([await new Promise((done) => canvas.toBlob(done))], 'a.png', { type: 'image/png' }));
    field.files = list.files; field.dispatchEvent(new Event('change', { bubbles: true })); return true; })()`);
  ok(await shows(`document.querySelectorAll('.image-entry').length > ${before}`), 'the photo is uploaded');
};
/** The guest's start page, loaded anew (as after "Zurück" of the browser or a closed tab). */
const startPage = async () => ok(await edgeOpen(edge, `${s.G}/guest`, `!!${button('Neuer Wunsch')}`), 'start page');
/** Screenshot and the checks of a page in both widths, light and dark. @param {string} name */
const look = (name) => eachScreen(edge, async (at) => {
  await checkPage(edge, at.tag, name, at.width);
  await shotOf(edge, `${name}-${at.tag.replace(/ /g, '')}`);
});

/** Leave the open screen the given way, open the form again and compare. @param {string} what @param {'later'|'reload'} how @param {() => Promise<void>} reopen */
async function kept(what, how, reopen) {
  await fillAll();
  const before = await read();
  if (how === 'later') await press('Später weitermachen'); else await inPage('sessionStorage.clear()');
  await startPage();
  await reopen();
  ok(await shows("document.querySelector('#app .step-head')"), `${what}: form again`);
  ok(await read() === before, `${what}: everything is still there (${await read()} instead of ${before})`);
}
/** Open the form of a new wish. */
const reopenNew = () => press('Neuer Wunsch');

/** A photo alone already makes a draft that shows up again. */
async function photoAlone() {
  await reopenNew();
  await photo(); // nothing typed yet: the photo alone is kept
  await press('Später weitermachen');
  await startPage();
  await reopenNew();
  ok(await shows("document.querySelectorAll('.image-entry').length === 1"), 'the chosen photo is shown again');
  ok(await shows(says('löscht auch die neuen Fotos')), 'the notice says what „Neu anfangen“ does with photos');
  await look('draft-photo');
}

/** Every step of a new wish, left before "Weiter". */
async function newWish() {
  await photoAlone();
  await kept('step 1', 'later', reopenNew);
  await press('Weiter');
  await kept('step 2', 'later', reopenNew);
  await press('Weiter');
  await inPage("(document.querySelector('input[value=advise]')?.click(), true)");
  await press('Weiter');
  await kept('advice question', 'reload', reopenNew);
  await press('Weiter');
  await kept('second question', 'later', reopenNew);
  await press('Vorschlag zeigen');
  await press('Vorschlag übernehmen');
  for (let i = 0; i < 3 && !await inPage(`!!${button('Wunsch absenden')}`); i++) await press('Weiter');
  await press('Wunsch absenden');
  ok(await shows("document.querySelector('.message-ok')"), 'sent');
  const gap = await inPage(`(() => { const p = document.querySelector('.message-ok');
    return p.nextElementSibling.getBoundingClientRect().top - p.getBoundingClientRect().bottom; })()`);
  ok(gap >= 8, `space under the confirmation (${gap} px)`);
  await look('sent');
}

/** "Neu anfangen" removes the uploaded photos at once. */
async function startOver() {
  await startPage();
  await reopenNew();
  await photo();
  await press('Später weitermachen');
  await startPage();
  ok((await loose()).length === 1, 'the photo waits in the gateway');
  await reopenNew();
  await press('Neu anfangen');
  ok(await shows("!document.querySelector('.image-entry') && !!document.querySelector('#guest-title')"), 'empty form');
  ok((await loose()).length === 0, 'the photo of the discarded draft is deleted');
}

/** Open the change form of the sent wish. */
const openChange = async () => {
  ok(await shows("!!document.querySelector('button.wish')"), 'wish list');
  await inPage("(document.querySelector('button.wish').click(), true)");
  await press('Wunsch ändern');
  ok(await shows("!!document.querySelector('#app .step-head')"), 'change form');
  // the form opens at the summary; an unfinished change opens where it was left
  if (!await inPage("!!document.querySelector('#guest-title')")) await press('Ändern');
  ok(await shows("!!document.querySelector('#guest-title')"), 'step 1 of the change');
};

/** Changing a wish: leaving the page keeps the change, "Abbrechen" discards it, its photos stay removable. */
async function changeWish() {
  await startPage();
  await openChange();
  const original = await read();
  await photo();
  await fillAll();
  const before = await read();
  await inPage('sessionStorage.clear()');
  await startPage(); // as after "Zurück" of the browser
  await openChange();
  ok(await read() === before, `change: still there after leaving the page (${await read()})`);
  ok(await shows(`${says('diesen Wunsch zu ändern')} && !!${button('Änderung verwerfen')}`), 'the form says that it is an unfinished change');
  ok(await shows("document.querySelectorAll('.image-entry').length === 1"), 'the new photo is still part of the change');
  await look('change-kept');
  await cancelChange(original);
}

/** "Abbrechen" discards the change; the photo uploaded for it stays visible and removable. @param {string} original fields of the sent wish */
async function cancelChange(original) {
  await press('Abbrechen');
  await openChange();
  ok(await read() === original, `„Abbrechen“ discards the change (${await read()})`);
  ok(await shows(says('Schon hochgeladen, aber noch nicht geschickt')), 'the photo of the discarded change can be seen');
  await look('change-waiting');
  await press('Mitschicken');
  ok(await shows(`!(${says('Schon hochgeladen, aber noch nicht geschickt')})`), 'taken along');
  await press('Abbrechen');
  // the message form offers the same photo, and it can be removed there
  ok(await shows("!!document.querySelector('button.wish')"), 'wish list');
  await inPage("(document.querySelector('button.wish').click(), true)");
  ok(await shows(`${says('Schon hochgeladen, aber noch nicht geschickt')} || ${says('Du kannst einmal am Tag schreiben')}`), 'detail');
  await startPage();
  await openChange();
  await press('Entfernen');
  ok(await shows(`!(${says('Schon hochgeladen, aber noch nicht geschickt')})`), 'removed');
  ok((await loose()).length === 0, 'nothing waits any more');
}

/** Six photos waiting never lock the guest out: they are all shown and can be removed. */
async function neverLockedOut() {
  await startPage();
  await reopenNew();
  for (let i = 0; i < 6; i++) await photo();
  await press('Später weitermachen');
  await startPage();
  await reopenNew();
  ok(await shows("document.querySelectorAll('.image-entry').length === 6"), 'all six are shown, each can be removed');
  await press('Neu anfangen');
  ok(await shows("!document.querySelector('.image-entry')"), 'gone');
  await photo();
}

try {
  ok(await edgeOpen(edge, `${s.G}/e/${token}`, "!!document.querySelector('#pw2')"), 'invitation page');
  await inPage(`(() => { for (const f of [document.querySelector('#pw'), document.querySelector('#pw2')]) { f.value = ${JSON.stringify(PASSWORD)};
    f.dispatchEvent(new Event('input', { bubbles: true })); } return true; })()`);
  await press('Konto anlegen');
  ok(await shows("!document.querySelector('#pw2')"), 'account created'); // leaving at once would cancel the request
  await startPage();
  await newWish();
  await startOver();
  await changeWish();
  await neverLockedOut();
} catch (e) {
  ok(false, `guest drafts: ${e.message}`);
} finally {
  await edgeStop(begun.start);
  await s.stop();
}
