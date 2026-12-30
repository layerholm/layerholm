// Unit test: every message kind between app and gateway has a sender on one side and a reader on the other. The lists come from the code, so a new
// kind makes this test red until it gets a check here. Commands run with the real app function that builds them and the real gateway that reads them.
// The events are checked for a reader; their payloads are exercised by the gateway scripts (tests/gateway-*-test.mjs).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { fileURLToPath } from 'node:url';
import { createCommands } from '../../layerholm/gateway/lib/commands.js';
import { openDb } from '../../layerholm/gateway/lib/db.js';
import { createWishes } from '../../layerholm/gateway/lib/wishes.js';
import { createGatewayLink } from '../../layerholm/lib/gateway/gateway-link.js';
import { createFeaturesSend } from '../../layerholm/lib/gateway/gateway-features.js';
import { createSettingsSend } from '../../layerholm/lib/gateway/gateway-settings.js';
import { createGatewayEmergency } from '../../layerholm/lib/gateway/gateway-emergency.js';
import { createWishDelete, DELETED_TABLE } from '../../layerholm/lib/gateway/gateway-wish-delete.js';
import { offerOutStock } from '../../layerholm/lib/gateway/gateway-wish-form.js';
import { catalogForGateway } from '../../layerholm/lib/gateway/gateway-catalog.js';
import { tempDir } from '../../tools/temp-run.mjs';
import { nameKeyRegister } from '../../layerholm/lib/util/name-key.js';

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', '..', 'layerholm');
/** All .js files of a folder as one text. @param {string} dir */
const source = (dir) => fs.readdirSync(path.join(ROOT, dir)).filter((f) => f.endsWith('.js')).map((f) => fs.readFileSync(path.join(ROOT, dir, f), 'utf8')).join('\n');
const APP = source('lib/gateway'), GATEWAY = source('gateway/lib');
/** Sorted unique first groups. @param {string} text @param {RegExp} form */
const found = (text, form) => [...new Set([...text.matchAll(form)].map((m) => m[1]))].sort();
const SENT = found(APP, /\b(?:runCommand|command)\('([a-z]+(?:_[a-z]+)+)'/g);

/** The real gateway behind a client like the one of the app, with one guest (number 7) and one wish. */
function world() {
  const db = openDb(':memory:'), now = () => 1_800_000_000, seen = /** @type {string[]} */ ([]);
  db.prepare('INSERT INTO accounts (id, ext_id, name, name_lower, pass_hash, created_at) VALUES (?, ?, ?, ?, ?, ?)').run('k-anna', 7, 'Anna', 'anna', 'x', now());
  const wishes = createWishes({ db, nowSec: now });
  const { ref } = wishes.createWish({ kid: 'k-anna', name: 'Anna' }, { title: 'Vase', material: 'PLA' });
  const commands = createCommands({ db, nowSec: now, wishes });
  /** What the client of the app sends: the fields plus a command id. */
  const runCommand = async (/** @type {string} */ kind, /** @type {object} */ fields = {}) => {
    const answer = commands.runCommand(JSON.parse(JSON.stringify({ command_id: crypto.randomBytes(12).toString('base64url'), kind, ...fields })));
    seen.push(kind);
    return answer;
  };
  const link = createGatewayLink({ dir: tempDir('kinds-'), client: /** @type {any} */ ({ runCommand }) });
  const app = new DatabaseSync(':memory:');
  nameKeyRegister(app);
  app.exec(`CREATE TABLE settings (key TEXT PRIMARY KEY, value TEXT); CREATE TABLE spools (material TEXT, color TEXT, color_hex TEXT, status TEXT, is_sample INTEGER, lent_to TEXT);
    CREATE TABLE wishes (id INTEGER PRIMARY KEY, gateway_ref TEXT); CREATE TABLE sessions (user_id INTEGER); CREATE TABLE gateway_guests (user_id INTEGER,
    status TEXT, invitation_until INTEGER, ext_id INTEGER); ${DELETED_TABLE}`);
  app.prepare("INSERT INTO spools VALUES ('PLA', 'Schwarz', '#000000', 'open', 0, NULL)").run();
  app.prepare('INSERT INTO wishes VALUES (1, ?)').run(ref);
  /** First column of the first row in the database of the gateway. */
  const one = (/** @type {string} */ sql) => Object.values(db.prepare(sql).get() || {})[0];
  return { db, app, ref, seen, runCommand, link, one };
}
const HASH = 'a'.repeat(64);
/** One entry per command kind: how the app really sends it. @type {Record<string, (w: ReturnType<typeof world>) => unknown>} */
const SEND = {
  account_create_invitation: (w) => w.link.commands.invitation({ name: 'Ben', extId: 8, validUntil: 1_800_600_000 }),
  /** Invite first, then block. */
  invitation_block: async (w) => { await w.link.commands.invitationWithHash({ tokenHash: HASH, name: 'Ben', extId: 8, validUntil: 1_800_600_000 });
    await w.link.commands.blockInvitation(HASH); },
  /** Sign the guest in first, then sign them out. */
  sessions_end: async (w) => { w.db.prepare("INSERT INTO sessions VALUES ('t', 'k-anna', 1, 1, 1900000000, 0, 0)").run();
    await w.link.commands.sessionsEnd(7); },
  account_block: (w) => w.link.commands.block(7),
  /** Block first, then release. */
  account_release: async (w) => { await w.link.commands.block(7); await w.link.commands.release(7); },
  account_extend: (w) => w.link.commands.extend(7, 1_800_900_000),
  account_permanent: (w) => w.link.commands.permanent(7, true),
  access_reset_set: (w) => w.link.commands.accessResetSet(true),
  /** Switch the reset links on, then create one. */
  access_reset_create: async (w) => { await w.link.commands.accessResetSet(true);
    return w.link.commands.accessResetCreate({ extId: 7, tokenHash: HASH, validUntil: 1_800_003_600, createdBy: 'Chef' }); },
  /** Create a link first, then revoke it. */
  access_reset_revoke: async (w) => { await w.link.commands.accessResetSet(true);
    await w.link.commands.accessResetCreate({ extId: 7, tokenHash: HASH, validUntil: 1_800_003_600, createdBy: 'Chef' }); await w.link.commands.accessResetRevoke(7); },
  wish_for_guest: (w) => w.link.commands.wishForGuest({ extId: 7, requestId: 'ab12cd34ef', createdBy: 'Chef', imageIds: [], title: 'Hook', link: null,
    material: 'PLA', quantity: 2, note: null, purpose: null, wanted_by: null, colors: [{ name: 'Rot', hex: '#ff0000' }] }),
  wish_mark_workshop: (w) => w.link.commands.wishMarkWorkshop([w.ref]),
  account_delete: (w) => w.link.commands.purge(7),
  features_set: (w) => createFeaturesSend({ db: /** @type {any} */ (w.app), client: () => w, pickupOn: () => false, catalogOn: () => true, imagesOn: () => true,
    datesOn: () => true, multicolorOn: () => false }).dispatch(),
  settings_set: (w) => createSettingsSend({ client: () => w, getSettings: () => ({ biz_name: 'Workshop', guest_customers: '1', guest_imprint: 'Wir',
    guest_privacy_policy: 'Sparsam', backup_months: '3' }), log: (m) => assert.fail(m) }).dispatch(),
  /** Lock through the app. */
  emergency_lock: async (w) => {
    const emergency = createGatewayEmergency(/** @type {any} */ ({ db: w.app, HttpError: Error, featOn: () => true, settings: () => null,
      gateway: () => ({ status: () => ({ connected: true, emergency: false }), connection: { client: w } }) }));
    await emergency.lock('Chef');
  },
  /** Delete as the admin does. */
  wish_delete: async (w) => { const remove = createWishDelete({ db: /** @type {any} */ (w.app), client: () => /** @type {any} */ (w), log: () => {} });
    remove.onDeleted(1); await new Promise((r) => setImmediate(r)); },
  offer_set: (w) => w.runCommand('offer_set', offerOutStock(/** @type {any} */ (w.app))),
  catalog_set: (w) => w.runCommand('catalog_set', { catalog: catalogForGateway(/** @type {any} */ (w.app)) }),
};
/** What the gateway must hold afterwards: a command whose fields it does not understand is accepted all the same and changes nothing.
 * @type {Record<string, [string, unknown]>} */
const HOLDS = {
  account_create_invitation: ["SELECT name FROM invitations WHERE ext_id = 8", 'Ben'],
  invitation_block: ['SELECT active FROM invitations', 0],
  sessions_end: ['SELECT COUNT(*) FROM sessions', 0],
  account_block: ['SELECT status FROM accounts', 'blocked'],
  account_release: ['SELECT status FROM accounts', 'active'],
  account_extend: ['SELECT expires_at FROM accounts', 1_800_900_000],
  account_permanent: ['SELECT permanent FROM accounts', 1],
  access_reset_set: ["SELECT COUNT(*) FROM settings WHERE value = '1' AND key LIKE '%reset%'", 1],
  access_reset_create: ['SELECT active FROM reset_links', 1],
  access_reset_revoke: ['SELECT active FROM reset_links', 0],
  wish_for_guest: ["SELECT quantity FROM wishes WHERE title = 'Hook'", 2],
  wish_mark_workshop: ['SELECT COUNT(*) FROM workshop_wishes', 1],
  account_delete: ['SELECT COUNT(*) FROM accounts', 0],
  features_set: ["SELECT group_concat(value) FROM (SELECT value FROM settings WHERE key IN ('feature_dates', 'feature_multicolor') ORDER BY key)", '1,0'],
  settings_set: ["SELECT COUNT(*) FROM settings WHERE value IN ('Workshop', 'Wir', 'Sparsam')", 3],
  emergency_lock: ["SELECT COUNT(*) FROM settings WHERE key LIKE '%emergency%' AND value = '1'", 1],
  wish_delete: ['SELECT COUNT(*) FROM wishes', 0],
  offer_set: ["SELECT COUNT(*) FROM settings WHERE key = 'offer' AND value LIKE '%Schwarz%'", 1],
  catalog_set: ["SELECT COUNT(*) FROM settings WHERE key = 'catalog'", 1],
};

/** Known to the gateway without a sender in this app. */
const ONLY_READ = /** @type {string[]} */ ([]);

// source guard: contract of app and gateway. The list of kinds is read from the code so that a new command cannot go without a check in the table
test('every command the app sends has a check here', () => {
  assert.deepEqual(Object.keys(SEND).sort(), SENT);
});

// source guard: contract of app and gateway, the list comes from the code
test('every command the gateway knows is sent by the app or listed as only read', () => {
  const known = createCommands({ db: openDb(':memory:'), nowSec: () => 0 });
  const names = found(GATEWAY, /^ {4}([a-z]+(?:_[a-z]+)+)(?:\(|:)/gm).filter((kind) => {
    try { known.runCommand({ command_id: `probe-${kind}`.padEnd(16, '0'), kind }); return true; }
    catch (e) { return !/Unbekannter Befehl/.test(/** @type {Error} */ (e).message); }
  });
  assert.deepEqual(names, [...SENT, ...ONLY_READ].sort());
});

// source guard: false hit. Each command is built by the app code, sent to the gateway and its effect read from the database; only the list of kinds comes from the code
test('every command as the app builds it takes effect in the gateway', async () => {
  assert.deepEqual(Object.keys(HOLDS).sort(), SENT);
  for (const [kind, send] of Object.entries(SEND)) {
    const w = world();
    await send(w);
    assert.ok(w.seen.includes(kind), `${kind} was not sent or was refused`);
    assert.equal(w.one(HOLDS[kind][0]), HOLDS[kind][1], kind);
  }
});

const EVENTS = [...new Set([...found(GATEWAY, /(?:writeEvent|wishEvent)\(db, '([a-z_]+)'/g), ...found(GATEWAY, /write\(account, ref, '([a-z_]+)'/g)])].sort();

// source guard: contract of app and gateway, the list comes from the code
test('the app reads every kind of event the gateway writes', async () => {
  // two calls pass the kind on as a variable (wishEvent itself and write(account, ref, ...) in wishes.js); a new one must be taken into the list
  assert.equal(GATEWAY.match(/(?<!function )(?:writeEvent|wishEvent)\(db, (?!')/g)?.length, 2);
  assert.ok(EVENTS.length >= 11, EVENTS.join());
  for (const kind of EVENTS) {
    const read = /** @type {string[]} */ ([]);
    /** Notes that the capsule was asked for. */
    const link = createGatewayLink({ dir: tempDir('kinds-'), client: /** @type {any} */ ({ capsule: async () => { read.push('capsule'); return []; } }),
      /** Notes which part of the app took the event. */
      onAccount: () => read.push('account'), onWish: () => { read.push('wish'); }, onFile: () => read.push('file') });
    await link.handleEvent({ kind, account_id: 'k-anna', payload: { ext_id: 7, ref: 'W-1' } });
    assert.notDeepEqual(read, [], `${kind}: no part of the app takes it`);
  }
});
