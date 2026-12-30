// Unit tests: More › Status shows the health of the app. "info" (print wishes, small parts) is work in operation and does not count
// for the big icon, the headline and "with hints". Plus the rights of the route POST status/camera.
// Run: node --test tests/unit/
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';
import { allowed } from '../../layerholm/lib/auth/auth.js';
import { createUiRoutes } from '../../layerholm/lib/core/ui-texts.js';
import { cameraGate } from '../../layerholm/lib/camera/camera-gate.js';
import { HttpError } from './http-fakes.mjs';
import { cut, source, iconHtml } from './browser-source.mjs';

const PUBLIC = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', '..', 'layerholm', 'public');
/** Load status.js in a vm; esc and isAdmin are replaced by a stand-in. @param {boolean} admin @returns {any} */
function load(admin) {
  /** Replacement for esc(). @param {any} x @returns {string} */
  function esc(x) { return String(x); }
  /** Replacement for isAdmin(). @returns {boolean} */
  function isAdmin() { return admin; }
  const ctx = vm.createContext({ iconHtml, ROUTES: {}, esc, isAdmin });
  // status.js reads server words through the alias layer (legacyValue), loaded before it in index.html
  vm.runInContext(fs.readFileSync(path.join(PUBLIC, 'legacy', 'old-names.js'), 'utf8'), ctx, { filename: 'old-names.js' });
  vm.runInContext(fs.readFileSync(path.join(PUBLIC, 'status.js'), 'utf8'), ctx, { filename: 'status.js' });
  return ctx;
}
/** Report with the given states. @param {string[]} states @returns {any} */
function report(states) {
  return { at: '2026-12-08T10:00:00Z', platform: { label: 'Test' }, drives: [], updates: {},
    items: states.map((state, i) => ({ group: 'G', name: `Z${i}`, text: 't', state })) };
}

test('info rows only: overall state ok, headline "Alles läuft", top line "alles in Ordnung"', () => {
  const ctx = load(true);
  const counts = vm.runInContext('statusCounts', ctx)(report(['ok', 'info', 'info']));
  assert.deepEqual({ ...counts }, { errors: 0, warnings: 0, notes: 2 });
  assert.equal(vm.runInContext('statusOverallState', ctx)(counts), 'ok');
  assert.equal(vm.runInContext('statusHeadline', ctx)(counts), 'Alles läuft');
  assert.equal(vm.runInContext('statusTopinfoText', ctx)(counts), 'alles in Ordnung');
});

test('warn and error keep counting; info next to them changes nothing', () => {
  const ctx = load(true);
  const withValue = vm.runInContext('statusCounts', ctx)(report(['warn', 'info']));
  assert.equal(vm.runInContext('statusOverallState', ctx)(withValue), 'warn');
  assert.equal(vm.runInContext('statusHeadline', ctx)(withValue), 'Läuft, 1 Punkt zum Prüfen');
  const error = vm.runInContext('statusCounts', ctx)(report(['error', 'warn', 'info']));
  assert.equal(vm.runInContext('statusOverallState', ctx)(error), 'error');
});

test('info row: own icon "i", neutral color, "Öffnen" stays; head card names the number', () => {
  const ctx = load(true);
  const html = vm.runInContext('statusItemRowHtml', ctx)({ group: 'Lager', name: 'Druckwünsche', text: '2 neu', state: 'info', hash: '#wishes' });
  assert.match(html, /st-off/);
  assert.doesNotMatch(html, /st-warn/);
  assert.match(html, />i</);
  assert.match(html, /href="#wishes"/);
  const head = vm.runInContext('statusOverviewHtml', ctx)(report(['info', 'info']), { errors: 0, warnings: 0, notes: 2 });
  assert.match(head, /2 Hinweise aus dem Betrieb/);
  assert.match(head, /st-ok/);
});

test('Button "Zurücksetzen" only for admin and only for a camera row', () => {
  const line = { group: 'Drucker', name: 'Kamera H2C', text: 'x', state: 'warn', hash: '#settings?g=printer', action: 'camera:4' };
  assert.match(vm.runInContext('statusItemRowHtml', load(true))(line), /data-st-camera="4"[^>]*>Zurücksetzen/);
  assert.doesNotMatch(vm.runInContext('statusItemRowHtml', load(false))(line), /Zurücksetzen/);
  assert.doesNotMatch(vm.runInContext('statusItemRowHtml', load(true))({ ...line, action: '' }), /Zurücksetzen/);
});

test('Rights: POST status/camera only admin (workshop, view only, guest no), reading stays open', () => {
  const parts = ['status', 'camera'];
  assert.equal(allowed({ role: 'admin' }, 'POST', parts), true);
  assert.equal(allowed({ role: 'workshop' }, 'POST', parts), false);
  assert.equal(allowed({ role: 'view' }, 'POST', parts), false);
  assert.equal(allowed({ role: 'guest' }, 'POST', parts), false);
  assert.equal(allowed({ role: 'workshop' }, 'GET', ['status']), true);
});

/**
 * Core with the parts that statusRoutes needs; everything else is a stand-in.
 * @returns {{ core: any, answers: any[], log: any[] }}
 */
function coreBuild() {
  const answers = [], log = [];
  /** Record the response. @param {any} _r @param {number} code @param {any} d @returns {boolean} */
  function reply(_r, code, d) { answers.push([code, d]); return true; }
  /** Record the log. @param {...any} a @returns {void} */
  function logEvent(...a) { log.push(a); }
  /** Request content. @param {any} req @returns {Promise<any>} */
  async function readBody(req) { return req.body; }
  /** Empty status. @returns {object} */
  function systemStatus() { return {}; }
  /** Unknown parts of the core are stand-ins. @returns {void} */
  function nothing() {}
  /** Read: known part, otherwise stand-in. @param {any} t @param {string} k @returns {any} */
  function read(t, k) { return k in t ? t[k] : nothing; }
  /** Write to the target. @param {any} t @param {string} k @param {any} v @returns {boolean} */
  function write(t, k, v) { t[k] = v; return true; }
  const core = new Proxy({ HttpError, reply, logEvent, readBody, systemStatus }, { get: read, set: write });
  createUiRoutes(core);
  return { core, answers, log };
}
/** Request to POST status/camera. @param {any} body @returns {any} */
const request = (body) => ({ req: { body, me: { name: 'Boss' } }, res: {}, method: 'POST', action: 'camera' });

test('Route: resets only the named printer, rejects a missing ID and writes to the log', async () => {
  const { core, answers, log } = coreBuild();
  await assert.rejects(cameraGate.image({ id: 7, name: 'Test printer', iface: 'bambu' })); // without IP: immediate error
  assert.equal(cameraGate.statusLines().some((z) => z.id === 7), true);
  await assert.rejects(core.statusRoutes(request({})), /Drucker fehlt/);
  assert.equal(await core.statusRoutes(request({ id: 7 })), true);
  assert.deepEqual(answers.at(-1), [200, { ok: true, reset: 1 }]);
  assert.equal(cameraGate.statusLines().some((z) => z.id === 7), false);
  assert.deepEqual(log.map((x) => x[0]), ['info']);
});

/** Status page row: remembers whether it was highlighted. */
class LinesStub {
  /** @param {string} name Name in the log @param {string[]} log Target */
  constructor(name, log) { this.name = name; this.log = log; this.classList = this; }
  /** Highlight. @param {string} c Class @returns {void} */
  add(c) { this.log.push(`${this.name}:${c}`); }
  /** Remove again. @returns {void} */
  remove() { /* nothing to do */ }
  /** Scroll. @returns {void} */
  scrollIntoView() { /* nothing to do */ }
}
/** Top line element: remembers attributes, class and handlers. */
class HeadStub {
  /** Empty element. */
  constructor() { this.attrs = /** @type {Record<string, string>} */ ({}); this.title = ''; this.onclick = null; this.onkeydown = null; this.classList = this; }
  /** Set attribute. @param {string} k @param {string} v @returns {void} */
  setAttribute(k, v) { this.attrs[k] = v; }
  /** Set class. @returns {void} */
  add() { /* not checked */ }
}
/**
 * Environment for the top line: element, search for the icon, log of the jumps.
 * @param {string[]} present Selectors of the icons that exist on the page
 * @returns {{ el: any, jumpLog: string[], environment: Record<string, any> }}
 */
function headStub(present) {
  const jumped = [], el = new HeadStub();
  /** Find icon. @param {string} q @returns {any} */
  function search(q) {
    /** Row of the icon. @returns {any} */
    function line() { return new LinesStub(q.includes('error') ? 'error' : 'warning', jumped); }
    return present.includes(q) ? { closest: line } : null;
  }
  /** The top line element. @returns {any} */
  function getEl() { return el; }
  /** Timer of the page (no effect here). @returns {void} */
  function timer() { /* nothing to do */ }
  /** The one way to mark a place (settings-jump.js). @param {any} row @returns {void} */
  function jumpShow(row) { row.classList.add('jump-target'); }
  return { el, jumpLog: jumped, environment: { $: getEl, setTimeout: timer, jumpShow, document: { querySelector: search } } };
}

test('Top line: click and Enter jump to the first error row (otherwise hint row); operation hints alone do not make it clickable', () => {
  const only = headStub([]);
  const ctx = load(true);
  Object.assign(ctx, only.environment);
  vm.runInContext('statusTopinfoLink', ctx)({ errors: 0, warnings: 0, notes: 3 });
  assert.equal(only.el.onclick, null, 'operation hints only: not clickable');
  const warn = headStub(['.st-row .st-ic.st-warn']);
  Object.assign(ctx, warn.environment);
  vm.runInContext('statusTopinfoLink', ctx)({ errors: 0, warnings: 1, notes: 0 });
  assert.equal(warn.el.attrs.role, 'button');
  assert.equal(warn.el.attrs.tabindex, '0');
  warn.el.onclick();
  assert.deepEqual(warn.jumpLog, ['warning:jump-target']);
  const both = headStub(['.st-row .st-ic.st-error', '.st-row .st-ic.st-warn']);
  Object.assign(ctx, both.environment);
  vm.runInContext('statusTopinfoLink', ctx)({ errors: 1, warnings: 1, notes: 0 });
  // Enter is pressed by the one key handler of the page (keyPressAsClick in basics.js): the line is marked as a button for it
  const press = vm.runInNewContext(`${cut(source('basics.js'), 'function keyPressAsClick')}keyPressAsClick`, { MouseEvent: Object, CSS: { escape: String } });
  const line = { matches: () => both.el.attrs.role === 'button', attributes: [], isConnected: true, dispatchEvent: () => both.el.onclick() };
  press({ key: 'Enter', target: line, preventDefault: Object });
  assert.deepEqual(both.jumpLog, ['error:jump-target'], 'error before hint, Enter works too');
});
