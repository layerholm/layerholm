// The disclosure of a gateway guest (Art. 15 GDPR) on the Guests page (app, real gateway process, headless Edge): the link is there for an
// active and an invited guest, also with print wishes switched off and without the gateway; the file the click saves carries what both sides
// wrote for the guest (account, wishes, deleted wishes, invitation, reset link). Usage: node tests/guest-disclosure-edge-test.mjs
import fs from 'node:fs';
import path from 'node:path';
import { ok, setFeatures, tempDir, waitUntil } from './helpers.mjs';
import { guestInvite, startWithApp } from './gateway-helpers.mjs';
import { edgeClean, eachScreen } from './edge-cdp.mjs';
import { edgeSession, requireEdge } from './edge-page.mjs';

requireEdge();
const h = await startWithApp('lh-disclosure-');
const { app, call, guest } = h;
const downloads = tempDir('lh-disclosure-files-');
const WISH = { material: 'PLA', colors: [{ name: 'Rot', hex: '#ff0000' }], quantity: 1 };

await call('POST', 'auth/setup', { name: 'chef', password: 'admin-password-1234' });
await setFeatures(call, { guest_gateway: true, guest_gateway_reset: true, wishes: true });
ok(await waitUntil(async () => (await call('GET', 'gateway/status')).body.connected === true, 40000, 150), 'gateway connected');
const anna = await guestInvite(call, guest, 'Anna');
await guest('POST', '/api/wishes', { title: 'Vase für Oma', ...WISH }, anna.cookie);
await guest('POST', '/api/wishes', { title: 'Haken für den Flur', ...WISH }, anna.cookie);
ok(await h.waitUntil(async () => (await h.appWish('Haken für den Flur')) && (await h.appWish('Vase für Oma'))), 'both wishes arrived');
const hook = (await h.appWish('Haken für den Flur')).id;
ok((await call('POST', `wishes/${hook}/plan`, {})).status < 300, 'the workshop puts one wish into the queue');
ok((await call('DELETE', `wishes/${hook}`)).status === 200, 'and deletes the wish');
const made = await call('POST', `gateway/guests/${anna.id}/reset-link`, {});
ok(made.status === 200 || made.status === 201, `reset link made for Anna (${made.status} ${JSON.stringify(made.body).slice(0, 150)})`);
await call('POST', 'gateway/guests', { name: 'Clara' });
const clara = (await call('GET', 'gateway/guests')).body.guests.find((g) => g.name === 'Clara').user_id;

/** Selector of the download link of a guest. @param {number} id @returns {string} */
const link = (id) => `document.querySelector('a[data-guest-admin-info="${id}"]')`;

/** Click the link of a guest and read the file the browser saved. @param {any} page @param {number} id @returns {Promise<any>} parsed file */
async function download(page, id) {
  for (const f of fs.readdirSync(downloads)) fs.rmSync(path.join(downloads, f));
  await page.inPage(`${link(id)}.click()`);
  /** The saved file, once it has content. @returns {string|undefined} */
  const saved = () => fs.readdirSync(downloads).find((f) => /\.json$/.test(f) && fs.statSync(path.join(downloads, f)).size > 0);
  if (!await waitUntil(async () => Boolean(saved()), 30000, 100)) return {};
  /** The parsed file, null while it is incomplete. @returns {any} */
  const whole = () => { try { return JSON.parse(fs.readFileSync(path.join(downloads, saved()), 'utf8')); } catch { return null; /* still being written */ } };
  return await waitUntil(async () => Boolean(whole()), 30000, 100) ? whole() : {};
}

/** Open the Guests page. @param {any} page @returns {Promise<boolean>} */
const open = (page) => page.open('#guests', link(anna.id));

/** The click saves the whole disclosure; an invited guest has the link too. @param {any} page */
async function contents(page) {
  ok(await open(page), 'Anna has the link "Auskunft herunterladen"');
  const d = await download(page, anna.id);
  ok(d.account?.name === 'Anna', `file of Anna saved ${JSON.stringify(d).slice(0, 120)}`);
  ok(d.wishes?.map((w) => w.title).join() === 'Vase für Oma', `her wish ${JSON.stringify(d.wishes)}`.slice(0, 200));
  ok(d.deleted_wishes?.some((w) => w.title === 'Haken für den Flur'), `the deleted wish ${JSON.stringify(d.deleted_wishes)}`);
  ok(d.invitation?.created_at && d.password_reset_link?.created_by === 'chef', `invitation and reset link ${JSON.stringify([d.invitation, d.password_reset_link])}`);
  ok(!/token_hash|scrypt|totp_secret/.test(JSON.stringify(d)), 'no token or password check value');
  ok((await download(page, clara)).account?.name === 'Clara', 'the invited guest has a file too');
}

/** With print wishes switched off and without the gateway the link still saves the file. @param {any} page */
async function otherStates(page) {
  await setFeatures(call, { wishes: false });
  ok(await open(page), 'wishes off: the link is there');
  ok((await download(page, anna.id)).account?.name === 'Anna', 'wishes off: the file is saved');
  await setFeatures(call, { wishes: true });
  await h.gateway.stop();
  ok(await waitUntil(async () => (await call('GET', 'gateway/status')).body.connected === false, 40000, 150), 'the gateway is gone');
  ok(await open(page), 'offline: the link is there');
  ok((await download(page, anna.id)).account?.name === 'Anna', 'offline: the file is saved');
}

await edgeSession('edge-disclosure-', app, call, async (page, edge) => {
  await edge.dispatch('Page.setDownloadBehavior', { behavior: 'allow', downloadPath: downloads });
  await contents(page);
  await eachScreen(edge, async ({ tag, width }) => {
    await open(page);
    await edgeClean(edge, ok, `${tag}: guests with disclosure link`, width);
    await page.shot(`disclosure-${tag.replaceAll(' ', '-')}`);
  });
  await otherStates(page);
});
await h.gateway.stop();
