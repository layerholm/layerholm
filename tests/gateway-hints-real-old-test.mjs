// Hint counters of the gateway (quota rows of kind hint): the keys in the database are English (throttle, throttle_account) and the counters
// arrive in the answer of /sync/events (protocol 11, key "hints"). The same data against the REAL previous gateway (German keys, protocol 9)
// and the way back are in tests/gateway-hints-real-old-legacy-test.mjs.
// Counter-check: before the failed logins the counters are 0.
// Run: node tests/gateway-hints-real-old-test.mjs
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { ok, tempDir } from './helpers.mjs';
import { accountPerCommand, guestRequest, run, sendCommand, start, sync } from './gateway-helpers.mjs';

const data = tempDir('lh-gateway-hints-');
run(data, {}, '--create-key');
const key = Buffer.from(JSON.parse(fs.readFileSync(path.join(data, 'sync-key.json'), 'utf8')).key, 'hex');
const gateway = await start(data);
ok(gateway.running, `the gateway runs (${gateway.log().trim().split('\n').pop()})`);

/** @returns {string[]} the keys of the hint counters, sorted */
function hintKeys() {
  const db = new DatabaseSync(path.join(data, 'gateway.db'), { readOnly: true });
  try { return db.prepare("SELECT key FROM quota WHERE kind = 'hint'").all().map((r) => String(r.key)).sort(); } finally { db.close(); }
}
/** @returns {Promise<{ throttle: number, throttleAccount: number }>} the counters as the app reads them */
async function counters() {
  const hints = JSON.parse((await sync(gateway.I, key, '/sync/events?since=0')).text).hints ?? {};
  return { throttle: Number(hints.throttle ?? 0), throttleAccount: Number(hints.throttle_account ?? 0) };
}
/** @param {string} kind @param {Record<string, unknown>} fields @returns {Promise<any>} answer of the command */
const command = async (kind, fields) => (await sendCommand(gateway.I, key, crypto.randomInt(1, 1e9), kind, fields)).data;

const asGuest = guestRequest(gateway.G);
await accountPerCommand(asGuest, command, 'Hint Guest', 4801);
const none = await counters();
ok(none.throttle === 0 && none.throttleAccount === 0, `no failed logins yet: counters are 0 (${JSON.stringify(none)})`);
for (let i = 0; i < 6; i += 1) await asGuest('POST', '/api/auth/login', { name: 'Hint Guest', password: 'wrong-wrong-1' });
const after = await counters();
ok(after.throttle >= 1 && after.throttleAccount >= 1, `the gateway counts the throttle (${JSON.stringify(after)})`);
await gateway.stop();
const keys = hintKeys();
ok(keys.includes('throttle') && keys.includes('throttle_account'), `database: English keys (${keys})`);
fs.rmSync(data, { recursive: true, force: true });
