// Small drawings, month review cards and badges in Edge (headless, DevTools protocol, 127.0.0.1 only) at 375 and 1280 px, light and dark.
// Looks at: no browser errors, no overflow, drawings respect "reduce motion", PNG of every card can be made, badge notice after a new badge.
// With FUN_SHOTS=<folder> the test writes a PNG per case there. Without Edge: skipped.
// Usage: node tests/fun-edge-test.mjs
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { ok, skip, startServer, client, waitUntil } from './helpers.mjs';
import { EDGE, edgeBegin, edgeCookie, edgeStop, eachScreen, ERROR_CATCHER, overflowOn, settled } from './edge-cdp.mjs';

if (!EDGE) { skip('Edge nicht gefunden (EDGE_PFAD setzen)'); process.exit(0); }

const SHOTS = process.env.FUN_SHOTS || '';
const s = await startServer({ port: Number(process.env.FUN_PORT) || undefined });
const call = client(s.H);
let edge, start;
/** JavaScript in the page. @param {string} code @returns {Promise<any>} */
const inPage = (code) => edge.evalInPage(code);
/** Is the expression true in the page? Errors count as false. @param {string} expr @returns {Promise<boolean>} */
const holds = (expr) => inPage(`(() => { try { return !!(${expr}); } catch { return false; } })()`);
/** Open a page, wait until an expression holds and the page is quiet. @param {string} url @param {string} ready @returns {Promise<boolean>} */
async function open(url, ready) {
  await edge.dispatch('Page.navigate', { url: 'about:blank' });
  await edge.dispatch('Page.navigate', { url });
  await waitUntil(() => holds(ready), 30000);
  await settled(edge);
  return holds(ready);
}
/** Wait until an expression holds in the page. @param {string} expr @returns {Promise<boolean>} */
const until = (expr) => waitUntil(() => holds(expr), 30000);
/** Write a picture of the visible page into FUN_SHOTS (when set). @param {string} name file name without ending @returns {Promise<void>} */
async function shot(name) {
  if (!SHOTS) return;
  const png = await edge.dispatch('Page.captureScreenshot', { format: 'png' });
  fs.mkdirSync(SHOTS, { recursive: true });
  fs.writeFileSync(path.join(SHOTS, name + '.png'), Buffer.from(png.data, 'base64'));
}
/** Checks every page shares: no errors, no overflow. @param {string} tag @param {string} what @param {number} width @returns {Promise<void>} */
async function clean(tag, what, width) {
  const errs = JSON.parse(await inPage('JSON.stringify(window.__errors || ["catcher missing"])')), over = await overflowOn(edge, width);
  ok(!errs.length, `${tag}: ${what}: no browser errors${errs.length ? ` (${errs.slice(0, 2).join(' | ').slice(0, 300)})` : ''}`);
  ok(!over, `${tag}: ${what}: no overflow against ${width} px${over ? ` (${over})` : ''}`);
}
/** Dialog with the drawing: weighing and drying. @param {string} tag @param {number} width @param {number} spoolId @returns {Promise<void>} */
async function drawings(tag, width, spoolId) {
  await open(`${s.H}/#stock`, 'document.readyState === "complete" && typeof dryingShowLog === "function"');
  await inPage(`dryingShowLog({ id: ${spoolId}, manufacturer: 'M', material: 'PETG', color: 'Blau' })`);
  await until('document.querySelector("#modal svg.il-dry")');
  await settled(edge);
  ok(await inPage('!!document.querySelector("#modal svg.il-dry[aria-hidden=true]")'), `${tag}: drying dialog shows the drawing`);
  await clean(tag, 'drying dialog', width);
  await shot(`dry-${tag.replace(/ /g, '-')}`);
  await inPage('formModal.close()');
  const spool = `{ id: ${spoolId}, manufacturer: 'M', material: 'PETG', color: 'Blau' }`;
  await inPage(`formOpenModal({ title: 'Mit Waage wiegen', body: scaleRemainingHtml(${spool}, 'Waage 1'),
    submitLabel: 'Als Rest speichern', cancelLabel: 'Abbrechen', onSubmit: () => {} })`);
  await until('document.querySelector("#modal svg.il-weigh")');
  await settled(edge);
  ok(await inPage('!!document.querySelector("#modal svg.il-weigh[aria-hidden=true]")'), `${tag}: weighing dialog shows the drawing`);
  await clean(tag, 'weighing dialog', width);
  await shot(`weigh-${tag.replace(/ /g, '-')}`);
  await inPage('formModal.close()');
}
/** Month review page: cards drawn, PNG possible, text of the cards free of print names. @param {string} tag @param {number} width @returns {Promise<void>} */
async function monthReview(tag, width) {
  ok(await open(`${s.H}/#monthreview`, 'document.querySelectorAll("[data-mropen]").length >= 5'), `${tag}: month review shows cards`);
  await clean(tag, 'month review', width);
  const urls = JSON.parse(await inPage(`JSON.stringify([...document.querySelectorAll("[data-mropen]")].map((tile) => {
    tile.click(); const n = document.querySelector("#modal canvas[data-mrc]").toDataURL("image/png").length; formModal.close(); return n; }))`));
  ok(urls.length >= 5 && urls.every((n) => n > 3000), `${tag}: every card makes a PNG (${urls.join(',')})`);
  ok(!/Geheim/.test(await inPage('document.body.innerText')), `${tag}: no print name on the page`);
  await shot(`month-${tag.replace(/ /g, '-')}`);
}
/** Badge page. @param {string} tag @param {number} width @returns {Promise<void>} */
async function badgesPage(tag, width) {
  ok(await open(`${s.H}/#badges`, 'document.querySelectorAll(".bd-card").length === 11'), `${tag}: badge page shows 11 badges`);
  await clean(tag, 'badges', width);
  await shot(`badges-${tag.replace(/ /g, '-')}`);
}
try {
  const PW = crypto.randomBytes(9).toString('hex');
  await call('POST', 'auth/setup', { name: 'chef', password: PW });
  const sp = (await call('POST', 'spools', { manufacturer: 'M', material: 'PETG', color: 'Blau', color_hex: '#2255cc', weight_g: 1000, price: 20,
    status: 'opened', remaining_g: 900 })).body;
  for (let i = 0; i < 6; i++) {
    await call('POST', 'prints', { name: `Geheim ${i}`, date: `2026-11-0${i + 1}`, duration_s: 3600 * (i + 1), items: [{ spool_id: sp.id, grams: 60 + i * 20 }] });
  }
  await call('POST', 'prints', { name: 'Geheim Fehl', date: '2026-11-09', duration_s: 1200, success: false });
  ({ start, edge } = await edgeBegin('edge-fun-'));
  await edge.dispatch('Page.addScriptToEvaluateOnNewDocument', { source: ERROR_CATCHER });
  await edgeCookie(edge, call.jar.a, s.H);
  await eachScreen(edge, async ({ tag, width }) => {
    await drawings(tag, width, sp.id);
    await monthReview(tag, width);
    await badgesPage(tag, width);
  });
  // motion only without "reduce motion"
  await edge.dispatch('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-reduced-motion', value: 'reduce' }] });
  await open(`${s.H}/#stock`, 'typeof dryingShowLog === "function"');
  /** Names of the running animations in the drawing of the open dialog. @returns {Promise<string[]>} */
  const animations = async () => JSON.parse(await inPage(`JSON.stringify([...document.querySelectorAll('#modal svg.il, #modal svg.il *')]
    .map((e) => getComputedStyle(e).animationName).filter((n) => n !== 'none'))`));
  /** Open the weighing or drying dialog and wait for its drawing. @param {'dry'|'weigh'} kind @returns {Promise<void>} */
  const openDrawing = async (kind) => {
    const spool = `{ id: ${sp.id}, manufacturer: 'M', material: 'PETG', color: 'Blau' }`;
    await inPage(kind === 'dry' ? `dryingShowLog(${spool})` : `formOpenModal({ title: 'Wiegen', body: scaleRemainingHtml(${spool}, 'W'), onSubmit: () => {} })`);
    await until(`document.querySelector("#modal svg.il-${kind}")`);
  };
  for (const kind of /** @type {const} */ (['weigh', 'dry'])) {
    await openDrawing(kind);
    const still = await animations();
    ok(!still.length, `reduce motion: ${kind} drawing stands still (${still})`);
    await inPage('formModal.close()');
  }
  await openDrawing('dry');
  // the print animations of AMS and printer deliberately keep running with reduced motion (owner 30.11.), and a colour dot keeps its size in running text
  const probe = JSON.parse(await inPage(`(() => {
    const d = document.createElement('div');
    d.innerHTML = '<svg><path class="lv-flow run"/><g class="lv-spool spin"/><path class="lv-heat"/><g class="pr-headwrap move"/></svg><p>text <span class="dot"></span> text</p>';
    document.body.appendChild(d);
    const names = [...d.querySelectorAll('.lv-flow, .lv-spool, .lv-heat, .pr-headwrap')].map((e) => getComputedStyle(e).animationName);
    const box = d.querySelector('.dot').getBoundingClientRect();
    d.remove();
    return JSON.stringify({ names, width: box.width, height: box.height });
  })()`));
  ok(probe.names.length === 4 && probe.names.every((n) => n !== 'none'), `reduce motion: print animations keep running (${probe.names})`);
  ok(probe.width >= 10 && probe.height >= 10, `a colour dot inside text has its size (${probe.width}x${probe.height})`);
  await edge.dispatch('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-reduced-motion', value: 'no-preference' }] });
  await until('getComputedStyle(document.querySelector("#modal .il-heat")).animationName !== "none"');
  const moving = await animations();
  ok(moving.length > 0, `no preference: drying drawing moves (${moving})`);
  await inPage('formModal.close()');
  await openDrawing('weigh');
  const weighing = await animations();
  ok(weighing.length > 0, `no preference: weighing drawing moves (${weighing})`);
  // switched off: no drawing in the dialog
  await call('PUT', 'settings', { ui: { features: { illustrations: false } } });
  await open(`${s.H}/#stock`, 'typeof dryingShowLog === "function"');
  await inPage(`dryingShowLog({ id: ${sp.id}, manufacturer: 'M', material: 'PETG', color: 'Blau' })`);
  await until('document.querySelector("#modal[open]")');
  await settled(edge); // the dialog is open and complete, so a drawing would be there
  ok(!(await inPage('!!document.querySelector("#modal svg.il")')), 'switched off: no drawing in the dialog');
  // badge notice: the first load stays silent, a new badge shows a notice
  await open(`${s.H}/#glance`, 'document.readyState === "complete"'); // the badge check of the start has run when the page is quiet
  for (let i = 0; i < 5; i++) await call('POST', 'prints', { name: `Neu ${i}`, date: '2026-12-01', duration_s: 600, items: [] });
  await open(`${s.H}/#glance`, 'document.readyState === "complete"');
  await until('/Neues Abzeichen/.test(document.querySelector("#toast").textContent)');
  const notice = await inPage('document.querySelector("#toast").textContent');
  ok(/Neues Abzeichen: 10 Drucke/.test(notice), `badge notice after the 10th print (${notice})`);
} catch (e) {
  ok(false, `Abort: ${e.stack}`);
} finally {
  if (edge) edge.closeEdge();
  if (start) await edgeStop(start);
  await s.stop();
}
