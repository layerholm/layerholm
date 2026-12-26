// Guests page without a gateway (feature off, or on but not set up): stored guests stay listed (GDPR). The disclosure download and
// "Löschen" work by real clicks; everything that needs the gateway is neither offered nor accepted.
import fs from 'node:fs';
import path from 'node:path';
import { client, guestCreate, lineRead, ok, setFeatures, startServer, tempDir, waitUntil } from './helpers.mjs';
import { edgeClean, eachScreen } from './edge-cdp.mjs';
import { edgeSession, requireEdge } from './edge-page.mjs';

requireEdge();
const app = await startServer();
const call = client(app.H);
const downloads = tempDir('lh-stored-dl-');

await call('POST', 'auth/setup', { name: 'chef', password: 'admin-password-1234' });
await setFeatures(call, { guest_gateway: true, wishes: true }); // creates the tables of the gateway guests
await call('GET', 'gateway/guests');
const anna = guestCreate(app.data, 'Anna', [{ title: 'Vase', note: 'bitte blau' }]);
const ben = guestCreate(app.data, 'Ben');

/** Names of the guests in the list and the buttons of one row. @param {any} page */
function pageTools(page) {
  /** Expression for the row of a guest. */
  const row = (/** @type {string} */ name) => `[...document.querySelectorAll('.item')].find((e) => e.querySelector('b')?.textContent === '${name}')`;
  /** Texts of the controls in a row. */
  const controls = (/** @type {string} */ name) => page.inPage(`JSON.stringify([...(${row(name)}?.querySelectorAll('.guest-admin-buttons > *') || [])]
    .map((e) => e.textContent.trim()))`).then(JSON.parse);
  /** Open the page and wait for the list. */
  const open = () => page.open('#guests', "document.querySelector('#guest-admin-without') && document.querySelector('#guest-admin-stored-hint')");
  return { row, controls, open };
}

/** A real click in the middle of the element. @param {any} edge @param {any} page @param {string} expression element */
async function clickOn(edge, page, expression) {
  const box = JSON.parse(await page.inPage(`(() => { const e = ${expression}; e.scrollIntoView({ block: 'center' });
    const r = e.getBoundingClientRect(); return JSON.stringify({ x: r.x + r.width / 2, y: r.y + r.height / 2 }); })()`));
  for (const type of ['mousePressed', 'mouseReleased']) await edge.dispatch('Input.dispatchMouseEvent', { type, ...box, button: 'left', clickCount: 1 });
}

/** The list, the server's answers and the disclosure. */
async function listAndDisclosure(edge, page, { row, controls, open }, state) {
  ok(await open(), `${state}: the stored guests are listed`);
  const offered = await controls('Anna');
  ok(JSON.stringify(offered) === JSON.stringify(['Löschen', 'Auskunft herunterladen']), `${state}: delete and disclosure only ${offered}`);
  for (const action of ['extend', 'permanent']) ok((await call('PUT', `gateway/guests/${anna.userId}`, { action })).status >= 400, `${state}: ${action} is refused`);
  ok((await call('POST', `gateway/guests/${anna.userId}/link`, {})).status >= 400, `${state}: no new link`);
  await edge.dispatch('Page.setDownloadBehavior', { behavior: 'allow', downloadPath: downloads });
  const file = path.join(downloads, `auskunft-gast-${anna.userId}.json`);
  fs.rmSync(file, { force: true });
  await clickOn(edge, page, `${row('Anna')}.querySelector('[data-guest-admin-info]')`);
  ok(await waitUntil(() => fs.existsSync(file) && fs.readFileSync(file, 'utf8').includes('bitte blau'), 15000, 200), `${state}: the click downloads the disclosure`);
}

/** Delete by a real click; the question says what happens. */
async function deleteByClick(edge, page, { row, open }, guest, name, state) {
  await open();
  await page.inPage('window.__asked = ""; window.confirm = (text) => { window.__asked = text; return true; };');
  await clickOn(edge, page, `${row(name)}.querySelector('[data-guest-admin-remove]')`);
  ok(await page.waitFor(`!${row(name)} && document.querySelector('#guest-admin-without')`), `${state}: the row is gone`);
  ok((await page.inPage('window.__asked')).includes('sobald die wieder verbunden ist'), `${state}: the question names the gateway part`);
  ok(!lineRead(app.data, 'SELECT 1 FROM users WHERE id = ?', guest.userId) && !lineRead(app.data, 'SELECT 1 FROM wishes WHERE user_id = ?', guest.userId),
    `${state}: account and wishes are deleted in the app`);
  ok(lineRead(app.data, 'SELECT app_part FROM gateway_deletion WHERE ext_id = ?', guest.userId)?.app_part === 0, `${state}: the command for the gateway waits`);
}

await edgeSession('edge-stored-', app, call, async (page, edge) => {
  const tools = pageTools(page);
  await listAndDisclosure(edge, page, tools, 'feature on, not set up');
  await eachScreen(edge, async ({ tag, width }) => {
    await tools.open();
    await edgeClean(edge, ok, `${tag}: stored guests`, width);
    await page.shot(`stored-${tag.replaceAll(' ', '-')}`);
  });
  await deleteByClick(edge, page, tools, ben, 'Ben', 'feature on, not set up');
  await setFeatures(call, { guest_gateway: false });
  await listAndDisclosure(edge, page, tools, 'feature off');
  await deleteByClick(edge, page, tools, anna, 'Anna', 'feature off');
});
