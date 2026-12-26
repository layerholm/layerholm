// Flow of a print wish from the workshop's point of view (lib/printing/print-wishes.js, lib/guests/wish-state.js). Since M9 guests change and answer their wishes only
// in the gateway; the app sees only the result, which is written to the database here as when collecting from the gateway (guestCreate, withDb).
// - "What for?" returns the matching materials from stock per purpose (first = recommendation, "bitte beraten" empty);
// - query from the workshop, answer from the guest -> wish "changed" (red number counts new + changed); "Gesehen" lowers the number, the wish stays open;
//   "Annehmen" removes the marker;
// - queue: entry knows its wish (link), linking a sliced file replaces the placeholder, done -> wish printed;
// - "Gedruckt" on the wish ticks off its entries in the queue;
// - message history: workshop under its workshop name, guest under their name, chronological;
// - create a project afterwards; read state of the workshop.
import crypto from 'node:crypto';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { ok, startServer, client, guestCreate } from './helpers.mjs';

const s = await startServer();
const call = client(s.H);
const PW = crypto.randomBytes(9).toString('hex');

/**
 * Read or change the database of the running app.
 * @template T
 * @param {(db: DatabaseSync) => T} fn
 * @returns {T}
 */
function withDb(fn) {
  const db = new DatabaseSync(path.join(s.data, 'layerholm.db'));
  try { db.exec('PRAGMA busy_timeout = 5000'); return fn(db); } finally { db.close(); }
}
/**
 * Number of the red marker for an account.
 * @param {string} who
 * @returns {Promise<number>}
 */
const number = async (who = 'a') => (await call('GET', 'wishes/count', undefined, who)).body.open;
/**
 * Wish from the list of an account.
 * @param {number} id
 * @param {string} who
 * @returns {Promise<Record<string, any>>}
 */
const wish = async (id, who = 'a') => (await call('GET', 'wishes', undefined, who)).body.items.find((w) => w.id === id);
/**
 * Answer of the guest as the collection from the gateway records it: message in the history, wish "changed".
 * @param {number} id Wish
 * @param {string} text message
 * @returns {void}
 */
function guestReplies(id, text) {
  withDb((db) => {
    // The clock of the test process can lag the server's by a millisecond (Windows): so the guest's answer is never before the last message
    const last = db.prepare('SELECT MAX(created_at) AS t FROM wish_messages WHERE wish_id = ?').get(id)?.t;
    let t = new Date().toISOString();
    if (last && t <= last) t = new Date(Date.parse(last) + 1).toISOString();
    db.prepare("INSERT INTO wish_messages (wish_id, sender, text, created_at) VALUES (?, 'guest', ?, ?)").run(id, text, t);
    db.prepare("UPDATE wishes SET status = 'changed', guest_hint = 'answer', seen = 0, updated_at = ? WHERE id = ?").run(t, id);
  });
}

try {
  await call('POST', 'auth/setup', { name: 'chef', password: PW });
  const st = (await call('GET', 'settings')).body;
  await call('PUT', 'settings', { biz_name: 'Testwerkstatt', ui: { ...(st.ui || {}), features: { ...((st.ui || {}).features || {}), wishes: true,
    queue: true } } });
  for (const [material, color] of [['PLA', 'Rot'], ['PLA Matte', 'Weiß'], ['PETG', 'Schwarz'], ['ASA', 'Grau'], ['TPU', 'Blau']]) {
    await call('POST', 'spools', { manufacturer: 'Test', material, color, weight_g: 1000, price: 20 });
  }
  await call('POST', 'users', { name: 'shop', password: PW, role: 'workshop' });
  await call('POST', 'auth/login', { name: 'shop', password: PW }, 'shop');
  const anna = guestCreate(s.data, 'anna', [{ title: 'Birdhouse', link: 'https://makerworld.com/de/models/1', purpose: 'outdoor', material: 'ASA' }]);
  const w = { id: anna.wishIds[0] };

  // ---- 1. What for -> matching materials ----
  const opt = (await call('GET', 'wishes/options')).body;
  const fitting = (key) => (opt.purposes.find((z) => z.key === key) || {}).fitting;
  ok(JSON.stringify(fitting('outdoor')) === '["ASA","PETG"]', `draußen: ASA empfohlen, dann PETG (${JSON.stringify(fitting('outdoor'))})`);
  ok(JSON.stringify(fitting('decor')) === '["PLA","PLA Matte"]', 'Deko: PLA und PLA Matte (Grundart)');
  ok(JSON.stringify(fitting('heat')) === '["ASA"]' && fitting('advice').length === 0, 'hitzefest nur Vorhandenes (ASA), „bitte beraten“ leer');

  // ---- 2. Query, answer of the guest, "changed" and red number ----
  ok(await number() === 1 && await number('shop') === 1, 'neuer Wunsch: rote Zahl 1 (Admin und Werkstatt)');
  await call('POST', `wishes/${w.id}/question`, { text: 'Welche Größe?' });
  ok(await number() === 0, 'Rückfrage gestellt: wartet auf den Gast, keine rote Zahl');
  guestReplies(w.id, '20 cm hoch <b>bitte</b>');
  const adminVisibility = await wish(w.id);
  const history = adminVisibility.messages.map((m) => `${m.sender}|${m.name}|${m.text}`);
  ok(JSON.stringify(history) === JSON.stringify(['workshop|Testwerkstatt|Welche Größe?', 'guest|anna|20 cm hoch <b>bitte</b>'])
    && adminVisibility.messages.every((m) => m.created_at) && adminVisibility.guest_hint === 'answer',
    `Verlauf: Werkstattname statt Admin, Gast mit Namen, chronologisch (${JSON.stringify(history)})`);
  ok(!JSON.stringify(adminVisibility.messages).includes('chef'), 'Admin-Name steht nirgends im Verlauf');
  ok(await number() === 1, 'rote Zahl zählt geänderte Wünsche');
  /** The open card reports the guest's messages as read, as the page does at the first touch. */
  const read = () => call('PUT', `wishes/${w.id}`, { read_until: true });
  // "Gesehen" lowers the number, the wish stays open
  await read();
  ok(await number() === 1, 'Nachricht gelesen, Änderung noch nicht gesehen: zählt weiter');
  const seen = await call('PUT', `wishes/${w.id}`, { seen: true });
  ok(seen.body.status === 'changed' && seen.body.seen === 1 && seen.body.guest_hint === null && await number() === 0,
    `Admin „Gesehen“: zählt nicht mehr, bleibt „Geändert“ (Zahl ${await number()})`);
  ok((await call('GET', 'wishes')).body.items.some((x) => x.id === w.id && x.status === 'changed'), 'gesehener Wunsch bleibt in der Liste');
  const newWish = guestCreate(s.data, 'bob', [{ title: 'Nur neu' }]).wishIds[0];
  ok((await call('PUT', `wishes/${newWish}`, { seen: true })).status === 400, '„Gesehen“ nur an geänderten Wünschen');
  await call('PUT', `wishes/${newWish}`, { status: 'rejected' });
  guestReplies(w.id, 'Und bitte in Grau');
  const again = await wish(w.id);
  ok(again.status === 'changed' && !again.seen && await number() === 1, 'Gast ändert erneut: wieder „Geändert“ und zählt wieder');
  await read();
  const plan = await call('POST', `wishes/${w.id}/plan`);
  ok(plan.body.status === 'accepted' && plan.body.guest_hint === null && await number() === 0, 'angenommen: Markierung weg, rote Zahl 0');
  const toAssumption = (await call('POST', `wishes/${w.id}/question`, { text: 'Kommt Freitag' })).body;
  ok(toAssumption.status === 'accepted', 'Nachricht der Werkstatt nach der Annahme ändert den Stand nicht');

  // ---- 3. Queue: link, link file, printed ----
  const note = withDb((db) => db.prepare('SELECT id, wish_id, file, name FROM planned_prints WHERE wish_id = ?').get(w.id));
  ok(note && !note.file, 'Merkposten in der Warteschlange gehört zum Wunsch');
  ok(!/anna/i.test(note.name), `Merkposten ohne Gastnamen (${note.name}) – geht per /warteschlange an Telegram (K6-9)`);
  const fit = (await call('GET', 'queue/fit')).body;
  const entry = fit.find((q) => q.id === note.id);
  ok(entry && entry.wish && entry.wish.id === w.id && entry.wish.link === 'https://makerworld.com/de/models/1', 'Eintrag zeigt Wunsch und Link');
  const withFile = withDb((db) => Number(db.prepare("INSERT INTO planned_prints (name, qty, filaments, created_at, file) VALUES ('Birdhouse', 2, '[]', ?, 'x-bird.gcode.3mf')")
    .run(new Date().toISOString()).lastInsertRowid));
  ok((await call('POST', `wishes/${w.id}/printfile`, { planned_ids: [note.id] })).status === 400, 'Merkposten ohne Datei ist keine Druckdatei');
  const linked = await call('POST', `wishes/${w.id}/printfile`, { planned_ids: [withFile] });
  const after = withDb((db) => db.prepare('SELECT id, file FROM planned_prints WHERE wish_id = ?').all(w.id));
  ok(linked.status === 200 && after.length === 1 && after[0].id === withFile && linked.body.planned_id === withFile,
    'Datei verknüpft, Merkposten entfernt');
  ok((await wish(w.id)).status === 'accepted', 'vor dem Druck: angenommen');
  await call('PUT', `planned/${withFile}`, { done: true });
  const printed = await wish(w.id);
  ok(printed.status === 'printed' && printed.status_label === 'Gedruckt', `Eintrag erledigt → Wunsch „Gedruckt“ (${printed.status})`);

  // "Gedruckt" on the wish (printed without the queue) ticks off the placeholder
  const w2 = { id: guestCreate(s.data, 'carl', [{ title: 'Haken' }]).wishIds[0] };
  await call('POST', `wishes/${w2.id}/plan`);
  await call('PUT', `wishes/${w2.id}`, { status: 'printed' });
  ok(withDb((db) => db.prepare('SELECT done FROM planned_prints WHERE wish_id = ?').get(w2.id).done) === 1, '„Gedruckt“ am Wunsch hakt den Eintrag ab');

  // ---- 4. Withdrawn (state from the gateway): project and entries stay, the reconciliation resets nothing ----
  const w6 = { id: guestCreate(s.data, 'dora', [{ title: 'Doch nicht' }]).wishIds[0] };
  await call('POST', `wishes/${w6.id}/plan`);
  const w6projekt = (await call('POST', `wishes/${w6.id}/project`)).body.project_id;
  const w6plan = withDb((db) => db.prepare('SELECT COUNT(*) AS n FROM planned_prints WHERE wish_id = ?').get(w6.id).n);
  withDb((db) => db.prepare("UPDATE wishes SET status = 'withdrawn' WHERE id = ?").run(w6.id));
  ok(withDb((db) => db.prepare('SELECT id FROM projects WHERE id = ?').get(w6projekt))
    && withDb((db) => db.prepare('SELECT COUNT(*) AS n FROM planned_prints WHERE wish_id = ?').get(w6.id).n) === w6plan,
    'Zurückziehen löscht weder Projekt noch Einträge der Warteschlange');
  ok((await wish(w6.id)).status === 'withdrawn', 'der Abgleich setzt den Wunsch nicht zurück auf angenommen');
  ok((await call('POST', `wishes/${w6.id}/project`)).status === 201, 'bestehendes Projekt bleibt erreichbar');

  // ---- 5. after "Annehmen" create a project afterwards (board) ----
  const w8 = { id: guestCreate(s.data, 'emil', [{ title: 'Erst Warteschlange' }]).wishIds[0] };
  await call('POST', `wishes/${w8.id}/plan`);
  const addendum = await call('POST', `wishes/${w8.id}/project`);
  ok(addendum.status === 201 && addendum.body.project_id, 'nach „Annehmen“ lässt sich das Projekt nachträglich anlegen');
  const w8neu = await wish(w8.id);
  ok(w8neu.status === 'accepted' && w8neu.project_id === addendum.body.project_id, 'Wunsch bleibt angenommen und kennt sein Projekt');
  ok(withDb((db) => db.prepare('SELECT COUNT(*) AS n FROM planned_prints WHERE wish_id = ?').get(w8.id).n) >= 1, 'Eintrag in der Warteschlange bleibt');
  await call('PUT', `wishes/${w8.id}`, { status: 'printed' });
  ok((await call('POST', `wishes/${w8.id}/project`)).body.project_id === addendum.body.project_id, 'zweites Anlegen liefert dasselbe Projekt');
  const w9 = { id: guestCreate(s.data, 'fritz', [{ title: 'Abgelehnt' }]).wishIds[0] };
  await call('PUT', `wishes/${w9.id}`, { status: 'rejected' });
  ok((await call('POST', `wishes/${w9.id}/project`)).status === 400 && (await wish(w9.id)).status === 'rejected', 'abgelehnter Wunsch wird nicht stillschweigend ein Projekt');
  ok((await wish(w9.id)).reject_reason === null, 'Ablehnen ohne Grund: kein Grund gespeichert (wie bisher)');

  // ---- 5a. l12d3-2: reject with an optional reason for the guest ----
  const wr = { id: guestCreate(s.data, 'hanna', [{ title: 'Mit Grund' }]).wishIds[0] };
  const rejected = await call('PUT', `wishes/${wr.id}`, { status: 'rejected', reason: '  Passt nicht zu meinen Druckern  ' });
  ok(rejected.status === 200 && rejected.body.status === 'rejected' && rejected.body.reject_reason === 'Passt nicht zu meinen Druckern',
    `Ablehnen mit Grund: gespeichert und beschnitten (${rejected.body.reject_reason})`);
  ok((await wish(wr.id)).reject_reason === 'Passt nicht zu meinen Druckern', 'der Grund steht in der Liste');
  await call('PUT', `wishes/${wr.id}`, { answer: 'Nur eine Notiz' });
  ok((await wish(wr.id)).reject_reason === 'Passt nicht zu meinen Druckern', 'Speichern ohne Stand lässt den Grund stehen');
  const longReason = await call('PUT', `wishes/${wr.id}`, { status: 'rejected', reason: 'x'.repeat(900) });
  ok(longReason.body.reject_reason.length === 500, `Grund auf 500 Zeichen begrenzt (${longReason.body.reject_reason.length})`);
  ok((await call('PUT', `wishes/${wr.id}`, { status: 'rejected', reason: { a: 1 } })).body.reject_reason === null, 'ein Objekt ist kein Grund (nie „[object Object]“)');
  await call('PUT', `wishes/${wr.id}`, { status: 'rejected', reason: 'Zu groß' });
  const reopened = await call('PUT', `wishes/${wr.id}`, { status: 'accepted', reason: 'gilt nur beim Ablehnen' });
  ok(reopened.body.reject_reason === null, 'jeder andere Stand nimmt den Grund weg, auch wenn einer mitgeschickt wird');
  const stored = withDb((db) => db.prepare('SELECT reject_reason FROM wishes WHERE id = ?').get(wr.id));
  ok(stored.reject_reason === null, 'auch in der Datenbank');

  // ---- 5b. l12d2-3: the quantity of the wish goes into the project; l12d2-2: "Abgeholt" on the wish hands over the project and updates the board ----
  const wq = { id: guestCreate(s.data, 'gitta', [{ title: 'Zwei Vasen', qty: 2 }, { title: 'Eine Vase', qty: 1 }]).wishIds };
  const pq = (await call('POST', `wishes/${wq.id[0]}/project`)).body.project_id;
  const pe = (await call('POST', `wishes/${wq.id[1]}/project`)).body.project_id;
  /** Project with the fields the wish changes. @param {number} id @returns {Record<string, any>} */
  const row = (id) => withDb((db) => db.prepare('SELECT stage, closed, handover, quote_qty FROM projects WHERE id = ?').get(id));
  ok(row(pq).quote_qty === 2 && row(pe).quote_qty === null, 'Wunsch „× 2“: Stückzahl 2 im Projekt, bei einem Stück bleibt das Feld leer');
  await call('PUT', `wishes/${wq.id[0]}`, { status: 'collected' });
  ok(row(pq).stage === 'delivered' && row(pq).handover === 'collected' && row(pq).closed === 1, '„Abgeholt“ am Wunsch: Projekt übergeben (abgeholt) und abgeschlossen');
  ok(row(pe).stage === 'request' && row(pe).closed === 0, 'ein anderer Wunsch lässt sein Projekt unberührt');
  withDb((db) => db.prepare('UPDATE projects SET price_agreed = 50, paid = 0 WHERE id = ?').run(pe));
  await call('PUT', `wishes/${wq.id[1]}`, { status: 'collected' });
  ok(row(pe).stage === 'delivered' && row(pe).closed === 0, 'mit offenem Preis steht das Projekt auf „Abgeholt“, bleibt aber ohne Bezahlung offen');

  // ---- 6. Read state of the workshop: "neu" = message from the guest ----
  const w5 = { id: guestCreate(s.data, 'gerd', [{ title: 'Lesestand' }]).wishIds[0] };
  await call('POST', `wishes/${w5.id}/question`, { text: 'Frage 1' });
  ok((await wish(w5.id)).unread_messages === 0, 'Werkstatt: eigene Nachrichten sind nie „neu“');
  guestReplies(w5.id, 'Antwort von Gerd');
  let a5 = await wish(w5.id);
  ok(a5.unread_messages === 1 && a5.messages.at(-1).unread, 'Werkstatt sieht die Antwort des Gasts als neu');
  const numberBefore = await number();
  a5 = (await call('PUT', `wishes/${w5.id}`, { read_until: true })).body;
  ok(a5.unread_messages === 0 && a5.status === 'changed' && !a5.seen && a5.guest_hint === 'answer' && await number() === numberBefore,
    'Werkstatt liest: nichts mehr neu, bleibt „Geändert“, nicht „gesehen“, Hinweis und rote Zahl bleiben (das ändert nur „Gesehen“)');
  // Workshop message as a question or info
  const info = await call('POST', `wishes/${w5.id}/question`, { text: 'Nur zur Info: Drucker läuft gerade', kind: 'info' });
  ok(info.status === 200 && info.body.status === 'changed', 'Info: der Stand bleibt „Geändert“');
  ok((await call('POST', `wishes/${w5.id}/question`, { text: 'x', kind: 'command' })).status === 400, 'unbekannte Art: 400');
  const question = await call('POST', `wishes/${w5.id}/question`, { text: 'Welche Farbe genau?', kind: 'question' });
  ok(question.body.status === 'query', 'Frage: Stand „Rückfrage“');
} catch (err) {
  ok(false, `Abbruch: ${err.stack}`);
} finally {
  const errs = s.log().split('\n').filter((x) => /TypeError|ReferenceError|SyntaxError/.test(x));
  ok(!errs.length, `keine Programmfehler im Log${errs.length ? `: ${errs.slice(0, 3).join(' | ')}` : ''}`);
  s.stop();
}
