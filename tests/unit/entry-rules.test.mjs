// What cannot be entered: a purchase, opening or drying day still to come, and a storage location named like a slot of a unit.
// Run: node --test tests/unit/
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { startServer, client, setFeatures } from '../helpers.mjs';

const SPOOL = { manufacturer: 'A', material: 'PLA', color: 'Rot', weight_g: 1000, price: 20 };
/** A day relative to today in the app's time zone. */
const day = (offset) => new Date(Date.now() + offset * 86400000).toLocaleDateString('sv-SE', { timeZone: 'Europe/Berlin' });

test('future days and slot-like location names are refused with a clear sentence, old values stay saveable', async () => {
  const S = await startServer();
  try {
    const call = client(S.H, { strictMode: true });
    await call('POST', 'auth/setup', { name: 'chef', password: 'entry-rules-1' });
    await setFeatures(call, { drying_log: true });
    const spool = await call('POST', 'spools', { ...SPOOL, purchase_date: day(0), status: 'opened', opened_at: day(0) });
    /** The sentence of a refused request. */
    const refused = async (method, url, body) => { const r = await call.plain(method, url, body); assert.equal(r.status, 400, `${method} ${url}`); return r.body.error; };
    assert.equal(await refused('POST', 'spools', { ...SPOOL, purchase_date: day(2) }), '„Kaufdatum“ liegt in der Zukunft');
    assert.equal(await refused('PUT', `spools/${spool.id}`, { opened_at: day(3) }), '„Angebrochen am“ liegt in der Zukunft');
    assert.equal(await refused('PUT', `spools/${spool.id}`, { dried_at: day(5) }), '„Getrocknet am“ liegt in der Zukunft');
    assert.equal(await refused('POST', 'drylog', { spool_id: spool.id, date: day(9) }), '„Getrocknet am“ liegt in der Zukunft');
    await call('PUT', `spools/${spool.id}`, { dried_at: day(0), notes: 'x' });
    const slotName = 'AMS 1 · Fach 2';
    assert.match(await refused('POST', 'locations', { name: slotName }), /vergibt die App selbst/);
    const shelf = await call('POST', 'locations', { name: 'Regal Fach 2' });
    assert.match(await refused('PUT', `locations/${shelf.id}`, { name: 'Box · Slot 3' }), /vergibt die App selbst/);
    await call('PUT', `locations/${shelf.id}`, { name: 'Regal Fach 3' });
  } finally { await S.stop(); }
});
