// Guest gateway M3 as a real process (with --permission): wishes, messages, state, question catalog, sync, commands of the app, ownership check, protection against foreign pages,
// quantity limit, background poll without keeping the session alive, pages and scripts of the guests. 127.0.0.1 only with free ports, no foreign services.
import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { ok, tempDir } from './helpers.mjs';
import { GATEWAY_VERSION, PROTOCOL_LATEST } from '../layerholm/gateway/lib/protocol.js';
import { accountPerCommand, run, sendCommand, start, sync } from './gateway-helpers.mjs';

const data = tempDir('lh-gateway-m3-');
run(data, {}, '--create-key');
const KEY = Buffer.from(JSON.parse(fs.readFileSync(path.join(data, 'sync-key.json'), 'utf8')).key, 'hex');
const s = await start(data);
let counter = 0;

/** Request to the guest port; cookie and extra headers optional. */
async function guest(method, route, body, cookie = '', head = {}) {
  const h = { ...(body !== undefined ? { 'Content-Type': 'application/json' } : {}), ...(cookie ? { Cookie: cookie } : {}), 'X-Guest-Dialect': 'en2', ...head };
  const r = await fetch(`${s.G}${route}`, { method, headers: h, body: body !== undefined ? JSON.stringify(body) : undefined });
  const text = await r.text();
  const set = r.headers.get('set-cookie') || '';
  let parsed = {};
  try { parsed = JSON.parse(text); } catch { parsed = {}; }
  return { status: r.status, text, data: parsed, cookie: /gateway_session=([a-f0-9]{64})/.exec(set)?.[0] || '', head: r.headers };
}

/** Command of the app (signed) to the internal port. */
function command(kind, fields = {}) {
  return sendCommand(s.I, KEY, ++counter, kind, fields);
}

/** Signed request of the app; answer as { status, data }. */
async function app(method, route, body) {
  const r = await sync(s.I, KEY, route, { httpMethod: method, payload: body === undefined ? undefined : JSON.stringify(body) });
  let parsed = {};
  try { parsed = JSON.parse(r.text); } catch { parsed = {}; }
  return { status: r.status, data: parsed, text: r.text };
}

/** Create an account via an invitation; returns the cookie. */
function account(name, ext) {
  return accountPerCommand(guest, command, name, ext);
}

if (!s.running) ok(false, `Pforte startet nicht: ${s.log()}`);
else {
  // ---- Pages and scripts ----
  const page = await fetch(`${s.G}/guest`);
  const html = await page.text();
  ok(page.status === 200 && ['/guest-new.js', '/guest-wishes.js', '/guest.js'].every((j) => html.includes(`src="${j}"`)), 'Seite /guest lädt die Skripte');
  const csp = page.headers.get('content-security-policy') || '';
  const expectedCsp = "default-src 'none'; script-src 'self'; style-src 'self'; img-src 'self' data:; connect-src 'self'; form-action 'self'; base-uri 'none'; "
    + "frame-ancestors 'none'";
  ok(csp === expectedCsp, 'CSP unverändert (nur eigene Skripte und Stile)');
  for (const j of ['guest.js', 'guest-new.js', 'guest-wishes.js']) {
    const r = await fetch(`${s.G}/${j}`);
    const t = await r.text();
    const sauber = r.status === 200 && /javascript/.test(r.headers.get('content-type')) && !/innerHTML|eval\(|style="/.test(t);
    ok(sauber, `Skript ${j}: 200, kein innerHTML, kein eval, kein Inline-Stil`);
  }
  ok(!/nächsten Ausbaustufe/.test(await (await fetch(`${s.G}/guest.js`)).text()), 'Der Satz „folgt in der nächsten Ausbaustufe“ ist weg');

  // ---- without login ----
  for (const [m, p] of [['GET', '/api/wishes'], ['GET', '/api/wishes/options'], ['POST', '/api/wishes/advise'], ['POST', '/api/wishes'], ['GET', '/api/wishes/aaaaaaaaaaaa']]) {
    ok((await guest(m, p, m === 'POST' ? {} : undefined)).status === 401, `${m} ${p} ohne Anmeldung: 401`);
  }
  ok((await app('GET', '/sync/reconcile')).status === 200, 'Sync-Abgleich am internen Port (signiert)');
  ok((await fetch(`${s.G}/sync/reconcile`)).status === 404 && (await fetch(`${s.G}/sync/state`, { method: 'POST' })).status === 404, 'Gäste-Port kennt kein /sync/*');
  ok((await fetch(`${s.I}/api/wishes`)).status === 404, 'Interner Port kennt kein /api/wishes');

  // ---- offer, options, advice ----
  const A = await account('Anna', 201);
  const B = await account('Bert', 202);
  const an = await command('offer_set', { materials: ['PLA', 'PETG', 'ASA'], colors: [{ name: 'Rot', hex: '#ff0000' }, { name: 'Natur', hex: null }] });
  ok(an.status === 200 && an.data.result.materials === 3, 'Befehl angebot_setzen');
  ok((await command('offer_set', { materials: 'PLA', colors: [] })).status === 400, 'Schlechtes Angebot: 400');
  const opt = await guest('GET', '/api/wishes/options', undefined, A);
  const optOk = opt.status === 200 && opt.data.materials.length === 3 && opt.data.colors.length === 2 && opt.data.catalog.questions.length === 6;
  ok(optOk, 'Optionen: Materialien, Farben, sechs Fragen');
  ok(!/punkte|ausschluss|rueckfrage/.test(opt.text), 'Optionen: Punkte und Ausschlüsse des Katalogs gehen nicht nach außen');
  ok(opt.data.limits.title === 120 && opt.data.limits.colors === 4 && opt.data.limits.quantity === 99, 'Optionen: Grenzen');
  const base = { place: 'outdoor', heat: 'sun', load: 'bears', chemistry: 'no', look: 'any' };
  const ber = await guest('POST', '/api/wishes/advise', { answers: { ...base, food: 'no' } }, A);
  const advise = ber.status === 200 && ber.data.suggestion === 'ASA' && ber.data.query === false && ber.data.catalog_version === 1;
  ok(advise && /ASA/.test(ber.data.rationale), 'Beratung: Vorschlag ASA');
  ok(!('ranking' in ber.data), 'Beratung: keine Rangliste nach außen');
  const food = await guest('POST', '/api/wishes/advise', { answers: { ...base, food: 'yes' } }, A);
  ok(food.data.query === true && food.data.suggestion === null && food.data.alternatives.length === 0, 'Beratung: Lebensmittel = Rückfrage ohne Vorschlag');
  const unknownAnswer = await guest('POST', '/api/wishes/advise', { answers: { place: 'mars' } }, A);
  const emptyAnswers = await guest('POST', '/api/wishes/advise', { answers: {} }, A);
  ok(unknownAnswer.status === 400 && emptyAnswers.status === 400, 'Beratung: unbekannte Antwort und leere Antworten: 400');

  // ---- Protection of write access ----
  const foreign = await guest('POST', '/api/wishes', { title: 'X' }, A, { Origin: 'https://boese.example' });
  ok(foreign.status === 403, 'Fremde Herkunft (Origin): 403');
  const raw = await fetch(`${s.G}/api/wishes`, { method: 'POST', headers: { 'Content-Type': 'text/plain', Cookie: A }, body: '{"titel":"X"}' });
  ok(raw.status === 415, 'Kein JSON: 415');
  ok((await guest('POST', '/api/wishes', { title: 'X' }, A, { Origin: s.G })).status === 200, 'Eigene Herkunft: erlaubt');
  ok((await guest('GET', '/api/wishes', undefined, A, { 'X-Forwarded-For': '8.8.8.8' })).status === 403, 'Wünsche von „außen“ ohne https: 403 wie die Anmeldung');

  // ---- Create, read, change a wish ----
  const wish = { title: 'Handyhalter', link: 'https://example.org/halter', colors: [{ name: 'Rot', hex: '#FF0000' }], material: 'PLA', quantity: 2, note: 'Bitte glatt' };
  const fresh = await guest('POST', '/api/wishes', { ...wish, purpose: 'advice', answers: { ...base, food: 'no' } }, A);
  const ref = fresh.data.ref;
  ok(fresh.status === 200 && /^[a-z2-7]{12}$/.test(ref), 'Wunsch angelegt, Nummer aus zwölf Zeichen');
  const list = await guest('GET', '/api/wishes', undefined, A);
  const entry = list.data.wishes.find((w) => w.ref === ref);
  const state0 = entry && entry.state === 'received' && entry.state_text === 'Eingegangen';
  ok(state0 && entry.changeable === true && entry.can_write === true && entry.unread === 0, 'Liste: Stand mit Wort, änderbar, schreiben');
  const onlyTag = /^\d{4}-\d{2}-\d{2}$/.test(entry.day) && !/created_at|updated_at|konto_id|rev|hash|token/i.test(list.text);
  ok(onlyTag, 'Liste: nur der Tag, keine Zeiten, keine Nummern, keine Geheimnisse');
  const det = await guest('GET', `/api/wishes/${ref}`, undefined, A);
  const detailOk = det.status === 200 && det.data.advice.suggestion === 'ASA' && det.data.answers.place === 'outdoor';
  ok(detailOk && Array.isArray(det.data.messages), 'Detail: Beratung, Antworten, Nachrichten');
  const hg = await guest('GET', `/api/wishes/${ref}`, undefined, A, { 'X-Guest-Background': '1' });
  ok(hg.status === 200 && hg.text === det.text, 'Hintergrundabfrage liefert dasselbe wie eine gewöhnliche');
  const put = await guest('PUT', `/api/wishes/${ref}`, { title: 'Handyhalter groß', quantity: 3 }, A);
  ok(put.status === 200 && (await guest('GET', `/api/wishes/${ref}`, undefined, A)).data.title === 'Handyhalter groß', 'Ändern: PUT ersetzt die Felder');
  const withForeignField = await guest('POST', '/api/wishes', { title: 'x', account_id: 'k' }, A);
  const withWrongType = await guest('POST', '/api/wishes', { title: 5 }, A);
  const withCountText = await guest('POST', '/api/wishes', { title: 'x', quantity: '2' }, A);
  ok(withForeignField.status === 400 && withWrongType.status === 400 && withCountText.status === 400, 'Unbekannte Felder, falsche Typen: 400');

  // ---- Ownership check ----
  const unknown = await guest('GET', '/api/wishes/aaaaaaaaaaaa', undefined, B);
  const probes = [['GET', `/api/wishes/${ref}`], ['PUT', `/api/wishes/${ref}`, { title: 'stolen' }], ['POST', `/api/wishes/${ref}/withdraw`, {}],
    ['POST', `/api/wishes/${ref}/message`, { text: 'hi' }], ['POST', `/api/wishes/${ref}/read`, {}]];
  for (const [m, p, b] of probes) {
    const r = await guest(m, p, b, B);
    ok(r.status === 404 && r.text === unknown.text, `Fremder Wunsch: ${m} ${p.split('/').slice(3).join('/') || 'Wunsch'} gibt 404 wie ein unbekannter`);
  }
  ok((await guest('GET', '/api/wishes', undefined, B)).data.wishes.length === 0, 'Bert sieht Annas Wünsche nicht');
  ok((await guest('GET', `/api/wishes/${ref}`, undefined, A)).data.title === 'Handyhalter groß', 'Annas Wunsch blieb unverändert');

  // ---- Messages, state through the app ----
  const n1 = await guest('POST', `/api/wishes/${ref}/message`, { text: 'Kannst du es bis Freitag?' }, A);
  ok(n1.status === 200 && Number.isInteger(n1.data.id), 'Nachricht gesendet');
  const again = await guest('POST', `/api/wishes/${ref}/message`, { text: 'Kannst du es bis Freitag?' }, A);
  const history = (await guest('GET', `/api/wishes/${ref}`, undefined, A)).data.messages;
  ok(again.status === 200 && again.data.id === n1.data.id && history.length === 1, `Same message twice in a row: stored once (${history.length})`);
  const st1 = await app('POST', '/sync/state', { ref, state: 'query', message: { text: 'Welche Farbe genau?', app_msg_id: 1 } });
  ok(st1.status === 200 && st1.data.ok === true && st1.data.rev >= 3, '/sync/state: Stand und Nachricht gesetzt');
  const repeated = await app('POST', '/sync/state', { ref, state: 'query', message: { text: 'Welche Farbe genau?', app_msg_id: 1 } });
  ok(repeated.data.rev === st1.data.rev, '/sync/state: Wiederholung ändert nichts (idempotent über app_msg_id)');
  const l2 = (await guest('GET', '/api/wishes', undefined, A)).data.wishes.find((w) => w.ref === ref);
  ok(l2.state === 'query' && l2.state_text === 'Rückfrage der Werkstatt' && l2.unread === 1, 'Liste: Rückfrage und eine neue Nachricht');
  const d2 = (await guest('GET', `/api/wishes/${ref}`, undefined, A)).data;
  const flowOk = d2.messages.length === 2 && d2.messages[1].by === 'workshop' && d2.messages[1].unread === true;
  ok(flowOk && !('created_at' in d2.messages[1]), 'Detail: Verlauf mit „neu“, ohne Zeiten');
  const read = await guest('POST', `/api/wishes/${ref}/read`, {}, A);
  const toRead = (await guest('GET', '/api/wishes', undefined, A)).data.wishes.find((w) => w.ref === ref);
  ok(read.status === 200 && toRead.unread === 0, 'Gelesen: Markierung weg');
  ok((await guest('PUT', `/api/wishes/${ref}`, { title: 'Antwort per Änderung' }, A)).status === 200, 'Bei Rückfrage darf der Gast ändern');
  await app('POST', '/sync/state', { ref, state: 'accepted', parts_total: 4 });
  await app('POST', '/sync/state', { ref, parts_done: 1 });
  const d3 = (await guest('GET', `/api/wishes/${ref}`, undefined, A)).data;
  const parts = d3.state === 'partial' && d3.parts_done === 1 && d3.parts_total === 4 && d3.state_text === '1 von 4 Teilen gedruckt';
  ok(parts && d3.changeable === false, 'Angenommen mit 1 von 4 Teilen: Anzeige „teilweise“, nicht mehr änderbar');
  const put409 = await guest('PUT', `/api/wishes/${ref}`, { title: 'zu spät' }, A);
  ok(put409.status === 409 && !/Trace|at /.test(put409.text), 'Ändern nach der Annahme: 409 mit klarem Satz');
  ok((await guest('POST', `/api/wishes/${ref}/message`, { text: 'Antwort auf deine Frage: Rot.' }, A)).status === 200, 'Antwort auf die Werkstatt nach der Annahme: erlaubt');
  const n409 = await guest('POST', `/api/wishes/${ref}/message`, { text: 'noch eine' }, A);
  ok(n409.status === 409 && /einmal am Tag/.test(n409.data.error), 'Nachricht von sich aus direkt nach eigener Nachricht: 409');
  await app('POST', '/sync/state', { ref, message: { text: 'Bis Freitag klappt es.', app_msg_id: 2 } });
  ok((await guest('POST', `/api/wishes/${ref}/message`, { text: 'Danke!' }, A)).status === 200, 'Antwort auf die nächste Nachricht der Werkstatt: erlaubt');

  // ---- Events and sync ----
  const ev = JSON.parse((await sync(s.I, KEY, '/sync/events')).text);
  const wn = ev.events.find((e) => e.kind === 'wish_new' && e.wish_ref === ref);
  ok(ev.protocol === PROTOCOL_LATEST && ev.gateway_version === GATEWAY_VERSION, 'Ereignisse: Protokoll und Pforten-Version der Konstanten');
  const payload = wn && JSON.parse(wn.payload);
  const wnOk = wn && payload.ref === ref && payload.ext_id === 201 && payload.rev === 1;
  ok(wnOk && typeof wn.account_id === 'string', 'Ereignis wunsch_neu mit konto_id, wunsch_ref, ext_id, ref, rev');
  const kinds = new Set(ev.events.map((e) => e.kind));
  ok(['wish_changed', 'message_new', 'account_created'].every((a) => kinds.has(a)), 'Ereignisse: wunsch_geaendert, nachricht_neu, Konten-Ereignisse');
  ok(ev.events.every((e) => e.payload.length < 4096), 'Nutzlast jeweils unter 4096 Byte');
  const ab = await app('GET', '/sync/reconcile?limit=500');
  const deduction = ab.data.wishes.find((w) => w.ref === ref);
  const syncOk = deduction && deduction.state === 'accepted' && deduction.parts_done === 1 && deduction.parts_total === 4 && deduction.ext_id === 201;
  const numbersOk = deduction.guest_messages >= 2 && deduction.workshop_messages_app === 2 && deduction.rev === deduction.app_rev;
  ok(syncOk && numbersOk, 'Abgleich: Stand, Teile, höchste Nachrichten-Nummern, rev vs. app_rev');
  ok(!/Handyhalter|Bitte glatt|Danke/.test(ab.text), 'Abgleich: keine Texte');
  const w1 = await app('GET', `/sync/wish?ref=${ref}`);
  const wishOk = w1.status === 200 && w1.data.wish.name === 'Anna' && w1.data.wish.suggestion === null && w1.data.wish.title === 'Antwort per Änderung';
  ok(wishOk && w1.data.messages.length >= 4 && w1.data.messages.some((m) => m.app_msg_id === 2), '/sync/wish: Wunsch und Verlauf');
  const unknownW = await app('GET', '/sync/wish?ref=aaaaaaaaaaaa');
  const wrongFormW = await app('GET', '/sync/wish?ref=x');
  ok(unknownW.status === 404 && wrongFormW.status === 400, '/sync/wish: unbekannt 404, falsche Form 400');
  const stUnknown = await app('POST', '/sync/state', { ref: 'aaaaaaaaaaaa', state: 'finished' });
  const stPartial = await app('POST', '/sync/state', { ref, state: 'partial' });
  const stEmpty = await app('POST', '/sync/state', { ref });
  ok(stUnknown.status === 404 && stPartial.status === 400 && stEmpty.status === 400, '/sync/state: unbekannt 404, „teilweise“ und leere Angabe 400');
  const wrong = await sync(s.I, Buffer.alloc(32, 1), '/sync/reconcile');
  ok(wrong.status === 401, 'Sync mit falschem Schlüssel: 401');

  // ---- Background poll does not keep the session awake (process, real database) ----
  const db = new DatabaseSync(path.join(data, 'gateway.db'));
  db.exec('UPDATE sessions SET last_seen = last_seen - 1000');
  const before = db.prepare('SELECT MAX(last_seen) AS m FROM sessions').get().m;
  await guest('GET', '/api/wishes', undefined, A, { 'X-Guest-Background': '1' });
  await guest('GET', `/api/wishes/${ref}`, undefined, A, { 'X-Guest-Background': '1' });
  ok(db.prepare('SELECT MAX(last_seen) AS m FROM sessions').get().m === before, 'Hintergrundabfrage: last_seen unverändert');
  await guest('GET', '/api/wishes', undefined, A);
  ok(db.prepare('SELECT MAX(last_seen) AS m FROM sessions').get().m > before, 'Gegenprobe: gewöhnliche Anfrage setzt last_seen');
  db.close();

  // ---- Withdraw, quantity limit, delete ----
  const z1 = await guest('POST', `/api/wishes/${ref}/withdraw`, {}, A);
  ok(z1.status === 200 && (await guest('GET', `/api/wishes/${ref}`, undefined, A)).data.state === 'withdrawn', 'Zurückziehen: Stand „zurückgezogen“');
  ok((await guest('POST', `/api/wishes/${ref}/withdraw`, {}, A)).status === 409, 'Zweites Zurückziehen: 409');
  ok((await guest('POST', `/api/wishes/${ref}/message`, { text: 'noch da?' }, A)).status === 409, 'Nachricht zu einem zurückgezogenen Wunsch: 409');
  let status = 200;
  let created = 0;
  while (status === 200 && created < 15) { status = (await guest('POST', '/api/wishes', { title: `Masse ${created}` }, B)).status; created += 1; }
  const throttle = await guest('POST', '/api/wishes', { title: 'zu viel' }, B);
  ok(status === 429 && created === 11 && throttle.status === 429 && /Wünsche/.test(throttle.data.error), 'Mengenbremse: nach 10 Wünschen 429 mit klarem Satz');
  const del = await command('account_delete', { ext_id: 201 });
  ok(del.data.result.wishes >= 1 && del.data.result.messages >= 4 && del.data.result.accounts === 1, 'account_delete liefert die Zahlen vorher');
  ok((await app('GET', `/sync/wish?ref=${ref}`)).status === 404, 'Wunsch des gelöschten Kontos ist weg');
  ok((await guest('GET', '/api/wishes', undefined, A)).status === 401, 'Sitzung des gelöschten Kontos gilt nicht mehr');
  ok((await guest('GET', '/api/wishes', undefined, B)).data.wishes.length === 10, 'Berts Wünsche bleiben');
  const bw = (await guest('GET', '/api/wishes', undefined, B)).data.wishes[0].ref;
  const deletedW = await command('wish_delete', { ref: bw });
  ok(deletedW.data.result.deleted === 1 && (await guest('GET', `/api/wishes/${bw}`, undefined, B)).status === 404, 'Befehl wunsch_loeschen');

  // ---- The same request twice in a row ----
  const C = await account('Cora', 203);
  const same = { title: 'Twice', request_id: '0123456789abcdef' };
  const [once, twice] = [await guest('POST', '/api/wishes', same, C), await guest('POST', '/api/wishes', same, C)];
  const stored = (await guest('GET', '/api/wishes', undefined, C)).data.wishes.length;
  ok(once.data.ref === twice.data.ref && stored === 1, `Same wish twice: stored once (${stored})`);
  const change = { old_password: 'Lila-Pinguin-Tanzt-77!', new_password: 'Gruener-Kaktus-Singt-88!' };
  const passwords = [await guest('POST', '/api/auth/password', change, C), await guest('POST', '/api/auth/password', change, C)].map((r) => r.status);
  ok(passwords[0] === 200 && passwords[1] >= 400, `Same password change twice: the second is refused (${passwords})`);
  const gone = { password: change.new_password };
  const deletions = [await guest('POST', '/api/auth/delete-account', gone, C), await guest('POST', '/api/auth/delete-account', gone, C)].map((r) => r.status);
  ok(deletions[0] === 200 && deletions[1] === 401, `Same account deletion twice: the second finds no account (${deletions})`);
  ok(!/Zeitüberschreitung|Trace|node:/.test(s.log()), 'Kein Absturz und keine Einzelheiten im Protokoll');
}
await s.stop();
