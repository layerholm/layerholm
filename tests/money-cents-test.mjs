// Money amounts are stored in whole cents: maintenance costs, shipping costs of a shop, the default shipping, reminder fees and
// imported costs. Prices per unit may keep more places. Run: node tests/money-cents-test.mjs
import fs from 'node:fs';
import { ok, startServer, client, setFeatures } from './helpers.mjs';
import { addFakePrinter, startFakeMoonraker } from './fake-moonraker.mjs';

const s = await startServer({ keepData: true }), call = client(s.H), A = await startFakeMoonraker('A');
try {
  await call('POST', 'auth/setup', { name: 'chef', password: 'money-cents-1234' });
  await setFeatures(call, { maintenance: true });
  const printer = await addFakePrinter(call, 'Voron A', A);
  const task = (await call('POST', 'maintenance', { printer_id: printer.id, title: 'Riemen', every_days: 90 })).body;
  await call('POST', `maintenance/${task.id}/done`, { cost: '12,3456' });
  const log = JSON.stringify((await call('GET', 'maintenance')).body);
  ok(/"cost":12\.35[,}]/.test(log) && !log.includes('12.3456'), `maintenance cost in cents (${log.match(/"cost":[^,}]*/g)})`);
  await call('POST', 'shopping', { kind: 'other', description: 'Kleber', qty: 1, url: 'https://shop.example/x' });
  const shop = (await call('PUT', 'shipping/shop.example', { host: 'shop.example', cost: '4,956', free_from: '49,999' })).body.find((r) => r.host === 'shop.example');
  ok(shop.cost === 4.96 && shop.free_from === 50, `shipping of a shop in cents (${shop.cost}, ${shop.free_from})`);
  await call('PUT', 'settings', { default_shipping: '5,906', dun_fees: '0;2,505;3,333', dun_flat_fee: '39,999' });
  const set = (await call('GET', 'settings')).body;
  ok(Number(set.default_shipping) === 5.91, `default shipping in cents (${set.default_shipping})`);
  ok(JSON.stringify(set.dun_fees) === '[0,2.51,3.33]' && Number(set.dun_flat_fee) === 40, `reminder fees in cents (${JSON.stringify([set.dun_fees, set.dun_flat_fee])})`);
  const csv = 'Datum;Kategorie;Beschreibung;Betrag €\r\n01.12.2026;Sonstiges;Kleber;3,4567';
  const preview = (await call('POST', 'import/file?name=costs.csv&kind=costs', Buffer.from(csv), 'a', 'text/csv')).body;
  await call('POST', 'import/run', { token: preview.token, mapping: preview.mapping, skipDuplicates: false });
  const cost = (await call('GET', 'expenses')).body.find((e) => e.description === 'Kleber');
  ok(cost?.price === 3.46, `imported cost in cents (${cost?.price})`);
} finally {
  await s.stop();
  A.srv.close();
  fs.rmSync(s.data, { recursive: true, force: true, maxRetries: 5 });
}
