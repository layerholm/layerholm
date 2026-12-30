// What waits for the workshop and what the guest is told (audit run 16, p16e): labels of the disclosure per section, "link still usable", the red number
// (appointment proposal, withdrawal, late change), the privacy texts, the kept draft, the material sentence and the wishes page per role.

import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';
import { DatabaseSync } from 'node:sqlite';
import { openDb } from '../../layerholm/gateway/lib/db.js';
import { createInfo } from '../../layerholm/gateway/lib/info.js';
import { guestInfo, infoText } from '../../layerholm/gateway/lib/info-guest.js';
import { infoCheck } from '../../layerholm/lib/gateway/gateway-info.js';
import { wishesWaiting, withdrawnProjects } from '../../layerholm/lib/guests/wish-attention.js';
import { cut, source, iconHtml } from './browser-source.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..', 'layerholm');
/** Text of a file of the app. */
const read = (/** @type {string} */ f) => fs.readFileSync(path.join(ROOT, f), 'utf8');
const NOW = 1_800_000_000;

/** Gateway database with one account and every kind of data the disclosure can name. */
function fullDb() {
  const db = openDb(':memory:');
  db.exec(`INSERT INTO accounts (id, ext_id, name, name_lower, pass_hash, strong_password, created_at, last_login) VALUES ('00000000000000a1', 7,
      'Anna', 'anna', 'x', 1, ${NOW}, ${NOW});
    INSERT INTO invitations (token_hash, name, ext_id, valid_until, account_expires_at, used_at) VALUES ('t1', 'Anna', 7, ${NOW + 3600}, ${NOW + 9999}, ${NOW});
    INSERT INTO sessions VALUES ('s1', '00000000000000a1', ${NOW}, ${NOW}, ${NOW + 60}, 1, 0);
    INSERT INTO wishes (ref, account_id, title, link, colors, material, quantity, note, purpose, catalog_answers, proposal, wish_until, pickup_note, ready_at,
      appointment_day, appointment_time, appointment_by, appointment_state, reject_reason, parts, created_at, updated_at)
      VALUES ('w1', '00000000000000a1', 'Vase', 'https://example.org/v', '[{"name":"Rot","hex":"#ff0000"}]', 'PETG', 2, 'Notiz', 'outdoor', '{"place":"outside"}',
      '{"follow_up":false,"ranking":[{"kind":"PETG","points":3}],"suggestion":"PETG","alternatives":["ASA"],"justification":"Weil."}', '2027-02-01', 'Klingeln', ${NOW},
      '2027-01-15', '14:00', 'guest', 'proposed', 'Grund', '[{"qty":1,"material":"PLA","color":"Rot","color_hex":"#ff0000","done_qty":0}]', ${NOW}, ${NOW});
    INSERT INTO messages (wish_ref, sender, text, created_at) VALUES ('w1', 'guest', 'Hallo', ${NOW});
    INSERT INTO files (id, account_id, wish_ref, original_name, size, sha256, scan_status, path, created_at, collected_at)
      VALUES ('f1', '00000000000000a1', 'w1', 'vase.stl', 5, 'h', 'clean', 'p', ${NOW}, ${NOW}), ('f2', '00000000000000a1', NULL, 'lose.stl', 5, 'h', 'clean', 'q', ${NOW}, NULL);
    INSERT INTO wish_photos VALUES ('w1', 'image/png', x'00', 'h', 1, ${NOW});
    INSERT INTO guest_images VALUES ('g1', '00000000000000a1', 'w1', NULL, 'image/png', x'00', 'h', 1, 2, 3, ${NOW}), ('g2', '00000000000000a1',
      NULL, NULL, 'image/png', x'00', 'h', 1, 2, 3, ${NOW});
    INSERT INTO ip_log (time, kind, address, ext_id) VALUES (${NOW}, 'login_ok', '192.0.2.1', 7);`);
  return db;
}
/** The disclosure of the full database, as the guest gets it. */
const DISCLOSURE = () => guestInfo({ raw: createInfo({ db: fullDb(), nowSec: () => NOW }).forAccount('00000000000000a1'), workshop: 'W', contact: '',
  deleteDays: 30, ipDays: 7, zone: 'Europe/Berlin', nowSec: NOW });

/** The label functions of the guest page in a sandbox. */
function guestNames() {
  const text = source('../gateway/public/guest.js');
  const code = `${text.slice(text.indexOf('const GUEST_REPORT_NAMES'), text.indexOf('function guestReportValue'))}
    ({ name: guestReportName, ask: (q) => { guestReportQuestions = q; } })`;
  return vm.runInNewContext(code, {});
}

/** Every (section, key) of the disclosure. */
function pairs(value, parent = '', out = []) {
  if (Array.isArray(value)) value.forEach((v) => pairs(v, parent, out));
  else if (value && typeof value === 'object') for (const [k, v] of Object.entries(value)) { out.push([parent, k]); pairs(v, k, out); }
  return out;
}

test('p16e M1: the page labels every key of every section, and a key means what its section says', () => {
  const names = guestNames();
  names.ask([{ id: 'place', text: 'Wo wird das Teil eingesetzt?', answers: [] }]);
  const data = DISCLOSURE();
  const all = pairs(data).filter(([, k]) => !/_readable$/.test(k) && k !== 'created'); // the page shows "created" as "Stand:"
  const unknown = all.filter(([parent, k]) => {
    const label = names.name(k, parent);
    return !label || label === k.charAt(0).toUpperCase() + k.slice(1).replace(/_/g, ' ') && !['Name', 'Link', 'Material', 'Text'].includes(label);
  });
  assert.deepEqual(unknown, [], 'keys without their own label');
  const expected = { 'messages.sender': 'Von', 'messages.created_at': 'Gesendet am', 'sessions.valid_until': 'Anmeldung gültig bis', 'invitations.valid_until': 'Link gültig bis',
    'files.name': 'Dateiname', 'ranking.kind': 'Material', 'ranking.points': 'Punkte', 'catalog_answers.place': 'Wo wird das Teil eingesetzt?', 'colors.name': 'Farbe' };
  for (const [key, label] of Object.entries(expected)) assert.equal(names.name(...key.split('.').reverse()), label, key);
  assert.ok(all.some(([p, k]) => p === 'messages' && k === 'created_at'), 'the full disclosure has messages');
});

test('p16e M1: the text version labels by section as well', () => {
  const text = infoText(DISCLOSURE());
  assert.match(text, /Gesendet am:/);
  assert.match(text, /Anmeldung gültig bis:/);
  assert.match(text, /Link gültig bis:/);
});

test('p16e M2: a used or expired invitation link is not usable, in the gateway and in the app view', () => {
  const info = createInfo({ db: fullDb(), nowSec: () => NOW }).forAccount('00000000000000a1');
  assert.equal(Number(info.invitations[0].active), 0, 'used');
  const open = fullDb();
  open.exec('UPDATE invitations SET used_at = NULL');
  assert.equal(Number(createInfo({ db: open, nowSec: () => NOW }).forAccount('00000000000000a1').invitations[0].active), 1, 'still open');
  assert.equal(Number(createInfo({ db: open, nowSec: () => NOW + 7200 }).forAccount('00000000000000a1').invitations[0].active), 0, 'expired');
  const used = { name: 'Anna', valid_until: Math.floor(Date.now() / 1000) + 3600, active: 1, used_at: 1 };
  const view = /** @type {any} */ (infoCheck({ account: null, invitations: [used], sessions: [], wishes: [] }));
  assert.equal(view.invitations[0].active, false, 'the app computes it too, for an older gateway');
});

// source guard: texts, the short privacy note is one constant that both pages show
test('p16e M5: recipients and the short text name files, photos and notification services, and claim no "nobody else"', () => {
  const short = source('../gateway/public/guest.js').match(/const GUEST_PRIVACY_SHORT = ([\s\S]*?);\n/)?.[1] ?? '';
  const recipients = String(DISCLOSURE().recipients);
  for (const text of [short, recipients]) {
    assert.match(text, /Fotos/);
    assert.match(text, /Telegram, ntfy, E-Mail oder Webhooks/);
    assert.doesNotMatch(text, /Sonst niemand|nichts an Dritte/);
  }
});

// source guard: texts, the two copies of the material sentence say the same
test('p16e N2: the PETG sentence compares heat resistance the right way round', () => {
  for (const file of ['gateway/lib/material-choice.js', 'shared/material-choice.js']) {
    assert.match(read(file), /PETG: 'hält mehr Wärme aus als PLA/, file);
  }
});

/** App database with the columns the rule reads. */
function appDb() {
  const db = new DatabaseSync(':memory:');
  db.exec(`CREATE TABLE wishes (id INTEGER PRIMARY KEY, status TEXT, seen INTEGER, guest_hint TEXT, appointment_by TEXT, appointment_state TEXT,
    workshop_read_until INTEGER, project_id INTEGER);
    CREATE TABLE wish_messages (id INTEGER PRIMARY KEY, wish_id INTEGER, sender TEXT);`);
  return db;
}

test('p16e M3/M4: the red number counts proposals, withdrawals, late changes and unread messages until someone has seen them', () => {
  const db = appDb();
  db.exec(`INSERT INTO wishes VALUES (1, 'printed', 0, NULL, 'guest', 'proposed', 0, NULL), (2, 'withdrawn', 0, 'withdrawn', NULL, NULL, 0, 5),
    (3, 'accepted', 0, 'late', NULL, NULL, 0, NULL), (4, 'accepted', NULL, NULL, NULL, NULL, 0, NULL), (5, 'collected', 1, NULL, NULL, NULL, 0, NULL);
    INSERT INTO wish_messages VALUES (1, 4, 'guest'), (2, 5, 'workshop');`);
  assert.equal(wishesWaiting(db, true), 4);
  assert.equal(wishesWaiting(db, false), 3, 'without the pickup feature the proposal is not shown');
  db.exec('UPDATE wishes SET seen = 1 WHERE id IN (2, 3); UPDATE wishes SET workshop_read_until = 1 WHERE id = 4');
  assert.equal(wishesWaiting(db, true), 1);
  assert.deepEqual([...withdrawnProjects(db)], [5], 'the project still says so after it was seen');
});

test('the red number without a gateway so far: the pickup columns are missing, the count still answers', () => {
  const db = appDb();
  db.exec("ALTER TABLE wishes DROP COLUMN appointment_by; ALTER TABLE wishes DROP COLUMN appointment_state; INSERT INTO wishes (id, status) VALUES (1, 'new')");
  assert.equal(wishesWaiting(db, true), 1);
});

/** public/print-wishes.js in a sandbox for one kind of account. */
function wishPageFor(who) {
  /** Text as it is (no markup in these tests). */
  const esc = (t) => String(t ?? '');
  const ctx = vm.createContext({ iconHtml, ROUTES: {}, esc, CALIB_COLOR_WARN: '', CALIB_COLOR_GOOD: '', CALIB_COLOR_BAD: '', console, feat: () => true,
    store: { get: (_k, d) => d, set: Boolean }, cssCol: (c) => c, me: { id: 1, role: who }, viewerOnly: () => who === 'view' });
  vm.runInContext(read('public/legacy/old-names.js'), ctx);
  vm.runInContext(read('public/print-wishes.js'), ctx);
  return ctx;
}

test('p16e M3/M4: the page counts the same way; a withdrawn card stays closed until opened and names the reason', () => {
  const ctx = wishPageFor('admin');
  const counts = vm.runInContext('wishCounts', ctx), isOpen = vm.runInContext('wishIsOpen', ctx);
  const proposed = { id: 1, status: 'printed', appointment_by: 'guest', appointment_state: 'proposed', title: 'A', qty: 1, user_name: 'Anna' };
  const gone = { id: 2, status: 'withdrawn', guest_hint: 'withdrawn', seen: 0, unread_messages: 1, title: 'B', qty: 1, user_name: 'Ben', messages: [] };
  assert.equal(counts(proposed), true);
  assert.equal(counts(gone), true);
  assert.equal(isOpen(gone), false);
  assert.equal(counts({ ...gone, seen: 1, unread_messages: 0 }), false);
  assert.match(ctx.wishHeadHtml(proposed, false, true), /Anna schlägt einen Termin vor/);
  assert.match(ctx.wishHeadHtml(gone, false, true), /Ben hat zurückgezogen/);
});

test('p16e per role: a proposal counts only for the admin, who alone confirms it; the others read who does', () => {
  const proposed = { id: 1, status: 'printed', appointment_by: 'guest', appointment_state: 'proposed', title: 'A', qty: 1, user_name: 'Anna' };
  for (const [role, counts] of [['admin', true], ['workshop', false], ['view', false]]) {
    assert.equal(vm.runInContext('wishCounts', wishPageFor(role))(proposed), counts, role);
  }
  assert.match(wishPageFor('workshop').wishHeadHtml(proposed, false, true), /Anna schlägt einen Termin vor · ein Admin bestätigt ihn/);
  assert.doesNotMatch(wishPageFor('admin').wishHeadHtml(proposed, false, true), /ein Admin bestätigt/);
});

test('p16e N6: the wishes page links to "Gäste" only for the admin and offers entering only to who may; "Nur ansehen" gets no write form', () => {
  /** The empty wishes page. */
  const page = (who) => wishPageFor(who).wishWishesPageHtml([], []);
  assert.match(page('admin'), /href="#guests"[\s\S]*Du kannst auch selbst/);
  assert.doesNotMatch(page('workshop'), /#guests/);
  assert.match(page('workshop'), /id="w-new"/);
  assert.doesNotMatch(page('view'), /#guests|Du kannst auch selbst|id="w-new"/);
  const w = { id: 3, status: 'accepted', status_label: 'Angenommen', title: 'C', qty: 1, created_at: '2026-12-01T10:00:00Z', messages: [] };
  assert.equal(wishPageFor('view').wishWriteHtml(w), '');
});

// source guard: link contract, the pages read the flags the app sends; their effect is run in guest-attention-gateway-test and guest-attention-edge-test
test('p16e M4: queue entry, project row, board card and dialog say that the guest withdrew', () => {
  assert.match(read('public/queue.js'), /it\.wish\?\.withdrawn \? `<div class="notice warn small">✖ Gast hat zurückgezogen/);
  assert.match(read('public/projects.js'), /p\.wish_withdrawn \? ' <span class="pill">✖ Gast hat zurückgezogen/);
  assert.match(read('public/sales.js'), /p\.wish_withdrawn \?/);
});

/** Storage as in the browser: its keys are own properties. */
const storage = () => Object.create({ getItem(k) { return this[k] ?? null; }, setItem(k, v) { this[k] = String(v); }, removeItem(k) { delete this[k]; } });

test('p16e N1: the text of an unfinished wish outlives the tab, per account and for 30 days, without files', () => {
  const t = read('gateway/public/guest-new.js');
  const names = ['GUEST_REQUEST_BYTES', 'GUEST_HEX', 'GUEST_REQUEST_FORM', 'GUEST_DRAFT', 'GUEST_DRAFT_KEEP_MS'];
  /** The constants the draft functions use. */
  const consts = names.map((n) => t.match(new RegExp(`const ${n} = [^\\n]*\\n`))[0]).join('');
  const functions = ['guestRequestId', 'guestEmptyDraft', 'guestDraftSave', 'guestDraftExpire', 'guestDraftSweep', 'guestDraftKept', 'guestDraftRead', 'guestDraftDelete']
    .map((n) => cut(t, `function ${n}`)).join('\n');
  const local = storage();
  let now = NOW * 1000;   const sandbox = { crypto: globalThis.crypto, localStorage: local, sessionStorage: storage(), Date: { now: () => now } };
  const f = vm.runInNewContext(`${consts}let guestE = null, guestOwner = '';\n${functions}
    ({ save: (o, e) => { guestOwner = o; guestE = { ...guestEmptyDraft(), ...e }; guestDraftSave(); },
      read: (o) => { guestOwner = o; return guestDraftRead(); }, drop: guestDraftDelete })`, sandbox);
  f.save('Anna', { title: 'Vase', file: { id: 'f' }, images: [{ id: 'i' }] });
  sandbox.sessionStorage.removeItem('guestWishDraft'); // the tab is closed, this is what it leaves
  const kept = f.read('Anna');
  assert.equal(kept.title, 'Vase');
  assert.deepEqual([kept.file, kept.images.length], [null, 0]);
  assert.equal(f.read('Ben').title, '', 'another account gets nothing');
  now += 31 * 24 * 3600 * 1000;
  assert.equal(f.read('Anna').title, '', 'gone after 30 days');
  assert.deepEqual(Object.keys(local), []);
  f.save('Anna', { title: 'Haken' });
  f.drop();
  assert.deepEqual(Object.keys(local), [], 'deleted on sign-out and submit');
});

// source guard: texts, plain words on the privacy page
test('p16e: privacy page says in plain words where the Pforte is reachable and what happens to the database', () => {
  const text = read('gateway/public/privacy-text.js');
  assert.doesNotMatch(text, /der im Internet erreichbar ist|…-wal/);
  assert.match(text, /nur im Heimnetz/);
  assert.match(text, /höchstens 30 Tage/);
});
