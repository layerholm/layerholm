// Material advice (inspection run 17): a double tap saves once, and "Speichern" without a change sends nothing
// (every save raises the version that goes to the gateway).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import { setImmediate as settle } from 'node:timers/promises';

/** A source file of the app's pages. @param {string} name @returns {string} */
const source = (name) => fs.readFileSync(new URL(`../../layerholm/public/${name}`, import.meta.url), 'utf8');
const BUSY = source('basics.js').match(/^function focusReturn[\s\S]*?^async function withBusy[\s\S]*?^}$/m)?.[0];

/** The area with a loaded catalogue; `press` taps a button of it. @returns {{ calls: string[], press: () => void, edit: () => void }} */
function area() {
  const calls = [], catalog = { version: 1, questions: [] };
  /** Records the request. @param {string} method @returns {Promise<object>} */
  const api = async (method) => { calls.push(method); return { catalog, custom: true, limits: {}, kinds: [] }; };
  /** Feature on, admin, "yes" to every question. @returns {boolean} */
  const yes = () => true;
  /** No notices in this test. @returns {void} */
  const toast = () => {};
  const context = vm.createContext({ api, toast, fail: assert.fail, feat: yes, isAdmin: yes, formChangesConfirm: yes });
  const made = vm.runInContext(`${BUSY}\n${source('gateway-catalog.js')}\ncatalogHtml = () => '';\n;({ catalogState, catalogWire })`, context);
  Object.assign(made.catalogState, { data: { catalog }, catalog: structuredClone(catalog) });
  let click = null;
  /** Keeps the click handler. @param {string} type @param {Function} fn @returns {void} */
  const addEventListener = (type, fn) => { if (type === 'click') click = fn; };
  const box = { dataset: { catalogReady: '1' }, addEventListener };
  made.catalogWire(box);
  /** The button itself for the delegated click. @param {string} what @returns {object|null} */
  const closest = (what) => (what === 'button' ? button : null);
  const button = { dataset: { catalogSave: '' }, disabled: false, closest };
  /** A locked button gets no click. @returns {void} */
  const press = () => { if (!button.disabled) click({ target: button }); };
  /** Changes the working copy. @returns {void} */
  const edit = () => { made.catalogState.catalog.questions = [{ id: 'f1', text: 'x', answers: [] }]; };
  return { calls, press, edit };
}

test('"Speichern" without a change sends nothing', async () => {
  const page = area();
  page.press();
  await settle();
  assert.deepEqual(page.calls, []);
});

test('a double tap saves once', async () => {
  const page = area();
  page.edit();
  page.press();
  page.press();
  await settle();
  assert.equal(page.calls.filter((m) => m === 'PUT').length, 1, page.calls.join());
});
