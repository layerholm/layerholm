// Guest page and invitation: hints, purpose and names

import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { guestPluralSource, source, cut, pluralSource } from './browser-source.mjs';
import { USE_PURPOSES } from '../../layerholm/lib/inventory/material-help.js';
import { GUEST_NAMES, guestBody, isNewDialect, setGuestDialect } from '../../layerholm/gateway/lib/guest-names.js';
import { codeOf } from '../../tools/js-segments.mjs';
import { legacyRows } from '../../layerholm/gateway/lib/route-aliases.js';
import { OLD_GUEST_PATH } from '../legacy/german-data.mjs';
import { guestPageOf, GUEST_PAGE } from '../../layerholm/lib/gateway/gateway-legacy.js';
import { PROTOCOL_LATEST, PROTOCOL_PREVIOUS, PROTOCOL_OLDEST } from '../../layerholm/shared/protocol.js';

// ---------- guest code hint ----------
// Hints for the two-factor code (guest login and setup page): "Code nicht gefunden?" under the code field, the third point only with the reset switch on,
// a sentence after the app button on the setup page. Counter-check: the page before the change (c28d1df7) has none of it.

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const PUBLIC = path.join(ROOT, 'layerholm', 'gateway', 'public');
const PREVIOUS = 'c28d1df7';

/** Small stand-in element with the parts of the DOM that guest.js uses. @param {string} tag @returns {any} */
function element(tag) {
  /** @type {any} */
  const el = {
    tag, id: '', type: '', value: '', textContent: '', className: '', htmlFor: '', autocomplete: '', inputMode: '', kids: /** @type {any[]} */ ([]),
    attr: /** @type {Record<string, string>} */ ({}),
    /** Last child. @returns {any} */
    get lastElementChild() { return el.kids[el.kids.length - 1] ?? null; },
    /** @param {...any} k */
    append(...k) { el.kids.push(...k); },
    /** @param {...any} k */
    replaceChildren(...k) { el.kids = [...k]; },
    /** @param {string} n @param {string} v */
    setAttribute(n, v) { el.attr[n] = v; },
    /** @param {string} n */
    removeAttribute(n) { delete el.attr[n]; },
    /** Listener (no effect here). */
    addEventListener() {},
    /** Focus (no effect here). */
    focus() {},
  };
  return el;
}
/** All descendants of an element. @param {any} el @returns {any[]} */
const all = (el) => el.kids.flatMap((/** @type {any} */ k) => [k, ...all(k)]);

/**
 * Load a guest.js text with a stand-in page; /api/auth/info answers with the given reset flag.
 * @param {string} source text of guest.js
 * @param {boolean} reset switch guest_gateway_reset
 * @param {string} [privacyText] privacy script the page calls (the old page needs the one of its release)
 * @returns {Promise<any>} the app element
 */
async function load(source, reset, privacyText = fs.readFileSync(path.join(PUBLIC, 'privacy-text.js'), 'utf8')) {
  const app = element('main');
  /** Stand-in answer per path. @param {string} url @returns {object} */
  const answer = (url) => (url === '/api/auth/info' ? { reset } : { signed_in: false });
  /** Stand-in fetch. @param {string} url @returns {Promise<object>} */
  const fetch = async (url) => ({ status: 200, text: async () => JSON.stringify(answer(url)) });
  const document = { getElementById: () => app, createElement: element };
  const prefix = "const GUEST_DIALECT_HEADERS = { 'X-Guest-Dialect': 'en2' };\n";
  vm.runInNewContext(`${prefix}${guestPluralSource()}${privacyText}\n${source}`, { document, fetch, JSON, console });
  await new Promise((r) => setTimeout(r, 30));
  return app;
}
/** The "Code nicht gefunden?" block of a page, or undefined. @param {any} app @returns {any} */
const lostBlock = (app) => all(app).find((e) => e.tag === 'details' && e.className === 'code-not-found');
/** Texts of all list items below an element. @param {any} el @returns {string[]} */
const items = (el) => all(el).filter((e) => e.tag === 'li').map((e) => e.textContent);

const current = fs.readFileSync(path.join(PUBLIC, 'guest.js'), 'utf8');

test('login: "Code nicht gefunden?" sits under the code field with two points, without the reset switch', async () => {
  const app = await load(current, false);
  const block = lostBlock(app);
  assert.ok(block, 'hint is there');
  assert.equal(all(block).find((e) => e.tag === 'summary').textContent, 'Code nicht gefunden?');
  const points = items(block);
  assert.equal(points.length, 2, 'two points without reset');
  assert.match(points[0], /Passwort-Manager[\s\S]*„Layerholm“[\s\S]*iPhone[\s\S]*„Passwörter“[\s\S]*Android[\s\S]*Google Passwortmanager[\s\S]*Bitwarden[\s\S]*1Password/);
  assert.match(points[1], /Ersatzcode/);
  assert.ok(!points.some((p) => /Zurücksetzen|Link/.test(p)), 'no reset point without the switch');
  const kids = all(app);
  assert.ok(kids.indexOf(block) > kids.findIndex((e) => e.id === 'code'), 'below the code field');
  assert.ok(!kids.some((e) => e.id === 'guest-reset-hint'), 'no "Passwort vergessen?" hint without the switch');
  assert.ok(!kids.some((e) => e.tag === 'button' && /App öffnen/.test(e.textContent)), 'no "App öffnen" button on the login');
});

test('login: with the reset switch on, the third point asks the workshop for a link', async () => {
  const app = await load(current, true);
  const points = items(lostBlock(app));
  assert.equal(points.length, 3);
  assert.match(points[2], /Werkstatt[\s\S]*Link[\s\S]*Zurücksetzen/);
  assert.ok(all(app).some((e) => e.id === 'guest-reset-hint'), 'the "Passwort vergessen?" hint stays');
});

test('login: the code field keeps one-time-code and the numeric keyboard', async () => {
  const code = all(await load(current, true)).find((e) => e.id === 'code');
  assert.equal(code.autocomplete, 'one-time-code');
  assert.equal(code.inputMode, 'numeric');
});

test('counter-check: the page before the change has no "Code nicht gefunden?"', async () => {
  const before = spawnSync('git', ['-c', 'safe.directory=*', 'show', `${PREVIOUS}:layerholm/gateway/public/guest.js`], { timeout: 300000,
    cwd: ROOT, encoding: 'utf8', maxBuffer: 1 << 26 });
  assert.equal(before.status, 0, 'old guest.js readable');
  const privacy = spawnSync('git', ['-c', 'safe.directory=*', 'show', `${PREVIOUS}:layerholm/gateway/public/privacy-text.js`], { timeout: 300000, cwd: ROOT, encoding: 'utf8' });
  assert.equal(lostBlock(await load(before.stdout, true, privacy.stdout)), undefined, 'no block on the old page');
  assert.doesNotMatch(before.stdout, /Code nicht gefunden/);
});

/** Load the invitation (or reset) page with a stand-in DOM and return its app element. @param {string} address @returns {Promise<any>} */
async function loadInvitation(address) {
  const app = element('main');
  const data = { name: 'Anna', secret: 'GEHEIM', uri: 'otpauth://totp/x', rules: [] };
  /** Stand-in fetch: every address answers with the invitation data. @returns {Promise<object>} */
  const fetch = async () => ({ status: 200, text: async () => JSON.stringify(data) });
  const document = { getElementById: () => app, createElement: element, createTextNode: (/** @type {string} */ t) => ({ ...element('#text'), textContent: t }) };
  const prefix = "const GUEST_DIALECT_HEADERS = { 'X-Guest-Dialect': 'en2' };\n";
  const scripts = ['privacy-text.js', 'invitation.js'].map((f) => fs.readFileSync(path.join(PUBLIC, f), 'utf8')).join('\n');
  vm.runInNewContext(`${prefix}${guestPluralSource()}${scripts}`, { document, fetch, location: { pathname: address }, setTimeout, clearTimeout, JSON, console });
  await new Promise((r) => setTimeout(r, 30)); // the page asks the gateway before it draws
  return app;
}

test('setup page: the sentence after the app button names the password manager and "Layerholm", in setup and reset mode', async () => {
  for (const address of ['/invitation/abc', '/reset/abc']) {
    const nodes = all(await loadInvitation(address));
    /** Position of the first element with this text. @param {RegExp} re @returns {number} */
    const at = (re) => nodes.findIndex((e) => re.test(e.textContent));
    const order = [at(/In der Authenticator-App öffnen/), at(/Passwort-Manager[\s\S]*„Layerholm“/), at(/Klappt das nicht/), at(/^GEHEIM$/)];
    assert.ok(order.every((i) => i >= 0) && order.every((i, n) => !n || order[n - 1] < i), `${address}: button, sentence, then the secret: ${order.join()}`);
    const code = nodes.find((e) => e.id === 'code');
    assert.deepEqual([code.autocomplete, code.inputMode], ['one-time-code', 'numeric'], address);
  }
});

test('counter-check: the setup page before the change has no such sentence', () => {
  const before = spawnSync('git', ['-c', 'safe.directory=*', 'show', `${PREVIOUS}:layerholm/gateway/public/invitation.js`], { timeout: 300000,
    cwd: ROOT, encoding: 'utf8', maxBuffer: 1 << 26 });
  assert.equal(before.status, 0);
  assert.doesNotMatch(before.stdout, /Layerholm“/);
});

// ---------- guest form purpose ----------
// The guest form asks voluntarily for the purpose; keys and texts of the purpose match the app. Control: before, the form had no such field.

const form = fs.readFileSync(new URL('../../layerholm/gateway/public/guest-new.js', import.meta.url), 'utf8');
const list = form.slice(form.indexOf('const GUEST_PURPOSES'), form.indexOf('];', form.indexOf('const GUEST_PURPOSES')) + 2);

test('same keys and texts as the app, without the advice', () => {
  const texts = Object.fromEntries(vm.runInNewContext(`${list}\nGUEST_PURPOSES`));
  const app = Object.fromEntries(USE_PURPOSES.filter((p) => p.key !== 'advice').map((p) => [p.key, p.text]));
  assert.deepEqual({ ...texts }, app);
});

// ---------- guest names ----------
// Names of the guest interface (gateway/lib/guest-names.js): the pages and the services speak English; three names differ between page and service.

/** Answer of the gateway as a page of the given dialect receives it (the hook of sendJson). */
function answerFor(header, answer) {
  const res = {};
  setGuestDialect({ headers: header ? { 'x-guest-dialect': header } : {} }, res);
  return res.syncAnswer(answer);
}

test('table: every inner and every page name occurs once', () => {
  const inner = GUEST_NAMES.map(([i]) => i), page = GUEST_NAMES.map(([, p]) => p);
  assert.equal(new Set(inner).size, inner.length);
  assert.equal(new Set(page).size, page.length);
  assert.deepEqual(GUEST_NAMES, [['sender', 'by'], ['follow_up', 'query'], ['justification', 'rationale']]);
});

test('a body with the names of the page becomes the inner names; inner names pass unchanged', () => {
  assert.deepEqual(guestBody({ title: 'Vase', colors: [{ quantity: 1 }], password: 'x' }), { title: 'Vase', colors: [{ quantity: 1 }], password: 'x' });
  assert.deepEqual(guestBody({ by: 'guest', query: false, rationale: 'r' }), { sender: 'guest', follow_up: false, justification: 'r' });
  assert.deepEqual(guestBody(guestBody({ by: 'guest' })), { sender: 'guest' });
});

test('a page of the new dialect gets the page names, every other name stays', () => {
  assert.deepEqual(answerFor('en', { sender: 'workshop', follow_up: true, justification: 'j', title: 'Vase' }), { by: 'workshop', query: true, rationale: 'j', title: 'Vase' });
  assert.equal(answerFor('en', { sender: 'x' }).sender, undefined, 'counter-check: the inner name is gone for the page');
});

test('the free map answers keeps its question ids as keys', () => {
  assert.deepEqual(guestBody({ answers: { title: 'x', colors: 'y', q1: 'a' } }), { answers: { title: 'x', colors: 'y', q1: 'a' } });
});

test('hostile input: __proto__ stays an ordinary key, depth is limited, non-objects pass', () => {
  const parsed = JSON.parse('{"__proto__":{"polluted":1},"by":"x"}');
  const out = guestBody(parsed);
  assert.equal(({}).polluted, undefined);
  assert.equal(Object.getPrototypeOf(out), Object.prototype);
  assert.equal(out.sender, 'x');
  let deep = { by: 'x' };
  for (let i = 0; i < 30; i++) deep = { inner: deep };
  assert.doesNotThrow(() => guestBody(deep));
  assert.equal(guestBody(null), null);
  assert.equal(guestBody('text'), 'text');
});

test('the header decides the dialect', () => {
  assert.equal(isNewDialect({ headers: { 'x-guest-dialect': 'en' } }), true);
  assert.equal(isNewDialect({ headers: {} }), false);
  assert.equal(isNewDialect({ headers: { 'x-guest-dialect': 'de' } }), false);
});

// ---------- guest wire names ----------
// The services of the gateway use none of the German names of the guest interface: the guest interface translates them at its edge (guest-names.js).
// The list of German names is the alias table (gateway/legacy/aliases-p2.tsv, kind field); a name that is also an English word is not listed.

const LIB = path.resolve(import.meta.dirname, '..', '..', 'layerholm', 'gateway', 'lib');
/** Old names that are also English words (written as one string: they are data, not names of this code) */
const ENGLISH_TOO = new Set('art an link name tag text material'.split(' '));
/** Files that may keep German names: copies of shared files (their owner is the shared folder) */
const SHARED_COPIES = new Set(['sync-names.js', 'legacy-env.js', 'password.js', 'password-hash.js', 'totp.js', 'material-choice.js', 'ip-shorten.js']);
/** @param {string} name @returns {RegExp} */
const word = (name) => new RegExp(`(?<![\\w$])${name}(?![\\w$])`);

/**
 * German names that appear as code (not in comments and strings) in a text.
 * @param {string} text source
 * @returns {string[]}
 */
function germanIn(text) {
  const code = codeOf(text);
  return legacyRows('field').map((r) => r.old).filter((name) => !ENGLISH_TOO.has(name) && word(name).test(code));
}

// source guard: forbidden pattern: no German name of the guest interface in the code of the gateway services (the counter-check below shows the scan finds them)
test('the services of the gateway use none of the German names of the guest interface in code', () => {
  const found = fs.readdirSync(LIB).filter((f) => f.endsWith('.js') && !SHARED_COPIES.has(f))
    .map((f) => [f, germanIn(fs.readFileSync(path.join(LIB, f), 'utf8'))]).filter(([, names]) => names.length);
  assert.deepEqual(found, []);
});

test('counter-check: the scan finds a German name in code but not in a string or a comment', () => {
  /** Old name of a guest field, taken from the table */
  const oldOf = (/** @type {string} */ now) => String(legacyRows('field').find((r) => r.name === now)?.old);
  const [purpose, wantedBy] = [oldOf('purpose'), oldOf('wanted_by')];
  assert.deepEqual(germanIn(`const a = { ${purpose}: 1, x: q.${wantedBy} };`).sort(), [wantedBy, purpose].sort());
  assert.deepEqual(germanIn(`const a = { '${purpose}': 1 }; // ${wantedBy}`), []);
});

// ---------- invitation login address ----------
// Invitation text names the fixed login address so that guests find the page again after the one-time link. The page (/guest, or the old one for
// gateways before protocol 11) comes from the app; tests/guest-link-real-old-legacy-test.mjs opens the address in real gateways.

const q = source('invitations.js');
/** Context with navigator.share as an empty stub so that the share button appears. */
const ctx = vm.createContext({ encodeURIComponent, navigator: { share: () => {} } });
vm.runInContext(`${pluralSource()}${cut(q, 'function inviteLoginUrl')}\n${cut(q, 'function inviteText')}\n${cut(q, 'function inviteShareHtml')}`, ctx);
const { inviteLoginUrl, inviteText, inviteShareHtml } = /** @type {any} */ (vm.runInContext('({ inviteLoginUrl, inviteText, inviteShareHtml })', ctx));
const link = { name: 'Anna', url: 'https://gaeste.example.de/e/abc', days: 7 };

test('the page in new links follows the state the gateway reported: only a gateway heard in the newest protocol gets /guest', () => {
  assert.equal(guestPageOf({ protocol: PROTOCOL_LATEST, lastSync: 1 }), GUEST_PAGE);
  for (const state of [{ protocol: PROTOCOL_PREVIOUS, lastSync: 1 }, { protocol: PROTOCOL_OLDEST, lastSync: 1 }, { protocol: PROTOCOL_LATEST, lastSync: null }, null]) {
    assert.equal(guestPageOf(state), OLD_GUEST_PATH, JSON.stringify(state));
  }
});
test('Text nennt die feste Anmeldeadresse', () => {
  const t = inviteText({ ...link, login: inviteLoginUrl('https://gaeste.example.de') });
  assert.match(t, /Später meldest du dich hier an: https:\/\/gaeste\.example\.de\/guest \(Lesezeichen setzen\)\./);
  assert.ok(t.includes(link.url));
});
test('ohne Adresse kein Satz', () => {
  assert.equal(inviteLoginUrl(''), '');
  assert.equal(inviteLoginUrl(undefined), '');
  assert.ok(!inviteText({ ...link, login: inviteLoginUrl('') }).includes('Später'));
  assert.ok(!inviteText(link).includes(OLD_GUEST_PATH));
});
test('a trailing slash gives no double slash; the page of an older gateway is used as named', () => {
  assert.equal(inviteLoginUrl('https://gaeste.example.de:3100/'), 'https://gaeste.example.de:3100/guest');
  assert.equal(inviteLoginUrl(' https://a.de// '), 'https://a.de/guest');
  assert.equal(inviteLoginUrl('https://a.de/', OLD_GUEST_PATH), `https://a.de${OLD_GUEST_PATH}`);
});
test('Teilen-HTML trägt die Adresse im Link (WhatsApp, Mail) kodiert', () => {
  const h = inviteShareHtml({ ...link, login: 'https://gaeste.example.de/guest' });
  assert.ok(h.includes(encodeURIComponent('https://gaeste.example.de/guest')));
  assert.ok(!h.includes('Später meldest du dich hier an: https')); // not in plain text, only encoded in the link
});
test('Seite Gäste zeigt die Adresse maskiert mit Kopieren und Ändern', () => {
  const s = source('gateway-guests.js');
  const fn = cut(s, 'function guestAdminAddressHtml');
  /** Replace HTML characters like esc() of the app. @param {unknown} x @returns {string} */
  const esc = (x) => String(x).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/"/g, '&quot;');
  const sandbox = vm.createContext({ esc, inviteLoginUrl: inviteLoginUrl });
  vm.runInContext(fn, sandbox);
  const html = vm.runInContext('guestAdminAddressHtml', sandbox);
  assert.equal(html({ guest_address: '' }), '');
  const h = html({ guest_address: 'https://x.de/"><b>' });
  assert.ok(!h.includes('<b>'));
  assert.ok(h.includes('guest-admin-adr-copy') && h.includes('guest-admin-adr-change'));
  assert.ok(html({ guest_address: 'https://x.de', guest_page: GUEST_PAGE }).includes('https://x.de/guest'));
  assert.ok(html({ guest_address: 'https://x.de', guest_page: OLD_GUEST_PATH }).includes(`https://x.de${OLD_GUEST_PATH}`));
});
