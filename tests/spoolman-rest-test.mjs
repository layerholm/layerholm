// The Spoolman interface as Moonraker, OctoPrint or a slicer use it: list and filters, consumption by weight and by length that arrives
// in the app, refused inputs, the list of allowed devices and both switches. Only 127.0.0.1.
import crypto from 'node:crypto';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { ok, startServer, client, setFeatures, waitUntil } from './helpers.mjs';

const s = await startServer();
const call = client(s.H);
/** One request of the outside program. @param {string} path @param {string} [method] @param {object} [body] */
const outside = async (path, method = 'GET', body = undefined) => {
  const r = await fetch(`${s.H}/api/v1/${path}`, { method, headers: { 'content-type': 'application/json' }, body: body && JSON.stringify(body) });
  return { status: r.status, body: await r.json() };
};
/** Rest of a spool as the outside program sees it. @param {number} id */
const rest = async (id) => (await outside(`spool/${id}`)).body.remaining_weight;
try {
  await call('POST', 'auth/setup', { name: 'chef', password: crypto.randomBytes(9).toString('hex') });
  await setFeatures(call, { spoolman: true });
  ok((await outside('spool')).status === 403, 'not switched on: 403');
  await call('PUT', 'spoolmanapi', { enabled: true, allow: '' });
  const red = (await call('POST', 'spools', { manufacturer: 'Acme', material: 'PLA', color: 'Rot', color_hex: '#ff0000', weight_g: 1000, price: 20,
    status: 'new', location: 'Regal A' })).body.id;
  await call('POST', 'spools', { manufacturer: 'Other', material: 'PETG', color: 'Blau', color_hex: '#0000ff', weight_g: 750, price: 18 });
  const all = (await outside('spool')).body;
  ok(all.length === 2, `both spools listed (${all.length})`);
  ok((await outside('spool?filament.material=PETG')).body.length === 1, 'filter by material');
  ok((await outside('spool?vendor.name=acme')).body[0]?.id === red, 'filter by maker');
  ok((await outside('vendor')).body.length === 2 && (await outside('material')).body.join() === 'PETG,PLA', 'makers and materials');
  ok((await outside('spool/999999')).status === 404, 'unknown spool: 404');
  const before = await rest(red);
  ok((await outside(`spool/${red}/use`, 'PUT', {})).status === 400, 'neither weight nor length: 400');
  ok((await outside(`spool/${red}/use`, 'PUT', { use_weight: 'much' })).status === 400, 'nonsense amount: 400');
  ok((await outside(`spool/${red}/use`, 'PUT', { use_weight: 25 })).status === 200, 'consumption by weight accepted');
  await waitUntil(async () => await rest(red) === before - 25, 40000);
  ok(await rest(red) === before - 25, `25 g booked (${before} → ${await rest(red)})`);
  // 10 m of PLA 1.75 mm are about 30 g
  await outside(`spool/${red}/use`, 'PUT', { use_length: 10000 });
  await waitUntil(async () => await rest(red) < before - 25, 40000);
  const booked = before - 25 - await rest(red);
  ok(booked > 27 && booked < 33, `length turned into grams (${booked})`);
  // collected once a minute, then it stands in the app's consumption log
  /** What the app has booked for this spool. */
  const logged = () => {
    const db = new DatabaseSync(path.join(s.data, 'layerholm.db'));
    try { return db.prepare("SELECT delta_g FROM usage_log WHERE spool_id = ? AND source = 'spoolman'").all(red); } finally { db.close(); }
  };
  await waitUntil(() => logged().length > 0, 90000);
  const rows = logged(), used = -Number(rows[0]?.delta_g);
  ok(rows.length === 1 && used > 52 && used < 58, `the app has booked both as one entry (${JSON.stringify(rows)})`);
  ok(Math.abs(await rest(red) - (before - used)) < 0.2, `and the rest does not count it twice (${await rest(red)})`);
  await call('PUT', 'spoolmanapi', { enabled: true, allow: '192.0.2.7' });
  ok((await outside('spool')).status === 403, 'a device that is not on the list: 403');
  await call('PUT', 'spoolmanapi', { enabled: true, allow: '127.0.0.1' });
  ok((await outside('spool')).status === 200, 'a device on the list is served');
  await setFeatures(call, { spoolman: false });
  ok((await outside('spool')).status === 403, 'feature off: 403');
} finally { await s.stop(); }
