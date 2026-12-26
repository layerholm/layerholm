// A window that waits for the server closes only itself (audit run 19, p19m F2): after „Abbrechen“ and another window, the late answer
// leaves that one open – for saving, deleting and the save-before-leaving of a link. While a mail is on its way the window says so.
// Edge headless at 375 and 1280 px, light and dark. With EDGE_SHOTS=<folder> a PNG per state. Without Edge: skipped.
import { eachScreen } from './edge-cdp.mjs';
import { APP_STARTED, edgeSession, ownerServer, requireEdge } from './edge-page.mjs';
import { ok, setFeatures } from './helpers.mjs';

requireEdge();
const { S, call } = await ownerServer();
await setFeatures(call, { email: true, customers: true });

/** The requests of the mail window wait until the test answers them; every other request goes through. */
const HOLD_MAIL = `(() => { const f = window.fetch; window.fetch = (u, o) => String(u).includes('mail/receipt')
  ? new Promise((done) => { window.__answer = (body, status) => done(new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } })); })
  : f(u, o); return true; })()`;
/** A window whose action waits until window.__done is called; „B“ is what the user opens meanwhile. */
const WINDOWS = `window.__wait = () => new Promise((done) => { window.__done = done; });
  window.__first = (extra) => formOpenModal({ title: 'Fenster A', body: '<label class="field">Name<input name="n"></label><a href="#stock" id="away">zum Lager</a>',
    onSubmit: window.__wait, ...extra });
  window.__second = () => formOpenModal({ title: 'Fenster B', body: '<label class="field">Notiz<input name="note"></label>', onSubmit() {} });
  window.confirm = () => true; true`;
/** Title of the open window, '' without one. */
const TITLE = 'document.querySelector("#modal[open] h2, #modal[open] h3")?.textContent.trim() || ""';

/** Start an action in window A, cancel, open window B, answer. @param {any} page @param {string} label @param {string} start @param {object} [extra] */
async function lateAnswer(page, label, start, extra = '{}') {
  await page.inPage(`(window.__done = null, window.__first(${extra}), ${start}, true)`);
  await page.waitFor('window.__done');
  await page.inPage('(document.querySelector("#modal [data-close]").click(), window.__second(), true)');
  await page.inPage('(window.__done(true), true)');
  await page.settled();
  const title = await page.inPage(TITLE);
  ok(title === 'Fenster B', `${label}: das danach geöffnete Fenster bleibt offen (${title || 'keins'})`);
  await page.inPage('(formModal.close(), true)');
}

/** The mail window while the mail is on its way, then cancel and another window. @param {any} page @param {string} tag @param {number} width */
async function mailWindow(page, tag, width) {
  await page.inPage(`(invoiceMailReceiptDialog({ type: 'quote', title: 'Angebot', no: '', to: { email: 'kunde@example.org' }, from: {}, lines: [], total: 10, net: 10, tax: 0 },
    null, { projectId: 1, body: {} }), true)`);
  await page.waitFor('document.querySelector("#modal[open] [name=subject]")');
  await page.inPage('(document.querySelector("#modal button[type=submit]").click(), true)');
  await page.waitFor('window.__answer');
  const text = await page.inPage('document.querySelector("#modal[open]").innerText');
  ok(/unterwegs zum Mailserver/.test(text) && /Wird gesendet …/.test(text), `${tag}: das Fenster sagt, dass die Mail läuft`);
  await page.shot(`mail-sending-${tag.replaceAll(' ', '-')}`);
  await page.check(tag, 'Mail-Fenster während des Sendens', width);
  await page.inPage('(window.__answer({ error: "Postfach gibt es nicht" }, 400), true)');
  await page.settled();
  const after = await page.inPage('document.querySelector("#modal[open]")?.innerText || ""');
  ok(/✉ Senden/.test(after) && !/unterwegs/.test(after), `${tag}: abgelehnt: Fenster bleibt, Knopf wieder „Senden“`);
  await page.inPage('(window.__answer = null, document.querySelector("#modal button[type=submit]").click(), true)');
  await page.waitFor('window.__answer');
  await page.inPage(`(document.querySelector("#modal [data-close]").click(), window.__second(), window.__answer({ to: 'kunde@example.org', attachments: [] }, 200), true)`);
  await page.settled();
  ok(await page.inPage(TITLE) === 'Fenster B', `${tag}: späte Antwort der Mail lässt das andere Fenster offen`);
  await page.inPage('(formModal.close(), window.__answer = null, true)');
}

/** The send window preselects a form of the e-invoice that the document has the details for. @param {any} page @param {string} tag */
async function preselected(page, tag) {
  for (const [blocked, expected] of [[[], 'xrechnung'], [['xrechnung'], 'zugferd'], [['xrechnung', 'zugferd'], 'pdf']]) {
    const d = { type: 'invoice', title: 'Rechnung', no: 'R-1', to: { name: 'K' }, from: {}, lines: [], total: 10, net: 10, tax: 0, einvoice_blocked: blocked };
    await page.inPage(`(invoiceMailReceiptDialog(${JSON.stringify(d)}, 1), true)`);
    await page.waitFor('document.querySelector("#modal[open] [name=format]")');
    const chosen = await page.inPage('document.querySelector("#modal [name=format]").value');
    ok(chosen === expected, `${tag}: es fehlt etwas für ${blocked.join(' und ') || 'keine Form'}: vorgewählt ${chosen}`);
    await page.inPage('(formModal.close(), true)');
  }
}

await edgeSession('edge-own-window-', S, call, async (page, edge) => {
  await eachScreen(edge, async ({ tag, width }) => {
    await page.open('#stock', APP_STARTED);
    await page.inPage(`(() => { ${WINDOWS.replace(/true$/, 'return true;')} })()`);
    await page.inPage(HOLD_MAIL);
    await lateAnswer(page, `${tag}: Speichern`, 'document.querySelector("#modal button[type=submit]").click()');
    await lateAnswer(page, `${tag}: Löschen`, 'document.querySelector("#modal [data-delete]").click()', '{ onDelete: window.__wait }');
    await page.inPage('(location.hash = "#stock", true)');
    await lateAnswer(page, `${tag}: Link im Fenster`,
      `(document.querySelector('#modal [name=n]').value = 'x', document.querySelector('#modal [name=n]').dispatchEvent(new Event('input', { bubbles: true })),
      document.querySelector('#away').click())`);
    await mailWindow(page, tag, width);
    await preselected(page, tag);
    // without a cancel the window still closes
    await page.inPage('(window.__done = null, window.__first(), document.querySelector("#modal button[type=submit]").click(), true)');
    await page.waitFor('window.__done');
    await page.inPage('(window.__done(true), true)');
    ok(await page.waitFor('!document.querySelector("#modal[open]")'), `${tag}: ohne Abbrechen schließt das eigene Fenster`);
  });
});
