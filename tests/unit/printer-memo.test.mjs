// Note slip per printer: written with date and name, ticked off without losing the text, roles, old entries in the old column.
import test from 'node:test';
import assert from 'node:assert/strict';
import { startServer, client, setFeatures, lineRead } from '../helpers.mjs';

/**
 * Server with an admin and one printer whose notes column already holds a text.
 * @returns {Promise<{ S: any, call: any, id: number, memo: () => Promise<any> }>}
 */
async function withOldEntry() {
  const S = await startServer({ keepData: true });
  const call = client(S.H);
  await call('POST', 'auth/setup', { name: 'chef', password: 'admin-password-1234' });
  const id = (await call('POST', 'printers', { name: 'Alt', notes: 'Garantie bis 2027' })).body.id;
  /** Slip of the printer on the tile. */
  const memo = async () => (await call('GET', 'printer/list')).body.find((/** @type {{ id: number }} */ p) => p.id === id).memo;
  return { S, call, id, memo };
}

/**
 * Signed-in client of a new account.
 * @param {any} S server
 * @param {any} admin client of the admin
 * @param {string} userRole
 * @returns {Promise<any>}
 */
async function account(S, admin, userRole) {
  const login = { name: `${userRole}-user`, password: `${userRole}-password-1234` };
  await admin('POST', 'users', { ...login, role: userRole });
  const call = client(S.H);
  await call('POST', 'auth/login', login);
  return call;
}

test('write, tick off and keep the text', async () => {
  const { S, call, id, memo } = await withOldEntry();
  try {
    /** Stored columns of the printer. */
    const stored = () => lineRead(S.data, 'SELECT notes, notes_done FROM printers WHERE id = ?', id);
    assert.deepEqual(await memo(), { text: 'Garantie bis 2027', at: '', by: '' }, 'an old entry shows without date and name');
    assert.equal((await call('POST', 'printer/note', { id, text: '  ' })).status, 400);
    assert.equal((await call('POST', 'printer/note', { id, text: 'x'.repeat(501) })).status, 400);
    assert.equal((await call('POST', 'printer/note', { id, text: 'Linke Düse tauschen' })).status, 200);
    const written = await memo();
    assert.deepEqual([written.text, written.by, /^\d{4}-/.test(written.at)], ['Linke Düse tauschen', 'chef', true]);
    assert.match(JSON.stringify((await call('GET', 'log?level=info')).body), /vorher: Garantie bis 2027/, 'the replaced text stays in the log');
    assert.equal((await call('POST', 'printer/note', { id, done: true, seen: 'something else' })).status, 409, 'another device wrote a new one');
    assert.equal((await call('POST', 'printer/note', { id, done: true, seen: 'Linke Düse tauschen' })).status, 200);
    assert.equal(await memo(), null);
    assert.deepEqual([stored().notes, !!stored().notes_done], ['Linke Düse tauschen', true], 'ticked off, not deleted');
    await call('PUT', `printers/${id}`, { notes: 'Neu aus einem Skript' });
    assert.deepEqual(await memo(), { text: 'Neu aus einem Skript', at: '', by: '' }, 'a change elsewhere opens a fresh slip');
    await call('PUT', `printers/${id}`, { name: 'Alt 2' });
    assert.equal((await memo()).text, 'Neu aus einem Skript');
  } finally { await S.stop(); }
});

test('view only reads, workshop writes, switched off nothing shows', async () => {
  const { S, call, id, memo } = await withOldEntry();
  try {
    const viewer = await account(S, call, 'view');
    const hand = await account(S, call, 'workshop');
    assert.equal((await viewer('POST', 'printer/note', { id, text: 'x' })).status, 403);
    assert.equal((await hand('POST', 'printer/note', { id, text: 'Riemen' })).status, 200);
    assert.equal((await memo()).by, 'workshop-user');
    await setFeatures(call, { printer_memo: false });
    assert.equal(await memo(), null);
    assert.equal((await call('POST', 'printer/note', { id, text: 'x' })).status, 403);
  } finally { await S.stop(); }
});
