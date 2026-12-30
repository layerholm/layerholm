// A roll with an unknown rest in Edge (headless, 127.0.0.1 only): the queue card and the project say "Rest unbekannt" instead of "0 g da";
// 375 and 1280 px, light and dark. All data made up. EDGE_SHOTS=<folder> writes PNGs. Run: node tests/unknown-rest-edge-test.mjs
import { ok, setFeatures } from './helpers.mjs';
import { requireEdge, edgeSession, ownerServer, APP_STARTED } from './edge-page.mjs';
import { eachScreen } from './edge-cdp.mjs';
import { testGcode } from './fake-moonraker.mjs';

requireEdge();
const { S, call } = await ownerServer();
let page, project;

/** A card shows the unknown rest and claims neither a shortage nor enough. @param {string} route @param {string} title @param {string} tag @param {number} width */
async function says(route, title, tag, width) {
  const card = `[...document.querySelectorAll('.card')].find((c) => c.textContent.includes('Rest unbekannt'))`;
  ok(await page.open(route, `${APP_STARTED} && !!${card}`), `${tag}: ${title} says the rest is unknown`);
  const text = await page.inPage(`${card}.textContent`);
  ok(text.includes('Wiege die Rolle') && !/fehlt|\b0 g\b|reicht ✓|✓ reicht|alles im Lager/.test(text), `${tag}: ${title} claims nothing else (${text})`);
  await page.check(tag, title, width);
  await page.shot(`rest-${title}-${tag.replace(/ /g, '-')}`);
}

/** Queue and project on one screen. @param {{ tag: string, width: number }} screen */
async function onScreen({ tag, width }) {
  await says('#printer?t=queue', 'Warteschlange', tag, width);
  await says(`#projects?id=${project}`, 'Projekt', tag, width);
}

await edgeSession('edge-unknown-rest-', S, call, async (helpers, edge) => {
  page = helpers;
  await setFeatures(call, { queue: true, projects: true });
  const spool = { manufacturer: 'Acme mit sehr langem Herstellernamen', material: 'PLA', color: 'Rot', color_hex: '#ff0000', weight_g: 1000, status: 'opened' };
  await call('POST', 'spools', spool);
  project = (await call('POST', 'projects', { name: 'Regal' })).id;
  const up = await call('POST', `planned/upload?name=Clip.gcode&project_id=${project}`, testGcode(0.4), 'a', 'application/octet-stream');
  const id = up.ids[0];
  ok(!!id, 'queued');
  await call('PUT', `planned/${id}`, { qty: 2 });
  await eachScreen(edge, onScreen);
});
