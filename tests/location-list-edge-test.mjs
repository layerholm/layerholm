// Settings › storage locations in the browser: several „Nur für“ choices, a new place from a template, the own order (arrows and by name),
// the slots of a multi-color unit and the question for a name with a unit. Every click is checked on the server and after a reload.
// Screenshots at 375 and 1280 px, light and dark (EDGE_SHOTS). Without Edge: SKIPPED.
import './offline.mjs';
import { ok } from './helpers.mjs';
import { requireEdge, edgeSession, ownerServer, screenSize, APP_STARTED } from './edge-page.mjs';

requireEdge();
const { S, call } = await ownerServer();
/** All places from the server. @returns {Promise<any[]>} */
const places = () => call('GET', 'locations');
/** Names in the order of the server list. @returns {Promise<string>} */
const names = async () => (await places()).map((l) => l.name).join();
/** Create a place. @param {Record<string, any>} body @returns {Promise<any>} */
const make = (body) => call('POST', 'locations', body);
/** Create a spool. @param {Record<string, any>} body @returns {Promise<any>} */
const spool = (body) => call('POST', 'spools', { manufacturer: 'Marke', material: 'PLA', color: 'Rot', weight_g: 1000, ...body });

/** Printer with a unit of 7 slots, a shelf with two sub-places, a place named like a slot; its spool is replaced in the slot. */
async function seed() {
  const printer = await call('POST', 'printers', { name: 'P3C', model: 'P1S' });
  const unit = await call('POST', 'ams_units', { name: 'AMS 3P', type: 'AMS 3P', slots: 7, printer_id: printer.id });
  const shelf = await make({ name: 'Regal 1', capacity: 10, only_status: 'new', materials: 'PLA' });
  await make({ name: 'Fach 10', parent_id: shelf.id });
  await make({ name: 'Fach 2', parent_id: shelf.id });
  await make({ name: 'P3C, AMS 3P: 2' });
  const loose = await spool({ location: 'P3C, AMS 3P: 2' });
  const fed = await spool({ color: 'Blau' });
  await call('POST', 'ams/load', { unit_id: unit.id, slot: 2, spool_id: loose.id });
  await call('POST', 'ams/load', { unit_id: unit.id, slot: 2, spool_id: fed.id });
  return { unit, shelf, loose };
}

const { unit, shelf, loose } = await seed();
/** @type {any} the page helpers and the connection of the running session */
let page, edge;
const NAME = `document.querySelector('#modal [name="name"]')`;
const CLOSED = `!document.querySelector('#modal').open`;

/** Open the storage settings, all sections unfolded. */
async function list() {
  ok(await page.open('#settings?g=stock&f=loc-list', `${APP_STARTED} && !!document.querySelector('#loc-list .item')`), 'Lagerorte offen');
  await page.inPage(`document.querySelectorAll('details').forEach((d) => { d.open = true; })`);
}
/** Click an element. @param {string} selector @returns {Promise<any>} */
const click = (selector) => page.inPage(`document.querySelector(${JSON.stringify(selector)}).click()`);
/** Names of the list rows. @returns {Promise<string>} */
const rowNames = () => page.inPage(`[...document.querySelectorAll('#loc-list .item:not(.loc-tools) .grow b')].map((b) => b.textContent.replace('› ', '')).join()`);
/** Is the box of the dialog ticked? @param {string} name @returns {Promise<boolean>} */
const ticked = (name) => page.inPage(`document.querySelector('#modal [name="${name}"]').checked`);
/** Choose the template in the dialog. @param {number} id @returns {Promise<any>} */
const template = (id) => page.inPage(`(() => { document.querySelector('#modal form').dataset.before = '1';
  const t = document.querySelector('#loc-template'); t.value = '${id}'; t.dispatchEvent(new Event('change')); })()`);
/** Save the dialog and wait until it is gone. */
async function save() {
  await page.inPage(`document.querySelector('#modal form').requestSubmit()`);
  ok(await page.waitFor(CLOSED), 'Fenster nach dem Speichern zu');
}

/** The slots section and the spool that was replaced in its slot. */
async function slotsSection() {
  await list();
  ok(await page.inPage(`getComputedStyle(document.querySelector('[data-lcopy]')).display !== 'none'`), '1280 px: Kopier-Knopf sichtbar');
  const slots = await page.inPage(`document.querySelector('[data-unit="${unit.id}"]').textContent`);
  ok(/AMS 3P · P3C · 1 von 7 belegt/.test(slots) && /Fach 2: .*Marke PLA Blau/.test(slots) && /Fach 1: leer/.test(slots), `Fächer im Drucker: ${slots.slice(0, 120)}`);
  ok((await places()).length === 4, 'Die App legt für Fächer keine Lagerorte an und löscht keine');
  const back = (await call('GET', 'spools')).find((s) => s.id === loose.id);
  ok(back.location === 'P3C, AMS 3P: 2' && !back.ams_unit_id, `Die ersetzte Rolle geht an ihren alten Lagerort zurück: ${back.location}`);
  await page.check('1280 px hell', 'Lagerorte', 1280);
  await page.shot('locations-1280-light');
}

/** Several „Nur für“ choices: the old single value is ticked, two are saved and read back. */
async function severalChoices() {
  await click(`[data-ren="${shelf.id}"]`);
  await page.waitFor(NAME);
  ok(await ticked('only_status_new') && !await ticked('only_status_refill_new'), 'Alter Einzelwert ist angehakt');
  await click('#modal [name="only_status_refill_new"]');
  await save();
  ok((await places()).find((l) => l.id === shelf.id).only_status === 'new,refill_new', 'Server: Kommaliste');
  await list();
  ok(await page.inPage(`document.querySelector('#loc-list').textContent.includes('nur neue Rollen und neue Refills · nur PLA')`), 'Text in der Liste');
  await click(`[data-ren="${shelf.id}"]`);
  await page.waitFor(NAME);
  ok(await ticked('only_status_new') && await ticked('only_status_refill_new') && !await ticked('only_status_opened'), 'nach dem Neuladen beide angehakt');
  await click('#modal [data-close]');
}

/** A new place from a template. @returns {Promise<any>} the created place */
async function fromTemplate() {
  await click('#loc-add');
  await page.waitFor(`document.querySelector('#loc-template')`);
  await template(shelf.id);
  ok(await page.waitFor(`${NAME}.value === 'Regal 2'`), 'Name: nächste freie Zahl');
  const taken = await page.inPage(`JSON.stringify([document.querySelector('#modal [name="capacity"]').value,
    [...document.querySelectorAll('#modal [name^="rulemat_"]')].find((e) => e.value === 'PLA').checked, document.querySelector('#modal [name="qr_codes"]').value])`);
  ok(taken === '["10",true,""]', `Max. Rollen und Material übernommen, keine Etiketten: ${taken}`);
  ok(await ticked('only_status_new') && await ticked('only_status_refill_new'), 'Regeln übernommen');
  await save();
  const copy = (await places()).find((l) => l.name === 'Regal 2');
  ok(copy && copy.capacity === 10 && copy.only_status === 'new,refill_new' && copy.materials === 'PLA', `Kopie auf dem Server: ${JSON.stringify(copy)}`);
  return copy;
}

/** A template replaces a changed number only after asking; „no“ leaves the window as it is. The window shows the template of the shelf. @param {any} copy */
async function templateAsks(copy) {
  const capacity = `document.querySelector('#modal [name="capacity"]')`;
  await page.inPage(`(() => { window.oldConfirm = window.confirm; window.asked = []; window.confirm = (t) => { window.asked.push(t); return false; };
    ${capacity}.value = '77'; ${capacity}.dispatchEvent(new Event('input', { bubbles: true })); })()`);
  await template(copy.id);
  ok(await page.inPage(`window.asked.length === 1 && window.asked[0].includes('Vorlage ersetzt') && ${capacity}.value === '77'
    && document.querySelector('#loc-template').value === '${shelf.id}'`), 'Vorlage fragt, „Nein“ lässt alles stehen');
  await page.inPage('window.confirm = () => true');
  await template(copy.id);
  ok(await page.waitFor(`document.querySelector('#modal form') && !document.querySelector('#modal form').dataset.before && ${capacity}.value !== '77'
    && document.querySelector('#loc-template').value === '${copy.id}' && ${NAME}.value === 'P3C, AMS 3P: 1'`), '„Ja“ übernimmt die Vorlage, der Name bleibt');
  await page.inPage('window.confirm = window.oldConfirm');
}

/** The copy button of a row, the slot note, and a typed name that survives another template. @param {any} copy */
async function copyAndNote(copy) {
  await list();
  await click(`[data-lcopy="${copy.id}"]`);
  ok(await page.waitFor(`${NAME} && ${NAME}.value === 'Regal 3' && document.querySelector('#loc-template').value === '${copy.id}'`), 'Kopieren füllt vor');
  await page.inPage(`(() => { const n = ${NAME}; n.value = 'P3C, AMS 3P: 1'; n.dispatchEvent(new Event('input')); })()`);
  ok(await page.waitFor(`!document.querySelector('#loc-unit-note').hidden`), 'Hinweis zu AMS im Namen');
  await template(shelf.id);
  ok(await page.waitFor(`document.querySelector('#modal form') && !document.querySelector('#modal form').dataset.before && ${NAME}.value === 'P3C, AMS 3P: 1'`),
    'Getippter Name bleibt beim Wechsel der Vorlage');
  await templateAsks(copy);
  await page.inPage(`document.querySelector('#modal form').requestSubmit()`);
  ok(await page.waitFor(`!!document.querySelector('#loc-unit-dlg')`), 'Rückfrage beim Speichern');
  await click('#loc-unit-dlg button.primary');
  ok(await page.waitFor(CLOSED), 'Fenster nach „Trotzdem anlegen“ zu');
  ok((await names()).includes('P3C, AMS 3P: 1'), 'Der Hinweis verbietet nichts');
}

/** Nobody has sorted: by name. Arrows then move a place among its siblings, sub-places move along. */
async function arrows() {
  await list();
  const start = await rowNames();
  ok(start === 'P3C, AMS 3P: 1,P3C, AMS 3P: 2,Regal 1,Fach 2,Fach 10,Regal 2', `Ohne eigene Reihenfolge nach Name, auch die neu angelegten: ${start}`);
  await click('#loc-sort');
  ok(await page.inPage(`!document.querySelector('#loc-list [data-ren]') && !document.querySelector('#loc-by-name')
    && document.querySelector('#loc-list [data-dir="-1"]').disabled`), 'Sortieren zeigt nur Pfeile, ganz oben ist „hoch“ aus, noch nichts zurückzusetzen');
  await click(`[data-lmove="${shelf.id}"][data-dir="-1"]`);
  ok(await page.waitFor(`document.activeElement && document.activeElement.dataset.lmove === '${shelf.id}'`), 'Fokus bleibt auf dem Pfeil (Tastatur)');
  const moved = await rowNames();
  ok(moved === 'P3C, AMS 3P: 1,Regal 1,Fach 2,Fach 10,P3C, AMS 3P: 2,Regal 2', `Unterorte wandern mit: ${moved}`);
  ok((await names()).startsWith('P3C, AMS 3P: 1,Regal 1'), `Server hat die Reihenfolge: ${await names()}`);
}

/** Enter on a focused arrow moves a sub-place inside its place; the order survives a reload. */
async function keyboard() {
  const sub = (await places()).find((l) => l.name === 'Fach 10');
  await page.inPage(`document.querySelector('[data-lmove="${sub.id}"][data-dir="-1"]').focus()`);
  await edge.dispatch('Input.dispatchKeyEvent', { type: 'keyDown', key: 'Enter', code: 'Enter', windowsVirtualKeyCode: 13, text: '\r' });
  await edge.dispatch('Input.dispatchKeyEvent', { type: 'keyUp', key: 'Enter', code: 'Enter', windowsVirtualKeyCode: 13 });
  ok(await page.waitFor(`document.querySelectorAll('#loc-list .grow b')[2].textContent.includes('Fach 10')`), 'Enter verschiebt innerhalb des Orts');
  await page.shot('locations-sort-1280-light');
  await list();
  await click('#loc-sort');
  ok(await rowNames() === 'P3C, AMS 3P: 1,Regal 1,Fach 10,Fach 2,P3C, AMS 3P: 2,Regal 2', `nach dem Neuladen: ${await rowNames()}`);
}

/** Back to the order by name, only after a question. */
async function byName() {
  await page.inPage('(window.confirm = () => false, true)');
  await click('#loc-by-name');
  await page.settled();
  ok((await names()).startsWith('P3C, AMS 3P: 1,Regal 1'), 'Abgelehnte Rückfrage ändert nichts');
  await page.inPage('(window.confirm = (text) => (window.asked = text, true), true)');
  await click('#loc-by-name');
  ok(await page.waitFor(`!document.querySelector('#loc-by-name')`), 'nach Name sortiert, der Knopf hat nichts mehr zu tun');
  ok(await page.inPage('window.asked.includes("eigene Reihenfolge")'), 'Rückfrage nennt, was verloren geht');
  const sorted = await rowNames();
  ok(sorted === 'P3C, AMS 3P: 1,P3C, AMS 3P: 2,Regal 1,Fach 2,Fach 10,Regal 2', `natürlich: 2 vor 10: ${sorted}`);
  ok((await places()).every((l) => l.position === null), 'Server: keine eigene Reihenfolge mehr');
}

/** Back to the normal list; a place created now finds its spot by name, also in the selection of a spool. */
async function selection() {
  await click('#loc-sort');
  ok(await page.waitFor(`!!document.querySelector('#loc-list [data-ren]')`), '„Fertig“ bringt die normale Liste zurück');
  await make({ name: 'Ablage' });
  await list();
  ok((await rowNames()).startsWith('Ablage,P3C'), `Neuer Ort ordnet sich ein: ${await rowNames()}`);
  const select = await page.inPage(`locationOptions('').replace(/<[^>]*value="[^"]*"[^>]*>/g, '|').replace(/<[^>]+>/g, '')`);
  ok(select.indexOf('Ablage') < select.indexOf('P3C') && select.indexOf('Fach 2') < select.indexOf('Fach 10'), `Auswahlfeld: ${select.slice(0, 200)}`);
}

/** List, sort mode and dialog at one width and theme. @param {number} width @param {string} theme */
async function looks(width, theme) {
  await screenSize(edge, width, 900);
  await edge.dispatch('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-color-scheme', value: theme }] });
  await list();
  await page.check(`${width} px ${theme}`, 'Lagerorte', width);
  await page.shot(`locations-${width}-${theme}`);
  if (width === 375) ok(await page.inPage(`getComputedStyle(document.querySelector('[data-lcopy]')).display === 'none'`), '375 px: kein Kopier-Knopf');
  await click('#loc-sort');
  await page.check(`${width} px ${theme}`, 'Sortieren', width);
  await page.shot(`locations-sort-${width}-${theme}`);
  await click('#loc-sort');
  await click('#loc-add');
  await page.waitFor(NAME);
  await page.check(`${width} px ${theme}`, 'Neuer Lagerort', width);
  await page.shot(`locations-new-${width}-${theme}`);
  await click('#modal [data-close]');
}

/** All steps in one session. @param {any} helpers page helpers @param {any} connection Edge */
async function steps(helpers, connection) {
  [page, edge] = [helpers, connection];
  await screenSize(edge, 1280, 900);
  await slotsSection();
  await severalChoices();
  await copyAndNote(await fromTemplate());
  await arrows();
  await keyboard();
  await byName();
  await selection();
  for (const [width, theme] of [[375, 'light'], [375, 'dark'], [1280, 'dark']]) await looks(width, theme);
}

await edgeSession('edge-locations-', S, call, steps);
