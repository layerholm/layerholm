// "Mein Konto" › two-factor sign-in in headless Edge with a real gateway: set up (QR code, key, code, backup codes, copy), new backup codes, move to
// another device, switch off, and the sentence instead of the button when the workshop asks for it; 375 and 1280 px, light and dark.
// With EDGE_SHOTS=<folder> a PNG per step.
import crypto from 'node:crypto';
import { ok } from './helpers.mjs';
import { waitInPage, shotOf, checkPage } from './edge-page.mjs';
import { guestEdgeStart, PASSWORD } from './guest-edge-setup.mjs';
import { edgeStop, edgeOpen, eachScreen, ERROR_CATCHER } from './edge-cdp.mjs';
import { codeNow } from '../layerholm/gateway/lib/totp.js';

const { s, command, begun, edge, inPage, button, press } = await guestEdgeStart('guest2fa', {});
await edge.dispatch('Page.addScriptToEvaluateOnNewDocument', { source: ERROR_CATCHER });
let guests = 0;

/** Text of the two-factor section. */
const section = () => inPage("document.getElementById('guest-two-factor')?.innerText || ''");
/** Wait until the section says this. */
const shows = async (text) => ok(await waitInPage(edge, `document.getElementById('guest-two-factor')?.innerText.includes(${JSON.stringify(text)})`), `shows „${text}“`);
/** Type into a field. */
const fill = (id, value) => inPage(`(() => { const f = document.getElementById(${JSON.stringify(id)}); f.value = ${JSON.stringify(value)};
  f.dispatchEvent(new Event('input', { bubbles: true })); return true; })()`);
/** The backup codes on screen. */
const codes = async () => (await inPage("document.querySelector('#guest-two-factor .codes').innerText")).split('\n');

/** A new guest, signed in on the start page with "Mein Konto" open. */
async function join(at) {
  const token = crypto.randomBytes(18).toString('base64url');
  await command('account_create_invitation', { token_hash: crypto.createHash('sha256').update(token).digest('hex'), name: `Gast ${++guests}`, ext_id: 100 + guests,
    valid_until: Math.floor(Date.now() / 1000) + 3600, account_expires_at: null, permanent: 1 });
  await edge.dispatch('Network.clearBrowserCookies', {});
  ok(await edgeOpen(edge, `${s.G}/e/${token}`, "!!document.querySelector('#pw2')"), `${at.tag}: invitation`);
  await fill('pw', PASSWORD);
  await fill('pw2', PASSWORD);
  await press('Konto anlegen');
  ok(await waitInPage(edge, `!!${button('Neuer Wunsch')}`), `${at.tag}: signed in`);
  await inPage("([...document.querySelectorAll('summary')].find((x) => x.textContent === 'Mein Konto').click(), true)");
}

/** Check the screen and take a picture. */
async function look(at, what) {
  await checkPage(edge, at.tag, what, at.width);
  await inPage("(document.getElementById('guest-two-factor').scrollIntoView(), true)");
  await shotOf(edge, `${what}-${at.tag.replace(/ /g, '')}`);
}

/** From the key step: read the key, type its code, confirm; returns the backup codes. */
async function confirm(at, what) {
  ok(await waitInPage(edge, "document.querySelector('#guest-two-factor img.qr')?.naturalWidth > 0"), `${at.tag}: the QR code is drawn`);
  await look(at, what);
  const secret = await inPage("document.querySelector('#guest-two-factor .secret').textContent");
  await fill('factor-new-code', codeNow(secret));
  await press('Bestätigen');
  await shows('Schreib dir diese Ersatzcodes auf');
  const list = await codes();
  ok(list.length === 8, `${at.tag}: eight backup codes`);
  return list;
}

/** Fill the step that asks for password and code. */
async function prove(code, go) {
  await shows('Dein Passwort');
  await fill('factor-password', PASSWORD);
  if (code) await fill('factor-code', code);
  await press(go);
}

/** Set up (with a wrong password first), copy the codes and renew them; returns the new codes. */
async function setUpAndRenew(at) {
  await join(at);
  await shows('Zwei-Faktor-Anmeldung: nicht eingerichtet');
  await look(at, 'off');
  await press('Zwei-Faktor-Anmeldung einrichten');
  await fill('factor-password', 'wrong-wrong-1');
  await press('Weiter');
  await shows('Das Passwort stimmt nicht.');
  await prove('', 'Weiter');
  const first = await confirm(at, 'key');
  await look(at, 'codes');
  await press('Codes kopieren');
  ok(await waitInPage(edge, "/Kopiert|markiert/.test(document.getElementById('guest-two-factor').innerText)"), `${at.tag}: copy answers`);
  await press('Fertig');
  await shows('Ersatzcodes übrig: 8');
  await look(at, 'on');
  await press('Neue Ersatzcodes');
  await prove(first[0], 'Neue Codes erzeugen');
  await shows('Deine alten Ersatzcodes gelten nicht mehr.');
  const second = await codes();
  await press('Fertig');
  return second;
}

/** Move to another device with a backup code; returns the codes of the new key. */
async function move(at, second) {
  await press('Auf ein anderes Gerät wechseln');
  await shows('Aktueller Code aus der App oder ein Ersatzcode');
  await look(at, 'move');
  await prove(second[0], 'Weiter');
  const third = await confirm(at, 'movekey');
  ok((await section()).includes('Lösche den alten Eintrag'), `${at.tag}: move confirmed`);
  await press('Fertig');
  return third;
}

/** Load the start page again with "Mein Konto" open, under these settings of the workshop. */
async function reload(at, fromOutside) {
  await command('settings_set', { from_outside: fromOutside, protection: 'two_factor' });
  ok(await edgeOpen(edge, `${s.G}/guest`, `!!${button('Neuer Wunsch')}`), `${at.tag}: reload`);
  await inPage("([...document.querySelectorAll('summary')].find((x) => x.textContent === 'Mein Konto').click(), true)");
}

/** The whole way for one guest at one width. */
async function way(at) {
  const third = await move(at, await setUpAndRenew(at));
  await reload(at, true);
  await shows('Die Werkstatt verlangt die Zwei-Faktor-Anmeldung');
  ok(await inPage(`!${button('Ausschalten')}`), `${at.tag}: no button to switch off`);
  await look(at, 'required');
  await reload(at, false);
  await press('Ausschalten');
  await prove(third[0], 'Jetzt ausschalten');
  await shows('Ausgeschaltet.');
  await shows('Zwei-Faktor-Anmeldung: nicht eingerichtet');
  await checkPage(edge, at.tag, 'switched off', at.width);
}

try {
  await eachScreen(edge, way);
} catch (e) {
  ok(false, `guest two-factor: ${e.message}`);
} finally {
  await edgeStop(begun.start);
  await s.stop();
}
