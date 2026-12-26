// Double-tap mode of the every-button sweep (SWEEP_DOUBLE=1, tests/double-sweep-*-edge-test.mjs): every button of the given pages and of the
// windows they open is tapped twice, 150 ms apart, on the same element. The page holds every changing request for 700 ms and answers it
// itself, so nothing is stored or sent. A finding is the same changing request (method, address, content) leaving the page twice.
// DOUBLE_PRESSED=<file> collects the click bindings that were reached; tests/double-tap-missing.mjs lists the locked ones that never were.
import fs from 'node:fs';
import { ok, setFeatures } from './helpers.mjs';
import { startWithApp } from './gateway-helpers.mjs';
import { startFakeMoonraker } from './fake-moonraker.mjs';
import { requireEdge } from './edge-page.mjs';
import { edgeBegin, edgeStop, wait } from './edge-cdp.mjs';
import { Sweep, LIST, CARDS, seed, prepare, allFeatures } from './every-button.mjs';
import { RECORD_DOUBLE } from './double-tap-record.mjs';
import { seedRows } from './double-tap-seed.mjs';

/** Buttons that act once per tap on purpose: the request may leave twice. Each entry names the address and why. */
const PER_TAP = [
  { call: /^POST \/api\/(parts|emptyspools)\/\d+\/move\b/, why: '+ and − count one per tap' },
  { call: /^PUT \/api\/comfort\/tabbar\b/, why: 'moves a tab by one place per tap; the same order twice changes nothing' },
  { call: /^POST \/api\/safety\/emergency-stop\b/, why: 'emergency stop: never locked, switching off twice does no harm' },
];
/** Windows are followed this many windows deep */
const DEPTH = 2;
const CLOSERS = /^(Abbrechen|Schließen|✕|×)$/;

/** Page script: give every empty field of the open window a valid value, so that its button can send. */
const FILL = `(() => { const today = new Date().toISOString().slice(0, 10);
  const value = { number: '1', email: 'a@example.org', date: today, month: today.slice(0, 7), 'datetime-local': today + 'T12:00', time: '12:00',
    url: 'http://127.0.0.1:9/x', tel: '0123', password: 'long-test-pass-123', color: '#00ff00', text: 'Probe', search: 'Probe' };
  for (const el of document.querySelectorAll('#modal input, #modal textarea, #modal select')) {
    if (el.disabled || el.readOnly) continue;
    if (el.tagName === 'SELECT') { if (!el.value) el.selectedIndex = [...el.options].findIndex((o) => o.value); continue; }
    if (el.type === 'checkbox' && el.required) el.checked = true;
    if (el.value || !(el.tagName === 'TEXTAREA' || value[el.type])) continue;
    el.value = el.inputMode === 'decimal' || el.inputMode === 'numeric' ? '1' : value[el.type] || 'Probe';
    el.dispatchEvent(new Event('input', { bubbles: true }));
  }
  return true; })()`;

/** Page script: the tap, and 150 ms later the second one on the same element (on its successor if the page drew it anew). */
const tapScript = (root, key) => `(() => { const find = () => (${LIST})(${JSON.stringify(root)}).find((x) => x.key === ${JSON.stringify(key)})?.el;
  const el = find(); if (!el) return '';
  window.__sent = []; window.__yes = true; window.__tapped = false; window.__note(el);
  if (el.tagName === 'SELECT') { el.selectedIndex = (el.selectedIndex + 1) % el.options.length; el.dispatchEvent(new Event('change', { bubbles: true }));
    window.__tapped = true; return 'select'; }
  el.click();
  setTimeout(() => { (el.isConnected ? el : find())?.click(); window.__tapped = true; }, 150); // the time itself matters: a double tap
  return 'tap'; })()`;

class DoubleSweep extends Sweep {
  /** @param {any[]} args as of Sweep */
  constructor(...args) {
    super(...args);
    this.pressed = new Set();
    this.sent = 0;
    this.windows = new Set(); // buttons of windows already tapped, over all pages of the run
  }

  /** Tap twice. @param {string} root @param {string} key @returns {Promise<boolean>} false = nothing there */
  async press(root, key) {
    const found = await this.edge.evalInPage(tapScript(root, key));
    if (!found) return false;
    await wait(200); // the second tap is at 150 ms
    await this.settle();
    return true;
  }

  /** Tap one element and note a request that left twice. */
  async tap(where, root, item) {
    await this.edge.evalInPage(FILL);
    this.quiet = false;
    if (!await this.press(root, item.key)) return;
    this.clicks += 1;
    if (process.env.SWEEP_LIST) console.log(`Tap ${this.width} ${Math.round(process.uptime())} s: ${where} › „${item.name}“`);
    const { sent, pressed } = JSON.parse(await this.edge.evalInPage('JSON.stringify({ sent: window.__sent || [], pressed: [...(window.__pressed || [])] })'));
    for (const site of pressed) this.pressed.add(site);
    this.sent += sent.length;
    this.quiet = !sent.length;
    const twice = sent.filter((s, i) => sent.indexOf(s) !== i).filter((s) => !PER_TAP.some((p) => p.call.test(s)));
    if (!twice.length) return;
    this.findings.push(`${where} › „${item.name}“ (${this.width} px): twice ${twice[0].slice(0, 160)}`);
    console.log(`Befund: ${this.findings.at(-1)}`);
  }

  /** Title of the open window; '' = no window. @returns {Promise<string>} */
  async title() {
    const heading = "(document.querySelector('#modal h2, #modal h3')?.textContent || '-').replace(/\\d+/g, '')";
    return this.edge.evalInPage(`document.querySelector('#modal')?.checkVisibility() ? ${heading} : ''`);
  }

  /** Open the page and press the way to a window again. @param {string} route @param {string} root @param {{ root: string, key: string }[]} way */
  async reach(route, root, way) {
    await this.open(route, root);
    for (const step of way) {
      await this.edge.evalInPage(FILL);
      if (!await Sweep.prototype.press.call(this, step.root, step.key)) return false;
    }
    return true;
  }

  /** The buttons of one page and of the windows they open. */
  async page(route, root, done) {
    await this.open(route, root);
    const items = (await this.list(root)).filter((i) => !done.has(i.key));
    for (const item of items) {
      done.add(item.key);
      await this.open(route, root);
      await this.tap(route, root, item);
      if (await this.title()) await this.window(route, root, [{ root, key: item.key }], `${route} › „${item.name}“`);
    }
  }

  /** Is the window still as before the last tap, so that the next button can be tapped without opening the page anew? */
  async stands(title, hash) {
    return this.quiet && await this.title() === title && await this.edge.evalInPage('location.hash') === hash;
  }

  /** The buttons of the open window, reached over `way`; a button of a window seen before is left out. */
  async window(route, root, way, where) {
    if (!await this.reach(route, root, way)) return;
    const title = await this.title(), hash = await this.edge.evalInPage('location.hash');
    if (!title) return;
    let fresh = true;
    for (const inner of await this.list('#modal')) {
      const key = `${title} ${inner.key}`;
      if (CLOSERS.test(inner.name) || this.windows.has(key)) continue;
      this.windows.add(key);
      if (!fresh && !await this.reach(route, root, way)) return;
      await this.tap(where, '#modal', inner);
      fresh = await this.stands(title, hash);
      const next = await this.title();
      if (!next || next === title || way.length >= DEPTH) continue;
      await this.window(route, root, [...way, { root: '#modal', key: inner.key }], `${where} › „${inner.name}“`);
      fresh = false;
    }
  }
}

/** Click through the pages in both widths; the second width only takes what is new there. @param {DoubleSweep} run @param {any[]} list */
async function tapAll(run, list) {
  const done = list.map(() => new Set()), frame = new Set();
  for (const width of [1280, 375]) {
    await run.screen(width);
    for (const [n, { route, root }] of list.entries()) await run.page(route, root, done[n]);
    await run.page(list[0].route, '.tabbar, #subnav, header, aside', frame);
  }
}

/** A route with the part that is tapped: of the settings only the area it names. @param {string} route */
function page(route) {
  const area = /^#settings\?g=([\w-]+)/.exec(route)?.[1];
  return { route, root: area ? `#view [data-grp="${area}"]` : '#view' };
}

/** Everything a button could need. @param {any} h @param {any} printer */
async function sampleData(h, printer) {
  await seed(h, printer);
  await allFeatures(h);
  await seedRows(h.call);
}

/**
 * Double-tap sweep over the pages.
 * @param {(string | { route: string, root: string })[]} pages
 */
export async function doubleSweep(pages) {
  requireEdge();
  const only = process.env.SWEEP ? process.env.SWEEP.split(',') : null;
  const list = (only || pages).map((p) => (typeof p === 'string' ? page(p) : p));
  const h = await startWithApp('lh-double-'), printer = await startFakeMoonraker('double');
  let edge, start;
  try {
    await sampleData(h, printer);
    ({ start, edge } = await edgeBegin('edge-double-'));
    await edge.dispatch('Page.addScriptToEvaluateOnNewDocument', { source: CARDS });
    const run = await prepare(edge, h, [], undefined, DoubleSweep);
    await edge.dispatch('Page.addScriptToEvaluateOnNewDocument', { source: RECORD_DOUBLE });
    await tapAll(run, list);
    if (process.env.DOUBLE_PRESSED) fs.appendFileSync(process.env.DOUBLE_PRESSED, `${[...run.pressed].join('\n')}\n`);
    const named = run.findings.length ? `: ${run.findings.join(' | ')}` : ''; // the runner shows this line, not the ones before
    ok(!run.findings.length, `${run.findings.length} double requests in ${run.clicks} taps (${run.sent} changing requests)${named}`);
  } catch (err) {
    ok(false, `error: ${/** @type {Error} */ (err).stack}`);
  } finally {
    if (edge) edge.closeEdge();
    if (start) await edgeStop(start);
    await h.stopServers();
    printer.srv.close();
  }
}
