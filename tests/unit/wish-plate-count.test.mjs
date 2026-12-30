// A print recorded by hand for a wish with several pieces can say how many were on the plate. Good parts count on the wish; failed, reprint and
// "good after all" use that number.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { startServer, client, setFeatures } from '../helpers.mjs';
import { goodPieces } from '../../layerholm/lib/inventory/product-stock.js';

/** A server with one accepted wish of `qty` pieces and its project. */
async function start(qty = 12) {
  const S = await startServer(), api = client(S.H);
  await api('POST', 'auth/setup', { name: 'boss', password: 'Test-pass-4711x' });
  await setFeatures(api, { wishes: true, reprint_missing: true });
  await api('POST', 'wishes', { title: 'Knopf', qty });
  await api('PUT', 'wishes/1', { status: 'accepted' });
  const project = (await api('POST', 'wishes/1/project')).body.project_id;
  /** Record a print by hand. @param {Record<string, any>} more */
  const record = async (more) => (await api('POST', 'prints', { name: 'Versuch', date: new Date().toISOString().slice(0, 10), items: [], project_id: project, ...more })).body;
  /** State of the wish: pieces done and status. */
  const wish = async () => { const w = (await api('GET', 'wishes')).body.items[0]; return { done: w.parts[0].done_qty, status: w.status }; };
  /** Rows as done and given up, plus the status. */
  const row = async () => { const w = (await api('GET', 'wishes')).body.items[0]; return [w.parts[0].done_qty, w.parts[0].given_up, w.status]; };
  return { S, api, record, wish, row };
}
/** Delete a print and return what brings it back. @param {any} api @param {number} id */
const remove = async (api, id) => (await api('DELETE', `prints/${id}`)).body.trash_id;
/** Copies of the open queue entries. */
const entries = async (/** @type {any} */ S) => {
  const { DatabaseSync } = await import('node:sqlite');
  const db = new DatabaseSync(`${S.data}/layerholm.db`);
  try { return db.prepare('SELECT qty FROM planned_prints WHERE done = 0').all().map((r) => r.qty); } finally { db.close(); }
};

test('a failed print with the plate count asks for exactly those pieces again, and "good after all" counts all of them', async () => {
  const { S, api, record, wish } = await start();
  try {
    const p = await record({ result: 'failed', parts_total: 12 });
    const [q] = (await api('GET', 'reprints')).body.questions;
    assert.equal(q.missing, 12);
    const again = (await api('POST', `reprints/${p.id}`, { again: true })).body;
    assert.equal(again.file_missing, false, 'there never was a file, so none is missed');
    assert.deepEqual(await entries(S), [12]);
    assert.equal((await wish()).done, 0);
    await api('PUT', `prints/${p.id}`, { result: 'good' });
    assert.equal((await wish()).done, 12);
    assert.deepEqual(await entries(S), []);
  } finally { await S.stop(); }
});

test('deleting a failed print with a plate count takes back only what "yes" added', async () => {
  const { S, api, record, wish } = await start();
  try {
    const p = await record({ result: 'failed', parts_total: 6 });
    await api('POST', `reprints/${p.id}`, { again: true });
    assert.deepEqual(await entries(S), [12]);
    assert.equal((await api('DELETE', `prints/${p.id}`)).status, 200);
    assert.equal((await wish()).done, 0);
    assert.deepEqual(await entries(S), []);
  } finally { await S.stop(); }
});

test('without a plate count a failed print stays one piece', async () => {
  const { S, api, record } = await start();
  try {
    const p = await record({ result: 'failed' });
    await api('POST', `reprints/${p.id}`, { again: true });
    await api('PUT', `prints/${p.id}`, { result: 'good' });
    assert.ok(p.id);
    assert.equal((await api('GET', 'wishes')).body.items[0].parts[0].done_qty, 1);
  } finally { await S.stop(); }
});

test('the plate count alone says nothing about good pieces for the stock', () => {
  const row = { review: 0, success: 0, parts_total: 12, parts_ok: null, good: null, qty: 3, print_rows: 1 };
  assert.deepEqual(goodPieces(row), { count: 0, waiting: false });
  assert.deepEqual(goodPieces({ ...row, parts_ok: 6 }), { count: 1, waiting: false });
});

test('good parts of a plate count on the wish; deleting, restoring and a new number move exactly them', async () => {
  const { S, api, record, row } = await start();
  try {
    const p = await record({ result: 'good', parts_total: 6 });
    assert.deepEqual(await row(), [6, 0, 'accepted']);
    const trash = await remove(api, p.id);
    assert.deepEqual(await row(), [0, 0, 'accepted']);
    assert.equal((await api('POST', `trash/${trash}/restore`)).status, 200);
    assert.deepEqual(await row(), [6, 0, 'accepted']);
    await api('PUT', `prints/${p.id}`, { parts_total: 4 });
    assert.deepEqual(await row(), [4, 0, 'accepted']);
    await api('PUT', `prints/${p.id}`, { result: 'failed' });
    assert.deepEqual(await row(), [0, 0, 'accepted']);
    await api('PUT', `prints/${p.id}`, { result: 'flawed' });
    assert.deepEqual(await row(), [4, 0, 'accepted']);
  } finally { await S.stop(); }
});

test('the last pieces print the wish, taking a print away opens it again', async () => {
  const { S, api, record, row } = await start();
  try {
    const first = await record({ result: 'good', parts_total: 6 });
    await record({ name: 'Rest', result: 'good', parts_total: 12 });
    assert.deepEqual(await row(), [12, 0, 'printed']);
    await remove(api, first.id);
    assert.deepEqual(await row(), [6, 0, 'accepted']);
  } finally { await S.stop(); }
});

test('"wish is done" after a counted print adds only the rest', async () => {
  const { S, api, record, row } = await start();
  try {
    const p = await record({ result: 'good', parts_total: 6 });
    await api('PUT', 'wishes/1', { status: 'printed' });
    assert.deepEqual(await row(), [12, 0, 'printed']);
    await remove(api, p.id);
    assert.deepEqual(await row(), [6, 0, 'accepted']);
  } finally { await S.stop(); }
});

test('partly good counts the good ones; "do not print again" takes the lost ones off the open ones', async () => {
  const { S, api, record, row } = await start();
  try {
    const p = await record({ result: 'partial', parts_ok: 4, parts_total: 6 });
    assert.deepEqual(await row(), [4, 0, 'accepted']);
    await api('POST', `reprints/${p.id}`, { again: false });
    assert.deepEqual(await row(), [4, 2, 'accepted']);
    await api('PUT', `prints/${p.id}`, { parts_ok: 5 });
    assert.deepEqual(await row(), [5, 1, 'accepted']);
    const trash = await remove(api, p.id);
    assert.deepEqual(await row(), [0, 0, 'accepted']);
    await api('POST', `trash/${trash}/restore`);
    assert.deepEqual(await row(), [5, 1, 'accepted']);
  } finally { await S.stop(); }
});

test('a failed plate that is not printed again, then rated good after all', async () => {
  const { S, api, record, row } = await start();
  try {
    await record({ result: 'good', parts_total: 6 });
    const p = await record({ result: 'failed', parts_total: 6 });
    await api('POST', `reprints/${p.id}`, { again: false });
    assert.deepEqual(await row(), [6, 6, 'printed']);
    await api('PUT', `prints/${p.id}`, { result: 'good' });
    assert.deepEqual(await row(), [12, 0, 'printed']);
  } finally { await S.stop(); }
});

test('the reminder in the queue and the guest follow the counted parts', async () => {
  const S = await startServer(), api = client(S.H);
  try {
    await api('POST', 'auth/setup', { name: 'boss', password: 'Test-pass-4711x' });
    await setFeatures(api, { wishes: true });
    await api('POST', 'wishes', { title: 'Knopf', qty: 12 });
    await api('POST', 'wishes/1/plan', {});
    const project = (await api('POST', 'wishes/1/project')).body.project_id;
    const date = new Date().toISOString().slice(0, 10);
    /** Record a good plate of n parts. @param {number} n */
    const record = async (n, name = 'Versuch') => {
      const body = { name, date, items: [], project_id: project, result: 'good', parts_total: n };
      return (await api('POST', 'prints', body)).body;
    };
    const p = await record(6);
    assert.deepEqual(await entries(S), [6]);
    assert.equal((await api('GET', 'wishes')).body.items[0].parts[0].done_qty, 6);
    await record(6, 'Rest');
    assert.deepEqual(await entries(S), []);
    assert.equal((await api('GET', 'wishes')).body.items[0].status, 'printed');
    await remove(api, p.id);
    assert.deepEqual(await entries(S), [6]);
    assert.equal((await api('GET', 'wishes')).body.items[0].status, 'accepted');
  } finally { await S.stop(); }
});

test('without a number of parts a good print leaves the wish as it was', async () => {
  const { S, record, row } = await start();
  try {
    await record({ result: 'good' });
    assert.deepEqual(await row(), [0, 0, 'accepted']);
  } finally { await S.stop(); }
});

test('good, then failed with "print again", then good: the reprint neither counts twice nor stays', async () => {
  const { S, api, record, row } = await start();
  try {
    const p = await record({ result: 'good', parts_total: 6 });
    await api('PUT', `prints/${p.id}`, { result: 'failed' });
    await api('POST', `reprints/${p.id}`, { again: true });
    assert.deepEqual(await row(), [0, 0, 'accepted']);
    assert.deepEqual(await entries(S), [12]);
    await api('PUT', `prints/${p.id}`, { result: 'good' });
    assert.deepEqual(await row(), [6, 0, 'accepted']);
    assert.deepEqual(await entries(S), []);
    await api('PUT', `prints/${p.id}`, { result: 'failed' });
    assert.deepEqual(await row(), [0, 0, 'accepted']);
  } finally { await S.stop(); }
});

test('"print again" after the whole wish was given up opens the lost pieces, never an entry of none', async () => {
  for (const [qty, over, want] of /** @type {[number, Record<string, any>, any[]][]} */ ([[1, { result: 'partial', parts_ok: 1, parts_total: 2 }, [0, 0, 'accepted']],
    [3, { result: 'failed', parts_total: 2 }, [0, 1, 'accepted']]])) {
    const { S, api, record, row } = await start(qty);
    try {
      const first = await record({ result: 'failed', parts_total: qty });
      await api('POST', `reprints/${first.id}`, { again: false });
      assert.deepEqual(await row(), [0, qty, 'accepted']);
      const second = await record({ name: 'Rest', ...over });
      await api('POST', `reprints/${second.id}`, { again: true });
      assert.deepEqual(await row(), want);
      assert.deepEqual(await entries(S), [qty - want[1]]);
      assert.equal((await api('GET', 'reprints')).body.questions.length, 0);
      await remove(api, second.id);
      assert.equal((await row())[0], 0, 'a deleted lost print adds nothing');
    } finally { await S.stop(); }
  }
});
