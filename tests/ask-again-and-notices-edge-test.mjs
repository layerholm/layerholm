// Clicks on newer parts (Edge headless, 375 and 1280 px, light and dark): the question at about 0 g on the scale history and when weighing a
// spool (yes and no), the notice on a job whose end was not seen (card and traceability), the messages of number fields above the open window,
// the question before booking a receipt number twice (yes and no), the skipped rows of an import and a spool photo that is no image.
// No real scale or printer. With EDGE_SHOTS=<folder> a PNG per step. Without Edge: SKIPPED.
import crypto from 'node:crypto';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { eachScreen } from './edge-cdp.mjs';
import { edgeSession, requireEdge } from './edge-page.mjs';
import { createScale, firmwareLogic, runScales } from './scale-firmware-model.mjs';
import { ok, startServer, client, setFeatures } from './helpers.mjs';

requireEdge();
const server = await startServer(), call = client(server.H);
await call('POST', 'auth/setup', { name: 'chef', password: crypto.randomBytes(9).toString('hex') });
await setFeatures(call, { scale: true, nfc: true, printing: true, part_traceback: true, import: true, spool_photo: true });
await call('PUT', 'settings', { usage_type: 'selling', liability_confirmed: true });
const key = (await call('PUT', 'scale/config', { level2: true, auto: false })).body.key;
/**
 * Request of the scale with the device key.
 * @param {string} route
 * @param {object} payload
 * @returns {Promise<{ status: number, body: any }>}
 */
const post = (route, payload) => fetch(server.B + route, { method: 'POST', body: JSON.stringify(payload),
  headers: { 'x-scale-key': key, 'content-type': 'application/json' } }).then(async (answer) => ({ status: answer.status, body: await answer.json() }));
/** Create a spool. @param {object} fields @returns {Promise<any>} */
const newSpool = async (fields) => (await call('POST', 'spools', { manufacturer: 'Sunlu', material: 'PETG', color: 'Orange', weight_g: 1000, status: 'opened',
  remaining_g: 500, tare_g: 200, ...fields })).body;
const weighed = await newSpool({});
const unit = (await call('POST', 'ams_units', { name: 'AMS Werkstatt', type: 'AMS 2 Pro', slots: 4 })).body;
await call('POST', 'ams/load', { unit_id: unit.id, slot: 1, spool_id: weighed.id });
const scale = createScale({ logic: firmwareLogic(), post });
await runScales([scale], 1000, () => {});
const printer = (await call('POST', 'printers', { name: 'Werkstattdrucker' })).body;
const traced = (await call('POST', 'prints', { name: 'Halter', date: '2026-12-20', items: [{ spool_id: weighed.id, grams: 10 }] })).body;
/** Jobs whose end the app did not see: one still to capture, one belonging to a print. */
function seedJobs() {
  const db = new DatabaseSync(path.join(server.data, 'layerholm.db'));
  const add = db.prepare(`INSERT INTO printer_jobs (task_key, name, state, started_at, ended_at, printer_id, print_id, end_unseen)
    VALUES (?, ?, 'UNKNOWN', '2026-12-20T08:00:00.000Z', '2026-12-20T09:00:00.000Z', ?, ?, 1)`);
  add.run('t-open', 'Gehaeuse ohne Buchung', printer.id, null);
  add.run('t-booked', 'Halter', printer.id, traced.id);
  db.close();
}
seedJobs();
await call('POST', 'receipt', { shop: 'Alpha', date: '2026-01-05', order_no: 'A-7', items: [{ kind: 'expense', description: 'Kleber', price: '3', qty: 1 }] });
await call('POST', 'purchase-receipts/receipt', { shop: 'Alpha', receipt_no: 'R-1', purchase_date: '2026-01-05', devices: [{ kind: 'printer', id: printer.id, amount: '10' }] });

/** Click the first element matching the expression. @param {any} page @param {string} expression @returns {Promise<boolean>} */
const click = (page, expression) => page.inPage(`(() => { const e = ${expression}; if (!e) return false; e.click(); return true; })()`);
/** Button by its text. @param {string} text @returns {string} */
const button = (text) => `[...document.querySelectorAll('button')].find((b) => b.textContent.trim() === '${text}' && b.offsetParent)`;
/** From now on a confirm() is recorded and answered. @param {any} page @param {boolean} yes @returns {Promise<any>} */
const answerQuestions = (page, yes) => page.inPage(`(window.__asked = [], window.confirm = (m) => (window.__asked.push(m), ${yes}), true)`);
/** The questions asked since answerQuestions. @param {any} page @returns {Promise<string>} */
const asked = async (page) => String(await page.inPage('window.__asked.join(" | ")'));
/** Stored spool. @param {number} id @returns {Promise<any>} */
const stored = async (id) => (await call('GET', `spools/${id}`)).body;
/** Text of the toast once it shows the wanted words. @param {any} page @param {string} words @returns {Promise<boolean>} */
const toasted = (page, words) => page.waitFor(`document.querySelector('#toast').textContent.includes(${JSON.stringify(words)})`);

/** Scale history: "Übernehmen" with an empty spool on the scale. @param {any} page @param {string} tag @param {boolean} yes @returns {Promise<void>} */
async function scaleHistory(page, tag, yes) {
  const s = await newSpool({});
  await post('scale', { grams: 200, spool_id: s.id });
  ok(await page.open('#settings?g=scale', 'document.querySelector("#sc-log [data-scbook]")'), `${tag}: Verlauf mit „Übernehmen“`);
  await answerQuestions(page, yes);
  await click(page, 'document.querySelector("#sc-log [data-scbook]")');
  ok(await page.waitFor('window.__asked.length > 0'), `${tag}: Rückfrage bei 0 g (${yes ? 'Ja' : 'Nein'})`);
  ok((await asked(page)).includes('Restgewicht 0 g. Rolle als verbraucht markieren?'), `${tag}: Wortlaut ${await asked(page)}`);
  await page.settled();
  const now = await stored(s.id);
  ok(yes ? now.status === 'empty' : now.status !== 'empty' && now.remaining_g === 0, `${tag}: ${yes ? 'Ja' : 'Nein'} → ${now.status}, ${now.remaining_g} g`);
}
/** AMS list › menu of the spool › "Mit Waage wiegen" until the window waits. @param {any} page @param {string} tag @returns {Promise<void>} */
async function openWeighing(page, tag) {
  await page.open('#ams', 'typeof amsSlotMenu === "function" && document.querySelector("#view button")');
  for (const step of [button('Alles klar'), button('Liste')]) await click(page, step); // "what is new" after the first start, then the list
  for (const target of [`button.slot[data-u="${unit.id}"][data-s="1"]`, '#modal [data-m=weigh]']) {
    await page.waitFor(`document.querySelector('${target}')`);
    await click(page, `document.querySelector('${target}')`);
  }
  ok(await page.waitFor('document.querySelector("#sr-status")?.innerText.includes("Lege die Rolle")'), `${tag}: Fenster wartet auf die Waage`);
}
/** "Mit Waage wiegen" with an empty spool. @param {any} page @param {string} tag @param {boolean} yes @returns {Promise<void>} */
async function weighEmpty(page, tag, yes) {
  await call('PUT', `spools/${weighed.id}`, { remaining_g: 500, status: 'opened' });
  await call('POST', 'ams/load', { unit_id: unit.id, slot: 1, spool_id: weighed.id });
  await openWeighing(page, tag);
  await answerQuestions(page, yes);
  scale.place(200);
  await runScales([scale], 12000, () => {});
  ok(await page.waitFor('document.querySelector("#sr-status").innerText.includes("Gewogen mit Spule")'), `${tag}: Ergebnis erscheint`);
  await click(page, 'document.querySelector("#modal button[type=submit]")');
  ok(await page.waitFor('window.__asked.length > 0'), `${tag}: Rückfrage beim Wiegen (${yes ? 'Ja' : 'Nein'}) ${await asked(page)}`);
  await page.settled();
  const now = await stored(weighed.id);
  ok(yes ? now.status === 'empty' : now.status !== 'empty' && now.remaining_g === 0, `${tag}: Wiegen ${yes ? 'Ja' : 'Nein'} → ${now.status}, ${now.remaining_g} g`);
  scale.lift();
  await runScales([scale], 1000, () => {});
}
/** The notice on the job card and in the traceability of a print. @param {any} page @param {{ tag: string, width: number }} screen @returns {Promise<void>} */
async function unseenEnd(page, { tag, width }) {
  const file = tag.replaceAll(' ', '-');
  ok(await page.open('#printer?t=record', 'document.querySelector(".job-card")'), `${tag}: Karte vom Drucker`);
  ok(await page.inPage('document.querySelector(".job-card .pill.empty").textContent') === 'Ende nicht gesehen', `${tag}: Schild „Ende nicht gesehen“`);
  await page.check(tag, 'Auftrag ohne Buchung', width);
  await page.shot(`unseen-job-${file}`);
  await page.open('#printer?t=history', `document.querySelector('[data-pid="${traced.id}"]')`);
  await click(page, `document.querySelector('[data-pid="${traced.id}"]')`);
  await page.waitFor('document.querySelector("#pd-trace")');
  await click(page, 'document.querySelector("#pd-trace")');
  ok(await page.waitFor('document.querySelector("#modal[open] table")?.innerText.includes("Ende nicht gesehen")'), `${tag}: Zeile „Vom Drucker“ nennt es`);
  await page.check(tag, 'Rückverfolgung', width);
  await page.shot(`unseen-trace-${file}`);
}
/** Unreadable values in the spool window keep it open and say which field. @param {any} page @param {{ tag: string, width: number }} screen @returns {Promise<void>} */
async function numberFields(page, { tag, width }) {
  const s = await newSpool({});
  await page.open(`#spool?id=${s.id}`, 'typeof formEditRecord === "function" && document.querySelector("#view .card")');
  for (const [field, value, words] of [['price', 'abc', 'Preis: Betrag „abc“'], ['list_price', 'zwölf', 'Listenpreis: „zwölf“']]) {
    await page.inPage(`formEditRecord('spools', ${JSON.stringify(s)}, () => {})`);
    await page.inPage(`(document.querySelector('#modal [name=${field}]').value = '${value}', document.querySelector('#toast').textContent = '', true)`);
    await click(page, 'document.querySelector("#modal button[type=submit]")');
    ok(await toasted(page, words), `${tag}: Meldung nennt ${words}: ${await page.inPage('document.querySelector("#toast").textContent')}`);
    ok(await page.inPage('!!document.querySelector("#modal[open]")'), `${tag}: Fenster bleibt offen (${field})`);
    ok(await page.inPage(`(() => { const t = document.querySelector('#toast'), r = t.getBoundingClientRect();
      // on the window the notice itself takes the tap; below it a plain notice takes none and the point hits the window's backdrop
      return t.parentNode.matches('dialog[open]') && r.height > 0 && r.bottom <= innerHeight
        && [t, t.parentNode].includes(document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2)); })()`), `${tag}: Meldung liegt über dem Fenster (${field})`);
    await page.shot(`number-${field}-${tag.replaceAll(' ', '-')}`);
    // the refused save is logged by the app on purpose
    await page.inPage('(window.__errors.length = 0, true)');
    await page.check(tag, `Zahlenfeld ${field}`, width);
    await page.inPage('formModal.close()');
  }
  ok((await stored(s.id)).remaining_g === 500, `${tag}: nichts gespeichert`);
}
/** Goods receipt with the order number of an earlier one. @param {any} page @param {string} tag @param {boolean} yes @returns {Promise<void>} */
async function goodsReceipt(page, tag, yes) {
  /** Number of expenses. @returns {Promise<number>} */
  const count = async () => (await call('GET', 'expenses')).body.length;
  const before = await count();
  ok(await page.open('#goods-receipt', 'document.querySelector("#book")'), `${tag}: Wareneingang`);
  const line = "{ kind: 'expense', description: 'Kleber', price: '3', qty: 1 }";
  await page.inPage(`(goodsReceiptDraft = { ...inflowEmptyDraft('Alpha'), date: '2026-01-06', order_no: 'A-7', items: [${line}] }, true)`);
  await answerQuestions(page, yes);
  await click(page, 'document.querySelector("#book")');
  ok(await page.waitFor('window.__asked.length > 0'), `${tag}: Nachfrage im Wareneingang (${yes ? 'Ja' : 'Nein'})`);
  ok((await asked(page)).includes('Trotzdem noch einmal buchen?') && (await asked(page)).includes('A-7'), `${tag}: ${await asked(page)}`);
  await page.settled();
  ok(await count() === before + (yes ? 1 : 0), `${tag}: ${yes ? 'Ja bucht' : 'Nein bucht nicht'} (${before} → ${await count()})`);
}
/** Purchase receipt with the number of an earlier one. @param {any} page @param {string} tag @param {boolean} yes @returns {Promise<void>} */
async function purchaseReceipt(page, tag, yes) {
  /** Number of receipts. @returns {Promise<number>} */
  const count = async () => (await call('GET', 'purchase-receipts/receipt')).body.items.length;
  const before = await count();
  await page.open('#printer?t=live', 'typeof receiptDeviceDialog === "function"');
  // a device of its own each time: the only device of a receipt cannot move to another one
  const device = (await call('POST', 'printers', { name: `Zweitdrucker ${tag} ${yes}` })).body;
  // the window the button "Kaufbeleg" of a printer opens
  await page.inPage(`receiptDeviceDialog(null, { kind: 'printer', id: ${device.id} }, () => {})`);
  await page.waitFor('document.querySelector("#modal[open] [name=receipt_no]")');
  await page.inPage(`(() => { const set = (n, v) => { document.querySelector('#modal [name=' + n + ']').value = v; };
    set('shop', 'Alpha'); set('receipt_no', 'R-1'); set('purchase_date', '2026-01-05');
    document.querySelector('#modal [data-receipt-device-amount]').value = '5'; return true; })()`);
  await answerQuestions(page, yes);
  await click(page, 'document.querySelector("#modal button[type=submit]")');
  ok(await page.waitFor('window.__asked.length > 0'), `${tag}: Nachfrage beim Kaufbeleg (${yes ? 'Ja' : 'Nein'}) ${await asked(page)}`);
  await page.settled();
  ok(await count() === before + (yes ? 1 : 0), `${tag}: ${yes ? 'Ja speichert' : 'Nein speichert nicht'} (${before} → ${await count()})`);
  await page.inPage('formModal.open && formModal.close()');
}
/** Import with bad rows: the window afterwards lists line and reason. @param {any} page @param {{ tag: string, width: number }} screen @returns {Promise<void>} */
async function importSkipped(page, { tag, width }) {
  const bad = Array.from({ length: 11 }, (_x, i) => `Firma${i};PLA;Farbe${i};abc`);
  const csv = ['Hersteller;Material;Farbe;Rollengewicht', `Neu;PLA;Weiß ${tag};1000`, ...bad].join('\n');
  ok(await page.open('#settings?g=data', 'document.querySelector("#imp-file")'), `${tag}: Import-Feld`);
  await page.inPage(`(() => { const t = new DataTransfer(); t.items.add(new File([${JSON.stringify(csv)}], 'rollen.csv', { type: 'text/csv' }));
    const i = document.querySelector('#imp-file'); i.files = t.files; i.dispatchEvent(new Event('change', { bubbles: true })); return true; })()`);
  ok(await page.waitFor('document.querySelector("#modal[open] #imp-prev .imp-skipped")'), `${tag}: Vorschau zeigt Gründe`);
  await click(page, 'document.querySelector("#modal button[type=submit]")');
  ok(await page.waitFor('document.querySelector("#modal[open] h2")?.textContent.includes("11 Zeilen übersprungen")'), `${tag}: Fenster nach dem Import`);
  const text = await page.inPage('document.querySelector("#modal .imp-skipped").innerText');
  ok(/Zeile 3: .+/.test(text) && text.includes('und 3 weitere'), `${tag}: Zeile und Grund, Rest gezählt: ${text.split('\n')[0]}`);
  await page.check(tag, 'übersprungene Zeilen', width);
  await page.shot(`import-skipped-${tag.replaceAll(' ', '-')}`);
  await page.inPage('formModal.close()');
}
/** A file that is no image is refused in German and nothing is stored. @param {any} page @param {string} tag @returns {Promise<void>} */
async function photoNoImage(page, tag) {
  await page.open(`#spool?id=${weighed.id}`, 'document.querySelector("#card-photo [data-sphoto=add]")');
  await page.inPage('(scanPickPhoto = async () => new File(["kein Bild"], "foto.jpg", { type: "image/jpeg" }), true)');
  await click(page, 'document.querySelector("#card-photo [data-sphoto=add]")');
  ok(await toasted(page, 'Bild nicht lesbar'), `${tag}: Meldung zur falschen Datei`);
  ok(!(await call('GET', 'spoolphoto/ids')).body.ids.includes(weighed.id), `${tag}: nichts gespeichert`);
  const said = await page.inPage('scanReadCodeFromFile(new File(["kein Bild"], "foto.jpg", { type: "image/jpeg" })).catch((e) => e.message)');
  ok(/lässt sich nicht lesen/.test(said), `${tag}: Scan einer Datei ohne Bild sagt es auf Deutsch (${said})`);
}

await edgeSession('edge-ask-again-', server, call, async (page, edge) => {
  let turn = 0;
  await eachScreen(edge, async (screen) => {
    const yes = turn++ % 2 === 0;
    await scaleHistory(page, screen.tag, yes);
    await scaleHistory(page, screen.tag, !yes);
    await weighEmpty(page, screen.tag, yes);
    await unseenEnd(page, screen);
    await numberFields(page, screen);
    await goodsReceipt(page, screen.tag, yes);
    await purchaseReceipt(page, screen.tag, yes);
    await importSkipped(page, screen);
  });
  await weighEmpty(page, 'noch einmal', false);
  await weighEmpty(page, 'noch einmal', true);
  await goodsReceipt(page, 'noch einmal', false);
  await goodsReceipt(page, 'noch einmal', true);
  await purchaseReceipt(page, 'noch einmal', false);
  await photoNoImage(page, 'Foto');
});
process.exit(process.exitCode || 0);
