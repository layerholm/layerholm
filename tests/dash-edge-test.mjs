// At-a-glance dashboard and selectable chart type in the overview, in Edge (headless, DevTools protocol, 127.0.0.1 only) at 375 and 1280 px, light and dark:
// tiles are present, columns (1 on the phone, several on the PC), no overflow, no holes between tiles of different height (also when the window
// changes its width), no errors in the browser, adjusting tiles with arrow keys (focus stays),
// switching the chart type (bar, line, area, pie), value on tap, table as an alternative, the choice persists after reloading.
// With DASH_SHOTS=<folder> the test writes one PNG per case there. Without Edge: reported as skipped.
// Usage: node tests/dash-edge-test.mjs
import crypto from 'node:crypto';
import { ok, startServer, client, setFeatures, waitUntil } from './helpers.mjs';
import { requireEdge, edgeSession, OPEN_ANALYSIS } from './edge-page.mjs';
import { eachScreen } from './edge-cdp.mjs';

requireEdge();
const SHOTS = process.env.DASH_SHOTS || '';
const S = await startServer();
const call = client(S.H);
let inPage, open, shot, check, waitFor;
/** Open the dashboard: tiles and columns. @param {string} tag @param {number} width @returns {Promise<void>} */
async function dashboardShown(tag, width) {
  await call('PUT', 'glance/layout', { order: (await call('GET', 'glance')).body.available, hidden: [] });
  ok(await open(`${S.H}/#glance`, "document.querySelectorAll('.glance-tile').length >= 8"), `${tag}: Dashboard: Kacheln stehen`);
  const cols = await inPage("getComputedStyle(document.querySelector('.glance-grid')).gridTemplateColumns.split(' ').length");
  ok(width < 700 ? cols === 1 : cols >= 2, `${tag}: Dashboard: ${cols} Spalte(n) (Handy 1, PC mehrere)`);
  await check(tag, 'Dashboard', width);
  await shot(`dashboard-${tag.replace(/ /g, '-')}`);
}
/** Space between each tile and the one above it in its column, and how much the columns differ in length at most. */
const PACKED = `(() => { const cols = new Map(); let tallest = 0;
  for (const t of document.querySelectorAll('.glance-tile')) { const r = t.getBoundingClientRect(), k = Math.round(r.left); tallest = Math.max(tallest, r.height);
    cols.set(k, [...(cols.get(k) || []), r]); }
  const gaps = [], ends = [];
  for (const list of cols.values()) { list.sort((a, b) => a.top - b.top); list.forEach((r, i) => { if (i) gaps.push(Math.round(r.top - list[i - 1].bottom)); });
    ends.push(list.at(-1).bottom); }
  return { cols: cols.size, gaps, uneven: Math.max(...ends) - Math.min(...ends), tallest }; })()`;
/**
 * Every gap is the usual space (owner 26.12.2026: a long tile left holes beside it), also after a tile grew and in a window of another width.
 * @param {any} edge
 * @param {string} tag
 * @param {number} width
 * @returns {Promise<void>}
 */
async function dashboardPacked(edge, tag, width) {
  /** No hole and no overlap: all spaces are about 10 px. @param {{ gaps: number[], uneven: number, tallest: number }} p */
  const tight = (p) => p.gaps.length > 0 && p.gaps.every((g) => g >= 9 && g <= 11);
  const before = await inPage(PACKED);
  ok(tight(before), `${tag}: Dashboard: keine Lücken zwischen den Kacheln (${before.gaps})`);
  await inPage(`(() => { const el = document.createElement('div'); el.id = 'grown'; el.style.height = '420px';
    document.querySelector('.glance-tile').append(el); })()`);
  await waitUntil(async () => { const p = await inPage(PACKED); return p.tallest > 420 && tight(p); });
  const after = await inPage(PACKED);
  ok(after.tallest > 420 && tight(after) && (width < 700 ? after.cols === 1 : after.cols >= 2 && after.uneven <= after.tallest),
    `${tag}: Dashboard: eine Kachel wird länger, die anderen rücken nach (${after.cols} Spalten, höchste ${Math.round(after.tallest)} px, `
      + `Abstände ${after.gaps}, unten ${Math.round(after.uneven)} px)`);
  await shot(`dashboard-lang-${tag.replace(/ /g, '-')}`);
  await inPage("document.querySelector('#grown').remove()");
  if (width < 700) return;
  for (const [size, cols] of [[900, 2], [600, 1], [width, after.cols]]) {
    await edge.dispatch('Emulation.setDeviceMetricsOverride', { width: size, height: 900, deviceScaleFactor: 1, mobile: false });
    await waitUntil(async () => { const p = await inPage(PACKED); return p.cols === cols && tight(p); });
    const now = await inPage(PACKED);
    ok(now.cols === cols && tight(now), `${tag}: Dashboard: Fenster auf ${size} px: ${now.cols} Spalte(n), Abstände ${now.gaps}`);
  }
}
/** Adjust tiles: arrow down, focus, saving. @param {string} tag @param {number} width @returns {Promise<void>} */
async function dashboardEdit(tag, width) {
  await inPage("document.querySelector('#glance-edit').click()");
  await waitFor("document.querySelectorAll('.glance-edit-row').length >= 8");
  const rows = await inPage("document.querySelectorAll('.glance-edit-row').length");
  ok(rows >= 8, `${tag}: Anpassen: ${rows} Kacheln in der Liste`);
  const first = await inPage("document.querySelector('.glance-edit-row').dataset.tile");
  await inPage(`document.querySelector('[data-glance-move="${first}"][data-dir="1"]').click()`);
  // saving and redrawing takes as long as it takes (a loaded machine needs more than a second): wait for the focus itself
  await waitFor(`document.activeElement && document.activeElement.dataset.glanceMove === '${first}'`);
  const focused = await inPage("document.activeElement && document.activeElement.dataset.glanceMove + ':' + document.activeElement.dataset.dir");
  ok(focused === `${first}:1`, `${tag}: Anpassen: Fokus bleibt auf dem Pfeil nach dem Verschieben (${focused})`);
  const order = (await call('GET', 'glance')).body.layout.order;
  ok(order[1] === first && order[0] !== first, `${tag}: Anpassen: Reihenfolge ist gespeichert (${first} jetzt an 2. Stelle)`);
  await check(tag, 'Dashboard anpassen', width);
  await shot(`dashboard-anpassen-${tag.replace(/ /g, '-')}`);
  await inPage("document.querySelector('#glance-done').click()");
  await waitFor("!!document.querySelector('.glance-tile')");
  ok(await inPage("document.querySelector('.glance-tile').dataset.tile") === order[0], `${tag}: Dashboard zeigt die gespeicherte Reihenfolge`);
}
/** Choose a chart type and check it. @param {string} tag @param {number} width @param {string} chart @param {string} kind @returns {Promise<void>} */
async function pickKind(tag, width, chart, kind) {
  const box = `[data-chart="${chart}"]`;
  await inPage(`document.querySelector('${box} [data-ch-kind="${kind}"]').click()`);
  const probe = { line: '.ch-line', area: '.ch-area', pie: '.ch-slice', bar: '.ch-bar' }[kind];
  await waitFor(`!!document.querySelector('${box} ${probe}') && document.querySelector('${box} [data-ch-kind="${kind}"]').getAttribute('aria-pressed') === 'true'`);
  ok(await inPage(`!!document.querySelector('${box} ${probe}')`), `${tag}: Diagramm ${chart} als ${kind}: gezeichnet`);
  ok(await inPage(`document.querySelector('${box} [data-ch-kind="${kind}"]').getAttribute('aria-pressed') === 'true'`), `${tag}: ${kind}: Knopf ist gewählt`);
  await waitUntil(async () => (await call('GET', 'comfort/charttypes')).body.types[chart] === kind);
  ok((await call('GET', 'comfort/charttypes')).body.types[chart] === kind, `${tag}: ${kind}: Wahl ist gespeichert`);
  if (kind === 'bar') return;
  await inPage(`document.querySelector('${box} .ch-mark').dispatchEvent(new MouseEvent('click', { bubbles: true }))`);
  const readout = await inPage(`document.querySelector('${box} .ch-readout').innerText`);
  ok(/\S/.test(readout), `${tag}: ${kind}: Wert beim Antippen („${readout.slice(0, 40)}“)`);
  await check(tag, `Übersicht ${kind}`, width);
  await shot(`auswertung-${kind}-${tag.replace(/ /g, '-')}`);
}
/** Overview: switch the chart type and remember it. @param {string} tag @param {number} width @returns {Promise<void>} */
async function analysis(tag, width) {
  await inPage(OPEN_ANALYSIS);
  ok(await open(`${S.H}/#analysis`, "document.querySelectorAll('.ch').length >= 3"), `${tag}: Übersicht: Diagramme stehen`);
  await check(tag, 'Übersicht', width);
  await shot(`auswertung-balken-${tag.replace(/ /g, '-')}`);
  for (const kind of ['line', 'area', 'pie', 'bar']) await pickKind(tag, width, kind === 'pie' ? 'spend_category' : 'spend_period', kind);
  await call('PUT', 'comfort/charttypes', { chart: 'spend_period', type: 'area' });
  ok(await open(`${S.H}/#analysis`, "document.querySelector('[data-chart=\"spend_period\"] .ch-area')"), `${tag}: Wahl „Fläche“ bleibt nach dem Neuladen`);
  const alt = "[data-chart=\"spend_period\"]";
  ok(await inPage("!!document.querySelector('" + alt + " details.ch-table tr:nth-child(2)') && document.querySelector('" + alt + " svg').getAttribute('role') === 'img'"),
    `${tag}: Tabelle und aria-Text als Alternative`);
  await call('PUT', 'comfort/charttypes', { chart: 'spend_period', type: '' });
}
try {
  await call('POST', 'auth/setup', { name: 'chef', password: crypto.randomBytes(9).toString('hex') });
  await setFeatures(call, { printing: true, shopping: true, maintenance: true, wishes: true, delivery_date: true, queue: true, what_costs: true, overview: true,
    evaluation: true });
  const spools = [['Sunlu', 'PLA', 'Rot', 20, '2026-06-03'], ['Sunlu', 'PETG', 'Blau', 24, '2026-08-11'], ['Prusament', 'PLA', 'Orange', 30, '2026-09-20'],
    ['eSun', 'ABS', 'Schwarz', 18, '2026-10-02'], ['Sunlu', 'PLA', 'Weiß', 16, '2026-11-14'], ['Polymaker', 'PETG', 'Grau', 29, '2026-12-01']];
  const made = [];
  for (const [manufacturer, material, color, price, purchase_date] of spools) {
    made.push((await call('POST', 'spools', { manufacturer, material, color, weight_g: 1000, price, purchase_date, status: 'new' })).body);
  }
  await call('POST', 'spools', { manufacturer: 'Sunlu', material: 'PLA', color: 'Fast leer', weight_g: 1000, status: 'opened', remaining_g: 35, price: 15 });
  for (const [i, sp] of made.slice(0, 4).entries()) {
    await call('POST', 'prints', { name: `Teil ${i + 1}`, date: `2026-1${i % 3}-0${i + 2}`, duration_s: 3600 * (i + 1), items: [{ spool_id: sp.id, grams: 80 + i * 40 }] });
  }
  await call('POST', 'expenses', { date: '2026-10-05', category: 'Zubehör', description: 'Düsen', price: 12 });
  await call('POST', 'expenses', { date: '2026-11-05', category: 'Werkzeug', description: 'Spachtel', price: 9 });
  await edgeSession('edge-dash-', S, call, async (page, edge) => {
    ({ inPage, open, shot, check, waitFor } = page);
    await eachScreen(edge, async ({ tag, width }) => {
      await dashboardShown(tag, width);
      await dashboardPacked(edge, tag, width);
      await dashboardEdit(tag, width);
      await analysis(tag, width);
    });
  });
} catch (err) {
  ok(false, `Fehler: ${err.message}`);
  await S.stop();
}
