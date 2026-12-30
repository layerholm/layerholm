// Storage places named after a multi-color unit, in the browser: note at the name, question before saving with both buttons, in every
// place where a storage location is created or renamed. Screenshots at 375 and 1280 px (EDGE_SHOTS). Without Edge: SKIPPED.
import './offline.mjs';
import { ok, setFeatures } from './helpers.mjs';
import { requireEdge, edgeSession, ownerServer, screenSize, APP_STARTED } from './edge-page.mjs';

requireEdge();
const { S, call } = await ownerServer();
/** Names of all places on the server. @returns {Promise<string>} */
const names = async () => (await call('GET', 'locations')).map((l) => l.name).join();
/** @type {any} the page helpers and the connection of the running session */
let page, edge;
const NAME = `document.querySelector('#modal [name="name"]')`;
const CLOSED = `!document.querySelector('#modal').open`;
const ASKED = `!!document.querySelector('#loc-unit-dlg')`;
const NOTE = `document.querySelector('#loc-unit-note')`;

/** Click an element. @param {string} selector @returns {Promise<any>} */
const click = (selector) => page.inPage(`document.querySelector(${JSON.stringify(selector)}).click()`);
/** Type into a field. @param {string} element expression @param {string} value @returns {Promise<any>} */
const type = (element, value) => page.inPage(`(() => { const n = ${element}; n.value = ${JSON.stringify(value)}; n.dispatchEvent(new Event('input')); })()`);
/** Submit the open window. @returns {Promise<any>} */
const submit = () => page.inPage(`document.querySelector('#modal form').requestSubmit()`);
/** Answer the question. @param {boolean} yes @returns {Promise<void>} */
async function answer(yes) {
  ok(await page.waitFor(ASKED), 'Rückfrage ist da');
  await click(yes ? '#loc-unit-dlg button.primary' : '#loc-unit-dlg .m-foot [data-close]');
  ok(await page.waitFor(`!${ASKED}`), 'Rückfrage zu');
}
/** Open the storage settings. */
async function list() {
  ok(await page.open('#settings?g=stock&f=loc-list', `${APP_STARTED} && !!document.querySelector('#loc-add')`), 'Lagerorte offen');
  await page.inPage(`document.querySelectorAll('details').forEach((d) => { d.open = true; })`);
}
/** Open the window of a new place. */
async function newPlace() {
  await list();
  await click('#loc-add');
  await page.waitFor(NAME);
}

/** New place in the settings: note while typing, „Abbrechen“ keeps the window, „Trotzdem anlegen“ creates. */
async function settingsWindow() {
  await newPlace();
  await type(NAME, 'Amsterdam');
  ok(await page.inPage(`${NOTE}.hidden`), 'Mitten im Wort kein Hinweis');
  await type(NAME, 'cfs-1');
  const text = await page.inPage(`${NOTE}.textContent`);
  ok(/keinen Lagerort/.test(text) && /Einstellungen › Drucker/.test(text), `Ohne Einheit führt der Weg zu den Druckern: ${text}`);
  ok(await page.inPage(`!!${NOTE}.querySelector('a[href="#settings?g=printer"]')`), 'Link zu den Druckern');
  await page.shot('location-unit-note-1280');
  await submit();
  ok(await page.waitFor(ASKED), 'Rückfrage beim Speichern');
  await page.check('1280 px', 'Rückfrage', 1280);
  await page.shot('location-unit-ask-1280');
  await answer(false);
  ok(await page.inPage(`document.querySelector('#modal').open && ${NAME}.value === 'cfs-1'`) && await names() === '', 'Abbrechen: nichts angelegt, Fenster bleibt');
  await submit();
  await answer(true);
  ok(await page.waitFor(CLOSED) && await names() === 'cfs-1', `Trotzdem anlegen: ${await names()}`);
}

/** Accessories never, and a place that is called so already is only asked again when its name changes. */
async function editing() {
  await newPlace();
  await type(NAME, 'AMS-Ersatzteile');
  await page.inPage(`(() => { const k = document.querySelector('#loc-kind'); k.value = '1'; k.dispatchEvent(new Event('change')); })()`);
  ok(await page.inPage(`${NOTE}.hidden`), 'Zubehör: kein Hinweis');
  await submit();
  ok(await page.waitFor(CLOSED) && (await names()).includes('AMS-Ersatzteile'), 'Zubehör ohne Rückfrage');
  const place = (await call('GET', 'locations')).find((l) => l.name === 'cfs-1');
  await list();
  await click(`[data-ren="${place.id}"]`);
  await page.waitFor(NAME);
  await type(`document.querySelector('#modal [name="capacity"]')`, '3');
  await submit();
  ok(await page.waitFor(CLOSED) && !await page.inPage(ASKED), 'Ohne neuen Namen keine Rückfrage');
  await list();
  await click(`[data-ren="${place.id}"]`);
  await page.waitFor(NAME);
  await type(NAME, 'CFS-2');
  await submit();
  ok(await page.waitFor(ASKED) && await page.inPage(`document.querySelector('#loc-unit-dlg button.primary').textContent === 'Trotzdem speichern'`), 'Umbenennen fragt');
  await answer(false);
  ok((await names()).includes('cfs-1'), 'Abbrechen benennt nicht um');
  await click('#modal [data-close]');
}

/** „+ Neuer Lagerort …“ below a selection. */
async function inSelection() {
  await list();
  await page.inPage(`(() => { const s = document.createElement('select'); s.id = 'probe'; s.innerHTML = locationOptions('');
    document.querySelector('#loc-list').append(s); locationsNewInSelection(s); })()`);
  const inp = `document.querySelector('.location-new input')`;
  await type(inp, 'MMU Kiste');
  ok(await page.inPage(`!document.querySelector('.location-new-note').hidden`), 'Hinweis unter der Auswahl');
  await click('[data-place-new="yes"]');
  await answer(false);
  ok(!(await names()).includes('MMU'), 'Abbrechen legt nichts an');
  await click('[data-place-new="yes"]');
  await answer(true);
  ok(await page.waitFor(`document.querySelector('#probe').value === 'MMU Kiste'`), 'angelegt und gewählt');
}

/** Compartments created with the labels. */
async function compartments() {
  await call('POST', 'locations', { name: 'Turm' });
  await call('POST', 'ams_units', { name: 'Turm', type: 'AMS', slots: 4, printer_id: (await call('POST', 'printers', { name: 'P', model: 'P1S' })).id });
  ok(await page.open('#stock', `${APP_STARTED} && !!document.querySelector('#b-caps')`), 'Lager offen');
  await click('#b-caps');
  await page.waitFor(`!!document.querySelector('#modal [data-qt="compartment"]')`);
  await click('#modal [data-qt="compartment"]');
  const note = `document.querySelector('#qr-unit-note')`;
  await type(`document.querySelector('#modal [name="codes"]')`, '1-01');
  ok(await page.inPage(`${note}.hidden`), 'Ohne Regal entsteht kein Ort, kein Hinweis');
  await page.inPage(`(() => { const s = document.querySelector('#modal [name="stock"]'); s.value = 'Turm'; s.dispatchEvent(new Event('change')); })()`);
  ok(await page.inPage(`!${note}.hidden && !!${note}.querySelector('a[href="#ams"]')`), 'Regal heißt wie eine Einheit: Hinweis mit Link zur Ansicht');
  await submit();
  await answer(false);
  ok(!(await names()).includes('Turm Fach'), 'Abbrechen legt keine Fächer an');
  await click('#modal [data-close]');
}

/** The note above the button stands there before anybody types a name. */
async function standingNote() {
  await list();
  const hint = 'document.querySelector("#loc-unit-hint")';
  ok(await page.inPage(`!!${hint}?.offsetParent && ${hint}.textContent.includes('Für AMS und CFS brauchst du keinen Lagerort') && !!${hint}.querySelector('a')`),
    'Hinweis steht immer über „+ Lagerort anlegen“, mit Link');
  for (const width of [1280, 375]) {
    await screenSize(edge, width, 900);
    await page.inPage(`${hint}.scrollIntoView({ block: 'center' })`);
    await page.check(`${width} px`, 'Hinweis in der Liste', width);
    await page.shot(`location-unit-hint-${width}`);
  }
  await screenSize(edge, 1280, 900);
}

/** An import only says so in its result. */
async function importLine() {
  await list();
  const line = await page.inPage(`(async () => { const before = new Set(state.locations.map((l) => l.id));
    await api('POST', 'locations', { name: 'AMS Import' }); await api('POST', 'locations', { name: 'Regal Import' }); return importUnitPlaces(before); })()`);
  ok(line === 'Lagerorte mit AMS oder CFS im Namen: AMS Import. Die Fächer führt die App selbst', `Zeile zum Import: ${line}`);
}

/** The question on a phone, and nothing at all without the feature „ams“. */
async function narrowAndOff() {
  await screenSize(edge, 375, 800);
  await newPlace();
  await type(NAME, 'AMS Regal');
  await page.check('375 px', 'Hinweis', 375);
  await submit();
  ok(await page.waitFor(ASKED), 'Rückfrage auf 375 px');
  await page.check('375 px', 'Rückfrage', 375);
  await page.shot('location-unit-ask-375');
  await answer(false);
  await click('#modal [data-close]');
  await setFeatures(call, { ams: false });
  ok(await page.open('#stock', `${APP_STARTED} && !!document.querySelector('#b-caps')`), 'weg von den Einstellungen');
  await page.inPage('location.reload()').catch(() => { /* the reload itself ends the running script */ });
  await list();
  ok(await page.inPage('!document.querySelector("#loc-unit-hint")'), 'Funktion aus: auch in der Liste kein Hinweis');
  await newPlace();
  await type(NAME, 'AMS Regal');
  ok(await page.inPage(`${NOTE}.hidden && !feat('ams')`), 'Funktion aus: kein Hinweis');
  await submit();
  ok(await page.waitFor(CLOSED) && (await names()).includes('AMS Regal'), 'und keine Rückfrage');
}

/** All steps in one session. @param {any} helpers page helpers @param {any} connection Edge */
async function steps(helpers, connection) {
  [page, edge] = [helpers, connection];
  await screenSize(edge, 1280, 900);
  await settingsWindow();
  await editing();
  await inSelection();
  await compartments();
  await standingNote();
  await importLine();
  await narrowAndOff();
}

await edgeSession('edge-location-unit-', S, call, steps);
