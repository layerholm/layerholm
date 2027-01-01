// Search for new versions: on by default, the switch (wizard, More › Status) works; the wizard ticks the box in advance.
import crypto from 'node:crypto';
import vm from 'node:vm';
import { ok, startServer, client, setFeatures } from './helpers.mjs';
import { loadScripts, lockSource } from './unit/browser-source.mjs';

/** Last step of the setup wizard: submit with the box ticked or not. */
async function wizardFinish(api, checked) {
  let submit;
  const page = loadScripts(['folds.js', 'setup.js', 'status.js'], {
    /** Stand-in of the page: setItem. */
    ROUTES: {}, api, state: {}, location: { origin: 'http://x', hash: '' }, sessionStorage: { setItem() {}, removeItem() {} }, jumpTarget: () => '', demoSeed() {},
    usageQuestionHtml: () => '', featSettingsHtml: () => '', TERMS_UNCHECKED: '', esc: String, feat: () => true, $: () => null,
    /** Stand-in of the page: the form of the dialog. */
    formEl: () => ({ dataset: {} }),
    /** The guided tour (tour.js): the wizard tells it that it is over. */
    tourOffer() {}, tourAsk() {},
    /** The mark „Update da“ in the menu (update-notice.js), and an error shown to the person. */
    updMarkRefresh() {}, fail: (/** @type {Error} */ e) => { throw e; },
    /** Stand-in of the page: the dialog of the wizard and its close buttons. */
    $$: () => [], formModal: { oncancel: null, querySelector: () => null }, formAfterClose() {}, localStorage: { getItem: () => null, removeItem() {} },
    /** Stand-in of the page: formOpenModal. */
    formOpenModal: (o) => { submit = o.onSubmit; },
  });
  page.authWizardStep(5);
  await submit({}, { update_check: { checked } });
}
/** Click the switch on the status page, labelled as the page shows it for this state. */
async function statusToggle(api, updates) {
  let click, done;
  const redrawn = new Promise((resolve) => { done = resolve; });
  const page = loadScripts(['status.js'], { ROUTES: {}, api, state: {}, esc: String, isAdmin: () => true });
  const label = /id="st-update-toggle">([^<]*)</.exec(page.statusUpdatesHtml(updates))[1];
  Object.assign(page, {
    /** Stand-in of the page: addEventListener. */
    $: (sel) => (sel === '#st-update-toggle' ? { addEventListener: (_t, fn) => { click = fn; } } : { addEventListener() {} }), $$: () => [],
    /** Stand-in of the page: fail. */
    fail: (e) => { throw e; }, statusReload: () => done(), updMarkRefresh() {},
  });
  vm.runInContext(lockSource(), page);
  page.statusWire();
  await click({ currentTarget: { textContent: label } });
  await redrawn;
}

const S = await startServer();
const call = client(S.H, { strictMode: true });
try {
  await call('POST', 'auth/setup', { name: 'chef', password: crypto.randomBytes(9).toString('hex') });
  const on = (await call('GET', 'status')).updates;
  ok(on.an === true && on.available === null, `ab Werk an: ${on.text}`);
  await setFeatures(call, { update_check: false });
  const off = (await call('GET', 'status')).updates;
  ok(off.an === false && /aus/.test(off.text), `ausgeschaltet: ${off.text}`);
  await setFeatures(call, { update_check: true });
  ok((await call('GET', 'status')).updates.an === true, 'wieder an');
  // UI: the wizard ticks the box unless it was switched off before; its buttons talk to this server
  /** The page's api(), answered by the running server. */
  const api = async (m, p, body) => call(m, p, body);
  /** Stand-in of the page: card. */
  const card = (on) => vm.runInContext('authWizardUpdateCard()', loadScripts(['setup.js'], { feat: () => on }));
  ok(/name="update_check" checked/.test(card(true)) && !/checked/.test(card(false)), 'Assistent hat die Suche vorausgewählt, außer sie war ausgeschaltet');
  await setFeatures(call, { email: true });
  await wizardFinish(api, false);
  ok((await call('GET', 'status')).updates.an === false, 'ein entfernter Haken schaltet die Suche aus');
  ok((await call('GET', 'settings')).ui.features.email === true, 'andere Schalter bleiben beim Umschalten erhalten');
  await wizardFinish(api, true);
  ok((await call('GET', 'status')).updates.an === true, 'mit Haken bleibt die Suche an');
  await statusToggle(api, (await call('GET', 'status')).updates);
  ok((await call('GET', 'status')).updates.an === false, 'Schalter unter Mehr › Status › Updates schaltet aus');
  await statusToggle(api, (await call('GET', 'status')).updates);
  ok((await call('GET', 'status')).updates.an === true, 'und wieder an');
} finally { await S.stop(); }
