// Rights on what came after them: who may start prints (single start, batch run, also a right taken away while a row waits), shop import,
// layer preview, spool card and the wish of a guest. Fake Moonraker printers on 127.0.0.1, no real printer.
// Run: node tests/rights-start-test.mjs
import crypto from 'node:crypto';
import { ok, setFeatures, waitUntil, client } from './helpers.mjs';
import { batchCalls, closeWorld } from './batch-start-calls.mjs';
import { startTwoPrinterApp, testGcode, waitQueueFit, redSpoolOn } from './fake-moonraker.mjs';
import { SHOPIFY } from './shop-orders-files.mjs';

const PW = crypto.randomBytes(9).toString('hex');
const { A, B, s, call, pA, pB } = await startTwoPrinterApp(PW);
const RAW = 'application/octet-stream';
/** Uploads that started a print, per fake. */
const starts = () => [A, B].map((f) => f.got.filter((g) => g.print).length);

/** A signed-in account with this userRole and these areas. */
async function account(name, userRole, areas) {
  await call('POST', 'users', { name, password: PW, role: userRole, areas });
  const api = client(s.H);
  await api('POST', 'auth/login', { name, password: PW });
  const id = (await call('GET', 'users')).body.users.find((u) => u.name === name).id;
  return Object.assign(api, { id });
}

try {
  await setFeatures(call, { queue: true, batch_start: true, operator_view: true, shop_orders: true, customers: true, layer_preview: true, wishes: true, costs: true });
  /** Queue a file. @returns {Promise<number>} */
  const queue = async (name) => (await call('POST', `planned/upload?name=${name}.gcode`, testGcode(0.4), 'a', RAW)).body.ids[0];
  const first = await queue('Clip');
  for (const name of ['Box', 'Hook', 'Knob']) await queue(name);
  await waitQueueFit(call, 2);
  const spool = await redSpoolOn(call, pA.id);
  await redSpoolOn(call, pB.id);

  // ---- single start: both areas ----
  const send = { printer_id: pA.id, start: false };
  for (const [name, userRole, areas] of [['no-printers', 'workshop', { printers: false }], ['no-prints', 'workshop', { prints: false }],
    ['only-printers', 'view', { printers: true }], ['only-prints', 'view', { prints: true }]]) {
    const api = await account(name, userRole, areas);
    ok((await api('POST', `planned/${first}/send`, send)).status === 403, `${name}: may not send`);
    const batch = (await api('GET', 'queue/batch')).body;
    ok(batch.enabled && batch.printers.length === 0, `${name}: no proposal for a batch`);
    ok((await api('POST', 'queue/batch', { rows: [], rev: 0, own_risk: true })).status === 403, `${name}: may not start a batch`);
  }
  ok(A.got.length + B.got.length === 0, 'nothing reached a printer');
  const both = await account('both', 'view', { printers: true, prints: true });
  ok((await both('POST', `planned/${first}/send`, send)).status === 200, 'view with both areas sends');

  // ---- a right taken away while a row waits: the rest does not start ----
  // "view only" with both areas: the run must read the areas, not the stored role alone
  const starter = await account('starter', 'view', { printers: true, prints: true });
  const { view, body } = batchCalls(() => starter);
  ok(await waitUntil(async () => (await view()).printers.length === 2, 30000, 300), 'a proposal for both printers');
  ok((await starter('POST', 'queue/batch', body(await view(), { gap_s: 4 }))).status === 200, 'run started');
  ok(await waitUntil(async () => (await view()).run.rows[0].state === 'started', 30000, 200), 'first printer started');
  await call('PUT', `users/${starter.id}`, { role: 'view', areas: { prints: true } });
  let rows;
  ok(await waitUntil(async () => { rows = (await call('GET', 'queue/batch')).body.run.rows; return rows[1].state !== 'waiting' && rows[1].state !== 'sending'; }, 30000, 200),
    'the second row is decided');
  ok(rows[1].state === 'stopped' && /darf keine Drucke mehr starten/.test(rows[1].note), `the rest does not start (${JSON.stringify(rows[1])})`);
  ok(starts().join() === '1,0', `one start only (${starts()})`);

  // ---- shop import: projects, prices and customers ----
  /** Upload the file for the preview. */
  const shop = async (api) => (await api('POST', 'shop-orders/preview?name=x.csv', Buffer.from(SHOPIFY), 'a', 'text/csv'));
  const preview = (await shop(call)).body;
  for (const [name, userRole, areas] of [['shop-no-prices', 'workshop', { prices: false }], ['shop-no-customers', 'workshop', { customers: false }],
    ['shop-no-prints', 'workshop', { prints: false }], ['shop-two', 'view', { prints: true, customers: true }]]) {
    const api = await account(name, userRole, areas);
    const answers = [await shop(api), await api('POST', 'shop-orders/reread', { token: preview.token }),
      await api('POST', 'shop-orders/run', { token: preview.token, orders: ['#1001'] }), await api('POST', 'shop-orders/last', {}), await api('POST', 'shop-orders/undo', {})];
    ok(answers.every((r) => r.status === 403), `${name}: every shop route refused (${answers.map((r) => r.status)})`);
    ok(!answers.some((r) => /Vase|29|#1001/.test(r.text)), `${name}: the refusal names nothing of the file`);
  }
  const all = await account('shop-three', 'view', { prints: true, customers: true, prices: true });
  const mine = (await shop(all)).body;
  ok((await all('POST', 'shop-orders/run', { token: mine.token, orders: ['#1001'] })).status === 200, 'view with all three reads in');
  ok((await all('POST', 'shop-orders/undo', {})).body.removed === 1, 'and takes it back');

  // ---- layer preview: whoever may read the file ----
  for (const name of ['only-printers', 'no-prints', 'shop-no-prices']) {
    const api = client(s.H);
    await api('POST', 'auth/login', { name, password: PW });
    const file = await api('GET', `planned/${first}/file`), layers = await api('GET', `layers?src=queue&id=${first}`);
    ok((file.status === 403) === (layers.status === 403), `${name}: layers like the file (${file.status}, ${layers.status})`);
  }

  // ---- spool card: the residual value follows the price of the spool ----
  await call('PUT', `spools/${spool.spool_id}`, { price: 30 });
  await call('POST', 'prints', { name: 'Vase for the card', items: [{ spool_id: spool.spool_id, grams: 100 }] });
  const viewer = await account('viewer', 'view', undefined);
  /** The answer of the spool card. */
  const card = async (api) => (await api('GET', `spoolusage/${spool.spool_id}`)).body;
  /** The price of the spool as this account reads it. */
  const price = async (api) => (await api('GET', 'spools')).body.find((x) => x.id === spool.spool_id).price;
  for (const [name, api, seen] of [['admin', call, true], ['view only', viewer, true], ['without prices', await account('dry', 'workshop', { prices: false }), false]]) {
    const got = await card(api);
    ok((got.rest_value > 0) === seen && (await price(api) === 30) === seen, `${name}: residual value and spool price alike (${got.rest_value})`);
  }
  const printNames = (await viewer('GET', 'prints')).text;
  const named = (await card(viewer)).history.filter((h) => h.name);
  ok(named.length > 0 && named.every((h) => printNames.includes(h.name)), 'the history names only what the print list names');

  // ---- the wish of a guest: whoever may answer it reads it ----
  const wish = (await call('POST', 'wishes', { title: 'Teapot lid', note: 'for the blue pot' })).body.id;
  await call('PUT', `wishes/${wish}`, { answer: 'Which colour?' });
  const answering = await account('answers', 'view', { wishes: true });
  const line = (await answering('GET', 'wishes')).body.items.find((w) => w.id === wish);
  ok(line.title === 'Teapot lid' && line.user_name === 'chef' && line.messages.some((m) => /Which colour/.test(JSON.stringify(m))),
    `view with the wish area sees title, name and messages (${line.title}, ${line.user_name}, ${line.messages?.length})`);
  ok(!(await answering('GET', 'customers')).body?.items, 'and no customer data');
  for (const [name, areas] of [['wish-no-names', { wishes: true, customers: false }], ['wish-none', { stock: true }]]) {
    const hidden = (await (await account(name, 'view', areas))('GET', 'wishes')).body.items.find((w) => w.id === wish);
    ok(hidden.title === `Druckwunsch ${wish}` && !hidden.user_name && !hidden.messages, `${name}: still without guest details`);
  }
} finally {
  await closeWorld(s, [A, B]);
}
