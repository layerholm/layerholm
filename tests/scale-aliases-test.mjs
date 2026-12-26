// german-all: allow legacy names (this test sends the old German field names and path parts on purpose)
// Old field names of the scale pages (R32 package B2, lib/http/field-aliases.tsv): the browser of an older version still sends
// 'stufe2' / 'lager' / 'leser' / 'renew_leser' to PUT scale/config and 'waage' to POST scale/rest. The server rewrites them (real table, no probe lines),
// answers carry the new names only, and the device ways (scale, recent, pending, book) are not rewritten.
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

  // ---- PUT scale/config: old names work, answer has the new ones ----
  const cfg0 = (await call('GET', 'scale/config')).body;
  ok(cfg0.level2 === false && cfg0.stock === false && cfg0.reader_key === null && cfg0.stufe2 === undefined && cfg0.leser_key === undefined,
    `answer of scale/config has the new names only (${JSON.stringify(cfg0)})`);
  const on = await call('PUT', 'scale/config', { stufe2: true, lager: true });
  ok(on.status === 200 && on.body.level2 === true && on.body.stock === true, `old stufe2 and lager switch on (${JSON.stringify(on.body)})`);
  const reader = await call('PUT', 'scale/config', { leser: true });
  ok(reader.body.reader_key && /^[0-9a-f]{24}$/.test(reader.body.reader_key), 'old leser creates the own reader key');
  const renewed = await call('PUT', 'scale/config', { renew_leser: true });
  ok(renewed.body.reader_key && renewed.body.reader_key !== reader.body.reader_key, 'old renew_leser makes a new reader key');
  const off = await call('PUT', 'scale/config', { stufe2: false, lager: false, leser: false });
  ok(off.body.level2 === false && off.body.stock === false && off.body.reader_key === null, 'old names switch off again');
  const both = await call('PUT', 'scale/config', { stufe2: false, level2: true });
  ok(both.body.level2 === true, 'old and new together: the new name wins');
  const fresh = await call('PUT', 'scale/config', { level2: false, stock: true, reader: true });
  ok(fresh.body.level2 === false && fresh.body.stock === true && !!fresh.body.reader_key, 'the new names work on their own');
  await call('PUT', 'scale/config', { stock: false, reader: false, level2: true });

  // ---- POST scale/rest: old 'waage' ----
  const A = (await call('POST', 'spools', { manufacturer: 'Sunlu', material: 'PETG', color: 'Weiß', weight_g: 1000, status: 'opened', remaining_g: 800, tare_g: 200 })).body;
  ok((await dev('POST', 'scale', { grams: 1000, scale: 'Werkstatt' })).status === 200, 'scale reports in with its name');
  await dev('POST', 'scale', { grams: 1000, scale: 'Lager' });
  const old = await call('POST', 'scale/rest', { spool_id: A.id, waage: 'Lager' });
  ok(old.status === 200 && old.body.job && old.body.job.scale === 'Lager' && old.body.job.waage === undefined, `old waage picks the scale (${JSON.stringify(old.body)})`);
  await call('POST', 'scale/rest/abbruch', {});
  ok((await call('POST', 'scale/rest', { spool_id: A.id })).status === 400, 'two scales and none chosen: 400 (nothing was guessed)');
  const created = await call('POST', 'scale/rest', { spool_id: A.id, scale: 'Werkstatt' });
  ok(created.status === 200 && created.body.job.scale === 'Werkstatt', 'the new name scale works as well');
  ok((await call('POST', 'scale/rest/abbruch', {})).status === 200 && (await call('GET', 'scale/rest')).body.job === null, 'old path part abbruch still ends the job (cancel)');
  await call('POST', 'scale/rest', { spool_id: A.id, scale: 'Werkstatt' });
  ok((await call('POST', 'scale/rest/bestaetigen', { nr: 1 })).status === 409, 'old path part bestaetigen reaches confirm (409: no result yet)');
  ok((await call('POST', 'scale/rest/confirm', { nr: 1 })).status === 409, 'new path part confirm: the same answer');
  ok((await call('POST', 'scale/rest/cancel', {})).status === 200, 'new path part cancel works');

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
