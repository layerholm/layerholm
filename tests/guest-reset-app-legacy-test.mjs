// german-all: allow legacy names (the real old gateway 0d88cf96 speaks German guest routes and keys)
// Counter-check for guest-reset-app-test.mjs: the real old gateway 0d88cf96 with the new app gives a clear message and nothing is half-done.
// Usage: node tests/guest-reset-app-legacy-test.mjs
import fs from 'node:fs';
import path from 'node:path';
import { client, setFeatures, ok, startServer, tempDir, waitUntil, lineRead } from './helpers.mjs';
import { start, run, guestRequest } from './gateway-helpers.mjs';
import { extractCommit } from './legacy/old-commit.mjs';
import { wrapCall } from './wire-names.mjs';

const OLD_PW = 'Lila-Pinguin-Tanzt-77!';

const oldDir = extractCommit('0d88cf96', ['layerholm', 'gateway', 'server.js']);
if (!oldDir) ok(false, 'alte Pforte 0d88cf96 nicht zu holen');
else {
  const od = tempDir('lh-reset-alt-');
  run(od, {}, '--create-key');
  const gateway = await start(od, {}, path.join(oldDir, 'layerholm', 'gateway'));
  const app = await startServer({ env: { GATEWAY_URL: gateway.I, GATEWAY_KEY_FILE: path.join(od, 'sync-key.json'), GATEWAY_INTERVAL_MS: '200' } });
  const rawCall2 = client(app.H);
  const call2 = wrapCall(rawCall2);
  const guest2 = guestRequest(gateway.G, { legacy: true });
  try {
    await rawCall2('POST', 'auth/setup', { name: 'chef', password: 'admin-password-1234' });
    await setFeatures(rawCall2, { guest_gateway: true });
    await waitUntil(async () => (await call2('GET', 'gateway/status')).body.connected === true, 10000, 150);
    const e = await call2('POST', 'gateway/guests', { name: 'Alt', permanent: true });
    await guest2('POST', `/api/public/einladung/${e.body.path.slice(3)}`, { passwort: OLD_PW });
    await waitUntil(async () => ((await call2('GET', 'gateway/guests')).body.guests || [])[0]?.state === 'active', 8000, 150);
    const id = e.body.guest.user_id;
    await setFeatures(rawCall2, { guest_gateway_reset: true });
    const r = await call2('POST', `gateway/guests/${id}/reset-link`, {});
    ok(r.status === 409 && /zu alt für diese Funktion, bitte aktualisieren/.test(r.body.error), `Alte Pforte: klare Meldung (${r.status} ${r.body.error})`);
    ok(lineRead(app.data, 'SELECT COUNT(*) AS n FROM gateway_reset_links').n === 0, 'Alte Pforte: die App hat nichts halb gespeichert');
    ok((await call2('GET', 'gateway/guests')).body.guests.every((g) => !g.reset_until), 'Alte Pforte: kein Link in der Liste');
    ok((await guest2('POST', '/api/auth/login', { name: 'Alt', passwort: OLD_PW })).status === 200, 'Alte Pforte: der bisherige Zugang bleibt unverändert');
    ok((await call2('GET', 'gateway/status')).body.connected === true, 'Alte Pforte: die Verbindung bleibt');
  } finally {
    await app.stop();
    await gateway.stop();
    fs.rmSync(od, { recursive: true, force: true });
  }
}
