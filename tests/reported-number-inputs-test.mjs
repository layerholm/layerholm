// Run 13 (f13b-3, f13b-4): a number field that arrives empty, unreadable or out of range is refused with a German sentence –
// never a 500, never silently stored as empty, 0 or a default. Sweeps every number field of every table, then the other routes.
import crypto from 'node:crypto';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { ok, startServer, client, setFeatures, APP_URL } from './helpers.mjs';

const { TABLES } = await import(`${APP_URL}/lib/db/tables.js`);
const NUMBER_TYPES = /^(int|num|quantity|price|money|amount|amount_nonneg|vat|pack)!?$/;

const s = await startServer();
const call = client(s.H);
try {
  await call('POST', 'auth/setup', { name: 'chef', password: crypto.randomBytes(9).toString('hex') });
  await setFeatures(call, { what_costs: true, calculator: true, label_printer: true, expense_share: true,
    customers: true, emptyspools: true, smallparts: true, maintenance: true, calibration: true });
  const printer = (await call('POST', 'printers', { name: 'P1' })).body.id;
  const project = (await call('POST', 'projects', { name: 'Halter' })).body.id;
  const seed = {
    spools: { manufacturer: 'X', material: 'PLA', weight_g: 750, remaining_g: 400 }, hotends: { name: 'H', size: 0.4 },
    expenses: { date: '2026-12-01', category: 'Sonstiges', description: 'D' }, shopping: { kind: 'spool', manufacturer: 'X', material: 'PLA', qty: 2 },
    shop_groups: { name: 'G' }, locations: { name: 'L' }, printers: { name: 'P2' }, plates: { name: 'Pl', printer_id: printer },
    projects: { name: 'P' }, overhead_contributions: { project_id: project, amount: 1, date: '2026-12-01' }, customers: { name: 'K' },
    ams_units: { name: 'A', printer_id: printer },
  };
  const server500 = [], accepted = [], changed = [];
  let fields = 0;
  for (const [table, def] of Object.entries(TABLES)) {
    const made = await call('POST', table, seed[table] || { name: 'x' });
    if (made.status >= 300) { ok(false, `seed ${table}: ${made.status} ${JSON.stringify(made.body)}`); continue; }
    const id = made.body.id;
    /** Short helper or stand-in for the test. */
    const read = async () => (await call('GET', table)).body.find((r) => r.id === id);
    for (const [field, type] of Object.entries(def.fields)) {
      if (!NUMBER_TYPES.test(type)) continue;
      fields++;
      const before = (await read())?.[field];
      for (const value of ['abc', '12abc', true, [1], '€']) {
        const r = await call('PUT', `${table}/${id}`, { [field]: value });
        const where = `${table}.${field}=${JSON.stringify(value)} → ${r.status}`;
        if (r.status >= 500) server500.push(where);
        else if (r.status !== 400 || !/[a-zäöü]{3}/i.test(r.body?.error || '')) accepted.push(where);
      }
      const after = (await read())?.[field];
      if (after !== before) changed.push(`${table}.${field}: ${before} → ${after}`);
      for (const value of ['', null]) {
        const r = await call('PUT', `${table}/${id}`, { [field]: value });
        if (r.status >= 500) server500.push(`${table}.${field}=${JSON.stringify(value)} → ${r.status}`);
      }
    }
  }
  ok(fields > 30 && !server500.length, `no 500 for ${fields} number fields (${server500.join(' · ')})`);
  ok(!accepted.length, `unreadable values → 400 with a sentence (${accepted.slice(0, 12).join(' · ')})`);
  ok(!changed.length, `refused values leave the record as it was (${changed.join(' · ')})`);

  // f13b-3: the roll weight can be neither cleared nor 0
  const spool = (await call('POST', 'spools', seed.spools)).body;
  const answers = [];
  for (const weight_g of ['', null, 0, '0', -5]) answers.push(await call('PUT', `spools/${spool.id}`, { weight_g }));
  ok(answers.every((r) => r.status === 400 && /Rollengewicht/.test(r.body.error)), `weight empty/0/negative → 400 (${answers.map((r) => r.status)})`);
  /** Short helper or stand-in for the test. */
  const now = async () => (await call('GET', 'spools')).body.find((r) => r.id === spool.id);
  ok((await now()).weight_g === 750, 'weight stays 750 g');
  // what stays allowed
  ok((await call('PUT', `spools/${spool.id}`, { remaining_g: '', tare_g: '' })).status === 200 && (await now()).remaining_g === null, 'remainder may be cleared');
  ok((await call('PUT', `spools/${spool.id}`, { remaining_g: 0 })).status === 200 && (await now()).remaining_g === 0, 'remainder 0 is a value');
  ok((await call('PUT', `spools/${spool.id}`, { weight_g: '1.000' })).status === 200 && (await now()).weight_g === 1000, '„1.000“ = 1000 g');
  ok((await call('POST', 'spools', { manufacturer: 'X', material: 'PLA' })).body.weight_g === 1000, 'no weight given on create → 1000 g');
  ok((await call('POST', 'spools', { manufacturer: 'X', material: 'PLA', weight_g: 'abc' })).status === 400, 'unreadable weight on create → 400, not 1000 g');
  ok((await call('PUT', `ams_units/1`, { slots: 40 })).status === 400, '40 places → 400 instead of silently 12');

  // A credit: an entry with a minus stays allowed
  const credit = await call('POST', 'expenses', { date: '2026-12-01', category: 'Sonstiges', description: 'Credit', price: '-12,50' });
  ok(credit.status < 300, `negative cost entry (credit) saved (${credit.status})`);

  const hours = (await call('POST', 'projects', { name: 'Stunden', quote_labor_h: '1.500' })).body;
  ok(hours.quote_labor_h === 1.5, `„1.500“ hours = 1.5 as in the preview (${hours.quote_labor_h})`);

  // an old entry outside today's limits stays editable: the form sends every field back unchanged
  const db = new DatabaseSync(path.join(s.data, 'layerholm.db'));
  db.prepare('UPDATE spools SET weight_g = 0 WHERE id = ?').run(spool.id);
  db.close();
  const same = await call('PUT', `spools/${spool.id}`, { weight_g: 0, color: 'Blau' });
  ok(same.status === 200 && (await now()).color === 'Blau', `unchanged old value passes (${same.status})`);
  ok((await call('PUT', `spools/${spool.id}`, { weight_g: -1 })).status === 400, 'a changed value is still checked');

  // neighbour routes: same rule
  const part = (await call('POST', 'parts', { name: 'Magnet', stock: 5 })).body;
  const bad = [
    ['POST', 'parts', { name: 'M2', stock: 'lots' }],
    ['POST', 'parts', { name: 'M3', price: '-1' }],
    ['POST', `parts/${part.id}/split`, { items: [{ name: 'a', qty: 'two' }] }],
    ['PUT', 'calib', { spool_id: spool.id, kind: 'spool', k: 'abc' }],
    ['PUT', 'calib', { spool_id: spool.id, kind: 'spool', temp: 900 }],
    ['POST', 'emptyspools', { manufacturer: 'X', name: 'S', count: 'three' }],
    ['PUT', 'shipping', { host: 'shop.example', cost: 'abc' }],
    // run 13 (f13o): „Was kostet das?“, the preview of a print, label printers, the dates of a cost entry
    ['POST', 'what-costs', { grams: '1.000.000', seconds: 60 }], ['POST', 'what-costs', { grams: -5, seconds: 60 }],
    ['POST', 'what-costs', { grams: 'abc', seconds: 60 }], ['POST', 'what-costs', { grams: 10, seconds: 'two hours' }],
    ['POST', 'what-costs', { grams: 10, seconds: 1e9 }], ['POST', 'what-costs', { grams: 10, seconds: 60, work_min: 'long' }],
    ['POST', 'prints/preview', { items: [{ grams: -3 }] }], ['POST', 'prints/preview', { items: [{ grams: 'many' }] }],
    ['POST', 'prints/preview', { items: [{ grams: 10, price_per_kg: -20 }] }], ['POST', 'prints/preview', { items: [{ grams: 10, price_per_kg: 'x' }] }],
    ['POST', 'prints/preview', { items: [], parts: [{ part_id: part.id, qty: -2 }] }],
    ['PUT', 'label-printers', { printers: [{ name: 'L', type: 'zpl', host: '127.0.0.1', port: 99999 }] }],
    ['PUT', 'label-printers', { printers: [{ name: 'L', type: 'zpl', host: '127.0.0.1', port: 'abc' }] }],
    ['PUT', 'label-printers', { printers: [{ name: 'L', type: 'zpl', host: '127.0.0.1', w_mm: 5000, h_mm: 29 }] }],
    ['PUT', 'label-printers', { printers: [{ name: 'L', type: 'zpl', host: '127.0.0.1', w_mm: 62, h_mm: 'tall' }] }],
    ['POST', 'expenses', { date: '2099-01-01', category: 'Sonstiges', description: 'Z' }],
    ['POST', 'expenses', { date: '2026-12-01', warranty_until: '2026-11-01', category: 'Sonstiges', description: 'Z' }],
    ['POST', 'shopping', { kind: 'spool', manufacturer: 'X', material: 'PLA', price: -3 }],
    ['PUT', 'settings', { dun_flat_fee: 'forty' }],
  ];
  for (const [method, path, body] of bad) {
    const r = await call(method, path, body);
    // a path of this list that does not exist would make the check empty: 404 fails it
    ok(r.status === 400, `${method} ${path} ${JSON.stringify(body)} → 400 (${r.status} ${r.body?.error || ''})`);
  }
} catch (e) {
  ok(false, `Aborted: ${e.stack}`);
} finally {
  await s.stop();
}
