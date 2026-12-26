// Three small features (owner's decisions 15.12.2026), building blocks individually; the chain with a real gateway is checked by tests/feat3-gateway-test.mjs.
// - l12d3-6: a wish that becomes "gedruckt" sets its project to "fertig" (forward only, only at the moment of the change, never as a standing rule);
// - l12d3-4: the workshop's question after acceptance carries art "frage", the gateway reports "Antwort erwartet" until the guest writes; the guest page shows it;
//   an older gateway that rejects the field gets the question without art (nothing is lost);
// - l12d3-5: command account_create_invitation with "ersetzen" blocks the guest's old links and rejects an account.
// Every claim has a counter-check in the same test (without the fix it would be red).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { createGatewayWishes } from '../../layerholm/lib/gateway/gateway-wishes.js';
import { createWishSend } from '../../layerholm/lib/gateway/gateway-wish-send.js';
import { messageSave } from '../../layerholm/lib/guests/wish-history.js';
import { createStockWorkshopTables } from '../../layerholm/lib/inventory/stock-workshop-tables.js';
import { createWishState, projectFinish, projectReopen } from '../../layerholm/lib/guests/wish-state.js';
import { createGuestRenewal } from '../../layerholm/lib/gateway/gateway-guest-renew.js';
import { createMessages } from '../../layerholm/gateway/lib/wish-messages.js';
import { RequestError } from '../../layerholm/gateway/lib/sync.js';
import { detail, gateway, guestPage, texts } from './wish-gateway.helpers.mjs';

/** Placeholder: does nothing. @returns {void} */
function noop() { /* nothing to do */ }
/** Error class as in the app. */
class Failure extends Error { constructor(status, text) { super(text); this.status = status; } }

/**
 * In-memory app database with the real schema of wishes, projects and the queue.
 * @returns {any}
 */
function appDb() {
  const db = new DatabaseSync(':memory:');
  db.exec(`CREATE TABLE planned_prints (id INTEGER PRIMARY KEY AUTOINCREMENT, name TEXT, qty INTEGER DEFAULT 1, filaments TEXT, created_at TEXT, wish_id INTEGER,
      model_id INTEGER, file TEXT, done INTEGER DEFAULT 0);
    CREATE TABLE projects (id INTEGER PRIMARY KEY AUTOINCREMENT, name TEXT, notes TEXT, stage TEXT, closed INTEGER DEFAULT 0, handover TEXT, quote_qty INTEGER,
      paid INTEGER DEFAULT 0, price_agreed REAL, invoice_no TEXT, stage_before_finish TEXT);
    CREATE TABLE prints (id INTEGER PRIMARY KEY, project_id INTEGER);`);
  createStockWorkshopTables(db);
  createGatewayWishes({ db, gateway: () => null, notify: noop, log: noop }).onDeleted('zzzzzzzzzzzz');
  return db;
}
/**
 * Wish with a project of stage `stage` and one entry in the queue (done = 0 or 1).
 * @param {any} db
 * @param {string|null} stage
 * @param {number} done
 * @returns {{ wish: number, project: number }}
 */
function wishWithProject(db, stage, done = 0) {
  const project = Number(db.prepare('INSERT INTO projects (name, stage) VALUES (?, ?)').run('Vase', stage).lastInsertRowid);
  const wish = Number(db.prepare(`INSERT INTO wishes (user_id, user_name, title, qty, status, project_id, created_at, updated_at)
    VALUES (7, 'Anna', 'Vase', 1, 'accepted', ?, 'x', 'x')`).run(project).lastInsertRowid);
  db.prepare("INSERT INTO planned_prints (name, qty, filaments, created_at, wish_id, done) VALUES ('🙋 Vase', 1, '[]', 'x', ?, ?)").run(wish, done);
  return { wish, project };
}
/** Stage of a project. @param {any} db @param {number} id @returns {string|null} */
const stageOf = (db, id) => db.prepare('SELECT stage FROM projects WHERE id = ?').get(id).stage;
/** State of a wish. @param {any} db @param {number} id @returns {string} */
const statusOf = (db, id) => db.prepare('SELECT status FROM wishes WHERE id = ?').get(id).status;

test('projectFinish: anfrage, angebot und druck springen auf fertig; fertig, geliefert und abgeschlossene bleiben; ohne Projekt nichts (Gegenprobe je Fall)', () => {
  const db = appDb();
  for (const stage of ['request', 'quote', 'printing', null]) {
    const { wish, project } = wishWithProject(db, stage);
    assert.equal(projectFinish(db, wish), true, `${stage}: bewegt`);
    assert.equal(stageOf(db, project), 'finished', `${stage}: jetzt fertig`);
  }
  const done = wishWithProject(db, 'delivered');
  assert.equal(projectFinish(db, done.wish), false, 'geliefert: bleibt');
  assert.equal(stageOf(db, done.project), 'delivered');
  const closed = wishWithProject(db, 'printing');
  db.prepare('UPDATE projects SET closed = 1 WHERE id = ?').run(closed.project);
  assert.equal(projectFinish(db, closed.wish), false, 'abgeschlossen: bleibt');
  assert.equal(stageOf(db, closed.project), 'printing');
  const none = Number(db.prepare(`INSERT INTO wishes (user_id, user_name, title, qty, status, created_at, updated_at)
    VALUES (7, 'A', 'T', 1, 'accepted', 'x', 'x')`).run().lastInsertRowid);
  assert.equal(projectFinish(db, none), false, 'ohne Projekt: nichts');
  const lone = Number(db.prepare("INSERT INTO projects (name, stage) VALUES ('Lone', 'printing')").run().lastInsertRowid);
  projectFinish(db, none);
  assert.equal(stageOf(db, lone), 'printing', 'ein Projekt ohne Wunsch bleibt unberührt');
});

test('Abgleich: alle Einträge der Warteschlange erledigt → Wunsch gedruckt und Projekt fertig; von Hand zurückgestellt bleibt es (kein ständiger Abgleich)', () => {
  const db = appDb();
  const state = createWishState({ db, HttpError: /** @type {any} */ (Failure), transaction: (fn) => fn() });
  const open = wishWithProject(db, 'printing', 0), done = wishWithProject(db, 'printing', 1);
  state.reconcile();
  assert.equal(statusOf(db, open.wish), 'accepted', 'ein Eintrag offen: nichts passiert');
  assert.equal(stageOf(db, open.project), 'printing', 'Gegenprobe: das Projekt bleibt, wo es ist');
  assert.equal(statusOf(db, done.wish), 'printed');
  assert.equal(stageOf(db, done.project), 'finished', 'der Wunsch wurde gedruckt: das Projekt steht auf fertig');
  db.prepare("UPDATE projects SET stage = 'printing' WHERE id = ?").run(done.project);
  state.reconcile();
  state.reconcile();
  assert.equal(stageOf(db, done.project), 'printing', 'von Hand auf „In Druck“ gestellt: bleibt stehen, auch nach weiteren Abgleichen');
});

test('„Gedruckt“ am Wunsch: eintraegeErledigt zieht das Projekt nur beim Wechsel mit (Gegenprobe: war er schon gedruckt, bleibt ein zurückgestelltes Projekt)', () => {
  const db = appDb();
  const state = createWishState({ db, HttpError: /** @type {any} */ (Failure), transaction: (fn) => fn() });
  const { wish, project } = wishWithProject(db, 'request');
  state.entriesDone(wish, false);
  assert.equal(stageOf(db, project), 'request', 'ohne Wechsel: das Projekt bleibt');
  state.entriesDone(wish, true);
  assert.equal(stageOf(db, project), 'finished', 'beim Wechsel: fertig');
});

test('projectReopen (F1): Wunsch zurückgesetzt → Projekt auf die Stufe vor „Fertig“; nur wenn projectFinish es bewegt hat (Gegenprobe je Fall)', () => {
  const db = appDb();
  for (const stage of ['request', 'quote', 'printing', null]) {
    const { wish, project } = wishWithProject(db, stage);
    projectFinish(db, wish);
    assert.equal(projectReopen(db, wish), true, `${stage}: zurück`);
    assert.equal(stageOf(db, project), stage ?? 'request', `${stage}: auf der alten Stufe (ohne Stufe zählt es als Anfrage, wie auf der Tafel)`);
    assert.equal(projectReopen(db, wish), false, `${stage}: ein zweites Mal geschieht nichts`);
  }
  const hand = wishWithProject(db, 'printing');
  db.prepare("UPDATE projects SET stage = 'finished' WHERE id = ?").run(hand.project);
  assert.equal(projectFinish(db, hand.wish), false, 'von Hand auf fertig gestellt: projectFinish rührt es nicht an');
  assert.equal(projectReopen(db, hand.wish), false, 'ohne gemerkte Stufe (nicht von projectFinish bewegt): bleibt auf fertig');
  assert.equal(stageOf(db, hand.project), 'finished');
  const moved = wishWithProject(db, 'printing');
  projectFinish(db, moved.wish);
  db.prepare("UPDATE projects SET stage = 'quote', stage_before_finish = NULL WHERE id = ?").run(moved.project);
  assert.equal(projectReopen(db, moved.wish), false, 'seitdem von Hand geändert (die Marke ist weg): unangetastet');
  assert.equal(stageOf(db, moved.project), 'quote');
  const none = Number(db.prepare(`INSERT INTO wishes (user_id, user_name, title, qty, status, created_at, updated_at)
    VALUES (7, 'A', 'T', 1, 'printed', 'x', 'x')`).run().lastInsertRowid);
  assert.equal(projectReopen(db, none), false, 'ohne Projekt: nichts');
});

test('projectReopen (F1): Rechnung, Zahlung, Übergabe oder Abschluss am Projekt lassen es auf „Fertig“ stehen (Gegenprobe: ohne diese Merkmale geht es zurück)', () => {
  const db = appDb();
  db.exec('CREATE TABLE invoices (id INTEGER PRIMARY KEY, no TEXT, project_id INTEGER)');
  const cases = { 'Rechnung am Projekt': "invoice_no = 'R-1'", paid: 'paid = 1', handed_over: "handover = 'collected'", closed: 'closed = 1' };
  for (const [name, set] of Object.entries(cases)) {
    const { wish, project } = wishWithProject(db, 'printing');
    projectFinish(db, wish);
    db.prepare(`UPDATE projects SET ${set} WHERE id = ?`).run(project);
    assert.equal(projectReopen(db, wish), false, `${name}: bleibt`);
    assert.equal(stageOf(db, project), 'finished', `${name}: noch fertig`);
  }
  const cancelled = wishWithProject(db, 'printing');
  projectFinish(db, cancelled.wish);
  db.prepare("INSERT INTO invoices (no, project_id) VALUES ('S-1', ?)").run(cancelled.project);
  assert.equal(projectReopen(db, cancelled.wish), false, 'ein Beleg (auch Storno) in der Belegtabelle: bleibt');
  const clean = wishWithProject(db, 'printing');
  projectFinish(db, clean.wish);
  assert.equal(projectReopen(db, clean.wish), true, 'ohne diese Merkmale geht es zurück');
  assert.equal(stageOf(db, clean.project), 'printing');
});

test('Abholen am Wunsch (projektUebergeben) vergisst die gemerkte Stufe; Zurücksetzen danach lässt das gelieferte Projekt stehen', () => {
  const db = appDb();
  const state = createWishState({ db, HttpError: /** @type {any} */ (Failure), transaction: (fn) => fn() });
  const { wish, project } = wishWithProject(db, 'printing');
  projectFinish(db, wish);
  state.projectHandedOver(wish);
  assert.equal(stageOf(db, project), 'delivered');
  assert.equal(db.prepare('SELECT stage_before_finish AS v FROM projects WHERE id = ?').get(project).v, null, 'Marke weg');
  assert.equal(state.statusChanged(wish, 'printed', 'accepted'), undefined);
  assert.equal(stageOf(db, project), 'delivered');
});

/**
 * Sender with a gateway stub: requests are collected; whoever carries art "frage" can be rejected (older gateway).
 * @param {any} db
 * @param {{ refuse?: boolean }} [opt]
 * @returns {{ sender: ReturnType<typeof createWishSend>, sent: any[], logs: string[] }}
 */
function sender(db, opt = {}) {
  /** @type {any[]} */
  const sent = [], logs = [];
  /** Gateway stub. @param {any} f @returns {Promise<{ rev: number }>} */
  const post = async (f) => {
    if (opt.refuse && f.message && 'kind' in f.message) throw Object.assign(new Error('Feld nachricht.art ungültig.'), { status: 400 });
    sent.push(f);
    return { rev: 2 + sent.length };
  };
  return { sender: createWishSend({ db, client: /** @type {any} */ (() => ({ state: post })), retrieve: /** @type {any} */ (noop), log: (m) => logs.push(m) }), sent, logs };
}

test('Senden: eine Frage nach der Annahme trägt art „frage“, eine Info nicht; eine ältere Pforte bekommt sie ohne art (nichts geht verloren)', async () => {
  const db = appDb();
  const { wish } = wishWithProject(db, 'printing');
  db.prepare("UPDATE wishes SET gateway_ref = 'aaaaaaaaaaaa', gateway_rev = 1, gateway_msg_until = 0 WHERE id = ?").run(wish);
  messageSave(db, wish, 'workshop', 'Nur zur Info', 'x');
  messageSave(db, wish, 'workshop', 'Welche Farbe?', 'y', 'question');
  const { sender: s, sent } = sender(db);
  await s.dispatch();
  const messages = sent.filter((x) => x.message).map((x) => x.message);
  assert.deepEqual(messages.map((m) => [m.text, m.kind]), [['Nur zur Info', undefined], ['Welche Farbe?', 'question']]);
  assert.equal('kind' in messages[0], false, 'die Info bleibt byte-gleich wie vorher');

  const old = appDb();
  const same = wishWithProject(old, 'printing');
  old.prepare("UPDATE wishes SET gateway_ref = 'bbbbbbbbbbbb', gateway_rev = 1, gateway_msg_until = 0 WHERE id = ?").run(same.wish);
  messageSave(old, same.wish, 'workshop', 'Welche Farbe?', 'y', 'question');
  const refusing = sender(old, { refuse: true });
  await refusing.sender.dispatch();
  assert.deepEqual(refusing.sent.filter((x) => x.message).map((x) => x.message), [{ text: 'Welche Farbe?', app_msg_id: 1 }], 'ohne art angekommen');
  assert.ok(!refusing.logs.some((l) => / abgelehnt \(/.test(l)), 'und kein Eintrag über eine verlorene Nachricht');
  const count = refusing.sent.length;
  await refusing.sender.dispatch();
  assert.equal(refusing.sent.length, count, 'nicht noch einmal gesendet');
});

/** Gateway with a guest and a wish in state `state`; returns gateway, write service and account. @param {string} state @returns {any} */
function guestGateway(state) {
  const g = gateway({ quantity: 2 });
  g.sync.state({ ref: g.ref, state });
  return { ...g, messages: createMessages({ db: g.db, nowSec: () => 1_800_000_000 }), account: { kid: 'k-anna', name: 'Anna' } };
}
/** Message of the workshop to the gateway. @param {any} g @param {number} id @param {string} text @param {string} [kind] @returns {void} */
const sayToGuest = (g, id, text, kind) => { g.sync.state({ ref: g.ref, message: { text, app_msg_id: id, ...(kind ? { kind } : {}) } }); };

test('Pforte: art „frage“ ist erlaubt, andere Werte nicht; „Antwort erwartet“ gilt nur nach einer Frage, endet mit der Antwort und nie in abgeschlossenen Ständen', () => {
  const g = guestGateway('accepted');
  assert.equal(detail(g).answer_expected, false, 'ohne Nachricht: nein');
  sayToGuest(g, 1, 'Nur zur Info');
  assert.equal(detail(g).answer_expected, false, 'eine Info erwartet keine Antwort');
  assert.throws(() => g.sync.state({ ref: g.ref, message: { text: 'x', app_msg_id: 9, kind: 'threat' } }), RequestError, 'unbekannte Art: 400');
  assert.throws(() => g.sync.state({ ref: g.ref, message: { text: 'x', app_msg_id: 9, kind: 5 } }), RequestError);
  sayToGuest(g, 2, 'Passt Rot?', 'question');
  const asked = detail(g);
  assert.equal(asked.answer_expected, true, 'Frage: Antwort erwartet');
  assert.equal(asked.state, 'accepted', 'der Stand bleibt');
  assert.deepEqual(asked.messages.map((m) => m.kind), [undefined, 'question']);
  assert.deepEqual(Object.keys(asked.messages[1]).sort(), ['id', 'kind', 'sender', 'text', 'unread'], 'the question carries only kind, no time');
  g.messages.post(g.account, g.ref, { text: 'Rot bitte' });
  assert.equal(detail(g).answer_expected, false, 'der Gast hat geantwortet');
  sayToGuest(g, 3, 'Und die Größe?', 'question');
  assert.equal(detail(g).answer_expected, true, 'eine neue Frage: wieder erwartet');
  g.sync.state({ ref: g.ref, state: 'collected' });
  assert.equal(detail(g).answer_expected, false, 'abgeschlossen: keine Antwort mehr möglich, keine Erwartung');
  const done = guestGateway('finished');
  sayToGuest(done, 1, 'Wann holst du ab?', 'question');
  assert.equal(detail(done).answer_expected, true, 'auch in „fertig“');
  assert.equal(detail(done).state, 'finished');
});

test('Gast-Seite: „Antwort erwartet“ zeigt den Satz zur Frage im Stand „angenommen“, die Frage trägt den Absender „Werkstatt (Frage an dich)“', () => {
  const page = guestPage('guestStateArea');
  const base = { ref: 'a', state: 'accepted', state_text: 'Angenommen', parts_done: 0, parts_total: 0 };
  assert.ok(!texts(page.guestStateArea(base)).some((t) => t.includes('Frage an dich')), 'ohne Marke: kein Satz');
  assert.ok(texts(page.guestStateArea({ ...base, answer_expected: true })).some((t) => t.startsWith('Die Werkstatt hat eine Frage an dich')), 'mit Marke: der Satz');
  const { guestHistory } = guestPage('guestHistory');
  const list = texts(guestHistory([{ id: 1, by: 'workshop', text: 'Passt Rot?', unread: false, kind: 'question' }, { id: 2, by: 'workshop', text: 'Info', unread: false }]));
  assert.ok(list.includes('Werkstatt (Frage an dich)') && list.includes('Werkstatt'), 'Frage und Info unterscheiden sich im Absender');
});

test('Pforte, Befehl „ersetzen“: alle ungenutzten Links des Gasts sind gesperrt, der neue gilt; mit Konto gibt es keinen (409); ohne „ersetzen“ bleibt alles wie vorher', () => {
  const g = gateway();
  /** Hash stub. @param {string} c @returns {string} */
  const hash = (c) => c.repeat(64);
  /** Invitation command. @param {string} id @param {string} c @param {object} [extra] @returns {any} */
  const invite = (id, c, extra = {}) => g.commands.runCommand({ command_id: id, kind: 'account_create_invitation', token_hash: hash(c), name: 'Clara', ext_id: 31,
    valid_until: 1_900_000_000, account_expires_at: null, permanent: 0, ...extra });
  invite('invitation-one', 'a');
  invite('invitation-two', 'b');
  /** State per invitation ("a1" = hash with a, active). @returns {string} */
  const active = () => g.db.prepare('SELECT token_hash, active FROM invitations WHERE ext_id = 31 ORDER BY token_hash').all()
    .map((r) => `${r.token_hash[0]}${r.active}`).join(' ');
  assert.equal(active(), 'a1 b1', 'ohne „ersetzen“ gelten beide (wie bisher)');
  invite('invitation-three', 'c', { replace: true });
  assert.equal(active(), 'a0 b0 c1', 'mit „ersetzen“ gilt nur der neue');
  assert.throws(() => invite('invitation-four', 'd', { replace: 'yes' }), RequestError, 'ersetzen muss true oder false sein');
  assert.equal(active(), 'a0 b0 c1', 'der Fehler ändert nichts');
  g.db.prepare("INSERT INTO accounts (id, ext_id, name, name_lower, pass_hash, created_at) VALUES ('k-clara', 31, 'Clara', 'clara', 'x', 1)").run();
  assert.throws(() => invite('invitation-five', 'e', { replace: true }), /schon ein Konto/, 'ein Gast mit Konto bekommt keinen neuen Link');
  assert.equal(active(), 'a0 b0 c1', 'und nichts wurde gesperrt oder angelegt');
  invite('invitation-six', 'f');
  assert.equal(active(), 'a0 b0 c1 f1', 'ohne „ersetzen“ geht es auch mit Konto wie bisher (nur die alte Regel)');
});

/**
 * Renewal with stubs: database with four guests (invited, active, permanently invited, deletion pending) and a gateway that collects its commands.
 * @returns {{ db: any, commands: any[], renewal: ReturnType<typeof createGuestRenewal> }}
 */
function renewalSetup() {
  const db = appDb();
  db.exec(`CREATE TABLE gateway_guests (user_id INTEGER PRIMARY KEY, status TEXT, invitation_until INTEGER, expires_at INTEGER, permanent INTEGER,
      account_days INTEGER, token_hash TEXT);
    INSERT INTO gateway_guests VALUES (1, 'invited', 1, NULL, 0, 30, NULL), (2, 'active', 1, NULL, 0, 30, NULL),
      (3, 'invited', 1, NULL, 1, NULL, NULL), (4, 'deleting', 1, NULL, 0, 30, NULL);`);
  /** @type {any[]} */
  const commands = [];
  /** Gateway stub: remembers the command and returns a link code. @param {any} o @returns {Promise<{ token: string }>} */
  const invite = async (o) => { commands.push(o); return { token: `token-${commands.length}` }; };
  const renewal = createGuestRenewal({ db, HttpError: /** @type {any} */ (Failure), log: noop, getSettings: () => ({ gateway_guest_address: 'http://pforte.test' }),
    nowSec: () => 1_800_000_000, linkDays: (v) => Number(v) || 7, displayLine: (g) => ({ user_id: g.user_id }),
    guestLine: (id) => db.prepare('SELECT *, ? AS name FROM gateway_guests WHERE user_id = ?').get('Gast', id),
    command: async (f) => f(), emergency: { assertOpen: noop }, needGateway: () => ({ connection: { commands: { invitation: invite } } }) });
  return { db, commands, renewal };
}

test('Erneuerung: nur der Zustand „eingeladen“ bekommt einen neuen Link, dauerhaft bleibt dauerhaft, Fristen und Hash stimmen', async () => {
  const { db, commands, renewal } = renewalSetup();
  const first = await renewal.renew(1, { link_days: 3 }, 'chef');
  assert.equal(first.url, 'http://pforte.test/e/token-1');
  assert.equal(first.link_days, 3);
  assert.deepEqual([commands[0].replace, commands[0].accountDays, commands[0].permanent, commands[0].validUntil], [true, 30, false, 1_800_000_000 + 3 * 86400]);
  assert.equal(db.prepare('SELECT token_hash FROM gateway_guests WHERE user_id = 1').get().token_hash.length, 64, 'Hash gemerkt');
  await assert.rejects(renewal.renew(2, {}, 'chef'), /schon angemeldet/, 'aktiv: kein neuer Link');
  await assert.rejects(renewal.renew(4, {}, 'chef'), /Löschung/, 'Löschung ausstehend: kein neuer Link');
  await assert.rejects(renewal.renew(99, {}, 'chef'), /nicht gefunden/);
  assert.equal(commands.length, 1, 'die abgelehnten haben die Pforte nicht erreicht');
  assert.ok((await renewal.renew(3, {}, 'chef')).token);
  assert.deepEqual([commands[1].permanent, commands[1].accountExpiresAt, commands[1].accountDays], [true, null, null], 'dauerhaft bleibt dauerhaft');
});

test('Erneuerung: drei je Gast und Stunde (Gegenprobe: der vierte ist 429 und erreicht die Pforte nicht, ein anderer Gast geht noch)', async () => {
  const { commands, renewal } = renewalSetup();
  for (let i = 0; i < 3; i += 1) await renewal.renew(1, {}, 'chef');
  await assert.rejects(renewal.renew(1, {}, 'chef'), (e) => e.status === 429, 'der vierte in der Stunde: 429');
  assert.equal(commands.length, 3, 'der abgelehnte hat die Pforte nicht erreicht');
  assert.ok((await renewal.renew(3, {}, 'chef')).token, 'ein anderer Gast ist nicht betroffen');
});
