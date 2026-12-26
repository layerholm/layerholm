// M9: guests exist only through the gateway. In the app the guest role cannot be created or assigned, a shadow account
// of a gateway guest never logs in to the app, and the old guest paths of the app no longer exist. Counter-checks: the other roles
// keep working; the guests page explains the installation paths without a gateway. Run: node tests/guest-only-gateway-test.mjs
import crypto from 'node:crypto';
import fs from 'node:fs';
import { ok, startServer, client, setFeatures, guestCreate } from './helpers.mjs';

const s = await startServer();
const call = client(s.H);
const PW = crypto.randomBytes(9).toString('hex');
try {
  await call('POST', 'auth/setup', { name: 'chef', password: PW });
  await setFeatures(call, { wishes: true });
  // ---- user management: admin only, staff (workshop), view ----
  const fresh = await call('POST', 'users', { name: 'gerda', password: PW, role: 'guest' });
  ok(fresh.status === 400, `Rolle „gast“ anlegen: abgelehnt (${fresh.status})`);
  ok(!(await call('GET', 'users')).body.users.some((u) => u.name === 'gerda'), 'kein Konto „gerda“ entstanden');
  for (const spool of ['view', 'workshop']) ok((await call('POST', 'users', { name: `u-${spool}`, password: PW, role: spool })).status === 201,
    `Gegenprobe: Rolle „${spool}“ lässt sich anlegen`);
  const view = (await call('GET', 'users')).body.users.find((u) => u.name === 'u-view');
  ok((await call('PUT', `users/${view.id}`, { role: 'guest' })).status === 400, 'Rolle „gast“ vergeben: abgelehnt');
  ok((await call('GET', 'users')).body.users.find((u) => u.id === view.id).role === 'view', 'Rolle blieb „ansicht“');

  // ---- Shadow account of a gateway guest: invisible and without access ----
  const guest = guestCreate(s.data, 'anna', [{ title: 'Vase' }]);
  ok(!(await call('GET', 'users')).body.users.some((u) => u.name === 'anna'), 'Schattenkonto steht nicht in der Benutzerliste');
  ok((await call('PUT', `users/${guest.userId}`, { role: 'workshop' })).status === 404, 'Schattenkonto lässt sich nicht über die Benutzerverwaltung ändern (404)');
  ok((await call('DELETE', `users/${guest.userId}`)).status === 404, 'und nicht löschen (404)');
  ok((await call('POST', 'auth/login', { name: 'anna', password: 'x' }, 'g')).status === 401, 'Anmeldung in der App mit dem Schattenkonto: 401');

  // ---- Guests page without a gateway explains the installation paths ----
  const js = fs.readFileSync(new URL('../layerholm/public/gateway-guests.js', import.meta.url), 'utf8');
  // source guard: texts. The page without a gateway has to name every way of installing it
  ok(['install.sh', 'GATEWAY_ENABLED'].every((w) => js.includes(w)) && /Windows/.test(js) && /Add-on/i.test(js), 'Gäste-Seite nennt Linux, Windows, Docker und Add-on');
  // source guard: texts. The same page has to say that the gateway may also run internally only
  ok(/intern/.test(js), 'Gäste-Seite sagt, dass die Pforte auch nur intern laufen darf');
} catch (err) {
  ok(false, `Abbruch: ${err.stack}`);
} finally {
  s.stop();
}
