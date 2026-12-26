// Scale "level 2" (wishes W1–W8, stock weighing): off by default; every new route applies only with the switch, only with the matching method
// and only for the device key of these routes. Counter-check: all other routes with the same key stay closed.
import crypto from 'node:crypto';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { ok, startServer, client, setFeatures } from './helpers.mjs';

const s = await startServer();
const call = client(s.H);
try {
  await call('POST', 'auth/setup', { name: 'chef', password: crypto.randomBytes(9).toString('hex') });
  await setFeatures(call, { scale: true });
  const key = (await call('GET', 'scale/config')).body.key;
  /**
   * Request with device key (without login).
   * @param {string} method HTTP method
   * @param {string} path path behind /api/
   * @param {any} [body] JSON body
   * @returns {Promise<{ status: number, body: any, bytes: number }>}
   */
  const dev = async (method, route, body) => {
    const headers = { 'content-type': 'application/json', 'x-scale-key': key };
    const r = await fetch(`${s.B}${route}`, { method, headers, body: body === undefined ? undefined : JSON.stringify(body) });
    const text = await r.text();
    let j = null;
    try { j = JSON.parse(text); } catch { /* no JSON */ }
    return { status: r.status, body: j, bytes: Buffer.byteLength(text) };
  };
  /** Read a spool. @param {number} id @returns {Promise<any>} */
  const spool = async (id) => (await call('GET', `spools/${id}`)).body;
  /** Create a spool (opened, 800 g left). @param {object} f differing fields @returns {Promise<any>} */
  const fresh = async (f) => (await call('POST', 'spools', { manufacturer: 'Sunlu', material: 'PETG', color: 'Weiß', weight_g: 1000, status: 'opened',
    remaining_g: 800, ...f })).body;
  const db = new DatabaseSync(path.join(s.data, 'layerholm.db'));
  /** Number of log rows of the scale. @returns {number} */
  const lines = () => db.prepare('SELECT COUNT(*) AS n FROM scale_log').get().n;

  const A = await fresh({ color_hex: '#ffffff', tare_g: 200 });
  const B = await fresh({ manufacturer: 'Zzz Exotisch', material: 'PLA', color: 'Pink', color_hex: '#ff00aa' }); // empty weight unknown

  // ================= off by default =================
  ok((await call('GET', 'scale/config')).body.level2 === false, 'Schalter „Waage Stufe 2“ ab Werk aus');
  ok((await dev('POST', 'scale/pending', {})).status === 200, 'aus: „Rest wiegen“ ist ab Werk an, darum darf die Waage nach dem Auftrag fragen');
  for (const [m, p] of [['POST', 'scale/recent'], ['POST', 'scale/1/book']]) {
    const r = await dev(m, p, {});
    ok(r.status === 401, `aus: ${m} ${p} mit Geräteschlüssel → 401 (${r.status})`);
  }
  const out = await dev('POST', 'scale', { grams: 1000 });
  ok(out.status === 200 && out.body.line2 === 'Spule auflegen' && lines() === 1, `aus: Messung ohne Chip wird wie bisher protokolliert (${out.status}, ${lines()} Zeile)`);
  const outChoice = await dev('POST', 'scale', { grams: 1000, spool_id: A.id });
  ok(outChoice.body.known === false, 'aus: spool_id wird ignoriert (Rolle bleibt unbekannt)');
  ok((await call('POST', 'scale/recent', {})).status === 403, 'aus: auch angemeldet 403 für scale/recent');

  // ================= switch on =================
  ok((await call('PUT', 'scale/config', { level2: true })).body.level2 === true, 'Schalter eingeschaltet');
  // ---- counter-check: the key opens only its own routes ----
  const uidExample = '04A1B2C3';
  const shut = [['GET', 'scale/log'], ['GET', 'scale/config'], ['PUT', 'scale/config', { renew: true }], ['POST', 'scale/wait', { spool_id: A.id }], ['GET', 'scale/wait'],
    ['GET', 'spools'], ['GET', `spools/${A.id}`], ['POST', 'spools', { manufacturer: 'x', material: 'PLA' }], ['PUT', `spools/${A.id}`, { remaining_g: 1 }],
    ['DELETE', `spools/${A.id}`], ['GET', 'customers'], ['GET', 'settings'], ['PUT', 'settings', { x: 1 }], ['GET', 'locations'], ['GET', 'nfc/tags'],
    ['POST', 'nfc/tags', { uid: uidExample, kind: 'spool', ref: String(A.id) }],
    ['GET', 'scale/recent'], ['PUT', 'scale/recent', {}], ['DELETE', 'scale/recent'], ['GET', 'scale/pending'], ['GET', 'scale/1/book'], ['PUT', 'scale/1/book', {}],
    ['DELETE', 'scale/1/book'], ['POST', 'scale/1/unbook', {}], ['POST', 'scale/abc/book', {}], ['POST', 'scale/1/book/x', {}], ['POST', 'scale/recent/x', {}],
    ['POST', 'scale/config', {}], ['GET', 'scale'], ['PUT', 'scale', { grams: 1 }]];
  for (const [m, p, b] of shut) {
    const r = await dev(m, p, b);
    ok(r.status >= 400 && r.status < 500 && !(r.body && r.body.rolls), `Gegenprobe: ${m} ${p} mit Geräteschlüssel abgelehnt (${r.status})`);
  }
  ok((await spool(A.id)).remaining_g === 800, 'Gegenprobe: Rolle A blieb unverändert');

  // ================= W2/W5: selection =================
  const many = [];
  for (let i = 0; i < 10; i++) {
    many.push(await fresh({ manufacturer: `Herstellername-sehr-lang-${i}-abcdefghijkl`, material: 'PETG-CF', color: 'Dunkelblau-metallic', color_hex: '#112233' }));
  }
  db.prepare('UPDATE spools SET cap_no = 17 WHERE id = ?').run(many[0].id); // cap_no is set only by the cap route, not by PUT
  const recent = await dev('POST', 'scale/recent', {});
  ok(recent.status === 200 && Array.isArray(recent.body.rolls), `scale/recent: 200 mit Liste (${recent.status})`);
  ok(recent.body.rolls.length >= 1 && recent.body.rolls.length <= 8, `höchstens 8 Rollen (${recent.body.rolls.length})`);
  ok(recent.bytes <= 1000, `Antwort höchstens 1 KB (${recent.bytes} Byte)`);
  /** Does the roll have exactly the allowed fields? @param {any} r @returns {boolean} */
  const onlyThis = (r) => /^color,id,label,(new,)?url$/.test(Object.keys(r).sort().join()) && [...r.label].length <= 36;
  ok(recent.body.rolls.every(onlyThis), 'je Rolle nur id, label (≤ 36 Zeichen), color, url (und new bei neuen Rollen)');
  ok(recent.body.rolls.every((r) => r.color === null || /^#[0-9a-f]{6}$/i.test(r.color)), 'Farbe als #rrggbb');
  ok(!JSON.stringify(recent.body).match(/remaining|price|shop|manufacturer|notes|location|customer/i), 'keine weiteren Angaben (Preis, Rest, Lagerort, Kunden …)');
  const withLid = recent.body.rolls.find((r) => r.id === many[0].id);
  ok(!withLid || withLid.url === '/R/17', `Link der Rolle mit Deckel: /R/<Deckel> (${withLid && withLid.url})`);
  const withoutLid = recent.body.rolls.find((r) => r.id !== many[0].id);
  ok(withoutLid && withoutLid.url === `/S/${withoutLid.id}`, `Link der Rolle ohne Deckel: /S/<Rolle> (${withoutLid && withoutLid.url})`);
  const empty = await fresh({ color: 'Leerrot' });
  await call('PUT', `spools/${empty.id}`, { ...(await spool(empty.id)), status: 'empty' });
  ok(!(await dev('POST', 'scale/recent', {})).body.rolls.some((r) => r.id === empty.id), 'leere Rollen fehlen in der Auswahl');
  // W9: a new roll can also be addressed via spool_id (whatever page); empty and unknown ones not (a2cd2-02)
  const outside = await fresh({ status: 'new', color: 'Draußen' });
  const dr = await dev('POST', 'scale', { grams: 700, spool_id: outside.id });
  ok(dr.status === 200 && dr.body.spool_id === outside.id, `W9: neue Rolle wählbar (${dr.status})`);
  ok((await dev('POST', 'scale', { grams: 700, spool_id: 987654 })).status === 404, 'a2cd2-02: unbekannte Rolle → 404');
  // W9: pages – all non-empty rolls without gaps, each exactly once, no empty one
  let off = 0, seen = [], pages = 0, last = null;
  for (; pages < 100; pages++) {
    const pg = await dev('POST', 'scale/recent', { offset: off });
    ok(pg.status === 200 && pg.bytes <= 1000 && pg.body.rolls.length <= 8, `W9: Seite ${pages + 1} ≤ 8 Rollen, ≤ 1 KB (${pg.bytes})`);
    seen.push(...pg.body.rolls.map((r) => r.id)); last = pg.body;
    if (!pg.body.more) break;
    off = pg.body.next;
  }
  const active = db.prepare("SELECT id FROM spools WHERE status <> 'empty'").all().map((r) => r.id);
  const gapless = seen.length === active.length && new Set(seen).size === seen.length && active.every((i) => seen.includes(i));
  ok(gapless, `W9: alle ${active.length} aktiven Rollen genau einmal über ${pages + 1} Seiten`);
  ok(!seen.includes(empty.id) && last.more === false, 'W9: leere Rolle auf keiner Seite, letzte Seite more=false');
  ok((await dev('POST', 'scale/recent', { offset: 'x' })).status === 400 && (await dev('POST', 'scale/recent', { offset: -1 })).status === 400, 'W9: offset ungültig → 400');
  const far = await dev('POST', 'scale/recent', { offset: 9999 });
  ok(far.status === 200 && far.body.rolls.length === 0 && far.body.more === false, 'W9: offset hinter dem Ende → leere Seite');
  const [later] = (await dev('POST', 'scale/recent', { offset: 8 })).body.rolls;
  const w2 = later && await dev('POST', 'scale', { grams: 700, spool_id: later.id });
  ok(w2?.status === 200 && w2.body.spool_id === later.id, `W9: Rolle von Seite 2 wählbar (${w2?.status})`);
  ok((await dev('POST', 'scale', { grams: 700, spool_id: String(A.id) })).status === 404, 'a2cd2-02: spool_id nur als Zahl (Zeichenkette → 404)');
  for (const v of many) await call('PUT', `spools/${v.id}`, { ...(await spool(v.id)), status: 'new' }); // the many are only there for the selection limit
  // W5: link of a (freshly written) sticker finds the roll – also with an additional chip number
  const perLink = await dev('POST', 'scale', { grams: 700, uid: '04A1B2C3D4E5F6', url: `http://layerholm.home/S/${A.id}` });
  ok(perLink.body.known === true && perLink.body.spool_id === A.id, 'W5: uid + url …/S/<id> → Rolle erkannt');

  // ================= W2: measurement with spool_id (without chip) =================
  const gew = await dev('POST', 'scale', { grams: 700, spool_id: A.id });
  ok(gew.status === 200 && gew.body.known === true && gew.body.spool_id === A.id && gew.body.net === 500,
    `W2: spool_id → Rolle erkannt, Rest 500 (${JSON.stringify(gew.body).slice(0, 120)})`);
  ok(gew.bytes <= 1000, `Antwort ≤ 1 KB (${gew.bytes})`);
  ok((await dev('POST', 'scale', { grams: 700, spool_id: 999999 })).status === 404, 'W2: unbekannte Rolle → 404');
  ok((await dev('POST', 'scale', { grams: 700, spool_id: empty.id })).status === 404, 'W2: leere Rolle ist nicht in der Auswahl → 404');

  // ================= W1: booking =================
  ok(gew.body.booked === false && (await spool(A.id)).remaining_g === 800, 'W1: ohne „sofort übernehmen“ noch nicht gebucht');
  const book = await dev('POST', `scale/${gew.body.id}/book`, {});
  ok(book.status === 200 && (await spool(A.id)).remaining_g === 500, `W1: Waage bucht ihre Messung (${book.status}, Rest ${(await spool(A.id)).remaining_g})`);
  const old = await dev('POST', 'scale', { grams: 650, spool_id: A.id });
  db.prepare('UPDATE scale_log SET ts = ? WHERE id = ?').run(new Date(Date.now() - 11 * 60000).toISOString(), old.body.id);
  const tooOld = await dev('POST', `scale/${old.body.id}/book`, {});
  ok(tooOld.status === 403 && (await spool(A.id)).remaining_g === 500, `W1: Messung über 10 Minuten alt → 403, nichts gebucht (${tooOld.status})`);
  const loggedIn = await call('POST', `scale/${old.body.id}/book`);
  ok(loggedIn.status === 200 && (await spool(A.id)).remaining_g === 450, 'W1: die angemeldete App darf auch alte Messungen buchen (wie bisher)');
  ok((await dev('POST', 'scale/999999/book', {})).status === 404, 'W1: unbekannte Messung → 404');
  const withoutSpool = await dev('POST', 'scale', { grams: 100, uid: '04FFEEDDCCBBAA' });
  ok((await dev('POST', `scale/${withoutSpool.body.id}/book`, {})).status === 404, 'W1: Messung ohne Rolle lässt sich nicht buchen');

  // ================= W4: consumption since the last measurement =================
  const w4 = await dev('POST', 'scale', { grams: 600, spool_id: A.id });
  ok(w4.body.prev_net === 450 && typeof w4.body.prev_ts === 'string', `W4: prev_net 450 und prev_ts der letzten gebuchten Messung (${w4.body.prev_net}, ${w4.body.prev_ts})`);
  const w4B = await dev('POST', 'scale', { grams: 600, spool_id: B.id });
  ok(w4B.body.prev_net === null && w4B.body.prev_ts === null, 'W4: Rolle ohne frühere Buchung → null');

  // ================= W3: choose empty spool =================
  ok(w4B.body.tare === null && Array.isArray(w4B.body.tare_options), `W3: Leergewicht unbekannt → tare_options (${JSON.stringify(w4B.body.tare_options || []).slice(0, 100)})`);
  /** Is the suggestion {name, grams} valid? @param {any} o @returns {boolean} */
  const optionOk = (o) => Object.keys(o).sort().join() === 'grams,name' && [...o.name].length <= 32 && Number.isInteger(o.grams);
  const count = w4B.body.tare_options.length;
  ok(count >= 1 && count <= 6 && w4B.body.tare_options.every(optionOk), 'W3: höchstens 6 Vorschläge {name, grams}, Name ≤ 32 Zeichen');
  ok(w4B.bytes <= 1000, `W3: Antwort ≤ 1 KB (${w4B.bytes})`);
  const selected = await dev('POST', 'scale', { grams: 600, spool_id: B.id, tare_g: 212 });
  ok(selected.body.tare === 212 && selected.body.net === 388 && selected.body.tare_options === undefined && (await spool(B.id)).tare_g === 212,
    `W3: tare_g 212 gespeichert, Rest 388 (${selected.body.tare}, ${selected.body.net})`);
  const over = await dev('POST', 'scale', { grams: 600, spool_id: B.id, tare_g: 50 });
  ok(over.body.tare === 212 && (await spool(B.id)).tare_g === 212, 'W3: ein bekanntes Leergewicht überschreibt die Waage nicht');
  const C = await fresh({ manufacturer: 'Yyy Exotisch', material: 'PLA', color: 'Grün' });
  for (const wrong of [0, -5, 1001, 'abc', 1e9]) {
    const r = await dev('POST', 'scale', { grams: 600, spool_id: C.id, tare_g: wrong });
    ok(r.body.tare === null && (await spool(C.id)).tare_g == null, `W3: tare_g ${JSON.stringify(wrong)} wird nicht übernommen`);
  }

  // ================= W7: log nothing without a chip =================
  const before = lines();
  const without = await dev('POST', 'scale', { grams: 321 });
  const unchanged = without.status === 200 && without.body.logged === false && without.body.line2 === 'Rolle wählen' && lines() === before;
  ok(unchanged, `W7: Messung ohne Chip nicht protokolliert (${lines() - before} neue Zeilen)`);
  const unknownChip = await dev('POST', 'scale', { grams: 321, uid: '04A1B2C3D4E5F6A7' });
  ok(unknownChip.body.known === false && lines() === before + 1, 'W7: unbekannter Chip wird weiter protokolliert (zum Zuordnen)');

  // ================= W6: printer status (without printers: nothing) =================
  ok(w4.body.printing === undefined, 'W6: kein laufender Druck → kein Feld printing');
  // Roll is in the AMS of a printer that is not printing: request goes through (printer connections are looked up only at call time)
  const unit = Number(db.prepare("INSERT INTO ams_units (name, type, slots, printer_id) VALUES ('Test-AMS', 'AMS 2 Pro', 4, 1)").run().lastInsertRowid);
  db.prepare('UPDATE spools SET ams_unit_id = ?, ams_slot = 1 WHERE id = ?').run(unit, A.id);
  const imAms = await dev('POST', 'scale', { grams: 600, spool_id: A.id });
  ok(imAms.status === 200 && imAms.body.known === true && imAms.body.printing === undefined, `W6: Rolle im AMS, Drucker druckt nicht → 200 ohne printing (${imAms.status})`);
  db.prepare('UPDATE spools SET ams_unit_id = NULL, ams_slot = NULL WHERE id = ?').run(A.id);

  // ================= stock weighing =================
  const place = 'Regal 2 · Fach 3';
  ok((await call('POST', 'scale/wait', { spool_id: A.id })).status === 403, 'Lager-Wiegen ab Werk aus: scale/wait → 403');
  ok((await call('PUT', 'scale/config', { stock: true })).body.stock === true, 'Schalter „Lager-Wiegen“ eingeschaltet');
  ok((await call('POST', 'scale/wait', { spool_id: 999999 })).body.error === 'Rolle nicht gefunden', 'Auftrag für unbekannte Rolle abgelehnt');
  const order = await call('POST', 'scale/wait', { spool_id: A.id, place: place });
  ok(order.status === 200 && order.body.wait && order.body.wait.id === A.id && order.body.wait.place === place, 'Lager-Wiegen: App wartet auf Rolle A');
  const pend = await dev('POST', 'scale/pending', {});
  ok(pend.status === 200 && pend.body.wait.id === A.id && pend.body.wait.place === place && pend.bytes <= 1000 && !('spool' in pend.body),
    'Lager-Wiegen: Waage fragt „pending“ und sieht Rolle und Platz');
  const wrongSpool = await dev('POST', 'scale', { grams: 600, spool_id: B.id });
  ok(wrongSpool.body.wait && wrongSpool.body.wait.id === A.id && wrongSpool.body.booked === false,
    'Lager-Wiegen: andere Rolle aufgelegt → Hinweis auf die gesuchte, nichts gebucht');
  ok((await call('POST', 'scale/wait', { spool_id: A.id, place: place })).status === 200, 'Auftrag erneut gesetzt');
  const richtig = await dev('POST', 'scale', { grams: 640, spool_id: A.id });
  ok(richtig.body.booked === true && richtig.body.net === 440 && (await spool(A.id)).remaining_g === 440 && richtig.body.place === place && /Regal 2/.test(richtig.body.line2),
    `Lager-Wiegen: richtige Rolle → gebucht (auch ohne „sofort übernehmen“), Platz angezeigt (${richtig.body.line2})`);
  ok((await dev('POST', 'scale/pending', {})).body.wait === null, 'Lager-Wiegen: Auftrag danach erledigt');
  const repeated = await dev('POST', 'scale', { grams: 630, spool_id: A.id });
  ok(repeated.body.booked === false && (await spool(A.id)).remaining_g === 440, 'Lager-Wiegen: ohne Auftrag wird nicht automatisch gebucht');
  // Empty weight unknown: the job stays until the scale has chosen an empty weight
  await call('POST', 'scale/wait', { spool_id: C.id, place: 'Kiste' });
  const withoutTare = await dev('POST', 'scale', { grams: 500, spool_id: C.id });
  ok(withoutTare.body.booked === false && withoutTare.body.tare_options && (await dev('POST', 'scale/pending', {})).body.wait.id === C.id,
    'Lager-Wiegen: Leergewicht fehlt → Vorschläge, Auftrag bleibt');
  const withTare = await dev('POST', 'scale', { grams: 500, spool_id: C.id, tare_g: 190 });
  ok(withTare.body.booked === true && withTare.body.net === 310 && (await spool(C.id)).remaining_g === 310 && (await dev('POST', 'scale/pending', {})).body.wait === null,
    'Lager-Wiegen: Leergewicht gewählt → gebucht, Auftrag erledigt');
  await call('POST', 'scale/wait', { spool_id: A.id });
  await call('POST', 'scale/wait', { spool_id: null });
  ok((await call('GET', 'scale/wait')).body.wait === null, 'Auftrag lässt sich löschen');
  await call('POST', 'scale/wait', { spool_id: A.id });
  await call('PUT', 'scale/config', { stock: false });
  ok((await dev('POST', 'scale/pending', {})).body.wait === null, 'Lager-Wiegen aus: Auftrag verfällt, Waage sieht nichts mehr');
  ok((await call('GET', 'scale/wait')).status === 403, 'Lager-Wiegen aus: scale/wait → 403');

  // ================= off again: all closed =================
  await call('PUT', 'scale/config', { level2: false });
  const poll = await dev('POST', 'scale/pending', {});
  ok(poll.status === 200 && poll.body.wait === null && poll.body.rest === null, `Stufe 2 aus, „Rest wiegen“ an: pending bleibt offen (${poll.status})`);
  await call('PUT', 'scale/config', { rest: false });
  for (const [m, p] of [['POST', 'scale/recent'], ['POST', 'scale/pending'], ['POST', `scale/${gew.body.id}/book`]]) {
    const r = await dev(m, p, {});
    ok(r.status === 401, `wieder aus: ${m} ${p} → 401 (${r.status})`);
  }
  const again = await dev('POST', 'scale', { grams: 700, spool_id: A.id });
  ok(again.body.known === false, 'wieder aus: spool_id wird ignoriert');
  const level1 = await dev('POST', 'scale', { grams: 700, uid: '04A1B2C3D4E5F6', url: `http://x/S/${A.id}` });
  ok(!('prev_net' in level1.body), 'wieder aus: Antwort ohne Stufe-2-Felder (wie Stufe 1)');
  db.close();
} catch (err) {
  ok(false, `Abbruch: ${err.stack || err.message}`);
} finally {
  s.stop();
}
