// „An Abholung erinnern“ in Edge (headless, DevTools protocol, 127.0.0.1 only): the card on the pages of wishes and projects, „Später erinnern“,
// the number of days, the link to the project; 375 and 1280 px, light and dark. All data made up. EDGE_SHOTS=<folder> writes PNGs.
// Run: node tests/pickup-edge-test.mjs
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { ok, setFeatures, waitUntil } from './helpers.mjs';
import { requireEdge, edgeSession, ownerServer, APP_STARTED } from './edge-page.mjs';
import { eachScreen } from './edge-cdp.mjs';

requireEdge();
const { S, call } = await ownerServer();
let page;

/** Run SQL on the server's database. @param {string} text */
function sql(text) {
  const db = new DatabaseSync(path.join(S.data, 'layerholm.db'));
  try { db.prepare(text).run(); } finally { db.close(); }
}
/** The card of this page holds this many rows. @param {number} n */
const rows = (n) => `document.querySelectorAll('[data-uncollected-later]').length === ${n} && !!document.querySelector('[data-uncollected-days]')`;
/** Click the first element of a selector. @param {string} selector */
const press = (selector) => page.inPage(`document.querySelector('${selector}').click()`);

/** A wish and a project that are due. */
async function sample() {
  await call('POST', 'wishes', { title: 'Vasenhalter mit einem sehr langen Namen für die schmale Ansicht' });
  sql("UPDATE wishes SET status = 'printed', seen = 1, updated_at = '2026-01-01T10:00:00.000Z'");
  await call('POST', 'projects', { name: 'Regal' });
  sql("UPDATE projects SET stage = 'finished', person = 'Kim'");
  sql(`INSERT OR REPLACE INTO settings (key, value) VALUES ('pickup_state', '{"project:1":{"since":"2026-01-02T10:00:00.000Z"}}')`);
}

/** Pictures of both pages on one screen. @param {{ tag: string, width: number }} screen */
async function onScreen({ tag, width }) {
  for (const route of ['wishes', 'projects']) {
    ok(await page.open(`#${route}`, `${APP_STARTED} && ${rows(2)}`), `${tag}: Karte auf ${route}`);
    await page.check(tag, route, width);
    await page.shot(`abholung-${route}-${tag.replace(/ /g, '-')}`);
  }
}

await edgeSession('edge-pickup-', S, call, async (helpers, edge) => {
  page = helpers;
  await setFeatures(call, { pickup_reminder: true, wishes: true, projects: true });
  await sample();
  await eachScreen(edge, onScreen);
  ok(await page.open('#projects', `${APP_STARTED} && ${rows(2)}`), 'Projekte mit Karte');
  await press('.item a[href="#projects?id=1"]');
  ok(await page.waitFor("!!document.querySelector('#modal[open]')?.textContent.includes('Regal')"), 'Antippen öffnet das Projekt');
  ok(await page.open('#wishes', `${APP_STARTED} && ${rows(2)}`), 'Wünsche mit Karte');
  await press('[data-uncollected-later="project:1"]');
  ok(await page.waitFor(rows(1)), '„Später erinnern“: der Punkt ist weg');
  await page.inPage(`(() => { const f = document.querySelector('[data-uncollected-days]'); f.value = '365';
    f.dispatchEvent(new Event('change', { bubbles: true })); })()`);
  ok(await page.waitFor(rows(0)), 'Frist 365 Tage: nichts fällig, das Feld bleibt');
  ok(await waitUntil(async () => (await call('GET', 'pickup')).days === 365, 8000), 'die Frist ist gemerkt');
});
