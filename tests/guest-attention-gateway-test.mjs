// What the guest does reaches the workshop (audit run 16, p16e M2-M4, low 5): app against a real gateway. A proposed pickup date and a withdrawal are
// counted until someone has seen or decided them, queue, project and board say that the guest withdrew, saving a wish without a change reports nothing,
// and a used invitation link is not named as usable.
import { client, setFeatures, ok } from './helpers.mjs';
import { guestInvite, startError, startWithApp, syncRounds } from './gateway-helpers.mjs';
import { localDay } from './local-day.mjs';

const { gateway, app, call, guest, stopServers, appWish, gatewayWish, waitUntil: until } = await startWithApp('lh-guest-attention-');

/** The number in the menu. */
const count = async () => (await call('GET', 'wishes/count')).body.open;
/** New wish of a guest, as soon as the app has it; returns { ref, id }. */
async function fresh(cookie, title) {
  const made = await guest('POST', '/api/wishes', { title }, cookie);
  await until(async () => !!(await appWish(title)));
  return { ref: made.data.ref, id: (await appWish(title)).id };
}

if (!gateway.running || !app.isReady) ok(false, startError(gateway, app));
else {
  await call('POST', 'auth/setup', { name: 'chef', password: 'admin-password-1234' });
  await setFeatures(call, { guest_gateway: true, wishes: true, guest_gateway_pickup: true, projects: true });
  ok(await until(async () => (await call('GET', 'gateway/status')).body.connected === true), 'Pforte verbunden');
  const anna = await guestInvite(call, guest, 'Anna');

  const data = (await guest('GET', '/api/auth/data-access', undefined, anna.cookie)).data;
  ok(data.gateway.invitations[0].active === false, `benutzter Einladungslink gilt nicht als nutzbar (${data.gateway.invitations[0].active})`);

  // ---- saved without a change ----
  const box = await fresh(anna.cookie, 'Dose');
  await guest('PUT', `/api/wishes/${box.ref}`, { title: 'Dose', note: 'innen 40 mm' }, anna.cookie);
  ok(await until(async () => (await appWish('Dose')).status === 'changed'), 'eine echte Änderung kommt an');
  await call('PUT', `wishes/${box.id}`, { seen: true, seen_mark: (await appWish('Dose')).seen_mark });
  const same = await guest('PUT', `/api/wishes/${box.ref}`, { title: 'Dose', note: 'innen 40 mm' }, anna.cookie);
  ok(same.status === 200, 'Speichern ohne Änderung wird angenommen');
  await syncRounds(call);
  ok((await appWish('Dose')).seen === 1 && (await count()) === 0, 'ohne Änderung keine neue Meldung');

  // ---- withdrawal of accepted wishes ----
  const hook = await fresh(anna.cookie, 'Haken'), lamp = await fresh(anna.cookie, 'Lampenschirm');
  await call('POST', `wishes/${hook.id}/plan`, {});
  await call('POST', `wishes/${lamp.id}/project`, {});
  ok(await until(async () => (await gatewayWish(anna.cookie, lamp.ref)).state === 'accepted'), 'accepted at the guest');
  ok((await count()) === 0, 'angenommene Wünsche zählen nicht');
  for (const w of [hook, lamp]) await guest('POST', `/api/wishes/${w.ref}/withdraw`, {}, anna.cookie);
  ok(await until(async () => (await count()) === 2), `zurückgezogene zählen (${await count()})`);
  const entry = (await call('GET', 'queue/fit')).body.find((i) => i.wish?.id === hook.id);
  ok(entry?.wish.withdrawn === true, 'Eintrag in der Warteschlange sagt es, er bleibt');
  const project = (await appWish('Lampenschirm')).project_id;
  ok((await call('GET', `projectsummary?id=${project}`)).body[0].wish_withdrawn === true, 'Projekt sagt es');
  ok((await call('GET', 'projectsummary?limit=20')).body.items.find((p) => p.id === project)?.wish_withdrawn === true, 'Zeile der Projektliste sagt es');
  ok((await call('GET', 'sales/board')).body.projects.find((p) => p.id === project)?.wish_withdrawn === true, 'Karte der Tafel sagt es');

  // ---- the card was opened: seen and read, queue and project keep saying it ----
  for (const title of ['Haken', 'Lampenschirm']) {
    const w = await appWish(title);
    ok((await call('PUT', `wishes/${w.id}`, { seen: true })).status === 200, `${title}: gesehen`);
    await call('PUT', `wishes/${w.id}`, { read_until: Math.max(0, ...w.messages.map((m) => m.id)) });
  }
  ok((await count()) === 0, `nach dem Öffnen nicht mehr gezählt (${await count()})`);
  ok((await call('GET', `projectsummary?id=${project}`)).body[0].wish_withdrawn === true, 'das Projekt sagt es weiter');

  // ---- proposed pickup date ----
  const clip = await fresh(anna.cookie, 'Klammer');
  await call('PUT', `wishes/${clip.id}`, { status: 'printed' });
  ok(await until(async () => (await gatewayWish(anna.cookie, clip.ref)).state === 'finished'), 'Gast sieht „fertig“');
  ok((await count()) === 0, 'gedruckt ohne Vorschlag zählt nicht');
  await guest('POST', `/api/wishes/${clip.ref}/appointment`, { day: localDay(1), time: '10:00' }, anna.cookie);
  ok(await until(async () => (await count()) === 1), 'Terminvorschlag zählt');
  /** What waits for one account: the number of the menu and of "Auf einen Blick". */
  const waiting = async (user) => [(await user('GET', 'wishes/count')).body.open, (await user('GET', 'glance')).body.tiles.wishes.waiting];
  ok(JSON.stringify(await waiting(call)) === '[1,1]', `Admin: der Vorschlag zählt in Menü und Kachel (${await waiting(call)})`);
  for (const userRole of ['workshop', 'view']) {
    const account = { name: `konto-${userRole}`, password: 'Lila-Pinguin-Tanzt-77!' };
    await call('POST', 'users', { ...account, role: userRole });
    const user = client(app.H);
    await user('POST', 'auth/login', account);
    ok(JSON.stringify(await waiting(user)) === '[0,0]', `${userRole}: keine Zahl für den Vorschlag, den nur ein Admin bestätigt (${await waiting(user)})`);
  }
  const shown = { day: localDay(1), time: '10:00', state: 'proposed' };
  ok((await call('PUT', `gateway/wish/${clip.id}/pickup`, { confirm_appointment: true, appointment_seen: shown })).status === 200, 'die Werkstatt sagt zu');
  ok(await until(async () => (await count()) === 0), 'nach der Zusage nicht mehr');
}
await stopServers();
