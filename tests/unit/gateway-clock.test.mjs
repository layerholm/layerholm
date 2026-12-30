// A gateway that refuses the signature because the clocks differ says only "not allowed"; the app names the clocks (f13c-8).
// Run: node --test tests/unit/
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createGatewayClient } from '../../layerholm/lib/gateway/gateway-client.js';

/** The message of a request refused with the given status by a gateway whose clock is off. @param {number} offSec @param {number} [status] */
async function refusal(offSec, status = 401) {
  const client = createGatewayClient({ address: 'https://gateway.invalid', key: 'k'.repeat(64),
    fetchFn: /** @type {any} */ (async () => new Response('{"error":"nicht erlaubt"}',
      { status, headers: { 'content-type': 'application/json', date: new Date(Date.now() + offSec * 1000).toUTCString() } })) });
  return client.events(0).then(() => '', (e) => e.message);
}

test('401 and clocks apart: the message says so', async () => {
  assert.match(await refusal(600), /Uhren von App und Gast-Zugang weichen um etwa 10 Minuten ab/);
  assert.match(await refusal(-3 * 3600), /3 Stunden/);
  assert.doesNotMatch(await refusal(5), /Uhr/);
  assert.doesNotMatch(await refusal(600, 403), /Uhr/);
});
