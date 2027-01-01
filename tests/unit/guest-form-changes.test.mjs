// A guest's wish, account and rebuild when the workshop changes something in between: question catalog, colors, second factor, message kinds.
// Every test is red without the change it describes (counter-check against f6e1211d in the report).

import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { webcrypto } from 'node:crypto';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { openDb } from '../../layerholm/gateway/lib/db.js';
import { setSetting } from '../../layerholm/gateway/lib/helpers.js';
import { createWishes } from '../../layerholm/gateway/lib/wishes.js';
import { createAccounts } from '../../layerholm/gateway/lib/accounts.js';
import { createSessions } from '../../layerholm/gateway/lib/sessions.js';
import { createThrottle } from '../../layerholm/gateway/lib/throttle.js';
import { hashPassword } from '../../layerholm/gateway/lib/password-hash.js';
import { createRebuild } from '../../layerholm/gateway/lib/rebuild.js';
import { refTable, wishPayloadsFor } from '../../layerholm/lib/gateway/gateway-rebuild-data.js';
import { wishesTransfer } from '../../layerholm/lib/gateway/gateway-rebuild-wishes.js';
import { extractCommit } from '../legacy/old-commit.mjs';
import { wishDatabase } from './wishes-db.helpers.mjs';
import { account } from './gateway-account.helpers.mjs';
import { source, cut, guestHeadSource } from './browser-source.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const PUBLIC = path.join(ROOT, 'layerholm', 'gateway', 'public');
/** The state before these changes: its gateway knows no kind of a message in a rebuild. */
const BEFORE = 'f6e1211d';
const T0 = 1_800_000_000;
const PW = 'Lila-Pinguin-Tanzt-77!';

/** Element of a mini DOM with what the guest pages use. @param {string} tag @param {string} [text] @param {string} [cssClass] @returns {any} */
function el(tag, text = '', cssClass = '') {
  /** @type {any} */
  const node = {
    tag, textContent: text, className: cssClass, id: '', value: '', checked: false, type: '', open: false, dataset: {}, style: {}, kids: [], attr: {}, on: {},
    /** Mini DOM: add children. */
    append(...k) { node.kids.push(...k); },
    /** Mini DOM: replace children. */
    replaceChildren(...k) { node.kids = [...k]; },
    /** Mini DOM: set attribute. */
    setAttribute(n, v) { node.attr[n] = v; },
    /** Mini DOM: remove attribute. */
    removeAttribute(n) { delete node.attr[n]; },
    hasAttribute(n) { return n in node.attr; },
    /** Mini DOM: keep the listener. */
    addEventListener(n, f) { node.on[n] = f; },
    /** Mini DOM: nothing to focus. */
    focus() {},
    /** Mini DOM: ticked inputs below. */
    querySelectorAll() { return every(node).filter((e) => e.tag === 'input' && e.checked); },
  };
  return node;
}
/** All descendants. @param {any} node @returns {any[]} */
const every = (node) => node.kids.flatMap((k) => [k, ...every(k)]);

/** The wish form of the guest in a sandbox; `options` is what GET /api/wishes/options answers. @param {any} options @param {any} draft @returns {any} */
function form(options, draft) {
  const ctx = vm.createContext({ crypto: webcrypto, guestEl: el,
    /** Field stand-in: a bare input. */
    guestField: (id, _label, _type, _auto, card) => { const i = el('input'); i.id = id; card.append(i); return i; } });
  vm.runInContext(fs.readFileSync(path.join(PUBLIC, 'guest-new.js'), 'utf8'), ctx);
  ctx.input = { options, draft };
  vm.runInContext('guestOpt = input.options; guestE = { ...guestEmptyDraft(), ...input.draft };', ctx);
  return ctx;
}
/** Value in the sandbox. @param {any} ctx @param {string} code @returns {any} */
const run = (ctx, code) => JSON.parse(vm.runInContext(`JSON.stringify(${code}) ?? 'null'`, ctx));

/** Question with the answers a and b. @param {string} id */
const question = (id) => ({ id, text: id, answers: [{ id: 'a', text: 'A' }, { id: 'b', text: 'B' }] });
/** Options of the workshop. @param {string[]} ids question ids @param {Record<string, any>} [more] */
const options = (ids, more = {}) => ({ materials: ['PLA'], colors: [{ name: 'Blau', hex: '#0000ff' }, { name: 'Rot', hex: '#ff0000' }],
  catalog: { version: 2, questions: ids.map(question) }, limits: { colors: 4, color_name: 60, quantity: 99 }, ...more });
/** A draft at the summary with advice. @param {Record<string, string>} answers */
const advised = (answers) => ({ advise: true, step: 4, question: Object.keys(answers).length, answers, title: 'Vase', note: 'mit Ösen', suggestion: { suggestion: 'PLA' } });

// ---------- M1: the workshop changes its questions ----------

test('an answer to a removed question goes, the guest is back at the first open question and told why; the rest stays', () => {
  const ctx = form(options(['place', 'load']), advised({ place: 'a', heat: 'b', load: 'a' }));
  assert.equal(run(ctx, 'guestDraftFit()'), true);
  assert.deepEqual(run(ctx, '[guestE.answers, guestE.step, guestE.question, guestE.suggestion, guestE.note, guestE.title]'),
    [{ place: 'a', load: 'a' }, 3, 1, null, 'mit Ösen', 'Vase']);
  assert.match(run(ctx, 'guestNotice'), /Fragen zum Material geändert/);
});

test('an answer that no longer exists goes; a question added before the current one is asked, not skipped', () => {
  const removed = form(options(['place']), advised({ place: 'c' }));
  run(removed, 'guestDraftFit()');
  assert.deepEqual(run(removed, '[guestE.answers, guestE.step, guestE.question]'), [{}, 3, 0]);
  const added = form(options(['new', 'place', 'load']), { ...advised({ place: 'a' }), step: 3, question: 1 });
  assert.equal(run(added, 'guestDraftFit()'), true);
  assert.equal(run(added, 'guestE.question'), 0);
  const shorter = form(options(['place']), { advise: true, step: 3, question: 2, answers: { place: 'a' } }); // unanswered questions removed
  assert.equal(run(shorter, 'guestDraftFit()'), true);
  assert.equal(run(shorter, 'guestE.question'), 0);
});

test('counter-check: an unchanged catalog and a guest who chose the material are left where they are', () => {
  const same = form(options(['place', 'load']), advised({ place: 'a', load: 'a' }));
  assert.equal(run(same, 'guestDraftFit()'), false);
  assert.deepEqual(run(same, '[guestE.step, guestE.suggestion]'), [4, { suggestion: 'PLA' }]);
  const own = form(options(['place']), { advise: false, step: 4, answers: { gone: 'a' }, material: 'PLA' });
  assert.equal(run(own, 'guestDraftFit()'), false);
  assert.deepEqual(run(own, '[guestE.step, guestE.answers, guestE.material]'), [4, {}, 'PLA']);
});

test('an existing wish with answers counts as asked for advice, whatever its purpose says', () => {
  const ctx = form(options(['place']), {});
  assert.equal(run(ctx, "guestDraftFromWish({ ref: 'x', material: 'PLA', purpose: 'decor', answers: { place: 'a' } }).advise"), true);
});

// ---------- M3: colors the workshop no longer offers ----------

test('chosen colors that are no longer offered stay as ticked boxes; order and main color stay', () => {
  const colors = [{ name: 'Gelb', hex: '#ffff00' }, { name: 'Lila', hex: '#800080' }, { name: 'Blau', hex: '#0000ff' }];
  const ctx = form(options(['place']), { colors, quantity: 1 });
  ctx.card = el('section');
  vm.runInContext('globalThis.check = guestStep2(card)', ctx);
  const boxes = every(ctx.card).filter((e) => e.tag === 'input' && e.type === 'checkbox');
  assert.deepEqual(boxes.filter((b) => b.checked).map((b) => b.value).sort(), ['Blau', 'Gelb', 'Lila']);
  every(ctx.card).find((e) => e.id === 'guest-quantity').value = '2';
  assert.equal(vm.runInContext('check()', ctx), true);
  assert.deepEqual(run(ctx, 'guestE.colors'), colors);
});

test('a material the workshop no longer offers stays selectable and is not dropped on "Übernehmen"', () => {
  const ctx = form(options(['place']), { material: 'PETG', colors: [] });
  ctx.card = el('section');
  vm.runInContext('globalThis.field = { parts: [], field: { value: "" } }; guestPurposeField = () => field; guestStep3(card)', ctx);
  assert.deepEqual(every(ctx.card).filter((e) => e.type === 'radio' && e.checked).map((e) => e.value), ['m:PETG']);
});

// ---------- N4: several colors after the workshop switched to one ----------

const COLORS = [{ name: 'Rot', hex: '#ff0000' }, { name: 'Blau', hex: '#0000ff' }, { name: 'Gelb', hex: '#ffff00' }];

/** Gateway with one wish of three colors, then the workshop prints one color only. */
function oneColor() {
  const db = openDb(':memory:');
  const wishes = createWishes({ db, nowSec: () => T0 });
  const guest = account(db, 'Anna', 7);
  const { ref } = wishes.createWish(guest, { title: 'Vase', colors: COLORS });
  setSetting(db, 'feature_multicolor', '0');
  return { db, wishes, guest, ref };
}

test('gateway: a wish keeps its colors on a change, takes no more, and a new one gets one', () => {
  const { wishes, guest, ref } = oneColor();
  wishes.update(guest, ref, { title: 'Vase', note: 'bitte bald', colors: COLORS });
  assert.equal(wishes.fetchOne(guest, ref).colors.length, 3);
  assert.throws(() => wishes.update(guest, ref, { title: 'Vase', colors: [...COLORS, { name: 'Weiß' }] }), /einfarbig/);
  assert.throws(() => wishes.createWish(guest, { title: 'Neu', colors: COLORS.slice(0, 2) }), /einfarbig/);
});

test('page: a wish with three colors can be saved; a draft with three is told at once and goes to the colors', () => {
  const one = options(['place'], { limits: { colors: 1, color_name: 60, quantity: 99 } });
  const editing = form(one, { ref: 'x', had_colors: 3, colors: COLORS, step: 4 });
  assert.deepEqual(run(editing, '[guestDraftFit(), guestColorsMax()]'), [false, 3]);
  const draft = form(one, { colors: COLORS, step: 4 });
  assert.equal(run(draft, 'guestDraftFit()'), true);
  assert.deepEqual(run(draft, '[guestE.step, guestNotice]'), [2, 'Die Werkstatt druckt gerade nur einfarbig. Wähle eine Farbe.']);
});

// ---------- M2: second factor ----------

/** Accounts on a gateway that allows access from outside with two-factor; the guest has none. @param {string} reset switch of the reset links */
async function loginFromOutside(reset) {
  const db = openDb(':memory:');
  setSetting(db, 'from_outside', '1');
  setSetting(db, 'protection', 'two_factor');
  if (reset) setSetting(db, 'feature_reset', reset);
  db.prepare('INSERT INTO accounts (id, ext_id, name, name_lower, pass_hash, created_at) VALUES (?, ?, ?, ?, ?, ?)').run('k', 7, 'Anna', 'anna', hashPassword(PW), T0);
  /** Fixed clock. */
  const nowSec = () => T0;
  /** No log. */
  const accounts = createAccounts({ db, nowSec, sessions: createSessions({ db, nowSec }), throttle: createThrottle(), log: () => {} });
  return accounts.signIn({ name: 'Anna', password: PW, outside: true, address: '203.0.113.5' });
}

test('from outside without a second factor the message asks for a new link of the workshop, with what the workshop can send', async () => {
  await assert.rejects(loginFromOutside('1'), (/** @type {Error} */ e) => {
    assert.match(e.message, /neuen Link zum Zurücksetzen/);
    assert.match(e.message, /im Heimnetz unter „Mein Konto“ ein/);
    return true;
  });
  await assert.rejects(loginFromOutside(''), /neuen Link\. Dafür muss sie „Zugang zurücksetzen“ einschalten/);
});

/** Invitation (or reset) page with the given answer of the gateway. @returns {Promise<{ app: any, sent: any[] }>} */
async function page(address, data) {
  const app = el('main');
  const sent = [];
  /** Stand-in for the gateway: records posted bodies. */
  const fetch = async (url, opt) => {
    if (opt?.method === 'POST' && url.includes('/invitation/')) sent.push(JSON.parse(opt.body));
    return { status: 200, text: async () => JSON.stringify(url.includes('/password-rules') ? { rules: [] } : data) };
  };
  const document = { getElementById: () => app, createElement: el, createTextNode: (t) => el('#text', t) };
  const prefix = "const GUEST_DIALECT_HEADERS = {}; const privacyWithFooter = () => document.createElement('div');\n";
  vm.runInNewContext(`${prefix}${guestHeadSource()}${fs.readFileSync(path.join(PUBLIC, 'invitation.js'), 'utf8')}`,
    { document, fetch, location: { pathname: address, href: '' }, setTimeout, clearTimeout, JSON, console });
  await new Promise((r) => setTimeout(r, 30));
  return { app, sent };
}
const DATA = { name: 'Anna', secret: 'GEHEIM', uri: 'otpauth://totp/x' };
/** Element with this tag and text. @param {any} app @param {string} tag @param {RegExp} text @returns {any} */
const find = (app, tag, text) => every(app).find((e) => e.tag === tag && text.test(e.textContent));

/** The folded block of the second factor (the password rules are folded as well). @param {any} app @returns {any} */
const secondFactor = (app) => every(app).find((e) => e.tag === 'details' && every(e).some((k) => k.id === 'code'));

test('invitation at home with two-factor demanded from outside: the block is open, says why, and stays optional', async () => {
  const { app, sent } = await page('/e/abc', { ...DATA, second_factor_required: false, second_factor_outside: true });
  assert.equal(secondFactor(app).open, true);
  assert.ok(find(app, 'summary', /für unterwegs nötig/));
  assert.ok(find(app, 'p', /Ohne sie kannst du dich von unterwegs nicht anmelden/));
  find(app, 'button', /Konto anlegen/).on.click();
  await new Promise((r) => setTimeout(r, 10));
  assert.equal(sent.length, 1, 'without a code the account is made without two-factor');
});

test('a code typed into a block that was closed again: the page asks, nothing is sent before the answer', async () => {
  for (const [answer, code] of [[/^Mit Zwei/, '123456'], [/^Ohne Zwei/, undefined]]) {
    const { app, sent } = await page('/e/abc', DATA);
    const block = secondFactor(app);
    every(app).find((e) => e.id === 'code').value = '123456';
    block.open = false;
    find(app, 'button', /Konto anlegen/).on.click();
    await new Promise((r) => setTimeout(r, 10));
    assert.equal(sent.length, 0);
    assert.ok(find(app, 'p', /wieder zugeklappt/));
    find(app, 'button', /** @type {RegExp} */ (answer)).on.click();
    await new Promise((r) => setTimeout(r, 10));
    assert.equal(sent[0].code, code);
  }
});

// ---------- N1, N2: rebuild of the gateway ----------

/** App database with one wish: advice line in the note, a change and a question of the workshop. */
function appWish() {
  const db = wishDatabase();
  db.exec('ALTER TABLE wish_messages ADD COLUMN kind TEXT');
  refTable(db);
  db.prepare("INSERT INTO wishes (id, user_id, title, note, status, qty, created_at, updated_at) VALUES (1, 7, 'Vase', ?, 'query', 1, ?, ?)")
    .run('Bitte mit Ösen\nBeratung in der Pforte: Vorschlag PLA (robust)', '2027-01-15T10:00:00Z', '2027-01-15T10:00:00Z');
  const add = db.prepare("INSERT INTO wish_messages (wish_id, sender, text, created_at, kind) VALUES (1, 'workshop', ?, '2027-01-15T11:00:00Z', ?)");
  add.run('Material: PLA statt PETG', 'change');
  add.run('Wie hoch?', 'question');
  return db;
}
/** A gateway (of this folder or an old one) with the guest's account; returns its database and rebuild. @param {Function} make createRebuild */
function emptyGateway(make, open = openDb) {
  const db = open(':memory:');
  const rebuild = make({ db, nowSec: () => T0 });
  rebuild.rebuildAccounts({ accounts: [{ ext_id: 7, name: 'Anna', pass_hash: hashPassword(PW), password_strong: 1, totp_secret: null, totp_last: null,
    recovery_hashes: [], status: 'active', expires_at: null, permanent: 1 }] });
  return { db, rebuild };
}
/** Run the app's transfer against this gateway. @returns {Promise<Record<string, any>>} report */
async function transfer(app, rebuild) {
  const report = { deviations: [] };
  const client = { rebuildWishes: async (wishes) => rebuild.wishes({ wishes }) };
  /** Connection of the app to this gateway. */
  const gateway = () => ({ connection: { client, commands: { wishMarkWorkshop: async () => {} } } });
  await wishesTransfer({ db: app, gateway }, wishPayloadsFor(app, [1], T0 * 1000), report);
  return report;
}

test('rebuild: the note comes back without the advice line, the messages with their kind', async () => {
  const app = appWish();
  const { db, rebuild } = emptyGateway(createRebuild);
  assert.deepEqual((await transfer(app, rebuild)).deviations, []);
  assert.equal(db.prepare('SELECT note FROM wishes').get().note, 'Bitte mit Ösen');
  assert.deepEqual(db.prepare('SELECT kind FROM messages ORDER BY app_msg_id').all().map((m) => m.kind), ['change', 'question']);
});

test('rebuild into an older gateway: it rejects the kind, the wish goes again without it and arrives whole', async (t) => {
  const old = extractCommit(BEFORE, ['layerholm', 'gateway', 'lib', 'rebuild.js']);
  if (!old) { t.skip('git or the old commit is missing'); return; }
  /** Module of the old gateway. */
  const lib = (name) => import(pathToFileURL(path.join(old, 'layerholm', 'gateway', 'lib', name)).href);
  const { db, rebuild } = emptyGateway((await lib('rebuild.js')).createRebuild, (await lib('db.js')).openDb);
  assert.deepEqual((await transfer(appWish(), rebuild)).deviations, []);
  assert.equal(db.prepare('SELECT COUNT(*) AS n FROM messages').get().n, 2);
});

// ---------- N3, N5 and the small things in the app ----------

test('the section "Pforte neu aufbauen" names what does not come back', () => {
  const ctx = vm.createContext({ state: {}, esc: String, rebuildSwitchHtml: () => '', rebuildOpenHtml: () => '', rebuildLogHtml: () => '', rebuildReportHtml: () => '',
    REBUILD_DELETE_DAYS: 90, REBUILD_IP_DAYS: 30, REBUILD_WHEN: '' });
  vm.runInContext(cut(source('gateway-rebuild.js'), 'function rebuildAreaHtml'), ctx);
  const html = ctx.rebuildAreaHtml({}, [], {}).replace(/\s+/g, ' ');
  assert.match(html, /Modell-Dateien, Fotos und die Antworten der Materialberatung kommen dabei nicht zurück/);
});

/** Click "yes" of a confirmation for a new link while the address of the gateway is missing. @param {string} file @param {string} fn */
async function linkWithoutAddress(file, fn) {
  const calls = [], toasts = [];
  /** Nothing to focus. */
  const address = { value: '', focus: () => {} };
  const yes = el('button');
  /** Question box: swallow the markup. */
  const slot = { set innerHTML(_v) {} };
  const buttonEl = { dataset: { guestResetAsk: '3', guestAdminLink: '3' }, closest: () => ({ querySelector: () => slot }) };
  const ctx = vm.createContext({ $: (sel) => (sel === '#guest-admin-address' ? address : /yes/.test(sel) ? yes : el('button')), esc: String,
    /** Records requests. */
    api: async (...a) => { calls.push(a); return { guest: {} }; }, toast: (t) => toasts.push(t), fail: () => {}, withBusy: (_b, f) => f(),
    /** Page redraw: nothing. */
    guestAdminArea: async () => {}, GUEST_RESET_HOURS: 24, GUEST_ADMIN_LINK_DAYS_DEFAULT: 7 });
  const shared = source('gateway-guests.js');
  if (shared.includes('async function guestAdminAddressReady')) vm.runInContext(cut(shared, 'async function guestAdminAddressReady'), ctx);
  vm.runInContext(cut(source(file), `function ${fn}`), ctx);
  ctx[fn]({}, buttonEl);
  await yes.on.click();
  await new Promise((r) => setTimeout(r, 10));
  return { calls, toasts };
}

test('no reset link and no new invitation link while the address of the gateway is missing', async () => {
  for (const [file, fn] of [['gateway-reset.js', 'guestResetAsk'], ['gateway-guests.js', 'guestAdminLinkAsk']]) {
    const { calls, toasts } = await linkWithoutAddress(file, fn);
    assert.deepEqual(calls, [], fn);
    assert.match(toasts[0] || '', /Adresse des Gast-Zugangs/, fn);
  }
});

test('the button to limit an account names the days', () => {
  const ctx = vm.createContext({ ICON: { trash: '' }, esc: String, guestResetButtonsHtml: () => '', guestAdminLockButton: () => '', guestAdminReleaseButton: () => '',
    GUEST_ADMIN_EXTEND_DAYS: 30, GUEST_ADMIN_ACCOUNT_DAYS_DEFAULT: 30 });
  vm.runInContext(cut(source('gateway-guests.js'), 'function guestAdminButtonsHtml'), ctx);
  assert.match(ctx.guestAdminButtonsHtml({ user_id: 1, state: 'active', permanent: true }, { connected: true }), />Auf 30 Tage befristen</);
});
