// Check run 18 (p18e): set, quantity and price of a shopping entry come from the same fields (M2, M3), names with umlauts and other
// spellings meet in order suggestion and evaluation (M5), and samples are no consumption of a variety (N3).
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { ok, startServer, client, setFeatures, APP } from './helpers.mjs';

const S = await startServer();
const call = client(S.H);
let db;

/** One entry with one shop link; returns the entry as the list shows it. */
async function entry(fields, pack, price) {
  const made = (await call('POST', 'shopping', { ...fields, url: `https://shop.example/${crypto.randomUUID()}` })).body;
  db.prepare('UPDATE shopping SET shop_price = ?, pack_qty = ? WHERE id = ?').run(price, pack, made.id);
  return (await call('GET', 'shopping')).body.find((i) => i.id === made.id);
}

/** M2/M3: what the entry costs (packs × pack price) and brings (whole sets), for every set size. */
async function sets() {
  const cases = [[1, 3, 9.99, 29.97, 3], [2, 3, 7, 14, 4], [4, 1, 40, 40, 4], [4, 3, 10, 10, 4], [7, 6, 50, 50, 7], [10, 3, 4.99, 4.99, 10],
    [100, 1, 12, 12, 100], [100, 150, 12, 24, 200]];
  for (const [pack, qty, price, total, buy] of cases) {
    const item = await entry({ kind: 'other', description: `Teil ${pack}x${qty}`, qty }, pack, price);
    ok(item.line_total === total && item.buy_qty === buy, `${pack}er-Packung, ${qty} gewünscht: ${total} € für ${buy} (${item.line_total}, ${item.buy_qty})`);
  }
  const own = await entry({ kind: 'other', description: 'eigener Preis', qty: 3, price: 2.5 }, 4, 10);
  ok(own.line_total === 7.5 && own.buy_qty === 3 && own.set_size === 1, `eigener Preis gilt je Stück (${own.line_total}, ${own.buy_qty})`);
}

/** A set taken over into the goods receipt: all rolls or pieces arrive, expense and stock carry the pack price, with and without shipping. */
async function booked() {
  /** Book one taken-over line and return what it left behind. @param {object} line @param {number} shipping */
  const book = async (line, shipping) => {
    const before = db.prepare('SELECT COALESCE(MAX(id), 0) AS id FROM purchases').get().id;
    await call('POST', 'receipt', { date: '2026-03-02', shop: `Set ${crypto.randomUUID()}`, shipping, distribute_shipping: true, items: [{ ...line, price_mode: 'total' }] });
    const id = db.prepare('SELECT MAX(id) AS id FROM purchases').get().id;
    const table = line.kind === 'spool' ? 'spools' : 'expenses';
    const rows = id > before ? db.prepare(`SELECT * FROM ${table} WHERE purchase_id = ?`).all(id) : [];
    const pieces = line.kind === 'spool' ? rows.length : rows.reduce((n, r) => n + r.pack_qty, 0);
    return { pieces, sum: Math.round(rows.reduce((n, r) => n + r.price, 0) * 100) / 100 };
  };
  for (const [kind, qty, total] of [['spool', 1, 9.99], ['spool', 2, 7], ['spool', 4, 40], ['spool', 4, 10], ['expense', 10, 4.99], ['expense', 100, 12]]) {
    for (const shipping of [0, 4.9]) {
      const line = kind === 'spool' ? { kind, manufacturer: 'Sunlu', material: 'PLA', color: `Set ${qty} ${total}` } : { kind, description: `Teil ${qty}`, category: 'Zubehör' };
      const got = await book({ ...line, qty, price: String(total) }, shipping);
      ok(got.pieces === qty && got.sum === Math.round((total + shipping) * 100) / 100, `${qty} × ${kind} für ${total} € + ${shipping} € gebucht (${got.pieces}, ${got.sum})`);
    }
  }
}

/** History of a variety in one spelling, profile and minimum stock in another. */
async function umlautNames() {
  await call('POST', 'spools', { manufacturer: 'Österreich', material: 'PLA', color: 'Über', weight_g: 1000, price: 19, shop: 'Laden', purchase_date: '2026-03-01',
    status: 'empty' });
  await call('PUT', 'sorts', { manufacturer: 'ÖSTERREICH', material: 'pla', color: 'ÜBER', min_stock: 2, lead_days: 9 });
  const row = (await call('GET', 'order/suggest')).body.items.find((i) => /sterreich/i.test(i.manufacturer));
  ok(row?.best?.shop === 'Laden', `Bestellvorschlag kennt den Shop trotz Umlaut (${row?.best?.shop})`);
  const spool = (await call('POST', 'spools', { manufacturer: 'Ärger', material: 'PLA', color: 'Öl', weight_g: 1000, status: 'opened', remaining_g: 40 })).body;
  await call('PUT', 'sorts', { manufacturer: 'ärger', material: 'PLA', color: 'öl', lead_days: 77 });
  db.prepare("INSERT INTO usage_log (spool_id, date, delta_g, source) VALUES (?, date('now', '-20 days'), -400, 'print')").run(spool.id);
  const tight = (await call('GET', 'order/suggest')).body.items.find((i) => /rger/i.test(i.manufacturer));
  ok(tight?.lead_days === 77, `Lieferzeit der Sorte gilt trotz Umlaut (${tight?.lead_days})`);
}

/** M5: an umlaut typed decomposed (NFD, Mac and iPhone) is the same name as the composed one. */
async function decomposedNames() {
  /** Decomposed form, as Apple devices may send it. */
  const nfd = (t) => t.normalize('NFD');
  await call('POST', 'expenses', { date: '2026-03-01', category: 'Zubehör', description: 'Düse gehärtet', price: 9 });
  const made = (await call('POST', 'shopping', { kind: 'other', description: nfd('DÜSE GEHÄRTET'), qty: 1 })).body;
  const item = (await call('GET', 'shopping')).body.find((i) => i.id === made.id);
  ok(item.last_price === 9, `letzter Preis trotz zerlegtem Umlaut (${item.last_price})`);
  await call('POST', 'spools', { manufacturer: 'Körber', material: 'PLA', color: 'Grün', weight_g: 1000, price: 19, status: 'new' });
  await call('PUT', 'sorts', { manufacturer: nfd('Körber'), material: 'PLA', color: nfd('Grün'), min_stock: 2 });
  const row = (await call('GET', 'order/suggest')).body.items.find((i) => /rber/i.test(i.manufacturer));
  ok(row?.need === 1, `Mindestbestand zählt die vorhandene Rolle trotz zerlegtem Umlaut (${row?.need})`);
}

/** N3: a sample prints away, the variety's range does not change; two spellings are one variety. */
async function reach() {
  /** A PETG spool of the variety. */
  const spool = async (extra) => (await call('POST', 'spools', { manufacturer: 'Sunlu', material: 'PETG', color: 'Weiß', weight_g: 900, status: 'opened', ...extra })).body;
  /** Grams printed 29 days ago. */
  const use = (id, grams) => db.prepare("INSERT INTO usage_log (spool_id, date, delta_g, source) VALUES (?, date('now', '-29 days'), ?, 'print')").run(id, -grams);
  const big = await spool({ remaining_g: 600 }), twin = await spool({ manufacturer: 'SUNLU', color: 'WEIß', remaining_g: 300 });
  const sample = await spool({ is_sample: 1, weight_g: 100, remaining_g: 55 });
  use(big.id, 300); use(twin.id, 600); use(sample.id, 45);
  const rows = (await call('GET', 'insights')).body.reach.filter((r) => /PETG/.test(r.label));
  // 900 g since 29 days ago: the day under way counts in part, so 30 to 31 days depending on the hour
  const rate = rows[0]?.per_week_g;
  ok(rows.length === 1 && rows[0].remaining_g === 900 && rate >= 203 && rate <= 210, `eine Zeile ohne Probe, 900 g, 203 bis 210 g/Woche (${JSON.stringify(rows)})`);
  const order = (await call('GET', 'order/suggest')).body.items.find((i) => i.material === 'PETG');
  ok(!order, 'Gegenprobe: reicht länger als die Lieferzeit');
}

/** The class behind M5: SQL compares names of manufacturers, materials and colors only through namekey. */
function noAsciiCompare() {
  const files = fs.readdirSync(path.join(APP, 'lib'), { recursive: true }).filter((f) => String(f).endsWith('.js'));
  // allowed: the ASCII search for one brand, and the profile lookup with the stored key of variety-profile.js
  const bad = /lower\((?:COALESCE\()?(?:\w+\.)?(?:manufacturer|material|color)\b(?!\) LIKE)|WHERE manufacturer = \? AND material = \?/;
  const hits = files.filter((f) => !String(f).endsWith('variety-profile.js') && bad.test(fs.readFileSync(path.join(APP, 'lib', String(f)), 'utf8')));
  ok(!hits.length, `kein lower() oder genauer Vergleich von Sortennamen in SQL (${hits.join(', ')})`); // source guard: no way to see a wrong comparison from outside
}

try {
  await call('POST', 'auth/setup', { name: 'chef', password: crypto.randomBytes(9).toString('hex') });
  await setFeatures(call, { shopping: true, samples: true });
  db = new DatabaseSync(path.join(S.data, 'layerholm.db'));
  db.function('namekey', (v) => String(v ?? '').normalize('NFC').toLowerCase());
  for (const part of [sets, booked, umlautNames, decomposedNames, reach, noAsciiCompare]) await part();
} catch (e) {
  ok(false, `Fehler: ${e.stack}`);
} finally {
  db?.close();
  await S.stop();
}
