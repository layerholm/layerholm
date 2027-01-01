// Passkeys by clicking in Edge with its virtual authenticator: add in the own account, rename, sign out, sign in with the button, delete.
import './offline.mjs';
import crypto from 'node:crypto';
import { ok, startServer, client, waitUntil } from './helpers.mjs';
import { requireEdge, edgeSession, userActions, screenSize } from './edge-page.mjs';
import { edgeCookie } from './edge-cdp.mjs';

requireEdge();
const PW = crypto.randomBytes(9).toString('hex');
const S = await startServer(), call = client(S.H, { strictMode: true });
await call('POST', 'auth/setup', { name: 'inhaber', password: PW });
const HOME = `http://localhost:${S.port}`;
const DEVICE = { protocol: 'ctap2', transport: 'internal', hasResidentKey: true, hasUserVerification: true, isUserVerified: true, automaticPresenceSimulation: true };

/** Number of passkeys on the server. @returns {Promise<number>} */
const stored = async () => (await call('GET', 'auth/passkeys')).items.length;

/** Add and rename in the own account. */
async function addAndRename({ page, act, tag, width, scheme }) {
  await page.open(`${HOME}/#settings?g=account`, `document.querySelector('#passkey-add')`);
  await act.click('#passkey-add');
  await act.type('dialog input[name="name"]', 'Mein Handy');
  await act.type('dialog input[name="password"]', PW);
  await act.click('dialog[open] button[type="submit"]');
  ok(await page.waitFor(`document.querySelector('[data-passkey-del]')`) && await stored() === 1, `${tag}: added by clicking`);
  await act.click('[data-passkey-name]');
  await act.type('dialog input[name="name"]', `Gerät ${width}`);
  await act.click('dialog[open] button[type="submit"]');
  ok(await page.waitFor(`document.querySelector('#acc-passkeys').textContent.includes('Gerät ${width}')`), `${tag}: renamed`);
  await page.inPage(`(() => { for (let d = document.querySelector('#acc-passkeys').closest('details'); d; d = d.parentElement.closest('details')) d.open = true; })()`);
  await page.check(tag, 'Mein Konto with a passkey', width);
  await page.shot(`passkey-account-${width}-${scheme}`);
}

/** Sign out, try without verification, then sign in with the button. */
async function signOutAndIn({ page, act, edge, authenticatorId, tag, width, scheme }) {
  /** Error sentence on the sign-in screen. */
  const errorText = () => page.inPage(`document.querySelector('#auth-err')?.textContent || ''`);
  await act.click('#acc-logout');
  ok(await page.waitFor(`document.querySelector('#passkey-login')`), `${tag}: the sign-in screen offers the passkey`);
  await page.check(tag, 'sign-in screen', width);
  await page.shot(`passkey-login-${width}-${scheme}`);
  // a device that does not confirm the person does not sign in
  await edge.dispatch('WebAuthn.setUserVerified', { authenticatorId, isUserVerified: false });
  await act.click('#passkey-login');
  ok(await waitUntil(async () => (await errorText()).length > 0, 30000, 200), `${tag}: without PIN or fingerprint it says so`);
  ok(await page.inPage(`Boolean(document.querySelector('#auth-screen'))`), `${tag}: still signed out`);
  await edge.dispatch('WebAuthn.setUserVerified', { authenticatorId, isUserVerified: true });
  await page.inPage('window.__before = true');
  await page.inPage(`document.querySelector('#passkey-login').click()`);
  ok(await page.waitFor(`window.__before === undefined && typeof me === 'object' && me && me.name === 'inhaber' && !document.querySelector('#auth-screen')`),
    `${tag}: signed in with the passkey`);
}

/** Delete by clicking and sign the test client in again. */
async function removeAgain({ page, act, edge, authenticatorId, tag }) {
  await page.open(`${HOME}/#settings?g=account`, `document.querySelector('[data-passkey-del]')`);
  ok(await page.inPage(`/zuletzt benutzt/.test(document.querySelector('#acc-passkeys').textContent)`), `${tag}: the list shows the use`);
  await page.inPage('window.confirm = () => true');
  await act.click('[data-passkey-del]');
  ok(await page.waitFor(`!document.querySelector('[data-passkey-del]')`), `${tag}: deleted by clicking`);
  await edge.dispatch('WebAuthn.clearCredentials', { authenticatorId });
  // the session from the passkey sign-in replaced the one of the test client: sign the client in again for the next round
  await call('POST', 'auth/login', { name: 'inhaber', password: PW });
  await edgeCookie(edge, call.jar.a, HOME);
  ok(await stored() === 0, `${tag}: none left on the server`);
}

/** By IP address: a sentence instead of a dead button, on the sign-in screen and in the own account. */
async function byIpAddress({ page, act, edge }) {
  await edgeCookie(edge, call.jar.a, S.H);
  await screenSize(edge, 375, 800);
  await page.open(`${S.H}/#settings?g=account`, `document.querySelector('#acc-passkeys #passkey-why')`);
  ok(await page.inPage(`/IP-Adresse/.test(document.querySelector('#passkey-why').textContent) && !document.querySelector('#passkey-add')`), 'IP address: no button, one sentence');
  await page.check('375 IP', 'Mein Konto', 375);
  await act.click('#acc-logout');
  ok(await page.waitFor(`document.querySelector('#auth-form #passkey-why')`), 'sign-in by IP address: one sentence');
  ok(!await page.inPage(`Boolean(document.querySelector('#passkey-login'))`), 'and no button');
  await page.shot('passkey-login-ip');
}

await edgeSession('edge-passkey-', S, call, async (page, edge) => {
  const act = userActions(() => page);
  await edgeCookie(edge, call.jar.a, HOME);
  await edge.dispatch('WebAuthn.enable');
  const { authenticatorId } = await edge.dispatch('WebAuthn.addVirtualAuthenticator', { options: DEVICE });
  for (const [tag, width, scheme] of /** @type {[string, number, string][]} */ ([['375 light', 375, 'light'], ['1280 dark', 1280, 'dark']])) {
    await edge.dispatch('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-color-scheme', value: scheme }] });
    await screenSize(edge, width, 800);
    const round = { page, act, edge, authenticatorId, tag, width, scheme };
    await addAndRename(round);
    await signOutAndIn(round);
    await removeAgain(round);
  }
  await byIpAddress({ page, act, edge });
});
