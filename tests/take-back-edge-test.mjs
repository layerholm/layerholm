// "Zurückholen" on the spool card (Edge headless, 127.0.0.1 only): state and remainder as before "used up", consumption taken back;
// without a stored remainder the app asks. "Etiketten öffnen" asks for the network label printer when one is set up.
// Without Edge: SKIPPED.
import crypto from 'node:crypto';
import { ok, startServer, client, setFeatures, waitUntil } from './helpers.mjs';
import { requireEdge, edgeSession } from './edge-page.mjs';

requireEdge();
const S = await startServer();
const call = client(S.H);
/** A spool as the server has it. @param {number} id @returns {Promise<any>} */
const spool = async (id) => (await call('GET', 'spools')).body.find((s) => s.id === id);
/** Booked consumption of a spool in g. @param {number} id @returns {Promise<number>} */
const consumed = async (id) => (await call('GET', `spoolusage/${id}`)).body.rows.reduce((sum, r) => sum + Math.max(0, -r.grams), 0);
/** An opened spool with 440 g. @param {string} notes @returns {Promise<number>} id */
const opened = async (notes) => (await call('POST', 'spools',
  { manufacturer: 'Prusa', material: 'PLA', color: 'Rot', weight_g: 1000, remaining_g: 440, status: 'opened', notes })).body.id;

/** Open the card of a spool and press a button there. @param {any} page @param {number} id @param {string} act @returns {Promise<void>} */
async function onCard(page, id, act) {
  await page.open('#stock', `!!state.spools.find((s) => s.id === ${id})`);
  await page.inPage(`cardShow(state.spools.find((s) => s.id === ${id}))`);
  await waitUntil(() => page.inPage(`!!document.querySelector('#modal [data-card="${act}"]')`), 30000, 100);
  await page.inPage(`document.querySelector('#modal [data-card="${act}"]').click()`);
}
/** Used up and taken back gives the spool from before. @param {any} page @returns {Promise<void>} */
async function takeBack(page) {
  const id = await opened('Regal · bei Inventur 1.12.2026 nicht gefunden');
  const day = (await spool(id)).opened_at;
  await call('PUT', `spools/${id}`, { status: 'empty' });
  await onCard(page, id, 'new');
  await waitUntil(async () => (await spool(id)).status !== 'empty', 30000, 100);
  const s = await spool(id);
  ok(s.status === 'opened' && s.remaining_g === 440 && s.opened_at === day, `as before (${s.status}, ${s.remaining_g} g, ${s.opened_at})`);
  ok(await consumed(id) === 0 && s.notes === 'Regal' && !s.missing_prev, `consumption and stocktaking note gone (${await consumed(id)}, ${s.notes})`);
}
/** Without a stored remainder: a dialog asks, nothing is guessed. @param {any} page @returns {Promise<void>} */
async function askRemainder(page) {
  const id = await opened('');
  await call('PUT', `spools/${id}`, { status: 'empty' });
  await call('POST', 'stocktaking/dismiss', { id }); // "gone for good" forgets the remainder
  await onCard(page, id, 'new');
  ok(await waitUntil(() => page.inPage("!!document.querySelector('#modal input[name=\"rest\"], #modal input[inputmode]')"), 30000, 100), 'unknown remainder: the app asks');
  ok((await spool(id)).status === 'empty', 'nothing changes before the answer');
  const dialog = await page.inPage("document.querySelector('#modal').innerText");
  ok(dialog.includes('Zurückholen') && dialog.includes('ohne Restgewicht zurück') && !dialog.includes('Messwert löschen') && !dialog.includes('Verbrauch abziehen'),
    `own short dialog (${dialog.replace(/\s+/g, ' ').slice(0, 200)})`);
  await page.shot('take-back-dialog');
  await page.inPage("document.querySelector('#modal form').requestSubmit()");
  ok(await waitUntil(async () => (await spool(id)).status === 'opened', 30000, 100), 'all fields empty: back without a remainder');
  ok(await waitUntil(() => page.inPage("document.querySelector('#toast').textContent.includes('Zurück im Lager')"), 30000, 100), 'the notice says so');
}
/** The bar in the stock list writes grams with a decimal comma. @param {any} page @returns {Promise<void>} */
async function commaTooltip(page) {
  const id = (await call('POST', 'spools', { manufacturer: 'Prusa', material: 'PETG', color: 'Blau', weight_g: 1000, remaining_g: 1000, status: 'opened' })).body.id;
  await call('POST', 'prints', { name: 'Teil', date: '2026-12-24', duration_s: 60, items: [{ spool_id: id, grams: 30.5 }] });
  await page.open('#stock', `!!state.spools.find((s) => s.id === ${id})`);
  ok(await waitUntil(() => page.inPage("[...document.querySelectorAll('.rest[title]')].some((x) => x.title === '969,5 g (97 %)')"), 30000, 100), 'tooltip with a comma');
}
/** The label page asks where to print. @param {any} page @returns {Promise<void>} */
async function asksPrinter(page) {
  await call('PUT', 'label-printers', { printers: [{ name: 'Test', type: 'zpl', host: '127.0.0.1', port: 1 }] });
  await page.open('#labels', "!!document.querySelector('#label-print')");
  await page.inPage("labelPrinterList(true).then(() => { document.querySelector('#label-all').click(); })");
  await waitUntil(() => page.inPage("Number(document.querySelector('#label-n').textContent) > 0"), 30000, 100);
  await page.inPage("document.querySelector('#label-print').click()");
  ok(await waitUntil(() => page.inPage("document.querySelector('#modal').innerText.includes('drucken')"), 30000, 100), 'label page: asks for the label printer');
}

try {
  await call('POST', 'auth/setup', { name: 'inhaber', password: crypto.randomBytes(9).toString('hex') });
  await setFeatures(call, { label_printer: true });
  await edgeSession('edge-take-back-', S, call, async (page) => {
    await takeBack(page);
    await askRemainder(page);
    await asksPrinter(page);
    await commaTooltip(page);
  });
} catch (err) {
  ok(false, `Fehler: ${err.message}`);
  await S.stop();
}
