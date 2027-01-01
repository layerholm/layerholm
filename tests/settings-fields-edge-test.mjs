// Every named field of every settings form: change it, save, reload the page, the value is the same and stored on the server (p14c M1:
// „Ladenhüter (Tage)“ was never sent, yet the app said „Gespeichert“). Secrets stay empty after reload and no answer returns them.
// The fields and where they are stored: tests/settings-fields-forms.mjs.
import path from 'node:path';
import './offline.mjs';
import { ok, client, startServer, setFeatures, tempDir } from './helpers.mjs';
import { requireEdge, edgeSession } from './edge-page.mjs';
import { settled } from './edge-cdp.mjs';
import { settingsForms, ACTION_FORMS, EVENT_FIELD, QUIET_FIELD } from './settings-fields-forms.mjs';
import { extraFields } from './settings-fields-extra.mjs';
import { FEATURES } from '../layerholm/lib/core/features.js';

requireEdge();
const PASSWORD = 'Testpasswort-123', NEW_PASSWORD = 'Neues-Testpasswort-456';
const s = await startServer(), call = client(s.H);
const dir = tempDir('settings-fields-');

/** Set the account up, switch every feature on and add a second printer (quiet hours per printer). @returns {Promise<void>} */
async function prepare() {
  await call('POST', 'auth/setup', { name: 'Chef', password: PASSWORD });
  await setFeatures(call, Object.fromEntries(FEATURES.map((f) => [f.key, true])));
  await call('POST', 'printers', { name: 'Zweiter' });
  await call('POST', 'printers', { name: 'Dritter' });
  await call('POST', 'printers', { name: 'Vierter' }); // taken out of operation by its card
  await call('PUT', 'printer/config', { id: 1, iface: 'moonraker', model: 'H2C' });
}

/** Keeps the refused writes of the page, to say what the server answered. */
const REFUSALS = `window.__refused = []; const __f = window.fetch.bind(window); window.fetch = async (u, o) => { const r = await __f(u, o);
  if (o && o.method !== 'GET' && r.status >= 400) window.__refused.push(o.method + ' ' + u + ' ' + r.status + ' ' + await r.clone().text()); return r; };`;
/** Page script: fold everything out. */
const UNFOLD = `document.querySelectorAll('details').forEach((d) => { d.open = true; })`;
/** Page script: names of the fields of all forms of the page, per form. */
const NAMES = `JSON.stringify([...document.querySelectorAll('#view form')].map((f) => [f.id || 'prn' + f.dataset.prn,
  [...new Set([...f.querySelectorAll('[name]')].map((e) => e.name))]]))`;

/**
 * Page script: put the values into the form and press its save button.
 * @param {string} form selector
 * @param {Record<string, any>} values
 * @returns {string}
 */
const fillScript = (form, values) => `(() => { const f = document.querySelector(${JSON.stringify(form)}); const typed = {};
  for (const [name, wanted] of Object.entries(${JSON.stringify(values)})) {
    const els = [...f.querySelectorAll('[name="' + name + '"]')];
    els.forEach((e, i) => { const v = Array.isArray(wanted) ? wanted[i] ?? '' : wanted;
      const before = e.type === 'checkbox' ? e.checked : e.value;
      if (e.type === 'checkbox') e.checked = v === null ? !e.checked : !!v;
      else if (e.tagName === 'SELECT') e.value = v ?? [...e.options].find((o) => o.value !== e.value && !o.disabled).value;
      else e.value = v;
      e.dispatchEvent(new Event('input', { bubbles: true })); e.dispatchEvent(new Event('change', { bubbles: true }));
      const after = e.type === 'checkbox' ? e.checked : e.value;
      (typed[name] ||= []).push({ before, after }); });
  }
  f.requestSubmit(); return JSON.stringify(typed); })()`;

/** Page script: current values of the named fields. @param {string} form @param {string[]} names @returns {string} */
const readScript = (form, names) => `JSON.stringify(Object.fromEntries(${JSON.stringify(names)}.map((n) => [n,
  [...document.querySelectorAll(${JSON.stringify(form)} + ' [name="' + n + '"]')].map((e) => e.type === 'checkbox' ? e.checked : e.value)])))`;

/** Comparable form of a value: number with comma or dot, switch as 1/0, text. @param {unknown} v @returns {string} */
const norm = (v) => {
  if (typeof v === 'boolean') return v ? '1' : '0';
  const text = String(v ?? '').trim();
  return /^-?\d+([.,]\d+)?$/.test(text) ? String(Number(text.replace(',', '.'))) : text;
};

/** Values as a list of comparable texts, without empty rows at the end. @param {unknown} v @returns {string} */
const list = (v) => JSON.stringify((Array.isArray(v) ? v : [v]).map(norm).filter((x, i, a) => a.length === 1 || x !== ''));

/**
 * Fill and save one form; remember what was typed.
 * @param {any} page helpers
 * @param {any} edge connection
 * @param {import('./settings-fields-forms.mjs').FormSpec} spec
 * @returns {Promise<Record<string, unknown[]>>} name → typed values
 */
async function saveForm(page, edge, spec) {
  await page.waitFor(`document.querySelector(${JSON.stringify(spec.form)})`);
  await page.inPage(UNFOLD);
  const values = { ...spec.values };
  if (spec.form === '#nf-form') {
    const events = JSON.parse(await page.inPage(`JSON.stringify([...document.querySelectorAll('#nf-form [name^="t_"]')].map((e) => e.name))`));
    for (const name of events) values[name] = null;
    await page.inPage(`document.querySelector('#nf-form [data-nfch="ntfy"]').click()`);
  }
  if (spec.form === '#ha-form') await page.inPage(`document.querySelector('#ha-form [data-hamode="rest"]').click()`);
  if (spec.form === '#ha-form') delete values.mode;
  const typed = JSON.parse(await page.inPage(fillScript(spec.form, values)));
  await settled(edge, 400);
  const refused = JSON.parse(await page.inPage('JSON.stringify(window.__refused.splice(0))'));
  ok(!refused.length, `${spec.form}: der Server nimmt alles an ${refused.join(' | ').slice(0, 300)}`);
  for (const [name, rows] of Object.entries(typed)) {
    ok(rows.some((r) => r.before !== r.after), `${spec.form} ${name}: neuer Wert unterscheidet sich vom alten`);
  }
  if (spec.form === '#ha-form') typed.mode = [{ after: 'rest' }];
  return Object.fromEntries(Object.entries(typed).map(([name, rows]) => [name, rows.map((r) => r.after)]));
}

/**
 * Compare one form after the reload: screen and server.
 * @param {any} page helpers
 * @param {import('./settings-fields-forms.mjs').FormSpec} spec
 * @param {Record<string, unknown[]>} typed
 * @param {(p: string) => Promise<any>} get strict GET of the API
 * @returns {Promise<void>}
 */
async function compareForm(page, spec, typed, get) {
  if (!spec.gone) await page.waitFor(`document.querySelector(${JSON.stringify(spec.form)})`);
  const skip = new Set([...(spec.secrets || []), ...(spec.transient || [])]);
  const shown = JSON.parse(await page.inPage(readScript(spec.form, spec.gone ? [] : Object.keys(typed))));
  if (spec.gone) ok(!await page.inPage(`document.querySelector(${JSON.stringify(spec.form)})`), `${spec.form}: nach dem Neuladen nicht mehr da`);
  const stored = await spec.server(get);
  for (const [name, value] of Object.entries(typed)) {
    if (spec.transient?.includes(name)) continue;
    if (spec.secrets?.includes(name)) ok(list(shown[name]) === '[""]', `${spec.form} ${name}: nach dem Neuladen leer`);
    else if (!spec.gone) ok(list(shown[name]) === list(value), `${spec.form} ${name}: nach dem Neuladen ${list(shown[name])}, getippt ${list(value)}`);
    const server = skip.has(name) && spec.secrets?.includes(name) ? [true] : value;
    ok(list(stored[name]) === list(server), `${spec.form} ${name}: auf dem Server ${list(stored[name])}, erwartet ${list(server)}`);
  }
}

/**
 * The names on the page are exactly the names of the tables (a new field fails here).
 * @param {any} page helpers
 * @param {import('./settings-fields-forms.mjs').FormSpec[]} forms
 * @returns {Promise<void>}
 */
async function checkNames(page, forms) {
  await page.inPage(UNFOLD);
  const actions = Object.fromEntries(Object.entries(ACTION_FORMS).map(([k, v]) => [k.slice(1), v]));
  const known = new Map(forms.map((f) => [f.form.startsWith('#') ? f.form.slice(1) : 'prn1', []]));
  for (const f of forms) known.get(f.form.startsWith('#') ? f.form.slice(1) : 'prn1').push(...Object.keys(f.values));
  for (const [id, names] of JSON.parse(await page.inPage(NAMES))) {
    const expected = known.get(/^prn\d/.test(id) ? 'prn1' : id) || actions[id];
    const unknown = names.filter((n) => !expected?.includes(n) && !(id === 'nf-form' && EVENT_FIELD.test(n)) && !(id === 'quiet-form' && QUIET_FIELD.test(n)));
    ok(!unknown.length, `Formular ${id}: alle Felder stehen in der Liste ${unknown.join(', ')}`);
  }
}

/** Secrets typed in appear in no answer of the server. @param {import('./settings-fields-forms.mjs').FormSpec[]} forms
 * @returns {Promise<void>} */
async function checkSecrets(forms) {
  const paths = ['settings', 'printers', 'printer/config?id=1', 'notify/config', 'power/config', 'power/cloud', 'mail/config', 'homeassistant', 'ai/settings',
    'offsite', 'receipt-archive', 'backup-plan'];
  const all = (await Promise.all(paths.map((p) => call('GET', p)))).map((r) => r.text).join('\n');
  const secrets = forms.flatMap((f) => (f.secrets || []).map((n) => String(f.values[n])));
  const leaked = secrets.filter((x) => all.includes(x));
  ok(!leaked.length, `Geheimnisse (${secrets.length}) stehen in keiner Antwort ${leaked.join(', ')}`);
}

/**
 * Forms that do something: add a library folder, switch the backup encryption on, change the password.
 * @param {any} page
 * @param {any} edge
 * @returns {Promise<void>}
 */
async function actionForms(page, edge) {
  const folder = path.join(dir, 'models');
  (await import('node:fs')).mkdirSync(folder, { recursive: true });
  await page.waitFor(`document.querySelector('#ls-add')`);
  await page.inPage(fillScript('#ls-add', { path: folder, folder: 'Probe', mode: 'link' }));
  await settled(edge, 400);
  const sources = (await call('GET', 'library/settings')).body.sources;
  ok(sources.some((x) => x.path === folder), 'Einbinden: der Ordner steht auf dem Server');
  await page.waitFor(`document.querySelector('#backup-crypto')`);
  await page.inPage(fillScript('#backup-crypto', { pw1: 'Sicher-Probe-123456', pw2: 'Sicher-Probe-123456', understood: true }));
  await settled(edge, 800);
  await page.waitFor(`document.querySelector('.backup-code-off input')`);
  await page.inPage(`const d = document.querySelector('.backup-code-off').closest('dialog'); d.close()`);
  await settled(edge, 400);
  ok((await call('GET', 'backup-plan')).body.encryption.state === 'active', 'Verschlüsselung: eingeschaltet');
  await page.inPage(`document.querySelectorAll('dialog[open]').forEach((d) => d.close())`);
  await page.waitFor(`document.querySelector('#acc-pw')`);
  await page.inPage(fillScript('#acc-pw', { old: PASSWORD, password: NEW_PASSWORD, repeat: NEW_PASSWORD }));
  await settled(edge, 800);
  const login = await client(s.H)('POST', 'auth/login', { name: 'Chef', password: NEW_PASSWORD });
  ok(login.status === 200, `Passwort ändern: die Anmeldung mit dem neuen klappt (${login.status})`);
}

/**
 * Check all forms: fill and save one after the other, reload once, compare everything, then the forms that do something.
 * @param {any} page
 * @param {any} edge
 * @returns {Promise<void>}
 */
async function run(page, edge) {
  await edge.dispatch('Page.addScriptToEvaluateOnNewDocument', { source: REFUSALS });
  const forms = settingsForms(dir);
  /** One GET answer as the admin. */
  const get = async (p) => (await call('GET', p)).body;
  await page.open('#settings', `document.querySelector('#set-form') && document.querySelector('#ki-form') && document.querySelector('#stor-form')`);
  await page.waitFor(`document.querySelector('#slight-form') && document.querySelector('#backup-form') && document.querySelector('#receiptarchive-form')`);
  await checkNames(page, forms);
  const typed = new Map();
  for (const spec of forms) typed.set(spec, await saveForm(page, edge, spec));
  await page.open('#settings', `document.querySelector('#set-form') && document.querySelector('#ki-form') && document.querySelector('#stor-form')`);
  await page.inPage(UNFOLD);
  for (const spec of forms) await compareForm(page, spec, typed.get(spec), get);
  await checkSecrets(forms);
  await page.check('Einstellungen', 'alle Formulare gespeichert', 1280);
  await extraFields(page, edge, get);
  await page.open('#settings', `document.querySelector('#ls-add')`);
  await page.inPage(UNFOLD);
  await actionForms(page, edge);
}

await prepare();
await edgeSession('edge-settings-fields-', s, call, run);
