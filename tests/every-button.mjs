// Shared sweep of the every-button-*-edge-test.mjs files: every button, switch and select of the given pages is clicked once per kind in Edge with
// sample data. A renamed attribute, id, field or route separates the producer from the reader; that shows as a click without effect, a browser error, a
// refused request or „undefined“ in the text. Windows that a click opens are clicked the same way. What only exists at 375 px is clicked there.
// Questions („wirklich löschen?“) are answered with no; delete, reset and booking buttons are clicked a second time with yes, and the server has to
// accept the change. Nothing waits a fixed time: every step ends when no request is open and the page stays the same.
// SWEEP_DOUBLE=1 runs the double-tap mode instead (tests/every-button-double.mjs).
// SWEEP=<routes> limits a run by hand, SWEEP_LIST=1 names every click, SWEEP_COUNT=1 only lists what would be clicked.
import './offline.mjs';
import { ok, invoiceSetup, setFeatures, APP_URL } from './helpers.mjs';
import { startWithApp, setupConnected, guestInvite } from './gateway-helpers.mjs';
import { startFakeMoonraker, addFakePrinter } from './fake-moonraker.mjs';
import { requireEdge, waitInPage, shotOf } from './edge-page.mjs';
import { loginTestAccounts } from './roles-fixture.mjs';

const { FEATURES } = await import(`${APP_URL}/lib/core/features.js`);
import { edgeBegin, edgeCookie, edgeStop, ERROR_CATCHER, eachScreen, wait } from './edge-cdp.mjs';

/** Records what a click causes: requests with their status, open requests, questions, new windows, downloads. */
const RECORD = `window.__fx = []; window.__open = 0; window.__yes = false;
const __fetch = window.fetch.bind(window);
window.fetch = async (url, opt) => { window.__open += 1;
  try { const r = await __fetch(url, opt); window.__fx.push({ kind: 'fetch', url: String(url), method: (opt && opt.method) || 'GET', status: r.status }); return r; }
  finally { window.__open -= 1; } };
window.confirm = (t) => { window.__fx.push({ kind: 'confirm', text: String(t) }); return window.__yes; };
window.prompt = (t, d) => { window.__fx.push({ kind: 'prompt', text: String(t) }); return window.__yes ? String(d || 'Test') : null; };
window.alert = () => { window.__fx.push({ kind: 'alert' }); };
window.print = () => { window.__fx.push({ kind: 'print' }); };
window.open = () => { window.__fx.push({ kind: 'window' }); return null; };
const __aclick = HTMLAnchorElement.prototype.click;
HTMLAnchorElement.prototype.click = function () { window.__fx.push({ kind: 'link' }); if (!this.download) __aclick.call(this); };
const __pick = HTMLInputElement.prototype.click;
HTMLInputElement.prototype.click = function () { if (this.type === 'file') { window.__fx.push({ kind: 'file' }); return; } __pick.call(this); };
// an empty required field: the browser itself shows its hint at the field
addEventListener('invalid', () => { window.__fx.push({ kind: 'invalid' }); }, true);
addEventListener('beforeunload', () => { window.__fx.push({ kind: 'leave' }); });
addEventListener('click', (e) => { const a = e.target.closest && e.target.closest('a[href]'); if (a) window.__fx.push({ kind: 'link' }); }, true);`;

/** Page script: the clickable elements under root, one per kind (same tag, classes, data attributes and text without digits). */
export const LIST = `(root) => { const seen = new Set(), out = [];
  const kinds = 'button, summary, select, [role=button], a.btn, input[type=checkbox], input[type=radio], .pick, .chip' + (window.__cards || '');
  for (const el of document.querySelectorAll(':is(' + root + ') :is(' + kinds + ')')) {
    if (el.disabled || !el.checkVisibility({ visibilityProperty: true }) || el.closest('[hidden]')) continue;
    // a plain chip (nothing but the class) only shows something, it is not a button
    if (el.tagName === 'SPAN' && el.className === 'chip' && !Object.keys(el.dataset).length) continue;
    const group = el.closest('[data-grp]')?.dataset.grp || '', words = (el.textContent || '').trim();
    // the value counts only for attributes that pick a view; without words (emoji, arrows) one of a row is enough
    const marks = Object.keys(el.dataset).map((k) => k + (/^(tab|sj|f|kind|view|st|sf|filter|set|group)$/.test(k) ? '=' + el.dataset[k] : '')).join();
    // the questions of the help are one kind: their words are content
    const named = /[a-zäöü]{3}/i.test(words) && !el.closest('[data-faq]');
    const key = [group, el.tagName, el.className, el.id.replace(/\\d+/g, ''), marks, named ? words.replace(/\\d+/g, '').slice(0, 24) : ''].join('|');
    // long rows of the same switch or select (one per feature, event, printer): one of each section is enough
    const field = /^(INPUT|SELECT)$/.test(el.tagName) ? [group, el.tagName, el.type, Object.keys(el.dataset).join() || el.className].join('|') : key;
    if (seen.has(field)) continue; seen.add(field);
    const active = el.matches('.active, .on, .sel, [aria-selected=true], [aria-pressed=true], [aria-current]') || (el.type === 'radio' && el.checked);
    const label = el.getAttribute('aria-label') || el.title || el.textContent || el.name || el.id || '';
    const name = label.trim().replace(/\\s+/g, ' ').slice(0, 40) || el.outerHTML.slice(0, 80);
    out.push({ el, key, name, active });
  }
  return out; }`;
const STATE = `JSON.stringify([location.hash, document.body.innerHTML.length, document.body.innerText,
  [...document.querySelectorAll('input, select')].map((e) => e.value + e.checked),
  [...document.querySelectorAll('details')].map((d) => d.open), Math.round(scrollY), [...document.querySelectorAll('*')].map((e) => e.scrollTop + e.scrollLeft).filter(Boolean),
  document.documentElement.className, document.documentElement.dataset.theme || '', JSON.stringify(localStorage)])`;

/** Page script: type into the first field of the open window and mark its form; '' = the window has nothing to type into. */
const TYPE_SOMETHING = `(() => { const form = document.querySelector('#modal[open] form');
  const field = form && [...form.querySelectorAll('input, textarea')].find((e) => ['text', 'number', 'textarea'].includes(e.type) && !e.disabled && !e.readOnly
    && e.checkVisibility());
  if (!field) return '';
  const number = field.type === 'number' || field.inputMode === 'decimal'; // never the value already there: „Bearbeiten“ sends changes only
  field.value = field.value === (number ? '7' : 'Probe 7') ? (number ? '8' : 'Probe 8') : (number ? '7' : 'Probe 7');
  field.dispatchEvent(new Event('input', { bubbles: true })); form.dataset.probe = '1'; return field.name + '=' + field.value; })()`;

/** Cheap signature of the page for „has it stopped changing?“: the full state above takes a second on the settings page. */
const SHAPE = `location.hash + ' ' + document.body.innerHTML.length + ' ' + Math.round(scrollY)`;

/** With another account: rows that open a card are clicked too (they are no buttons). */
export const CARDS = `window.__cards = ', [data-act=card], [data-tp], [data-kp], [data-entrykey], [data-zubid]';`;
/** Page script: what "Nur ansehen" must never see outside its own account: a form that can be sent (choosing job slips to print only reads: view-gate.js). */
const OPEN_FORMS = `location.hash.startsWith('#settings') ? 0 : [...document.querySelectorAll('form [type=submit]:not(#slip-print-go)')]
  .filter((b) => b.checkVisibility() && !b.disabled && !b.closest('[data-grp="account"]')).length`;
/** What an account without the right would be told: the server's refusals as text on the page. */
const REFUSED_TEXT = /Fehler beim Laden|Nur ansehen\. Dieses Konto|Nur für Admins/;
/** The refusal of an account with areas of its own */
const AREA_REFUSAL = /Dafür hat dieses Konto keine Berechtigung/;
/** Findings that count for another account: refused requests or pages, server faults, page errors, a form to send. */
const ACCESS_FAULT = /→ 403|→ 5\d\d|das Recht fehlt|Formular zum Absenden|Nur ansehen|Browserfehler rejection|undefined/;

/** Buttons whose result is the state the window starts with (all boxes are checked). */
const ALREADY_DONE = new Set(['Alle anhaken']);
/** Signing out ends the session every later click needs (tests/login-protection-test.mjs covers it). */
const NOT_HERE = /^(⎋ )?Abmelden$|^Angemeldet als/;
/** Requests the app sends around any click: on their own they are no effect of the button. */
const BACKGROUND = /\/api\/(extra-fields|changelog)$/;
/** Buttons and questions that change stored data: clicked a second time with „yes“. */
const CHANGES = /l[öo]sch|entfern|zur[üu]cksetz|buch|verwerf|leeren|aufgebraucht/i;
/** Buttons that only clear what the page itself holds (the list of a goods receipt that is not booked yet). */
const LOCAL_ONLY = /^#goods-receipt › „Leeren“/;
const WINDOW_CLOSERS = /^(Abbrechen|Schließen|Fertig|✕|×)$/;
/** How long a page may take to become quiet; a click without any effect is judged again after the second span (search fields wait before they ask). */
const SETTLE_MS = 6000, LATE_MS = 1200, POLL_MS = 60;

/**
 * A page of the sweep: the route and the part of the page whose buttons are clicked.
 * @typedef {string | { route: string, root: string }} SweepPage
 * A refusal that is right here (a service that is not set up, data that must not be deleted): `at` matches „route › name“, `call` the request
 * („METHOD url → status“) and `message` the line the page writes to the console. Every entry is narrow and says why.
 * @typedef {{ at: RegExp, call?: RegExp, message?: RegExp, why: string }} Expected
 */

/**
 * Sample data the demo does not contain: documents, empty spools and a guest with a wish. Without rows their buttons would not exist.
 * @param {Awaited<ReturnType<typeof startWithApp>>} h
 * @param {Awaited<ReturnType<typeof startFakeMoonraker>>} printer stand-in for a printer on this machine, so that the printer pages have content
 */
export async function seed(h, printer) {
  const { call, guest } = h;
  await setupConnected(h, setFeatures);
  await addFakePrinter(call, 'Voron Attrappe', printer);
  const seeded = await call('POST', 'demo/seed', { mixed: true });
  ok(seeded.status === 200 || seeded.status === 201, `Beispieldaten eingespielt (${seeded.status})`);
  await invoiceSetup(call);
  // what the XRechnung needs, so that its download button delivers a file
  await call('PUT', 'settings', { biz_phone: '0123 456' });
  const customer = await call('POST', 'customers', { name: 'Anna Alt', street: 'A 1', zip: '11111', city: 'Ort', email: 'anna@example.org' });
  for (const [name, price] of [['Ring', 100], ['Kette', 50]]) {
    const p = await call('POST', 'projects', { name });
    await call('PUT', `projects/${p.body.id}`, { name, customer_id: customer.body.id, price_agreed: price, stage: 'delivered' });
    const r = await call('POST', `invoices/project/${p.body.id}`, {});
    if (name === 'Kette') await call('POST', `invoices/${r.body.id}/cancel`, { reason: 'Test' });
  }
  const spool = await call('POST', 'emptyspools', { manufacturer: 'Bambu', name: 'Mehrweg', size_g: 1000, count: 3 });
  ok(spool.status < 300, `Leerspule angelegt (${spool.status} ${JSON.stringify(spool.body).slice(0, 80)})`);
  const invited = await guestInvite(call, guest, 'Gast Eins');
  await guest('POST', '/api/wishes', { title: 'Vase', material: 'PLA', colors: [{ name: 'Rot', hex: '#ff0000' }], quantity: 1 }, invited.cookie);
  await guestInvite(call, guest, 'Gast Zwei');
  await call('POST', 'spools', { manufacturer: 'Test', material: 'PLA', color: 'Leer', color_hex: '#00ff00', weight_g: 1000, price: 20 });
}

/** Refusals that the sample data causes on purpose, on whatever page the button sits. @type {Expected[]} */
const REFUSALS = [
  { at: /Angebot (drucken|als PDF)/, call: /^POST \/api\/invoices\/quote\/\d+(\?pdf=1)? → 400$/, message: /Erst einen Preis festlegen/,
    why: 'the sample projects have no price' },
  { at: /› „Löschen“ mit Ja$/, call: /^DELETE \/api\/(projects|customers)\/\d+ → 4\d\d$/, message: /kann nicht gelöscht werden/, why: 'it has invoices' },
  { at: /^#purchase › „.*Suchen“$/, call: /^POST \/api\/shopping\/\d+\/find → 502$/, message: /./, why: 'no shop answers: the test has no network' },
  { at: /^#settings\?g=others › „Suchen“$/, call: /^GET \/api\/sales\/names\?q= → 400$/, message: /Mindestens 3 Zeichen/, why: 'the search field is empty' },
  { at: /^#settings\?g=power › „Testen“$/, call: /^POST \/api\/power\/cloud\/test → 400$/, why: 'no cloud account is entered' },
  { at: /^#settings\?g=power › „↻ Dosen abfragen“$/, call: /^GET \/api\/power\/scan\?ips= → 400$/, why: 'no address is entered' },
  { at: /^#settings\?g=power › „Aus Home Assistant wählen“$/, call: /^GET \/api\/power\/ha-outlets → 400$/, message: /Adresse und Zugangsschlüssel/,
    why: 'Home Assistant is not set up' },
  { at: /^#settings\?g=printer › „Kamera testen“$/, call: /^GET \/api\/printer\/snapshot\?.*test=1.* → 502$/, message: /./, why: 'the fake printer has no camera' },
  { at: /^#(print(er)?)? › „Kamerabild“/, call: /^GET \/api\/printer\/snapshot\?id=\d+&t=\d+ → 502$/, message: /./, why: 'the fake printer has no camera' },
  { at: /› „Aufzeichnung starten“$/, call: /^POST \/api\/diagnosis\/\d+\/start → 409$/, message: /./, why: 'a recording needs a Bambu connection, or one is already running' },
  { at: /^#settings\?g=backup › „(Jetzt kopieren|Verbindung testen)“$/, call: /^POST \/api\/offsite\/(run|test) → 400$/, message: /Kein Ziel eingetragen/,
    why: 'no network drive is set up' },
  { at: /^#settings\?g=backup › „Komplettsicherung jetzt“$/, call: /^POST \/api\/backup-plan\/full → 400$/, message: /ein Ziel eintragen/, why: 'no network drive' },
  { at: /^#settings\?g=backup › „Jetzt schicken“$/, call: /^POST \/api\/comfort\/report → 400$/, message: /Nicht gesendet/, why: 'no channel is set up' },
  { at: /^#settings\?g=backup › „Beispieldaten laden“$/, call: /^POST \/api\/demo\/seed → 409$/, message: /./, why: 'the sample data is already there' },
  { at: /^#customers › „\+ Kunde“ › „Speichern“$/, call: /^POST \/api\/customers → 400$/, message: /Feld „Name“ fehlt/, why: 'the window is saved empty' },
];

/** One run over some pages: one server, one browser. */
export class Sweep {
  /** @param {any} edge @param {string} base @param {Expected[]} expected */
  constructor(edge, base, expected) {
    Object.assign(this, { edge, base, expected, findings: [], clicks: 0, remembered: '{}', width: 1280 });
    /** @type {{ where: string, root: string, way: any, item: any }[]} clicks to repeat with „yes“ at the end */
    this.changing = [];
  }

  /** Width of the emulated screen. @param {number} width */
  async screen(width) {
    this.width = width;
    await this.edge.dispatch('Emulation.setDeviceMetricsOverride', { width, height: width < 500 ? 800 : 900, deviceScaleFactor: 1, mobile: width < 500 });
  }

  /** Wait until no request is open and the page stays the same for three looks. */
  async settle() {
    let last = '', same = 0;
    for (const end = Date.now() + SETTLE_MS; same < 2 && Date.now() < end;) {
      await wait(POLL_MS);
      // while the page navigates there is no body yet: not settled, and nothing to report
      const now = await this.edge.evalInPage(`document.body && window.__open === 0 && window.__tapped !== false && !document.querySelector('.spinner, .loading') ? ${SHAPE} : ''`);
      same = now && now === last ? same + 1 : 0;
      last = now;
    }
  }

  /** Open the page fresh, every page with exactly what the browser remembered after the first visit. @param {string} route @param {string} [root] */
  async open(route, root = '#view') {
    const { edge, base } = this;
    await edge.dispatch('Page.navigate', { url: `${base}/manifest.webmanifest` });
    await waitInPage(edge, "location.pathname === '/manifest.webmanifest'");
    await edge.evalInPage(`localStorage.clear(); Object.assign(localStorage, ${this.remembered})`);
    await edge.dispatch('Page.navigate', { url: 'about:blank' });
    await edge.dispatch('Page.navigate', { url: `${base}/${route}` });
    await waitInPage(edge, "document.querySelector('#view')?.innerText.trim().length > 0 && window.__open === 0");
    // settings groups and other folds are closed at first; what is inside them is clicked too
    // only inside the part that is clicked: every fold of the settings loads its own data
    await edge.evalInPage(`document.querySelectorAll(${JSON.stringify(`details:is(${root}), :is(${root}) details`)}).forEach((d) => { d.open = true; })`);
    // so are the tools above the roll list („Werkzeuge“)
    await edge.evalInPage(`document.querySelector(${JSON.stringify(root)})?.querySelector('#b-tools[aria-expanded="false"]')?.click()`);
    // and on the phone the buttons for the shopping list
    await edge.evalInPage(`document.querySelector(${JSON.stringify(root)})?.querySelector('.shop-add:not(.open) > .filt-btn')?.click()`);
    await this.settle();
    await edge.evalInPage('window.__errors.length = 0; window.__fx.length = 0');
  }

  /** @param {string} root @returns {Promise<any[]>} */
  async list(root) {
    return JSON.parse(await this.edge.evalInPage(`JSON.stringify((${LIST})(${JSON.stringify(root)}).map(({ key, name, active }) => ({ key, name, active })))`));
  }

  /** Click an element (a select: choose another value). @param {string} root @param {string} key @returns {Promise<boolean>} false = nothing to click */
  async press(root, key) {
    const found = await this.edge.evalInPage(`(() => { const hit = (${LIST})(${JSON.stringify(root)}).find((x) => x.key === ${JSON.stringify(key)}); if (!hit) return '';
      window.__fx.length = 0; const el = hit.el;
      if (el.tagName === 'SELECT') { const other = [...el.options].findIndex((o, i) => i !== el.selectedIndex && !o.disabled); if (other < 0) return '';
        el.selectedIndex = other; el.dispatchEvent(new Event('input', { bubbles: true })); el.dispatchEvent(new Event('change', { bubbles: true })); return 'select'; }
      el.click(); return 'click'; })()`);
    if (found) await this.settle();
    return !!found;
  }

  /** What happened since the click. */
  async observed() {
    /** A value of the page. @param {string} js expression that yields JSON */
    const read = async (js) => JSON.parse(await this.edge.evalInPage(js));
    return { fx: await read('JSON.stringify(window.__fx || [{ kind: "reload" }])'), errors: await read('JSON.stringify(window.__errors || [])'),
      state: await this.edge.evalInPage(STATE), text: await this.edge.evalInPage('document.body.innerText'),
      forms: this.userRole === 'v' ? await this.edge.evalInPage(OPEN_FORMS) : 0 };
  }

  /** Is this refusal named as expected? @param {string} at @param {string} call */
  isExpected(at, call) { return this.expected.some((e) => e.at.test(at) && e.call?.test(call)); }

  /** Is this console line named as expected? @param {string} at @param {string} line */
  isExpectedLine(at, line) { return this.expected.some((e) => e.at.test(at) && e.message?.test(line)); }

  /**
   * Click one element and judge what happened.
   * @param {string} where page and way there
   * @param {string} root
   * @param {{ key: string, name: string, active: boolean }} item
   * @returns {Promise<any[] | null>} what the click caused; null = nothing to click
   */
  async judge(where, root, item) {
    const before = await this.edge.evalInPage(STATE);
    if (!await this.press(root, item.key)) return null;
    this.clicks += 1;
    const at = `${where} › „${item.name}“`;
    if (process.env.SWEEP_LIST) console.log(`Klick ${this.width} ${Math.round(process.uptime())} s: ${at}`);
    let seen = await this.observed();
    /** Did nothing happen? */
    const idle = () => before === seen.state && !seen.fx.some((f) => !BACKGROUND.test(f.url || '')) && !item.active && !ALREADY_DONE.has(item.name);
    if (idle()) { await wait(LATE_MS); await this.settle(); seen = await this.observed(); }
    const known = this.findings.length;
    this.note(at, seen, idle());
    if (process.env.SWEEP_LIST) for (const f of this.findings.slice(known)) console.log(`Befund: ${f}`);
    await this.edge.evalInPage('window.__errors && (window.__errors.length = 0)');
    return seen.fx;
  }

  /** Turn what was seen into findings. @param {string} at @param {Awaited<ReturnType<Sweep['observed']>>} seen @param {boolean} idle */
  note(at, seen, idle) {
    /** Note a finding of this click. @param {string} text */
    const found = (text) => this.findings.push(`${at} (${this.width} px): ${text}`);
    const errors = seen.errors.filter((line) => !this.isExpectedLine(at, line));
    const refused = seen.fx.filter((f) => f.kind === 'fetch' && f.status >= 400)
      .map((f) => `${f.method} ${f.url.replace(this.base, '')} → ${f.status}`).filter((c) => !this.isExpected(at, c));
    if (errors.length) found(`Browserfehler ${errors[0].slice(0, 200)}`);
    if (refused.length) found(refused.join(', '));
    if (/\bundefined\b|\bNaN\b|\[object/.test(seen.text)) found('„undefined“, „NaN“ oder „[object“ im Text');
    if (idle) found('keine Wirkung');
    if (this.userRole && REFUSED_TEXT.test(seen.text) && !(this.userRole === 'n' && at.endsWith(' beim Laden'))) found('die Seite sagt, dass dem Konto das Recht fehlt');
    // a click must not lead into a refusal; a page opened by its address says it rightly
    if (this.userRole === 'n' && !at.endsWith(' beim Laden') && AREA_REFUSAL.test(seen.text)) found('der Klick bringt: das Recht fehlt');
    if (seen.forms) found('ein Formular zum Absenden ist sichtbar');
  }

  /** Remember a click that changes data, to repeat it with „yes“. */
  remember(where, root, item, way, fx) {
    const asked = (fx || []).find((f) => f.kind === 'confirm' || f.kind === 'prompt');
    if (asked && (CHANGES.test(item.name) || CHANGES.test(asked.text))) this.changing.push({ where, root, item, way });
  }

  /** The buttons of one page and of the windows they open. @param {string} route @param {string} root @param {Set<string>} done keys clicked before */
  async page(route, root, done) {
    await this.open(route, root);
    const loaded = await this.observed();
    this.note(`${route} beim Laden`, loaded, false);
    const items = (await this.list(root)).filter((i) => !NOT_HERE.test(i.name) && !done.has(i.key));
    if (process.env.SWEEP_COUNT) { console.log(`${route}: ${items.length}\n${items.map((i) => i.key).join('\n')}`); return; }
    // some pages only show figures: what counts is that they show something
    if (this.width === 1280) ok(items.length > 0 || loaded.text.trim().length > 40, `${route}: ${items.length} Arten von Knöpfen und Filtern`);
    for (const item of items) {
      done.add(item.key);
      await this.open(route, root);
      this.remember(route, root, item, null, await this.judge(route, root, item));
      if (!await this.edge.evalInPage("!!document.querySelector('#modal')?.checkVisibility()")) continue;
      await this.window(route, root, item, done);
    }
  }

  /** The buttons of the window that a click opened. */
  async window(route, root, opener, done) {
    // one window reached from many places (the news, a picker) is clicked through once: it is known by its title
    const title = await this.edge.evalInPage("(document.querySelector('#modal h2, #modal h3')?.textContent || '').replace(/\\d+/g, '')");
    for (const inner of process.env.SWEEP_SHALLOW ? [] : await this.list('#modal')) {
      const key = `modal ${title} ${inner.key}`;
      if (WINDOW_CLOSERS.test(inner.name) || /submit/.test(inner.key) || done.has(key)) continue;
      done.add(key);
      await this.open(route, root);
      await this.press(root, opener.key);
      const where = `${route} › „${opener.name}“`;
      this.remember(where, '#modal', inner, { route, root, opener }, await this.judge(where, '#modal', inner));
      await this.typedKept(route, root, opener, inner);
    }
  }

  /**
   * Nothing typed gets lost (L13-1): type into the window, press the button again. If the window is gone afterwards, the input must have gone to
   * the server or the app must have asked.
   */
  async typedKept(route, root, opener, inner) {
    await this.open(route, root);
    await this.press(root, opener.key);
    const typed = await this.edge.evalInPage(TYPE_SOMETHING);
    if (!typed) return;
    if (!await this.press('#modal', inner.key)) return;
    const seen = await this.observed();
    const safe = seen.fx.some((f) => ['confirm', 'link', 'print', 'window'].includes(f.kind) || (f.kind === 'fetch' && f.method !== 'GET'));
    // the same window, or one drawn anew that took the typed value along (template of a storage location)
    const there = await this.edge.evalInPage(`!!document.querySelector('#modal[open] form[data-probe]')
      || [...document.querySelectorAll('#modal[open] form [name]')].some((e) => e.name + '=' + e.value === ${JSON.stringify(typed)})`);
    if (!there && !safe) this.findings.push(`${route} › „${opener.name}“ › „${inner.name}“ (${this.width} px): Getipptes geht verloren`);
    await this.edge.evalInPage('window.__errors && (window.__errors.length = 0)');
  }

  /** Delete, reset, book: with „yes“ the server has to accept a change. Last, because the data goes away. */
  async confirmed() {
    for (const { where, root, item, way } of this.changing) {
      await this.open(way ? way.route : where, way ? way.root : root);
      if (way) await this.press(way.root, way.opener.key);
      await this.edge.evalInPage('window.__yes = true');
      if (!await this.press(root, item.key)) continue;
      this.clicks += 1;
      const at = `${where} › „${item.name}“ mit Ja`;
      const seen = await this.observed();
      const calls = seen.fx.filter((f) => f.kind === 'fetch' && f.method !== 'GET').map((f) => `${f.method} ${f.url.replace(this.base, '')} → ${f.status}`);
      if (process.env.SWEEP_LIST) console.log(`Klick: ${at}: ${calls.join(', ')}`);
      const refused = calls.filter((c) => / → [45]\d\d$/.test(c) && !this.isExpected(at, c));
      const errors = seen.errors.filter((line) => !this.isExpectedLine(at, line));
      if (errors.length || refused.length) this.findings.push(`${at}: ${errors[0] || refused.join(', ')}`);
      if (!calls.length && !LOCAL_ONLY.test(at) && !seen.fx.some((f) => f.kind === 'link')) this.findings.push(`${at}: keine Änderung an den Server geschickt`);
    }
  }
}

/**
 * Click through the pages in both widths.
 * @param {Sweep} run
 * @param {{ route: string, root: string }[]} list
 * @param {boolean} menus
 */
async function clickAll(run, list, menus) {
  /** @type {Set<string>[]} */
  const done = list.map(() => new Set());
  for (const width of [1280, 375]) {
    await run.screen(width);
    for (const [n, { route, root }] of list.entries()) await run.page(route, root, done[n]);
    if (menus) await run.page(list[0].route, '.tabbar, #subnav', new Set());
  }
  await run.screen(1280);
}

/**
 * A browser that is signed in and has put away what the first visit shows.
 * @param {any} edge
 * @param {Awaited<ReturnType<typeof startWithApp>>} h
 * @param {Expected[]} expected
 * @returns {Promise<Sweep>}
 */
export async function prepare(edge, h, expected, userRole, Kind = Sweep) {
  await edge.dispatch('Page.addScriptToEvaluateOnNewDocument', { source: ERROR_CATCHER });
  await edge.dispatch('Page.addScriptToEvaluateOnNewDocument', { source: RECORD });
  await edgeCookie(edge, h.call.jar[userRole || 'a'], h.app.H);
  if (userRole) await edge.dispatch('Page.addScriptToEvaluateOnNewDocument', { source: CARDS });
  const run = new Kind(edge, h.app.H, [...REFUSALS, ...expected]);
  run.userRole = userRole;
  await run.screen(1280);
  await run.open('#stock');
  await edge.evalInPage("[...document.querySelectorAll('#modal button')].find((b) => b.textContent.trim() === 'Später')?.click()");
  await run.settle();
  // the news of the newest version count as read: their window would otherwise open on top of the pages and be clicked again and again
  await edge.evalInPage("api('GET', 'changelog').then((c) => statusMarkChangelogSeen(c.entries[0].title))");
  run.remembered = await edge.evalInPage('JSON.stringify(localStorage)');
  return run;
}

/**
 * Click, report the findings and look for overflow.
 * @param {Sweep} run
 * @param {{ route: string, root: string }[]} list
 * @param {{ menus?: boolean, overflow?: boolean }} opt
 */
async function report(run, list, { menus = false, overflow = true }) {
  await clickAll(run, list, menus);
  // overflow is judged with the sample data still there and the session alive; the clicks with „yes“ take both away
  if (overflow) await overflowCheck(run, list);
  await run.screen(1280);
  await run.confirmed();
  console.log(`${run.clicks} Klicks`);
  // as another account only what concerns its rights counts, the rest is the job of the admin sweeps
  const faults = run.userRole ? run.findings.filter((f) => ACCESS_FAULT.test(f)) : run.findings;
  for (const f of faults) console.log(`Befund: ${f}`);
  ok(!faults.length, `${faults.length} Befunde bei ${run.clicks} Klicks`);
}

/**
 * Accounts "Nur ansehen" and "Werkstatt", with every function switched on so that every button exists. The network search stays off.
 * @param {Awaited<ReturnType<typeof startWithApp>>} h
 */
async function otherAccount(h) {
  await loginTestAccounts(h.call, 'password-role-1234');
  await allFeatures(h);
}

/** Every function on, so that every button exists; the network search stays off. @param {Awaited<ReturnType<typeof startWithApp>>} h */
export async function allFeatures(h) {
  const on = Object.fromEntries(FEATURES.map((f) => [f.key, true]));
  delete on.network_search;
  await setFeatures(h.call, on);
}

/**
 * Run the sweep over the pages and report.
 * @param {SweepPage[]} pages
 * @param {{ expected?: Expected[], menus?: boolean, overflow?: boolean, userRole?: 'v'|'w'|'n' }} [opt] `menus`: also the tab bar and the tabs below the title;
 *   `userRole`: browse as "Nur ansehen" (v), "Werkstatt" (w) or without any area (n) with every function switched on
 * @returns {Promise<void>}
 */
export async function sweep(pages, opt = {}) {
  if (process.env.SWEEP_DOUBLE) return (await import('./every-button-double.mjs')).doubleSweep(pages);
  requireEdge();
  const only = process.env.SWEEP ? process.env.SWEEP.split(',') : null;
  const list = (only || pages).map((p) => (typeof p === 'string' ? { route: p, root: '#view' } : p));
  const h = await startWithApp('lh-sweep-');
  const printer = await startFakeMoonraker('sweep');
  let edge, start;
  try {
    await seed(h, printer);
    if (opt.userRole) await otherAccount(h);
    ({ start, edge } = await edgeBegin('edge-sweep-'));
    await report(await prepare(edge, h, opt.expected || [], opt.userRole), list, opt);
  } catch (err) {
    ok(false, `error: ${/** @type {Error} */ (err).stack}`);
  } finally {
    if (edge) edge.closeEdge();
    if (start) await edgeStop(start);
    await h.stopServers();
    printer.srv.close();
  }
}

/** Every page in both widths, light and dark, without horizontal overflow. @param {Sweep} run @param {{ route: string, root: string }[]} list */
async function overflowCheck(run, list) {
  await eachScreen(run.edge, async ({ tag, width, dark }) => {
    for (const { route, root } of list) {
      await run.open(route, root);
      await shotOf(run.edge, `page-${route.replace(/[^a-z]+/g, '-')}-${width}-${dark ? 'dark' : 'light'}`);
      ok(!await run.edge.evalInPage(`document.documentElement.scrollWidth > ${width}`), `${tag}: ${route}: kein Überlauf`);
    }
  });
}
