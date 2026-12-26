// A double tap on a button that creates, counts, books or sends something acts once. Each button of the table is tapped twice in
// headless Edge, 150 ms apart, while the page holds every changing request for 700 ms; no request may leave the page twice. Where
// the table names a count, the server must show one effect. Buttons that send something outward (fake) get their answer from the
// page, so nothing leaves this PC.
import { ok, client, startServer, waitUntil } from './helpers.mjs';
import { edgeSession, requireEdge } from './edge-page.mjs';

requireEdge();
const env = process.env.LAYERHOLM_PYTHON ? { LAYERHOLM_PYTHON: process.env.LAYERHOLM_PYTHON } : {};
const app = await startServer({ env });
const call = client(app.H, { strictMode: true });
await call('POST', 'auth/setup', { name: 'admin', password: 'long-test-pass-123' });
const FEATURES = ['wishes', 'queue', 'small_parts', 'spare_parts', 'api_keys', 'shipments', 'projects', 'library'];
await call('PUT', 'settings', { ui: { features: Object.fromEntries(FEATURES.map((f) => [f, true])) } });

await call('PUT', 'ai/settings', { ai_provider: 'off' });

const SETTLE_MS = 2500;
/** A shop mail with two lines that the parser knows. @param {string} number order number @returns {string} */
const shopMail = (number) => `Von: PrintStore24 <shop@printstore24.example>
Betreff: Bestellung #${number} bestätigt
Datum: 3.10.2026, 18:02:11

Bestellübersicht

  Bambu Lab PLA Basic Filament 1KG × 2 Jade White
\t€39,98

  Hartmetall-Duese 0,4 mm × 2
\t€25,80

Zwischensumme
€65,78
Versand
€3,95
Gesamt
€69,73 EUR
`;
/** Rows of a list the server returns. @param {string} route @returns {Promise<any[]>} */
const rows = async (route) => { const r = await call('GET', route); return Array.isArray(r) ? r : r.items || []; };
/** Number of rows. @param {string} route @returns {() => Promise<number>} */
const count = (route) => async () => (await rows(route)).length;
/** Entries of the shopping list. */
const shopping = count('shopping');
/** Empty the shopping list, so that an entry of an earlier button hides nothing. */
const emptyShopping = async () => { for (const item of await rows('shopping')) await call('DELETE', `shopping/${item.id}`); };
/** Stock of one small part. @param {number} id @returns {() => Promise<number>} */
const partStock = (id) => async () => Number((await rows('parts')).find((p) => p.id === id)?.stock);

const printer = await call('POST', 'printers', { name: 'Werkbank' });
const low = await call('POST', 'parts', { name: 'Magnet 6x3', stock: 0, min: 5 });
const stocked = await call('POST', 'parts', { name: 'Schraube M3', stock: 50 });
await call('POST', 'maintenance', { printer_id: printer.id, title: 'Filter tauschen', every_days: 30, part_id: low.id, part_qty: 1 });
await call('POST', 'spools', { manufacturer: 'Bambu Lab', material: 'PLA', color: 'Rot', weight_g: 1000 });
const GCODE = '; estimated printing time (normal mode) = 1h 0m 0s\n; filament used [g] = 10\n; filament_type = PLA\nG28\n';
const planned = await call('POST', 'planned/upload?name=holder.gcode', GCODE, 'a', 'application/octet-stream');
const plannedId = Number(planned.ids?.[0] ?? planned.id);
await call('PUT', `planned/${plannedId}/parts`, { items: [{ part_id: low.id, qty: 2 }, { part_id: stocked.id, qty: 3 }] });
await call('POST', 'wishes', { title: 'Vasenhalter' });
/** An order mail, read by the shop parsers; on a busy machine Python may miss its time limit, then once more. @param {string} number @returns {Promise<any>} */
async function orderMail(number) {
  let made = await call('POST', 'ai/jobs', { text: shopMail(number) });
  for (let i = 0; i < 2 && made.status !== 'done'; i++) made = await call('POST', 'ai/jobs', { text: shopMail(number) });
  ok(made.status === 'done', `order mail ${number} is read (${made.status} ${made.error || ''})`);
  return made;
}
const job = await orderMail('4001');
const second = await orderMail('4002'); // for the way over the goods receipt

await call('POST', 'locations', { name: 'Regal A' });
const gone = await call('POST', 'spools', { manufacturer: 'Sunlu', material: 'PETG', color: 'Blau', weight_g: 1000 });
await call('DELETE', `spools/${gone.id}`);
await call('POST', 'shopping', { material: 'PLA', color: 'Grau' });
await call('POST', 'interface/hooks', { name: 'Test', url: 'http://127.0.0.1:9/hook', events: ['print'] });

/** @typedef {{ name: string, route: string, tap: string, count?: () => Promise<number>, step?: number, before?: string[], fake?: boolean }} Button */
const openParts = `document.querySelector('[data-qparts="${plannedId}"]')`;
/** @type {Button[]} */
const BUTTONS = [
  { name: 'small parts: onto the shopping list', route: '#small-parts', tap: `[data-ptshop="${low.id}"]`, count: shopping },
  { name: 'maintenance: part onto the shopping list', route: '#maintenance',
    before: [`(document.querySelector('[data-mp="${printer.id}"]')?.click(), true)`], tap: `[data-mshop="${low.id}"]`, count: shopping },
  { name: 'stock: variety onto the shopping list', route: '#stock', before: [`document.querySelector('[data-gid]')`], tap: '[data-gshop]', count: shopping },
  { name: 'queue: missing parts onto the shopping list', route: '#printer?t=queue', tap: '#q-pshop', count: shopping },
  { name: 'queue: new small part', route: '#printer?t=queue', before: [openParts, `document.querySelector('#pp-new')`,
    `(document.querySelector('#pp-nname').value = 'Gummifuß', document.querySelector('#pp-nstock').value = '4')`], tap: '#pp-nok', count: count('parts') },
  { name: 'queue: book the material of a print', route: '#printer?t=queue', before: [openParts], tap: '#pp-use', count: partStock(stocked.id), step: -3 },
  { name: 'order mail: into the inflow', route: `#order-mail?id=${job.id}`, tap: '[data-incoming]', count: count('incoming') },
  { name: 'goods receipt: put into the inflow', route: `#order-mail?id=${second.id}`,
    before: [`document.querySelector('[data-take]')`], tap: '#to-incoming', count: count('incoming') },
  { name: 'print wish: accept', route: '#wishes', tap: '[data-wplan]', count: count('planned') },
  { name: 'settings: new API key', route: '#settings?g=interface',
    before: [`(document.querySelector('#key-name').value = 'Test')`], tap: '#key-add', count: count('interface/keys') },
  { name: 'settings: new printer', route: '#settings?g=printer', tap: '#prn-add', count: count('printers') },
  { name: 'maintenance: suggestions', route: '#maintenance', before: [`(document.querySelector('[data-mp="${printer.id}"]')?.click(), true)`], tap: '#m-sugg' },
  { name: 'trash: restore', route: '#trash', tap: '[data-trest]' },
  { name: 'shopping list: done', route: '#purchase?t=list', tap: '[data-sdone]' },
  { name: 'shopping list: delete', route: '#purchase?t=list', tap: '[data-sdel]' },
  { name: 'settings: delete a location', route: '#settings?g=printer', tap: '[data-ldel]' },
  { name: 'settings: test message', route: '#settings?g=notify', before: [`(document.querySelector('#nf-test').disabled = false, true)`], tap: '#nf-test', fake: true },
  { name: 'settings: find the Telegram chat', route: '#settings?g=notify', tap: '#nf-tgfind', fake: true },
  { name: 'settings: monthly report', route: '#settings?g=notify', tap: '#mb-send', fake: true },
  { name: 'settings: test a webhook', route: '#settings?g=interface', tap: '[data-hooktest]', fake: true },
  { name: 'library: new folder', route: '#library', tap: '#lib-newfolder', fake: true },
];

/** Expression: the element is there (a plain selector) @param {string} selector @returns {string} */
const there = (selector) => `!!document.querySelector(${JSON.stringify(selector)})`;

/** Open the page, do the steps before, tap twice and count. @param {any} page @param {Button} button */
async function tapTwice(page, button) {
  if (!await page.open(button.route, `document.querySelector('#app, main')?.innerText.length > 40`)) return ok(false, `${button.name}: page does not open`);
  await page.inPage(`(window.confirm = () => true, window.prompt = () => '2', true)`);
  for (const step of button.before || []) {
    const element = step.startsWith('document.querySelector(') && step.endsWith(')') ? `!!${step}` : 'true';
    if (!await page.waitFor(element)) return ok(false, `${button.name}: step not possible: ${step}`);
    await page.inPage(element === 'true' ? step : `(${step}.click(), true)`);
    await page.settled();
  }
  if (!await page.waitFor(there(button.tap))) return ok(false, `${button.name}: button ${button.tap} missing`);
  if (button.count === shopping) await emptyShopping();
  const had = button.count ? await button.count() : 0;
  await page.inPage(holdRequests(!!button.fake));
  await page.inPage(`(() => { const b = document.querySelector(${JSON.stringify(button.tap)}); b.click(); setTimeout(() => b.click(), 150); return true; })()`); // a person's pause
  await new Promise((r) => setTimeout(r, SETTLE_MS)); // both taps made, the held requests answered
  const sent = await page.inPage('window.__sent');
  const once = sent.length > 0 && new Set(sent).size === sent.length;
  if (!button.count) return ok(once, `${button.name}: a double tap sends once (${sent.map((s) => s.slice(0, 60)).join(', ') || 'nothing sent'})`);
  await waitUntil(async () => (await button.count()) !== had, 20000, 100);
  const now = await button.count();
  return ok(once && now === had + (button.step ?? 1), `${button.name}: a double tap acts once (${had} -> ${now}, ${sent.length} requests)`);
}

/** Script: note every changing request, hold it for a moment and then pass it on (or answer it here). @param {boolean} fake @returns {string} */
function holdRequests(fake) {
  return `(() => {
    window.__sent = []; window.__fake = ${fake};
    if (window.__held) return true;
    const real = window.__held = window.fetch.bind(window);
    window.fetch = async (url, options = {}) => {
      const method = (options.method || 'GET').toUpperCase();
      if (method === 'GET') return real(url, options);
      window.__sent.push(method + ' ' + url + ' ' + (typeof options.body === 'string' ? options.body : ''));
      const answerHere = window.__fake;
      await new Promise((r) => setTimeout(r, 700)); // a slow server: the request is still open at the second tap
      return answerHere ? new Response('{}', { status: 200, headers: { 'Content-Type': 'application/json' } }) : real(url, options);
    };
    return true;
  })()`;
}

await edgeSession('edge-doubletap-', app, call, async (page) => {
  for (const button of BUTTONS) await tapTwice(page, button);
});
