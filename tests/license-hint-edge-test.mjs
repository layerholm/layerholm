// „Lizenz-Hinweis“ in Edge (headless, DevTools protocol, 127.0.0.1 only): the card in the project window, the print window and the booking window of a
// product; 375 and 1280 px, light and dark. All data made up. EDGE_SHOTS=<folder> writes PNGs.
// Run: node tests/license-hint-edge-test.mjs
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { ok, setFeatures } from './helpers.mjs';
import { requireEdge, edgeSession, ownerServer, APP_STARTED } from './edge-page.mjs';
import { eachScreen } from './edge-cdp.mjs';

requireEdge();
const { S, call } = await ownerServer();
let page;
const CARD = "!!document.querySelector('#modal[open] [data-license-box] [role=note]')?.textContent.includes('keine Rechtsberatung')";

/** Model with a license, a sold print in a project of a sale, and a product. */
async function sample() {
  await call('POST', 'projects', { name: 'Regal' });
  await call('POST', 'products', { name: 'Haken', variants: [{ name: '' }] });
  const db = new DatabaseSync(path.join(S.data, 'layerholm.db'));
  try {
    db.exec(`INSERT INTO models (id, name, file, license, designer) VALUES (1, 'Vase mit einem sehr langen Namen', 'vase.3mf', 'CC BY-NC-SA 4.0', 'Alex');
      INSERT INTO prints (id, name, date, file_name, project_id, sale) VALUES (1, 'Vase', '2026-12-01', 'vase.gcode.3mf', 1, 1);
      UPDATE products SET model_id = 1`);
  } finally { db.close(); }
}

/** The project window on one screen. @param {{ tag: string, width: number }} screen */
async function onScreen({ tag, width }) {
  ok(await page.open('#projects?id=1', `${APP_STARTED} && ${CARD}`), `${tag}: Hinweis im Projekt`);
  await page.inPage("document.querySelector('#modal [data-license-box]').scrollIntoView({ block: 'center' })");
  await page.check(tag, 'projects', width);
  await page.shot(`lizenz-projekt-${tag.replace(/ /g, '-')}`);
}

await edgeSession('edge-license-', S, call, async (helpers, edge) => {
  page = helpers;
  await setFeatures(call, { license_hint: true, library: true, projects: true, product_stock: true });
  await call('PUT', 'settings', { usage_type: 'selling', liability_confirmed: true });
  await sample();
  await eachScreen(edge, onScreen);
  ok(await page.open('#printer?t=history', `${APP_STARTED} && !!document.querySelector('[data-pid]')`), 'Verlauf');
  await page.inPage("document.querySelector('[data-pid]').click()");
  ok(await page.waitFor(CARD), 'Hinweis im Druck mit Zweck Verkauf');
  await page.shot('license-print');
  ok(await page.open('#products', `${APP_STARTED} && !document.querySelector('#modal[open]')`), 'Produktbestand, ohne offenes Fenster');
  await page.inPage("api('GET', 'products').then((d) => { const p = (d.products || d.items || d)[0]; proddBookDialog(p, p.variants[0].id); return 1; })");
  ok(await page.waitFor(CARD), 'Hinweis beim Buchen im Produktbestand');
  await page.shot('license-booking');
});
