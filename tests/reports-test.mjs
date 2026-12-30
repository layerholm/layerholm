// Reports and figures: year list of income and expenses, badges, month review.
// One server for all parts, run in this order: the year list needs exactly its own expenses, the badges a workshop without prints,
// the month review a list without prints (the badge part deletes its prints again).
import { ok, setFeatures, sharedServer } from './helpers.mjs';
import crypto from 'node:crypto';
import { DatabaseSync } from 'node:sqlite';
import { printOn } from './print-helper.mjs';

const { s, admin, peer } = await sharedServer();
const PW = crypto.randomBytes(9).toString('hex');
await admin('POST', 'auth/setup', { name: 'chef', password: PW });

// ---------- year-list ----------
// Year list "Einnahmen & Ausgaben" (income & expenses): counts the same expenses as the cost overview – also hotends, build plates and
// undistributed shipping (distributed shipping is already in the price of the items and does not count twice).
{
  const app = s;
  const call = peer();

  try {
    await setFeatures(call, { yearly_list: true });
    ok((await call('POST', 'hotends', { name: 'Hotend', size: 0.4, price: 49.9, purchase_date: '2026-11-20' })).status === 201, 'Hotend angelegt');
    ok((await call('POST', 'plates', { name: 'PEI', price: 29.95, purchase_date: '2026-11-21' })).status === 201, 'Platte angelegt');
    await call('POST', 'plates', { name: 'Alt', price: 10, purchase_date: '2025-05-01' });
    // timeout: the server writes at the same time (measurement: without a wait time more than every fourth insert failed with "database is locked");
    // the second connection waits like the server itself (busy_timeout) instead of giving up at once.
    const db = new DatabaseSync(`${app.data}/layerholm.db`, { timeout: 5000 });
    db.prepare("INSERT INTO purchases (date, shop, shipping, shipping_distributed) VALUES ('2026-11-22', 'Shop A', 4.99, 0)").run();
    db.prepare("INSERT INTO purchases (date, shop, shipping, shipping_distributed) VALUES ('2026-11-23', 'Shop B', 3.5, 1)").run();
    db.close();
    const res = await call('GET', 'sales/year.csv?year=2026');
    const withCookie = res.status === 200 && typeof res.body === 'string' ? res.body : '';
    ok(/Düsen & Hotends;Hotend 0,4 mm;-49,90/.test(withCookie), 'Hotend als Ausgabe −49,90');
    ok(/Druckplatten;PEI;-29,95/.test(withCookie), 'Druckplatte als Ausgabe −29,95');
    ok(/Versand;Versand Shop A;-4,99/.test(withCookie), 'nicht verteilter Versand als Ausgabe −4,99');
    ok(!/Shop B/.test(withCookie) && !/;Alt;/.test(withCookie), 'verteilter Versand und Vorjahres-Platte nicht gezählt');

    // supplier credit note (expense with minus) reduces the expenses – as in the cost overview, not as a further expense
    ok((await call('POST', 'expenses', { date: '2026-11-24', category: 'Gutschrift', description: 'Rücksendung Rollen', price: -95.2 })).status === 201,
      'Gutschrift als Ausgabe mit Minus angelegt');
    ok((await call('POST', 'expenses', { date: '2026-11-24', category: 'Werkzeug', description: 'Zange', price: 20 })).status === 201, 'normale Ausgabe angelegt');
    const csv2 = String((await call('GET', 'sales/year.csv?year=2026')).body);
    ok(/Ausgabe \(Gutschrift\);Gutschrift;Rücksendung Rollen;95,2/.test(csv2), 'Gutschrift steht mit Plus (mindert die Ausgaben)');
    ok(/Ausgabe;Werkzeug;Zange;-20/.test(csv2), 'normale Ausgabe weiter mit Minus');
    // −49,90 − 29,95 − 4,99 − 20 + 95,20 = −9,64
    ok(/Summe Ausgaben;-9,64/.test(csv2), `Summe Ausgaben verrechnet die Gutschrift: ${(csv2.match(/Summe Ausgaben;[^;\r\n]*/) || [''])[0]}`);
  } catch (err) {
    ok(false, `Abbruch: ${err.message}`);
  }
}

// ---------- badges ----------
// Badges (API): milestones from counts, progress, earned badges stay after the prints are deleted, rights, switch off = 404.
// Counter-proof: without lib/billing/badges.js the area does not exist (404 for the owner).
{
  const call = peer();
  /** Sorted ids of the earned badges. @param {any} b answer of GET badges @returns {string} */
  const got = (b) => b.badges.filter((x) => x.earned).map((x) => x.id).sort().join();
  try {
    const b0 = (await call('GET', 'badges')).body;
    ok(b0.earned === 0 && b0.total === 11, `empty workshop: no badge earned, 11 exist (${b0.earned}/${b0.total})`);
    for (let i = 0; i < 4; i++) await printOn(call, `Druck ${i}`, `2026-11-0${i + 1}`);
    const b1 = (await call('GET', 'badges')).body;
    ok(got(b1) === 'first_print', `4 prints: only "first_print" earned (${got(b1)})`);
    ok(b1.badges.find((x) => x.id === 'prints_10').value === 4, 'progress toward 10 prints is 4');
    for (let i = 0; i < 5; i++) await printOn(call, `Mehr ${i}`, '2026-11-20');
    ok(got((await call('GET', 'badges')).body) === 'first_print', '9 prints: "prints_10" not earned yet');
    await printOn(call, 'Der zehnte', '2026-11-20');
    ok(got((await call('GET', 'badges')).body) === 'first_print,prints_10', '10 prints: "prints_10" earned');

    // earned stays after the prints are gone
    const all = (await call('GET', 'prints')).body;
    for (const p of Array.isArray(all) ? all : all.items || all.prints || []) await call('DELETE', `prints/${p.id}`);
    ok(got((await call('GET', 'badges')).body) === 'first_print,prints_10', 'earned badges stay after deleting prints');

    // rights
    await call('POST', 'users', { name: 'looker', password: PW, role: 'view' });
    await call('POST', 'auth/login', { name: 'looker', password: PW }, 'v');
    ok((await call('GET', 'badges', undefined, 'v')).status === 200, 'read-only user may read');
    ok((await call('POST', 'badges', {}, 'v')).status === 403 && (await call('POST', 'badges', {})).status !== 200, 'nobody writes to it');

    // switch off
    await setFeatures(call, { badges: false });
    const off = (await call('GET', 'badges')).status;
    ok(off === 404, `switched off: 404 (${off})`);
  } catch (e) {
    ok(false, `Abort: ${e.stack}`);
  }
}

// ---------- month-review ----------
// Month review (API): totals of one month without names, rights, switch off = 404.
// Counter-proof: without lib/billing/month-review.js the area does not exist (404 for the owner).
{
  const call = peer();
  /** One print in a given month. */
  const print = (name, date, extra) => printOn(call, name, date, extra);
  try {
    const sp = (await call('POST', 'spools', { manufacturer: 'M', material: 'PETG', color: 'Blau', color_hex: '#0000ff', weight_g: 1000, price: 20, status: 'opened',
      remaining_g: 900 })).body;
    const empty = await call('GET', 'monthreview');
    ok(empty.status === 200 && empty.body.prints === 0 && empty.body.months.length === 0, `empty workshop: month review is empty (${empty.status})`);

    await print('Secret Name Anna', '2026-11-03', { duration_s: 7200, items: [{ spool_id: sp.id, grams: 100 }] });
    await print('Zweiter', '2026-11-10', { duration_s: 3600, items: [{ spool_id: sp.id, grams: 50 }] });
    await print('Fehl', '2026-11-12', { duration_s: 1800, success: false });
    await print('Oktober', '2026-10-05', { items: [{ spool_id: sp.id, grams: 400 }] });
    const m = (await call('GET', 'monthreview?month=2026-11')).body;
    ok(m.month === '2026-11' && m.prints === 3 && m.ok === 2, `November: 3 prints, 2 good (${m.prints}/${m.ok})`);
    ok(m.hours === 3.5 && m.kg === 0.15 && m.longest_s === 7200, `November: 3.5 h, 0.15 kg, longest 7200 s (${m.hours}/${m.kg}/${m.longest_s})`);
    ok(m.colors[0]?.color === 'Blau' && m.colors[0].g === 150 && m.materials[0]?.material === 'PETG', 'November: favourite colour and material');
    ok(!JSON.stringify(m).includes('Anna') && !JSON.stringify(m).includes('Secret'), 'no print names in the answer');
    ok(m.months.join() === '2026-11,2026-10' && m.complete === true, `months newest first, past month is complete (${m.months})`);
    ok((await call('GET', 'monthreview?month=2026-10')).body.kg === 0.4, 'October: 0.4 kg');
    ok((await call('GET', 'monthreview?month=broken')).body.month === '2026-11', 'invalid month: falls back to the newest month');
    ok((await call('GET', 'monthreview?month=2026-13')).body.month === '2026-11', 'month 13: falls back to the newest month');


    // rights
    await call('POST', 'users', { name: 'looker', password: PW, role: 'view' });
    await call('POST', 'auth/login', { name: 'looker', password: PW }, 'v');
    ok((await call('GET', 'monthreview', undefined, 'v')).status === 200, 'read-only user may read');
    ok((await call('POST', 'monthreview', {}, 'v')).status === 403 && (await call('POST', 'monthreview', {})).status !== 200, 'nobody writes to it');

    // switch off
    await setFeatures(call, { month_review: false });
    const off = (await call('GET', 'monthreview')).status;
    ok(off === 404, `switched off: 404 (${off})`);
  } catch (e) {
    ok(false, `Abort: ${e.stack}`);
  }
}

await s.stop();
