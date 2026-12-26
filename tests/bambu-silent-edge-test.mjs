// A printer that accepts the connection and never sends (wrong serial number): every place that said „verbunden“ or „bereit“ now shows the
// notice (printer page, status page, dashboard, wall display, tablet view), at 375 and 1280 px, light and dark, and all of them return to
// normal with the first message. MQTT stub, no real printer. With EDGE_SHOTS=<folder> one PNG per case. Without Edge: skipped.
// Run: node tests/bambu-silent-edge-test.mjs
import crypto from 'node:crypto';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { waitUntil, ok, startServer, client, setFeatures, TESTS } from './helpers.mjs';
import { mqttStub } from './mqtt-stub.mjs';
import { eachScreen } from './edge-cdp.mjs';
import { edgeSession, requireEdge } from './edge-page.mjs';

requireEdge();
const SERIES = '01S00A000000998', PW = crypto.randomBytes(9).toString('hex');
let talking = false;
const stub = await mqttStub(SERIES, () => (talking ? { print: { gcode_state: 'IDLE', bed_temper: 24 } } : null), 300);
const S = await startServer({ env: { BAMBU_PLAIN: String(stub.port) }, args: ['--import', pathToFileURL(path.join(TESTS, 'silent-preload.mjs')).href] });
const api = client(S.H);
/** Expression: the view text matches. @param {string} pattern @returns {string} */
const shows = (pattern) => `/${pattern}/.test((document.querySelector('#view') || document.body).innerText)`;
/** Route, then what is true with the notice on screen and what once the printer is back to normal. @type {[string, string, string][]} */
const PAGES = [
  ['printer', shows('verbunden, aber keine Daten\\. Prüf die Seriennummer'), shows('● verbunden(?!,)')],
  ['status', shows('verbunden, aber keine Daten'), shows('Attrappe[\\s\\S]{0,40}verbunden(?!,)')],
  ['glance', shows('Keine Daten, Seriennummer prüfen'), shows('Attrappe[\\s\\S]{0,20}[Bb]ereit')],
  ['wall', shows('Attrappe[\\s\\S]{0,20}keine Daten,[\\s\\S]{0,3}Seriennummer'), shows('Attrappe[\\s\\S]{0,20}bereit')],
  ['tablet', shows('verbunden, aber keine Daten'), `!${shows('keine Daten')}`],
];

/** Every page in both widths and colour schemes. @param {any} page helpers @param {any} edge @param {string} phase @param {1|2} column */
async function walk(page, edge, phase, column) {
  await eachScreen(edge, async ({ tag, width, dark }) => {
    for (const entry of PAGES) {
      ok(await page.open(`#${entry[0]}`, entry[column]), `${tag}: ${entry[0]}: ${phase}`);
      await page.check(tag, `${entry[0]} (${phase})`, width);
      await page.shot(`${entry[0]}-${phase}-${width}-${dark ? 'dark' : 'light'}`);
    }
  });
}

await api('POST', 'auth/setup', { name: 'chef', password: PW });
await setFeatures(api, { overview: true, wall_display: true, tablet: true });
const printer = (await api('POST', 'printers', { name: 'Attrappe' })).body;
await api('PUT', 'printer/config', { id: printer.id, enabled: true, iface: 'bambu', ip: '127.0.0.1', serial: SERIES, code: 'c0ffee12', model: 'P1S' });
/** Wait for the live state. @param {boolean} silent @returns {Promise<any>} */
async function live(silent) {
  let state = null;
  await waitUntil(async () => (state = (await api('GET', `printer/live?id=${printer.id}`)).body)?.silent === silent, 30000, 100);
  return state;
}
const quiet = await live(true);
ok(quiet?.silent === true && quiet.status === 'connected', 'printer/live: verbunden und ohne Daten');
const mine = (await api('GET', 'printer/list')).body.find((x) => x.id === printer.id);
ok(mine?.connected === false && mine.silent === true, 'printer/list: gilt nicht als verbunden');
await edgeSession('edge-silent-', S, api, async (page, edge) => {
  await walk(page, edge, 'silent', 1);
  talking = true;
  ok((await live(false))?.silent === false, 'first message: the notice is gone');
  await walk(page, edge, 'normal', 2);
});
await stub.stop();
