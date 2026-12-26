// german-all: allow legacy names (stored texts and files that an older version wrote carry the German names, and the way back writes them again)
// Stored forms that carry names of the sync wire (layerholm/shared/sync-names.js): new texts are written with English names, old texts (German names, as the previous
// version wrote them) are still read. The state of the sent wish, the events in the gateway database, the capsule file of the app, the counters of the hints,
// the separation file of the gateway. Counter-checks: the old form is read into the English names, and the German name is gone inside.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { keysFromWire9, keysToWire9 } from '../../layerholm/shared/sync-names.js';
import { openDb } from '../../layerholm/gateway/lib/db.js';
import { writeEvent } from '../../layerholm/gateway/lib/helpers.js';
import { createHints, HINT_KINDS } from '../../layerholm/gateway/lib/hints.js';
import { readSelfTest, writeSeparation } from '../../layerholm/gateway/lib/self-test.js';
import { createInfo } from '../../layerholm/gateway/lib/info.js';
import { sentRead, sentText } from '../../layerholm/lib/gateway/gateway-sent.js';
import { hintsOut, selfTestOut, capsuleDecrypt, capsuleEncrypt } from '../../layerholm/lib/gateway/gateway-client.js';
import { createGatewayLink } from '../../layerholm/lib/gateway/gateway-link.js';
import { account, clientWithCapsules, eventRow, folder } from './gateway-stubs.mjs';
import { tempDir } from '../../tools/temp-run.mjs';

test('sent state of a wish: written with English names, a text of the previous version (German names) is read', () => {
  const state = { state: 'received', parts_done: 0, parts_total: 0, pickup_hint: null, appointment_day: null, appointment_time: null,
    appointment_by: null, appointment_state: null };
  const written = sentText(state);
  assert.ok(written.includes('"parts_done"') && !written.includes('teile_fertig'), 'the new text has English names');
  const previous = '{"stand":"received","teile_fertig":0,"teile_gesamt":0,"abhol_hinweis":null,"termin_tag":null,"termin_zeit":null,"termin_von":null,"termin_stand":null}';
  assert.deepEqual(sentRead(previous), state, 'an old text (German names) is read into the inside names');
  assert.deepEqual(sentRead(written), state, 'round trip');
  assert.equal(JSON.stringify(keysToWire9(state)), previous, 'the way back writes exactly the old text (so no wish is sent again)');
  assert.notEqual(written, previous, 'Gegenprobe: the new text differs from the old one');
  assert.equal(sentRead(previous).stand, undefined, 'the German name is gone inside');
  assert.deepEqual(sentRead('broken'), {}, 'unreadable text means nothing was sent');
});

test('events in the gateway database: the payload is stored with English names, an old payload is read', () => {
  const db = openDb(':memory:');
  const counters = { accounts: 1, invitations: 0, sessions: 2, wishes: 1, messages: 0, files: 3, photos: 1, guest_images: 2, login_log: 4 };
  const payload = { ext_id: 2, self: true, name: 'Kurz', counters };
  writeEvent(db, 'account_deleted', payload, 5);
  writeEvent(db, 'file_ready', { account_id: 'abc', ext_id: 7, ref: 'abcdefghijkl', file_id: '0123456789abcdef' }, 6);
  const rows = db.prepare('SELECT payload FROM events ORDER BY seq').all().map((r) => String(r.payload));
  assert.equal(rows[0], JSON.stringify(payload), 'the stored text has the English names');
  assert.equal(rows[1], '{"account_id":"abc","ext_id":7,"ref":"abcdefghijkl","file_id":"0123456789abcdef"}');
  const previous = '{"ext_id":2,"selbst":true,"name":"Kurz",'
    + '"zaehler":{"konten":1,"einladungen":0,"sitzungen":2,"wuensche":1,"nachrichten":0,"dateien":3,"fotos":1,"bilder":2,"anmeldeprotokoll":4}}';
  assert.deepEqual(keysFromWire9(JSON.parse(previous)), payload, 'an old text (German names) is read into the inside names');
  assert.equal(JSON.stringify(keysToWire9(payload)), previous, 'and the way back writes it again');
  assert.notEqual(rows[0], previous, 'Gegenprobe: without the translation the texts differ');
  assert.equal(db.prepare('SELECT account_id FROM events WHERE seq = 2').get().account_id, 'abc', 'the column of the table stays');
});

test('capsule file of the app: written with English names, a capsule of the previous version (German names) is read', async () => {
  const dir = folder();
  const link = createGatewayLink({ dir, client: clientWithCapsules([account()]) });
  await link.reconcile();
  const key = Buffer.from(fs.readFileSync(path.join(dir, 'gateway-capsule.key'), 'utf8').trim(), 'hex');
  const file = JSON.parse(fs.readFileSync(path.join(dir, 'gateway-capsules.json'), 'utf8'));
  const content = capsuleDecrypt(file['0123456789abcdef'].capsule, key);
  assert.deepEqual(Object.keys(content), ['pass_hash', 'password_strong', 'totp_secret', 'totp_last', 'recovery_hashes', 'status', 'expires_at', 'permanent']);
  assert.equal(link.capsuleFor('0123456789abcdef').password_strong, 1);
  const old = { ...file['0123456789abcdef'], capsule: undefined, kapsel: capsuleEncrypt(keysToWire9({ ...content, password_strong: 0, permanent: 1 }), key) };
  assert.ok('kennwort_stark' in /** @type {any} */ (keysToWire9(content)), 'the old content really has a German name');
  fs.writeFileSync(path.join(dir, 'gateway-capsules.json'), JSON.stringify({ '0123456789abcdef': old }));
  const again = createGatewayLink({ dir, client: clientWithCapsules([]) }).capsuleFor('0123456789abcdef');
  assert.deepEqual([again.password_strong, again.permanent], [0, 1], 'a capsule written by the previous version is read');
  assert.equal(again.kennwort_stark, undefined, 'Gegenprobe: the German name is gone inside');
});

test('deleted account: the counters reach the app with English names, an old event with German counters is read', async () => {
  const calls = [];
  const link = createGatewayLink({ dir: folder(), client: clientWithCapsules([]), onSelfDelete: (g) => calls.push(g) });
  await link.handleEvent(eventRow(1, 'account_deleted', null, { ext_id: 9, self: true, name: 'Kurz', counters: { accounts: 1, sessions: 3 } }));
  assert.deepEqual(calls.at(-1)?.counters, { accounts: 1, sessions: 3 });
  await link.handleEvent(eventRow(2, 'account_deleted', null, keysFromWire9({ ext_id: 8, selbst: true, name: 'Alt', zaehler: { konten: 2 } })));
  assert.deepEqual(calls.at(-1)?.counters, { accounts: 2 }, 'the counters of an old event are read');
  await link.handleEvent(eventRow(3, 'account_deleted', null, { ext_id: 7, expired: true, name: 'Alt' }));
  assert.equal(calls.at(-1)?.kind, 'expired', 'Gegenprobe: the other reason');
});

test('hint counters: stored under English words, the German word is no kind, a counter written by the previous version is added by the update step', () => {
  const db = openDb(':memory:');
  const hints = createHints({ db, nowSec: () => 1_800_000_000 });
  for (const kind of HINT_KINDS) hints.tally(kind);
  hints.tally('bremse');
  const stored = db.prepare("SELECT key, value FROM quota WHERE kind = 'hint' ORDER BY key").all().map((r) => [r.key, r.value]);
  assert.deepEqual(stored, [['heavy_fetch', 1], ['scan_error', 1], ['throttle', 1], ['throttle_account', 1], ['virus', 1]], 'the old word is no kind');
  assert.deepEqual(hints.current(), { throttle: 1, scan_error: 1, throttle_account: 1, virus: 1, heavy_fetch: 1 });
  assert.deepEqual(hintsOut({ throttle: 3, scan_error: -1, x: 1 }), { throttle: 3, scan_error: 0, throttle_account: 0, virus: 0, heavy_fetch: 0 });
  assert.equal(hintsOut({ bremse: 3 }).throttle, 0, 'Gegenprobe: a German name inside is not taken');
});

test('separation file of the gateway: written with English keys, a file with the old keys and words is read', () => {
  const dir = tempDir('lh-names-sep-');
  try {
    const config = { dataFolder: dir, appDataDirs: [dir] };
    writeSeparation(config, { result: 'ok', checked: 1, reason: '' }, 5_000);
    assert.equal(fs.readFileSync(path.join(dir, 'separation.json'), 'utf8'), '{"result":"ok","checked_at":5}');
    assert.deepEqual(readSelfTest(config, { permission: undefined }), { permission_system: false, separation: 'ok', checked_at: 5, clamd: 'off' });
    fs.writeFileSync(path.join(dir, 'separation.json'), '{"ergebnis":"lesbar","geprueft_am":9}');
    const old = readSelfTest(config, { permission: undefined });
    assert.deepEqual([old.separation, old.checked_at], ['readable', 9], 'a file written by the previous version is read');
    fs.writeFileSync(path.join(dir, 'separation.json'), '{"ergebnis":"made_up"}');
    assert.equal(readSelfTest(config, { permission: undefined }).separation, 'unknown', 'Gegenprobe: an unknown word is not taken');
    const full = { permission_system: true, separation: 'ok', checked_at: 2, clamd: 'on' };
    assert.deepEqual(selfTestOut(full), full);
    assert.equal(selfTestOut({ trennung: 'ok' }).separation, 'unknown', 'Gegenprobe: a German name inside is not taken');
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});

test('information for the guest (Art. 15): the keys are English inside, the old German keys are the wire names of protocol 9', () => {
  const db = openDb(':memory:');
  db.prepare("INSERT INTO accounts (id, ext_id, name, name_lower, pass_hash, created_at) VALUES ('k1', 7, 'Anna', 'anna', 'x', 1)").run();
  const inner = createInfo({ db }).forAccount('ext-7');
  assert.ok('failed_attempts_counted' in inner && 'open_events' in inner && 'loose_files' in inner && 'loose_photos' in inner, 'inside the names are English');
  const wire9 = /** @type {any} */ (keysToWire9(inner));
  assert.ok('fehlversuche_gezaehlt' in wire9 && 'offene_ereignisse' in wire9 && 'lose_dateien' in wire9 && 'lose_fotos' in wire9, 'protocol 9 has the German names');
  assert.deepEqual(Object.keys(wire9).filter((k) => /[a-z]+_(?:files|photos|events|counted)/.test(k)), [], 'no English name is left on protocol 9');
});
