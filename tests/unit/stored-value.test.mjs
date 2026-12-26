// sec21: "Rückgängig" and the goods receipt write values from the request past the table fields. Each has to fit its column, and the page
// shows dates and lid numbers without markup. Run: node --test tests/unit/stored-value.test.mjs
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import { trashServer } from '../trash-helpers.mjs';
import { fitColumn } from '../../layerholm/lib/util/stored-value.js';

const EVIL = '<img src=x onerror=alert(1)>';
let world;
before(async () => { world = await trashServer({ undo: true, sealed: true, lent: true, drying: true }); });
after(() => world.server.stop());

test('a value fits its column or becomes empty', () => {
  assert.equal(fitColumn('TEXT', 'opened_at', '2026-12-26'), '2026-12-26');
  assert.equal(fitColumn('TEXT', 'updated_at', '2026-12-26T10:11:12.123Z'), '2026-12-26T10:11:12.123Z');
  assert.equal(fitColumn('TEXT', 'created_at', '2026-12-26 10:11:12'), '2026-12-26 10:11:12');
  for (const bad of [EVIL, `2026-12-26${EVIL}`, {}, [], true]) assert.equal(fitColumn('TEXT', 'opened_at', bad), null);
  assert.equal(fitColumn('INTEGER', 'cap_no', 7), 7);
  assert.equal(fitColumn('INTEGER', 'sealed', true), 1);
  for (const bad of [EVIL, '7', Infinity, {}]) assert.equal(fitColumn('INTEGER', 'cap_no', bad), null);
  assert.equal(fitColumn('TEXT', 'notes', 'a <b>'), 'a <b>');
});

test('"Rückgängig" puts true values back and writes no markup into dates and numbers', async () => {
  const written = [];
  for (const field of ['opened_at', 'emptied_at', 'unpacked_at', 'airtight_since', 'missing_at', 'lent_at', 'lent_until', 'dried_at']) {
    const s = await world.add({ lent_to: 'Erna', lent_at: '2026-12-01', dried_at: '2026-12-01' });
    const undo = (await world.must('PUT', `spools/${s.id}`, { status: 'empty', lent_to: null, dried_at: '2026-12-20', _undo: true })).undo;
    undo[0].was[field] = EVIL;
    const answer = await world.call('POST', 'spools/undo', { items: undo });
    assert.equal(answer.status, 200, `${field}: ${JSON.stringify(answer.body)}`);
    if (/<img/.test(JSON.stringify(world.inDb((db) => db.prepare('SELECT * FROM spools WHERE id = ?').get(s.id))))) written.push(field);
  }
  assert.deepEqual(written, []);
  const t = await world.add({ status: 'new', remaining_g: null });
  const good = (await world.must('PUT', `spools/${t.id}`, { status: 'opened', _undo: true })).undo;
  assert.equal((await world.must('POST', 'spools/undo', { items: good })).restored, 1);
  assert.equal((await world.spool(t.id)).status, 'new');
});

test('the goods receipt brings lid, extra grams and logs back, but no markup in numbers and dates', async () => {
  const line = { kind: 'spool', manufacturer: 'A', material: 'PLA', color: 'Rot', weight_g: 1000, qty: 1, price: '20', price_mode: 'unit' };
  /** Book one spool with what the line kept. @param {object} keep */
  const book = (keep) => world.must('POST', 'receipt', { date: '2026-12-01', shop: 'Shop', items: [{ ...line, keep }] });
  await book({ cap_no: EVIL, weigh_g: EVIL, logs: { dry_log: [{ date: EVIL, minutes: EVIL }, { date: '2026-12-02', minutes: 60, temp: EVIL }, null] } });
  await book({ cap_no: 77, weigh_g: 12.5, logs: { dry_log: [{ date: '2026-12-03', minutes: 90, source: 'manual' }] } });
  const { spools, logs } = world.inDb((db) => ({
    spools: db.prepare("SELECT * FROM spools WHERE manufacturer = 'A' ORDER BY id").all(),
    logs: db.prepare("SELECT date, minutes, temp FROM dry_log WHERE spool_id IN (SELECT id FROM spools WHERE manufacturer = 'A') ORDER BY id").all(),
  }));
  assert.equal(spools.length, 2);
  assert.doesNotMatch(JSON.stringify([spools, logs]), /<img/);
  assert.deepEqual(spools.map((s) => [s.cap_no, s.weigh_g]), [[null, null], [77, 12.5]]);
  assert.deepEqual(logs.map((l) => [l.date, l.minutes, l.temp]), [['2026-12-02', 60, null], ['2026-12-03', 90, null]]);
});

test('a date on the page never holds markup', () => {
  // source guard: fmtDate is a function of the browser page; it is run here with the values an old database may still hold
  const code = fs.readFileSync(new URL('../../layerholm/public/basics.js', import.meta.url), 'utf8').match(/^const fmtDate = .*$/m)[0];
  const fmtDate = vm.runInNewContext(`${code}; fmtDate`);
  assert.equal(fmtDate('2026-12-26'), '26.12.2026');
  assert.equal(fmtDate(null), '–');
  assert.doesNotMatch(fmtDate(EVIL), /[<>"'&]/);
});
