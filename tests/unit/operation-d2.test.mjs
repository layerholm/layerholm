// Review run 10, pass 2: operation (l2d2-1, -3, -6, -8, -11, -12, -14, -15, -16, -18 and the texts). The browser files run in a
// vm environment; whatever they need from other files when loading is replaced by a stub. Run: node --test tests/unit/
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';

const PUBLIC = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', '..', 'layerholm', 'public');
const MAX_ROUND = 120;

/**
 * Passes a callback through without a name of its own: stubs below stand as properties, which the style checker otherwise requires JSDoc for one by one.
 * @param {Function} f callback
 * @returns {Function} the same callback
 */
function o(f) { return f; }
/** Stub for everything a file needs from other files when loading (callable, arbitrarily deep). @returns {any} */
function stub() {
  return new Proxy(() => {}, {
    get: o((/** @type {any} */ _t, /** @type {any} */ k) => (k === Symbol.toPrimitive ? () => '' : stub())), apply: o(() => stub()), construct: o(() => stub()),
  });
}
/**
 * Fresh environment for browser files.
 * @param {Record<string, any>} replacement stubs for missing names
 * @param {Record<string, any>} extra own stubs (take precedence)
 * @returns {any} vm environment
 */
function environment(replacement, extra) {
  return vm.createContext({ document: { getElementById: o(() => stub()), addEventListener: o(() => {}), querySelector: o(() => null) },
    window: { addEventListener: o(() => {}) }, location: {}, console, fetch: o(() => new Promise(() => {})), ROUTES: {}, iconHtml: String, ...replacement, ...extra });
}
/**
 * Load files into an environment.
 * @param {string[]} files file names in public/
 * @param {any} ctx vm environment
 * @returns {string|null} name missing from another file (null = everything loaded)
 */
function ladeAttempt(files, ctx) {
  try {
    for (const file of files) vm.runInContext(fs.readFileSync(path.join(PUBLIC, file), 'utf8'), ctx, { filename: file });
    return null;
  } catch (e) {
    const m = /^(\w+) is not defined$/.exec(e.message);
    if (!m) throw e;
    return m[1];
  }
}
/**
 * Load browser files; if a name from another file is missing during loading, it is replaced by a stub and loading restarts in a
 * fresh environment (const cannot be declared twice).
 * @param {string[]} files file names in public/
 * @param {Record<string, any>} [extra] own stubs (take precedence)
 * @returns {any} environment; functions and constants can be read with vm.runInContext
 */
function load(files, extra = {}) {
  /** @type {Record<string, any>} */ const replacement = {};
  for (let round = 0; round < MAX_ROUND; round++) {
    const ctx = environment(replacement, extra), missing = ladeAttempt(['legacy/old-names.js', ...files], ctx);
    if (!missing) return ctx;
    replacement[missing] = stub();
  }
  throw new Error('zu viele fehlende Namen');
}
/** Read a value from the environment. @param {any} ctx @param {string} printout @returns {any} */
function read(ctx, printout) { return vm.runInContext(printout, ctx); }
/** HTML roughly as text (tags removed, whitespace collapsed). @param {string} html @returns {string} */
function text(html) { return String(html).replace(/<[^>]*>/g, ' ').replace(/\s+/g, ' ').trim(); }
/** Text as a string for esc(). @param {any} x @returns {string} */
function alsText(x) { return String(x); }
/** Source text of a file in public/. @param {string} file @returns {string} */
function source(file) { return fs.readFileSync(path.join(PUBLIC, file), 'utf8'); }

test('l2d2-1: Inventur ohne Lagerort bietet „Lagerort anlegen“ und nennt den Weg ohne Lagerort', () => {
  const ctx = load(['stocktaking.js'], { INV_NO_LOCATION: '__none' });
  const withValue = read(ctx, 'invNoLocationsHtml(2)');
  assert.match(withValue, /id="i-addloc"/);
  assert.match(text(withValue), /Noch kein Lagerort angelegt/);
  assert.match(text(withValue), /Rollen ohne Lagerort/);
  assert.doesNotMatch(text(read(ctx, 'invNoLocationsHtml(0)')), /Rollen ohne Lagerort/);
  ctx.viewerOnly = o(() => true); // "view only" creates no storage locations
  assert.doesNotMatch(read(ctx, 'invNoLocationsHtml(1)'), /i-addloc/);
});

test('l2d2-3 / l2d2-8: Typauswahl nennt Creality K2 bei Klipper; „bad port“ wird verständlich, auch in der Statuszeile', () => {
  const ctx = load(['terms.js', 'printer-drawings.js', 'basics.js', 'printer.js'], { esc: alsText });
  const moon = read(ctx, "DRAWING_IFACES.find((x) => x.id === 'moonraker')");
  assert.match(moon.pickLabel, /Creality K1\/K2/);
  assert.equal(moon.name, 'Klipper (Moonraker)'); // card and diagnostics keep the short name
  assert.match(moon.hint, /Nicht an echtem Gerät geprüft/); // untested is visible
  const status = read(ctx, "printerStatusHtml({ status: 'error', enabled: true, configured: true, error: '127.0.0.1:9: bad port' })");
  assert.doesNotMatch(status, /bad port/);
  assert.match(status, /Port ist gesperrt/);
});

/**
 * Board environment with recorded calls and an answer to the confirmation prompt.
 * @param {{ question: boolean, lastOne?: string|null }} answers answer to the confirmation prompt (and the most recent one asked)
 * @param {any[]} calls the calls to the server end up here
 * @returns {any} environment
 */
function boardEnvironment(answers, callLog) {
  const ctx = load(['sales.js'], {
    esc: alsText, toast: o(() => {}), fail: o((/** @type {Error} */ e) => { throw e; }),
    api: o(async (/** @type {string} */ method, /** @type {string} */ urlPath, /** @type {any} */ body) => { callLog.push({ httpMethod: method, urlPath, body }); return {}; }),
    confirm: o((/** @type {string} */ question) => { answers.lastOne = question; return answers.question; }),
    formChangesTap: o(async (/** @type {any} */ seen) => seen), // nothing changed on another device
  });
  ctx.renderOrders = o(() => {}); // otherwise sales.js redraws the whole page
  return ctx;
}

test('l2d2-11: Tafel – „Abgeholt / verschickt“ fragt nach, bevor das Projekt abgeschlossen wird', async () => {
  const callLog = [], answers = { question: false, lastOne: /** @type {string|null|undefined} */ (undefined) };
  const ctx = boardEnvironment(answers, callLog);
  const project = { id: 7, name: 'Halter', stage: 'finished' };
  const names = { finished: 'Fertig', delivered: 'Abgeholt / verschickt', printing: 'In Druck' };
  await read(ctx, 'salesBoardMoveTo')(project, 'delivered', names);
  assert.equal(callLog.length, 0, 'ohne Ja wird nichts geändert');
  assert.match(String(answers.lastOne), /abgeschlossen/);
  answers.question = true;
  await read(ctx, 'salesBoardMoveTo')(project, 'delivered', names);
  assert.equal(callLog.length, 1);
  assert.equal(callLog[0].body.closed, true);
  answers.lastOne = null; // other columns need no confirmation prompt
  await read(ctx, 'salesBoardMoveTo')(project, 'printing', names);
  assert.equal(answers.lastOne, null);
  assert.equal(callLog.length, 2);
});

test('l2d2-11: die Tafel erklärt, wie Anfrage, Fertig und Abgeholt zusammenhängen', () => {
  const ctx = load(['sales.js'], { esc: alsText, featUsageKind: o(() => 'selling') });
  assert.match(text(read(ctx, "salesBoardBarHtml({ projects: [] }, 'tafel')")), /Anfrage, Angebot, In Druck.*Fertig.*Abgeholt \/ verschickt/);
});

test('l2d2-12: bei eigenem Wunsch keine „Nachricht an“ sich selbst', () => {
  const ctx = load(['print-wishes.js'], { me: { id: 1 }, WISH_OPEN: ['new'], esc: alsText });
  assert.equal(read(ctx, "wishWriteHtml({ id: 5, status: 'new', user_id: 1, user_name: 'Chef' })"), '');
  assert.match(read(ctx, "wishWriteHtml({ id: 6, status: 'new', user_id: 2, user_name: 'Anna' })"), /Nachricht an Anna/);
});

test('l2d2-14: Assistent Schritt 4 – Knöpfe sagen, was sie tun', () => {
  const ctx = load(['folds.js', 'setup.js'], { esc: alsText, feat: () => true }); // the update card reads the switch
  const step = read(ctx, 'authWizardStepsFinish()')[4];
  assert.equal(step.next, 'Später entscheiden');
  assert.match(text(step.body), /Später entscheiden.*Assistent beenden/);
  assert.doesNotMatch(step.body, /Überspringen/);
  let dialog = /** @type {any} */ (null);
  const wizard = load(['setup.js'], { esc: alsText, formModal: null, formOpenModal: o((/** @type {any} */ d) => { dialog = d; return stub(); }) });
  wizard.authWizardStepsTable = o(() => ({ 4: { title: 'x', body: '', next: 'y' } }));
  wizard.authWizardWireEncryptButton = o(() => {});
  read(wizard, 'authWizardStep')(4);
  assert.equal(dialog.cancelLabel, 'Assistent beenden');
  const button = { textContent: '' }, listener = { f: /** @type {any} */ (null) };
  const hear = o((/** @type {string} */ _t, /** @type {any} */ f) => { listener.f = f; });
  const fields = [{ value: '', addEventListener: hear }, { value: '', addEventListener: o(() => {}) }];
  ctx.formModal = { querySelector: o(() => button), querySelectorAll: o(() => fields) };
  read(ctx, 'authWizardWireEncryptButton')();
  assert.equal(button.textContent, 'Später entscheiden');
  fields[0].value = 'abc'; // the button changes with the password field
  listener.f();
  assert.equal(button.textContent, 'Verschlüsseln und weiter');
});

test('l2d2-15: Assistent – „Doch ohne Drucker weitermachen“ vergisst Auswahl und „Von Hand“', () => {
  const click = { f: /** @type {any} */ (null) }, box = { innerHTML: '' };
  const without = { addEventListener: o((/** @type {string} */ _t, /** @type {any} */ f) => { click.f = f; }) };
  const ctx = load(['setup.js'], { $: o((/** @type {string} */ s) => (s === '#wz-found' ? box : s === '#wz-without' ? without : null)), esc: alsText });
  vm.runInContext('authByHand = true;', ctx);
  read(ctx, 'authWizardShowFoundPrinter')();
  assert.match(box.innerHTML, /wz-without/);
  click.f();
  assert.equal(read(ctx, 'authByHand'), false);
  assert.equal(read(ctx, 'authPick'), null);
  assert.match(box.innerHTML, /Weiter ohne Drucker/);
});

/**
 * The usage section of the settings with these switches.
 * @param {boolean} wishes are wishes switched on
 * @returns {string} markup
 */
function usageSection(wishes) {
  const ctx = load(['usage-kind.js'], { esc: alsText, state: { settings: {} }, legacyValue: o(() => ''), isAdmin: o(() => true),
    feat: o((/** @type {string} */ k) => k === 'wishes' && wishes),
   
    featDeviations: o(() => ['invoicing']), featUsageKind: o(() => 'personal'), featTitle: o(() => 'Rechnungen'), jumpTarget: o(() => '#x'),
    usageTitle: o(() => 'Nur für mich'), USAGE_KINDS: [] });
  return read(ctx, 'usageSettingsHtml()');
}

test('l2d2-5 / -19: „anders eingestellt“ ist keine Fehlermeldung mehr; Hinweis auf ausgeschaltete Wünsche', () => {
  const off = text(usageSection(false));
  assert.doesNotMatch(off, /anders eingestellt, als/);
  assert.match(off, /Die Liste zeigt, wo der Stand von den Vorgaben abweicht/);
  assert.match(usageSection(false), /Gäste sind ab Werk <b>aus<\/b>/);
  assert.doesNotMatch(usageSection(true), /usage-wishes-off/, 'wishes on: no hint');
});

/**
 * Program files (lib, public without help data) in which the old German participle of "slice" still appears.
 * @returns {string[]} places found
 */
function filesWithAgeSpelling() {
  const root = path.join(PUBLIC, '..');
  const hit = [];
  for (const folder of ['lib', 'public']) {
    const files = fs.readdirSync(path.join(root, folder)).filter((d) => d.endsWith('.js') && !/^(help-data|help-faq-[12])\.js$/.test(d));
    hit.push(...files.filter((d) => /[Gg]eslicete/.test(fs.readFileSync(path.join(root, folder, d), 'utf8'))).map((d) => `${folder}/${d}`));
  }
  return hit;
}

test('l2d2-7: „geslicete“ ist im Programm „geslicte“ (Hilfe-Daten und Doku gehören der Doku-Sitzung)', () => {
  assert.deepEqual(filesWithAgeSpelling(), []);
});

test('l2d2-18: Reiterzeile meldet, dass rechts noch mehr ist', () => {
  // colour of the dark info bar and the fading edge are measured in tests/ui-measure-l11-edge-test.mjs
  const ctx = load(['router.js']), classes = new Set();
  const classList = { toggle: o((/** @type {string} */ k, /** @type {boolean} */ an) => { if (an) classes.add(k); else classes.delete(k); }) };
  ctx.setTimeout = o((/** @type {Function} */ f) => f());
  /** No layout here: nothing to observe. */
  ctx.ResizeObserver = class {
    /** Nothing changes its size. @returns {void} */
    observe() {}
  };
  read(ctx, 'routerSubnavEdgeHint')({ scrollLeft: 0, clientWidth: 100, scrollWidth: 300, addEventListener: o(() => {}), classList });
  assert.deepEqual([...classes], ['more-right']);
});

const USAGE_KINDS = [{ key: 'personal', title: 'Nur für mich' }, { key: 'friends', title: 'Für Freunde und Bekannte' }, { key: 'selling', title: 'Ich verkaufe' }];
/** Comparison via JSON (values from the vm environment have their own prototypes). @param {any} x @param {any} y @returns {void} */
function same(x, y) { assert.equal(JSON.stringify(x), JSON.stringify(y)); }
/**
 * Load the usage-mode file with a fake storage and a fake server.
 * @param {Record<string, any>} settings state of state.settings
 * @param {string} current current usage mode
 * @returns {{ ctx: any, callLog: any[], toasts: string[] }} environment and recording
 */
function usageEnvironment(settings, current) {
  /** @type {any[]} */ const callLog = [];
  /** @type {string[]} */ const toasts = [];
  const state = { settings: settings };
  const ctx = load(['usage-kind.js'], { USAGE_KINDS: USAGE_KINDS, state, featUsageKind: o(() => current), applyFeatures: o(() => {}),
    toast: o((/** @type {string} */ m) => toasts.push(m)),
    fail: o((/** @type {any} */ e) => { throw e; }), isAdmin: o(() => true), sessionStorage: { getItem: o(() => null), setItem: o(() => {}) },
    api: o(async (/** @type {string} */ m, /** @type {string} */ u, /** @type {any} */ b) => { callLog.push({ m, u, b }); return { ...settings, ...b }; }) });
  return { ctx, callLog, toasts };
}

test('Haftungshinweis bei „Ich verkaufe“: erst fragen, bei Abbruch bleibt die vorige Nutzungsart und nichts geht an den Server', async () => {
  const { ctx, callLog, toasts } = usageEnvironment({}, 'personal');
  let asked = 0;
  ctx.usageLiabilityQuestion = o(async () => { asked++; return false; });
  assert.equal(await read(ctx, "usageSwitch('selling')"), false);
  assert.equal(asked, 1);
  assert.equal(callLog.length, 0, 'abgebrochen: kein PUT');
  assert.match(toasts[0], /bleibt bei „Nur für mich“/);
});

test('Haftungshinweis: bestätigt → ein PUT mit haftung_bestaetigt; „Für Freunde“ und schon Bestätigtes fragen nicht', async () => {
  const a = usageEnvironment({ vat_answered: true }, 'personal'); // the tax question is covered in tests/vat-question-edge-test.mjs
  let asked = 0;
  a.ctx.usageLiabilityQuestion = o(async () => { asked++; return true; });
  assert.equal(await read(a.ctx, "usageSwitch('selling')"), true);
  same(a.callLog.map((x) => x.b), [{ usage_type: 'selling', liability_confirmed: true }]);
  assert.equal(await read(a.ctx, "usageSwitch('friends')"), true);
  assert.equal(asked, 1, 'Freunde: keine Frage');
  same(a.callLog[1].b, { usage_type: 'friends' });
  const b = usageEnvironment({ vat_answered: true, sale_liability: { name: 'chef', at: '2026-12-08T10:00:00Z' } }, 'personal');
  b.ctx.usageLiabilityQuestion = o(async () => { throw new Error('darf nicht fragen'); });
  assert.equal(await read(b.ctx, "usageSwitch('selling')"), true);
  same(b.callLog[0].b, { usage_type: 'selling' }, 'schon bestätigt: ohne haftung_bestaetigt');
});

test('Haftungshinweis, bestehende Installation: einmal beim Öffnen der Einstellungen, Abbruch ändert nichts, Nicht-Verkauf fragt nie', async () => {
  const a = usageEnvironment({}, 'selling');
  a.ctx.usageLiabilityQuestion = o(async () => true);
  assert.equal(await read(a.ctx, 'usageLiabilityCatchUp()'), true);
  same(a.callLog.map((x) => x.b), [{ liability_confirmed: true }]);
  const b = usageEnvironment({}, 'selling');
  b.ctx.usageLiabilityQuestion = o(async () => false);
  assert.equal(await read(b.ctx, 'usageLiabilityCatchUp()'), false);
  assert.equal(b.callLog.length, 0);
  const c = usageEnvironment({}, 'friends');
  c.ctx.usageLiabilityQuestion = o(async () => { throw new Error('darf nicht fragen'); });
  assert.equal(await read(c.ctx, 'usageLiabilityCatchUp()'), false);
});

/**
 * Open the liability window against a fake document; confirm() must not be used.
 * @returns {{ created: string[], shown: number[], answer: Promise<boolean> }}
 */
function liabilityWindow() {
  const created = /** @type {string[]} */ ([]), shown = [0];
  const dlg = { addEventListener: o(() => {}), querySelector: o(() => ({ addEventListener: o(() => {}) })), showModal: o(() => { shown[0]++; }) };
  const ctx = load(['usage-kind.js'], { confirm: o(() => { throw new Error('confirm() used'); }), $$: o(() => []), formAppModalHtml: o(() => ''),
    document: { createElement: o((/** @type {string} */ t) => { created.push(t); return dlg; }), body: { appendChild: o(() => {}) }, addEventListener: o(() => {}) } });
  return { created, shown, answer: read(ctx, 'usageLiabilityQuestion')() };
}

test('Haftungshinweis: Text vollständig, eigenes Fenster statt confirm(), Link zur Hilfe', () => {
  const ctx = usageEnvironment({}, 'personal').ctx;
  const t = text(read(ctx, 'USAGE_LIABILITY_HTML'));
  const parts = ['Layerholm ist kostenlos', 'privat ohne Gewähr', 'auf eigenes Risiko', 'Rechnungen, Steuern, Datenschutz und die verkauften Teile', 'allein du verantwortlich'];
  for (const s of [...parts, 'Haftungshinweis']) assert.ok(t.includes(s), s);
  assert.match(read(ctx, 'USAGE_LIABILITY_HTML'), /href="\/#help" target="_blank"/);
  const win = liabilityWindow();
  assert.deepEqual([win.created, win.shown[0]], [['dialog'], 1], 'own window, shown once, no confirm()');
});

test('Haftungshinweis im Assistenten: Abbruch stellt die vorige Wahl wieder ein, nichts geht an den Server', async () => {
  const set = [];
  const radios = { personal: { checked: false }, selling: { checked: true } };
  const u = usageEnvironment({}, 'personal');
  const ctx = load(['usage-kind.js'], { USAGE_KINDS: USAGE_KINDS, state: { settings: {} }, featUsageKind: o(() => 'personal'), applyFeatures: o(() => {}), toast: o(() => {}),
    fail: o((/** @type {any} */ e) => { throw e; }),
    $: o((/** @type {string} */ s) => (s.includes(':checked') ? { value: 'selling' } : radios[/value="(\w+)"/.exec(s)?.[1] ?? ''] ?? null)),
    api: o(async (/** @type {string} */ _m, /** @type {string} */ _u, /** @type {any} */ b) => { set.push(b); return {}; }) });
  ctx.usageLiabilityQuestion = o(async () => false);
  await read(ctx, 'usageQuestionSave()');
  same(set, []);
  assert.equal(radios.personal.checked, true);
  assert.ok(u.ctx);
});
