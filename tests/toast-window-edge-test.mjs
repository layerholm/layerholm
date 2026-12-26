// A short notice over an open window must not move anything there: not when it comes, when its text changes, when a further line joins the
// offer to undo, nor when its time runs out. A click aimed at one answer would otherwise hit its neighbour. Short and screen-high windows,
// 375 and 1280 px, rounded and glass style. Without Edge: SKIPPED.
import { ok } from './helpers.mjs';
import { requireEdge, edgeSession, ownerServer, screenSize } from './edge-page.mjs';

requireEdge();
const { S, call } = await ownerServer();
/** A notice over three lines on a phone */
const LONG = 'Nicht gewechselt: Ohne Steuersatz bleibt alles, wie es war. Du legst ihn später in den Einstellungen unter Druckkosten fest.';
/** The windows: a small one, the question about the tax rate (its own dialog) and one as high as the screen */
const WINDOWS = {
  short: `formOpenModal({ title: 'Kurz', body: '<label class="field">Name<input name="a"></label>', onSubmit() {} })`,
  taxQuestion: 'void usageVatQuestion()',
  tall: `formOpenModal({ title: 'Hoch', onSubmit() {}, body: '<label class="check"><input type="checkbox">Zeile</label>'.repeat(30) })`,
};
/** Page script: where every button and field of the open window stands */
const SPOTS = `JSON.stringify([...document.querySelectorAll('dialog[open] :is(button, input, select)')].filter((e) => !e.closest('#toast'))
  .map((e) => { const r = e.getBoundingClientRect(); return [Math.round(r.left), Math.round(r.top)]; }))`;
/** Page script: the buttons of the window foot that a finger cannot reach */
const COVERED = `[...document.querySelectorAll('dialog[open] .m-foot button')].filter((b) => { const r = b.getBoundingClientRect();
  return r.width && document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2) !== b; }).map((b) => b.textContent.trim()).join()`;
/** Page script: where the button of the notice stands */
const UNDO = `JSON.stringify(((r) => [Math.round(r.left), Math.round(r.top)])(document.querySelector('#toast .toast-undo').getBoundingClientRect()))`;
/** Page script: the whole notice is on the screen */
const SEEN = `((r) => r.height > 0 && r.top >= 0 && r.bottom <= innerHeight && r.left >= 0 && r.right <= innerWidth)(document.querySelector('#toast').getBoundingClientRect())`;
const GONE = `!document.querySelector('#toast').classList.contains('show')`;
let page;

/** Nothing has moved, the foot is free and the notice is in sight. @param {string} first positions without a notice @param {string} tag @returns {Promise<void>} */
async function unmoved(first, tag) {
  const now = await page.inPage(SPOTS), covered = await page.inPage(COVERED);
  ok(now === first, `${tag}: nichts hat sich bewegt${now === first ? '' : ` (${first} → ${now})`}`);
  ok(covered === '', `${tag}: die Fußknöpfe sind frei (${covered})`);
}

/** A plain notice: it comes, changes its text and runs out. @param {string} first @param {string} tag @returns {Promise<void>} */
async function plainNotice(first, tag) {
  await page.inPage("toast('Gespeichert')");
  await unmoved(first, `${tag}, Hinweis`);
  ok(await page.inPage(SEEN), `${tag}: Hinweis ist ganz zu sehen`);
  await page.inPage(`toast(${JSON.stringify(LONG)})`);
  await unmoved(first, `${tag}, längerer Text`);
  ok(await page.inPage(SEEN), `${tag}: langer Hinweis ist ganz zu sehen`);
  await page.shot(`lang-${tag.replace(/\W+/g, '-')}`);
  ok(await page.waitFor(GONE), `${tag}: Hinweis abgelaufen`);
  await unmoved(first, `${tag}, abgelaufen`);
}

/** The offer to undo with a further line above it, which leaves again. @param {string} first @param {string} tag @returns {Promise<void>} */
async function undoNotice(first, tag) {
  await page.inPage("actionToast('Rolle verbraucht', 'Rückgängig', () => {})");
  await unmoved(first, `${tag}, mit „Rückgängig“`);
  const button = await page.inPage(UNDO);
  await page.inPage("toast('Gespeichert')");
  await unmoved(first, `${tag}, Zusatzzeile`);
  ok(await page.inPage(UNDO) === button, `${tag}: „Rückgängig“ bleibt unter dem Finger, wenn die Zeile dazukommt`);
  await page.shot(`zeile-${tag.replace(/\W+/g, '-')}`);
  ok(await page.waitFor("!document.querySelector('#toast .toast-note')"), `${tag}: Zusatzzeile wieder weg`);
  await unmoved(first, `${tag}, Zeile weg`);
  ok(await page.inPage(UNDO) === button, `${tag}: „Rückgängig“ bleibt stehen, wenn die Zeile geht`);
  await page.inPage("document.querySelector('#toast').classList.remove('show', 'has-btn')"); // what its timer does
  await unmoved(first, `${tag}, Angebot weg`);
}

/** A notice that is already there when the window opens. @param {string} open @param {string} tag @returns {Promise<void>} */
async function noticeBefore(open, tag) {
  await page.inPage(`toast('Gespeichert'); ${open}`);
  await page.settled();
  const first = await page.inPage(SPOTS);
  ok(await page.waitFor(GONE), `${tag}: Hinweis abgelaufen`);
  await unmoved(first, `${tag}, vor dem Fenster gezeigt`);
}

/** All cases of one window. @param {string} name @param {string} tag @param {string} style @returns {Promise<void>} */
async function oneWindow(name, tag, style) {
  await page.open('#stock', "document.querySelector('#add-single')");
  await page.inPage(`document.documentElement.dataset.style = '${style}'`);
  await page.inPage(WINDOWS[name]);
  await page.settled();
  const first = await page.inPage(SPOTS);
  await plainNotice(first, tag);
  await undoNotice(first, tag);
  await page.inPage("document.querySelector('dialog[open]').close()");
  await noticeBefore(WINDOWS[name], tag);
}

await edgeSession('edge-toast-', S, call, async (p, edge) => {
  page = p;
  for (const [width, height, style] of [[375, 700, 'rounded'], [1280, 800, 'rounded'], [375, 700, 'glass']]) {
    await screenSize(edge, width, height);
    for (const name of Object.keys(WINDOWS)) {
      await oneWindow(name, `${width} px ${style}, Fenster ${name}`, style);
    }
  }
});
