// A variety nobody wants to buy again is no shortage for the bot either: /knapp leaves it out of the list below the minimum stock.
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { startServer, client, ok, tempDir, waitUntil, TESTS } from './helpers.mjs';

const LOG = path.join(tempDir('tg-'), 'telegram.jsonl');
const S = await startServer({ args: [`--import=${pathToFileURL(path.join(TESTS, 'fake-telegram.mjs')).href}`], env: { LAYERHOLM_FAKE_TG: LOG, NO_BOT: '' } });
const call = client(S.H);
/** The answers of the bot to /knapp. */
const answers = () => (fs.existsSync(LOG) ? fs.readFileSync(LOG, 'utf8').split('\n').filter(Boolean).map((l) => JSON.parse(l).fields.text || '') : [])
  .filter((t) => t.includes('Unter Mindestbestand'));
let update = 0;
/** Send /knapp and give the answer. @returns {Promise<string>} */
async function tight() {
  const before = answers().length;
  fs.appendFileSync(`${LOG}.in`, `${JSON.stringify({ update_id: ++update, message: { message_id: update, date: Math.floor(Date.now() / 1000),
    chat: { id: 42, type: 'private' }, from: { id: 42 }, text: '/knapp' } })}\n`);
  await waitUntil(() => answers().length > before, 45000);
  return answers()[before] || '';
}

try {
  await call('POST', 'auth/setup', { name: 'chef', password: crypto.randomBytes(9).toString('hex') });
  for (const color of ['Rot', 'Blau']) {
    await call('POST', 'spools', { manufacturer: 'Acme', material: 'PLA', color, weight_g: 1000, status: 'new' });
    await call('PUT', 'sorts', { manufacturer: 'Acme', material: 'PLA', color, min_stock: 3 });
  }
  await call('PUT', 'notify/config', { channel: 'telegram', tg_token: `123456:${'a'.repeat(30)}`, tg_chat: '42' });
  const first = await tight(); // the bot starts after a few seconds
  ok(/Acme PLA Rot: 1 von 3/.test(first), "/knapp names the variety");
  const red = (await call('GET', 'order/suggest')).body.items.find((i) => i.color === 'Rot');
  await call('POST', 'order/stopped', { key: red.key, stopped: true });
  const after = await tight();
  ok(/Acme PLA Blau/.test(after) && !/Acme PLA Rot/.test(after), `/knapp leaves the stopped variety out: ${after.replace(/\n/g, ' | ')}`);
} finally {
  await S.stop();
}
