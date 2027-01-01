// The window for a new spool (public/forms.js) starts short, the rest waits under "Mehr Angaben". A field the app refuses in the
// closed part opens it, nothing typed gets lost, and editing shows everything. Without Edge: SKIPPED.
import './offline.mjs';
import { ok, setFeatures, waitUntil } from './helpers.mjs';
import { freshEdgeApp } from './edge-app.mjs';
import { edgeSession, screenSize } from './edge-page.mjs';
import { mouseClick } from './edge-mouse.mjs';

const S = await freshEdgeApp();
const fields = "[...document.querySelectorAll('#modal input, #modal select, #modal textarea')]"
  + ".filter((e) => e.type !== 'hidden' && e.checkVisibility()).map((e) => e.name || e.id).join('|')";
const open = "!!document.querySelector('#form-more')?.open";
const listReady = "!!document.querySelector('#add-single') && !!document.querySelector('#stock-list')";
/** The spools as the server holds them. */
const spools = async () => (await S.call('GET', 'spools')).body;

/** Put a value into a field as typing does. @param {any} edge @param {string} name @param {string} value */
const type = (edge, name, value) => edge.evalInPage(`(() => { const i = document.querySelector('#modal [name="${name}"]');
  i.value = ${JSON.stringify(value)}; i.dispatchEvent(new Event('input', { bubbles: true })); })()`);

/** Open the window for a new spool. @param {any} page @param {any} edge */
async function newWindow(page, edge) {
  await page.open('#stock', listReady);
  await page.settled();
  await mouseClick(page, edge, '#add-single', 'Einzelne Rolle');
  await page.waitFor("!!document.querySelector('#modal[open] [name=material]')");
}

/** Save with the button and wait for the window to go. @param {any} page @param {any} edge @param {string} what */
async function save(page, edge, what) {
  await mouseClick(page, edge, '#modal button[type="submit"]', `Speichern: ${what}`);
  ok(await page.waitFor("!document.querySelector('#modal[open]')"), `${what}: Fenster zu`);
}

/** The short form saves a whole spool. @param {any} page @param {any} edge */
async function shortForm(page, edge) {
  await newWindow(page, edge);
  const names = await edge.evalInPage(fields);
  ok(names === 'fdb-q|manufacturer|material|color|weight_g|location|remaining_g', `kurz: ${names}`);
  await type(edge, 'manufacturer', 'Polymaker');
  await type(edge, 'material', 'PLA');
  await type(edge, 'color', 'Rot');
  await save(page, edge, 'kurzes Formular');
  const made = (await spools()).find((s) => s.color === 'Rot');
  ok(made?.weight_g === 1000 && made.status === 'new' && !!made.purchase_date, `Rolle auf dem Server: ${JSON.stringify(made)}`);
}

/** What sits under "Mehr Angaben" is saved, also after closing it again. @param {any} page @param {any} edge */
async function moreSaves(page, edge) {
  await newWindow(page, edge);
  for (const [name, value] of [['manufacturer', 'Sunlu'], ['material', 'PETG'], ['color', 'Blau']]) await type(edge, name, value);
  await mouseClick(page, edge, '#form-more > summary', 'Mehr Angaben');
  ok(await page.waitFor(open), 'Mehr Angaben ist offen');
  await type(edge, 'price', '12,5');
  await type(edge, 'notes', 'aus dem Angebot');
  const own = await edge.evalInPage("document.querySelector('#form-more [name^=xf__]')?.name");
  ok(!!own, 'das eigene Feld steht unter „Mehr Angaben“');
  await type(edge, own, 'B3');
  await mouseClick(page, edge, '#form-more > summary', 'Mehr Angaben zu');
  ok(await page.waitFor(`!(${open})`), 'wieder zu');
  await save(page, edge, 'mit Preis');
  const made = (await spools()).find((s) => s.color === 'Blau');
  ok(made?.price === 12.5 && made.notes === 'aus dem Angebot', 'Preis und Notiz aus dem zugeklappten Teil sind gespeichert');
  ok(String(JSON.stringify(made.extra)).includes('B3'), `eigenes Feld gespeichert: ${JSON.stringify(made.extra)}`);
}

/** Something refused in the closed part opens it and keeps the window. @param {any} page @param {any} edge */
async function refused(page, edge) {
  for (const [name, value, what] of [['remaining_g', 'abc', 'Restgewicht'], ['color_hex', 'zz', 'Farbcode']]) {
    await newWindow(page, edge);
    for (const [field, text] of [['manufacturer', 'Sunlu'], ['material', 'ABS'], ['color', 'Grau'], [name, value]]) await type(edge, field, text);
    const before = (await spools()).length;
    await mouseClick(page, edge, '#modal button[type="submit"]', `Speichern mit falschem Feld ${what}`);
    // the remaining weight is asked for in the open part, the colour code under "Mehr Angaben"
    if (name === 'color_hex') ok(await page.waitFor(open), `${what}: der zugeklappte Teil geht auf`);
    else ok(await page.waitFor("!!document.querySelector('.toast')"), `${what}: die App sagt, was nicht geht`);
    ok(await edge.evalInPage(`!!document.querySelector('#modal[open]') && document.querySelector('#modal [name=color]').value === 'Grau'`),
      `${what}: Fenster bleibt mit den Eingaben`);
    ok((await spools()).length === before, `${what}: nichts gespeichert`);
    await edge.evalInPage("window.confirm = () => true; document.querySelector('#modal').close()");
  }
}

/** A saved spool shows everything at once. @param {any} page @param {any} edge */
async function editing(page, edge) {
  const spool = (await spools()).find((s) => s.color === 'Blau');
  await page.open('#stock', listReady);
  await page.settled();
  await edge.evalInPage("(() => { const i = document.querySelector('#f-q'); i.value = 'Blau'; i.dispatchEvent(new Event('input', { bubbles: true })); })()");
  const row = `#stock-list .icon-btn[data-act="card"][data-id="${spool.id}"]`;
  await mouseClick(page, edge, '#stock-list .group-head', 'Sorte aufklappen');
  ok(await page.waitFor(`!!document.querySelector('${row}')`), 'die Rolle steht in der Liste');
  await mouseClick(page, edge, row, 'Rollenkarte');
  ok(await page.waitFor(`!!document.querySelector('#modal [data-card="edit"]')`), 'Rollenkarte ist offen');
  await page.settled();
  const more = '#modal .card-sec:has([data-card="edit"]) > summary'; // „Weitere Aktionen“, folded on the phone
  await edge.evalInPage(`document.querySelector('${more}').scrollIntoView({ block: 'center' })`);
  await mouseClick(page, edge, more, 'Weitere Aktionen');
  await edge.evalInPage(`document.querySelector('#modal [data-card="edit"]').scrollIntoView({ block: 'center' })`);
  await mouseClick(page, edge, '#modal [data-card="edit"]', 'Rolle bearbeiten');
  ok(await page.waitFor("!!document.querySelector('#modal [name=price]')"), 'Fenster zum Bearbeiten');
  ok(await edge.evalInPage("!document.querySelector('#form-more') && document.querySelector('#modal [name=price]').checkVisibility()"),
    'beim Bearbeiten ist nichts zugeklappt');
  ok(await edge.evalInPage("document.querySelector('#modal [name=notes]').value === 'aus dem Angebot'"), 'die Notiz steht da');
}

await edgeSession('edge-newspool-', S.app, S.call, async (page, edge) => {
  await setFeatures(S.call, { custom_fields: true });
  await S.call('PUT', 'extra-fields', { fields: [{ label: 'Regalfach', on: 'spool', type: 'text' }] });
  await screenSize(edge, 375, 800);
  await shortForm(page, edge);
  await moreSaves(page, edge);
  await refused(page, edge);
  await editing(page, edge);
});
