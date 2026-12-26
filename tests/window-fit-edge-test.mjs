// Windows and notices fit (Edge headless, 127.0.0.1 only). At 375 px a long notice uses the width of the screen instead of half of it, and the date line of a
// payment stays on one line instead of breaking its words beside the button. A tall window scrolls only inside, also with a frame. Without Edge: SKIPPED.
import crypto from 'node:crypto';
import { ok, setFeatures, startServer, client, invoiceSetup } from './helpers.mjs';
import { requireEdge, edgeSession } from './edge-page.mjs';

requireEdge();
const S = await startServer();
const call = client(S.H);

/** An invoice with one payment. @returns {Promise<number>} invoice id */
async function paidInvoice() {
  const project = (await call('POST', 'projects', { name: 'Auftrag' })).body.id;
  const customer = (await call('POST', 'customers', { name: 'Kunde', street: 'Weg 1', zip: '12345', city: 'Ort' })).body.id;
  await call('PUT', `projects/${project}`, { name: 'Auftrag', customer_id: customer, price_agreed: 1234.5 });
  const id = (await call('POST', `invoices/project/${project}`, { service_date: '2026-12-01' })).body.id;
  await call('POST', `invoices/${id}/payment`, { amount: 1234.5, date: '2026-12-20', method: 'Überweisung' });
  return id;
}
/** A tall window with a frame (styles "win" and "contrast") must not get a second scrollbar around the inner one. @param {any} page @param {any} edge */
async function oneScrollbar(page, edge) {
  await edge.dispatch('Emulation.setDeviceMetricsOverride', { width: 1280, height: 500, deviceScaleFactor: 1, mobile: false });
  for (const style of ['win', 'contrast']) {
    await page.inPage(`document.documentElement.dataset.style = '${style}'`);
    const over = await page.inPage("(() => { const d = document.querySelector('#modal'); return d.scrollHeight - d.clientHeight; })()");
    ok(over <= 0, `${style}: the window itself does not scroll (${over} px)`);
  }
}
try {
  await call('POST', 'auth/setup', { name: 'inhaber', password: crypto.randomBytes(9).toString('hex') });
  await setFeatures(call, { customers: true, board: true, invoicing: true });
  await invoiceSetup(call);
  const id = await paidInvoice();
  await edgeSession('edge-narrow-', S, call, async (page, edge) => {
    await edge.dispatch('Emulation.setDeviceMetricsOverride', { width: 375, height: 800, deviceScaleFactor: 1, mobile: true });
    ok(await page.open('#stock', "typeof toast === 'function' && typeof isAdmin === 'function' && isAdmin()"), 'page ready, user known');
    await page.inPage("toast('Der vereinbarte Preis ist inzwischen 95,00 €. Es wurde keine Rechnung gestellt. Schließe das Fenster und öffne es neu')");
    const width = await page.inPage("document.querySelector('#toast').offsetWidth");
    ok(width >= 320 && width <= 375, `long notice uses the screen (${width} px)`);
    await page.inPage(`invoiceReceiptDialog(${id})`);
    ok(await page.waitFor("document.querySelector('#modal [data-payrev]')"), 'window with the payment');
    const lines = await page.inPage(`(() => { const el = document.querySelector('#modal [data-payrev]').closest('.item').querySelector('.grow');
      const range = document.createRange();
      range.selectNodeContents(el); return new Set([...range.getClientRects()].map((r) => Math.round(r.top))).size; })()`);
    ok(lines === 1, `date and method on one line (${lines})`);
    await page.check('375 px', 'invoice window', 375);
    await oneScrollbar(page, edge);
  });
} catch (err) {
  ok(false, `Error: ${err.message}`);
  await S.stop();
}
