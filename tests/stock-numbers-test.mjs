// Number and date fields of storage locations, spools and dry boxes refuse nonsense with a sentence; an old value stays saveable.
import crypto from 'node:crypto';
import { ok, startServer, client } from './helpers.mjs';
import { databaseOf } from './fresh-install.mjs';

const S = await startServer(), call = client(S.H), db = databaseOf(S);
/** Days from today. @param {number} days */
const day = (days) => new Date(Date.now() + days * 86400000).toISOString().slice(0, 10);

try {
  await call('POST', 'auth/setup', { name: 'chef', password: crypto.randomBytes(9).toString('hex') });
  const box = (await call('POST', 'locations', { name: 'Box', is_dry: 1 })).body.id;
  const unit = (await call('POST', 'ams_units', { name: 'A', slots: 4 })).body.id;
  const spool = (await call('POST', 'spools', { manufacturer: 'Acme', material: 'PLA', color: 'Rot', weight_g: 1000 })).body.id;
  /** The change is refused with a German sentence. @param {string} path @param {Record<string, any>} body @param {RegExp} why */
  const refused = async (path, body, why) => {
    const r = await call('PUT', path, body);
    ok(r.status === 400 && why.test(r.body.error), `refused ${path} ${JSON.stringify(body)}: ${r.status} ${r.body.error || ''}`);
  };
  for (const place of [`locations/${box}`, `ams_units/${unit}`]) {
    for (const bad of [-1, 100001]) await refused(place, { desiccant_g: bad }, /Trockenmittel \(g\): von 0 bis/);
    for (const bad of [-1, 3651]) await refused(place, { desiccant_days: bad }, /wechseln nach … Tagen: von 0 bis/);
    await refused(place, { desiccant_at: day(3) }, /„Trockenmittel gewechselt am“ liegt in der Zukunft/);
    ok((await call('PUT', place, { desiccant_g: 500, desiccant_days: 30, desiccant_at: day(0) })).status === 200, `sensible values: ${place}`);
  }
  for (const bad of [-1, 101]) await refused(`locations/${box}`, { desiccant_rh: bad }, /Luftfeuchte \(%\): von 0 bis 100/);
  for (const bad of [-1, 36501]) await refused(`spools/${spool}`, { airtight_days: bad }, /von 0 bis/);
  for (const field of ['lent_at', 'missing_at', 'unpacked_at', 'airtight_since', 'airtight_base']) await refused(`spools/${spool}`, { [field]: day(3) }, /in der Zukunft/);
  await refused(`spools/${spool}`, { lent_to: 'Kim', lent_at: day(0), lent_until: day(-3) }, /„Verliehen bis“ liegt vor/);
  ok((await call('PUT', `spools/${spool}`, { lent_to: 'Kim', lent_at: day(-3), lent_until: day(30) })).status === 200, 'lent until later');
  db('UPDATE locations SET desiccant_g = -5, desiccant_days = 99999999, desiccant_at = ? WHERE id = ?', day(400), box);
  const old = (await call('GET', 'locations')).body.find((l) => l.id === box);
  ok((await call('PUT', `locations/${box}`, { ...old, name: 'Box 2' })).status === 200, 'old values stay saveable');
} finally {
  await S.stop();
}
