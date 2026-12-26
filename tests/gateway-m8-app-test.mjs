// Guest gateway M8, app side against a real gateway: ready for pickup with a note, pickup appointment (workshop proposes, guest accepts; guest proposes, workshop confirms),
// photo of the finished print (from the app to the gateway, visible only to the guest, deleted with the wish) and catalog editor. With counter-checks and the switch off.
import { setFeatures, ok } from './helpers.mjs';
import fs from 'node:fs';
import path from 'node:path';
import { chunk, png } from './gateway-images.mjs';
import { guestInvite, startError, startWithApp, syncRounds } from './gateway-helpers.mjs';
import { localDay } from './local-day.mjs';

const { gateway, app, call, guest, stopServers, appWish, gatewayWish, waitUntil: until } = await startWithApp('lh-gateway-m8app-');
/** Invite a guest and log in. */
const guestAccount = (name) => guestInvite(call, guest, name);
/** Small PNG with a location text block as a data URL. */
const pngUrl = () => `data:image/png;base64,${png(2, 2, { extra: [chunk('tEXt', Buffer.from('GPS\0Standort-geheim'))] }).toString('base64')}`;
const tomorrow = localDay(1);

if (!gateway.running || !app.isReady) ok(false, startError(gateway, app));
else {
  await call('POST', 'auth/setup', { name: 'chef', password: 'admin-password-1234' });
  await call('POST', 'spools', { manufacturer: 'Test', material: 'PLA', color: 'Rot', color_hex: '#ff0000', weight_g: 1000, price: 20 });
  await setFeatures(call, { guest_gateway: true, wishes: true });
  ok(await until(async () => (await call('GET', 'gateway/status')).body.connected === true), 'Pforte verbunden');
  const anna = await guestAccount('Anna');
  const fresh = await guest('POST', '/api/wishes', { title: 'Dose' }, anna.cookie);
  const ref = fresh.data.ref;
  ok(await until(async () => !!(await appWish('Dose'))), 'Der Wunsch kommt in die App');
  const id = (await appWish('Dose')).id;
  await call('POST', `wishes/${id}/plan`);
  await call('PUT', `wishes/${id}`, { status: 'printed' });
  ok(await until(async () => (await gatewayWish(anna.cookie, ref)).state === 'finished'), 'Stand „fertig“ kommt beim Gast an');

  // ---- Feature off: everything rejected, nothing sent out ----
  ok((await call('PUT', `gateway/wish/${id}/pickup`, { ready_for_pickup: true })).status === 404, 'Abholung bei ausgeschalteter Funktion: 404');
  ok((await call('GET', 'gateway/catalog')).status === 404, 'Katalog-Editor bei ausgeschalteter Funktion: 404');
  await syncRounds(call);
  ok((await gatewayWish(anna.cookie, ref)).state === 'finished', 'Gegenprobe: ohne Funktion bleibt es bei „fertig“');
  ok((await gatewayWish(anna.cookie, ref)).appointment_possible === false, 'Ohne Funktion zeigt die Pforte keine Terminkarte (termin_moeglich aus)');
  ok((await guest('POST', `/api/wishes/${ref}/appointment`, { day: tomorrow }, anna.cookie)).status === 404, 'Ohne Funktion: Termin vorschlagen in der Pforte 404');

  // ---- Ready for pickup with a note ----
  await setFeatures(call, { guest_gateway_pickup: true, guest_gateway_catalog: true });
  const a1 = await call('PUT', `gateway/wish/${id}/pickup`, { ready_for_pickup: true, pickup_hint: 'Bitte klingeln' });
  ok(a1.status === 200 && a1.body.ready_for_pickup === true, 'Werkstatt meldet abholbereit mit Hinweis');
  ok(await until(async () => (await gatewayWish(anna.cookie, ref)).state === 'ready_for_pickup'), 'Gast sieht „abholbereit“');
  const d1 = await gatewayWish(anna.cookie, ref);
  ok(d1.pickup_note === 'Bitte klingeln' && /^\d{4}-\d{2}-\d{2}$/.test(d1.ready_day), 'Gast sieht Hinweis und Tag');
  ok((await call('PUT', `gateway/wish/${id}/pickup`, { pickup_hint: 'x'.repeat(300) })).body.pickup_hint.length === 200, 'Zu langer Hinweis wird gekürzt');
  await call('PUT', `gateway/wish/${id}/pickup`, { pickup_hint: 'Bitte klingeln' });
  ok((await call('PUT', `gateway/wish/${id}/pickup`, { appointment: { day: '2020-01-01' } })).status === 400, 'Termin in der Vergangenheit: 400');

  // ---- Photo ----
  ok((await call('PUT', `gateway/wish/${id}/photo`, { photo: 'data:image/svg+xml;base64,PHN2Zy8+' })).status === 400, 'SVG als Foto: 400');
  ok((await call('PUT', `gateway/wish/${id}/photo`, { photo: pngUrl() })).status === 200, 'Werkstatt lädt das Foto hoch');
  ok(await until(async () => (await guest('GET', `/api/wishes/${ref}/photo`, undefined, anna.cookie)).status === 200), 'Foto kommt in der Pforte an');
  const f = await guest('GET', `/api/wishes/${ref}/photo`, undefined, anna.cookie);
  ok(f.head.get('content-type') === 'image/png' && !/GPS|Standort|tEXt/.test(f.bytes.toString('latin1')), 'Foto mit richtigem Typ, ohne Metadaten');
  const bob = await guestAccount('Bob');
  ok((await guest('GET', `/api/wishes/${ref}/photo`, undefined, bob.cookie)).status === 404, 'Gegenprobe: Bob sieht das Foto nicht');
  ok((await gatewayWish(anna.cookie, ref)).photo === true, 'Detail meldet das Foto');
  ok((await call('DELETE', `gateway/wish/${id}/photo`)).status === 200, 'Werkstatt entfernt das Foto');
  ok(await until(async () => (await guest('GET', `/api/wishes/${ref}/photo`, undefined, anna.cookie)).status === 404), 'Foto ist auch in der Pforte weg');

  // ---- Appointment: workshop proposes, guest accepts ----
  ok((await call('PUT', `gateway/wish/${id}/pickup`, { appointment: { day: tomorrow, time: '16:30' } })).status === 200, 'Werkstatt schlägt einen Termin vor');
  ok(await until(async () => (await gatewayWish(anna.cookie, ref)).appointment?.by === 'workshop'), 'Gast sieht den Vorschlag');
  ok((await guest('POST', `/api/wishes/${ref}/accept`, { day: tomorrow, time: '16:30' }, anna.cookie)).status === 200, 'Gast sagt zu');
  ok(await until(async () => (await call('GET', `gateway/wish/${id}/pickup`)).body.appointment?.state === 'confirmed'), 'Die App übernimmt die Zusage');
  ok(await until(async () => (await gatewayWish(anna.cookie, ref)).appointment?.state === 'confirmed'),
    'Gegenprobe: die Pforte zeigt den Termin weiter als bestätigt (kein Überschreiben)');

  // ---- Appointment: guest proposes, workshop confirms ----
  await call('PUT', `gateway/wish/${id}/pickup`, { appointment: null });
  ok(await until(async () => (await gatewayWish(anna.cookie, ref)).appointment === null), 'Termin gelöscht');
  ok((await guest('POST', `/api/wishes/${ref}/appointment`, { day: tomorrow, time: '09:15' }, anna.cookie)).status === 200, 'Gast schlägt einen Termin vor');
  ok(await until(async () => (await call('GET', `gateway/wish/${id}/pickup`)).body.appointment?.by === 'guest'), 'Die App übernimmt den Vorschlag des Gasts');
  ok((await call('PUT', `gateway/wish/${id}/pickup`, { confirm_appointment: true, appointment_seen: { day: tomorrow, time: '09:15' } })).body.appointment.state === 'confirmed',
    'Werkstatt bestätigt');
  ok(await until(async () => (await gatewayWish(anna.cookie, ref)).appointment?.state === 'confirmed'), 'Gast sieht „bestätigt“');
  ok((await call('PUT', `gateway/wish/${id}/pickup`, { confirm_appointment: true, appointment_seen: { day: tomorrow, time: '09:15' } })).status === 409,
    'Zweites Bestätigen ohne Vorschlag: 409');

  // ---- catalog editor ----
  const k1 = await call('GET', 'gateway/catalog');
  ok(k1.status === 200 && k1.body.catalog.version === 1 && k1.body.catalog.questions.length === 6 && k1.body.custom === false, 'Katalog: Vorgabe, Version 1, sechs Fragen');
  const own = { questions: [{ id: 'purpose', text: 'Wofür brauchst du es?', answers: [{ id: 'deko', text: 'Zur Deko', points: { PLA: 5 }, short: 'Deko' },
    { id: 'outside', text: 'Draußen', points: { ASA: 5 }, exclude: ['PLA'], short: 'Draußen' }] }] };
  const k2 = await call('PUT', 'gateway/catalog', { catalog: own });
  ok(k2.status === 200 && k2.body.catalog.version === 2 && k2.body.custom === true, 'Speichern: Version 2');
  ok(await until(async () => (await guest('GET', '/api/wishes/options', undefined, anna.cookie)).data.catalog?.version === 2), 'Die Pforte zeigt den neuen Katalog');
  const opt = await guest('GET', '/api/wishes/options', undefined, anna.cookie);
  ok(opt.data.catalog.questions.length === 1 && !/punkte|ausschluss/.test(JSON.stringify(opt.data.catalog)), 'Gäste sehen die neue Frage, aber keine Punkte');
  const ber = await guest('POST', '/api/wishes/advise', { answers: { purpose: 'outside' } }, anna.cookie);
  const probe = await call('POST', 'gateway/catalog/preview', { answers: { purpose: 'outside' } });
  ok(ber.data.suggestion === probe.body.suggestion && ber.data.rationale === probe.body.rationale, 'App-Vorschau und Pforte rechnen gleich');
  ok((await call('PUT', 'gateway/catalog', { catalog: { questions: [] } })).status === 400, 'Ungültiger Katalog: 400');
  ok((await call('GET', 'gateway/catalog')).body.catalog.version === 2, 'Gegenprobe: nach dem Fehler gilt der Katalog weiter');
  const k3 = await call('DELETE', 'gateway/catalog');
  ok(k3.body.catalog.version === 3 && k3.body.catalog.questions.length === 6, 'Zurücksetzen: Vorgabe mit Version 3');
  ok(await until(async () => (await guest('GET', '/api/wishes/options', undefined, anna.cookie)).data.catalog?.version === 3), 'Die Pforte hat wieder die Vorgabe (Version 3)');

  // ---- Switch pickup off again: the gateway cleans up, everything comes back when switched on ----
  await call('PUT', `gateway/wish/${id}/photo`, { photo: pngUrl() });
  await call('PUT', `gateway/wish/${id}/pickup`, { pickup_hint: 'Bleibt in der App' });
  ok(await until(async () => (await gatewayWish(anna.cookie, ref)).photo === true), 'Foto ist in der Pforte');
  await setFeatures(call, { guest_gateway_pickup: false });
  ok(await until(async () => { const p = await gatewayWish(anna.cookie, ref);
    return p.photo === false && p.pickup_note === null && p.appointment === null && p.state === 'finished'; }),
    'Abholung aus: Hinweis, Termin und Foto sind in der Pforte weg, Stand wieder „fertig“');
  ok((await guest('GET', `/api/wishes/${ref}/photo`, undefined, anna.cookie)).status === 404, 'Abholung aus: Foto-Route 404');
  await setFeatures(call, { guest_gateway_pickup: true });
  ok(await until(async () => { const p = await gatewayWish(anna.cookie, ref);
    return p.photo === true && p.pickup_note === 'Bleibt in der App' && p.state === 'ready_for_pickup'; }),
    'Gegenprobe: wieder an, Hinweis, Foto und „abholbereit“ kommen aus der App zurück');

  // ---- Cleanup with the wish (E9) ----
  await call('PUT', `gateway/wish/${id}/photo`, { photo: pngUrl() });
  const folder = path.join(app.data, 'wish-photos');
  ok(fs.existsSync(path.join(folder, `${id}-done.png`)), 'Foto liegt in der App');
  await call('DELETE', `wishes/${id}`);
  ok(!fs.existsSync(path.join(folder, `${id}-done.png`)), 'Mit dem Wunsch ist das Foto in der App weg');
  ok(await until(async () => (await guest('GET', `/api/wishes/${ref}`, undefined, anna.cookie)).status === 404), 'Auch der Wunsch in der Pforte ist weg (samt Foto)');
}
await stopServers();
