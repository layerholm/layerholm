// Audit run 18 (p18g M3, N1), real clicks in Edge: the hygrometer form and the empty-spool weights ask before they overwrite what
// another device stored meanwhile; declining leaves the other value. Without Edge: skipped.
import crypto from 'node:crypto';
import { edgeSession, requireEdge } from './edge-page.mjs';
import { ok, startServer, client, setFeatures } from './helpers.mjs';

requireEdge();
const server = await startServer(), call = client(server.H);
await call('POST', 'auth/setup', { name: 'chef', password: crypto.randomBytes(12).toString('hex') });
await setFeatures(call, { humidity: true });
await call('POST', 'locations', { name: 'Regal' });
await call('POST', 'spools', { manufacturer: 'Prusament', material: 'PLA', weight_g: 1000 });

/** Sensor stored for the shelf, "" if none. @returns {Promise<string>} */
const sensor = async () => (await call('GET', 'humidity')).body.sensors.find((s) => s.location === 'Regal')?.entity || '';
/** Own empty-spool weight of the maker. @returns {Promise<any>} */
const tare = async () => (await call('GET', 'spool_tare')).body.find((t) => t.manufacturer === 'Prusament' && t.weight_g === 1000);

/** The hygrometer form. @param {any} page @param {any} user what the person at the screen does */
async function hygrometer(page, { decline, asked, type, submit }) {
  await page.open('#humidity', 'document.querySelector("#hum-form")');
  await decline();
  await type('#hum-form [name="entity"]', 'sensor.mine');
  await call('PUT', 'humidity/sensors', { location: 'Regal', entity: 'sensor.other', max_rh: 30 });
  await submit('#hum-form');
  await page.waitFor('window.asked.length > 0 || document.querySelector("#toast.show")');
  ok((await asked()).includes('Regal'), `hygrometer: asks: ${await asked()}`);
  ok(await sensor() === 'sensor.other', `hygrometer: the other device's sensor stays (${await sensor()})`);

}

/** The empty-spool weights. @param {any} page @param {any} user */
async function emptySpool(page, { decline, asked, type, submit }) {
  await page.open('#settings?g=stock&f=tare-form', 'document.querySelector("#tare-form [name=t0]")');
  await decline();
  const row = await tare();
  const index = await page.inPage('state.tare.findIndex((t) => t.manufacturer === "Prusament" && t.weight_g === 1000)');
  await type(`#tare-form [name="t${index}"]`, '201');
  await call('PUT', 'spool_tare', { items: [{ manufacturer: row.manufacturer, weight_g: 1000, grams: '222' }] });
  await submit('#tare-form');
  await page.waitFor('window.asked.length > 0 || document.querySelector("#toast.show")');
  ok((await asked()).includes('222'), `empty spool: asks: ${await asked()}`);
  ok((await tare()).own === 222, `empty spool: the other device's value stays (${(await tare()).own})`);
}

await edgeSession('edge-stale-forms-', server, call, async (page) => {
  /** Answer every question with "no" and remember it. @returns {Promise<any>} */
  const decline = () => page.inPage('(window.asked = [], window.confirm = (t) => (window.asked.push(t), false), true)');
  /** The first question so far. @returns {Promise<string>} */
  const asked = () => page.inPage('window.asked[0] || ""');
  /** Type into a field as the user does: focus first, so the form remembers its start. */
  const type = (selector, value) => page.inPage(`(() => { const f = document.querySelector('${selector}');
    f.dispatchEvent(new KeyboardEvent('keydown', { bubbles: true })); f.value = '${value}'; return true; })()`);
  /** Tap "Speichern" of a form. @param {string} id */
  const submit = (id) => page.inPage(`(document.querySelector('${id} [type="submit"]').click(), true)`);

  await hygrometer(page, { decline, asked, type, submit });
  await emptySpool(page, { decline, asked, type, submit });
});
process.exit(process.exitCode || 0);
