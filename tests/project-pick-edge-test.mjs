// Choosing a project with 60 of them, in Edge (headless, DevTools protocol, 127.0.0.1 only): print form and window of a print at 375 and 1280 px, light
// and dark, by keyboard; every other list of projects once. All data made up. EDGE_SHOTS=<folder> writes PNGs. Run: node tests/project-pick-edge-test.mjs
import { ok, setFeatures } from './helpers.mjs';
import { requireEdge, edgeSession, ownerServer, APP_STARTED, screenShot } from './edge-page.mjs';
import { eachScreen } from './edge-cdp.mjs';

requireEdge();
const { S, call } = await ownerServer();
const today = new Date().toISOString().slice(0, 10);
const NAMED = ['zahnrad', 'Order 10', 'Order 2', 'Müller Halter', 'Ölkanne', 'Äpfelkorb'];
let page, edge, print;

/** Press one key as a person does. @param {string} key @param {number} code */
async function press(key, code) {
  await edge.dispatch('Input.dispatchKeyEvent', { type: 'keyDown', key, code: key, windowsVirtualKeyCode: code, ...(key === 'Enter' ? { text: '\r' } : {}) });
  await edge.dispatch('Input.dispatchKeyEvent', { type: 'keyUp', key, code: key, windowsVirtualKeyCode: code });
}
/** Empty the search next to a list and type into it. @param {string} list selector of the select @param {string} text */
async function search(list, text) {
  await page.inPage(`(() => { const f = document.querySelector('${list} + .project-pick input'); f.value = ''; f.focus(); })()`);
  await edge.dispatch('Input.insertText', { text });
}
/** The texts of the hits. @param {string} list @returns {Promise<string[]>} */
const hits = (list) => page.inPage(`[...document.querySelectorAll('${list} + .project-pick [data-projectpick]')].map((b) => b.textContent.trim())`);
/** The text of the chosen entry. @param {string} list */
const chosen = (list) => page.inPage(`document.querySelector('${list}').selectedOptions[0].textContent.replace('📁 ', '')`);
/** The project names of a list, in order, and whether they are A to Z. @param {string} list */
const sorted = (list) => page.inPage(`(() => { const names = [...document.querySelector('${list}').options].filter((o) => !['', 'none', '__new'].includes(o.value))
  .map((o) => o.textContent.replace('📁 ', '')); return { n: names.length, az: names.every((x, i) => !i || sortAZ(names[i - 1], x) <= 0) }; })()`);
/** The first entries of a list. @param {string} list */
const first = (list) => page.inPage(`[...document.querySelector('${list}').options].slice(0, 2).map((o) => o.textContent)`);

/** Sorted, searchable and usable by keyboard. @param {string} list @param {string} what */
async function keyboard(list, what) {
  const order = await sorted(list);
  ok(order.az && order.n >= 60, `${what}: ${order.n} Projekte A bis Z`);
  await search(list, 'halt muell');
  ok((await hits(list)).join() === 'Müller Halter', `${what}: Teilwörter in beliebiger Reihenfolge, „ue“ für „ü“`);
  await search(list, 'item');
  const found = await hits(list);
  ok(found.length === 8, `${what}: höchstens 8 Treffer (${found.length})`);
  await press('ArrowDown', 40);
  await press('ArrowDown', 40);
  await press('Enter', 13);
  ok(await chosen(list) === found[1], `${what}: Pfeile und Enter wählen den zweiten Treffer`);
  await search(list, 'zahn');
  await press('Enter', 13);
  ok(await chosen(list) === 'zahnrad', `${what}: Enter im Suchfeld nimmt den ersten Treffer`);
  ok(await page.inPage(`document.querySelector('${list} + .project-pick input').value === ''`), `${what}: Suche geleert`);
  ok(!(await hits(list)).length, `${what}: Treffer weg`);
  await search(list, 'order');
  await press('Escape', 27);
  ok(!(await hits(list)).length && await chosen(list) === 'zahnrad', `${what}: Esc schließt nur die Treffer`);
}

/** The print form: no hit offers a new project with the typed name, nothing is chosen on its own. @param {string} tag @param {number} width @param {string} file */
async function inForm(tag, width, file) {
  ok(await page.open('#printer?t=record', `${APP_STARTED} && !!document.querySelector('#pf-manual')`), `${tag}: Erfassen`);
  await page.inPage("document.querySelector('#pf-manual').click()");
  ok(await page.waitFor("!!document.querySelector('#pf-proj + .project-pick')"), `${tag}: Formular mit Suche`);
  ok((await first('#pf-proj')).join('|') === 'kein Projekt|+ Neues Projekt …', `${tag}: „kein Projekt“ und „Neues Projekt“ stehen oben`);
  await keyboard('#pf-proj', tag);
  await search('#pf-proj', 'Gartenzwerg');
  ok((await hits('#pf-proj')).join() === '+ Neues Projekt „Gartenzwerg“', `${tag}: kein Treffer bietet das Neuanlegen`);
  await press('Enter', 13);
  ok(await chosen('#pf-proj') === 'zahnrad', `${tag}: ohne Treffer wählt Enter nichts`);
  await press('ArrowDown', 40);
  await press('Enter', 13);
  ok(await page.inPage("document.querySelector('#pf-newproj').value === 'Gartenzwerg' && !document.querySelector('#pf-newproj-wrap').hidden"), `${tag}: Name übernommen`);
  await search('#pf-proj', 'order');
  await page.inPage("document.querySelector('#pf-proj').scrollIntoView({ block: 'center' })");
  await page.check(tag, 'Druck erfassen', width);
  await screenShot(edge, `pick-form-${file}`);
}

/** The window of a print: Enter does not send it, Escape keeps it open. @param {string} tag @param {number} width @param {string} file */
async function inWindow(tag, width, file) {
  const list = '#modal [name=project_id]';
  ok(await page.open(`#printer?t=history&id=${print}`, `${APP_STARTED} && !!document.querySelector('${list} + .project-pick')`), `${tag}: Druck offen`);
  ok(await chosen(list) === 'Alt und fertig', `${tag}: das gewählte abgeschlossene Projekt bleibt sichtbar`);
  await keyboard(list, `${tag} Fenster`);
  ok(await page.inPage("document.querySelector('#modal').open"), `${tag}: Fenster noch offen`);
  const stored = (await call('GET', 'prints')).find((p) => p.id === print);
  ok(stored.name === 'Probedruck' && stored.project_name === 'Alt und fertig', `${tag}: Enter hat nicht gespeichert`);
  await search(list, 'order');
  await page.inPage(`document.querySelector('${list} + .project-pick').scrollIntoView({ block: 'center' })`);
  await page.check(tag, 'Druck bearbeiten', width);
  await screenShot(edge, `pick-window-${file}`);
}

/** The other lists of projects, once each. */
async function elsewhere() {
  ok(await page.open('#printer?t=history', `${APP_STARTED} && !!document.querySelector('#d-pj + .project-pick')`), 'Verlauf: Filter mit Suche');
  ok((await sorted('#d-pj')).az && (await first('#d-pj'))[0] === 'Alle Projekte', 'Verlauf: A bis Z, „Alle Projekte“ oben');
  await search('#d-pj', 'zahn');
  await press('Enter', 13);
  ok(await page.waitFor("document.querySelector('#d-pj').selectedOptions[0].textContent.includes('zahnrad')"), 'Verlauf: Treffer filtert');
  ok(await page.open('#products', `${APP_STARTED} && !!document.querySelector('[data-prodbook]')`), 'Fertige Teile');
  await page.inPage("document.querySelector('[data-prodbook]').click()");
  ok(await page.waitFor("!!document.querySelector('#modal [name=project_id] + .project-pick')"), 'Buchen: Suche');
  ok((await sorted('#modal [name=project_id]')).az, 'Buchen: A bis Z');
  ok(await page.open('#purchase', `${APP_STARTED} && !!document.querySelector('#s-add-other')`), 'Einkaufszettel');
  await page.inPage("document.querySelector('#s-add-other').click()");
  ok(await page.waitFor("!!document.querySelector('#modal [name=group_id] + .project-pick')"), 'Einkauf: Suche');
  ok((await sorted('#modal [name=group_id]')).az && (await first('#modal [name=group_id]'))[0] === 'kein Projekt', 'Einkauf: A bis Z, „kein Projekt“ oben');
  await slips();
}

/** The ticks of „Auftragszettel drucken“: sorted, the search hides, the ticks stay. */
async function slips() {
  ok(await page.open('#projects', `${APP_STARTED} && !!document.querySelector('[data-slipmany]')`), 'Projekte');
  await page.inPage("document.querySelector('[data-slipmany]').click()");
  ok(await page.waitFor("!!document.querySelector('#modal .project-pick input')"), 'Auftragszettel: Suchfeld');
  await page.inPage("document.querySelector('#modal .project-pick input').focus()");
  await edge.dispatch('Input.insertText', { text: 'oelk' });
  const seen = await page.inPage(
    "[...document.querySelectorAll('#modal [data-slippick]')].filter((c) => c.closest('label').offsetParent).map((c) => c.closest('label').textContent.trim())");
  ok(seen.join() === 'Ölkanne', `Auftragszettel: nur der Treffer sichtbar (${seen.join()})`);
  await press('Enter', 13);
  ok(await page.inPage("document.querySelector('#modal').open && [...document.querySelectorAll('#modal [data-slippick]')].every((c) => c.checked)"),
    'Auftragszettel: Enter druckt nicht, Haken bleiben');
}

/** Few projects look as before; then 60, a closed one with a print, a finished product. */
async function seed() {
  for (const name of NAMED) await call('POST', 'projects', { name });
  await call('POST', 'spools', { manufacturer: 'Acme', material: 'PLA', color: 'Rot', weight_g: 1000, color_hex: '#ff0000' });
  ok(await page.open('#printer?t=record', `${APP_STARTED} && !!document.querySelector('#pf-manual')`), 'wenige Projekte');
  await page.inPage("document.querySelector('#pf-manual').click()");
  ok(await page.waitFor("!!document.querySelector('#pf-proj')"), 'Formular');
  ok(await page.inPage("!document.querySelector('.project-pick') && document.querySelector('#pf-proj').options[1].textContent === 'Äpfelkorb'"),
    'unter 10 Projekten: keine Suche, nur sortiert');
  for (let i = 54; i > 0; i--) await call('POST', 'projects', { name: `Item ${i}` });
  const old = (await call('POST', 'projects', { name: 'Alt und fertig' })).id;
  print = (await call('POST', 'prints', { date: today, name: 'Probedruck', result: 'good', project_id: old, items: [] })).id;
  await call('PUT', `projects/${old}`, { name: 'Alt und fertig', closed: 1 });
  await call('POST', 'products', { name: 'Dose' });
  await call('POST', 'shop_groups', { name: 'Zaun' });
  for (let i = 1; i <= 10; i++) await call('POST', 'shop_groups', { name: `Bau ${i}` });
}

await edgeSession('edge-project-', S, call, async (helpers, connection) => {
  [page, edge] = [helpers, connection];
  await setFeatures(call, { printing: true, projects: true, product_stock: true, shopping: true, job_slip: true });
  await seed();
  await eachScreen(edge, async ({ tag, width }) => {
    const file = `${width}-${tag.endsWith('dark') ? 'dark' : 'light'}`;
    await inForm(tag, width, file);
    await inWindow(tag, width, file);
  });
  await elsewhere();
});
