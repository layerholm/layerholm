// Looks in headless Edge: the print archive says once that a file is not archived, a free day of the calendar week is one line on a
// phone (and still takes a dragged project), a nozzle group does not repeat its heading,
// the badge for the first empty roll is a spool. With EDGE_SHOTS=<folder> a PNG per state.
import './offline.mjs';
import { ok } from './helpers.mjs';
import { ownerServer, requireEdge, edgeSession, screenSize, shotOf, runParts } from './edge-page.mjs';

requireEdge();
const { S, call } = await ownerServer({ env: { TZ: 'Europe/Berlin' } });
await call('PUT', 'settings', { ui: { usage: 'selling', features: { board: true, calendar: true, projects: true, hotends: true, print_archive: true, badges: true } } });
const spool = await call('POST', 'spools', { manufacturer: 'Sunlu', material: 'PLA', color: 'Schwarz', weight_g: 1000 });
await call('POST', 'prints', { name: 'Vase', items: [{ spool_id: (spool.ids || [spool.id])[0], grams: 12 }] });
/** Day of this week, 0 = Monday. @param {number} n @returns {string} */
function day(n) {
  const d = new Date();
  d.setDate(d.getDate() - ((d.getDay() + 6) % 7) + n);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}
const TODAY = (new Date().getDay() + 6) % 7, BUSY = (TODAY + 1) % 7, FREE = (TODAY + 2) % 7;
const project = await call('POST', 'projects', { name: 'Schilder Verein', due_date: day(BUSY) });
for (const [name, type] of [['Stainless Steel', 'Stainless Steel'], ['Hardened Steel Hotend 0,4 mm', 'Hardened Steel']]) {
  await call('POST', 'hotends', { name, size: 0.4, nozzle_type: type, flow: 'High Flow', status: 'stock' });
}

/** Archive: one line above the list, a sign with words on the card, no line without such a card. @param {any} page */
async function archive(page) {
  await page.open('#archive', "document.querySelector('.arch-card')");
  const seen = await page.inPage(`(() => { const n = document.querySelector('.arch-note'), m = document.querySelector('.arch-card .arch-nofile');
    return { note: n.checkVisibility(), words: n.textContent, mark: m?.getAttribute('aria-label'), card: document.querySelector('.arch-card').innerText }; })()`);
  ok(seen.note && /nicht archiviert/.test(seen.words), 'archive: said once above the list');
  ok(/nicht archiviert/.test(seen.mark) && !/nicht archiviert/.test(seen.card), 'archive: the card shows a sign with words for screen readers only');
  await page.inPage(`(() => { const q = document.querySelector('#arch-q'); q.value = 'zzzz'; q.dispatchEvent(new Event('input', { bubbles: true })); return true; })()`);
  await page.waitFor("!document.querySelector('.arch-card')");
  ok(!await page.inPage("document.querySelector('.arch-note').checkVisibility()"), 'archive: no line when no card carries the sign');
  await shotOf(page.edge, 'archive');
}

/** Week on a phone. @param {any} page */
async function week(page) {
  await page.open('#calendar', "document.querySelector('.calendar-grid')");
  await page.inPage("(document.querySelector('[data-kv=week]').click(), true)");
  await page.waitFor("document.querySelector('.calendar-week')");
  const h = await page.inPage(`[...document.querySelectorAll('.calendar-week .calendar-day')].map((c) => Math.round(c.getBoundingClientRect().height))`);
  ok(h[FREE] <= 56 && h[FREE] >= 44 && h[BUSY] > h[FREE], `calendar: a free day is one line (${h.join(' ')})`);
  ok(await page.inPage(`/Heute/.test(document.querySelector('.calendar-day.today .calendar-num').innerText)`), 'calendar: today says so');
  await shotOf(page.edge, 'calendar-week-375');
  await page.inPage(`(() => { const data = new DataTransfer(); data.setData('text/plain', '${project.id}');
    document.querySelector('[data-kd="${day(FREE)}"]').dispatchEvent(new DragEvent('drop', { dataTransfer: data, bubbles: true, cancelable: true })); return true; })()`);
  ok(await page.waitFor(`document.querySelector('[data-kd="${day(FREE)}"] .calendar-it')`), 'calendar: a project dropped onto a free line moves there');
  ok((await call('GET', `projects/${project.id}`)).due_date === day(FREE), 'calendar: the date is stored');
}

/** A nozzle group says size, material and flow once. @param {any} page */
async function nozzles(page) {
  await page.open('#nozzles', "document.querySelector('#nozzles-list .group')");
  const heads = await page.inPage(`[...document.querySelectorAll('#nozzles-list .group-head')].map((g) => g.querySelector('.sub').textContent)`);
  ok(heads.every((t) => !/Steel/.test(t)) && heads.every((t) => /High Flow/.test(t)), `nozzles: the line leaves out what the heading says (${heads.join(' | ')})`);
  await page.inPage("(nozzlesUi.by = 'printer', nozzlesDraw(), true)");
  const by = await page.inPage(`[...document.querySelectorAll('#nozzles-list .group-head')].map((g) => g.innerText)`);
  if (await page.inPage('nozzlesSeveralPrinters()')) ok(by.every((t) => (t.match(/0,4 mm/g) || []).length === 1), `nozzles by printer: size once (${by.join(' | ')})`);
}

/** The badge for the first empty roll shows a spool: round flange, hub and holes. @param {any} page */
async function badge(page) {
  await page.open('#badges', "document.querySelector('.bd-card')");
  const round = await page.inPage(`(() => { const card = [...document.querySelectorAll('.bd-card')].find((c) => c.innerText.includes('Erste Rolle leer'));
    const all = [...card.querySelectorAll('svg circle')].map((c) => c.r.baseVal.value); return all.length === 2 && all[0] === 9 && !!card.querySelector('svg path'); })()`);
  ok(round, 'badges: an empty spool seen from the front');
}

await edgeSession('edge-optik-', S, call, async (page, edge) => {
  page.edge = edge;
  await screenSize(edge, 375, 800);
  await runParts([() => archive(page), () => week(page), () => nozzles(page), () => badge(page)]);
});
