// „Wartet auf dich“ in Edge (headless, DevTools protocol, 127.0.0.1 only): for every source the sentence is tapped, the app lands on the right
// place with the entry highlighted, and the entry is gone once the real state changed. Plus „Später erinnern“, the number in the menu, the tile
// and the empty list, at 375 and 1280 px, light and dark. MQTT stub instead of a printer, all data made up. EDGE_SHOTS=<folder> writes PNGs.
// Run: node tests/waiting-list-edge-test.mjs
import crypto from 'node:crypto';
import { ok, waitUntil, setFeatures } from './helpers.mjs';
import { requireEdge, edgeSession, screenSize, APP_STARTED } from './edge-page.mjs';
import { eachScreen } from './edge-cdp.mjs';
import { waitingBench, slotCase, jobCase, ratingCase, maintenanceCase, wishCase, lentCase, humidityCase, reorderCase, dunningCase,
  backupCase } from './waiting-data.mjs';

requireEdge();
const bench = await waitingBench('01P00A000000780', crypto.randomBytes(9).toString('hex'));
const { state, api, sql, entries } = bench;
let page;

/** In the narrow tile the sign stands beside its sentence (not above it) and nothing touches the coloured bar. */
const TILE_LINED_UP = `[...document.querySelectorAll('[data-tile="waiting"] .waiting-row')].every((r) => {
  const row = r.getBoundingClientRect(), sign = r.querySelector('.waiting-sign').getBoundingClientRect();
  const text = r.querySelector('.waiting-link .grow').getBoundingClientRect(), button = r.querySelector('.btn')?.getBoundingClientRect();
  return sign.right <= text.left && sign.top < text.bottom && sign.bottom > text.top && sign.left - row.left >= 8 && (!button || button.left - row.left >= 8);
})`;
/** Selector of the sentence that leads to an address starting like this. @param {string} start */
const linkTo = (start) => `.view a.waiting-link[href^="${start}"]`;
/** Highlighted element that holds a text. @param {string} selector @param {string} text */
const marked = (selector, text) => `[...document.querySelectorAll('${selector}.jump-target')].some((e) => e.textContent.includes('${text}'))`;
/** A window or page that names a text. @param {string} selector @param {string} text */
const shows = (selector, text) => `!!document.querySelector('${selector}')?.textContent.includes('${text}')`;

/**
 * One source: tap its sentence, land there, settle the matter, the sentence is gone.
 * @param {string} name source
 * @param {string} start beginning of the address
 * @param {string} landed expression that is true on the right place
 * @param {() => any} settle
 */
async function tapThrough(name, start, landed, settle) {
  ok(await page.open('#waiting', `${APP_STARTED} && !!document.querySelector('${linkTo(start)}')`), `${name}: steht in der Liste`);
  await page.inPage(`document.querySelector('${linkTo(start)}').click()`);
  ok(await page.waitFor(landed), `${name}: Antippen führt genau dorthin und zeigt die Stelle`);
  await settle();
  ok(await waitUntil(async () => !(await entries(start)).length, 8000), `${name}: erledigt`);
  ok(await page.open('#waiting', `${APP_STARTED} && !!document.querySelector('.view .empty, .view .waiting-row')`)
    && !(await page.inPage(`!!document.querySelector('${linkTo(start)}')`)), `${name}: nicht mehr in der Liste`);
}

/** Sources fed by the printer and the workshop's own data. */
async function fromPrinterAndData() {
  state.gcode = 'PAUSE';
  await waitUntil(async () => (await entries('#printer?p=')).length === 1, 8000);
  await tapThrough('Drucker pausiert', '#printer?p=', `location.hash.startsWith('#printer') && ${shows('.view', 'Attrappe')}`, () => { state.gcode = 'IDLE'; });
  const slot = await slotCase(bench);
  await tapThrough('Fach zuordnen', '#printer?t=live&ask=', shows('.modal', 'Fach 2'), slot.settle);
  await tapThrough('Druck erfassen', '#printer?t=record', marked('.job-card', 'Halter'), jobCase(bench).settle);
  await tapThrough('Druck bewerten', '#prints?id=', `location.hash.startsWith('#printer') && ${shows('.view', 'Vase')}`, ratingCase(bench).settle);
  await tapThrough('Wartung', '#maintenance?task=', marked('.item', 'Schmieren'), (await maintenanceCase(bench)).settle);
  await tapThrough('Druckwunsch', '#wishes?id=', marked('.wish-card', 'Vasenhalter'), (await wishCase(bench)).settle);
}

/** Sources around the house and the money. */
async function fromHouse() {
  await tapThrough('Verliehene Rolle', '#spool?id=', shows('.modal', 'Gelb'), (await lentCase(bench)).settle);
  await tapThrough('Luftfeuchte', '#humidity?loc=', marked('[data-hloc]', 'Regal 1'), humidityCase(bench).settle);
  await tapThrough('Nachbestellen', '#purchase?suggest=Extrudr', marked('.modal .item', 'Extrudr'), (await reorderCase(bench)).settle);
  await tapThrough('Mahnung', '#dunnings?no=', "document.querySelector('#dun-f-q')?.value.length > 3", (await dunningCase(bench)).settle);
  await tapThrough('Sicherungskopie', '#settings?g=backup', "!!document.querySelector('#off-form')", (await backupCase(bench)).settle);
}

/** A late project and a printer defect. */
async function fromDatesAndRepairs() {
  await setFeatures(bench.api, { delivery_date: true, projects: true, repairs: true });
  sql("INSERT INTO projects (name, due_date) VALUES ('Sign', '2026-01-05')");
  await tapThrough('Liefertermin', '#projects?id=', shows('.modal', 'Sign'), () => sql("UPDATE projects SET stage = 'finished'"));
  sql("INSERT INTO repairs (device_kind, device_id, device_name, title, opened_at) VALUES ('printer', 1, 'Bench', 'Belt', '2026-01-06')");
  await tapThrough('Defekt', '#repairs?case=', marked('[data-rep]', 'Belt'), () => sql("UPDATE repairs SET status = 'ok'"));
}

/** Some entries for the pictures. */
function sample() {
  sql("INSERT INTO prints (name, date, review) VALUES ('Vase', '2026-12-20', 1), (?, '2026-12-26', 1)", 'Kabelhalter mit einem sehr langen Namen für die schmale Ansicht');
  sql("UPDATE spools SET lent_to = 'Kim', lent_until = '2026-12-01' WHERE color = ?", 'Gelb');
  sql("UPDATE wishes SET status = 'new'");
  sql("INSERT INTO humidity_log (location, ts, rh, temp) VALUES ('Regal 1', '2026-12-26T08:00:00.000Z', 45, 21)");
}

/** What one sees of the snooze button: its size, the clock, whether the words show and where it stands. */
const LATER_LOOK = `(() => { const b = document.querySelector('[data-wsnooze]'), box = b.getBoundingClientRect();
  const link = b.parentElement.querySelector('.waiting-link').getBoundingClientRect(), words = b.querySelector('span').getBoundingClientRect();
  return { w: box.width, h: box.height, clock: b.querySelector('svg').getBoundingClientRect().width > 10, words: words.width > 10,
    beside: box.left >= link.right - 1 && box.top < link.bottom, name: b.getAttribute('aria-label'), title: b.title }; })()`;

/** A clock beside the sentence on a phone, the words on a wide screen. @param {{ tag: string, width: number }} screen */
async function laterLooks({ tag, width }) {
  const look = await page.inPage(LATER_LOOK);
  ok(look.name === 'Später erinnern' && look.title === 'Später erinnern', `${tag}: der Knopf heißt „Später erinnern“ (Vorlesehilfe und Tooltip)`);
  if (width < 700) ok(look.clock && !look.words && look.w >= 44 && look.h >= 44 && look.beside, `${tag}: Uhr rechts neben dem Satz, 44 px (${JSON.stringify(look)})`);
  else ok(look.words && !look.clock, `${tag}: am PC steht der Text (${JSON.stringify(look)})`);
}

/** The page with its number and „Später erinnern“. @param {{ tag: string, width: number }} screen @param {number} count */
async function pageOnScreen({ tag, width }, count) {
  const file = tag.replace(/ /g, '-');
  ok(await page.open('#waiting', `${APP_STARTED} && document.querySelectorAll('.waiting-row').length === ${count}`), `${tag}: Seite zeigt ${count} Punkte`);
  ok(width < 700 || await page.waitFor(`[...document.querySelectorAll('[data-wait-badge]')].some((b) => b.textContent === '${count}')`), `${tag}: Zahl am Menüpunkt`);
  ok(await page.inPage("!document.querySelector('.waiting-row [data-wsnooze^=\"printer:\"]') && !!document.querySelector('[data-wsnooze]')"),
    `${tag}: „Später erinnern“ überall außer beim Druckerfehler`);
  await page.check(tag, 'Wartet auf dich', width);
  await laterLooks({ tag, width });
  await page.shot(`wartet-${file}`);
  await page.inPage("document.querySelector('[data-wsnooze]').click()");
  ok(await page.waitFor(`document.querySelectorAll('.waiting-row').length === ${count - 1} && !!document.querySelector('#waiting-all')`), `${tag}: verschoben`);
  await page.shot(`wartet-verschoben-${file}`);
  await page.inPage("document.querySelector('#waiting-all').click()");
  ok(await page.waitFor(`document.querySelectorAll('.waiting-row').length === ${count}`), `${tag}: Jetzt zeigen`);
}

/** Page, tile and „Mehr“ on one screen, with a paused print on top. @param {{ tag: string, width: number }} screen */
async function onScreen(screen) {
  const { tag, width } = screen, file = tag.replace(/ /g, '-');
  state.gcode = 'PAUSE';
  await waitUntil(async () => (await entries('#printer?p=')).length === 1, 8000);
  const count = (await api('GET', 'waiting/count')).body.count;
  await pageOnScreen(screen, count);
  ok(await page.open('#glance', `${APP_STARTED} && !!document.querySelector('[data-tile="waiting"] .waiting-row')`), `${tag}: Kachel auf „Auf einen Blick“`);
  await page.check(tag, 'Kachel', width);
  await page.shot(`kachel-${file}`);
  ok(await page.inPage(TILE_LINED_UP), `${tag}: Kachel: Symbol neben dem Satz, Abstand zum farbigen Balken`);
  ok(await page.open('#more', `${APP_STARTED} && !!document.querySelector('.menu-tile[href="#waiting"]')`), `${tag}: Eintrag unter „Mehr“`);
  ok(await page.waitFor(`document.querySelector('.menu-tile[href="#waiting"] .badge')?.textContent === '${count}'`), `${tag}: Zahl auf der Kachel unter „Mehr“`);
  await page.shot(`mehr-${file}`);
  state.gcode = 'IDLE';
  await waitUntil(async () => !(await entries('#printer?p=')).length, 8000);
}

/** A finished print: „Erledigt“ takes it off the list. @param {{ tag: string, width: number }} screen */
async function clearedScreen({ tag, width }) {
  state.gcode = 'RUNNING';
  await waitUntil(async () => (await api('GET', 'printer')).body.state === 'RUNNING', 8000);
  state.gcode = 'FINISH';
  await waitUntil(async () => (await entries('#printer?p=')).length === 1, 8000);
  ok(await page.open('#waiting', `${APP_STARTED} && !!document.querySelector('[data-wclear]')`), `${tag}: finished print with a button`);
  await page.check(tag, 'Druck fertig', width);
  await page.shot(`wartet-fertig-${tag.replace(/ /g, '-')}`);
  await page.inPage("document.querySelector('[data-wclear]').click()");
  ok(await page.waitFor("!document.querySelector('[data-wclear]')") && !(await entries('#printer?p=')).length, `${tag}: ticked off, gone`);
  state.gcode = 'IDLE';
}

/** „Nicht mehr bestellen“ in the list and in the suggestion, each with the way back. @param {{ tag: string, width: number }} screen */
async function stoppedScreen({ tag, width }) {
  const row = "document.querySelector('[data-wstop]')", tick = "document.querySelector('[data-osel]')";
  ok(await page.open('#waiting', `${APP_STARTED} && !!${row}`), `${tag}: reorder entry with the button`);
  await page.check(tag, 'Nachbestellen', width);
  await page.shot(`nicht-bestellen-${tag.replace(/ /g, '-')}`);
  await page.inPage(`${row}.click()`);
  ok(await page.waitFor(`!${row} && !!document.querySelector('#toast .toast-undo')`), `${tag}: gone, with a way back`);
  await page.inPage("document.querySelector('#toast .toast-undo').click()");
  ok(await page.waitFor(`!!${row}`), `${tag}: „Rückgängig“ brings it back`);
  await page.open('#purchase?suggest=Extrudr', `${APP_STARTED} && !!${tick}`);
  await page.shot(`vorschlag-${tag.replace(/ /g, '-')}`);
  await page.inPage("document.querySelector('[data-ostop]').click()");
  ok(await page.waitFor(`!${tick} && !!document.querySelector('#modal [data-oback]')`), `${tag}: suggestion lists it as stopped`);
  await page.check(tag, 'Bestellvorschlag', width);
  await page.shot(`gestoppt-${tag.replace(/ /g, '-')}`);
  await page.inPage("document.querySelector('#modal [data-oback]').click()");
  ok(await page.waitFor(`!!${tick}?.checked && !document.querySelector('#modal [data-oback]')`), `${tag}: „Wieder vorschlagen“ brings it back`);
}

/** Nothing waiting: the friendly sentence. @param {{ tag: string, width: number }} screen */
async function emptyScreen({ tag, width }) {
  ok(await page.open('#waiting', `${APP_STARTED} && ${shows('.view .empty', 'Gerade wartet nichts')}`), `${tag}: leere Liste`);
  await page.check(tag, 'Leere Liste', width);
  await page.shot(`leer-${tag.replace(/ /g, '-')}`);
}

/** The list loads anew and the person moves on before the answer is there: the next page stays as it is. */
async function leftWhileLoading() {
  await page.open('#waiting', `${APP_STARTED} && !!document.querySelector('.view .empty, .view .waiting-row')`);
  await page.inPage(`(() => { const real = window.api; let free; window.held = new Promise((r) => { free = r; }); window.letGo = free;
    window.api = async (method, url, body) => { const answer = await real(method, url, body); if (url === 'waiting') await window.held; return answer; };
    window.reload = renderWaiting(); window.api = real; location.hash = '#more'; return true; })()`);
  ok(await page.waitFor("!!document.querySelector('.view .menu-tile')"), 'Weitergeblättert: „Mehr“ steht da');
  await page.inPage('(async () => { window.letGo(); await window.reload; return true; })()');
  ok(await page.inPage("!!document.querySelector('.view .menu-tile')"), 'Weitergeblättert, während die Liste lädt: die neue Seite bleibt stehen');
}

try {
  await edgeSession('edge-waiting-', bench.server, api, async (helpers, edge) => {
    page = helpers;
    try {
      await eachScreen(edge, emptyScreen);
      await screenSize(edge, 1280, 900);
      await leftWhileLoading();
      await fromPrinterAndData();
      await fromHouse();
      await fromDatesAndRepairs();
      sample();
      await eachScreen(edge, onScreen);
      await eachScreen(edge, clearedScreen);
      await api('PUT', 'sorts', { manufacturer: 'Extrudr', material: 'ASA', color: 'Weiß', min_stock: 9 }); // the shopping list covers less
      await eachScreen(edge, stoppedScreen);
    } finally {
      bench.db.close(); // the server's folder is deleted when the session ends
    }
  });
} catch (err) {
  ok(false, `Fehler: ${err.message}`);
  await bench.server.stop();
} finally {
  await bench.stub.stop();
}
