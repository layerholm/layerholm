// german-all: allow legacy names (counter-check against the real old gateway de46a934: it speaks the German guest routes, keys and the old wire dialect)
// Wish for a guest: the real old gateway de46a934 with the new app -> clear message, nothing created, no wish at the admin either.
// The new app talks to the old gateway through the wire tables (protocol 9). Usage: node tests/wish-for-guest-legacy-test.mjs
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { client, setFeatures, ok, startServer, tempDir, waitUntil, lineRead } from './helpers.mjs';
import { start, run, guestRequest } from './gateway-helpers.mjs';
import { extractCommit } from './legacy/old-commit.mjs';
import { png } from './gateway-images.mjs';
import { wrapCall, plainCall } from './wire-names.mjs';

process.env.GATEWAY_IMAGE_SCAN = '0';
const PW = 'Lila-Pinguin-Tanzt-77!';
/** New ID of a form. @returns {string} */
const rid = () => crypto.randomBytes(8).toString('hex');
/** Photo as a data URL. @returns {string} */
const photo = () => `data:image/png;base64,${png(4, 3).toString('base64')}`;
/** Request function of the old guest page: German keys in the answer (`wuensche`), request with `passwort`. @param {string} G @returns {Function} */
function oldGuest(G) {
  const raw = guestRequest(G, { legacy: true });
  return async (/** @type {string} */ method, /** @type {string} */ route, /** @type {any} */ body, /** @type {string} */ cookie) => {
    const r = await raw(method, route, body?.password ? { ...body, passwort: body.password, password: undefined } : body, cookie);
    return { ...r, data: { ...r.data, wishes: r.data.wuensche } };
  };
}

const oldDir = extractCommit('de46a934', ['layerholm', 'gateway', 'server.js']);
if (!oldDir) ok(false, 'alte Pforte de46a934 nicht zu holen');
else {
  const od = tempDir('lh-wf-alt-');
  const keyFile = path.join(od, 'sync-key.json');
  run(od, {}, '--create-key');
  const gateway = await start(od, {}, path.join(oldDir, 'layerholm', 'gateway'));
  const app = await startServer({ env: { GATEWAY_INTERVAL_MS: '200', GATEWAY_KEY_FILE: keyFile, GATEWAY_URL: gateway.I } });
  const rawCall = client(app.H);
  const call2 = wrapCall(rawCall);
  const guest2 = oldGuest(gateway.G);
  try {
    await rawCall('POST', 'auth/setup', { name: 'chef', password: 'admin-password-1234' });
    await setFeatures(rawCall, { guest_gateway: true, wishes: true, guest_gateway_wish_for: true, guest_gateway_photos: true });
    ok(await waitUntil(async () => (await call2('GET', 'gateway/status')).body.connected === true, 10000, 150), 'Alte Pforte: verbunden');
    const e = await call2('POST', 'gateway/guests', { name: 'Alt', permanent: true });
    await guest2('POST', `/api/public/einladung/${e.body.path.slice(3)}`, { password: PW });
    ok(await waitUntil(async () => ((await call2('GET', 'gateway/guests')).body.guests || [])[0]?.state === 'active', 8000, 150), 'Alte Pforte: der Gast ist aktiv');
    const id = e.body.guest.user_id;
    for (const body of [{ title: 'Für Alt' }, { title: 'Für Alt mit Foto', foto: photo() }]) {
      const r = await plainCall(rawCall)('POST', `gateway/guests/${id}/wish`, { ...body, qty: 1, request_id: rid() });
      ok(r.status === 409 && /zu alt für diese Funktion, bitte aktualisieren/.test(r.body.error), `Alte Pforte: klare Meldung (${r.status} ${r.body.error})`);
    }
    ok(lineRead(app.data, 'SELECT COUNT(*) AS n FROM wishes').n === 0, 'Alte Pforte: weder beim Gast noch beim Admin ein Wunsch angelegt');
    ok(((await guest2('GET', '/api/wishes', undefined, (await guest2('POST', '/api/auth/login', { name: 'Alt', password: PW })).cookie)).data.wishes || []).length === 0,
      'Alte Pforte: beim Gast steht nichts');
    ok((await call2('GET', 'gateway/status')).body.connected === true, 'Alte Pforte: die Verbindung bleibt');
  } finally {
    await app.stop();
    await gateway.stop();
    fs.rmSync(od, { recursive: true, force: true });
  }
}
