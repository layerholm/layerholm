// Audit run 19 (p19b N1, N2), in Edge: "Nur ansehen" is offered no way to record a print, and no page tells an account without
// admin rights to change a setting it cannot reach; such a sentence names the admin. Without Edge: skipped.
import crypto from 'node:crypto';
import { allRoutes, edgeCookie, settled } from './edge-cdp.mjs';
import { edgeSession, requireEdge } from './edge-page.mjs';
import { loginTestAccounts } from './roles-fixture.mjs';
import { ok, startServer, client, setFeatures } from './helpers.mjs';

requireEdge();
const server = await startServer(), call = client(server.H);
const password = crypto.randomBytes(12).toString('hex');
await call('POST', 'auth/setup', { name: 'chef', password });
await loginTestAccounts(call, password);
await setFeatures(call, { board: true, customers: true, repairs: true, humidity: true, maintenance: true, power_meter: true, ki: true,
  live_control: true, emergency_stop: true });
await call('POST', 'printers', { name: 'Ohne Zugang', active: true, model: 'P1S' });
await call('POST', 'spools', { manufacturer: 'Prusament', material: 'PLA', weight_g: 1000 });

/** Own account and device: the two groups of the settings everybody opens. */
const OWN = /Einstellungen › (Mein Konto|Darstellung)/g;
/** Pages of the app, without the help (it explains the whole app) and the settings themselves. */
const PAGES = [...new Set(['stock', 'printer?t=live', 'printer?t=record', 'printer?t=history', 'tablet', 'labels', 'switchover?from=spoolman',
  ...allRoutes()])].filter((r) => !/^(help|settings)/.test(r));
/** The visible blocks that send the reader to the settings without naming the admin. */
const UNSAID = `[...document.querySelectorAll('p, div.empty, div.notice, small, li, .line2')].filter((el) => el.offsetParent !== null)
  .filter((el) => !(el.matches('.line2') && document.querySelector('#view').innerText.includes('macht ein Admin'))) // switch-over: one note for all steps
  .map((el) => el.innerText.replace(${OWN}, '')).filter((t) => t.includes('Einstellungen ›') && !t.includes('Admin'))`;
/** Visible controls and words that ask for recording a print. */
const RECORDING = `(() => { const seen = (el) => el.offsetParent !== null;
  const buttons = [...document.querySelectorAll('a, button, label.btn')].filter((el) => seen(el) && /Druck erfassen|Von Hand|Datei vom Gerät/.test(el.textContent));
  const text = /Selbst erfassen|Dateien im Druckordner|Von Hand eintragen/.exec(document.querySelector('main, #view')?.innerText || '');
  return [...buttons.map((b) => b.textContent.trim()), ...(text ? [text[0]] : [])].join(' | '); })()`;

/** Every page once as this account: what names no admin, and what asks to record a print. */
async function walk(page, edge, jar) {
  const unsaid = [], recording = [];
  for (const route of PAGES) {
    await page.open(`#${route}`, 'typeof me === "object" && !!me && document.querySelector("#view")?.children.length > 0');
    await settled(edge);
    unsaid.push(...(await page.inPage(UNSAID)).map((t) => `${route}: ${t.slice(0, 120)}`));
    if (jar === 'v') recording.push(...[await page.inPage(RECORDING)].filter(Boolean).map((t) => `${route}: ${t}`));
  }
  return { unsaid: [...new Set(unsaid)].join(' || '), recording: recording.join(' || ') };
}

/** The words of a page as this account sees it. @param {any} page @param {string} route @returns {Promise<string>} */
async function words(page, route) {
  await page.open(`#${route}`, 'typeof me === "object" && !!me && document.querySelector("#view")?.children.length > 0');
  await page.settled();
  return page.inPage('[...document.querySelectorAll("#view, nav")].map((e) => e.innerText).join(" ")');
}

/** The printer page and the calculator: what writes is left out for "Nur ansehen" and stays for "Werkstatt". @param {any} page @param {boolean} viewer */
async function printerAndCalculator(page, viewer) {
  const who = viewer ? 'Nur ansehen' : 'Werkstatt', live = await words(page, 'printer?t=live');
  for (const [name, part] of [['control card', /Auf eigene Gefahr/], ['socket hint', /Steckdose einem Drucker|Notfall/]]) {
    ok(part.test(live) !== viewer, `${who}: ${name} ${viewer ? 'left out' : 'there'}`);
  }
  const menu = `${await words(page, 'more')} ${await words(page, 'projects')}`;
  ok(/Schnell rechnen|Preis ausrechnen/.test(menu) !== viewer, `${who}: calculator in menu and tabs: ${!viewer}`);
  const calculator = await words(page, 'calculator');
  ok(calculator.includes('darf diese Seite nicht öffnen') === viewer, `${who}: calculator page: ${calculator.slice(0, 80).replace(/\s+/g, ' ')}`);
}

await edgeSession('edge-role-hints-', server, call, async (page, edge) => {
  for (const [jar, role] of [['v', 'Nur ansehen'], ['w', 'Werkstatt']]) {
    await edgeCookie(edge, call.jar[jar], server.H);
    const { unsaid, recording } = await walk(page, edge, jar);
    ok(!unsaid, `${role}: every way into the settings names the admin ${unsaid}`);
    if (jar === 'v') ok(!recording, `${role}: nothing asks to record a print ${recording}`);
    await printerAndCalculator(page, jar === 'v');
  }
  await page.open('#printer?t=record', '!!document.querySelector("#pf-manual")'); // still signed in as "Werkstatt"
  ok(await page.inPage('!!document.querySelector("#pf-manual")'), 'Werkstatt: recording by hand stays');
});
process.exit(process.exitCode || 0);
