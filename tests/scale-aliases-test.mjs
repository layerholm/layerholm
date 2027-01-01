// german-all: allow legacy names (this test sends the old German field names on purpose)
// The old field names of the scale pages ('stufe2', 'lager', 'leser', 'waage') are ignored since only the own browser ever sent them;
// the device ways (scale, recent, pending, book) answer as before and stay closed for the browser-only routes.
// Call: node tests/scale-aliases-test.mjs
import crypto from 'node:crypto';
import { ok, startServer, client, setFeatures } from './helpers.mjs';

const s = await startServer();
const call = client(s.H);
try {
  const password = crypto.randomBytes(9).toString('hex');
  await call('POST', 'auth/setup', { name: 'chef', password });
  await setFeatures(call, { scale: true });
  const { key } = (await call('GET', 'scale/config')).body;
  /** Device call with the scale key. @param {string} method @param {string} path @param {any} body @returns {Promise<{ status: number, body: any }>} */
  const dev = (method, path, body) => fetch(`${s.B}${path}`, { method, body: JSON.stringify(body), headers: { 'x-scale-key': key, 'content-type': 'application/json' } })
    .then(async (r) => ({ status: r.status, body: await r.json().catch(() => null /* not JSON: the status tells enough */) }));

  // ---- PUT scale/config and POST scale/rest: only the browser used the old names, v2026.12.29 sends the new ones ----
  const cfg0 = (await call('GET', 'scale/config')).body;
  ok(cfg0.level2 === false && cfg0.stock === false && cfg0.reader_key === null && cfg0.stufe2 === undefined && cfg0.leser_key === undefined,
    `answer of scale/config has the new names only (${JSON.stringify(cfg0)})`);
  const old = await call('PUT', 'scale/config', { stufe2: true, lager: true, leser: true });
  ok(old.body.level2 === false && old.body.stock === false && old.body.reader_key === null, `old field names are ignored (${JSON.stringify(old.body)})`);
  const fresh = await call('PUT', 'scale/config', { level2: true, stock: true, reader: true });
  ok(fresh.body.level2 === true && fresh.body.stock === true && /^[0-9a-f]{24}$/.test(fresh.body.reader_key), 'the new names work');
  await call('PUT', 'scale/config', { stock: false, reader: false, level2: true });
  const A = (await call('POST', 'spools', { manufacturer: 'Sunlu', material: 'PETG', color: 'Weiß', weight_g: 1000, status: 'opened', remaining_g: 800, tare_g: 200 })).body;
  ok((await dev('POST', 'scale', { grams: 1000, scale: 'Werkstatt' })).status === 200, 'scale reports in with its name');
  await dev('POST', 'scale', { grams: 1000, scale: 'Lager' });
  ok((await call('POST', 'scale/rest', { spool_id: A.id, waage: 'Lager' })).status === 400, 'old field waage picks nothing: two scales, none chosen');
  const created = await call('POST', 'scale/rest', { spool_id: A.id, scale: 'Werkstatt' });
  ok(created.status === 200 && created.body.job.scale === 'Werkstatt', 'the new name scale works');
  ok((await call('POST', 'scale/rest/cancel', {})).status === 200 && (await call('GET', 'scale/rest')).body.job === null, 'cancel ends the job');

  // ---- device ways are not rewritten (the firmware sends its own names) ----
  const recent = await dev('POST', 'scale/recent', { offset: 0 });
  ok(recent.status === 200 && Array.isArray(recent.body.rolls) && 'more' in recent.body && 'next' in recent.body && 'total' in recent.body,
    'device way scale/recent: rolls, more, next, total as before');
  const measure = await dev('POST', 'scale', { grams: 650.5, spool_id: A.id, tare_g: 200 });
  ok(measure.status === 200 && measure.body.known === true && 'line1' in measure.body && 'prev_net' in measure.body && 'tare' in measure.body,
    `device way scale: known, line1, tare, prev_net as before (${Object.keys(measure.body)})`);
  const pending = await dev('POST', 'scale/pending', {});
  ok(pending.status === 200 && 'wait' in pending.body, 'device way scale/pending: wait as before');
  // a device may not reach the browser-only ways, with or without old names
  ok((await dev('PUT', 'scale/config', { stufe2: false })).status === 401, 'device key on PUT scale/config: 401');
  ok((await dev('POST', 'scale/rest', { spool_id: A.id, waage: 'Lager' })).status === 401, 'device key on POST scale/rest: 401');
  ok((await call('GET', 'scale/config')).body.level2 === true, 'the refused device call changed nothing');
} catch (err) {
  ok(false, `Abbruch: ${err.stack || err.message}`);
} finally {
  s.stop();
}
