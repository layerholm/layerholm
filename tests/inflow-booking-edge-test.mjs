// Clicks around "incoming" and its neighbours (Edge headless, 375 and 1280 px, light and dark): the notice about the pieces still on the
// way and its button, the question when another device booked the delivery, unreadable dates in the import preview and the hint when
// moving spools to a place that does not fit. With EDGE_SHOTS=<folder> a PNG per step. Without Edge: SKIPPED.
import crypto from 'node:crypto';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { eachScreen } from './edge-cdp.mjs';
import { edgeSession, requireEdge } from './edge-page.mjs';
import { ok, startServer, client, setFeatures } from './helpers.mjs';

requireEdge();
const server = await startServer(), call = client(server.H);
await call('POST', 'auth/setup', { name: 'chef', password: crypto.randomBytes(9).toString('hex') });
await setFeatures(call, { import: true, storage_rules: true, merge_partial: true, queue: true, small_parts: true });
await call('POST', 'locations', { name: 'Kiste', capacity: 1, materials: 'PETG' });
for (const color of ['Rot', 'Blau']) await call('POST', 'spools', { manufacturer: 'Sunlu', material: 'PLA', color });
for (const remaining_g of [200, 300]) await call('POST', 'spools', { manufacturer: 'Sunlu', material: 'ABS', color: 'Grau', status: 'opened', remaining_g });

/** Click the first element matching the expression. @param {any} page @param {string} expression @returns {Promise<boolean>} */
const click = (page, expression) => page.inPage(`(() => { const e = ${expression}; if (!e) return false; e.click(); return true; })()`);
/** Button whose text contains the words. @param {string} words @returns {string} */
const button = (words) => `[...document.querySelectorAll('button')].find((b) => b.textContent.includes('${words}') && b.offsetParent)`;
/** One order in "incoming" and nothing else there; then "Ist da" up to the goods receipt. @param {any} page @param {string} tag @returns {Promise<any>} */
async function arrive(page, tag) {
  for (const old of (await call('GET', 'incoming')).body) await call('DELETE', `incoming/${old.id}`);
  await call('POST', 'incoming', { draft: { shop: `Laden ${tag}`, items: [{ kind: 'spool', manufacturer: 'Sunlu', material: 'PLA', color: 'Weiß',
    weight_g: 1000, qty: 3, price: '20' }] } });
  await page.open('#inflow', `${button('Ist da')}`);
  await click(page, button('Ist da'));
  ok(await page.waitFor('document.querySelector("#book") && goodsReceiptDraft.incoming_id'), `${tag}: „Ist da“ führt zum Wareneingang`);
  return (await call('GET', 'incoming')).body[0];
}
/** A shortened line: the notice names the rest and its button puts the rest into the bin. @param {any} page @param {any} screen */
async function rest(page, { tag, width }) {
  await arrive(page, tag);
  await page.inPage('(goodsReceiptDraft.items[0].qty = 1, true)');
  await click(page, 'document.querySelector("#book")');
  ok(await page.waitFor('document.querySelector("#toast").textContent.includes("2 Stück bleiben unterwegs")'), `${tag}: Meldung nennt den Rest`);
  await page.check(tag, 'Meldung mit Rest', width);
  await page.shot(`inflow-rest-${tag.replaceAll(' ', '-')}`);
  await click(page, button('Rest kommt nicht mehr'));
  ok(await page.waitFor('document.querySelector("#toast").textContent.includes("Rest liegt im Papierkorb")'), `${tag}: Knopf meldet den Papierkorb`);
  ok(!(await call('GET', 'incoming')).body.length && (await call('GET', 'trash')).body.some((t) => t.kind === 'incoming'), `${tag}: Rest ist aus dem Zulauf und im Papierkorb`);
}
/** An order of three spools and one accessory with 4,90 € shipping, one spool arrived. @param {string} tag @returns {Promise<void>} */
async function orderWithShipping(tag) {
  const spools = { kind: 'spool', manufacturer: 'Sunlu', material: 'PLA', color: 'Weiß', weight_g: 1000, qty: 3, price: '50,00', price_mode: 'total' };
  await call('POST', 'incoming', { draft: { shop: `Versand ${tag}`, shipping: '4,90', distribute_shipping: true,
    items: [{ ...spools, arrived_qty: 1 }, { kind: 'expense', description: 'Kleber', qty: 2, price: '3,33' }] } });
}
/** A part of an order with shipping: its share is shown, the extra field appears and both are booked. @param {any} page @param {any} screen */
async function partShipping(page, { tag, width }) {
  for (const old of (await call('GET', 'incoming')).body) await call('DELETE', `incoming/${old.id}`);
  await orderWithShipping(tag);
  /** Text of the element, plain spaces. @param {string} selector @returns {Promise<string>} */
  const text = async (selector) => String(await page.inPage(`document.querySelector('${selector}').textContent`)).replace(/\s/g, ' ');
  await page.open('#inflow', 'document.querySelector("[data-inflowbook]")');
  await click(page, 'document.querySelector("[data-inflowbook]")');
  ok(await page.waitFor('document.querySelector("#extra-shipping") && !document.querySelector("#extra-shipping").hidden'), `${tag}: Feld für zusätzlichen Versand`);
  ok(await text('#shipping-share') === 'Diese Lieferung bekommt 1,44 € vom Versand. 3,46 € bleiben unterwegs.', `${tag}: Hinweis: ${await text('#shipping-share')}`);
  ok(await text('#sum-total') === '18,11 €', `${tag}: Summe mit Anteil (${await text('#sum-total')})`);
  await page.inPage(`(() => { const i = document.querySelector('[data-h="extra_shipping"]'); i.value = '5,90'; i.dispatchEvent(new Event('input'));
    i.scrollIntoView({ block: 'center' }); return true; })()`);
  ok(await text('#sum-total') === '24,01 €', `${tag}: Summe mit zusätzlichem Versand (${await text('#sum-total')})`);
  await page.check(tag, 'Teillieferung mit Versand', width);
  await page.shot(`part-shipping-${tag.replaceAll(' ', '-')}`);
  await click(page, 'document.querySelector("#book")');
  ok(await page.waitFor('document.querySelector("#toast").textContent.includes("bleiben unterwegs")'), `${tag}: gebucht`);
  const booked = (await call('GET', 'purchases')).body.find((p) => p.shop === `Versand ${tag}`);
  ok(booked?.shipping === 7.34, `${tag}: gebuchter Versand ${booked?.shipping}`);
  await arrive(page, tag);
  ok(await page.inPage('document.querySelector("#extra-shipping").hidden && document.querySelector("#shipping-share").hidden'), `${tag}: ganze Lieferung ohne das Feld`);
  // the next step starts with an empty goods receipt, otherwise it is asked whether to replace it
  await page.inPage('(goodsReceiptDraft = inflowEmptyDraft(), goodsReceiptSaveDraft(), true)');
}
/** Booked on another device meanwhile: the question leads to the fresh list. @param {any} page @param {any} screen */
async function gone(page, { tag }) {
  const entry = await arrive(page, tag);
  await call('POST', 'receipt', { ...entry.draft, incoming_id: entry.id });
  const before = (await call('GET', 'spools')).body.length;
  await page.inPage('(window.__asked = [], window.confirm = (m) => (window.__asked.push(m), true), true)');
  await click(page, 'document.querySelector("#book")');
  ok(await page.waitFor('location.hash === "#inflow"'), `${tag}: zurück zur Liste`);
  const asked = String(await page.inPage('window.__asked.join(" | ")'));
  ok(/schon gebucht/.test(asked) && asked.includes('neu laden?'), `${tag}: Frage: ${asked}`);
  ok((await call('GET', 'spools')).body.length === before, `${tag}: nichts doppelt gebucht`);
}
/** Choose the kind, pick a CSV file and wait for the preview. @param {any} page @param {string} kind @param {string} csv @returns {Promise<string>} preview text */
async function preview(page, kind, csv) {
  await page.open('#settings?g=data', 'document.querySelector("#imp-file")');
  // choosing the kind draws the card anew: pick the file only in the new one
  await page.inPage(`(() => { const k = document.querySelector('#imp-kind'); window.__file = document.querySelector('#imp-file');
    if (k.value === '${kind}') { window.__file = null; return true; } k.value = '${kind}'; k.dispatchEvent(new Event('change')); return true; })()`);
  await page.waitFor('!window.__file?.isConnected && document.querySelector("#imp-file")');
  await page.inPage(`(() => {
    const t = new DataTransfer(); t.items.add(new File([${JSON.stringify(csv)}], 'liste.csv', { type: 'text/csv' }));
    const i = document.querySelector('#imp-file'); i.files = t.files; i.dispatchEvent(new Event('change', { bubbles: true })); return true; })()`);
  await page.waitFor('document.querySelector("#modal[open] #imp-prev")?.innerText.includes("31.02.2026")');
  return String(await page.inPage('document.querySelector("#imp-prev")?.innerText'));
}
/** Show the preview's end, check the layout and close. @param {any} page @param {any} screen @param {string} title @param {string} shot */
async function previewDone(page, { tag, width }, title, shot) {
  await page.inPage('(document.querySelector("#imp-prev").scrollIntoView({ block: "end" }), true)');
  await page.check(tag, title, width);
  await page.shot(`${shot}-${tag.replaceAll(' ', '-')}`);
  await page.inPage('formModal.close()');
}
/** Spools keep the row, the unreadable date stays empty. @param {any} page @param {any} screen */
async function badDate(page, screen) {
  const text = await preview(page, 'spools', 'Hersteller;Material;Kaufdatum\nMüller;PLA;31.02.2026');
  ok(/Zeile 2: Kaufdatum „31\.02\.2026“ ist kein Datum/.test(text) && text.includes('Müller'), `${screen.tag}: Zeile, Feld und Umlaut: ${text}`);
  await previewDone(page, screen, 'Import mit falschem Datum', 'import-date');
}
/** Costs need a date: an unreadable one leaves the row out, an empty one gets today. @param {any} page @param {any} screen */
async function costDate(page, screen) {
  const text = await preview(page, 'costs', 'Datum;Beschreibung;Betrag\n31.02.2026;Kleber;5\n;Öl;2');
  ok(/Zeile 2: Datum 31\.02\.2026 gibt es nicht\. Berichtige es/.test(text) && text.includes('In 1 Zeile steht kein Datum, sie bekommt das heutige.'), `${screen.tag}: ${text}`);
  await previewDone(page, screen, 'Kosten mit falschem Datum', 'import-cost-date');
}
/** Edit window of a spool: the hint only for a new place. @param {any} page @param {any} screen */
async function editPlace(page, { tag, width }) {
  await page.open('#stock', 'typeof stockEditWireWarning === "function" && document.querySelector("#view .card")');
  await page.inPage('api("GET", "spools").then((all) => (formEditRecord("spools", all.find((s) => s.material === "PLA" && !s.location), stockRefresh), true))');
  await page.waitFor('document.querySelector("#modal[open] select[name=location]")');
  /** Choose a place and read the hint. @param {string} value @returns {Promise<string>} */
  const choose = async (value) => String(await page.inPage(`(() => { const s = document.querySelector('#modal select[name=location]'); s.value = '${value}';
    s.dispatchEvent(new Event('change')); return document.querySelector('#move-warn').textContent; })()`));
  const text = await choose('Kiste');
  ok(text.includes('„Kiste“ ist nur für PETG gedacht, nicht für PLA'), `${tag}: Hinweis beim Bearbeiten: ${text}`);
  await page.inPage('(document.querySelector("#move-warn").scrollIntoView({ block: "center" }), true)');
  await page.check(tag, 'Rolle bearbeiten mit Hinweis', width);
  await page.shot(`edit-warn-${tag.replaceAll(' ', '-')}`);
  ok(await choose('') === '', `${tag}: ohne Änderung kein Hinweis`);
  await page.inPage('formModal.close()');
}
/** A queue entry with 3 copies and 2 magnets each, fresh for every screen. @returns {Promise<number>} */
async function seedEntry() {
  for (const old of (await call('GET', 'planned')).body.items) await call('DELETE', `planned/${old.id}`);
  const db = new DatabaseSync(path.join(server.data, 'layerholm.db'));
  const id = Number(db.prepare("INSERT INTO planned_prints (name, qty, created_at) VALUES ('Box print', 3, '2026-12-01')").run().lastInsertRowid);
  db.close();
  const part = (await call('POST', 'parts', { name: 'Magnet', stock: 20 })).body.id;
  await call('PUT', `planned/${id}/parts`, { items: [{ part_id: part, qty: 2 }] });
  return id;
}
/** Last tick: the material window opens with all copies; after closing it "Rückgängig" is in reach. @param {any} page @param {any} screen */
async function material(page, { tag, width }) {
  const id = await seedEntry();
  for (const tick of [1, 1]) await call('PUT', `planned/${id}`, { tick });
  await page.open('#printer?t=queue', `document.querySelector('[data-qdone="${id}"]')`);
  await click(page, `document.querySelector('[data-qdone="${id}"]')`);
  ok(await page.waitFor('document.querySelector("#modal[open] #pp-times")'), `${tag}: Material-Fenster nach dem letzten Haken`);
  const text = String(await page.inPage('document.querySelector("#modal").innerText'));
  const times = await page.inPage('document.querySelector("#pp-times").value');
  ok(text.includes('3 gedruckt + 0 offen = 3') && times === '3', `${tag}: Rechnung und Zahl (${times})`);
  await page.check(tag, 'Material abbuchen', width);
  await page.shot(`material-${tag.replaceAll(' ', '-')}`);
  await page.inPage('formModal.close()');
  ok(await page.waitFor('document.querySelector("#toast.show .toast-undo")'), `${tag}: Rückgängig nach dem Schließen`);
  await click(page, 'document.querySelector("#toast .toast-undo")');
  ok(await page.waitFor(`document.querySelector('[data-qdone="${id}"]')`), `${tag}: Haken zurückgenommen`);
}

/** Hint in the move window. @param {any} page @param {any} screen */
async function move(page, { tag, width }) {
  await page.open('#stock', 'typeof stockSelMove === "function" && document.querySelector("#view .card")');
  await page.inPage('api("GET", "spools").then((all) => (stockSelMove(all.filter((s) => s.material === "PLA" && !s.location).slice(0, 2)), true))');
  await page.waitFor('document.querySelector("#modal[open] select[name=loc]")');
  await page.inPage(`(() => { const s = document.querySelector('#modal select[name=loc]'); s.value = 'Kiste'; s.dispatchEvent(new Event('change')); return true; })()`);
  const text = String(await page.inPage('document.querySelector("#move-warn").textContent'));
  ok(text.includes('nur noch Platz für 1, du lagerst 2 um') && text.includes('nur für PETG gedacht, nicht für PLA'), `${tag}: Hinweis: ${text}`);
  await page.check(tag, 'Umlagern mit Hinweis', width);
  await page.shot(`move-warn-${tag.replaceAll(' ', '-')}`);
  await page.inPage('formModal.close()');
}

/** Merge window: says why lent rolls are missing. @param {any} page @param {any} screen */
async function merge(page, { tag, width }) {
  await page.open('#stock', 'typeof stockToolMergeDialog === "function" && document.querySelector("#view .card")');
  await page.inPage('api("GET", "partial-spools").then((groups) => (stockToolMergeDialog(groups), true))');
  ok(await page.waitFor('document.querySelector("#modal[open]")?.innerText.includes("Verliehene Rollen fehlen hier")'), `${tag}: Hinweis zu verliehenen Rollen`);
  await page.check(tag, 'Zusammenführen', width);
  await page.shot(`merge-${tag.replaceAll(' ', '-')}`);
  await page.inPage('formModal.close()');
}

await edgeSession('edge-inflow-booking-', server, call, async (page, edge) => {
  await eachScreen(edge, async (screen) => {
    await rest(page, screen);
    await partShipping(page, screen);
    await gone(page, screen);
    await badDate(page, screen);
    await costDate(page, screen);
    await move(page, screen);
    await editPlace(page, screen);
    await material(page, screen);
    await merge(page, screen);
  });
});
process.exit(process.exitCode || 0);
