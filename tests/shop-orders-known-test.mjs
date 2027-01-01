// A shop file whose orders are all read in already asks nothing about its amounts; with one new order the currency question is back.
import './offline.mjs';
import crypto from 'node:crypto';
import { ok, startServer, client, setFeatures } from './helpers.mjs';
import { SHOPIFY } from './shop-orders-files.mjs';

const S = await startServer(), api = client(S.H);
/** Preview of a file. @param {string} text */
const preview = async (text) => (await api('POST', 'shop-orders/preview?name=x.csv', Buffer.from(text), 'a', 'text/csv')).body;
try {
  await api('POST', 'auth/setup', { name: 'chef', password: crypto.randomBytes(9).toString('hex') });
  await setFeatures(api, { shop_orders: true, projects: true });
  const known = await preview(SHOPIFY);
  await api('POST', 'shop-orders/run', { token: known.token, orders: known.orders.map((o) => o.no) });
  const bare = SHOPIFY.replaceAll('EUR', '');
  const again = await preview(bare);
  ok(again.currency === '' && again.orders.every((o) => o.state === 'exists') && !again.needCurrency, `all known: no currency question (${again.needCurrency})`);
  const more = await preview(bare.replace(/#1002/g, '#1004'));
  ok(more.needCurrency, 'one new order: the question is there');
} catch (e) { ok(false, e.stack); }
finally { await S.stop(); }
