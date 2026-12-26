// Stored keys and passwords are removed with their button in the settings (app, headless Edge, Telegram stand-in): each button asks first, the
// value is gone on the server afterwards and the button goes away. Nothing is switched on, so no other machine is asked. Usage: node tests/secret-delete-edge-test.mjs
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { TESTS, client, ok, setFeatures, startServer, tempDir } from './helpers.mjs';
import { edgeClean, eachScreen } from './edge-cdp.mjs';
import { edgeSession, requireEdge } from './edge-page.mjs';

requireEdge();
const log = path.join(tempDir('lh-secrets-tg-'), 'telegram.jsonl');
const app = await startServer({ args: [`--import=${pathToFileURL(path.join(TESTS, 'fake-telegram.mjs')).href}`], env: { LAYERHOLM_FAKE_TG: log } });
const call = client(app.H);

await call('POST', 'auth/setup', { name: 'chef', password: 'admin-password-1234' });
await setFeatures(call, { pv: true, power_meter: true, power_fritz: true, power_cloud: true, power_ha: true, ai: true, offsite_backup: true, receipt_archive: true,
  homeassistant: true, messages: true, mail: true });
const printer = (await call('GET', 'printers')).body[0] || (await call('POST', 'printers', { name: 'P1S', model: 'P1S' })).body;
const VALUE = 'stored-secret-123';

/** One stored secret: how it gets there, where it shows, and the value the server reports about it. */
const SECRETS = [
  { name: 'ha-token', group: 'power', put: () => call('PUT', 'settings', { ha_token: VALUE }), stored: async () => (await call('GET', 'settings')).body.ha_token_set },
  { name: 'pv-token', group: 'power', put: () => call('PUT', 'settings', { ha_token: VALUE }), stored: async () => (await call('GET', 'settings')).body.ha_token_set },
  { name: 'fritz-pass', group: 'power', put: () => call('PUT', 'settings', { fritz_pass: VALUE }), stored: async () => (await call('GET', 'settings')).body.fritz_pass_set },
  { name: 'cloud-key', group: 'power', put: () => call('PUT', 'power/cloud', { server: 'shelly-1-eu.shelly.cloud', key: VALUE }),
    stored: async () => (await call('GET', 'power/cloud')).body.key_set },
  { name: 'tg-token', group: 'messages', put: () => call('PUT', 'notify/config', { channel: 'telegram', tg_token: `123456:${'a'.repeat(30)}` }),
    stored: async () => (await call('GET', 'notify/config')).body.tg_token_set },
  { name: 'printer-code', group: 'printer', put: () => call('PUT', 'printer/config', { id: printer.id, code: '12345678' }),
    stored: async () => (await call('GET', `printer/config?id=${printer.id}`)).body.code_set },
  { name: 'ai-key', group: 'ki', put: () => call('PUT', 'ai/settings', { ai_api_key: VALUE }), stored: async () => (await call('GET', 'ai/settings')).body.ki_api_key_set },
  { name: 'offsite-pass', group: 'backup', put: () => call('PUT', 'offsite', { enabled: false, target: '\\\\nas.invalid\\share', user: 'u', pass: VALUE }),
    stored: async () => (await call('GET', 'offsite')).body.pass_set },
  { name: 'archive-pass', group: 'backup', put: () => call('PUT', 'receipt-archive', { destination: 'share', target: '\\\\nas.invalid\\receipts', user: 'u', pass: VALUE }),
    stored: async () => (await call('GET', 'receipt-archive')).body.pass_set },
  { name: 'mqtt-pass', group: 'homeassistant', put: () => call('PUT', 'homeassistant', { enabled: false, user: 'u', pass: VALUE }),
    stored: async () => (await call('GET', 'homeassistant')).body.pass_set },
];

/** The button of one secret, visible or not. @param {string} name @returns {string} */
const button = (name) => `document.querySelector('[data-secret-delete="${name}"]')`;
/** Open the settings group and unfold everything. @param {any} page @param {{ name: string, group: string }} s @returns {Promise<boolean>} */
async function open(page, s) {
  const there = await page.open(`#settings?g=${s.group}`, `${button(s.name)} && !${button(s.name)}.hidden`);
  await page.inPage(`document.querySelectorAll('details').forEach((d) => { d.open = true; }); window.__asked = []; window.confirm = (t) => { __asked.push(t); return true; }`);
  return there && page.waitFor(`${button(s.name)}.checkVisibility()`); // seen by the user, not only in the page
}

/** Store, click the button, look at the server. @param {any} page @param {(typeof SECRETS)[number]} s */
async function remove(page, s) {
  const put = await s.put();
  ok(put.status < 300 && await s.stored() === true, `${s.name}: stored (${put.status} ${JSON.stringify(put.body).slice(0, 100)})`);
  ok(await open(page, s), `${s.name}: the delete button is shown`);
  await page.inPage(`${button(s.name)}.click()`);
  ok(await page.waitFor(`__asked.length === 1 && (!${button(s.name)} || ${button(s.name)}.hidden)`), `${s.name}: asked once, the button goes away`);
  ok(!await s.stored(), `${s.name}: gone on the server`); // the settings answer leaves a flag out when nothing is stored
}

await edgeSession('edge-secrets-', app, call, async (page, edge) => {
  for (const s of SECRETS) await remove(page, s);
  for (const s of SECRETS) await s.put();
  await eachScreen(edge, async ({ tag, width }) => {
    for (const group of [...new Set(SECRETS.map((s) => s.group))]) {
      await open(page, SECRETS.find((s) => s.group === group));
      await new Promise((r) => setTimeout(r, 800)); // sections filled by other scripts
      await edgeClean(edge, ok, `${tag}: settings ${group}`, width);
      await page.shot(`secrets-${group}-${tag.replaceAll(' ', '-')}`);
    }
  });
});
