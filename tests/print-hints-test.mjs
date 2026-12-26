// Hints in a queue entry (feature print_hints): strict input check, the hint goes out once when the progress is reached (local ntfy fake),
// a hint that is too late is skipped, a second copy gets the hints again, feature off = nothing, roles, old database without the column.
import http from 'node:http';
import path from 'node:path';
import crypto from 'node:crypto';
import { dropColumns } from './legacy/drop-columns.mjs';
import { waitUntil, ok, startServer, client, setFeatures } from './helpers.mjs';
import { statePolls, startFakeMoonraker, addFakePrinter, queueTestFile } from './fake-moonraker.mjs';

const hits = [];
const ntfy = http.createServer((req, res) => {
  let body = '';
  req.on('data', (c) => { body += c; });
  req.on('end', () => { hits.push(`${req.headers.title || ''} ${body}`); res.end('{}'); });
});
await new Promise((r) => ntfy.listen(0, '127.0.0.1', r));
const fake = await startFakeMoonraker('A');
const s = await startServer({ keepData: true });
const call = client(s.H);
const PW = crypto.randomBytes(9).toString('hex');
/** Wait until a condition holds (15 seconds at most). @param {() => boolean} cond @returns {Promise<boolean>} */
async function until(cond) {
  await waitUntil(cond, 15000, 250);
  return cond();
}
/** Number of hint messages that contain a text. @param {string} text @returns {number} */
function count(text) {
  return hits.filter((h) => h.includes(text)).length;
}
try {
  await call('POST', 'auth/setup', { name: 'chef', password: PW });
  await call('PUT', 'notify/config', { channel: 'ntfy', ntfy_server: `http://127.0.0.1:${ntfy.address().port}`, ntfy_topic: 'hints_test' });
  await addFakePrinter(call, 'Voron A', fake);
  const up = await queueTestFile(call, 0.4);
  const id = up.ids[0];
  /** Set the hints of the entry. @param {unknown} hints @param {string} [who] @returns {Promise<any>} */
  function put(hints, who) {
    return call('PUT', `planned/${id}`, { hints }, who);
  }
  // strict input
  for (const [bad, why] of [[[{ pct: 0, text: 'x' }], 'pct 0'], [[{ pct: 100, text: 'x' }], 'pct 100'], [[{ pct: 'lots', text: 'x' }], 'pct text'],
    [[{ pct: 50, text: '  ' }], 'empty text'], [[{ pct: 50, text: 'x'.repeat(81) }], 'text too long'],
    [[{ pct: 50, text: 'a' }, { pct: 50, text: 'b' }], 'double pct'], [Array.from({ length: 9 }, (_, i) => ({ pct: i + 1, text: 'x' })), '9 hints'],
    ['broken', 'not a list']]) {
    ok((await put(bad)).status === 400, `${why}: 400`);
  }
  ok((await call('GET', 'planned')).body.items[0].hints.length === 0, 'wrong input stores nothing');
  await call('POST', 'users', { name: 'looker', password: PW, role: 'view' });
  await call('POST', 'auth/login', { name: 'looker', password: PW }, 'v');
  ok((await put([{ pct: 30, text: 'x' }], 'v')).status === 403, 'view-only cannot set hints');
  const saved = await put([{ pct: 60, text: 'Pause-Hinweis' }, { pct: 30, text: 'Magnete einlegen' }]);
  ok(saved.status === 200, 'hints saved');
  const stored = (await call('GET', 'planned')).body.items[0].hints;
  ok(stored.length === 2 && stored[0].pct === 30 && stored[1].text === 'Pause-Hinweis', 'hints come back sorted by progress');

  // the print runs
  fake.progress = 0.1;
  await statePolls(fake, 3);
  ok(count('Magnete einlegen') === 0, 'at 10 % no hint yet');
  fake.progress = 0.34;
  ok(await until(() => count('Magnete einlegen') === 1), `at 34 % the 30 % hint goes out (${hits.length} messages)`);
  ok(count('Pause-Hinweis') === 0, 'the 60 % hint waits');
  await statePolls(fake, 3);
  ok(count('Magnete einlegen') === 1, 'the hint goes out only once');
  fake.progress = 0.65;
  ok(await until(() => count('Pause-Hinweis') === 1), 'at 65 % the 60 % hint goes out');
  ok(hits.some((h) => h.includes('30 %') && h.includes('Voron')) || hits.some((h) => h.includes('Holder')), 'title names the print');
  // stop the print: the next run starts again at 0 and gets the hints again (new job); a late hint (far behind) is skipped
  fake.progress = null;
  await statePolls(fake); // the app has seen the printer idle
  fake.progress = 0.95;
  await statePolls(fake, 3);
  ok(count('Magnete einlegen') === 1 && count('Pause-Hinweis') === 1, 'a print first seen at 95 %: hints at 30 % and 60 % are too late and skipped');

  // feature off
  await setFeatures(call, { print_hints: false });
  ok((await put([{ pct: 30, text: 'x' }])).status === 403, 'feature off: setting hints is 403');
  ok(!/TypeError|ReferenceError|SyntaxError/.test(s.log()), 'no program errors in the log');

  // old database without the column
  await s.stop();
  dropColumns(path.join(s.data, 'layerholm.db'), 'planned_prints', ['hints']);
  const again = await startServer({ data: s.data, keepData: false });
  try {
    const c2 = client(again.H);
    await c2('POST', 'auth/login', { name: 'chef', password: PW });
    const items = (await c2('GET', 'planned')).body.items;
    ok(items.length === 1 && items[0].hints.length === 0, 'old database without the column starts, entry has no hints');
    await setFeatures(c2, { print_hints: true });
    ok((await c2('PUT', `planned/${id}`, { hints: [{ pct: 10, text: 'again' }] })).status === 200, 'hints work after the column came back');
  } finally { await again.stop(); }
} catch (e) { ok(false, `${e.stack}`); }
finally {
  fake.srv.close(); ntfy.close();
  if (process.exitCode) console.log(s.log().slice(-2500));
  await s.stop();
  process.exit(process.exitCode || 0);
}
