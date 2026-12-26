// p14c low 1 and 2: an empty quote VAT rate is refused (it silently became 0 %), and the number settings have upper limits.
import crypto from 'node:crypto';
import { ok, startServer, client } from './helpers.mjs';

const S = await startServer(), call = client(S.H);
/** Upper limit per setting; one above it is refused, the limit itself is stored. */
const LIMITS = { ams_hum_max: 100, default_margin_pct: 1000, power_price: 10, feed_in_price: 10, quote_hourly_rate: 10000, default_shipping: 10000,
  consumables_default_per_h: 10000, failure_markup_pct: 100 };
try {
  await call('POST', 'auth/setup', { name: 'chef', password: crypto.randomBytes(9).toString('hex') });
  await call('PUT', 'settings', { quote_vat_pct: 19, biz_small: '' });
  for (const empty of ['', '   ', null]) {
    const res = await call('PUT', 'settings', { quote_vat_pct: empty });
    ok(res.status === 400 && /eine Zahl eintragen/.test(res.body.error), `leerer Satz (${JSON.stringify(empty)}) abgelehnt: ${res.status}`);
  }
  ok((await call('GET', 'settings')).body.quote_vat_pct === 19, 'der Satz bleibt 19 %');
  ok((await call('PUT', 'settings', { quote_vat_pct: 0 })).status === 200, '0 bleibt erlaubt');
  for (const [key, max] of Object.entries(LIMITS)) {
    const over = await call('PUT', 'settings', { [key]: max + 1 }), at = await call('PUT', 'settings', { [key]: max });
    ok(over.status === 400 && over.body.error.includes(`bis ${max}`) && !over.body.error.includes(key), `${key} über ${max}: ${over.body.error}`);
    ok(at.status === 200 && at.body[key] === max, `${key} = ${max} gespeichert`);
  }
} catch (e) { ok(false, e.stack); } finally { await S.stop(); }
