// Half-filled settings: leaving the page asks first ("no" keeps page and input), and after saving nobody is asked any more. Every form of the
// settings is typed into and saved once, so a form that does not tell the guard about its save fails here.
import './offline.mjs';
import { ok, client, startServer, setFeatures, tempDir } from './helpers.mjs';
import { requireEdge, edgeSession, declineQuestions } from './edge-page.mjs';
import { settled } from './edge-cdp.mjs';
import { settingsForms } from './settings-fields-forms.mjs';
import { FEATURES } from '../layerholm/lib/core/features.js';

requireEdge();
const s = await startServer(), call = client(s.H);
await call('POST', 'auth/setup', { name: 'Chef', password: 'Testpasswort-123' });
await setFeatures(call, Object.fromEntries(FEATURES.map((f) => [f.key, true])));
for (const name of ['Erster', 'Zweiter', 'Dritter', 'Vierter']) await call('POST', 'printers', { name });
await call('PUT', 'printer/config', { id: 1, iface: 'moonraker', model: 'H2C' });

const UNFOLD = `document.querySelectorAll('details').forEach((d) => { d.open = true; })`;
const READY = `document.querySelector('#set-form') && document.querySelector('#ki-form') && document.querySelector('#stor-form') && document.querySelector('#nf-form')`;
/** Page script: type into the fields of a form without saving. @param {string} form @param {Record<string, any>} values @returns {string} */
const typeScript = (form, values) => `(() => { const f = document.querySelector(${JSON.stringify(form)});
  for (const [name, wanted] of Object.entries(${JSON.stringify(values)})) [...f.querySelectorAll('[name="' + name + '"]')].forEach((e, i) => {
    const v = Array.isArray(wanted) ? wanted[i] ?? '' : wanted;
    if (e.type === 'checkbox') e.checked = v === null ? !e.checked : !!v;
    else if (e.tagName === 'SELECT') e.value = v ?? [...e.options].find((o) => o.value !== e.value && !o.disabled).value;
    else e.value = v;
    e.dispatchEvent(new Event('input', { bubbles: true })); e.dispatchEvent(new Event('change', { bubbles: true })); });
  return leaveUnsaved(); })()`;
const HASH = 'location.hash';

/** Every settings form: typed = open, saved = closed. @param {any} page @param {any} edge @returns {Promise<void>} */
async function everyForm(page, edge) {
  for (const spec of settingsForms(tempDir('leave-guard-'))) {
    if (!await page.waitFor(`document.querySelector(${JSON.stringify(spec.form)})`)) { ok(false, `${spec.form} is there`); continue; }
    await page.inPage(UNFOLD);
    if (spec.form === '#ha-form') await page.inPage(`document.querySelector('#ha-form [data-hamode="rest"]').click()`);
    if (spec.form === '#nf-form') await page.inPage(`document.querySelector('#nf-form [data-nfch="ntfy"]').click()`);
    const { mode, ...rest } = spec.values;
    ok(await page.inPage(typeScript(spec.form, spec.form === '#ha-form' ? rest : { ...rest, ...(mode !== undefined && { mode }) })), `${spec.form}: typed input counts as unsaved`);
    await page.inPage(`document.querySelector(${JSON.stringify(spec.form)}).requestSubmit()`);
    await settled(edge, 400);
    const left = await page.inPage(`JSON.stringify([...leaveFields.keys()].filter(leaveOpen).map((e) => e.name || e.id))`);
    ok(left === '[]', `${spec.form}: nothing unsaved after saving ${left}`);
    await page.inPage('leaveFields.clear()');
  }
}

/** The server refuses: the input is still not stored. @param {any} page @param {any} edge @returns {Promise<void>} */
async function refused(page, edge) {
  await page.open('#settings', READY);
  await page.inPage(UNFOLD);
  await page.inPage(typeScript('#set-form', { power_price: '-5' }));
  await page.inPage(`document.querySelector('#set-form').requestSubmit()`);
  await settled(edge, 400);
  ok(await page.inPage('leaveUnsaved()'), 'refused by the server: still unsaved');
  await page.inPage('leaveFields.clear()');
}

/** Another page while something is typed: "no" stays with the input, "yes" goes. @param {any} page @returns {Promise<void>} */
async function leaving(page) {
  await page.open('#settings', READY);
  await page.inPage(UNFOLD);
  const asked = await declineQuestions(page);
  await page.inPage(`location.hash = '#stock'`);
  await page.waitFor(`document.querySelector('#add-single')`);
  ok(await asked() === '', 'nothing typed: no question');
  await page.open('#settings', READY);
  await page.inPage(UNFOLD);
  const question = await declineQuestions(page);
  await page.inPage(typeScript('#biz-form', { biz_name: 'Halb getippt' }));
  await page.inPage(`location.hash = '#stock'`);
  await page.waitFor('window.asked.length');
  await page.settled();
  ok((await question()).includes('noch nicht gespeichert'), `it asks: ${await question()}`);
  ok(await page.inPage(HASH) === '#settings' && await page.inPage(`document.querySelector('#biz-form [name="biz_name"]').value`) === 'Halb getippt', '"no": same page, same input');
  ok(await page.inPage(`!window.dispatchEvent(new Event('beforeunload', { cancelable: true }))`), 'reloading and closing the tab ask as well');
  await page.inPage(`window.confirm = () => true; location.hash = '#stock'`);
  ok(await page.waitFor(`document.querySelector('#add-single')`), '"yes": the other page opens');
  ok(await page.inPage(`window.dispatchEvent(new Event('beforeunload', { cancelable: true }))`), 'and nothing is asked any more');
}

/** Searching and calculating lose nothing. @param {any} page @returns {Promise<void>} */
async function harmless(page) {
  await page.open('#scaling', `document.querySelector('#scaling-ratio')`);
  ok(!await page.inPage(typeScript('#scaling-ratio', { real_mm: '120' })), 'the calculator is not asked about');
  await page.open('#more', `document.querySelector('#more-q')`);
  ok(!await page.inPage(typeScript('#more-q', { q: 'Waage' })), 'the search is not asked about');
}

await edgeSession('edge-leave-guard-', s, call, async (page, edge) => {
  await page.open('#settings', READY);
  await everyForm(page, edge);
  await refused(page, edge);
  await leaving(page);
  await harmless(page);
});
