// Five small features in Edge (headless, DevTools protocol, 127.0.0.1 only) at 375 and 1280 px, light and dark:
// queue with priority and moving (keyboard, focus), offer with sales channel, scale calculator, wall display, heating warning.
// With FIVE_SHOTS=<folder> the test writes one PNG per case there. Without Edge: the test reports itself as skipped.
// Run: node tests/small5-edge-test.mjs
import crypto from 'node:crypto';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { waitUntil, ok, skip, startServer, client, setFeatures } from './helpers.mjs';
import { EDGE, edgeBegin, edgeCookie, edgeStop, edgeOpen, edgeShot, edgeClean, eachScreen, ERROR_CATCHER, settled } from './edge-cdp.mjs';

if (!EDGE) { skip('Edge nicht gefunden (EDGE_PFAD setzen)'); process.exit(0); }
const SHOTS = process.env.FIVE_SHOTS || '';
const S = await startServer();
const call = client(S.H);
let edge, start, db;
/** Run JavaScript in the open page. @param {string} code @returns {Promise<any>} */
const inPage = (code) => edge.evalInPage(code);
/** Names of the entries in the displayed order. @returns {Promise<string[]>} */
const shownQueue = () => inPage("[...document.querySelectorAll('.q-order')].map((e) => e.getAttribute('aria-label').replace('Reihenfolge von ', ''))");

/** Wait until an expression in the page becomes true. @param {string} ready @returns {Promise<boolean>} */
async function until(ready) {
  return waitUntil(() => inPage(`!!(function () { try { return ${ready}; } catch (e) { return false; } })()`), 10000, 250);
}

/** Queue: choose priority, move with the keyboard, focus stays. @param {string} tag @param {number} width @returns {Promise<void>} */
async function queueScreen(tag, width) {
  db.exec('DELETE FROM planned_prints');
  const add = db.prepare("INSERT INTO planned_prints (name, qty, duration_s, created_at) VALUES (?, 1, 3600, datetime('now'))");
  for (const n of ['Deckel', 'Halter', 'Clip']) add.run(n);
  ok(await edgeOpen(edge, `${S.H}/#queue`, "document.querySelectorAll('.q-order').length === 3"), `${tag}: Warteschlange: drei Einträge mit Reihenfolge-Knöpfen`);
  ok((await shownQueue()).join() === 'Deckel,Halter,Clip', `${tag}: Warteschlange: Reihenfolge wie angelegt`);
  ok(await inPage("document.querySelector('.q-order [data-dir=up]').disabled && !document.querySelector('.q-order [data-dir=down]').disabled"),
    `${tag}: Warteschlange: der erste Eintrag hat keinen Knopf nach oben`);
  await edgeShot(edge, SHOTS, `warteschlange-${tag.replace(/ /g, '-')}`);
  await inPage("document.querySelectorAll('.q-card > .sub-fold:not([open]) > summary').forEach((s) => s.click())"); // the order stands behind the folding bar
  await inPage("document.querySelectorAll('.q-order [data-dir=down]')[0].focus()");
  await edge.dispatch('Input.dispatchKeyEvent', { type: 'keyDown', key: 'Enter', code: 'Enter', windowsVirtualKeyCode: 13, text: '\r' });
  await edge.dispatch('Input.dispatchKeyEvent', { type: 'keyUp', key: 'Enter', code: 'Enter', windowsVirtualKeyCode: 13 });
  await waitUntil(async () => (await shownQueue()).join() === 'Halter,Deckel,Clip');
  await settled(edge);
  ok((await shownQueue()).join() === 'Halter,Deckel,Clip', `${tag}: Warteschlange: Enter auf ↓ schiebt „Deckel“ nach unten (${(await shownQueue()).join()})`);
  const focus = await inPage("document.activeElement && document.activeElement.dataset.qmove && document.activeElement.dataset.dir");
  ok(focus === 'down', `${tag}: Warteschlange: der Fokus bleibt auf dem Knopf nach dem Verschieben (${focus})`);
  await inPage("(() => { const s = document.querySelectorAll('[data-qprio]')[2]; s.value = '2'; s.dispatchEvent(new Event('change', { bubbles: true })); })()");
  await waitUntil(async () => (await shownQueue()).join() === 'Clip,Halter,Deckel');
  await settled(edge);
  ok((await shownQueue()).join() === 'Clip,Halter,Deckel', `${tag}: Warteschlange: „Clip“ eilig steht oben (${(await shownQueue()).join()})`);
  await edgeShot(edge, SHOTS, `warteschlange-eilig-${tag.replace(/ /g, '-')}`);
  await edgeClean(edge, ok, `${tag}: Warteschlange`, width);
}
/**
 * Sales channels: form in the settings, calculation with channel and packaging.
 * @param {string} tag
 * @param {number} width
 * @param {number} id project
 * @returns {Promise<void>}
 */
async function channelScreen(tag, width, id) {
  ok(await edgeOpen(edge, `${S.H}/#settings?g=invoice`, "!!document.querySelector('#chnl-form')"), `${tag}: Einstellungen: Formular „Verkaufskanäle“ da`);
  await inPage("document.querySelector('#chnl-form').parentElement.open = true");
  ok(await inPage("document.querySelector('#chnl-form').offsetHeight > 0"), `${tag}: Einstellungen: Formular „Verkaufskanäle“ lässt sich aufklappen`);
  await inPage("document.querySelector('#chnl-form').scrollIntoView()");
  await edgeShot(edge, SHOTS, `kanaele-einstellungen-${tag.replace(/ /g, '-')}`);
  ok(await edgeOpen(edge, `${S.H}/#projects`, "typeof projectOpenQuote === 'function' && feat('sales_channels') && chnlList().length === 2"), `${tag}: Projekte geladen`);
  await inPage(`projectOpenQuote(${id})`);
  ok(await until("!!document.querySelector('#modal [name=quote_channel]') && /Druckkosten/.test(document.querySelector('#pj-quote-out').textContent)"),
    `${tag}: Kalkulation zeigt das Feld Verkaufskanal`);
  await inPage("(() => { const f = document.querySelector('#modal form');"
    + " f.elements.quote_channel.value = 'Etsy'; f.elements.quote_channel.dispatchEvent(new Event('change', { bubbles: true }));"
    + " f.elements.quote_packaging.value = '3,50'; f.elements.quote_packaging.dispatchEvent(new Event('input', { bubbles: true })); })()");
  const text = await inPage("document.querySelector('#pj-quote-out').textContent");
  ok(/Verpackung/.test(text) && /Gebühren Etsy/.test(text) && /Dir bleibt/.test(text), `${tag}: Kalkulation zeigt Verpackung, Gebühren und „Dir bleibt“`);
  await inPage("document.querySelector('#pj-quote-out').scrollIntoView()");
  await edgeShot(edge, SHOTS, `kanaele-kalkulation-${tag.replace(/ /g, '-')}`);
  await edgeClean(edge, ok, `${tag}: Verkaufskanäle`, width);
}
/**
 * Type into a page field the way a person types.
 * @param {string} name field name
 * @param {string} value
 * @returns {Promise<void>}
 */
async function typeField(name, value) {
  await inPage(`(() => { const e = document.querySelector('[name="${name}"]'); e.value = '${value}'; e.dispatchEvent(new Event('input', { bubbles: true })); })()`);
}
/**
 * Scale calculator: enter dimensions and scale, read the result.
 * @param {string} tag
 * @param {number} width
 * @returns {Promise<void>}
 */
async function scalingScreen(tag, width) {
  ok(await edgeOpen(edge, `${S.H}/#scaling`, "!!document.querySelector('#scaling-axes') && feat('scaling_tool')"), `${tag}: Maßstab: Seite da`);
  await typeField('actual_all', '48');
  await typeField('target_all', '50,5');
  await typeField('actual_z', '20');
  await typeField('target_z', '10');
  await typeField('ratio', '87');
  await typeField('real_mm', '12000');
  const text = await inPage("document.querySelector('#scaling-out-all').innerText"
    + " + '|' + document.querySelector('#scaling-out-z').innerText + '|' + document.querySelector('#scaling-out-ratio').innerText");
  ok(/105,21 %/.test(text) && /50 %/.test(text) && /1,15 %/.test(text) && /137,93 mm/.test(text),
    `${tag}: Maßstab: Prozent für Gesamt, Höhe und 1:87 (${text.replace(/\s+/g, ' ')})`);
  await edgeShot(edge, SHOTS, `massstab-${tag.replace(/ /g, '-')}`);
  await edgeClean(edge, ok, `${tag}: Maßstab`, width);
}
/**
 * Invented printers for the wall display (runs in the page): no connection to real devices, answers only on the page #wall.
 * @returns {void}
 */
function wallFake() {
  if (!location.hash.startsWith('#wall')) return;
  localStorage.setItem('deviceView', innerWidth < 700 ? 'handy' : 'pc');
  const printing = { state: 'RUNNING', state_label: 'Druckt', percent: 42, remaining_min: 85, title: 'Gehäuse Netzteil' };
  const paused = { state: 'PAUSE', state_label: 'Pause', percent: 77, remaining_min: 20, title: 'Vase' };
  const base = { enabled: true, configured: true, status: 'connected' };
  const names = [['Prusa Ecke', true], ['Bambu Regal', true], ['Ender hinten', false], ['Voron Tisch', true]];
  const data = { 'printer/list': names.map(([name, connected], i) => ({ id: i + 1, name, connected })), 'printer/live?id=1': { ...base, print: printing },
    'printer/live?id=2': { ...base, print: paused }, 'printer/live?id=3': { enabled: false }, 'printer/live?id=4': { ...base, print: null } };
  const png = Uint8Array.from(atob('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg=='), (c) => c.charCodeAt(0));
  const real = window.fetch.bind(window);
  /** Answers the invented addresses, everything else goes to the server. @param {string} url @param {RequestInit} opts @returns {Promise<Response>} */
  window.fetch = async function fakeFetch(url, opts) {
    const path = String(url).replace(/^.*\/api\//, '');
    if (data[path]) return new Response(JSON.stringify(data[path]), { headers: { 'Content-Type': 'application/json' } });
    return path.startsWith('printer/snapshot') ? new Response(new Blob([png], { type: 'image/png' })) : real(url, opts);
  };
}
/**
 * Wall display with invented printers: states, remaining time, camera image, nothing to operate.
 * @param {string} tag
 * @param {number} width
 * @returns {Promise<void>}
 */
async function wallScreen(tag, width) {
  ok(await edgeOpen(edge, `${S.H}/#wall`, "document.querySelectorAll('.wall-tile').length === 4"), `${tag}: Wandanzeige: vier Kacheln`);
  const text = await inPage("document.querySelector('#wall-grid').innerText");
  ok(/Druckt/.test(text) && /42\s%/.test(text) && /noch 1\sh\s25\smin/.test(text) && /fertig um \d\d:\d\d/.test(text),
    `${tag}: Wandanzeige: Stand, Prozent, Restzeit und Endzeit (${JSON.stringify(text).slice(0, 300)})`);
  ok(/Pause/.test(text) && /bereit/.test(text) && /nicht verbunden/.test(text), `${tag}: Wandanzeige: Pause, bereit und nicht verbunden`);
  ok(await until("document.querySelectorAll('.wall-cam').length === 2"), `${tag}: Wandanzeige: Kamerabild nur bei laufenden und pausierten Drucken`);
  ok(await inPage("document.querySelectorAll('#wall-grid a, #wall-grid button, #wall-grid input, #wall-grid select').length === 0"),
    `${tag}: Wandanzeige: nichts zum Bedienen in den Kacheln`);
  ok(await inPage("getComputedStyle(document.querySelector('.topbar')).display === 'none' && parseFloat(getComputedStyle(document.querySelector('.wall-state')).fontSize) >= 24"),
    `${tag}: Wandanzeige: ohne Leisten und mit großer Schrift`);
  await edgeShot(edge, SHOTS, `wandanzeige-${tag.replace(/ /g, '-')}`);
  await edgeClean(edge, ok, `${tag}: Wandanzeige`, width);
}
/** Heating warning: form in the settings, save values and read them back via the interface. @param {string} tag @param {number} width @returns {Promise<void>} */
async function heatScreen(tag, width) {
  ok(await edgeOpen(edge, `${S.H}/#settings`, "!!document.querySelector('#heat-form')"), `${tag}: Heiz-Warnung: Formular da`);
  await inPage("document.querySelector('#heat-form').closest('details.set-grp').open = true; document.querySelector('#heat-form').parentElement.open = true");
  await typeField('heat_warn_count', '4');
  await typeField('heat_warn_watts', '2000');
  await inPage("document.querySelector('#heat-form').scrollIntoView(); document.querySelector('#heat-form button[type=submit]').click()");
  const saved = await until("state.settings.heat_warn_count === 4 && state.settings.heat_warn_watts === 2000");
  ok(saved, `${tag}: Heiz-Warnung: Werte gespeichert`);
  ok(await inPage("document.querySelector('#heat-form button').getBoundingClientRect().right <= window.innerWidth"), `${tag}: Heiz-Warnung: Formular passt in die Breite`);
  await edgeShot(edge, SHOTS, `heiz-warnung-${tag.replace(/ /g, '-')}`);
  await edgeClean(edge, ok, `${tag}: Heiz-Warnung`, width);
}
try {
  await call('POST', 'auth/setup', { name: 'chef', password: crypto.randomBytes(9).toString('hex') });
  await setFeatures(call, { queue: true, queue_order: true, printing: true, quotation: true, sales_channels: true, projects: true, invoicing: true,
    wall_display: true, printer_link: true, heat_warning: true });
  await call('PUT', 'settings', { usage_type: 'selling', liability_confirmed: true }); // the hint "Bevor du verkaufst" would cover the page
  await call('PUT', 'settings', { sales_channels: [{ name: 'Etsy', pct: 6.5, fixed: 0.2 }, { name: 'Markt', pct: 0, fixed: 2 }] });
  const project = (await call('POST', 'projects', { name: 'Ring' })).body;
  await call('PUT', `projects/${project.id}`, { name: 'Ring', quote_labor_h: 1, quote_rate: 20 });
  db = new DatabaseSync(path.join(S.data, 'layerholm.db'));
  ({ start, edge } = await edgeBegin('edge-small5-'));
  await edge.dispatch('Page.addScriptToEvaluateOnNewDocument', { source: ERROR_CATCHER });
  await edge.dispatch('Page.addScriptToEvaluateOnNewDocument', { source: `(${wallFake.toString()})()` });
  await edgeCookie(edge, call.jar.a, S.H);
  await eachScreen(edge, async ({ tag, width }) => {
    await queueScreen(tag, width);
    await channelScreen(tag, width, project.id);
    await scalingScreen(tag, width);
    await wallScreen(tag, width);
    await heatScreen(tag, width);
  });
} catch (err) {
  ok(false, `Fehler: ${err.message}`);
} finally {
  if (db) db.close();
  if (edge) edge.closeEdge();
  if (start) await edgeStop(start);
  await S.stop();
}
