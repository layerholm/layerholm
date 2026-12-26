// Amounts and number settings: unreadable, negative, huge and thousands-dot values are refused or read right; unknown keys are named.
// One server for all parts, run in this order: money-unreadable needs a stock without spools and therefore runs first.
import { ok, lineRead, sharedServer } from './helpers.mjs';
import crypto from 'node:crypto';
import { OLD_SETTING_USAGE, OLD_SETTING_CAL_HOURS } from './legacy/german-data-slice2.mjs';

const { s, admin, peer } = await sharedServer();
await admin('POST', 'auth/setup', { name: 'chef', password: 'amounts-and-settings' });

// ---------- money-unreadable ----------
// Review run 9 (pass 4, F9d-02): an unreadable or too large amount ("abc", "12,3,4", "5000000000") silently became 0 € (201) for
// spools, printers, expenses and goods receipt – material costs and tax receipts were wrong.
// Now 400, nothing stored; empty stays allowed, "12,50" and "1.234,56" still work.
// Plus F9d-08: negative/huge quantities on spool and printer, shipping −5 €. Counter-check (ee19525 / 971c1b0): 201 and stored.
{
  const call = peer();
  try {
    const spool = { manufacturer: 'X', material: 'PLA', color: 'Rot', weight_g: 1000 };
    /** @param {string} price @returns {object} goods receipt item */
    const nozzle = (price) => ({ kind: 'expense', description: 'Düse', category: 'Ersatzteile', qty: 1, price });
    for (const price of ['abc', '12,3,4', '5000000000', 'ca. 20']) {
      const r = await call('POST', 'spools', { ...spool, price });
      ok(r.status === 400, `Spool with price "${price}" → 400 (${r.status} ${JSON.stringify(r.body).slice(0, 80)})`);
    }
    ok((await call('GET', 'spools')).body.length === 0, 'no spool with 0 € created');
    const out = await call('POST', 'expenses', { date: '2026-12-01', description: 'Test', category: 'Sonstiges', price: 'abc' });
    ok(out.status === 400, `Expense with price "abc" → 400 (${out.status})`);
    const we = await call('POST', 'receipt', { date: '2026-12-01', shop: 'Shop', items: [nozzle('abc')] });
    ok(we.status === 400, `Goods receipt with price "abc" → 400 (${we.status})`);
    const dispatched = [];
    for (const shipping of ['zehn', '-5']) dispatched.push((await call('POST', 'receipt', { date: '2026-12-01', shop: 'Shop', shipping, items: [nozzle('5')] })).status);
    ok(dispatched.every((x) => x === 400), `Goods receipt with shipping "zehn" / "-5" (F9d-08) → 400 (${dispatched.join(',')})`);
    // normal input
    const empty = await call('POST', 'spools', { ...spool, price: '' });
    const comma = await call('POST', 'spools', { ...spool, price: '12,50' });
    const tausend = await call('POST', 'spools', { ...spool, price: '1.234,56' });
    ok(empty.status === 201 && comma.status === 201 && tausend.status === 201, `empty, "12,50", "1.234,56" work (${empty.status}, ${comma.status}, ${tausend.status})`);
    const prices = (await call('GET', 'spools')).body.map((x) => x.price).sort((a, b) => a - b);
    ok(JSON.stringify(prices) === '[0,12.5,1234.56]', `Prices stored: ${JSON.stringify(prices)}`);
    const gut = await call('POST', 'receipt', { date: '2026-12-01', shop: 'Shop', shipping: '4,90', items: [{ ...nozzle('3,50'), qty: 2 }] });
    ok(gut.status < 300, `Goods receipt with "3,50" and shipping "4,90" works (${gut.status})`);
    // F9d-08: negative or huge quantities (spool −5 g / 99 999 999 999 g, printer −100 W) were stored
    const number = (await call('GET', 'spools')).body.length, st = [];
    for (const [field, value] of [['weight_g', '-5'], ['weight_g', 99999999999], ['remaining_g', -1], ['tare_g', '-200']]) {
      st.push((await call('POST', 'spools', { ...spool, [field]: value })).status);
    }
    ok(st.every((x) => x === 400) && (await call('GET', 'spools')).body.length === number, `F9d-08: spool with negative/huge quantity → 400 (${st.join(',')})`);
    const dr = await call('POST', 'printers', { name: 'P1', power_w: 120 });
    const watt = await call('PUT', `printers/${dr.body.id}`, { name: 'P1', power_w: -100 });
    const std = await call('PUT', `printers/${dr.body.id}`, { name: 'P1', lifetime_hours: -5 });
    const p = (await call('GET', `printers/${dr.body.id}`)).body;
    ok(watt.status === 400 && std.status === 400 && p.power_w === 120, `F9d-08: printer −100 W / −5 h → 400, 120 W stays (${watt.status}, ${std.status}, ${p.power_w})`);
  } catch (e) {
    ok(false, `Aborted: ${e.stack}`);
  }
}

// ---------- csv-amounts ----------
// CSV output for costs and stock: amounts with a fixed two decimal places ("7,50" instead of "7,5"), grams and hours stay without (run 12 f12d2-6).
// Control check: without the change in lib/util/import-export.js (csvNum) the two amount lines are red.
{
  const call = peer({ strictMode: true });
  try {
    await call('POST', 'spools', { manufacturer: 'T', material: 'PLA', price: 7.5, list_price: 24.5, remaining_g: 750 });
    await call('POST', 'accessories', { description: 'Schraube M3', category: 'Zubehör', price: 7.5, date: '2026-11-01' });
    const stock = await call.plain('GET', 'export/stock.csv');
    const costs = await call.plain('GET', 'export/costs.csv');
    ok(/;7,50;24,50;/.test(stock.text), `Lager-CSV: Preis und Listenpreis mit zwei Stellen (${stock.status})`);
    ok(/;7,50;/.test(costs.text), 'Kosten-CSV: Betrag mit zwei Stellen');
    ok(/;750;/.test(stock.text), 'Lager-CSV: Gramm bleiben ganze Zahlen');
    // the file name of the download is English now (earlier: 'lager-', 'kosten-', 'drucke-'); nothing stored depends on it
    for (const k of ['stock', 'costs', 'prints']) {
      const disposition = String((await call.plain('GET', `export/${k}.csv`)).headers.get('content-disposition'));
      ok(new RegExp(`filename="${k}-\\d{4}-\\d{2}-\\d{2}\\.csv"`).test(disposition), `Download name ${k}- (${disposition})`);
    }
  } catch (e) {
    ok(false, `Abbruch: ${e.stack}`);
  }
}

// ---------- amounts-thousands ----------
// Money amounts with a thousands dot (review run 9, F9b-04): "1.234" and "1.234,56" are over a thousand euros in every amount field –
// as already with price, cost item and invoice. Before, list price, shopping list, calculation, repair,
// shipping per shop and money settings read "1.234" as 1.234 € or "1.234,56" not at all (0 € or silently discarded).
// Counter-check: on the state before the change, all cases except "quantities stay quantities" are red.
{
  const call = peer({ strictMode: true });
  const PW = crypto.randomBytes(9).toString('hex');
  /** Read one row (own connection). @param {string} sql @param {...any} a @returns {any} */
  const read = (sql, ...a) => lineRead(s.data, sql, ...a);
  /** Read a setting. @param {string} k @returns {any} */
  const setting = (k) => JSON.parse(read('SELECT value FROM settings WHERE key = ?', k)?.value ?? 'null');

  try {
    const st = await call('GET', 'settings');
    await call('PUT', 'settings', { ui: { ...(st.ui || {}), features: { ...((st.ui || {}).features || {}), repairs: true } } });
    const sp = await call('POST', 'spools', { manufacturer: 'T', material: 'PLA', list_price: '1.234' });
    ok(read('SELECT list_price FROM spools WHERE id = ?', sp.id).list_price === 1234, 'Spool: list price "1.234" = 1234 €');
    const pr = await call('POST', 'projects', { name: 'K' });
    await call('PUT', `projects/${pr.id}`, { name: 'K', quote_extra: '1.234', quote_rate: '1.234,50', quote_labor_h: '1.5' });
    const q = read('SELECT quote_extra, quote_rate, quote_labor_h FROM projects WHERE id = ?', pr.id);
    ok(q.quote_extra === 1234 && q.quote_rate === 1234.5, `Calculation: extras and hourly rate (${JSON.stringify(q)})`);
    ok(q.quote_labor_h === 1.5, 'Quantities stay quantities: labor time "1.5" = 1.5 h');
    await call('POST', 'shopping', { kind: 'filament', manufacturer: 'X', material: 'PLA', price: '1.234', target_price: '' });
    const e = read('SELECT price, target_price FROM shopping');
    ok(e.price === 1234 && e.target_price === null, `Shopping list: price "1.234", empty target price stays empty (${JSON.stringify(e)})`);
    const rep = await call('POST', 'repairs', { device_kind: 'other', other_name: 'Trockner', title: 'Lüfter' });
    await call('POST', `repairs/${rep.id}/part`, { description: 'Platine', price: '1.234,56' });
    ok(JSON.parse(read('SELECT parts FROM repairs WHERE id = ?', rep.id).parts)[0].price === 1234.56, 'Repair: spare part "1.234,56"');
    await call('PUT', `repairs/${rep.id}`, { cost: '1.234' });
    ok(read('SELECT cost FROM repairs WHERE id = ?', rep.id).cost === 1234, 'Repair: costs "1.234"');
    await call('PUT', 'shipping/shop.example', { host: 'shop.example', cost: '1.234', free_from: '2.000' });
    const v = read("SELECT cost, free_from FROM shop_shipping WHERE host = 'shop.example'");
    ok(v?.cost === 1234 && v?.free_from === 2000, `Shipping per shop (${JSON.stringify(v)})`);
    await call('PUT', 'settings', { default_shipping: '1.234', quote_hourly_rate: '1.000', power_price: '0,35' });
    ok(setting('default_shipping') === 1234 && setting('quote_hourly_rate') === 1000 && setting('power_price') === 0.35,
      `Money settings (${setting('default_shipping')}, ${setting('quote_hourly_rate')}, ${setting('power_price')})`);
    // F9c-03: whole quantities with a thousands dot are thousands (before, silently divided by 1000), decimal numbers stay
    const spool = await call('POST', 'spools', { manufacturer: 'T', material: 'PLA', weight_g: '1.000' });
    ok(read('SELECT weight_g FROM spools WHERE id = ?', spool.id).weight_g === 1000, 'F9c-03: spool "1.000" g = 1000 g');
    const dr = await call('POST', 'printers', { name: 'Testdrucker', lifetime_hours: '5.000', power_w: '1.200' });
    const drz = read('SELECT lifetime_hours, power_w FROM printers WHERE id = ?', dr.id);
    ok(drz?.lifetime_hours === 5000 && drz?.power_w === 1200, `F9c-03: printer lifetime "5.000" h, power "1.200" W (${JSON.stringify(drz)})`);
    // F9c-07: consumables per hour and dunning fees are money ("1.234" = 1234 €, "1e3" is not an amount)
    await call('PUT', 'settings', { consumables_default_per_h: '1.234' });
    const tooHigh = await call('PUT', 'settings', { dun_fees: '0;2,50;1.234' }).then(() => 'accepted', (e) => (/: 400/.test(String(e.message)) ? '400' : 'other'));
    ok(tooHigh === '400', `F9c-07: fee "1.234" is 1234 €, above the limit → 400 (${tooHigh})`);
    ok(setting('consumables_default_per_h') === 1234, `F9c-07: consumables "1.234" (${setting('consumables_default_per_h')})`);
    const fees = setting('dun_fees') || []; // "1.234" = 1234 € is above the limit: refused, nothing is saved (not read as 1.234 €)
    ok(!fees.includes(1.234) && !fees.includes(1234), `F9c-07: nothing of it stored (${JSON.stringify(fees)})`);
    const e3 = await call('PUT', 'settings', { consumables_default_per_h: '1e3' }).then(() => 'accepted', (e) => String(e.message).slice(0, 40));
    ok(setting('consumables_default_per_h') === 1234, `F9c-07: "1e3" is not stored as 1000 € (${e3})`);
    // F9c-08: yes/no only 0/1, drying weeks "2,5" and "0" → 400 (not the default, not the limit), markup at most 100 %
    /** Write a setting, short result. @param {Record<string, any>} b @returns {Promise<string>} */
    const set = (b) => call('PUT', 'settings', b).then(() => 'ok', (e) => (/: 400/.test(String(e.message)) ? '400' : String(e.message).slice(0, 30)));
    const r8 = [await set({ price_check_enabled: 5 }), await set({ price_check_enabled: 0.5 }), await set({ drying_weeks: '2,5' }),
      await set({ failure_markup_pct: 500 }), await set({ price_check_hours: 0 }), await set({ drying_weeks: '0' })];
    const null1 = setting('drying_weeks');
    await set({ drying_weeks: '6' });
    ok(JSON.stringify(r8) === JSON.stringify(['400', '400', '400', '400', '400', '400']) && null1 !== 0 && setting('drying_weeks') === 6,
      `F9c-08: limits of the settings (${r8.join(',')}; stored ${null1})`);
    // F9b-08: further yes/no switches only 0/1, order lead time at most 365 days, letterhead text not an object
    const rb = [await set({ auto_book: 2 }), await set({ rfid_autocreate: 0.5 }), await set({ order_lead_days: 1e9 }), await set({ biz_name: { x: 1 } }),
      await set({ auto_book: 1, order_lead_days: 30, biz_name: 'Werkstatt' })];
    ok(JSON.stringify(rb) === JSON.stringify(['400', '400', '400', '400', 'ok']) && setting('biz_name') === 'Werkstatt',
      `F9b-08: yes/no, lead time, text (${rb.join(',')}; ${setting('biz_name')})`);
    // F9c-09: negative purchase prices on spool and shopping list → 400 (before −5 € material costs); empty list price stays empty
    const neg = [await call('POST', 'spools', { manufacturer: 'T', material: 'PLA', price: '-5' }).then(() => 'ok', () => '400'),
      await call('POST', 'shopping', { kind: 'filament', manufacturer: 'X', material: 'PLA', price: '-3' }).then(() => 'ok', () => '400'),
      await call('POST', 'shopping', { kind: 'filament', manufacturer: 'Y', material: 'PLA', price: '' }).then(() => 'ok', () => '400')];
    ok(JSON.stringify(neg) === JSON.stringify(['400', '400', 'ok']), `F9c-09: negative prices rejected (${neg.join(',')})`);
    // F9c-02: 1e308 (as a JSON number, as the browser sent it) is not an amount – before, Infinity, invoice with amount zero
    const huge = await call('POST', 'projects', { name: 'Riesig' });
    const rejected = await call('PUT', `projects/${huge.id}`, { name: 'Riesig', price_agreed: 1e308, quote_extra: 1e308 }).then(() => 'ok', () => '400'); // since F9d-02: 400
    const rp = read('SELECT price_agreed, quote_extra FROM projects WHERE id = ?', huge.id);
    ok(rejected === '400' && !rp.price_agreed && rp.quote_extra === null, `F9c-02: 1e308 is not stored (${JSON.stringify(rp)})`);
    // Grams and pieces follow the same rule, „1.5“ stays one and a half. Before, history and small parts booked 1 for „1.000“.
    await call('PUT', 'settings', { ui: { ...(st.ui || {}), features: { ...((st.ui || {}).features || {}), repairs: true, small_parts: true } } });
    const print = await call('POST', 'prints', { name: 'Kiste', date: '2026-12-23', result: 'good', duration_s: 60, items: [{ spool_id: sp.id, grams: '1.000' }] });
    /** The print line. */
    const line = () => read('SELECT id, grams FROM print_items WHERE print_id = ?', print.id);
    ok(line().grams === 1000, `print: "1.000" g = 1000 g (${line().grams})`);
    await call('PUT', `prints/${print.id}`, { items: [{ id: line().id, grams: '1.200' }] });
    ok(line().grams === 1200, `history: "1.200" g = 1200 g (${line().grams})`);
    const part = await call('POST', 'parts', { name: 'Magnet', stock: '1.000', min: '1.5' });
    /** The small part. */
    const row = () => read('SELECT stock, min FROM parts WHERE id = ?', part.id);
    ok(row().stock === 1000 && row().min === 1.5, `small part: stock "1.000" = 1000, minimum "1.5" = 1.5 (${JSON.stringify(row())})`);
    await call('POST', `parts/${part.id}/move`, { delta: '2,5' });
    ok(row().stock === 1002.5, `"2,5" stays two and a half (${row().stock})`);
    // the same rule for the other text fields for quantities: maintenance interval and „almost empty“ limit
    await call('PUT', 'settings', { ui: { ...(st.ui || {}), features: { ...((st.ui || {}).features || {}), repairs: true, small_parts: true, maintenance: true } } });
    const task = await call('POST', 'maintenance', { title: 'Schmieren', printer_id: dr.id, every_hours: '1.000', every_kg: '1,5' });
    const t = read('SELECT every_hours, every_kg FROM maint_tasks ORDER BY id DESC LIMIT 1');
    ok(task && t.every_hours === 1000 && t.every_kg === 1.5, `maintenance: "1.000" h, "1,5" kg (${JSON.stringify(t)})`);
    await call('PUT', 'notify/config', { low_g: '1.000' });
    ok(setting('notify_low_g') === 1000, `almost empty below "1.000" g (${setting('notify_low_g')})`);
  } catch (err) {
    ok(false, `Aborted: ${err.stack}`);
  }
}

/**
 * Outside the limits: 400 with the limits, nothing of the request is saved; the limits themselves are taken.
 * @param {(m: string, p: string, b?: object) => Promise<any>} call API client
 * @param {(k: string, v: unknown) => Promise<{ status: number, value: any }>} set save one setting
 */
async function limitsRefused(call, set) {
  for (const [key, lo, hi] of [['biz_pay_days', 0, 120], ['dun_pay_days', 1, 60], ['cal_max_orders', 1, 50], ['cal_hours', 1, 24]]) {
    ok((await set(key, hi)).value === hi && (await set(key, lo)).value === lo, `${key}: die Grenzen ${lo} und ${hi} gehen`);
    for (const v of [lo - 1, hi + 1]) {
      const r = await call('PUT', 'settings', { biz_name: 'Neu', [key]: v });
      const now = (await call('GET', 'settings')).body;
      ok(r.status === 400 && r.body.error.includes(`von ${lo} bis ${hi}`) && now[key] === lo && now.biz_name !== 'Neu',
        `${key} = ${v} → 400 mit Grenzen, nichts gespeichert (${r.status} ${r.body.error})`);
    }
  }
}
// ---------- setting-limits ----------
/** key, one value below and one above the limits, words the message must name */
const STRICT_CASES = [['drying_weeks', -5, 500, 'von 1 bis 52'], ['heat_warn_count', 1, 51, 'von 2 bis 50'], ['heat_warn_watts', -1, 100001, 'von 0 bis 100000'],
  ['backup_keep_days', 0, 1e9, 'von 1 bis 3650'], ['camera_gap_s', 0, 601, 'von 1 bis 600'], ['timelapse_interval', 9, 601, 'von 10 bis 600'],
  ['timelapse_keep_days', 0, 3651, 'von 1 bis 3650'], ['shelf_days', 13, 3651, 'von 14 bis 3650'], ['order_lead_days', 2, 366, 'von 3 bis 365']];
// Number settings without their own check (audit run 9, J9-03): yes/no as true/false like 1/0, no negative or
// huge values; a number outside its limits is refused and named, not limited (before 24.12.2026 it was silently limited). Counter-check (eade5ec): true → 400,
// drying_weeks -5 and backup_keep_days 1e9 stored, power_price -3 stored.
{
  const call = peer();
  /** Set a setting and read the stored value. @param {string} k @param {any} v @returns {Promise<{ status: number, value: any }>} */
  async function set(k, v) {
    const r = await call('PUT', 'settings', { [k]: v });
    return { status: r.status, value: (await call('GET', 'settings')).body[k] };
  }
  try {
    const an = await set('pv_enabled', true), out = await set('pv_enabled', false);
    ok(an.status === 200 && an.value === 1 && out.status === 200 && out.value === 0, `Ja/Nein mit true/false (${JSON.stringify([an, out])})`);
    // Out of range is refused with the limits, the stored value stays (before, it was silently limited)
    const stored = (await call('GET', 'settings')).body;
    for (const [key, low, high, limits] of STRICT_CASES) {
      for (const value of [low, high]) {
        const r = await set(key, value);
        ok(r.status === 400 && r.value === stored[key], `${key} = ${value} abgelehnt, Wert bleibt (${r.status}, ${r.value})`);
        ok(String((await call('PUT', 'settings', { [key]: value })).body.error).includes(limits), `${key} = ${value}: Meldung nennt „${limits}“`);
      }
    }
    for (const [key, value] of [['dun_days', '7;14;121'], ['dun_days', '7;14;21;28'], ['dun_fees', '0;2;6'], ['dun_fees', '1;2;2'], ['dun_flat_fee', 55],
      ['dun_flat_fee', -1]]) {
      const r = await set(key, value);
      ok(r.status === 400 && JSON.stringify(r.value) === JSON.stringify(stored[key]), `${key} = ${value} abgelehnt (${r.status}, ${JSON.stringify(r.value)})`);
    }
    for (const [ui, limits] of [[{ bg_dim: 2 }, '0 bis 90'], [{ bg_blur: 21 }, '0 bis 20'], [{ bg_blur: 'x' }, '0 bis 20']]) {
      const r = await call('PUT', 'settings', { ui });
      ok(r.status === 400 && String(r.body.error).includes(limits), `Hintergrund ${JSON.stringify(ui)} abgelehnt (${r.status})`);
    }
    const inside = await set('shelf_days', '14');
    ok(inside.status === 200 && inside.value === 14, `Wert an der Grenze gilt (${inside.status}, ${inside.value})`);
    const before = (await call('GET', 'settings')).body.power_price;
    const neg = await set('power_price', -3), huge = await set('power_price', 1e12);
    ok(neg.status === 400 && huge.status === 400 && neg.value === before, `negativer/riesiger Strompreis abgelehnt (${neg.status}, ${huge.status})`);
    const comma = await set('power_price', '0,42');
    ok(comma.status === 200 && comma.value === 0.42, `normale Eingabe mit Komma geht weiter (${comma.value})`);
    // F9d-04: "Mindestens frei" (minimum free) larger than the whole disk blocked every write – now 400, the old value stays
    const plate = (await call('GET', 'storage')).body, ageMin = (await call('GET', 'settings')).body.storage_min_free_mb;
    const tooLarge = await set('storage_min_free_mb', 999999999), overPlate = await set('storage_min_free_mb', Math.ceil(plate.total / 1048576) + 1);
    ok(tooLarge.status === 400 && overPlate.status === 400 && tooLarge.value === ageMin, `Mindestens frei über der Platte abgelehnt (${tooLarge.status}, ${overPlate.status})`);
    ok((await call('GET', 'storage')).body.level !== 'full', 'Speicher meldet danach nicht „voll“');
    const normal = await set('storage_min_free_mb', '500');
    ok(normal.status === 200 && normal.value === 500, `normale Grenze geht (${normal.value})`);
    // F9d-06: payment term "abc" silently became 0 days (invoice due immediately); "1e1"/"0x10" counted as 10/16
    await set('biz_pay_days', '14');
    const wrong = [];
    for (const v of ['abc', '14 Tage', '1,5', '1e1', '0x10']) wrong.push((await set('biz_pay_days', v)).status);
    ok(wrong.every((x) => x === 400) && (await set('biz_pay_days', 'x')).value === 14, `Zahlungsziel unlesbar → 400, 14 bleibt (${wrong.join(',')})`);
    const calendarSet = await set('cal_max_orders', '1,5'), dunning = await set('dun_pay_days', 'abc');
    ok(calendarSet.status === 400 && dunning.status === 400, `cal_max_orders „1,5“ und dun_pay_days „abc“ → 400 (${calendarSet.status}, ${dunning.status})`);
    const empty = await set('biz_pay_days', ''), gut = await set('dun_pay_days', 7);
    ok(empty.value === 0 && gut.value === 7, `leer = Vorgabe 0, 7 bleibt (${empty.value}, ${gut.value})`);
    await limitsRefused(call, set);
    // Camera gate (UI under Printer): switch only 0/1, interval whole seconds 1…600, empty = default 10
    const sch = await set('camera_gate', true), schOut = await set('camera_gate', 0), schTwo = await set('camera_gate', 2);
    ok(sch.value === 1 && schOut.value === 0 && schTwo.status === 400, `camera_gate nur 0/1 (${sch.value}, ${schOut.value}, ${schTwo.status})`);
    const abNormal = await set('camera_gap_s', '30'), abNull = await set('camera_gap_s', '0'), abMuch = await set('camera_gap_s', '9999');
    const abComma = await set('camera_gap_s', '1,5'), abEmpty = await set('camera_gap_s', '');
    ok(abNormal.value === 30 && abNull.status === 400 && abMuch.status === 400 && abMuch.value === 30 && abComma.status === 400 && abEmpty.value === 10,
      `camera_gap_s 1…600, außerhalb und „1,5“ → 400, leer = 10 (${abNormal.value}, ${abNull.status}, ${abMuch.status}, ${abComma.status}, ${abEmpty.value})`);
  } catch (e) {
    ok(false, `Abbruch: ${e.stack}`);
  }
}

// ---------- settings-unknown-key ----------
// Audit run 12 (j12-2, f12-4): PUT settings with an unknown or old German key answers 400 with the key,
// instead of silently reporting 200 and discarding the value. Control check: before the change 200 came and the value had no effect.
{
  const call = peer({ strictMode: true });
  const PW = crypto.randomBytes(9).toString('hex');
  /** Response as text: "ok" or the error message. @param {Record<string, any>} body @returns {Promise<string>} */
  const put = (body) => call('PUT', 'settings', body).then(() => 'ok', (e) => String(e.message));

  try {
    const typo = await put({ power_pric: 0.4 });
    ok(/Unbekannte Einstellung: power_pric/.test(typo), `Tippfehler wird mit Schlüssel abgewiesen (${typo})`);
    const old = await put({ [OLD_SETTING_USAGE.key]: OLD_SETTING_USAGE.value });
    ok(new RegExp(`${OLD_SETTING_USAGE.key} \\(heißt jetzt usage_type\\)`).test(old), `alter Schlüssel nennt den neuen Namen (${old})`);
    const mixed = await put({ power_price: 0.77, [OLD_SETTING_CAL_HOURS]: 8 });
    ok(new RegExp(`${OLD_SETTING_CAL_HOURS} \\(heißt jetzt cal_hours\\)`).test(mixed) && (await call('GET', 'settings')).power_price !== 0.77, `ganz oder gar nicht (${mixed})`);
    // Control check: known keys including the special paths keep working
    const good = await put({ power_price: 0.31, usage_type: 'personal', ui: { gfx: 'grafik' }, qr_base: '', cal_hours: 8 });
    ok(good === 'ok' && (await call('GET', 'settings')).power_price === 0.31, `bekannte Schlüssel werden gespeichert (${good})`);
  } catch (err) {
    ok(false, `Abbruch: ${err.stack}`);
  }
}

await s.stop();
