// Gateway M8 as a real process (with --permission): ready for pickup with a note, pickup appointment of the guest, photo of the finished print (signed by the app, owner only,
// without metadata, correct type) and catalog of the workshop (command katalog_setzen). 127.0.0.1 only with free ports, no foreign services.
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { ok } from './helpers.mjs';
import { chunk, jpeg, png } from './gateway-images.mjs';
import { appRequest, guestRequest, accountPerCommand, sendCommand, startWithKey, sync } from './gateway-helpers.mjs';
import { localDay } from './local-day.mjs';

const { data: data, GATEWAY_KEY: KEY, s } = await startWithKey('lh-gateway-m8-');
let counter = 0;

const guest = guestRequest(s.G);
/** Command of the app (signed). */
const command = (kind, fields = {}) => sendCommand(s.I, KEY, ++counter, kind, fields);
/** Signed request of the app; answer as { status, data, text }. */
const app = appRequest(s.I, KEY);
/** Signed request of the app with a raw body (photo). */
const appRaw = async (method, route, body) => {
  const r = await sync(s.I, KEY, route, { httpMethod: method, payload: body });
  return { status: r.status, data: JSON.parse(r.text || '{}') };
};
/** Create an account via an invitation; returns the cookie. */
const account = (name, ext) => accountPerCommand(guest, command, name, ext);
const textBlock = chunk('tEXt', Buffer.from('GPS\0Standort-geheim'));
/** PNG that contains location data. */
const png2 = () => png(2, 2, { extra: [textBlock] });

if (!s.running) ok(false, `Pforte startet nicht: ${s.log()}`);
else {
  const page = await (await fetch(`${s.G}/guest`)).text();
  const js = await fetch(`${s.G}/guest-pickup.js`);
  const jsText = await js.text();
  ok(page.includes('src="/guest-pickup.js"'), 'Seite /guest lädt guest-pickup.js');
  ok(js.status === 200 && /javascript/.test(js.headers.get('content-type')) &&
    !/innerHTML|eval\(|style="/.test(jsText), 'guest-pickup.js: 200, kein innerHTML, kein eval, kein Inline-Stil');

  const tomorrow = localDay(1);
  const A = await account('Anna', 301);
  const B = await account('Bert', 302);
  const fresh = await guest('POST', '/api/wishes', { title: 'Dose' }, A);
  const ref = fresh.data.ref;
  ok(fresh.status === 200 && /^[a-z2-7]{12}$/.test(ref), 'Wunsch angelegt');
  const before = (await guest('GET', `/api/wishes/${ref}`, undefined, A)).data;
  ok(before.photo === false && before.appointment === null && before.appointment_possible === false && before.ready_day === null,
    'Neuer Wunsch: kein Foto, kein Termin, kein Termin möglich');

  // ---- without a report from the app the features are off ----
  ok((await app('POST', '/sync/state', { ref, state: 'finished' })).status === 200, 'App setzt „fertig“');
  const out = (await guest('GET', `/api/wishes/${ref}`, undefined, A)).data;
  ok(out.appointment_possible === false && out.photo === false && out.appointment === null, 'Ohne Meldung der App: kein Termin möglich, kein Foto');
  ok((await guest('POST', `/api/wishes/${ref}/appointment`, { day: tomorrow }, A)).status === 404, 'Ohne Meldung der App: Termin vorschlagen 404');
  ok((await guest('GET', `/api/wishes/${ref}/photo`, undefined, A)).status === 404, 'Ohne Meldung der App: Foto 404');
  ok((await command('features_set', { pickup: 'yes', catalog: true })).status === 400, 'funktionen_setzen mit falschem Typ: 400');
  ok((await command('features_set', { pickup: true, catalog: true })).status === 200, 'App meldet: Abholung und Katalog an');

  // ---- Ready for pickup with a note ----
  const hintAnswer = await app('POST', '/sync/state', { ref, state: 'ready_for_pickup', pickup_hint: 'Bitte nach 17 Uhr klingeln' });
  ok(hintAnswer.status === 200, 'App setzt „abholbereit“ mit Hinweis');
  const d1 = await guest('GET', `/api/wishes/${ref}`, undefined, A);
  ok(d1.data.state === 'ready_for_pickup' && d1.data.pickup_note === 'Bitte nach 17 Uhr klingeln' && /^\d{4}-\d{2}-\d{2}$/.test(d1.data.ready_day),
    'Gast sieht abholbereit, Hinweis und den Tag');
  ok(!/ready_at|appointment_by_app|account_id|"rev"|app_rev/.test(d1.text), 'Keine Uhrzeit des Zeitpunkts und keine Interna in der Gast-Sicht');
  ok((await app('POST', '/sync/state', { ref, pickup_hint: 'x'.repeat(201) })).status === 400, 'Hinweis über 200 Zeichen: 400');
  const badDate = { ref, appointment_day: '2026-02-30', appointment_by: 'workshop', appointment_state: 'proposed' };
  ok((await app('POST', '/sync/state', badDate)).status === 400, 'Ungültiges Datum: 400');

  // ---- Photo ----
  ok((await fetch(`${s.I}/sync/photo?ref=${ref}`, { method: 'PUT', body: png2() })).status === 401, 'Foto ohne Signatur: 401');
  ok((await fetch(`${s.G}/sync/photo?ref=${ref}`, { method: 'PUT', body: png2() })).status === 404, 'Gäste-Port kennt /sync/photo nicht');
  ok((await appRaw('PUT', `/sync/photo?ref=${ref}`, Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"/>'.padEnd(40)))).status === 400, 'SVG wird abgelehnt: 400');
  ok((await appRaw('PUT', '/sync/photo?ref=aaaaaaaaaaaa', png2())).status === 404, 'Foto zu unbekanntem Wunsch: 404');
  ok((await appRaw('PUT', `/sync/photo?ref=${ref}`, png2())).status === 200, 'Foto (PNG) gespeichert');
  const f1 = await guest('GET', `/api/wishes/${ref}/photo`, undefined, A);
  ok(f1.status === 200 && f1.head.get('content-type') === 'image/png' && f1.head.get('x-content-type-options') === 'nosniff',
    'Besitzer bekommt das Foto mit richtigem Typ und nosniff');
  ok(/no-store/.test(f1.head.get('cache-control') || '') && /sandbox/.test(f1.head.get('content-security-policy') || ''), 'Kein Zwischenspeicher, Sandbox-Richtlinie');
  ok(!/GPS|Standort|tEXt/.test(f1.bytes.toString('latin1')), 'Metadaten sind aus dem Foto entfernt');
  ok((await guest('GET', `/api/wishes/${ref}/photo`, undefined, B)).status === 404, 'Fremder Gast: 404');
  ok((await guest('GET', `/api/wishes/${ref}/photo`)).status === 401, 'Ohne Anmeldung: 401');
  ok((await guest('GET', `/api/wishes/${ref}`, undefined, A)).data.photo === true, 'Detail meldet das Foto');
  ok((await appRaw('PUT', `/sync/photo?ref=${ref}`, jpeg())).status === 200, 'Foto (JPEG) ersetzt das PNG');
  const f2 = await guest('GET', `/api/wishes/${ref}/photo`, undefined, A);
  ok(f2.head.get('content-type') === 'image/jpeg' && !/Exif|GPS|Standort/.test(f2.bytes.toString('latin1')), 'JPEG kommt ohne EXIF zurück');
  ok((await appRaw('DELETE', `/sync/photo?ref=${ref}`)).data.deleted === 1 && (await guest('GET', `/api/wishes/${ref}/photo`, undefined, A)).status === 404,
    'Foto gelöscht: 404');

  // ---- appointment ----
  const suggestion = await guest('POST', `/api/wishes/${ref}/appointment`, { day: tomorrow, time: '16:30' }, A);
  ok(suggestion.status === 200, 'Gast schlägt einen Termin vor');
  ok((await guest('POST', `/api/wishes/${ref}/appointment`, { day: tomorrow, time: '16:30' }, A)).status === 200, 'Der gleiche Vorschlag noch einmal: 200');
  const proposed = JSON.parse((await sync(s.I, KEY, '/sync/events')).text).events.filter((e) => e.kind === 'appointment_guest' && e.wish_ref === ref);
  ok(proposed.length === 2 && (await app('GET', `/sync/wish?ref=${ref}`)).data.wish.appointment_time === '16:30',
    'Es bleibt ein Termin, derselbe'); // the page locks the button against a double tap
  ok((await guest('POST', `/api/wishes/${ref}/appointment`, { day: tomorrow }, B)).status === 404, 'Fremder Gast kann keinen Termin vorschlagen: 404');
  ok((await guest('POST', `/api/wishes/${ref}/appointment`, { day: '1999-01-01' }, A)).status === 400, 'Termin in der Vergangenheit: 400');
  const w1 = (await app('GET', `/sync/wish?ref=${ref}`)).data.wish;
  ok(w1.appointment_day === tomorrow && w1.appointment_time === '16:30' && w1.appointment_by === 'guest' && w1.appointment_state === 'proposed',
    'App sieht den Terminvorschlag des Gasts');
  ok(w1.rev > w1.app_rev, 'Änderung des Gasts ist über rev und app_rev erkennbar');
  const events = JSON.parse((await sync(s.I, KEY, '/sync/events')).text).events;
  ok(events.some((e) => e.kind === 'appointment_guest' && e.wish_ref === ref), 'Ereignis termin_gast liegt für die App bereit');
  ok((await guest('POST', `/api/wishes/${ref}/accept`, {}, A)).status === 409, 'Zusage zum eigenen Vorschlag: 409');
  ok((await app('POST', '/sync/state', { ref, expected_rev: w1.rev, appointment_state: 'confirmed', appointment_day: tomorrow, appointment_time: '16:30',
    appointment_by: 'guest' })).status === 200, 'App bestätigt den Termin');
  const d2 = (await guest('GET', `/api/wishes/${ref}`, undefined, A)).data;
  ok(d2.appointment.state === 'confirmed' && d2.appointment_possible === false, 'Gast sieht den bestätigten Termin, kein neuer Vorschlag möglich');
  ok((await guest('POST', `/api/wishes/${ref}/appointment`, { day: tomorrow }, A)).status === 409, 'Bestätigter Termin: Gast kann ihn nicht ändern (409)');
  ok((await app('POST', '/sync/state', { ref, expected_rev: 1, pickup_hint: 'alt' })).status === 409, 'App mit alter Revision: 409 (Wettlauf wird nicht überschrieben)');

  // ---- catalog ----
  const catalog = { version: 7, questions: [{ id: 'purpose', text: 'Wofür brauchst du es?', answers: [{ id: 'decor', text: 'Zur Deko', points: { PLA: 5 }, short: 'Deko' },
    { id: 'outside', text: 'Draußen', points: { ASA: 5 }, exclusions: ['PLA'], short: 'Draußen' }] }] };
  ok((await command('catalog_set', { catalog: catalog })).status === 200, 'Befehl katalog_setzen');
  const opt = await guest('GET', '/api/wishes/options', undefined, A);
  ok(opt.data.catalog.version === 7 && opt.data.catalog.questions.length === 1 && opt.data.catalog.questions[0].text === 'Wofür brauchst du es?',
    'Gäste sehen den neuen Katalog');
  ok(!/points|exclusions|follow_up|"PLA"/.test(JSON.stringify(opt.data.catalog)), 'Punkte, Ausschlüsse und Rückfragen gehen nicht nach außen');
  const ber = await guest('POST', '/api/wishes/advise', { answers: { purpose: 'outside' } }, A);
  ok(ber.status === 200 && ber.data.catalog_version === 7, 'Beratung rechnet mit dem neuen Katalog und nennt die Version');
  const wishNew = await guest('POST', '/api/wishes', { title: 'Schild', answers: { purpose: 'decor' } }, A);
  const rn = (await app('GET', `/sync/wish?ref=${wishNew.data.ref}`)).data.wish;
  ok(rn.catalog_version === 7, 'Die Version des Katalogs steht im Wunsch');
  ok((await command('catalog_set', { catalog: { version: 8, questions: [] } })).status === 400, 'Ungültiger Katalog: 400');
  ok((await command('catalog_set', { catalog: { ...catalog, version: 8, extra: 1 } })).status === 400, 'Unbekanntes Feld im Katalog: 400');
  ok((await guest('GET', '/api/wishes/options', undefined, A)).data.catalog.version === 7, 'Nach dem Fehler gilt der alte Katalog weiter');
  ok((await guest('POST', '/api/wishes/advise', { answers: { place: 'indoors' } }, A)).status === 400, 'Frage des alten Katalogs gibt es nicht mehr: 400');

  // ---- Cleanup with the wish (E9) ----
  await appRaw('PUT', `/sync/photo?ref=${ref}`, png2());
  const db = new DatabaseSync(path.join(data, 'gateway.db'));
  ok(Number(db.prepare('SELECT COUNT(*) AS n FROM wish_photos').get().n) === 1, 'Foto liegt in der Datenbank');
  ok((await command('wish_delete', { ref })).data.result.deleted === 1, 'Wunsch gelöscht');
  ok(Number(db.prepare('SELECT COUNT(*) AS n FROM wish_photos').get().n) === 0, 'Mit dem Wunsch ist das Foto weg');
  db.close();
  ok(!/Zeitüberschreitung|Trace|node:/.test(s.log()), 'Kein Absturz und keine Einzelheiten im Protokoll');
}
await s.stop();
