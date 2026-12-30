// The edit window of a spool (Edge headless, 375 and 1280 px, light and dark): changing only the remainder of a used-up spool brings it
// back, "Verbraucht" with a remainder shows the sentence of the server and keeps the window. With EDGE_SHOTS=<folder> PNGs. Without Edge: SKIPPED.
import crypto from 'node:crypto';
import { eachScreen } from './edge-cdp.mjs';
import { edgeSession, requireEdge } from './edge-page.mjs';
import { ok, startServer, client } from './helpers.mjs';

requireEdge();
const app = await startServer(), call = client(app.H);
await call('POST', 'auth/setup', { name: 'owner', password: crypto.randomUUID() });

/** Open the edit window of a spool. @param {any} page @param {number} id */
async function edit(page, id) {
  await page.open('#stock', 'typeof formEditRecord === "function" && state.spools.length > 0 && document.querySelector("#view > *")');
  await page.inPage(`api("GET", "spools").then((all) => (formEditRecord("spools", all.find((s) => s.id === ${id}), stockRefresh), true))`);
  await page.waitFor('document.querySelector("#modal[open] [name=remaining_g]")');
}
/** Set fields of the window and save. @param {any} page @param {Object<string, string>} values */
const save = (page, values) => page.inPage(`(() => { for (const [k, v] of Object.entries(${JSON.stringify(values)})) document.querySelector('#modal [name=' + k + ']').value = v;
  document.querySelector('#modal button[type=submit]').click(); return true; })()`);
/** One screen: bring a used-up spool back, then try the contradiction. @param {any} page @param {any} screen */
async function screenRun(page, { tag, width }) {
  const { body: { id } } = await call('POST', 'spools', { manufacturer: 'Sunlu', material: 'PLA', color: tag, weight_g: 1000, price: 20 });
  await call('PUT', `spools/${id}`, { status: 'empty' });
  await edit(page, id);
  await save(page, { remaining_g: '300' });
  await page.waitFor('!document.querySelector("#modal[open]")');
  const back = (await call('GET', `spools/${id}`)).body;
  ok(back.status === 'opened' && back.remaining_g === 300 && !back.emptied_at, `${tag}: nur der Rest geändert, Rolle wieder da: ${back.status}, ${back.remaining_g}`);
  await edit(page, id);
  await save(page, { status: 'empty', remaining_g: '120' });
  ok(await page.waitFor('document.querySelector("#toast.show")?.textContent.includes("Eine verbrauchte Rolle hat keinen Rest")'), `${tag}: Satz sichtbar`);
  // the app logs the refusal itself: only other errors count
  await page.inPage('(window.__errors = window.__errors.filter((e) => !e.includes("verbrauchte Rolle")), true)');
  await page.check(tag, 'Rolle bearbeiten mit Ablehnung', width);
  await page.shot(`spool-state-${tag.replaceAll(' ', '-')}`);
  ok(await page.inPage('!!document.querySelector("#modal[open]")') && (await call('GET', `spools/${id}`)).body.remaining_g === 300, `${tag}: Fenster bleibt, nichts gespeichert`);
  await page.inPage('formModal.close()');
}

await edgeSession('edge-spool-state-', app, call, (page, edge) => eachScreen(edge, (screen) => screenRun(page, screen)));
process.exit(process.exitCode || 0);
