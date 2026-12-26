// Long paths, addresses and names without a space must wrap: every page of the app in Edge (headless, 127.0.0.1 only) at 375 and 1280 px with long
// values in the data folder path, a linked library folder, spools, places, printers, shop links, webhooks and more. No page may get wider than the
// screen. Without Edge: SKIPPED.
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { ok, startServer, client, setFeatures, tempDir } from './helpers.mjs';
import { requireEdge, edgeSession } from './edge-page.mjs';
import { allRoutes, overflowOn } from './edge-cdp.mjs';
import { FEATURES } from '../layerholm/lib/core/features.js';

requireEdge();
const WORD = 'Donaudampfschifffahrtsgesellschaftskapitaensmuetzenhalterung';
const LONG = `${WORD}_${WORD}`;
const URL_LONG = `http://127.0.0.1:9/${LONG}/${LONG}?q=${LONG}`;
const root = tempDir('lh-long-');
const data = path.join(root, `ordner-${WORD}`);
const linked = path.join(root, `verknuepft-${WORD}`);
fs.mkdirSync(data);
fs.mkdirSync(linked);
fs.writeFileSync(path.join(linked, `${WORD}.stl`), 'solid x\nendsolid x\n');
const S = await startServer({ data });
const call = client(S.H);
/** Create a record and report a refused one. @param {string} route @param {object} body @returns {Promise<any>} */
async function seed(route, body) {
  const r = await call('POST', route, body);
  ok(r.status < 300, `angelegt: ${route} ${r.status < 300 ? '' : JSON.stringify(r.body).slice(0, 200)}`);
  return r.body;
}

/** Records with long values in every area that shows them. @returns {Promise<void>} */
async function fill() {
  const spool = await seed('spools', { manufacturer: LONG, material: 'PLA', color: LONG, weight_g: 1000, price: 20, shop: LONG, location: LONG, notes: LONG, lot: LONG });
  await call('PUT', `spools/${spool.id}`, { status: 'opened', remaining_g: 40 });
  const printer = await seed('printers', { name: LONG, model: LONG });
  await seed('locations', { name: LONG });
  await seed('ams_units', { name: LONG, slots: 4, printer_id: printer.id });
  await seed('shopping', { kind: 'spool', manufacturer: LONG, material: 'PLA', color: LONG, url: URL_LONG, qty: 1, notes: LONG });
  await seed('expenses', { date: '2026-12-01', category: LONG, description: LONG, price: 5, shop: LONG, notes: LONG });
  await seed('hotends', { name: LONG, manufacturer: LONG, size: 0.4, location: LONG });
  await seed('plates', { name: LONG, printer_id: printer.id });
  await seed('customers', { name: LONG, email: `${WORD}@example.org`, address: LONG });
  await seed('projects', { name: LONG, notes: LONG });
  await seed('emptyspools', { manufacturer: LONG, name: LONG, size_g: 1000, count: 2 });
  await seed('library/sources', { path: linked, folder: LONG });
  await seed('interface/hooks', { name: LONG, url: URL_LONG, events: ['print'] });
  await seed('interface/keys', { name: LONG, rights: 'read' });
  // a sliced file in the print share, as recording and the cost calculator list it: its name has no space
  fs.mkdirSync(path.join(data, 'printfiles', 'Drucke'), { recursive: true });
  fs.writeFileSync(path.join(data, 'printfiles', 'Drucke', `${WORD}.gcode`), '; filament used [g] = 1.5\nG1 X1\n');
  await seed('prints', { name: LONG, date: '2026-12-01', duration_s: 60, items: [{ spool_id: spool.id, grams: 1 }] });
  await seed('wishes', { title: LONG, notes: LONG });
  await call('PUT', 'notify/config', { channel: 'ntfy', ntfy_server: URL_LONG, ntfy_topic: 'layerholm-test', app_url: URL_LONG });
}

/** Unfold everything that hides text, then measure. @param {any} edge @param {number} width @returns {Promise<string>} */
async function overflowUnfolded(edge, width) {
  await edge.evalInPage("document.querySelectorAll('details').forEach((d) => { d.open = true; })");
  return overflowOn(edge, width);
}

/**
 * Open every page at one width and collect those wider than the screen.
 * @param {any} page
 * @param {any} edge
 * @param {string[]} routes
 * @param {number} width
 * @returns {Promise<void>}
 */
async function sweep(page, edge, routes, width) {
  await edge.dispatch('Emulation.setDeviceMetricsOverride', { width, height: 900, deviceScaleFactor: 1, mobile: width < 700 });
  const bad = [];
  for (const route of routes) {
    await page.open(`#${route}`, "document.readyState === 'complete' && !!document.querySelector('#view')?.children.length");
    await page.waitFor("!document.querySelector('.loading, .spinner')");
    if (/^(library|ams|analysis)$/.test(route)) await page.shot(`long-${route}-${width}`);
    const wide = await overflowUnfolded(edge, width);
    if (wide) bad.push(`#${route}: ${wide}`);
  }
  await page.open('#stock', "!!document.querySelector('.group-head .sub')");
  const cut = await edge.evalInPage("[...document.querySelectorAll('.group-head .sub')].filter((e) => e.scrollWidth > e.clientWidth).length");
  ok(cut === 0, `${width} px: Lagerort unter der Sorte steht ganz da, nichts abgeschnitten (${cut})`);
  ok(!bad.length, `${width} px: ${routes.length} Seiten mit langen Werten ohne Überlauf${bad.length ? `\n  ${bad.join('\n  ')}` : ''}`);
}

try {
  await call('POST', 'auth/setup', { name: 'inhaber', password: crypto.randomBytes(9).toString('hex') });
  await setFeatures(call, Object.fromEntries(FEATURES.map((f) => [f.key, true])));
  await fill();
  const settingsGroups = ['account', 'look', 'printers', 'power', 'stock', 'purchase', 'costs', 'notify', 'ai', 'backup', 'libset', 'interface', 'features'];
  const routes = ['', ...allRoutes(), ...settingsGroups.map((g) => `settings?g=${g}`), 'library?f=all', 'printer?t=record', 'printer?t=queue'];
  await edgeSession('edge-long-', S, call, async (page, edge) => {
    for (const width of [375, 1280]) await sweep(page, edge, routes, width);
  });
} catch (err) {
  ok(false, `Fehler: ${err.stack || err.message}`);
  await S.stop();
} finally {
  fs.rmSync(root, { recursive: true, force: true, maxRetries: 20, retryDelay: 250 });
}
