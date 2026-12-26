// "Weigh with scale" (AMS menu › remaining weight, lib/scale/scale-rest.js): mock scale (requests with device key), no real scale.
//  - one and several scales, cap of the same and of another roll, without cap, empty spool missing, implausible, cancel
//  - booking happens only after confirmation (also with "accept remainder immediately"), "please weigh" as with normal weighing
//  - feature off, switch off, permissions (view-only), device does not reach the app routes
// Run: node tests/scale-rest-test.mjs
import crypto from 'node:crypto';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { ok, startServer, client, setFeatures } from './helpers.mjs';

const s = await startServer();
const call = client(s.H);
const PW = crypto.randomBytes(9).toString('hex');
try {
  await call('POST', 'auth/setup', { name: 'chef', password: PW });
  await setFeatures(call, { scale: true, nfc: true });
  await call('POST', 'users', { name: 'viewer', password: PW, role: 'view' });
  await call('POST', 'users', { name: 'shop', password: PW, role: 'workshop' });
  await call('POST', 'auth/login', { name: 'viewer', password: PW }, 'v');
  await call('POST', 'auth/login', { name: 'shop', password: PW }, 'w');
  const key = (await call('GET', 'scale/config')).body.key;
  /** Mock of the scale: request with device key. @param {string} m @param {string} path @param {any} [body] @returns {Promise<{ status: number, body: any }>} */
  const dev = async (m, route, body) => {
    const headers = { 'content-type': 'application/json', 'x-scale-key': key };
    const r = await fetch(`${s.B}${route}`, { method: m, headers, body: body === undefined ? undefined : JSON.stringify(body) });
    const text = await r.text();
    let j = null;
    try { j = JSON.parse(text); } catch { /* no JSON */ }
    return { status: r.status, body: j };
  };
  const db = new DatabaseSync(path.join(s.data, 'layerholm.db'));
  /** Read a spool. @param {number} id @returns {Promise<any>} */
  const spool = async (id) => (await call('GET', `spools/${id}`)).body;
  /** Create a spool. @param {object} f fields @returns {Promise<any>} */
  const fresh = async (f) => (await call('POST', 'spools', { manufacturer: 'Sunlu', material: 'PETG', color: 'Weiß', weight_g: 1000, status: 'opened',
    remaining_g: 800, tare_g: 200, ...f })).body;
  /** State of scale/rest. @param {string} [who] @returns {Promise<any>} */
  const state = async (who) => (await call('GET', 'scale/rest', undefined, who)).body;
  /** Start a job. @param {number} id @param {string} [scale] @param {string} [who] @returns {Promise<any>} */
  const start = (id, scale, who) => call('POST', 'scale/rest', { spool_id: id, scale: scale }, who);
  /** Confirm the result. @param {number} nr @param {string} [who] @returns {Promise<any>} */
  const save = (nr, who) => call('POST', 'scale/rest/confirm', { nr }, who);
  const A = await fresh({});
  const B = await fresh({ color: 'Rot' });
  const C = await fresh({ manufacturer: 'Zzz Exotisch', material: 'PLA', color: 'Pink', tare_g: null });
  db.prepare('UPDATE spools SET cap_no = 17 WHERE id = ?').run(A.id);
  db.prepare('UPDATE spools SET cap_no = 18 WHERE id = ?').run(B.id);

  // ================= without scale: no button, no job =================
  let st = await state();
  ok(st.enabled === true && st.scales.length === 0 && st.job === null, 'noch keine Waage eingerichtet: Liste leer (der Knopf fehlt)');
  ok((await start(A.id)).status === 409, 'ohne Waage: Auftrag abgelehnt (409)');

  // ================= one scale =================
  ok((await dev('POST', 'scale', { grams: 1000 })).status === 200, 'Waage meldet sich zum ersten Mal');
  st = await state();
  ok(st.scales.length === 1 && st.scales[0].name === 'Waage', `eine Waage eingerichtet (${JSON.stringify(st.scales)})`);
  const withoutOrder = await dev('POST', 'scale', { grams: 700 });
  ok(withoutOrder.body.known === false && withoutOrder.body.rest_weigh === undefined && (await spool(A.id)).remaining_g === 800,
    'Gegenprobe: ohne Auftrag bleibt alles wie bisher (Messung wird nicht zugeordnet)');
  let a = (await start(A.id)).body.job;
  ok(a.state === 'waiting' && a.scale === 'Waage' && a.rest_s > 100 && a.rest_s <= 120, `bei einer Waage wird sie direkt genommen, Frist 2 Minuten (${a.rest_s} s)`);
  const m1 = await dev('POST', 'scale', { grams: 700 });
  ok(m1.body.rest_weigh === true && m1.body.booked === false && m1.body.net === 500 && m1.body.spool_id === A.id,
    'stabiles Gewicht ohne Deckel wird dem Auftrag zugeordnet (Rest 500 g)');
  ok((await spool(A.id)).remaining_g === 800, 'nichts gespeichert, solange nicht bestätigt');
  a = (await state()).job;
  ok(a.state === 'ready' && a.result.net === 500 && a.result.tare === 200 && a.result.hint === null && a.result.bookable, 'Ergebnis steht bereit, ohne Hinweis');
  ok((await save(a.result.nr + 1)).status === 409 && (await spool(A.id)).remaining_g === 800, 'falsche Ergebnisnummer: 409, nichts gespeichert');
  ok((await save(a.result.nr)).status === 200 && (await spool(A.id)).remaining_g === 500, 'bestätigt: Rest der Rolle ist 500 g');
  ok((await save(a.result.nr)).status === 409 && (await state()).job === null, 'zweites Bestätigen: 409, Auftrag ist erledigt');
  ok(db.prepare("SELECT COUNT(*) AS n FROM scale_log WHERE spool_id = ? AND booked = 1 AND net = 500").get(A.id).n === 1, 'Messung steht einmal als gebucht im Protokoll');
  ok(db.prepare("SELECT COUNT(*) AS n FROM app_log WHERE level = 'change' AND area = 'Waage' AND text LIKE 'Rest wiegen:%'").get().n === 1, 'Spur im Änderungsprotokoll');

  // ================= "accept remainder immediately" must not bypass the confirmation =================
  await call('PUT', 'scale/config', { auto: true });
  await start(A.id);
  const auto = await dev('POST', 'scale', { grams: 600 });
  ok(auto.body.booked === false && (await spool(A.id)).remaining_g === 500, 'Sofort-Übernahme an: Messung für den Auftrag wird trotzdem nicht gebucht');
  await call('POST', 'scale/rest/cancel', {});
  const normal = await dev('POST', 'scale', { grams: 600, url: `/S/${A.id}` });
  ok(normal.body.booked === true && (await spool(A.id)).remaining_g === 400, 'Nachbarweg: normales Wiegen mit Sofort-Übernahme bucht wie bisher');
  await call('PUT', 'scale/config', { auto: false });
  await call('PUT', `spools/${A.id}`, { remaining_g: 500 });

  // ================= lid =================
  await start(A.id);
  const dSelf = await dev('POST', 'scale', { grams: 650, url: '/R/17' });
  a = (await state()).job;
  ok(dSelf.body.spool_id === A.id && a.result.target_id === A.id && a.result.hint === null && a.result.net === 450,
    'Deckel derselben Rolle: gebucht wird auf diese, kein Hinweis');
  await save(a.result.nr);
  ok((await spool(A.id)).remaining_g === 450, 'Deckel derselben Rolle: Rest 450 g');

  await start(A.id);
  const dForeign = await dev('POST', 'scale', { grams: 700, url: '/R/18' });
  a = (await state()).job;
  ok(dForeign.body.spool_id === B.id && a.result.target_id === B.id && a.result.chosen_id === A.id, 'Deckel einer anderen Rolle: Ziel ist die Rolle des Deckels');
  ok(new RegExp(`^Deckel gehört zu Rolle ${B.id} \\(.*\\), ich buche auf Rolle ${B.id}\\.$`).test(a.result.hint), `Hinweis vor dem Bestätigen: ${a.result.hint}`);
  await save(a.result.nr);
  ok((await spool(B.id)).remaining_g === 500 && (await spool(A.id)).remaining_g === 450, 'Deckel einer anderen Rolle: B auf 500 g, die gewählte Rolle A bleibt bei 450 g');
  const tagR = await call('POST', 'nfc/tags', { uid: '04A1B2C3D4E5F6', kind: 'cap', ref: '18' });
  ok(tagR.status === 200, `Chip dem Deckel 18 zugeordnet (${tagR.status} ${JSON.stringify(tagR.body).slice(0, 100)})`);
  await start(A.id);
  await dev('POST', 'scale', { grams: 600, uid: '04A1B2C3D4E5F6' });
  a = (await state()).job;
  ok(a.result.target_id === B.id && /^Deckel gehört zu Rolle/.test(a.result.hint), `Chip am Deckel einer anderen Rolle wirkt wie der Link (${JSON.stringify(a)})`);
  await call('POST', 'scale/rest/cancel', {});
  await start(A.id);
  await dev('POST', 'scale', { grams: 600, url: '/R/999' });
  a = (await state()).job;
  ok(a.result.target_id === A.id && a.result.hint === null, 'Gegenprobe: freier Deckel ohne Rolle ändert das Ziel nicht');
  await call('POST', 'scale/rest/cancel', {});

  // ================= empty spool missing, implausible =================
  await start(C.id);
  const withoutTare = await dev('POST', 'scale', { grams: 700 });
  a = (await state()).job;
  ok(withoutTare.body.net === null && a.result.bookable === false && /Leergewicht/.test(a.message), `Rolle ohne Leerspulengewicht: nicht buchbar, Meldung (${a.message})`);
  const c = await save(a.result.nr);
  ok(c.status === 400 && (await spool(C.id)).remaining_g === 800, 'Rolle ohne Leerspulengewicht: Bestätigen 400, Rest unverändert');
  await call('POST', 'scale/rest/cancel', {});
  await call('PUT', `spools/${C.id}`, { tare_g: 200 });
  await start(C.id);
  await dev('POST', 'scale', { grams: 700 });
  a = (await state()).job;
  ok(a.result.bookable && a.result.net === 500, 'Gegenprobe: mit Leerspulengewicht geht dieselbe Messung');
  await call('POST', 'scale/rest/cancel', {});
  await start(A.id);
  await dev('POST', 'scale', { grams: 19000 });
  a = (await state()).job;
  ok(a.result.bookable === false && (await save(a.result.nr)).status === 400 && (await spool(A.id)).remaining_g === 450,
    'unplausibles Gewicht (19 kg) wird nicht gespeichert');
  await call('POST', 'scale/rest/cancel', {});

  // ================= cancel =================
  await start(A.id);
  ok((await call('POST', 'scale/rest/cancel', {})).status === 200 && (await state()).job === null, 'Abbruch beendet den Auftrag');
  const toAbort = await dev('POST', 'scale', { grams: 700 });
  ok(toAbort.body.rest_weigh === undefined && (await spool(A.id)).remaining_g === 450, 'nach Abbruch wird keine Messung mehr zugeordnet');
  await start(A.id);
  await dev('POST', 'scale', { grams: 700 });
  await call('POST', 'scale/rest/cancel', {});
  ok((await save(1)).status === 409 && (await spool(A.id)).remaining_g === 450, 'Abbruch nach einer Messung: nichts gespeichert, Bestätigen 409');

  // ================= „bitte wiegen“ =================
  db.prepare("UPDATE spools SET remaining_g = 0, weigh_g = 40 WHERE id = ?").run(A.id);
  await start(A.id);
  await dev('POST', 'scale', { grams: 700 });
  await save((await state()).job.result.nr);
  const A2 = await spool(A.id);
  ok(A2.remaining_g === 500 && !A2.weigh_g, `„bitte wiegen“ wird durch das Wiegen erledigt (Rest ${A2.remaining_g}, Marke ${A2.weigh_g})`);
  db.prepare("UPDATE spools SET remaining_g = 0, weigh_g = 40 WHERE id = ?").run(B.id);
  await start(B.id);
  await dev('POST', 'scale', { grams: 200 }); // only the empty spool: 0 g filament
  await save((await state()).job.result.nr);
  ok(Number((await spool(B.id)).weigh_g) === 40, 'Gegenprobe: bleibt die Rolle bei 0 g, bleibt die Marke (wie beim normalen Wiegen)');
  db.prepare("UPDATE spools SET remaining_g = 0, weigh_g = 40 WHERE id = ?").run(C.id);
  await call('PUT', 'scale/config', { auto: true });
  await dev('POST', 'scale', { grams: 700, url: `/S/${C.id}` });
  ok(!(await spool(C.id)).weigh_g, 'Nachbarweg: normales Wiegen erledigt die Marke genauso');
  await call('PUT', 'scale/config', { auto: false });

  // ================= level 2: measurement without chip belongs to the job =================
  await call('PUT', 'scale/config', { level2: true });
  await start(A.id);
  const s2 = await dev('POST', 'scale', { grams: 700 });
  ok(s2.body.rest_weigh === true && s2.body.line2 !== 'Rolle wählen', 'Stufe 2: Messung ohne Chip wird dem Auftrag zugeordnet (nicht „Rolle wählen“)');
  await call('POST', 'scale/rest/cancel', {});
  const s2aus = await dev('POST', 'scale', { grams: 700 });
  ok(s2aus.body.line2 === 'Rolle wählen' && s2aus.body.logged === false, 'Gegenprobe Stufe 2: ohne Auftrag zeigt die Waage wie bisher „Rolle wählen“');
  await call('PUT', 'scale/config', { level2: false });

  // ================= several scales =================
  await dev('POST', 'scale', { grams: 1000, scale: 'Werkstatt' });
  st = await state();
  ok(st.scales.length === 2 && st.scales.some((w) => w.name === 'Werkstatt'), 'zwei Waagen bekannt');
  ok((await start(A.id)).status === 400, 'bei mehreren Waagen ohne Wahl: 400');
  ok((await start(A.id, 'Gibts nicht')).status === 400, 'unbekannte Waage: 400');
  ok((await start(A.id, 'Werkstatt')).status === 200, 'gewählte Waage: Auftrag läuft');
  const foreign = await dev('POST', 'scale', { grams: 700 });
  ok(foreign.body.rest_weigh === undefined && (await state()).job.state === 'waiting', 'Gegenprobe: die andere Waage nimmt dem Auftrag nichts weg');
  const own = await dev('POST', 'scale', { grams: 700, scale: 'Werkstatt' });
  ok(own.body.rest_weigh === true && (await state()).job.state === 'ready', 'die gewählte Waage liefert das Ergebnis');
  await call('POST', 'scale/rest/cancel', {});
  for (let i = 0; i < 12; i++) await dev('POST', 'scale', { grams: 1000, scale: `Waage ${i} ${'x'.repeat(60)}` });
  st = await state();
  ok(st.scales.length === 8 && st.scales.every((w) => [...w.name].length <= 32), `höchstens 8 Waagen, Namen höchstens 32 Zeichen (${st.scales.length})`);

  // ================= permissions =================
  ok((await call('GET', 'scale/rest', undefined, 'v')).status === 200, 'Nur ansehen darf den Stand lesen');
  ok((await state('w')).stock === false, 'Werkstatt: Wiegen beim Einlagern ist aus, die App bietet es nicht an');
  await call('PUT', 'scale/config', { level2: true, stock: true });
  ok((await state('w')).stock === true, 'Werkstatt liest den Schalter „Wiegen beim Einlagern“ ohne scale/config');
  ok((await call('GET', 'scale/config', undefined, 'w')).status === 403, 'Gegenprobe: scale/config mit dem Schlüssel bleibt beim Admin');
  await call('PUT', 'scale/config', { level2: false, stock: false });
  ok((await start(A.id, 'Werkstatt', 'v')).status === 403, 'Nur ansehen: Auftrag starten 403');
  ok((await start(A.id, 'Werkstatt', 'w')).status === 200, 'Gegenprobe: Werkstatt darf starten');
  await dev('POST', 'scale', { grams: 700, scale: 'Werkstatt' });
  const nr = (await state('w')).job.result.nr;
  ok((await save(nr, 'v')).status === 403 && (await spool(A.id)).remaining_g === 500, 'Nur ansehen: Bestätigen 403, nichts gespeichert');
  ok((await call('POST', 'scale/rest/cancel', {}, 'v')).status === 403 && (await state()).job !== null, 'Nur ansehen: Abbruch 403, Auftrag bleibt');
  ok((await save(nr, 'w')).status === 200 && (await spool(A.id)).remaining_g === 500, 'Gegenprobe: Werkstatt darf bestätigen');
  for (const [m, p] of [['GET', 'scale/rest'], ['POST', 'scale/rest'], ['POST', 'scale/rest/cancel'], ['POST', 'scale/rest/confirm']]) {
    ok((await dev(m, p, m === 'GET' ? undefined : {})).status === 401, `Gegenprobe: Geräteschlüssel öffnet ${m} ${p} nicht`);
  }

  // ================= switch and scale feature off =================
  await start(A.id, 'Werkstatt');
  ok((await call('PUT', 'scale/config', { rest: false })).body.rest === false, 'Schalter „Rest mit Waage wiegen“ aus');
  ok((await state()).enabled === false && (await state()).job === null, 'Schalter aus: Stand meldet aus, laufender Auftrag beendet');
  ok((await start(A.id, 'Werkstatt')).status === 403, 'Schalter aus: Starten 403');
  const out = await dev('POST', 'scale', { grams: 700, scale: 'Werkstatt' });
  ok(out.body.rest_weigh === undefined, 'Schalter aus: Messungen gehen den normalen Weg');
  await call('PUT', 'scale/config', { rest: true });
  ok((await state()).enabled === true, 'Gegenprobe: wieder an');
  await start(A.id, 'Werkstatt');
  await setFeatures(call, { scale: false });
  ok((await call('GET', 'scale/rest')).status === 404 && (await start(A.id, 'Werkstatt')).status === 404, 'Waage-Funktion aus: scale/rest gibt es nicht (404), der Knopf fehlt');
  await setFeatures(call, { scale: true, nfc: true });
  ok((await call('GET', 'scale/rest')).status === 200, 'Gegenprobe: Funktion wieder an');
  db.close();
} catch (err) {
  ok(false, `Abbruch: ${err.stack || err.message}`);
} finally {
  s.stop();
}
