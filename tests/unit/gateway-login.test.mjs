// Unit test of the login page of the guest gateway (gateway/public/guest.js) in node:vm with a small mock UI.
// Finding 08.12. (phone, test container): The code field only appeared after the login failed with "code missing", and
// the rebuilt form was empty. Now: code field there from the start, name and password stay after "code missing".
// Usage: node --test tests/unit/
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';
import { guestPluralSource } from './browser-source.mjs';

const GUEST_JS = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', '..', 'layerholm', 'gateway', 'public', 'guest.js');
const PRIVACY_TEXT_JS = path.join(path.dirname(GUEST_JS), 'privacy-text.js');

/** Mock element with the parts of the DOM interface that guest.js uses. @param {string} tag @returns {any} */
function element(tag) {
  /** @type {any} */
  const el = {
    tag, id: '', type: '', value: '', textContent: '', className: '', htmlFor: '', autocomplete: '', inputMode: '', children: /** @type {any[]} */ ([]),
    attr: /** @type {Record<string, string>} */ ({}), listeners: /** @type {Record<string, Function[]>} */ ({}), focusCalls: false,
    /** Last child as in the DOM. @returns {any} */
    get lastElementChild() { return el.children[el.children.length - 1] ?? null; },
    /** Append children. @param {...any} k */
    append(...k) { el.children.push(...k); },
    /** Replace children. @param {...any} k */
    replaceChildren(...k) { el.children = [...k]; },
    /** Set attribute. @param {string} n @param {string} v */
    setAttribute(n, v) { el.attr[n] = v; },
    /** Remove attribute. @param {string} n */
    removeAttribute(n) { delete el.attr[n]; },
    /** Remember listener. @param {string} type @param {Function} fn */
    addEventListener(type, fn) { (el.listeners[type] ||= []).push(fn); },
    /** Remember the focus. */
    focus() { el.focusCalls = true; },
  };
  return el;
}

/** All descendants of an element. @param {any} el @returns {any[]} */
const all = (el) => el.children.flatMap((/** @type {any} */ k) => [k, ...all(k)]);

/**
 * Start guest.js with a mock gateway: /api/auth/state reports "not logged in", /api/auth/login answers as given.
 * @param {(body: any) => { status: number, data: object }} login
 */
async function start(login) {
  const app = element('main');
  /** @type {any[]} */
  const requests = [];
  /** Mock fetch: remembers the request and answers per path. @param {string} path @param {any} opt */
  const fetch = async (/** @type {string} */ route, /** @type {any} */ opt) => {
    const body = opt?.body ? JSON.parse(opt.body) : undefined;
    requests.push({ route, body });
    const a = route === '/api/auth/login' ? login(body) : route === '/api/auth/state' ? { status: 200, data: { signed_in: false } } : { status: 200, data: {} };
    return { status: a.status, text: async () => JSON.stringify(a.data) };
  };
  const document = { getElementById: () => app, createElement: element };
  // the privacy text is a separate file that the page loads before guest.js
  vm.runInNewContext(`const GUEST_DIALECT_HEADERS = { 'X-Guest-Dialect': 'en2' };
${guestPluralSource()}${fs.readFileSync(PRIVACY_TEXT_JS, 'utf8')}\n${fs.readFileSync(GUEST_JS, 'utf8')}`, { document, fetch, JSON, console });
  await new Promise((r) => setTimeout(r, 20));
  /** Input field by id. @param {string} id @returns {any} */
  const field = (/** @type {string} */ id) => all(app).find((e) => e.tag === 'input' && e.id === id);
  const loginButton = all(app).find((e) => e.tag === 'button' && e.textContent === 'Anmelden');
  /** Press the login button and wait briefly. */
  const click = async () => { for (const fn of loginButton.listeners.click || []) fn(); await new Promise((r) => setTimeout(r, 20)); };
  return { app, requestLog: requests, field, clickFn: click, /** Text of the error line. */ errorText: () => all(app).find((e) => e.className === 'error')?.textContent };
}

test('Anmeldeseite zeigt das Code-Feld sofort, nicht erst nach dem ersten Fehlversuch', async () => {
  const s = await start(() => ({ status: 401, data: { error: 'x' } }));
  assert.ok(s.field('name') && s.field('pw'), 'Name und Passwort da');
  const code = s.field('code');
  assert.ok(code, 'Code-Feld ist beim ersten Aufbau da');
  assert.equal(code.autocomplete, 'one-time-code');
  assert.equal(code.inputMode, 'numeric', 'Handy zeigt Zifferntastatur');
});

test('Code wird mitgeschickt; ohne Eintrag fehlt er in der Anfrage (Konten ohne 2FA)', async () => {
  const s = await start(() => ({ status: 401, data: { error: 'Name oder Passwort stimmt nicht.' } }));
  Object.assign(s.field('name'), { value: 'Testgast' });
  Object.assign(s.field('pw'), { value: 'secret-secret-1' });
  await s.clickFn();
  assert.equal(s.requestLog.find((a) => a.route === '/api/auth/login').body.code, undefined, 'leeres Feld → kein Code');
  Object.assign(s.field('code'), { value: ' 123456 ' });
  await s.clickFn();
  assert.equal(s.requestLog.filter((a) => a.route === '/api/auth/login')[1].body.code, '123456', 'Code ohne Leerzeichen');
});

test('„Code fehlt“: Formular bleibt stehen, Name und Passwort bleiben, Fokus springt ins Code-Feld', async () => {
  const s = await start(() => ({ status: 401, data: { error: 'Trage den Code aus der Authenticator-App ein.', code_needed: true } }));
  const name = s.field('name');
  const pw = s.field('pw');
  Object.assign(name, { value: 'Testgast' });
  Object.assign(pw, { value: 'secret-secret-1' });
  await s.clickFn();
  assert.equal(s.field('name'), name, 'kein Neuaufbau des Formulars');
  assert.equal(name.value, 'Testgast');
  assert.equal(pw.value, 'secret-secret-1');
  assert.ok(s.field('code').focusCalls, 'Fokus im Code-Feld');
  assert.match(s.errorText() || '', /Code/);
});

test('Gegenprobe: erfolgreiche Anmeldung lädt den Kontobereich (state wird neu gefragt)', async () => {
  const s = await start(() => ({ status: 200, data: {} }));
  const before = s.requestLog.filter((a) => a.route === '/api/auth/state').length;
  await s.clickFn();
  assert.equal(s.requestLog.filter((a) => a.route === '/api/auth/state').length, before + 1);
});
