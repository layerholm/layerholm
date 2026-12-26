// Shared start of the Edge tests of the guest page: a real gateway with an invitation for "Anna", headless Edge and the helpers on the page.
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { ok, tempDir } from './helpers.mjs';
import { run, sendCommand, start, guestPort, appRequest } from './gateway-helpers.mjs';
import { requireEdge, waitInPage } from './edge-page.mjs';
import { edgeBegin } from './edge-cdp.mjs';

export const PASSWORD = 'Lila-Pinguin-Tanzt-77!';

/** The gateway with files and photos, seen by the app once, and the invitation token. @param {string} prefix @param {Record<string, unknown>} features */
async function gatewayStart(prefix, features) {
  const data = tempDir(`lh-${prefix}-`);
  run(data, {}, '--create-key');
  const KEY = Buffer.from(JSON.parse(fs.readFileSync(path.join(data, 'sync-key.json'), 'utf8')).key, 'hex');
  const s = await start(data, { GATEWAY_FILES: '1', GATEWAY_IMAGE_SCAN: '0' }); // photos without a virus scanner: none runs here
  let counter = 0;
  /** Signed command of the app. @param {string} kind @param {Record<string, unknown>} fields */
  const command = async (kind, fields) => ok((await sendCommand(s.I, KEY, ++counter, kind, fields)).status === 200, `command ${kind}`);
  await command('offer_set', { materials: ['PLA', 'PETG'], colors: [] });
  await command('features_set', { pickup: false, catalog: false, wishes: true, multicolor: false, guest_images: true, ...features });
  ok((await appRequest(s.I, KEY)('GET', '/sync/events')).status === 200, 'the app has been seen'); // else the gateway takes no file
  const token = crypto.randomBytes(18).toString('base64url');
  await command('account_create_invitation', { token_hash: crypto.createHash('sha256').update(token).digest('hex'), name: 'Anna', ext_id: 7,
    valid_until: Math.floor(Date.now() / 1000) + 3600, account_expires_at: null, permanent: 0 });
  return { s, KEY, command, token, guest: guestPort(s.G) };
}

/** Gateway, Edge and page helpers. Without Edge the script ends as skipped. @param {string} prefix @param {Record<string, unknown>} features */
export async function guestEdgeStart(prefix, features) {
  requireEdge();
  const gate = await gatewayStart(prefix, features);
  const begun = await edgeBegin(`edge-${prefix}-`);
  const { edge } = begun;
  /** @param {string} code */
  const inPage = (code) => edge.evalInPage(code);
  /** Expression: the enabled, visible button with this text. @param {string} text */
  const button = (text) => `[...document.querySelectorAll('button')].find((b) => b.textContent === ${JSON.stringify(text)} && !b.disabled && !b.hidden)`;
  /** Wait for the button and click it once. @param {string} text */
  const press = async (text) => {
    ok(await waitInPage(edge, `!!${button(text)}`), `button „${text}“`);
    await inPage(`(${button(text)}?.click(), true)`);
  };
  /** The guest's cookie from the browser, for the check on the server. */
  const cookie = async () => (await edge.dispatch('Network.getCookies', { urls: [gate.s.G] })).cookies.map((c) => `${c.name}=${c.value}`).join('; ');
  return { ...gate, begun, edge, inPage, button, press, cookie };
}
