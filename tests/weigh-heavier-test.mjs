// A spool that weighs clearly more than before: the scale books as before and keeps the old remainder for „undo“, the app is told what to ask.
// No note for a refill, an unknown remainder, another empty-spool weight, a small difference or with the tidy hints off. Mock scale, no device.
import './offline.mjs';
import crypto from 'node:crypto';
import { ok, startServer, client, setFeatures } from './helpers.mjs';
import { weighHeavierBy } from '../layerholm/lib/inventory/weigh-rules.js';

const S = await startServer(), call = client(S.H);
/** A request of the scale with its key. @param {string} key @param {Record<string, any>} body */
const weigh = async (key, body) => (await fetch(`${S.B}scale`, { method: 'POST', headers: { 'content-type': 'application/json', 'x-scale-key': key },
  body: JSON.stringify(body) })).json();
/** A spool with 320 g left and an empty spool of 200 g. @param {Record<string, any>} [more] */
const fresh = async (more) => (await call('POST', 'spools', { manufacturer: 'Sunlu', material: 'PETG', color: 'Rot', weight_g: 1000, status: 'opened',
  remaining_g: 320, tare_g: 200, ...more })).body;
/** The spool as stored. @param {number} id */
const spool = async (id) => (await call('GET', `spools/${id}`)).body;
/** Entries of „Wartet auf dich“ about heavier spools. */
const notes = async () => (await call('GET', 'waiting')).body.items.filter((i) => i.source === 'heavier');

/** The rule: from 50 g, for large spools 3 % of the full weight, nothing without a known remainder. */
function rule() {
  ok(weighHeavierBy(320, 370, 1000) === 0 && weighHeavierBy(320, 500, 1000) === 180, 'up to 50 g says nothing, 180 g does');
  ok(weighHeavierBy(1000, 1080, 3000) === 0 && weighHeavierBy(1000, 1100, 3000) === 100, 'a 3 kg spool allows 90 g');
  ok(weighHeavierBy(null, 900, 1000) === 0 && weighHeavierBy(undefined, 900, 1000) === 0, 'unknown remainder: nothing to compare');
}

/** Scale that books by itself: the note, undo and „fits“. @param {string} key */
async function automatic(key) {
  const a = await spool((await fresh()).id);
  const answer = await weigh(key, { grams: 700, url: `/S/${a.id}` });
  const after = await spool(a.id);
  ok(answer.booked === true && after.remaining_g === 500 && after.heavier_from === 320, `booked as before, old remainder kept: ${after.heavier_from}`);
  const list = await notes();
  ok(list.length === 1 && /180 g mehr/.test(list[0].text) && list[0].link === `#spool?id=${a.id}`, `waiting list: ${list[0]?.text}`);
  await call('PUT', `spools/${a.id}`, { remaining_g: after.heavier_from });
  const back = await spool(a.id);
  ok(back.remaining_g === 320 && back.heavier_from === null && !(await notes()).length, 'undo takes the old remainder back, the note goes');
  await weigh(key, { grams: 700, url: `/S/${a.id}` });
  await call('PUT', `spools/${a.id}`, { heavier_from: null });
  ok((await spool(a.id)).remaining_g === 500 && !(await notes()).length, '„fits“ keeps the weighed remainder');
}

/** The cases without a question. @param {string} key */
async function quiet(key) {
  const cases = [['refill', { refill: 1 }, 700], ['unknown remainder', { remaining_g: null }, 700], ['small difference', {}, 560]];
  for (const [what, more, grams] of cases) {
    const id = (await fresh(more)).id;
    await weigh(key, { grams, url: `/S/${id}` });
    ok((await spool(id)).heavier_from === null, `no note: ${what}`);
  }
  const changed = (await fresh()).id;
  await weigh(key, { grams: 520, url: `/S/${changed}` });
  await call('PUT', `spools/${changed}`, { tare_g: 100 });
  await weigh(key, { grams: 520, url: `/S/${changed}` });
  ok((await spool(changed)).heavier_from === null, 'no note: the empty-spool weight was changed since the last weighing');
}

/** The app is told before it saves: scale log and „weigh with scale“. @param {string} key */
async function asking(key) {
  await call('PUT', 'scale/config', { auto: false });
  const id = (await fresh()).id;
  await weigh(key, { grams: 700, url: `/S/${id}` });
  const row = (await call('GET', 'scale/log')).body[0];
  ok(row.more === 180 && !row.booked, `scale log: „Übernehmen“ knows the difference (${row.more})`);
  await call('POST', 'scale/rest', { spool_id: id });
  await weigh(key, { grams: 700 });
  const job = (await call('GET', 'scale/rest')).body.job;
  ok(job?.result?.more === 180, `weigh with scale: the result knows it (${job?.result?.more})`);
  await call('POST', 'scale/rest/confirm', { nr: job.result.nr });
  ok((await spool(id)).heavier_from === null, 'confirmed in the app: no note afterwards');
  await setFeatures(call, { tidy_hints: false });
  await call('PUT', 'scale/config', { auto: true });
  const off = (await fresh()).id;
  await weigh(key, { grams: 700, url: `/S/${off}` });
  ok((await spool(off)).heavier_from === null, 'tidy hints off: no note');
}

try {
  rule();
  await call('POST', 'auth/setup', { name: 'chef', password: crypto.randomBytes(9).toString('hex') });
  await setFeatures(call, { scale: true, waiting_list: true });
  const key = (await call('GET', 'scale/config')).body.key;
  await call('PUT', 'scale/config', { auto: true });
  await automatic(key);
  await quiet(key);
  await asking(key);
} finally {
  await S.stop();
}
