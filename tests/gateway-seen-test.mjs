// A decision counts for what the person saw (audit run 14, p14b-1): the app against a real gateway. The wish, its parts or the pickup appointment change
// between looking and deciding; the decision is refused and nothing is set. Counter-checks: with the current state it works. Also: no withdrawal of a
// finished print, a blocked guest is named on the card, a message to an unreachable gateway says so.
import http from 'node:http';
import { setFeatures, ok, lineRead } from './helpers.mjs';
import { guestInvite, startError, startWithApp } from './gateway-helpers.mjs';
import { localDay } from './local-day.mjs';

const { gateway, app, call, guest, stopServers, appWish, gatewayWish, waitUntil: until } = await startWithApp('lh-gateway-seen-');
const [dayOne, dayTwo] = [localDay(1), localDay(2)];

/** New wish of a guest, as soon as the app has it; returns { ref, id }. */
async function fresh(cookie, title) {
  const made = await guest('POST', '/api/wishes', { title }, cookie);
  await until(async () => !!(await appWish(title)));
  return { ref: made.data.ref, id: (await appWish(title)).id };
}
/** The guest changes the note; waits until the app shows it. */
async function guestEdits(cookie, w, title, note) {
  await guest('PUT', `/api/wishes/${w.ref}`, { title, note }, cookie);
  return until(async () => (await appWish(title)).note === note);
}

if (!gateway.running || !app.isReady) ok(false, startError(gateway, app));
else {
  await call('POST', 'auth/setup', { name: 'chef', password: 'admin-password-1234' });
  await setFeatures(call, { guest_gateway: true, wishes: true, guest_gateway_pickup: true });
  ok(await until(async () => (await call('GET', 'gateway/status')).body.connected === true), 'Pforte verbunden');
  const anna = await guestInvite(call, guest, 'Anna');

  // ---- the wish changed while the card was open ----
  const box = await fresh(anna.cookie, 'Dose');
  ok(await guestEdits(anna.cookie, box, 'Dose', 'erste Fassung'), 'Die Änderung kommt an');
  const seen = await appWish('Dose');
  ok(typeof seen.seen_mark === 'string' && seen.status === 'changed', 'Die Karte trägt eine Marke ihres Stands');
  ok(await guestEdits(anna.cookie, box, 'Dose', 'zweite Fassung'), 'Die zweite Änderung kommt an, der Stand bleibt „Geändert“');
  const old = { from: seen.status, seen_mark: seen.seen_mark };
  const refused = await call('POST', `wishes/${box.id}/plan`, old);
  ok(refused.status === 409 && /inzwischen geändert/.test(refused.body.error), `Annehmen mit altem Stand: 409 (${refused.status})`);
  ok((await call('POST', `wishes/${box.id}/project`, old)).status === 409, 'Als Projekt annehmen mit altem Stand: 409');
  ok((await call('PUT', `wishes/${box.id}`, { ...old, status: 'rejected', reason: 'nein' })).status === 409, 'Ablehnen mit altem Stand: 409');
  ok((await call('PUT', `wishes/${box.id}`, { seen: true, seen_mark: old.seen_mark })).status === 409, '„Gesehen“ mit altem Stand: 409');
  ok((await call('POST', `wishes/${box.id}/question`, { text: 'Welche Farbe?', kind: 'question', seen_mark: old.seen_mark })).status === 409, 'Rückfrage: 409');
  ok((await call('DELETE', `wishes/${box.id}?seen_mark=${old.seen_mark}`)).status === 409, 'Löschen mit altem Stand: 409');
  const now = await appWish('Dose');
  ok(now.status === 'changed' && !now.messages.some((m) => m.text === 'Welche Farbe?'), 'Nichts wurde geändert');
  ok((await call('POST', `wishes/${box.id}/plan`, { from: now.status, seen_mark: now.seen_mark })).status === 200, 'Gegenprobe: mit neuem Stand angenommen');

  // ---- the parts list changed while it was open ----
  const two = { parts: [{ qty: 1, material: 'PLA' }, { qty: 1, material: 'PETG' }] };
  const before = (await appWish('Dose')).parts_mark;
  ok((await call('POST', `wishes/${box.id}/parts`, { ...two, parts_mark: before })).status === 200, 'Teile ändern mit aktuellem Stand');
  const rows = (await appWish('Dose')).parts;
  ok((await call('POST', `wishes/${box.id}/parts`, { mark: rows[0].id, parts_mark: before })).status === 409, 'Häkchen aus alter Liste: 409');
  ok((await call('POST', `wishes/${box.id}/parts`, { ...two, parts_mark: before })).status === 409, 'Teile aus altem Fenster speichern: 409');
  ok((await call('POST', `wishes/${box.id}/parts`, { mark: rows[0].id, parts_mark: (await appWish('Dose')).parts_mark })).status === 200, 'Gegenprobe: aktuell geht');

  // ---- appointment: the workshop proposes anew while the guest page is open ----
  await call('PUT', `wishes/${box.id}`, { status: 'printed' });
  ok(await until(async () => (await gatewayWish(anna.cookie, box.ref)).state === 'finished'), 'Gast sieht „fertig“');
  const late = await guest('POST', `/api/wishes/${box.ref}/withdraw`, {}, anna.cookie);
  ok(late.status === 409 && /schon fertig/.test(late.data.error), 'Zurückziehen aus alter Seite nach dem Druck: 409');
  await call('PUT', `gateway/wish/${box.id}/pickup`, { appointment: { day: dayOne } });
  await call('PUT', `gateway/wish/${box.id}/pickup`, { appointment: { day: dayTwo } });
  ok(await until(async () => (await gatewayWish(anna.cookie, box.ref)).appointment?.day === dayTwo), 'Neuer Vorschlag ist beim Gast');
  const stale = await guest('POST', `/api/wishes/${box.ref}/accept`, { day: dayOne, time: null }, anna.cookie);
  ok(stale.status === 409 && /anderen Termin/.test(stale.data.error), `Zusage zum alten Vorschlag: 409 (${stale.status})`);
  const blind = await guest('POST', `/api/wishes/${box.ref}/accept`, {}, anna.cookie);
  ok(blind.status === 409 && /Lade sie neu/.test(blind.data.error), 'Zusage ohne Angabe (alte Seite): 409 mit Weg');
  ok((await gatewayWish(anna.cookie, box.ref)).appointment.state === 'proposed', 'Nichts festgelegt');
  ok((await guest('POST', `/api/wishes/${box.ref}/accept`, { day: dayTwo, time: null }, anna.cookie)).status === 200, 'Gegenprobe: zum neuen Vorschlag');

  // ---- appointment: the guest proposes anew while the card is open ----
  await call('PUT', `gateway/wish/${box.id}/pickup`, { appointment: null });
  ok(await until(async () => (await gatewayWish(anna.cookie, box.ref)).appointment === null), 'Termin gelöscht');
  await guest('POST', `/api/wishes/${box.ref}/appointment`, { day: dayOne, time: '09:15' }, anna.cookie);
  ok(await until(async () => (await call('GET', `gateway/wish/${box.id}/pickup`)).body.appointment?.day === dayOne), 'Erster Vorschlag in der App');
  const card = { day: dayOne, time: '09:15', state: 'proposed' };
  await guest('POST', `/api/wishes/${box.ref}/appointment`, { day: dayTwo, time: '18:00' }, anna.cookie);
  ok(await until(async () => (await call('GET', `gateway/wish/${box.id}/pickup`)).body.appointment?.day === dayTwo), 'Zweiter Vorschlag in der App');
  const wrong = await call('PUT', `gateway/wish/${box.id}/pickup`, { confirm_appointment: true, appointment_seen: card, pickup_hint: 'nicht speichern' });
  ok(wrong.status === 409 && /anderen Termin vorgeschlagen/.test(wrong.body.error), `Bestätigen des alten Vorschlags: 409 (${wrong.status})`);
  ok((await call('PUT', `gateway/wish/${box.id}/pickup`, { appointment: null, appointment_seen: card })).status === 409, 'Löschen mit altem Stand: 409');
  ok((await call('PUT', `gateway/wish/${box.id}/pickup`, { confirm_appointment: true })).status === 409, 'Bestätigen ohne Angabe (alte Seite): 409');
  const kept = (await call('GET', `gateway/wish/${box.id}/pickup`)).body;
  ok(kept.appointment.state === 'proposed' && kept.pickup_hint === null, 'Nichts festgelegt, nichts gespeichert');
  const good = await call('PUT', `gateway/wish/${box.id}/pickup`, { confirm_appointment: true, appointment_seen: { ...card, day: dayTwo, time: '18:00' } });
  ok(good.status === 200 && good.body.appointment.state === 'confirmed', 'Gegenprobe: der angezeigte Vorschlag wird bestätigt');

  // ---- a self-deletion is reported without names; what was printed or accepted stays or goes as the handbook says ----
  const got = [];
  const receiver = http.createServer((q, res) => { let body = ''; q.on('data', (d) => { body += d; }); q.on('end', () => { got.push(JSON.parse(body)); res.end(); }); });
  await new Promise((r) => receiver.listen(0, '127.0.0.1', r));
  await setFeatures(call, { api_keys: true });
  const address = receiver.address();
  const port = typeof address === 'object' && address ? address.port : 0;
  ok((await call('POST', 'interface/hooks', { name: 'Meldung', url: `http://127.0.0.1:${port}/`, events: ['guest_deleted'] })).status === 201, 'Empfänger angelegt');
  const carl = await guestInvite(call, guest, 'Carlotta');
  const lamp = await fresh(carl.cookie, 'Lampenschirm');
  const card1 = await appWish('Lampenschirm');
  ok((await call('POST', `wishes/${lamp.id}/project`, { from: card1.status, seen_mark: card1.seen_mark })).status === 201, 'Als Projekt angenommen');
  const project = (await appWish('Lampenschirm')).project_id;
  ok((await guest('POST', '/api/auth/delete-account', { password: 'Lila-Pinguin-Tanzt-77!' }, carl.cookie)).status === 200, 'Gast löscht das Konto selbst');
  ok(await until(async () => got.length > 0), 'Die Werkstatt bekommt eine Meldung');
  const message = got[0] || {};
  ok(message.event === 'guest_deleted' && /1 angenommener Wunsch weggefallen/.test(message.text), `Zahl der angenommenen Wünsche (${message.text})`);
  ok(!/Carlotta|Lampenschirm/.test(JSON.stringify(message)), 'Ohne Namen und ohne Wunschinhalt');
  ok(lineRead(app.data, 'SELECT name FROM projects WHERE id = ?', project).name === 'Projekt aus gelöschtem Wunsch', 'Projekt bleibt, neutral benannt');
  ok(lineRead(app.data, 'SELECT COUNT(*) AS n FROM planned_prints WHERE wish_id = ?', lamp.id).n === 0, 'Nicht gedruckter Auftrag ist weg');
  receiver.close();

  // ---- a blocked guest is named on the card; a message to an unreachable gateway says so ----
  const bob = await guestInvite(call, guest, 'Bob');
  const vase = await fresh(bob.cookie, 'Vase');
  ok((await appWish('Vase')).guest_access === null, 'Gegenprobe: freier Gast ohne Hinweis');
  await call('PUT', `gateway/guests/${bob.id}`, { action: 'block' });
  ok((await appWish('Vase')).guest_access === 'blocked', 'Die Wunschkarte kennt die Sperre');
  const online = await call('POST', `wishes/${box.id}/question`, { text: 'Bis bald', kind: 'info' });
  ok(online.body.gateway_connected === true, 'Mit Pforte: wird gleich zugestellt');
  await gateway.stop();
  ok(await until(async () => (await call('GET', 'gateway/status')).body.connected === false), 'Pforte nicht erreichbar');
  const offline = await call('POST', `wishes/${box.id}/question`, { text: 'Noch da?', kind: 'info' });
  ok(offline.status === 200 && offline.body.gateway_connected === false, 'Ohne Pforte: die Antwort sagt, dass später zugestellt wird');
}
await stopServers();
