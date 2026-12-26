// Order mail through the real chain: POST ai/jobs, the real queue, the real ai/bridge.py (no stand-in for Python), up to the lines in the goods receipt.
// The AI is a stand-in server on 127.0.0.1. Without Python the whole script reports SKIPPED; without Edge only the goods receipt part does.
import http from 'node:http';
import { spawnSync } from 'node:child_process';
import { client, freePort, ok, skip, startServer, waitUntil } from './helpers.mjs';
import { programCandidates, PYTHON } from '../layerholm/lib/core/programs.js';
import { edgeSession } from './edge-page.mjs';
import { EDGE } from './edge-cdp.mjs';

const python = programCandidates(PYTHON)[0];
if (!python || spawnSync(python, ['-c', 'import sys; sys.exit(sys.version_info < (3, 9))'], { timeout: 30000 }).status !== 0) {
  skip('Python 3.9 oder neuer fehlt: Bestellmail durch die echte bridge.py nicht geprüft');
  process.exit(0);
}

/** A mail in the Shopify layout the parsers know. @param {string} number order number in the subject */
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
const AI_ORDER = {
  mail_type: 'order_confirmation', shop: 'Kleiner Laden', order_number: 'KL-55', order_date: '2026-12-01', currency: 'EUR', subtotal: 20,
  shipping_cost: 0, discount_total: 0, total: 20,
  items: [{ category: 'filament', name: 'PETG', brand: 'Sunlu', material: 'PETG', color: 'Schwarz', diameter_mm: 1.75, weight_g: 1000, quantity: 1, line_total: 20 }],
};

/** One mail per known shop parser: [parser, lines in the goods receipt, mail text]. */
const PARSER_MAILS = [
  ['sunlu', 2, shopMail('SL-100').replace('PrintStore24 <shop@printstore24.example>', 'SUNLU DE Store <store@sunlu.com>')],
  ['shopify', 2, shopMail('7001').replace('PrintStore24 <shop@printstore24.example>', 'Polymaker <shop@polymaker.example>')],
  ['bambu', 1, 'Von: Bambu Lab <noreply@bambulab.com>\nBetreff: Bestellung eu123456 bestätigt\nDatum: 3.10.2026\n\nBestellübersicht\n\n'
    + 'PLA Basic x 2\nJade White (10100) / Mit Spule / 1kg\n€39,98 EUR\n\nZwischensumme €39,98 EUR\nGesamtsumme €39,98 EUR\n'],
  ['amazon', 1, 'Von: Amazon.de <bestellbestaetigung@amazon.de>\nBetreff: Bestellt: „SUNLU PLA Filament“\nDatum: 3.10.2026\n\nBestellnr. 302-1234567-1234567\n\n'
    + 'SUNLU PLA Filament 1kg, Schwarz\nVerkauf durch Sunlu\nMenge: 1\n18,99 €\n\nSumme 18,99 €\n'],
  ['paypal', 0, 'Von: service@paypal.de\nBetreff: Beleg für Ihre Zahlung an Extrudr GmbH\nDatum: 3.10.2026\n\nGesamtbetrag 29,90 €\nTransaktionsdatum 1.10.2026\n'],
];

let answer = AI_ORDER;
const asked = [];
const aiPort = await freePort();
const aiServer = http.createServer((req, res) => {
  let body = '';
  req.on('data', (d) => { body += d; });
  req.on('end', () => {
    asked.push({ url: req.url, body });
    res.writeHead(200, { 'content-type': 'application/json' });
    res.end(JSON.stringify({ message: { content: JSON.stringify(answer) }, done: true, done_reason: 'stop' }));
  });
});
await new Promise((r) => aiServer.listen(aiPort, '127.0.0.1', () => r(undefined)));

const app = await startServer({ env: { LAYERHOLM_PYTHON: python, NO_PROXY: '127.0.0.1' } });
const call = client(app.H, { strictMode: true });
await call('POST', 'auth/setup', { name: 'admin', password: 'long-test-pass-123' });
await call('PUT', 'ai/settings', { ai_provider: 'off' });

const known = await call('POST', 'ai/jobs', { text: shopMail('2001') });
ok(known.status === 'done' && known.source === 'parser:shopify', `without AI: the shop parser reads a known shop (${known.status}, ${known.source}, ${known.error || ''})`);
const lines = known.orders?.[0]?.items || [];
ok(lines.length === 2 && Number(lines[0].qty) === 2 && known.orders[0].order_number === '2001', `both lines and the number: ${JSON.stringify(lines).slice(0, 200)}`);

const dashed = await call('POST', 'ai/jobs', { text: shopMail('PS-2001') });
ok(dashed.orders?.[0]?.order_number === 'PS-2001', `order number with prefix and hyphen stays whole (got ${dashed.orders?.[0]?.order_number})`);

for (const [shop, count, text] of PARSER_MAILS) {
  const read = await call('POST', 'ai/jobs', { text });
  const items = read.orders?.[0]?.items || [];
  ok(read.status === 'done' && read.source === `parser:${shop}` && items.length === count,
    `${shop}: the parser reads the mail through the app (${read.status}, ${read.source}, ${items.length} lines, ${read.error || ''})`);
}

await call('PUT', 'ai/settings', { ai_provider: 'ollama', ai_url: `http://127.0.0.1:${aiPort}`, ai_model: 'test' });
/** Read a mail with the AI and wait for the end of the job. @param {string} text @returns {Promise<any>} */
async function readByAi(text) {
  const created = await call('POST', 'ai/jobs', { text });
  let state = created;
  await waitUntil(async () => (state = await call('GET', `ai/jobs/${created.id}`)).status !== 'queued' && state.status !== 'running', 90000, 500);
  return state;
}

const job = await readByAi('Hallo, deine Bestellung beim kleinen Laden ist da: eine Rolle PETG schwarz für 20 Euro.');
ok(job.status === 'done' && job.source === 'llm', `with AI: the queue runs the bridge against the AI server (${job.status}, ${job.error || ''})`);
ok(asked.length === 1 && asked[0].url === '/api/chat' && asked[0].body.includes('kleinen Laden'), `the AI server got the mail (${asked.length} requests)`);
ok(job.orders?.[0]?.items?.length === 1 && job.orders[0].order_number === 'KL-55', 'the answer of the AI arrives as a line');

answer = /** @type {any} */ ({});
const empty = await readByAi('Guten Tag, das ist eine Mail ohne jede Bestellung, nur ein netter Gruß aus der Werkstatt.');
ok(empty.status === 'done' && empty.orders[0]?.warnings.includes('Keine Positionen erkannt.'),
  `an empty answer of the AI is flagged (${empty.status}, ${JSON.stringify(empty.orders).slice(0, 200)})`);

/** Take the parsed order over in the app and book it, then count what arrived. @param {any} page */
async function receiveInApp(page) {
  ok(await page.open(`#order-mail?id=${dashed.id}`, `!!document.querySelector('[data-take]')`), 'job page shows the order');
  await page.inPage(`document.querySelector('[data-take]').click()`);
  const fields = `[...document.querySelectorAll('input, select, textarea')].map((e) => e.value).join('|') + document.body.innerText`;
  ok(await page.waitFor(`location.hash === '#goods-receipt' && (${fields}).includes('Jade White')`), 'goods receipt opens with the order');
  const shown = await page.inPage(fields);
  ok(/Jade White/.test(shown) && /Hartmetall/.test(shown) && /PS-2001/.test(shown), 'goods receipt holds both lines and the order number');
}

if (EDGE) await edgeSession('edge-aimail-', app, call, receiveInApp);
else {
  skip('Edge nicht gefunden: Übernahme in den Wareneingang nicht geprüft');
  await app.stop();
}
aiServer.close();
