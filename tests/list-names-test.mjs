// Names are sorted the German way in the server lists (umlauts next to their plain letter, numbers by value), and one counted purchase reads singular.
import { startServer, client, setFeatures } from './helpers.mjs';

let failed = 0, passed = 0;
/** One check. @param {boolean} cond @param {string} name @param {unknown} [got] */
const ok = (cond, name, got) => {
  if (cond) { passed++; console.log(`OK ${name}`); return; }
  failed++;
  console.log(`FAIL ${name}`, got === undefined ? '' : JSON.stringify(got));
};

const srv = await startServer();
try {
  const call = client(srv.H);
  await call('POST', 'auth/setup', { name: 'chef', password: 'probe-password-1' });
  await setFeatures(call, { customers: true, shopping: true, costs: true });
  const NAMES = ['Zebra', 'Ärger', 'apfel', 'Öl 10', 'Öl 2', 'Unger', 'Über'];
  const SORTED = ['apfel', 'Ärger', 'Öl 2', 'Öl 10', 'Über', 'Unger', 'Zebra'];
  for (const name of NAMES) {
    await call('POST', 'customers', { name });
    await call('POST', 'shopping', { kind: 'other', description: name, qty: 1 });
  }
  /** The test names of a list in its order. @param {string} url @param {string} field */
  const names = async (url, field) => {
    const { body } = await call('GET', url);
    return (body.items ?? body).map((x) => x[field]).filter((x) => NAMES.includes(x));
  };
  for (const [url, field] of [['customers', 'name'], ['sales/customers', 'name'], ['shopping', 'description']]) {
    const got = await names(url, field);
    ok(JSON.stringify(got) === JSON.stringify(SORTED), `${url}: German order`, got);
  }
  await call('POST', 'hotends', { name: 'Testdüse', size: 0.4, price: 12, purchase_date: '2026-12-01' });
  const rows = (await call('GET', 'costs')).body;
  const text = JSON.stringify(rows);
  ok(text.includes(': 1 Hotend"') && !text.includes('1 Hotends'), 'one hotend bought: singular', rows.map((r) => r.description));
} finally { await srv.stop(); }
console.log(`\n${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
