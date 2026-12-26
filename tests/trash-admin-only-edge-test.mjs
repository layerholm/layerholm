// Deleting for good is for the admin: the server refuses "Endgültig löschen" and "Papierkorb leeren" for a workshop and a view-only
// account, and the trash page offers neither to them. In Edge at 375 and 1280 px, light and dark. Without Edge: skipped.
import crypto from 'node:crypto';
import { eachScreen, edgeCookie } from './edge-cdp.mjs';
import { APP_STARTED, edgeSession, ownerServer, requireEdge } from './edge-page.mjs';
import { ok } from './helpers.mjs';
import { loginTestAccounts } from './roles-fixture.mjs';

requireEdge();
const { S: server, call } = await ownerServer();
await loginTestAccounts(call, crypto.randomBytes(9).toString('hex'));
/** A spool that lies in the trash. @param {string} color @returns {Promise<number>} the id of its trash entry */
async function trashed(color) {
  const spool = await call('POST', 'spools', { manufacturer: 'Sunlu', material: 'PLA', color, weight_g: 1000, status: 'new' });
  return (await call('DELETE', `spools/${spool.id}`)).trash_id;
}
/** How many entries the trash has. @returns {Promise<number>} */
const entries = async () => (await call('GET', 'trash')).length;

/** The server says no to both ways of deleting for good. */
async function refused() {
  const id = await trashed('Rot');
  const before = await entries();
  for (const [who, name] of [['w', 'Werkstatt'], ['v', 'Nur ansehen']]) {
    for (const what of [String(id), 'all']) {
      const res = await call.plain('DELETE', `trash/${what}`, undefined, who);
      ok(res.status === 403, `${name}: DELETE trash/${what} wird mit 403 abgelehnt (${res.status})`);
    }
  }
  ok(await entries() === before, 'danach liegt noch alles im Papierkorb');
}

/** What the trash page offers the account whose cookie this is. */
async function buttonsFor(page, edge, cookie, screen) {
  await edgeCookie(edge, cookie, server.H);
  await page.open('#trash', `${APP_STARTED} && !!document.querySelector('[data-trest]')`);
  await page.settled();
  await page.check(screen.tag, 'Papierkorb', screen.width);
  return JSON.parse(await page.inPage(`JSON.stringify({ back: document.querySelectorAll('[data-trest]').length,
    one: document.querySelectorAll('[data-tdel]').length, all: document.querySelectorAll('#t-empty').length })`));
}

await refused();
await edgeSession('edge-trash-admin-', server, call, async (page, edge) => {
  await eachScreen(edge, async (screen) => {
    await trashed(`Blau ${screen.tag}`);
    const admin = await buttonsFor(page, edge, call.jar.a, screen);
    ok(admin.one === admin.back && admin.all === 1, `${screen.tag}: Admin sieht „Endgültig löschen“ und „Papierkorb leeren“ ${JSON.stringify(admin)}`);
    await page.shot(`trash-admin-${screen.tag.replace(/\W+/g, '-')}`);
    const staff = await buttonsFor(page, edge, call.jar.w, screen);
    ok(staff.back > 0 && !staff.one && !staff.all, `${screen.tag}: Werkstatt sieht nur „Zurückholen“ ${JSON.stringify(staff)}`);
    await page.shot(`trash-workshop-${screen.tag.replace(/\W+/g, '-')}`);
    const before = await entries();
    await page.inPage(`document.querySelector('[data-trest]').click()`);
    ok(await page.waitFor(`document.querySelectorAll('[data-trest]').length === ${before - 1}`), `${screen.tag}: Werkstatt holt einen Eintrag zurück`);
  });
});
