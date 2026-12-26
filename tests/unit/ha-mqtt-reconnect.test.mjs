// Home Assistant over MQTT with a broker on this machine that first refuses the login and later drops the connection.
// Run: node --test tests/unit/
import { test } from 'node:test';
import assert from 'node:assert/strict';
import net from 'node:net';
import { exporterOf } from './ha-exporter.mjs';

/** Wait until `fn` is true, at most 40 s. @param {() => unknown} fn */
const until = async (fn) => { for (let i = 0; i < 4000 && !fn(); i++) await new Promise((r) => setTimeout(r, 10)); assert.ok(fn(), String(fn)); };

/** A broker that refuses the first login and keeps what is published afterwards. */
async function strictBroker() {
  const b = { published: /** @type {string[]} */ ([]), connects: 0, client: /** @type {any} */ (null), server: net.createServer((s) => {
    b.client = s;
    b.connects += 1;
    s.on('error', () => {});
    s.on('data', (chunk) => {
      if (chunk[0] >> 4 !== 1) { b.published.push(chunk.toString('latin1')); return; }
      s.write(Buffer.from([0x20, 2, 0, b.connects === 1 ? 5 : 0])); // 5: not authorized
    });
  }) };
  await new Promise((r) => b.server.listen(0, '127.0.0.1', () => r(undefined)));
  return b;
}

test('a refused login is said in words; after a lost connection everything is announced anew', async () => {
  const b = await strictBroker();
  const { db, ha } = exporterOf(() => [{ id: 'stock', name: 'Bestand', state: 3, unit: 'Stk' }]);
  /** Status shown in the settings. */
  const status = () => /** @type {any} */ (ha.publicConfig()).status;
  try {
    ha.save({ enabled: true, mode: 'mqtt', host: '127.0.0.1', port: /** @type {any} */ (b.server.address()).port, pass: 'wrong', user: 'u' });
    await until(() => status().error);
    assert.equal(status().error, 'Nicht berechtigt: Benutzer im Broker freigeben');
    await until(() => b.published.some((a) => a.includes('layerholm/stock/state')));
    b.published.length = 0;
    b.client.destroy();
    await until(() => b.published.some((a) => a.includes('homeassistant/sensor/layerholm/stock/config')));
    assert.ok(status().ok, 'and the status is good again');
  } finally { ha.stop(); b.server.close(); db.close(); }
});

test('saved twice while the broker is still answering: one connection stays, not two', async () => {
  const open = new Set();
  const server = net.createServer((s) => {
    open.add(s);
    s.on('error', () => {});
    s.on('close', () => open.delete(s));
    s.once('data', () => setTimeout(() => s.write(Buffer.from([0x20, 2, 0, 0])), 300)); // a late answer: the second save falls into this time
    s.on('data', () => {});
  });
  await new Promise((r) => server.listen(0, '127.0.0.1', () => r(undefined)));
  const { db, ha } = exporterOf(() => []);
  try {
    const form = { enabled: true, mode: 'mqtt', host: '127.0.0.1', port: /** @type {any} */ (server.address()).port };
    ha.save(form);
    await until(() => open.size === 1);
    ha.save(form);
    await new Promise((r) => setTimeout(r, 900)); // both answers have arrived by now
    assert.equal(open.size, 1, `${open.size} connections to the broker`);
  } finally { ha.stop(); for (const s of open) s.destroy(); server.close(); db.close(); }
});
