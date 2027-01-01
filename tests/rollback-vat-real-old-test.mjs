// Way back from purchase prices with or without VAT to v2026.12.29 (the REAL previous version, extracted with git archive): the old app
// starts on the upgraded data, shows the paid amounts and changes prices, and this version does not keep a net price that no longer fits.
// Run: node tests/rollback-vat-real-old-test.mjs
import { ok, setFeatures } from './helpers.mjs';
import { previousSetup, appRun } from './legacy/old-commit.mjs';

const { oldApp, data } = previousSetup('b8b5549f5', 'lh-vat-');
const login = { name: 'chef', password: 'Konto-Passwort-fuer-Steuer' };
/** @type {string[]} */
const seen = [];
/** @param {string} label @param {string|undefined} dir @param {(call: any) => Promise<any>} work @param {string} [entry] */
const run = (label, dir, work, entry) => appRun({ label, dir, folder: data, login, seen, work, entry });
/** @type {Record<string, number>} */
const ids = {};
/** @param {any} call @param {string} table @param {number} id */
const row = async (call, table, id) => {
  const { body } = await call('GET', table);
  return (Array.isArray(body) ? body : body.items ?? body.rows).find((r) => r.id === id && (!r.kind || r.kind === 'expense'));
};
/** @param {Record<string, any>} r */
const vat = (r) => [r.price, r.price_net ?? null, r.vat_mode ?? null];

await run('the new app', undefined, async (call) => {
  await setFeatures(call, { purchase_vat: true });
  await call('PUT', 'settings', { price_vat_basis: 'net' });
  for (const key of ['stays', 'changed', 'used']) {
    ids[key] = (await call('POST', 'spools', { manufacturer: 'Demo', material: 'PLA', color: key, weight_g: 1000, price: '10', vat_mode: 'net', vat_pct: '19' })).body.id;
  }
  const x = await call('POST', 'expenses', { date: '2026-12-01', description: 'Lüfter', category: 'Zubehör', price: '11,90', vat_mode: 'gross',
    vat_pct: '19' }); ids.expense = x.body.id
  ids.part = (await call('POST', 'parts', { name: 'Magnet', unit: 'Stück', price: '0,10', vat_mode: 'net', vat_pct: '19' })).body.id;
  ok((await row(call, 'spools', ids.stays)).price === 11.9, 'typed without VAT, stored as paid');
}, 'auth/setup');
await run('the previous app (v2026.12.29)', oldApp, async (call) => {
  ok((await row(call, 'spools', ids.stays)).price === 11.9, 'shows the paid amount');
  ok((await call('PUT', `spools/${ids.changed}`, { price: '20' })).status === 200, 'changes a price');
  ok((await call('PUT', `expenses/${ids.expense}`, { price: '5' })).status === 200, 'changes an expense');
  ok((await call('PUT', `parts/${ids.part}`, { name: 'Magnet', unit: 'Stück', price: '0,50' })).status === 200, 'changes a small part');
  ok((await call('POST', 'spools', { manufacturer: 'Demo', material: 'PLA', color: 'alt', price: '7', weight_g: 1000 })).status < 300, 'books a new roll');
  const printed = await call('POST', 'prints', { name: 'Teil', date: '2026-12-01', duration_s: 3600, success: 1, items: [{ spool_id: ids.used, grams: 100 }] });
  ok(printed.status < 300, `books a print (${printed.status})`);
});
await run('the new app again', undefined, async (call) => {
  ok(String(vat(await row(call, 'spools', ids.stays))) === '11.9,10,net', 'an untouched roll keeps its net price');
  ok(String(vat(await row(call, 'spools', ids.changed))) === '20,,gross', `a changed price is the paid one (${vat(await row(call, 'spools', ids.changed))})`);
  const spent = await row(call, 'costs', ids.expense);
  ok(spent.amount === 5 && spent.price_net === null && spent.vat_mode === 'gross', `so is a changed expense (${spent.amount}, ${spent.price_net}, ${spent.vat_mode})`);
  const part = await row(call, 'parts', ids.part);
  ok(part.price === 0.5 && part.price_net === null, `so is a changed small part (${part.price}, ${part.price_net})`);
  const fresh = (await call('GET', 'spools')).body.find((s) => s.color === 'alt');
  ok(fresh.price === 7 && fresh.vat_mode === null, 'the roll of the old app says nothing');
});
