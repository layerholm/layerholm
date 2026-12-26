// Scale and device routes, audit run 10 pass 2 (a2cd2-01 to -06, f2d2-3 to -5): index and upper limit of the measurement log, selection of the rolls
// on the server side, plausibility and order when booking, weight only as a number, round once, trace in the log, brake per key,
// own key for the chip reader, and the mutation probe "double booking".
import { ok, startServer, client, setFeatures } from './helpers.mjs';
import { DatabaseSync } from 'node:sqlite';
import crypto from 'node:crypto';
import path from 'node:path';

const s = await startServer();
const call = client(s.H);
try {
  await call('POST', 'auth/setup', { name: 'chef', password: crypto.randomBytes(9).toString('hex') });
  await setFeatures(call, { scale: true });
  await call('PUT', 'scale/config', { level2: true });
  let key = (await call('GET', 'scale/config')).body.key;
  /**
   *    * Request with device key (without login), the key can be replaced.
   *    * @param {string} method HTTP method
   *    * @param {string} path path behind /api/
   *    * @param {any} [body] JSON body
   *    * @param {string} [other] another key than the scale's
   * @returns {Promise<{ status: number, body: any }>}
   */
  async function dev(method, route, body, other) {
    const head = { 'content-type': 'application/json', 'x-scale-key': other || key };
    const answer = await fetch(s.B + route, { method, headers: head, body: body === undefined ? undefined : JSON.stringify(body) });
    const raw = await answer.text();
    return { status: answer.status, body: raw.startsWith('{') ? JSON.parse(raw) : null };
  }
  /**   /** Raw request with its own body (also invalid JSON values). @param {string} text @returns {Promise<number>} */
  const rawPost = async (text) => (await fetch(`${s.B}scale`, { method: 'POST', headers: { 'content-type': 'application/json', 'x-scale-key': key }, body: text })).status;
  /**   /** Read a roll. @param {number} id @returns {Promise<any>} */
  const spool = async (id) => (await call('GET', `spools/${id}`)).body;
  const db = new DatabaseSync(path.join(s.data, 'layerholm.db'));
  /**   /** Number of rows in the measurement log. @returns {number} */
  const lines = () => db.prepare('SELECT COUNT(*) AS n FROM scale_log').get().n;
  const A = (await call('POST', 'spools', { manufacturer: 'Sunlu', material: 'PETG', color: 'Weiß', color_hex: '#ffffff', weight_g: 1000, status: 'opened',
    remaining_g: 800, tare_g: 200 })).body;

  // ================= a2cd2-01: Index =================
  const index = db.prepare("SELECT sql FROM sqlite_master WHERE type = 'index' AND tbl_name = 'scale_log'").all().map((r) => String(r.sql));
  ok(index.some((q) => /\(spool_id, id\)/.test(q)), 'a2cd2-01: scale_log hat einen Index (spool_id, id)');

  // ================= a2cd2-05: weight only as a number =================
  const before = lines();
  for (const t of ['{"grams":""}', '{"grams":true}', '{"grams":[5]}', '{"grams":"1e3"}', '{"grams":"700"}', '{"grams":null}', '{"grams":{}}', '{"weight":"5"}', '{}']) {
    const st = await rawPost(t.replace('}', `,"spool_id":${A.id}}`).replace('{,', '{'));
    ok(st === 400, `a2cd2-05: ${t} → 400 (${st})`);
  }
  ok(lines() === before, 'a2cd2-05: abgelehnte Messungen stehen nicht im Protokoll');
  ok((await dev('POST', 'scale', { grams: 700, spool_id: A.id })).status === 200, 'a2cd2-05: eine echte Zahl geht weiter');

  // audit run 10 pass 3 (f3d3-10): text as a weight – also without a roll and under the other field names – is never a weight
  for (const t of ['{"grams":"123"}', '{"weight":"123"}', '{"g":"123"}', '{"grams":"123","uid":"04A1B2C3D4E5F6"}', `{"grams":"123","spool_id":${A.id}}`]) {
    const st = await rawPost(t);
    ok(st === 400, `f3d3-10: ${t} → 400 (${st})`);
  }
  ok(lines() === before + 1, 'f3d3-10: Text als Gewicht hinterlässt keine Zeile im Messprotokoll');
  // audit run 10 pass 3 (f3d3-10): the correct scale key applies only in the home network – rejected from outside (forwarded foreign address)
  const outsideHead = { 'content-type': 'application/json', 'x-scale-key': key, 'x-forwarded-for': '8.8.4.4', 'x-forwarded-proto': 'https' };
  /** Send a measurement with these headers. @param {Record<string, string>} head @returns {Promise<number>} status */
  const from = async (head) => (await fetch(`${s.B}scale`, { method: 'POST', headers: head, body: JSON.stringify({ grams: 700, spool_id: A.id }) })).status;
  const outside = await from(outsideHead);
  ok(outside === 401 || outside === 403, `f3d3-10: Waage von außen mit richtigem Schlüssel abgewiesen (${outside})`);
  ok(await from({ 'content-type': 'application/json', 'x-scale-key': key }) === 200, 'f3d3-10: Gegenprobe: dasselbe aus dem Heimnetz geht');

  // ================= f2d2-3: round once =================
  await call('PUT', 'scale/config', { auto: true });
  const round = await dev('POST', 'scale', { grams: 700.46, spool_id: A.id });
  ok(round.body.net === 501 && round.body.line1.startsWith('501') && (await spool(A.id)).remaining_g === 501,
    `f2d2-3: Anzeige und Buchung aus demselben Wert (${round.body.net}, ${round.body.line1}, gebucht ${(await spool(A.id)).remaining_g})`);
  ok(db.prepare('SELECT grams FROM scale_log WHERE id = ?').get(round.body.id).grams === 700.5, 'f2d2-3: Protokoll steht auf 0,1 g');

  // ================= a2cd2-02: implausible measurements are never booked =================
  await call('PUT', `spools/${A.id}`, { ...(await spool(A.id)), remaining_g: 400 });
  const large = await dev('POST', 'scale', { grams: 20000, spool_id: A.id });
  ok(large.status === 200 && large.body.booked === false && (await spool(A.id)).remaining_g === 400 && /nicht gebucht/.test(large.body.line2),
    `a2cd2-02: 20000 g bei einer 1-kg-Rolle: angezeigt, nicht gebucht (${large.body.booked}, ${(await spool(A.id)).remaining_g})`);
  ok(large.body.line2.endsWith('zu schwer, nicht gebucht') && (await call('GET', 'scale/log')).body[0].note === 'Rest über dem Nenngewicht der Rolle',
    `the display and the list say why (${large.body.line2})`);
  const null0 = await dev('POST', 'scale', { grams: 0, spool_id: A.id });
  ok(null0.body.booked === false && (await spool(A.id)).remaining_g === 400, 'a2cd2-02: 0 g (Spule fehlt) setzt die Rolle nicht auf 0');
  ok(null0.body.line2.endsWith('Spule fehlt, nicht gebucht'), `an empty scale says so (${null0.body.line2})`);
  await call('PUT', 'scale/config', { auto: false });
  const largeM = await dev('POST', 'scale', { grams: 19000, spool_id: A.id });
  const largeBook = await dev('POST', `scale/${largeM.body.id}/book`, {});
  ok(largeBook.status === 400 && (await spool(A.id)).remaining_g === 400, `a2cd2-02: Buchen einer unplausiblen Messung → 400 (${largeBook.status})`);
  const tight = await dev('POST', 'scale', { grams: 1000 + 200 + 99, spool_id: A.id }); // just still 10 % above nominal weight
  ok((await dev('POST', `scale/${tight.body.id}/book`, {})).status === 200, 'a2cd2-02: Rest bis 110 % des Nenngewichts bleibt buchbar');
  await call('PUT', `spools/${A.id}`, { ...(await spool(A.id)), remaining_g: 400 });

  // ================= f2d2-4: an older measurement does not overwrite a newer booking =================
  const m1 = await dev('POST', 'scale', { grams: 900, spool_id: A.id }); // Rest 700
  const m2 = await dev('POST', 'scale', { grams: 500, spool_id: A.id }); // Rest 300
  ok((await dev('POST', `scale/${m2.body.id}/book`, {})).status === 200 && (await spool(A.id)).remaining_g === 300, 'f2d2-4: neuere Messung gebucht, Rest 300');
  const older = await dev('POST', `scale/${m1.body.id}/book`, {});
  const restAfter = (await spool(A.id)).remaining_g;
  ok(older.status === 409 && restAfter === 300, `f2d2-4: ältere Messung danach → 409, Rest bleibt 300 (${older.status}, ${restAfter})`);
  ok((await call('POST', `scale/${m1.body.id}/book`)).status === 409, 'f2d2-4: auch die angemeldete App kann keine ältere Messung über eine neuere buchen');

  // ================= mutation probe: double booking =================
  await call('PUT', `spools/${A.id}`, { ...(await spool(A.id)), remaining_g: 250 }); // after the booking, filament was used up
  const again = await dev('POST', `scale/${m2.body.id}/book`, {});
  ok(again.status === 200 && again.body.already === true && (await spool(A.id)).remaining_g === 250,
    `Doppelbuchen: dieselbe Messung zum zweiten Mal bucht nicht erneut („already“, Rest bleibt ${(await spool(A.id)).remaining_g})`);
  const m3 = await dev('POST', 'scale', { grams: 450, spool_id: A.id }); // Rest 250 → 250
  const parallel = await Promise.all(Array.from({ length: 20 }, () => dev('POST', `scale/${m3.body.id}/book`, {})));
  ok(parallel.filter((r) => r.status === 200 && !r.body.already).length === 1 && parallel.filter((r) => r.body && r.body.already).length === 19,
    'Doppelbuchen: 20 gleichzeitige Aufrufe → genau einmal gebucht, 19× „already“');
  ok(db.prepare('SELECT COUNT(*) AS n FROM scale_log WHERE id = ? AND booked = 1').get(m3.body.id).n === 1, 'Doppelbuchen: Messung steht einmal als gebucht');

  // ================= a2cd2-03: trace in the log =================
  /** /** Entries of the scale in the change log. @returns {any[]} */
  const traces = () => db.prepare("SELECT text, user FROM app_log WHERE level = 'change' AND area = 'Waage'").all();
  ok(traces().some((e) => /Messung \d+ gebucht/.test(e.text) && e.user === 'Waage'), `a2cd2-03: Buchung durch die Waage steht im Protokoll (${traces().length} Einträge)`);
  await call('PUT', 'scale/config', { auto: true });
  const autoBook = await dev('POST', 'scale', { grams: 700, spool_id: A.id });
  ok(autoBook.body.booked === true && traces().some((e) => /auf 500 g gesetzt/.test(e.text)), 'a2cd2-03: Sofort-Übernahme steht im Protokoll');
  await call('PUT', 'scale/config', { auto: false });
  const B = (await call('POST', 'spools', { manufacturer: 'Zzz Exotisch', material: 'PLA', color: 'Pink', weight_g: 1000, status: 'opened', remaining_g: 500 })).body;
  await dev('POST', 'scale', { grams: 600, spool_id: B.id, tare_g: 212 });
  ok(traces().some((e) => /Leerspule 212 g/.test(e.text)), 'a2cd2-03: gewählte Leerspule steht im Protokoll');

  // ================= a2cd2-02: stock weighing completes only with a real booking =================
  await call('PUT', 'scale/config', { stock: true });
  await call('POST', 'scale/wait', { spool_id: A.id, place: 'Regal 1' });
  const stockLarge = await dev('POST', 'scale', { grams: 19000, spool_id: A.id });
  const waitsStill = (await dev('POST', 'scale/pending', {})).body.wait !== null;
  ok(stockLarge.body.booked === false && waitsStill, 'Lager-Wiegen: unplausible Messung bucht nicht und erledigt den Auftrag nicht');
  const stockGut = await dev('POST', 'scale', { grams: 700, spool_id: A.id });
  ok(stockGut.body.booked === true && (await dev('POST', 'scale/pending', {})).body.wait === null, 'Lager-Wiegen: plausible Messung bucht und erledigt den Auftrag');
  await call('PUT', 'scale/config', { stock: false });

  // ================= a2cd2-01: selection stays fast, log has an upper limit =================
  const insert = db.prepare('INSERT INTO scale_log (id, ts, grams, spool_id, booked) VALUES (?, ?, 500, ?, 0)');
  db.exec('BEGIN IMMEDIATE'); // immediate write lock: a read state (SELECT) can no longer be upgraded after a write by the app (SQLITE_BUSY without waiting)
  const start = db.prepare('SELECT MAX(id) AS m FROM scale_log').get().m;
  const target = Math.ceil((start + 30000) / 200) * 200 - 1; // the next measurement gets a number divisible by 200
  for (let id = start + 1; id <= target; id++) insert.run(id, new Date().toISOString(), B.id);
  db.exec('COMMIT');
  ok(lines() > 25000, `Vorbereitung: ${lines()} Zeilen im Protokoll`);
  const t0 = Date.now();
  const selection = await dev('POST', 'scale/recent', {});
  ok(selection.status === 200 && selection.body.rolls.length >= 1 && Date.now() - t0 < 1500, `a2cd2-01: scale/recent bei vollem Protokoll schnell (${Date.now() - t0} ms)`);
  await dev('POST', 'scale', { grams: 700, spool_id: A.id });
  ok(lines() <= 20001, `a2cd2-01: Protokoll auf höchstens 20000 Zeilen gekappt (${lines()})`);

  // ================= a2cd2-06: own key for the chip reader =================
  const cfg0 = (await call('GET', 'scale/config')).body;
  ok(cfg0.reader_key === null, 'a2cd2-06: ab Werk kein eigener Leser-Schlüssel (ein gemeinsamer Schlüssel wie bisher)');
  const reader0 = await dev('POST', 'spooltag/raw', { uid: '04A1B2C3D4E5F6', hex: '00' });
  ok(reader0.status !== 401, `a2cd2-06: gemeinsamer Schlüssel öffnet den Chip-Leser (${reader0.status})`);
  const cfg1 = (await call('PUT', 'scale/config', { reader: true })).body;
  const lk = cfg1.reader_key;
  ok(typeof lk === 'string' && /^[0-9a-f]{24}$/.test(lk) && lk !== key, 'a2cd2-06: eigener Leser-Schlüssel erzeugt');
  ok((await dev('POST', 'spooltag/raw', { uid: '04A1B2C3D4E5F6', hex: '00' })).status === 401, 'a2cd2-06: der Waagen-Schlüssel gilt am Chip-Leser nicht mehr');
  ok((await dev('POST', 'spooltag/raw', { uid: '04A1B2C3D4E5F6', hex: '00' }, lk)).status !== 401, 'a2cd2-06: der Leser-Schlüssel öffnet den Chip-Leser');
  ok((await dev('POST', 'scale', { grams: 700, spool_id: A.id }, lk)).status === 401, 'a2cd2-06: der Leser-Schlüssel öffnet die Waage nicht');
  ok((await dev('POST', 'scale/recent', {}, lk)).status === 401, 'a2cd2-06: der Leser-Schlüssel öffnet keinen Weg der Waage Stufe 2');
  ok((await dev('POST', 'scale', { grams: 700, spool_id: A.id })).status === 200, 'a2cd2-06: der Waagen-Schlüssel gilt an der Waage weiter');
  const newReader = (await call('PUT', 'scale/config', { renew_reader: true })).body.reader_key;
  const oldReader = (await dev('POST', 'spooltag/raw', { uid: '04A1B2C3D4E5F6', hex: '00' }, lk)).status;
  ok(newReader !== lk && oldReader === 401, 'a2cd2-06: Erneuern macht den alten Leser-Schlüssel ungültig');
  const one = (await call('GET', 'settings')).body;
  ok(!JSON.stringify(one).includes(newReader), 'a2cd2-06: der Leser-Schlüssel steht nicht in den Einstellungen');
  await call('PUT', 'scale/config', { reader: false });
  ok((await call('GET', 'scale/config')).body.reader_key === null && (await dev('POST', 'spooltag/raw', { uid: '04A1B2C3D4E5F6', hex: '00' })).status !== 401,
    'a2cd2-06: ausgeschaltet gilt wieder der gemeinsame Schlüssel');

  // ================= a2cd2-01/-03: brake per key =================
  const answers = [];
  for (let i = 0; i < 20; i++) answers.push(...await Promise.all(Array.from({ length: 10 }, () => dev('POST', 'scale', { grams: 700, spool_id: A.id }))));
  const throttled = answers.filter((r) => r.status === 429).length;
  ok(throttled >= 50 && answers.filter((r) => r.status === 200).length <= 125, `a2cd2-01: mehr als 120 Anfragen in einer Minute → 429 (${throttled} von 200)`);
  const wrong = [];
  for (let i = 0; i < 12; i++) wrong.push((await dev('POST', 'scale', { grams: 1 }, 'wrong-key')).status);
  ok(wrong.includes(429), `a2cd2-03: falsche Schlüssel werden gebremst (${wrong.join(',')})`);
  ok(db.prepare("SELECT COUNT(*) AS n FROM app_log WHERE level = 'warn' AND area = 'Sicherheit' AND text LIKE 'Geräte-Schlüssel%'").get().n === 1,
    'a2cd2-03: die Sperre steht genau einmal als Warnung im Protokoll');
  db.close();
} catch (err) {
  ok(false, `Abbruch: ${err.stack || err.message}`);
} finally {
  s.stop();
}
