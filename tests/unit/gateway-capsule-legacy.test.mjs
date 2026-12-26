// german-all: allow legacy names (old capsule file form: field "kapsel" and German keys inside the encrypted content, read as data)
// Account capsule file: written with English names, read in both forms (the form before p2 uses the field "kapsel" and German keys inside).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { createGatewayLink, capsuleKey } from '../../layerholm/lib/gateway/gateway-link.js';
import { capsuleDecrypt, capsuleEncrypt } from '../../layerholm/lib/gateway/gateway-client.js';
import { account } from './gateway-stubs.mjs';
import { tempDir } from '../../tools/temp-run.mjs';

const ID = 'aaaaaaaaaaaaaaaa';

/** Link over a fresh data folder whose gateway holds one account. @returns {{ dir: string, link: ReturnType<typeof createGatewayLink> }} */
function linkWithAccount() {
  const dir = tempDir('lh-capsule-legacy-');
  const client = { capsule: async () => [account({ account_id: ID, name: 'Mia', ext_id: 5 })] };
  return { dir, link: createGatewayLink({ dir, client: /** @type {any} */ (client) }) };
}

test('capsule file: new form has the field "capsule" and English keys inside', async () => {
  const { dir, link } = linkWithAccount();
  await link.reconcile();
  const entry = JSON.parse(fs.readFileSync(path.join(dir, 'gateway-capsules.json'), 'utf8'))[ID];
  assert.equal(typeof entry.capsule, 'string');
  assert.equal(entry.kapsel, undefined, 'counter-check: no old field is written');
  const key = capsuleKey(path.join(dir, 'gateway-capsule.key'));
  assert.ok('password_strong' in capsuleDecrypt(entry.capsule, key), 'English keys inside the encrypted content');
});

test('capsule file: the form before p2 (field "kapsel", German keys inside) is still read', async () => {
  const { dir, link } = linkWithAccount();
  await link.reconcile();
  const file = path.join(dir, 'gateway-capsules.json');
  const key = capsuleKey(path.join(dir, 'gateway-capsule.key'));
  const entry = JSON.parse(fs.readFileSync(file, 'utf8'))[ID];
  const inner = capsuleDecrypt(entry.capsule, key);
  const old = { ...inner, kennwort_stark: inner.password_strong };
  delete old.password_strong;
  fs.writeFileSync(file, JSON.stringify({ [ID]: { ext_id: entry.ext_id, name: entry.name, kapsel: capsuleEncrypt(old, key) } }));
  const second = createGatewayLink({ dir, client: /** @type {any} */ ({}) });
  assert.equal(second.capsuleFor(ID).password_strong, inner.password_strong, 'German key inside is read as the English name');
  assert.deepEqual(second.accounts().map((a) => a.name), ['Mia']);
});
