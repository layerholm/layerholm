// Clicks of check run 16 (Edge headless): returning a delivery to the incoming list after another device booked part of it (no line twice,
// no "not found"), no question when only a tick was saved in the list, saving ends the new mark of a model, and undo comes at once when
// the material window cannot load. Without Edge: SKIPPED.
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import crypto from 'node:crypto';
import { edgeSession, requireEdge } from './edge-page.mjs';
import { ok, startServer, client, setFeatures } from './helpers.mjs';

requireEdge();
const app = await startServer(), call = client(app.H);
await call('POST', 'auth/setup', { name: 'owner', password: crypto.randomUUID() });
await setFeatures(call, { queue: true, small_parts: true, library: true });

/** Click the element with this selector. @param {any} page @param {string} selector @param {number} [n] which of the matches */
const press = (page, selector, n = 0) => page.inPage(`(document.querySelectorAll(${JSON.stringify(selector)})[${n}]?.click(), true)`);
/** The only entry of the incoming list. @returns {Promise<any>} */
const entry = async () => (await call('GET', 'incoming')).body[0];
/** Colours and pieces of all entries, sorted. */
const listed = async () => (await call('GET', 'incoming')).body.flatMap((x) => x.draft.items.map((it) => `${it.color} ${it.qty}`)).sort().join(', ');
/** One order in "incoming" and nothing else there, shown in the app. @param {any} page @param {Array<[string, number]>} lines colour and quantity */
async function order(page, lines) {
  for (const old of (await call('GET', 'incoming')).body) await call('DELETE', `incoming/${old.id}`);
  await call('POST', 'incoming', { draft: { shop: 'Laden', items: lines.map(([color, qty]) => ({ kind: 'spool', manufacturer: 'Sunlu', material: 'PLA', color,
    weight_g: 1000, qty, price: '20' })) } });
  await page.open('#stock', 'typeof stockRefresh === "function"');
  await page.open('#inflow', 'document.querySelector("[data-inflowbook]")');
  await page.inPage('(goodsReceiptDraft = inflowEmptyDraft(), window.__asked = [], window.confirm = (m) => (window.__asked.push(m), true), true)');
}
/** Another device books one line of the delivery. @param {number} line index in the order */
async function otherBooks(line) {
  const now = await entry();
  const answer = await call('POST', 'receipt', { ...now.draft, items: [now.draft.items[line]], incoming_id: now.id });
  ok(answer.status < 400, `anderes Gerät bucht eine Zeile (${answer.status})`);
}
/** Take the delivery into the goods receipt (only arrived pieces count). @param {any} page */
async function take(page) {
  await press(page, '[data-inflowbook]');
  await page.waitFor('document.querySelector("#to-incoming") && goodsReceiptDraft.incoming_id');
}
/** "In den Zulauf" in the goods receipt, until the list shows. @param {any} page @returns {Promise<string>} questions asked */
async function back(page) {
  await press(page, '#to-incoming');
  ok(await page.waitFor('location.hash === "#inflow" && !goodsReceiptDraft.incoming_id'), 'zurück im Zulauf, ohne „Nicht gefunden“');
  return String(await page.inPage('window.__asked.join(" | ")'));
}
/** Tick the line and wait until the server has it. @param {any} page @param {number} line */
async function tick(page, line) {
  await press(page, '[data-inflowitem]', line);
  await page.waitFor(`inflowSaving.then(() => true)`);
}

/** Part taken over, the other device books another line: nothing twice, whichever line it was. @param {any} page */
async function partReturned(page) {
  for (const [held, booked] of [[0, 1], [1, 0]]) {
    await order(page, [['Rot', 1], ['Blau', 1]]);
    await tick(page, held);
    await take(page);
    await otherBooks(booked);
    await back(page);
    const want = held ? 'Blau 1' : 'Rot 1';
    ok(await listed() === want, `Teil zurück, Zeile ${held + 1} gehalten: im Zulauf ${await listed()}, erwartet ${want}`);
  }
  await order(page, [['Rot', 3]]);
  await press(page, '[data-inflowarrived][data-d="1"]');
  await take(page);
  const now = await entry();
  await call('POST', 'receipt', { ...now.draft, items: [{ ...now.draft.items[0], qty: 1 }], incoming_id: now.id });
  await back(page);
  ok(await listed() === 'Rot 1, Rot 1', `eins von drei zurück, eins anderswo gebucht: ${await listed()}`);
}
/** Whole delivery taken over, part booked elsewhere: the question comes, the save works. @param {any} page */
async function wholeReturned(page) {
  await order(page, [['Rot', 1], ['Blau', 1]]);
  await take(page);
  await otherBooks(1);
  const asked = await back(page);
  ok(asked.includes('anderswo geändert'), `ganze Lieferung zurück: Frage „${asked}“`);
  ok((await call('GET', 'incoming')).body.length === 1, 'ein Eintrag im Zulauf');
}
/** Only the arrived count saved in the list (the key order differs): no question. @param {any} page */
async function ownTicks(page) {
  await order(page, [['Rot', 2]]);
  for (const n of [1, 2]) {
    await press(page, '[data-inflowarrived][data-d="1"]');
    await page.waitFor(`inflowSaving.then(() => true) && document.querySelector(".inflow-qty b").textContent === "${n}"`);
  }
  await take(page);
  const asked = await back(page);
  ok(!asked, `eigener Haken: keine Frage (${asked})`);
}
/** "Speichern" without a change ends "NEU". @param {any} page */
async function newModel(page) {
  const made = await call('POST', 'library/upload?name=cube.stl', Buffer.from('solid w\nendsolid w\n'), undefined, 'application/octet-stream');
  ok(made.status < 400, `Modell hochgeladen (${made.status})`);
  const id = (await call('GET', 'library')).body.items[0].id;
  await page.open('#library', 'typeof libraryShowModel === "function"');
  await page.inPage(`(libraryShowModel(${id}), true)`);
  await page.waitFor('document.querySelector("#modal[open] input[name=name]")');
  await press(page, '#modal button[type=submit]');
  await page.waitFor('!document.querySelector("#modal[open]")');
  ok(!(await call('GET', `library/${id}`)).body.is_new, '„Speichern“ ohne Änderung hebt „NEU“ auf');
}
/** The material window cannot load: "Rückgängig" comes without waiting for a later window. @param {any} page */
async function noMaterialWindow(page) {
  const db = new DatabaseSync(path.join(app.data, 'layerholm.db')); // a queue entry without a sliced file
  db.exec("INSERT INTO planned_prints (id, name, qty, created_at) VALUES (7, 'Lid', 1, '2026-12-01')");
  db.close();
  const id = 7, screw = (await call('POST', 'parts', { name: 'Screw', stock: 30 })).body.id;
  await call('PUT', `planned/${id}/parts`, { items: [{ part_id: screw, qty: 4 }] });
  await page.open('#printer?t=queue', `document.querySelector('[data-qdone="${id}"]')`);
  await page.inPage(`(() => { const real = window.fetch; window.fetch = (url, o) => (String(url).endsWith('api/parts')
    ? Promise.reject(new TypeError('Failed to fetch')) : real(url, o)); return true; })()`);
  await press(page, `[data-qdone="${id}"]`);
  ok(await page.waitFor('document.querySelector("#toast.show .toast-undo")'), 'Material-Fenster lädt nicht: „Rückgängig“ kommt sofort');
}

await edgeSession('edge-incoming-return-', app, call, async (page) => {
  await [partReturned, wholeReturned, ownTicks, newModel, noMaterialWindow].reduce((before, part) => before.then(() => part(page))
    .catch((e) => ok(false, `${part.name}: ${e.message}`)), Promise.resolve());
});
process.exit(process.exitCode || 0);
