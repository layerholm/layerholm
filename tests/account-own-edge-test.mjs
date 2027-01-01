// "Mein Konto" of the app without admin rights, clicked in headless Edge for a workshop and a view-only account: found from "Mehr" / the left menu,
// password with repeat field, two-factor sign-in (set up, new backup codes, switch off), passkey (add, delete); 375 and 1280 px, light and dark.
// With EDGE_SHOTS=<folder> pictures.
import './offline.mjs';
import { ok, startServer, client } from './helpers.mjs';
import { requireEdge, edgeSession, userActions, screenSize } from './edge-page.mjs';
import { edgeCookie } from './edge-cdp.mjs';
import { codeNow } from '../layerholm/gateway/lib/totp.js';

requireEdge();
const PW = 'worker-pw-12345', NEW_PW = 'worker-pw-67890';
const S = await startServer(), call = client(S.H, { strictMode: true });
await call('POST', 'auth/setup', { name: 'chef', password: 'admin-password-1234' });
await call('POST', 'users', { name: 'helper-1', password: PW, role: 'workshop' });
await call('POST', 'users', { name: 'viewer-1', password: PW, role: 'view' });
const HOME = `http://localhost:${S.port}`;
const DEVICE = { protocol: 'ctap2', transport: 'internal', hasResidentKey: true, hasUserVerification: true, isUserVerified: true, automaticPresenceSimulation: true };
const SCREENS = [[375, 'light'], [1280, 'dark'], [375, 'dark'], [1280, 'light']];

/** Sign in with a fresh client; 200 or the refusal. */
const signIn = async (name, password) => (await client(S.H)('POST', 'auth/login', { name, password })).status;
const SUBMIT = 'dialog[open] button[type="submit"]';

/** From the start page to the settings, the way a person goes: the menu. */
async function findIt({ page, act, tag, width }) {
  await page.open(`${HOME}/#more`, `document.querySelector('#view a[href="#settings"], .tabbar a[href="#settings"]')`);
  await act.run(`[...document.querySelectorAll('#view a[href="#settings"], .tabbar a[href="#settings"]')].find((a) => a.checkVisibility()).click()`);
  ok(await page.waitFor(`document.querySelector('[data-grp="account"]')`), `${tag}: the menu leads to the settings`);
  const summary = await page.inPage(`document.querySelector('[data-grp="account"] summary').innerText`);
  ok(/Mein Konto/.test(summary) && /Zwei-Faktor/.test(summary) && /Passkeys/.test(summary), `${tag}: the group names two-factor and passkeys`);
  await act.run(`(() => { const d = document.querySelector('[data-grp="account"]'); if (!d.open) d.querySelector('summary').click(); })()`);
  await page.check(tag, 'Mein Konto', width);
  await page.shot(`own-account-${tag.replace(/ /g, '-')}`);
}

/** Password: two different entries change nothing, two equal ones do; then back. */
async function password({ page, act, name, tag, width }) {
  await act.run(`document.querySelector('#acc-pw').closest('details').open = true`);
  /** Fill the three fields and send. */
  const fill = async (old, fresh, repeat) => {
    await act.type('#acc-pw [name="old"]', old);
    await act.type('#acc-pw [name="password"]', fresh);
    await act.type('#acc-pw [name="repeat"]', repeat);
    await act.click('#acc-pw button[type="submit"]');
  };
  await fill(PW, NEW_PW, `${NEW_PW}x`);
  ok(await page.waitFor(`document.body.innerText.includes('Die beiden neuen Passwörter sind nicht gleich.')`) && await signIn(name, PW) === 200,
    `${tag}: a different repetition changes nothing and says so`);
  await page.check(tag, 'password form', width);
  await page.shot(`own-password-${tag.replace(/ /g, '-')}`);
  await fill(PW, NEW_PW, NEW_PW);
  ok(await page.waitFor(`document.querySelector('#acc-pw [name="old"]').value === ''`) && await signIn(name, NEW_PW) === 200, `${tag}: password changed`);
  await fill(NEW_PW, PW, PW);
  ok(await page.waitFor(`document.querySelector('#acc-pw [name="old"]').value === ''`) && await signIn(name, PW) === 200, `${tag}: and back`);
}

/** Close the window with the backup codes. */
async function codesSeen({ page, act, tag, width }, what) {
  ok(await page.waitFor(`document.querySelector('dialog[open] #tfa-copy')`), `${tag}: ${what}: the codes are shown`);
  await page.check(tag, `${what} codes`, width);
  await act.run(`document.querySelector('dialog[open] [name="noted"]').click()`);
  await act.click(SUBMIT);
}

/** Two-factor: set up, new codes, switch off. */
async function twoFactor(round) {
  const { page, act, tag, width } = round;
  ok(await page.waitFor(`document.querySelector('#tfa-on')`), `${tag}: two-factor can be set up`);
  await act.click('#tfa-on');
  ok(await page.waitFor(`document.querySelector('dialog[open] svg') && document.querySelector('dialog[open] code')`), `${tag}: QR code and key`);
  await page.check(tag, 'two-factor setup', width);
  await page.shot(`own-2fa-${tag.replace(/ /g, '-')}`);
  const secret = (await page.inPage(`document.querySelector('dialog[open] code').textContent`)).replace(/\s/g, '');
  await act.type('dialog input[name="code"]', codeNow(secret));
  await act.type('dialog input[name="password"]', PW);
  await act.click(SUBMIT);
  await codesSeen(round, 'set up');
  ok(await page.waitFor(`document.querySelector('#tfa-rec')`), `${tag}: on`);
  for (const [button, what] of [['#tfa-rec', 'new'], ['#tfa-off', 'off']]) {
    await act.click(button);
    await act.type('dialog input[name="password"]', PW);
    await act.click(SUBMIT);
    if (what === 'new') await codesSeen(round, what);
  }
  ok(await page.waitFor(`document.querySelector('#tfa-on')`) && await signIn(round.name, PW) === 200, `${tag}: switched off`);
}

/** Passkey: add and delete. */
async function passkey({ page, act, tag, width }) {
  await act.click('#passkey-add');
  await act.type('dialog input[name="name"]', 'Mein Handy');
  await act.type('dialog input[name="password"]', PW);
  await act.click(SUBMIT);
  ok(await page.waitFor(`document.querySelector('[data-passkey-del]')`), `${tag}: passkey added`);
  await page.check(tag, 'passkey list', width);
  await page.inPage('window.confirm = () => true');
  await act.click('[data-passkey-del]');
  ok(await page.waitFor(`!document.querySelector('[data-passkey-del]')`), `${tag}: passkey deleted`);
}

await edgeSession('edge-own-account-', S, call, async (page, edge) => {
  const act = userActions(() => page);
  await edge.dispatch('WebAuthn.enable');
  await edge.dispatch('WebAuthn.addVirtualAuthenticator', { options: DEVICE });
  for (const name of ['helper-1', 'viewer-1']) {
    for (const [width, scheme] of SCREENS) {
      const own = client(S.H);
      await own('POST', 'auth/login', { name, password: PW });
      await edge.dispatch('Network.clearBrowserCookies', {});
      await edgeCookie(edge, own.jar.a, HOME);
      await edge.dispatch('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-color-scheme', value: scheme }] });
      await screenSize(edge, width, 800);
      const round = { page, act, name, width, tag: `${name} ${width} ${scheme}` };
      await findIt(round);
      await password(round);
      await twoFactor(round);
      await passkey(round);
    }
  }
});
