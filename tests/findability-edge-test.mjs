// Finding things in the running app (public/settings.js, help.js, more.js, settings-power.js): the settings search shows only the matching
// switches, the help finds the emergency button, the power group holds the switches and the price, and the "More" page of a fresh app shows no
// tile that does not fit. Without Edge: SKIPPED.
import './offline.mjs';
import { ok, setFeatures } from './helpers.mjs';
import { freshEdgeApp } from './edge-app.mjs';
import { edgeSession, waitInPage } from './edge-page.mjs';
import { FEATURES } from '../layerholm/lib/core/features.js';

const S = await freshEdgeApp();
/** Type into a search field and return the visible switch rows of the function list. @param {string} q @returns {string} page script */
const searchSettings = (q) => `(() => { const i = document.querySelector('#set-search'); i.value = ${JSON.stringify(q)}; i.dispatchEvent(new Event('input', { bubbles: true }));
  return [...document.querySelectorAll('#set-features [data-frow]')].filter((r) => r.checkVisibility()).map((r) => r.dataset.frow).join(','); })()`;

/** The settings search shows only matching switches and knows the words people type. @param {any} page @param {any} edge */
async function settingsSearch(page, edge) {
  await page.open('#settings', "!!document.querySelector('#set-features [data-frow]')");
  const nozzle = (await edge.evalInPage(searchSettings('Düse'))).split(',');
  ok(nozzle.includes('hotends') && nozzle.length < 15, `„Düse“ zeigt nur passende Schalter (${nozzle.length})`);
  const off = (await edge.evalInPage(searchSettings('Strom ausschalten'))).split(',');
  ok(off.includes('power_button'), '„Strom ausschalten“ findet den Schalter für die Steckdose');
  const panic = (await edge.evalInPage(searchSettings('Notfallknopf'))).split(',');
  ok(panic.includes('emergency_stop'), '„Notfallknopf“ findet den Schalter');
  const cleared = await edge.evalInPage(`${searchSettings('')}; document.querySelectorAll('.set-grp').length`);
  ok(cleared > 0 && await edge.evalInPage("!document.querySelector('.feat-grp[open]')"), 'leeres Feld: alles wie vorher');
  await page.open('#help?q=Notfallknopf', "!!document.querySelector('#view .help-faq')");
  ok(await edge.evalInPage("document.querySelector('#view').textContent.includes('Gibt es einen Notfall-Knopf?')"), 'Hilfe findet den Notfallknopf');
}

/** The search leads straight to the switch or the button. @param {any} page @param {any} edge */
async function searchTargets(page, edge) {
  const links = "[...document.querySelectorAll('#view a.menu-tile')].map((a) => a.getAttribute('href')).join(' ')";
  await page.open('#help?q=Notfallknopf', "!!document.querySelector('#view a.menu-tile')");
  ok((await edge.evalInPage(links)).includes('#settings?g=power&f=f_emergency_stop'), '„Notfallknopf“ führt zum Schalter');
  await page.open('#help?q=Updates%20suchen', "!!document.querySelector('#view a.menu-tile')");
  ok((await edge.evalInPage(links)).startsWith('#status?t=updates'), '„Updates suchen“ führt als Erstes zum Knopf auf Status');
  await page.open('#status?t=updates', "!!document.querySelector('#st-updates')");
  ok(await page.waitFor("document.querySelector('#st-updates').getBoundingClientRect().top < innerHeight"), 'die Karte „Updates“ ist im Bild');
}

/** The switches and the price stand in the power group.@param {any} page @param {any} edge */
async function powerGroup(page, edge) {
  await page.open('#settings?g=power&f=f_power_button', "!!document.querySelector('#spower-switches [data-feat]')");
  ok(await page.waitFor("document.querySelector('#spower-switches [data-feat=\"power_button\"]').checkVisibility()"), 'Schalter steht unter Strom & Steckdosen');
  await edge.evalInPage("window.confirm = () => true; document.querySelector('#spower-switches [data-feat=\"power_button\"]').click()");
  ok(await page.waitFor("feat('power_button') && feat('power_meter')"), 'der Schalter dort schaltet die Funktion ein');
  await edge.evalInPage("document.querySelector('#price-form [name=power_price]').value = '0,42'; document.querySelector('#price-form').requestSubmit()");
  ok(await page.waitFor("state.settings.power_price == 0.42 && document.querySelector('#set-form [name=power_price]').value === '0,42'"),
    'der Strompreis dort ist derselbe wie unter Druckkosten');
}

/** Every "⚙ einstellen" leads to a group and field that exist while all switches are on. @param {any} page @param {any} edge */
async function setupLinks(page, edge) {
  await setFeatures(S.call, Object.fromEntries(FEATURES.map((f) => [f.key, true])));
  await page.open('#settings', "!!document.querySelector('#set-form') && !!document.querySelector('#nf-form')");
  const wanted = [...new Set(FEATURES.filter((f) => f.settingsJump).map((f) => f.settingsJump.join(' ')))];
  const missing = `${JSON.stringify(wanted)}.filter((w) => { const [g, f] = w.split(' '), t = jumpRead(new URLSearchParams({ g, f })), a = jumpArea(t);
    return !a || a.hidden || (t.f && !jumpFind(a, t.f)); }).join(', ')`;
  ok(await waitInPage(edge, `${missing} === ''`), `jedes „⚙ einstellen“ hat ein Ziel (${await edge.evalInPage(missing)})`);
}

/** The printer page shows the entered nozzle with "Wechseln".@param {any} page @param {any} edge */
async function nozzleTile(page, edge) {
  await S.call('POST', 'hotends', { name: 'Messing', size: 0.6, nozzle_type: 'Messing', status: 'installed' });
  await page.open('#printer', "!!document.querySelector('#view .nozzle-tile')");
  ok(await edge.evalInPage("document.querySelector('.nozzle-tile').textContent.includes('0,6 mm')"), 'Druckerseite zeigt die eingetragene Düse');
  await edge.evalInPage("document.querySelector('.nozzle-tile [data-hswap]').click()");
  ok(await page.waitFor("!!document.querySelector('dialog[open] [name=old_to]')"), '„Wechseln“ öffnet das Fenster Düse wechseln');
}

/** A fresh app has no tile for dunning letters or guests. @param {any} page @param {any} edge */
async function moreTiles(page, edge) {
  await page.open('#more', "!!document.querySelector('#view .menu-tile')");
  const tiles = await edge.evalInPage("[...document.querySelectorAll('#view .menu-tile')].map((a) => a.getAttribute('href')).join(' ')");
  ok(!tiles.includes('#dunnings') && !tiles.includes('#guests'), `frische App ohne Mahnungen und Gäste: ${tiles}`);
  ok(tiles.startsWith('#settings #status #help #report '), 'oben stehen die vier festen Knöpfe');
  const rare = await edge.evalInPage("(() => { const d = document.querySelector('#view details.menu-rare'); "
    + "return d && !d.open && d.querySelectorAll('a').length; })()");
  ok(rare >= 3, `„Selten gebraucht“ ist zu und hat Kacheln: ${rare}`);
  ok(tiles.includes('#calculator'), 'ein Knopf „Preis ausrechnen“');
  await edge.evalInPage("store.set('deviceMode', 'pc'); document.documentElement.dataset.device = 'pc'; deviceBuildSidebar()");
  const side = await edge.evalInPage("[...document.querySelectorAll('#side-top a')].map((a) => a.textContent).join('|')");
  ok(/Einstellungen\|.*Status & Updates\|.*Hilfe\|.*Problem melden/.test(side), `Leiste am PC: oben dieselben vier: ${side}`);
}

await edgeSession('edge-find-', S.app, S.call, async (page, edge) => {
  await settingsSearch(page, edge);
  await searchTargets(page, edge);
  await powerGroup(page, edge);
  await moreTiles(page, edge);
  await nozzleTile(page, edge);
  await setupLinks(page, edge);
});
