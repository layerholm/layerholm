// The words a layman meets on the way: the save button of a printer only says "connect" where it does, and the pages for guests,
// projects and reports use one word each. With EDGE_SHOTS=<folder> the pages are kept as pictures. Without Edge: skipped.
import './offline.mjs';
import { ok } from './helpers.mjs';
import { allFeatures } from './every-button.mjs';
import { ownerServer, requireEdge, edgeSession } from './edge-page.mjs';
import { edgeClean, eachScreen } from './edge-cdp.mjs';

requireEdge();
const { S, call } = await ownerServer({ noPrinter: true });
await allFeatures({ call });
await call('POST', 'printers', { name: 'Werkbank', type: 'bambu' });

const BUTTON = "document.querySelector('form[data-prn] [data-psave]')";
/** Type into a field of the printer card, or tick it, as a person does. @param {any} page @param {string} name @param {string|boolean} value */
const enter = (page, name, value) => page.inPage(`(() => { const f = document.querySelector('form[data-prn]').elements.${name};
  f.${typeof value === 'boolean' ? 'checked' : 'value'} = ${JSON.stringify(value)}; f.dispatchEvent(new Event('input', { bubbles: true })); return true; })()`);

/** The button follows address and tick. @param {any} page */
async function saveButton(page) {
  await page.open('#settings?g=printer', BUTTON);
  await page.settled();
  /** The text on the button now. @returns {Promise<string>} */
  const label = () => page.inPage(`${BUTTON}.textContent`);
  ok(await label() === 'Speichern', `without an address: ${await label()}`);
  await page.inPage(`${BUTTON}.scrollIntoView({ block: 'center' })`);
  await page.shot('lay-words-printer-card');
  await enter(page, 'ip', '127.0.0.9');
  await enter(page, 'enabled', true);
  ok(await label() === 'Speichern & verbinden', `with address and "mitlesen": ${await label()}`);
  await enter(page, 'enabled', false);
  ok(await label() === 'Speichern', `address but not reading: ${await label()}`);
}

const PAGES = [['guests', 'Gast-Zugang'], ['board', '+ Projekt'], ['calendar', 'Projekt'], ['settings?g=homeassistant', 'MQTT'],
  ['analysis', 'Anteil Druckerpreis'], ['products', '']];

/** Every page in both widths and schemes: nothing sticks out, the new word is there. @param {any} page @param {any} edge */
async function pictures(page, edge) {
  await eachScreen(edge, async ({ tag, width }) => {
    for (const [route, word] of PAGES) {
      // textContent: the word may stand in a folded part
      await page.open(`#${route}`, `document.querySelector('#view').textContent.includes(${JSON.stringify(word)}) && !document.querySelector('#view .spinner')`);
      await page.settled();
      await edgeClean(edge, ok, `${tag}: ${route}`, width);
      await page.shot(`lay-words-${route.replace(/\W+/g, '-')}-${tag.replaceAll(' ', '-')}`);
    }
  });
  await page.open('#guests', `document.querySelector('#view').innerText.includes('Gast-Zugang')`);
  const text = await page.inPage(`document.querySelector('#view').innerText`);
  ok((text.match(/Pforte/g) || []).length <= 1, `the guest page explains "Pforte" once at most: ${text.match(/.{0,40}Pforte.{0,40}/g)}`);
}

await edgeSession('edge-lay-words-', S, call, async (page, edge) => {
  await edge.dispatch('Page.addScriptToEvaluateOnNewDocument', { source: "sessionStorage.setItem('liabilityAsked', '1')" });
  await saveButton(page);
  await pictures(page, edge);
});
