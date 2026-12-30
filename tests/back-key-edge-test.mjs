// Back key, mouse button, swipe back with a window open (f13n-5), in Edge at 375 and 1280 px: the window closes before the page behind
// changes; typed values are asked about first; a window that must not be closed stays. With EDGE_SHOTS=<folder> a PNG per state.
// Without Edge: skipped.
import crypto from 'node:crypto';
import { ok, startServer, client } from './helpers.mjs';
import { requireEdge, edgeSession } from './edge-page.mjs';
import { eachScreen } from './edge-cdp.mjs';

requireEdge();
const S = await startServer();
const call = client(S.H);
let inPage, open, shot, check, waitFor, edge;

/** Click with the mouse (a real event, unlike element.click()). @param {string} selector @returns {Promise<void>} */
async function tap(selector) {
  const at = JSON.parse(await inPage(`(() => { const e = document.querySelector(${JSON.stringify(selector)}); e.scrollIntoView({ block: 'center' });
    const r = e.getBoundingClientRect(); return JSON.stringify({ x: r.x + r.width / 2, y: r.y + r.height / 2 }); })()`));
  for (const type of ['mousePressed', 'mouseReleased']) await edge.dispatch('Input.dispatchMouseEvent', { type, ...at, button: 'left', clickCount: 1 });
}
/** Go to a page like a link does and wait until it is drawn. @param {string} hash @returns {Promise<boolean>} */
async function go(hash) {
  await inPage(`location.hash = ${JSON.stringify(hash)}`);
  return waitFor(`routerRouteDone === routerRouteSeq && routerLastRoute === ${JSON.stringify(hash.slice(1))}`);
}
const openNow = "document.querySelectorAll('dialog[open]').length";

/** The report: AMS page, tap a loaded slot, go back. @param {string} tag @param {number} width @returns {Promise<void>} */
async function slotWindow(tag, width) {
  await go('#stock'); await go('#ams');
  await waitFor("document.querySelector('[data-av=static]')");
  await inPage("document.querySelector('[data-av=static]').click()");
  await waitFor("document.querySelector('button.slot[data-s=\"1\"]')");
  await tap('button.slot[data-s="1"]');
  ok(await waitFor(`${openNow} === 1`), `${tag}: Fach antippen öffnet das Fenster`);
  await check(tag, 'Fenster zum Fach', width);
  await shot(`back-slot-${width}`);
  await inPage('history.back()');
  ok(await waitFor(`location.hash === '#stock' && ${openNow} === 0 && routerLastRoute === 'stock'`), `${tag}: zurück schließt das Fenster, dahinter das Lager`);
}
/** Typed values: the app asks first. @param {string} tag @returns {Promise<void>} */
async function typedWindow(tag) {
  await go('#stock'); await go('#more');
  await inPage("window.__asked = []; window.__answer = false; window.confirm = (q) => { window.__asked.push(q); return window.__answer; }");
  await inPage("formOpenModal({ title: 'Probe', body: '<label class=\"field\">Name<input type=\"text\" name=\"name\"></label>', onSubmit() {} })");
  await tap('#modal input[name=name]');
  await edge.dispatch('Input.insertText', { text: 'nicht verlieren' });
  await inPage('history.back()');
  ok(await waitFor("window.__asked.length === 1 && location.hash === '#more'"), `${tag}: mit Eingabe fragt die App beim Zurück`);
  const kept = await inPage(`${openNow} + '|' + document.querySelector('#modal input[name=name]').value + '|' + routerLastRoute`);
  ok(kept === '1|nicht verlieren|more', `${tag}: „Abbrechen“: Fenster, Eingabe und Seite bleiben (${kept})`);
  await inPage('window.__answer = true; history.back()');
  ok(await waitFor(`location.hash === '#stock' && ${openNow} === 0`), `${tag}: nach „OK“ schließt das Fenster, die Seite davor kommt`);
  await inPage("formOpenModal({ title: 'Probe', body: '<input type=\"text\" name=\"name\" value=\"a\">', onSubmit() {} })");
  await tap('#modal input[name=name]');
  await go('#more');
  ok(await inPage(`window.__asked.length === 2 && ${openNow} === 0`), `${tag}: nur angetippt, nichts geändert: keine Frage`);
}
/** Input outside a field counts too, and what a leaving button has stored is not asked about again. @param {string} tag @returns {Promise<void>} */
async function storedWindow(tag) {
  await go('#stock'); await go('#more');
  await inPage("window.__asked = []; window.__answer = true; window.__saved = 0; window.confirm = (q) => { window.__asked.push(q); return window.__answer; }");
  await inPage("formOpenModal({ title: 'Probe', body: '<button type=\"button\">x</button>', onSubmit() {} }); formTouched()");
  await inPage('history.back()');
  ok(await waitFor(`window.__asked.length === 1 && ${openNow} === 0`), `${tag}: Umschalter ohne Feld: die App fragt`);
  await go('#more');
  const body = '<input type="text" name="name"><button type="button" id="leave" data-leave>x</button>';
  await inPage(`formOpenModal({ title: 'Probe', body: ${JSON.stringify(body)}, onSubmit() { window.__saved++; } })`);
  await tap('#modal input[name=name]');
  await edge.dispatch('Input.insertText', { text: 'PETG 7' });
  await tap('#leave');
  ok(await waitFor('window.__saved === 1'), `${tag}: Knopf aus dem Fenster heraus speichert zuerst`);
  await waitFor("!document.querySelector('#modal form').dataset.dirty");
  await inPage('history.back()');
  ok(await waitFor(`${openNow} === 0 && location.hash === '#stock'`) && await inPage('window.__asked.length === 1'), `${tag}: danach keine Frage mehr`);
}
/** The real Escape key. @returns {Promise<void>} */
async function escape() {
  for (const type of ['keyDown', 'keyUp']) await edge.dispatch('Input.dispatchKeyEvent', { type, key: 'Escape', code: 'Escape', windowsVirtualKeyCode: 27 });
}
/** Escape asks before typed values go, in the app window and in a window of its own. @param {string} tag @returns {Promise<void>} */
async function escapeWindow(tag) {
  await go('#stock');
  await inPage("window.__asked = []; window.__answer = false; window.confirm = (q) => { window.__asked.push(q); return window.__answer; }");
  await inPage(`formOpenModal({ title: 'Probe', body: '<input type="text" name="name"><input type="number" value="1" data-pq="1">', onSubmit() {} })`);
  await tap('#modal input[name=name]');
  await edge.dispatch('Input.insertText', { text: 'Rolle 7' });
  await escape(); await escape();
  const kept = await inPage(`window.__asked.length + '|' + ${openNow} + '|' + document.querySelector('#modal input[name=name]').value`);
  ok(kept === '2|1|Rolle 7', `${tag}: Esc fragt, „Abbrechen“ lässt Fenster und Eingabe stehen (${kept})`);
  await inPage('window.__answer = true');
  await escape();
  ok(await waitFor(`${openNow} === 0`), `${tag}: nach „OK“ schließt Esc das Fenster`);
  await inPage(`formOpenModal({ title: 'Probe', body: '<input type="search"><input type="number" value="1" data-pq="1">', onSubmit() {} })`);
  await tap('#modal input[type=search]');
  await edge.dispatch('Input.insertText', { text: 'rot' });
  await tap('#modal [data-pq]');
  await edge.dispatch('Input.insertText', { text: '2' });
  await escape();
  ok(await waitFor(`${openNow} === 0`) && await inPage('window.__asked.length === 3'), `${tag}: Suchfeld und sofort gespeicherte Felder: keine Frage`);
  await escapeOtherDialog(tag);
}
/** A dialog of its own asks too (after escapeWindow, which counted three questions). @param {string} tag @returns {Promise<void>} */
async function escapeOtherDialog(tag) {
  await inPage("window.__answer = false; void backupPasswordQuestion('Probe')");
  await tap('dialog[open] input[name=pw]');
  await edge.dispatch('Input.insertText', { text: 'x' });
  await escape();
  ok(await inPage(`window.__asked.length === 4 && ${openNow} === 1`), `${tag}: eigenes Fenster außerhalb von #modal fragt auch`);
  await inPage('window.__answer = true');
  await escape();
  ok(await waitFor(`${openNow} === 0`), `${tag}: und schließt nach „OK“`);
}
/** The recovery code must not be lost by going back. @param {string} tag @returns {Promise<void>} */
async function keptWindow(tag) {
  await go('#stock'); await go('#more');
  await inPage("void backupCodeShow('AAAA-BBBB')");
  ok(await waitFor(`${openNow} === 1`), `${tag}: Fenster mit dem Wiederherstellungscode`);
  await inPage('history.back()');
  await waitFor("location.hash === '#more'");
  ok(await inPage(`${openNow} === 1 && location.hash === '#more'`), `${tag}: zurück schließt den Code nicht`);
  await inPage("document.querySelector('.backup-code-dlg').close()");
}

await call('POST', 'auth/setup', { name: 'chef', password: crypto.randomBytes(9).toString('hex') });
const unit = (await call('POST', 'ams_units', { name: 'AMS 1', type: 'AMS 2 Pro' })).body;
const spool = (await call('POST', 'spools', { manufacturer: 'Probe', material: 'PLA', color: 'Rot', weight_g: 1000 })).body;
await call('POST', 'ams/load', { unit_id: unit.id, slot: 1, spool_id: spool.id });
await edgeSession('edge-back-', S, call, async (page, connection) => {
  ({ inPage, open, shot, check, waitFor } = page);
  edge = connection;
  await eachScreen(edge, async ({ tag, width }) => {
    ok(await open(`${S.H}/#stock`, "document.getElementById('view')?.innerText.length > 0"), `${tag}: Lager geladen`);
    await slotWindow(tag, width);
    await typedWindow(tag);
    await storedWindow(tag);
    await escapeWindow(tag);
    await keptWindow(tag);
  });
});
