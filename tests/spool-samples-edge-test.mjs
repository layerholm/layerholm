// Sample rolls in Edge (headless, 127.0.0.1 only) at 375 and 1280 px, light and dark: every first use a user can click asks "Is the sample on an
// empty spool?" (open in the card, put into the AMS from the card), the answer reaches the server (spool taken from the empty spools and back),
// "Später" keeps the badge in the list. Without Edge: SKIPPED.
import crypto from 'node:crypto';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { ok, startServer, client, waitUntil } from './helpers.mjs';
import { requireEdge, edgeSession } from './edge-page.mjs';
import { eachScreen } from './edge-cdp.mjs';

requireEdge();
const S = await startServer();
const call = client(S.H, { strictMode: true });
let page, db, reel;
/** Stored row of a roll. @param {number} id @returns {any} */
const row = (id) => db.prepare('SELECT * FROM spools WHERE id = ?').get(id);
/** Spools of the variety in stock. @returns {number} */
const count = () => db.prepare('SELECT count FROM empty_spools WHERE id = ?').get(reel.id).count;
/** New sample with its own colour. @param {string} color @returns {Promise<number>} id */
const sample = async (color) => (await call('POST', 'spools', { manufacturer: 'Unger', material: 'PLA', color, weight_g: 50, price: 2 })).id;
const DIALOG = "document.querySelector('#modal[open]') && document.querySelector('#modal').innerText.includes('Liegt die Probe auf einer Leerspule')";

/** Click in the page. @param {string} selector @returns {Promise<void>} */
async function click(selector) {
  ok(await page.waitFor(`!!document.querySelector(${JSON.stringify(selector)})`), `Knopf ${selector} steht`);
  await page.inPage(`document.querySelector(${JSON.stringify(selector)}).click()`);
}

/** Stock list with the variety of this roll unfolded (the list draws itself anew on each tap). @param {number} id @param {string} tag @returns {Promise<void>} */
async function openRow(id, tag) {
  await page.open('#stock', "!!document.querySelector('[data-gid]')");
  const badge = `!!document.querySelector('[data-act=reel][data-id="${id}"]')`;
  for (let n = 0; n < 30 && !await page.inPage(badge); n += 1) await page.inPage("document.querySelector('[data-gid][aria-expanded=false]')?.click()");
  ok(await page.waitFor(badge), `${tag}: Merker „Auf Spule?“ steht in der Liste`);
}

/** Open in the card, answer yes; use up, the spool comes back. @param {{ tag: string, width: number }} screen @returns {Promise<void>} */
async function checkOpenYes({ tag, width }) {
  const id = await sample(`Ja ${tag}`), before = count();
  await page.open(`#spool?id=${id}`, "!!document.querySelector('#modal [data-card=opened]')");
  await click('#modal [data-card=opened]');
  ok(await page.waitFor(DIALOG), `${tag}: nach „Anbrechen“ kommt die Frage`);
  await page.check(tag, 'Frage nach der Leerspule', width);
  await page.shot(`probe-frage-${tag.replace(/ /g, '-')}`);
  ok(await page.inPage("document.querySelector('#modal input[name=tare]').value === '210'"), `${tag}: Gewicht der Spule ist vorbelegt`);
  await click('#modal button[type=submit]');
  ok(await waitUntil(() => row(id).reel_id === reel.id), `${tag}: Antwort „Ja“ steht auf dem Server`);
  ok(row(id).tare_g === 210 && count() === before - 1, `${tag}: Leergewicht 210 g, Lager ${before} → ${count()}`);
  await page.open(`#spool?id=${id}`, "!!document.querySelector('#modal [data-card=empty]')");
  await page.inPage("document.querySelector('#modal .card-facts').closest('details').open = true"); // „Daten zur Rolle“, folded on the phone
  ok(await page.inPage("document.querySelector('#modal').innerText.includes('aus dem Leerspulen-Lager, 210 g')"), `${tag}: Karte nennt die Leerspule`);
  await page.check(tag, 'Rollenkarte der Probe', width);
  await page.shot(`probe-karte-${tag.replace(/ /g, '-')}`);
  await page.inPage('confirm = () => true');
  await click('#modal [data-card=empty]');
  ok(await waitUntil(() => row(id).status === 'empty' && count() === before), `${tag}: verbraucht: Spule zurück im Lager (${count()})`);
}

/** "Later" keeps the question open; the badge in the list answers it with "no spool". @param {{ tag: string }} screen @returns {Promise<void>} */
async function checkLaterNo({ tag }) {
  const id = await sample(`Nein ${tag}`), before = count();
  await page.open(`#spool?id=${id}`, "!!document.querySelector('#modal [data-card=opened]')");
  await click('#modal [data-card=opened]');
  ok(await page.waitFor(DIALOG), `${tag}: Frage steht`);
  await click('#modal [data-close]');
  ok(await page.waitFor(`!(${DIALOG})`), `${tag}: „Später“ schließt die Frage`);
  ok(row(id).reel_id === null && row(id).status === 'opened' && count() === before, `${tag}: „Später“: angebrochen, nichts gebucht`);
  await openRow(id, tag);
  await click(`[data-act=reel][data-id="${id}"]`);
  ok(await page.waitFor(DIALOG), `${tag}: Merker „Auf Spule?“ öffnet die Frage`);
  await click('#reel-no');
  ok(await waitUntil(() => row(id).reel_id === 0), `${tag}: Antwort „Nein“ steht auf dem Server`);
  ok(count() === before, `${tag}: Lager unverändert (${count()})`);
  ok(await page.waitFor(`!document.querySelector('[data-act=reel][data-id="${id}"]')`), `${tag}: Merker ist weg`);
}

/** On a busy device the browser reports the closed roll card only when the question is already open: the question must stay. @param {{ tag: string }} screen
 * @returns {Promise<void>} */
async function checkLateReport({ tag }) {
  const id = await sample(`Spät ${tag}`);
  await page.open(`#spool?id=${id}`, "!!document.querySelector('#modal [data-card=opened]')");
  // hold the real report back and pass it on once the question stands
  await page.inPage(`addEventListener('close', function late(e) { if (!e.isTrusted) return; e.stopImmediatePropagation(); removeEventListener('close', late, true);
    const wait = setInterval(() => { if (!(${DIALOG})) return; clearInterval(wait);
      setTimeout(() => { e.target.dispatchEvent(new Event('close')); window.__late = true; }, 0); }, 20); }, true)`);
  await click('#modal [data-card=opened]');
  ok(await page.waitFor('window.__late === true'), `${tag}: das Schließen der Karte kommt erst nach der Frage an`);
  await page.settled(); // the late close event has been handled and nothing is left to happen
  ok(await page.inPage(`!!(${DIALOG})`), `${tag}: die Frage bleibt stehen`);
}

/** Put into the AMS from the card, then answer the question. @param {{ tag: string }} screen @returns {Promise<void>} */
async function checkAms({ tag }) {
  const id = await sample(`AMS ${tag}`);
  db.prepare('UPDATE spools SET ams_unit_id = NULL, ams_slot = NULL').run();
  await page.open(`#spool?id=${id}`, "!!document.querySelector('#modal [data-card=ams]')");
  await click('#modal [data-card=ams]');
  await click('#modal [data-pu]');
  ok(await page.waitFor(DIALOG), `${tag}: nach dem Einlegen ins AMS kommt die Frage`);
  ok(row(id).ams_unit_id !== null, `${tag}: Rolle liegt im AMS`);
  await click('#reel-no');
  ok(await waitUntil(() => row(id).reel_id === 0), `${tag}: Antwort „Nein“ steht auf dem Server`);
}

/** Two varieties of one maker: the refill lies on one of them, the other one is chosen in its card. @returns {Promise<{ printed: any }>} */
async function varieties() {
  await call('POST', 'emptyspools', { manufacturer: 'Bambu Lab', name: 'Original', size_g: 1000, count: 9, tare_g: 250 });
  return { printed: await call('POST', 'emptyspools', { manufacturer: 'Bambu Lab', name: 'Gedruckt', size_g: 1000, count: 9, tare_g: 182 }) };
}
/** A refill on another empty spool: its weight is filled in and stored. @param {{ tag: string, width: number }} screen @param {any} printed @returns {Promise<void>} */
async function checkRefill({ tag, width }, printed) {
  const { id } = await call('POST', 'spools', { manufacturer: 'Bambu Lab', material: 'PLA', color: `Refill ${tag}`, weight_g: 1000, refill: true });
  await call('PUT', `spools/${id}`, { status: 'opened' });
  await page.open(`#spool?id=${id}`, "!!document.querySelector('#modal [data-card=reel]')");
  await click('#modal [data-card=reel]');
  ok(await page.waitFor("!!document.querySelector('#modal select[name=reel]')"), `${tag}: der Refill lässt sich auf eine Leerspule legen`);
  await page.inPage(`(() => { const f = document.querySelector('#modal select[name=reel]'); f.value = '${printed.id}'; f.dispatchEvent(new Event('change')); })()`);
  ok(await page.inPage("document.querySelector('#modal input[name=tare]').value") === '182', `${tag}: das Gewicht der Sorte steht im Feld`);
  await page.check(tag, 'Refill auf Leerspule', width);
  await page.shot(`refill-reel-${tag.replaceAll(' ', '-')}`);
  await click('#modal button[type=submit]');
  ok(await waitUntil(() => row(id).reel_id === printed.id && row(id).tare_g === 182), `${tag}: Spule und Gewicht stehen am Refill`);
}

try {
  await call('POST', 'auth/setup', { name: 'inhaber', password: crypto.randomBytes(9).toString('hex') });
  reel = await call('POST', 'emptyspools', { manufacturer: 'Sunlu', name: 'Kunststoff', size_g: 1000, count: 9 });
  await call('PUT', 'spool_tare', { items: [{ manufacturer: 'Sunlu', weight_g: 1000, grams: 210 }] });
  await call('POST', 'ams_units', { name: 'AMS', slots: 4 });
  db = new DatabaseSync(path.join(S.data, 'layerholm.db'));
  await edgeSession('edge-probe-', S, call, async (p, edge) => {
    page = p;
    await eachScreen(edge, async (screen) => {
      await checkOpenYes(screen);
      await checkLaterNo(screen);
      await checkAms(screen);
      await checkLateReport(screen);
    });
    const { printed } = await varieties();
    await eachScreen(edge, (screen) => checkRefill(screen, printed));
    db.close(); // before the server's data folder is removed
  });
} catch (err) {
  ok(false, `Fehler: ${err.stack || err.message}`);
  if (db?.isOpen) db.close();
  await S.stop();
}
