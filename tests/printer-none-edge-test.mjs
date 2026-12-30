// The printer page of a new installation in Edge: the record every installation starts with is no printer of the user's, so the page says that none
// is set up and offers to enter one. A printer with a name of its own shows its card. Without Edge: skipped.
import crypto from 'node:crypto';
import { ok, setFeatures, printersAsBefore } from './helpers.mjs';
import { edgeCookie, edgeOpen, edgeStop } from './edge-cdp.mjs';
import { pageStart } from './product-edge-page.mjs';

const { S, api, start, edge, run, until } = await pageStart('edge-noprinter-');
/** Open the printer page afresh and read it. @returns {Promise<string>} */
async function printerPage() {
  await edgeOpen(edge, `${S.H}/#printer?t=live`, 'document.querySelector("#view .seg") && routerRouteDone === routerRouteSeq');
  await until('document.querySelector("#ams-live-box")');
  return run('document.querySelector("#view").innerText');
}
try {
  await api('POST', 'auth/setup', { name: 'chef', password: crypto.randomBytes(9).toString('hex') });
  await setFeatures(api, { printer_link: true });
  await edgeCookie(edge, api.jar.a.split('; ')[0], S.H);
  await printersAsBefore(S.data);
  const empty = await printerPage();
  ok(empty.includes('Noch kein Drucker eingerichtet.') && !/Es fehl(t|en) noch/.test(empty), `no printer: a clear note (${empty.replace(/\s+/g, ' ').slice(0, 200)})`);
  ok(await run('[...document.querySelectorAll("#view a")].some((a) => a.textContent === "Drucker eintragen")'), 'with the way to enter one');
  const id = (await api('GET', 'printers')).body[0].id;
  await api('PUT', `printers/${id}`, { name: 'Mein Bambu' });
  const named = await printerPage();
  ok(!named.includes('Noch kein Drucker eingerichtet.') && named.includes('Mein Bambu'), `a printer of one's own: its card (${named.replace(/\s+/g, ' ').slice(0, 200)})`);
} finally {
  await edgeStop(start);
  await S.stop();
}
