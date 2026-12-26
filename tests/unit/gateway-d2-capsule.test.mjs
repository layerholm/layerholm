// Audit run 11, round 2 (f2-1): block, unblock, extend and make permanent report an event konto_geaendert to the app so that it updates the capsule.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { openDb } from '../../layerholm/gateway/lib/db.js';
import { createCommands } from '../../layerholm/gateway/lib/commands.js';
import { withStateOfApp } from '../../layerholm/lib/gateway/gateway-rebuild-steps.js';
import { DatabaseSync } from 'node:sqlite';

test('f2-1: jeder der vier Konto-Befehle schreibt ein Ereignis konto_geaendert (Gegenprobe: unbekannte Nummer schreibt keines)', () => {
  const db = openDb(':memory:');
  db.prepare("INSERT INTO accounts (id, ext_id, name, name_lower, pass_hash, created_at) VALUES ('k1', 7, 'Anna', 'anna', 'x', 1)").run();
  const b = createCommands({ db, nowSec: () => 1_800_000_000 });
  let n = 0;
  /** Send a command with a running number to the gateway. */
  const send = (kind, fields) => b.runCommand({ command_id: `b${n++}-abcdefgh`, kind, ...fields });
  /** Events konto_geaendert in order. */
  const events = () => db.prepare("SELECT account_id, payload FROM events WHERE kind = 'account_changed' ORDER BY seq").all();
  assert.equal(events().length, 0);
  send('account_block', { ext_id: 7 });
  send('account_release', { ext_id: 7 });
  send('account_extend', { ext_id: 7, expires_at: 1_900_000_000 });
  send('account_permanent', { ext_id: 7, permanent: true });
  const e = events();
  assert.equal(e.length, 4);
  assert.ok(e.every((z) => z.account_id === 'k1' && JSON.parse(z.payload).ext_id === 7));
  send('account_block', { ext_id: 99 });
  assert.equal(events().length, 4, 'ein unbekanntes Konto erzeugt kein Ereignis');
});

test('f2-1: withStateOfApp legt den Stand der App über die Kapsel (aktiv, gesperrt), lässt andere Zustände und fremde Gäste unberührt', () => {
  const db = new DatabaseSync(':memory:');
  db.exec(`CREATE TABLE gateway_guests (user_id INTEGER PRIMARY KEY, status TEXT, expires_at INTEGER, permanent INTEGER);
    INSERT INTO gateway_guests VALUES (1, 'blocked', 500, 0), (2, 'active', NULL, 1), (3, 'deleting', 5, 0), (4, 'invited', 5, 0)`);
  /** Capsule payload of an active account. */
  const capsule = (id) => ({ ext_id: id, status: 'active', expires_at: 100, permanent: 0 });
  assert.deepEqual(withStateOfApp(db, capsule(1)), { ext_id: 1, status: 'blocked', expires_at: 500, permanent: 0 });
  assert.deepEqual(withStateOfApp(db, capsule(2)), { ext_id: 2, status: 'active', expires_at: 100, permanent: 1 }, 'ohne Frist in der App bleibt die der Kapsel');
  assert.deepEqual(withStateOfApp(db, capsule(3)), capsule(3));
  assert.deepEqual(withStateOfApp(db, capsule(4)), capsule(4));
  assert.deepEqual(withStateOfApp(db, capsule(9)), capsule(9), 'Gegenprobe: ohne Zeile in der App gilt die Kapsel');
});

test('f2-2: /sync/state nimmt die erweiterte Fassung (Farben, Notiz, Zweck, Wunschtermin) an und schreibt sie; Gegenprobe: ungültige Farbe und alte Fassung', async () => {
  const { createWishSync } = await import('../../layerholm/gateway/lib/wish-sync.js');
  const db = openDb(':memory:');
  db.prepare("INSERT INTO accounts (id, ext_id, name, name_lower, pass_hash, created_at) VALUES ('k1', 7, 'Anna', 'anna', 'x', 1)").run();
  const ref = 'abcdefghijkl';
  db.prepare("INSERT INTO wishes (ref, account_id, title, colors, quantity, note, purpose, wish_until, created_at, updated_at) "
    + "VALUES (?, 'k1', 'Vase', '[{\"name\":\"Rot\",\"hex\":null}]', "
    + "1, 'alt', 'deko', '2027-01-01', 1, 1)").run(ref);
  const s = createWishSync({ db, nowSec: () => 1_800_000_000 });
  /** Row of the wish from the gateway database. */
  const line = () => db.prepare('SELECT * FROM wishes WHERE ref = ?').get(ref);
  s.state({ ref, state: 'accepted', edition: { title: 'Vase', link: null, material: null, quantity: 1 } });
  assert.equal(line().note, 'alt', 'alte Fassung ohne neue Felder lässt Notiz und Farben unberührt');
  s.state({ ref, edition: { title: 'Vase', link: null, material: null, quantity: 1, colors: [{ name: 'Blau', hex: '#0000ff' }], note: 'Werkstatt', purpose: 'outdoor',
    wanted_by: '2027-02-02' } });
  const z = line();
  assert.deepEqual([JSON.parse(z.colors), z.note, z.purpose, z.wish_until], [[{ name: 'Blau', hex: '#0000ff' }], 'Werkstatt', 'outdoor', '2027-02-02']);
  assert.throws(() => s.state({ ref, edition: { title: 'Vase', link: null, material: null, quantity: 1, colors: [{ name: 'X', hex: 'red' }] } }), /Farbcode/);
  assert.throws(() => s.state({ ref, edition: { title: 'Vase', link: null, material: null, quantity: 1, purpose: 'nix' } }), /Einsatzzweck/);
  s.state({ ref, edition: { title: 'Vase', link: null, material: null, quantity: 1, colors: [], note: null, purpose: null, wanted_by: null } });
  const empty = line();
  assert.deepEqual([empty.colors, empty.note, empty.purpose, empty.wish_until], ['[]', null, null, null], 'null und leer löschen den Wert');
});

test('f2-3: eine wartende Selbstlöschung steht beim Vormerken schon auf der Löschliste (Gegenprobe: eine sofortige trägt sich erst über guestRemove ein)', async () => {
  const { createGatewayGuestDeleter } = await import('../../layerholm/lib/gateway/gateway-guest-delete.js');
  const db = new DatabaseSync(':memory:');
  db.exec('CREATE TABLE users (id INTEGER PRIMARY KEY, name TEXT, role TEXT); CREATE TABLE sessions (user_id INTEGER);'
    + ' CREATE TABLE wishes (id INTEGER PRIMARY KEY, user_id INTEGER)');
  for (let i = 1; i <= 5; i += 1) db.exec(`INSERT INTO users VALUES (${i}, 'Guest${i}', 'guest')`);
  const list = /** @type {Array<[number, string]>} */ ([]);
  const removed = /** @type {number[]} */ ([]);
  /** Remove guest: only remember the number. */
  const remove = (id) => { removed.push(id); };
  /** Put guest on the deletion list: remember number and name. */
  const remember = (id, name) => { list.push([id, name]); };
  const f = createGatewayGuestDeleter({ db, getSettings: () => ({}), transaction: (fn) => fn(), guestRemove: remove, rememberList: remember });
  /** Report five self-deletions in a row. */
  const results = [1, 2, 3, 4, 5].map((i) => f({ extId: i, name: `Guest${i}` }));
  assert.deepEqual(results, ['deleted', 'deleted', 'deleted', 'waiting', 'waiting']);
  assert.deepEqual(list, [[4, 'Guest4'], [5, 'Guest5']], 'nur die wartenden stehen schon auf der Liste');
  assert.deepEqual(removed, [1, 2, 3]);
});

test('bk2-c1: nach dem Löschen gibt es den Wunsch nicht mehr, also auch Link, Notiz und gateway_sent nicht', async () => {
  const { guestDataRemove } = await import('../../layerholm/lib/guests/guest-data.js');
  const db = new DatabaseSync(':memory:');
  db.exec(`CREATE TABLE users (id INTEGER PRIMARY KEY, name TEXT, role TEXT);
    CREATE TABLE sessions (token TEXT, user_id INTEGER);
    CREATE TABLE projects (id INTEGER PRIMARY KEY, name TEXT, notes TEXT, person TEXT);
    CREATE TABLE wish_messages (id INTEGER PRIMARY KEY, wish_id INTEGER, sender TEXT, text TEXT, created_at TEXT);
    CREATE TABLE wishes (id INTEGER PRIMARY KEY, user_id INTEGER, user_name TEXT, title TEXT, status TEXT, project_id INTEGER, planned_id INTEGER, photo TEXT, file_name TEXT,
      file_size INTEGER, file_state TEXT, file_note TEXT, note TEXT, link TEXT, answer TEXT, purpose TEXT, guest_reply TEXT,
      guest_reply_at TEXT, gateway_ref TEXT, gateway_sent TEXT);
    INSERT INTO users VALUES (1, 'Quirinus', 'guest');
    INSERT INTO wishes (id, user_id, user_name, title, status, note, link, gateway_ref, gateway_sent)
      VALUES (1, 1, 'Quirinus', 'Vase', 'accepted', 'meine Notiz', 'https://example.invalid/Quirinus-Link', 'abcdefghijkl',
        '{"state":"finished","edition":{"title":"Vase","link":"https://example.invalid/Quirinus-Link","note":"meine Notiz"}}'),
      (2, NULL, 'Other', 'Foreign', 'accepted', NULL, 'https://example.invalid/other', 'mnopqrstuvwx', '{"edition":{"link":"https://example.invalid/other"}}')`);
  guestDataRemove(db, '/tmp/nowhere', 1);
  assert.equal(db.prepare('SELECT COUNT(*) AS n FROM wishes WHERE id = 1').get().n, 0, 'der Wunsch ist ganz weg (Entscheidung 10.12.), also auch gateway_sent');
  assert.ok(String(db.prepare('SELECT gateway_sent AS g FROM wishes WHERE id = 2').get().g).includes('other'), 'Gegenprobe: ein fremder Wunsch bleibt unberührt');
});
