// A power strip that got a new address from the router: found by its MAC, everything moves along, and each move is reported.
import test from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { createStripsSearch } from '../../layerholm/lib/power/power-strips-search.js';

const MAC = 'AABBCCDDEEFF', HOUR = '2026-12-24T10';

/** App with one strip at 10.0.0.5, its meter, history and an unrelated strip; notify() remembers its keys for good like the real one. */
function world() {
  const db = new DatabaseSync(':memory:');
  db.exec(`CREATE TABLE settings (key TEXT PRIMARY KEY, value TEXT); CREATE TABLE power_meter (key TEXT PRIMARY KEY, wh REAL);
    CREATE TABLE power_log (hour TEXT, key TEXT, wh REAL, PRIMARY KEY (hour, key)); INSERT INTO power_meter VALUES ('10.0.0.5#0', 12), ('10.0.0.50#0', 7);
    INSERT INTO power_log VALUES ('${HOUR}', '10.0.0.5#0', 3), ('${HOUR}', '10.0.0.50#0', 4)`);
  const first = { power_strips: ['10.0.0.5', '10.0.0.50'], power_map: { '10.0.0.5#0': 'printer:1', '10.0.0.50#0': 'dryer' }, power_macs: { '10.0.0.5': MAC } };
  for (const [key, value] of Object.entries(first)) db.prepare('INSERT INTO settings VALUES (?, ?)').run(key, JSON.stringify(value));
  /** All settings, read anew. @returns {Record<string, any>} */
  const getSettings = () => Object.fromEntries(db.prepare('SELECT key, value FROM settings').all().map((r) => [r.key, JSON.parse(String(r.value))]));
  /** @type {string[]} */
  const sent = [];
  const keys = new Set();
  /** Stand-in: a key goes out once. @param {string} _type @param {string|null} key @param {{ text: string }} msg */
  const notify = (_type, key, msg) => { if (key && keys.has(key)) return; if (key) keys.add(key); sent.push(msg.text.split(' (')[0]); };
  /** Search as after a new start (no waiting time from an earlier search). */
  const search = () => createStripsSearch(/** @type {any} */ ({ db, getSettings, transaction: (/** @type {() => void} */ fn) => fn(), notify, psrc: {}, outlets: new Map(),
    stripErr: new Map(), powerConfig: () => ({ strips: getSettings().power_strips }) }));
  return { db, getSettings, sent, search };
}

test('a strip that changes its address takes everything along, and every move is reported, also back to an earlier address', async (t) => {
  const w = world();
  let now = '';
  t.mock.method(globalThis, 'fetch', async (/** @type {string} */ url) => {
    if (url === `http://${now}/shelly`) return new Response(JSON.stringify({ mac: 'aa:bb:cc:dd:ee:ff' }));
    throw new Error('nobody there');
  });
  for (const [from, to] of [['10.0.0.5', '10.0.0.9'], ['10.0.0.9', '10.0.0.5'], ['10.0.0.5', '10.0.0.9']]) {
    now = to;
    await w.search().findMovedStrip(from);
    const s = w.getSettings();
    assert.deepEqual(s.power_strips, [to, '10.0.0.50']);
    assert.deepEqual(s.power_map, { [`${to}#0`]: 'printer:1', '10.0.0.50#0': 'dryer' });
    assert.deepEqual(s.power_macs, { [to]: MAC });
    for (const table of ['power_meter', 'power_log']) {
      assert.deepEqual(w.db.prepare(`SELECT key FROM ${table}`).all().map((r) => r.key).sort(), ['10.0.0.50#0', `${to}#0`].sort());
    }
  }
  assert.deepEqual(w.sent, ['10.0.0.5 → 10.0.0.9', '10.0.0.9 → 10.0.0.5', '10.0.0.5 → 10.0.0.9']);
});

test('nobody has the MAC: nothing changes and nothing is reported', async (t) => {
  const w = world(), before = w.getSettings();
  t.mock.method(globalThis, 'fetch', async () => new Response(JSON.stringify({ mac: '112233445566' })));
  await w.search().findMovedStrip('10.0.0.5');
  assert.deepEqual(w.getSettings(), before);
  assert.deepEqual(w.sent, []);
});
