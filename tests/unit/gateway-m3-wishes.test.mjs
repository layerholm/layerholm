// Guest gateway M3, logic without network: create, change, withdraw wishes, ownership check, quantity limits, state rules, message rules, idempotency of /sync/state,
// rev and app_rev, sync in pages, cleanup after 30 days, deleting an account with its wishes, offer, events, input validation, schema 2 -> 3 and
// the background poll without keeping the session alive. Every claim has a counter-check in the same test.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { DELETE_DAYS_STANDARD, rooms } from '../../layerholm/gateway/lib/cleanup.js';
import { createCommands } from '../../layerholm/gateway/lib/commands.js';
import { openDb } from '../../layerholm/gateway/lib/db.js';
import { setSetting } from '../../layerholm/gateway/lib/helpers.js';
import { createSessions } from '../../layerholm/gateway/lib/sessions.js';
import { RequestError } from '../../layerholm/gateway/lib/sync.js';
import { createWishes } from '../../layerholm/gateway/lib/wishes.js';
import { guestVisibility } from '../../layerholm/gateway/lib/wish-data.js';
import { clean, wishFields } from '../../layerholm/gateway/lib/wish-input.js';
import { createMessages } from '../../layerholm/gateway/lib/wish-messages.js';
import { tagFrom } from '../../layerholm/gateway/lib/wish-states.js';
import { createWishSync } from '../../layerholm/gateway/lib/wish-sync.js';
import { account } from './gateway-account.helpers.mjs';

const T0 = 1_800_000_000;
const DAY = 86400;
const RLO = String.fromCharCode(0x202e);
const ZWSP = String.fromCharCode(0x200b);
const LRI = String.fromCharCode(0x2066);
const LS = String.fromCharCode(0x2028);
const BEL = String.fromCharCode(7);
/** Upper limit of the event payload in characters */
const MAX_PAYLOAD = 4096;

/** Gateway in memory with a controllable clock and all wish services. */
function layout() {
  const db = openDb(':memory:');
  const clock = { atSec: T0 };
  /** Clock of the check. */
  const nowSec = () => clock.atSec;
  return { db, clockFn: clock, nowSec, w: createWishes({ db, nowSec }), n: createMessages({ db, nowSec }), sync: createWishSync({ db, nowSec }),
    commands: createCommands({ db, nowSec }) };
}

/** Checks that f aborts with RequestError and the status; returns the message. */
function error(f, status) {
  try { f(); } catch (e) {
    assert.ok(e instanceof RequestError, `RequestError erwartet, bekam ${e}`);
    assert.equal(e.status, status, e.message);
    return e.message;
  }
  assert.fail(`Es hätte mit ${status} abbrechen müssen`);
  return '';
}

/** Checks the three events of the lifecycle (new, changed, withdrawn): account, wish, payload with rev. */
function checkEvents(db, anna, ref) {
  const ev = db.prepare('SELECT kind, wish_ref, account_id, payload FROM events ORDER BY seq').all();
  assert.deepEqual(ev.map((e) => e.kind), ['wish_new', 'wish_changed', 'wish_withdrawn']);
  for (const [i, e] of ev.entries()) {
    assert.equal(e.wish_ref, ref);
    assert.equal(e.account_id, anna.kid);
    assert.deepEqual(JSON.parse(e.payload), { account_id: anna.kid, ext_id: 101, ref, rev: i + 1 });
    assert.ok(e.payload.length < MAX_PAYLOAD);
  }
}

/** Address with query for the sync functions. */
const address = (route) => new URL(`http://gateway.invalid${route}`);

test('Wunsch anlegen, lesen, ändern, zurückziehen: rev zählt, Stand bleibt, Ereignisse mit konto_id und wunsch_ref', () => {
  const { db, w } = layout();
  const anna = account(db, 'Anna', 101);
  const { ref } = w.createWish(anna, {
    title: 'Handyhalter', link: 'https://example.org/halter', colors: [{ name: 'Rot', hex: '#FF0000' }], material: 'PLA', quantity: 2, note: 'Bitte glatt',
  });
  assert.match(ref, /^[a-z2-7]{12}$/);
  const d = w.fetchOne(anna, ref);
  assert.equal(d.title, 'Handyhalter');
  assert.deepEqual(d.colors, [{ name: 'Rot', hex: '#ff0000' }]);
  assert.equal(d.state, 'received');
  assert.equal(d.state_text, 'Eingegangen');
  assert.equal(d.day, tagFrom(T0));
  assert.equal(db.prepare('SELECT rev, app_rev FROM wishes WHERE ref = ?').get(ref).rev, 1);
  w.update(anna, ref, { title: 'Handyhalter groß', quantity: 3 });
  const z = db.prepare('SELECT rev, app_rev, title, quantity, colors, state FROM wishes WHERE ref = ?').get(ref);
  assert.deepEqual({ ...z }, { rev: 2, app_rev: 0, title: 'Handyhalter groß', quantity: 3, colors: '[]', state: 'received' }, 'PUT ersetzt alle Felder, rev+1, app_rev bleibt');
  w.withdraw(anna, ref);
  assert.equal(db.prepare('SELECT state, rev FROM wishes WHERE ref = ?').get(ref).state, 'withdrawn');
  checkEvents(db, anna, ref);
});

test('Besitzprüfung: fremder Wunsch gibt überall 404 mit demselben Text wie ein unbekannter (Gegenprobe: der Besitzer kommt heran)', () => {
  const { db, w, n } = layout();
  const anna = account(db, 'Anna', 1);
  const bert = account(db, 'Bert', 2);
  const { ref } = w.createWish(anna, { title: 'Annas Wunsch' });
  const unknown = error(() => w.fetchOne(bert, 'aaaaaaaaaaaa'), 404);
  const actions = [() => w.fetchOne(bert, ref), () => w.update(bert, ref, { title: 'stolen' }), () => w.withdraw(bert, ref),
    () => n.post(bert, ref, { text: 'Hallo' }), () => n.markRead(bert, ref)];
  for (const f of actions) assert.equal(error(f, 404), unknown);
  for (const bad of [undefined, null, 5, {}, 'too-short', 'AAAAAAAAAAAA', `${ref}x`, "x' OR '1'='1"]) error(() => w.fetchOne(anna, bad), 404);
  assert.deepEqual(w.list(bert).wishes, [], 'Bert sieht Annas Wunsch nicht in der Liste');
  assert.equal(db.prepare('SELECT title FROM wishes WHERE ref = ?').get(ref).title, 'Annas Wunsch', 'nichts verändert');
  assert.equal(w.fetchOne(anna, ref).title, 'Annas Wunsch');
});

test('Gast-Sicht: nur die vorgesehenen Felder, keine Zeiten, keine Konto-Nummern, keine Werkstatt-Nummern', () => {
  const { db, w, n, sync } = layout();
  const anna = account(db, 'Anna', 1);
  const { ref } = w.createWish(anna, { title: 'X', answers: { place: 'indoor' } });
  sync.state({ ref, message: { text: 'Hallo vom Team', app_msg_id: 5 } });
  n.post(anna, ref, { text: 'Danke' });
  const l = w.list(anna).wishes[0];
  const listsFields = ['quantity', 'changeable', 'file', 'colors', 'link', 'material', 'unread', 'note', 'ref', 'can_write', 'state', 'state_text', 'day',
    'parts_done', 'parts_total', 'title', 'pickup_note', 'ready_day', 'photo', 'photo_v', 'appointment', 'appointment_possible',
    'answer_expected'];
  assert.deepEqual(Object.keys(l).sort(), listsFields.sort());
  const d = w.fetchOne(anna, ref);
  assert.deepEqual(Object.keys(d).sort(), [...Object.keys(l), 'purpose', 'wanted_by', 'answers', 'advice', 'messages'].sort());
  assert.deepEqual(Object.keys(d.messages[0]).sort(), ['id', 'sender', 'text', 'unread']);
  assert.doesNotMatch(JSON.stringify(d), /konto_id|app_rev|app_msg_id|created_at|updated_at|"rev"|k-Anna/);
  assert.doesNotMatch(JSON.stringify(d.advice), /punkte|rangliste|ausschluss/);
  assert.ok('rev' in db.prepare('SELECT * FROM wishes WHERE ref = ?').get(ref), 'Gegenprobe: die Zeile hat sie');
  assert.equal(typeof guestVisibility, 'function');
});

/** Inputs that wishFields must reject with 400, each with a name for the error message. */
function badInputs() {
  const ok = { title: 'Halter' };
  return [[{ title: 5 }, 'Titel Zahl'], [{ title: {} }, 'Titel Objekt'], [{ title: [] }, 'Titel Liste'], [{ title: true }, 'Titel Wahrheitswert'], [{}, 'ohne Titel'],
    [{ title: 'x'.repeat(121) }, 'Titel 121'], [{ ...ok, link: 'ftp://x.de/a' }, 'ftp'], [{ ...ok, link: 'javascript:alert(1)' }, 'javascript'],
    [{ ...ok, link: 'https://u:p@x.de/' }, 'Zugangsdaten'],
    [{ ...ok, link: 'https://x.de/a b' }, 'Leerzeichen im Link'], [{ ...ok, link: `https://x.de/${'a'.repeat(500)}` }, 'Link 500+'], [{ ...ok, link: 7 }, 'Link Zahl'],
    [{ ...ok, note: 'x'.repeat(1001) }, 'Notiz 1001'], [{ ...ok, material: 'x'.repeat(31) }, 'Material 31'], [{ ...ok, colors: 'rot' }, 'Farben Text'],
    [{ ...ok, colors: ['rot'] }, 'Farbe Text'], [{ ...ok, colors: [{ name: 'Rot', hex: 'red' }] }, 'Hex'], [{ ...ok, colors: [{ name: 'Rot', hex: '#12345' }] }, 'Hex kurz'],
    [{ ...ok, colors: [{ name: 'Rot', extra: 1 }] }, 'Farbfeld unbekannt'], [{ ...ok, colors: [{ name: '' }] }, 'Farbname leer'],
    [{ ...ok, colors: [{ name: 5 }] }, 'Farbname Zahl'],
    [{ ...ok, colors: Array.from({ length: 5 }, () => ({ name: 'A' })) }, 'fünf Farben'], [{ ...ok, quantity: '2' }, 'Anzahl Text'], [{ ...ok, quantity: 0 }, 'Anzahl 0'],
    [{ ...ok, quantity: 100 }, 'Anzahl 100'], [{ ...ok, quantity: 1.5 }, 'Anzahl 1,5'], [{ ...ok, purpose: 'xyz' }, 'Zweck'], [{ ...ok, account_id: 'k-Bert' }, 'unbekanntes Feld'],
    [{ ...ok, wanted_by: '2027-02-30' }, 'Datum gibt es nicht'], [{ ...ok, wanted_by: '15.01.2027' }, 'Datum Form'],
    [{ ...ok, wanted_by: tagFrom(T0 - 5 * DAY) }, 'Datum vorbei'],
    [{ ...ok, wanted_by: tagFrom(T0 + 2000 * DAY) }, 'Datum zu weit'], [{ ...ok, wanted_by: 20270115 }, 'Datum Zahl'], [null, 'null'], [[], 'Liste'], ['x', 'Text'],
    [{ title: `${ZWSP}${RLO}   ` }, 'Titel nur unsichtbar']];
}

test('Eingaben: Typen vor Form, Längen, Grenzen, unbekannte Felder; Bidi- und Steuerzeichen fliegen aus allen Texten', () => {
  const bad = badInputs();
  for (const [b, name] of bad) error(() => wishFields(b, T0), 400, name);
  const f = wishFields({ title: `A${RLO}B${ZWSP}C${LRI}D${BEL}E`, note: `a\r\nb\n\n\n\nc${LS}d`, material: 'PLA', link: 'HTTPS://Example.org/x',
    colors: [{ name: `Ro${RLO}t`, hex: null }], wanted_by: tagFrom(T0 + 5 * DAY), purpose: 'outdoor' }, T0);
  assert.equal(f.title, 'ABCDE');
  assert.equal(f.note, 'a\nb\n\nc\nd');
  assert.equal(f.colors[0].name, 'Rot');
  assert.equal(f.quantity, 1, 'ohne Angabe 1');
  assert.equal(clean(`Zeile\neins\t${RLO}`, false), 'Zeile eins');
  assert.equal(wishFields({ title: 'x'.repeat(120), quantity: 99, note: 'n'.repeat(1000), material: 'm'.repeat(30) }, T0).quantity, 99, 'Grenzwerte gehen noch');
});

test('SQL nur mit Platzhaltern: Anführungszeichen und SQL im Titel landen unverändert in der Datenbank', () => {
  const { db, w } = layout();
  const anna = account(db, 'Anna', 1);
  const evil = "x'); DROP TABLE wishes; --";
  const { ref } = w.createWish(anna, { title: evil });
  assert.equal(w.fetchOne(anna, ref).title, evil);
  assert.equal(db.prepare('SELECT COUNT(*) n FROM wishes').get().n, 1);
});

test('Mengenbremse: 10 neue je 24 Stunden, 30 offene; zurückgezogene machen Platz (Gegenprobe: nach 24 Stunden geht es wieder)', () => {
  const { db, w, clockFn: clock } = layout();
  const anna = account(db, 'Anna', 1);
  const bert = account(db, 'Bert', 2);
  for (let i = 0; i < 10; i++) w.createWish(anna, { title: `W${i}` });
  assert.match(error(() => w.createWish(anna, { title: 'eleven' }), 429), /Wünsche gestellt/);
  assert.ok(w.createWish(bert, { title: 'Bert darf' }).ref, 'die Bremse gilt je Konto');
  clock.atSec += DAY + 1;
  for (let i = 0; i < 10; i++) w.createWish(anna, { title: `V${i}` });
  clock.atSec += DAY + 1;
  for (let i = 0; i < 10; i++) w.createWish(anna, { title: `U${i}` });
  clock.atSec += DAY + 1;
  assert.match(error(() => w.createWish(anna, { title: 'einunddreißig' }), 429), /30 offene/);
  const first = w.list(anna).wishes[0].ref;
  w.withdraw(anna, first);
  assert.ok(w.createWish(anna, { title: 'jetzt geht es' }).ref);
});

test('Änderungen: höchstens 30 je 24 Stunden; die 31. gibt 429, am nächsten Tag geht es wieder', () => {
  const { db, w, clockFn: clock } = layout();
  const anna = account(db, 'Anna', 1);
  const { ref } = w.createWish(anna, { title: 'T' });
  for (let i = 0; i < 30; i++) w.update(anna, ref, { title: `T${i}` });
  error(() => w.update(anna, ref, { title: 'zu viel' }), 429);
  clock.atSec += DAY + 1;
  assert.ok(w.update(anna, ref, { title: 'again' }).ref);
});

test('Stand-Regeln: ändern nur bei eingegangen oder Rückfrage; zurückziehen nur solange nicht abgeschlossen', () => {
  const { db, w, sync } = layout();
  const anna = account(db, 'Anna', 1);
  const { ref } = w.createWish(anna, { title: 'T' });
  sync.state({ ref, state: 'query' });
  assert.ok(w.update(anna, ref, { title: 'T2' }).ref, 'Rückfrage: ändern geht');
  for (const state of ['accepted', 'finished', 'ready_for_pickup', 'collected', 'rejected', 'withdrawn']) {
    sync.state({ ref, state });
    assert.match(error(() => w.update(anna, ref, { title: 'nein' }), 409), /nicht mehr ändern/, state);
  }
  for (const state of ['collected', 'rejected', 'withdrawn']) {
    sync.state({ ref, state });
    error(() => w.withdraw(anna, ref), 409);
  }
  sync.state({ ref, state: 'accepted' });
  assert.ok(w.withdraw(anna, ref).ref, 'angenommen: zurückziehen geht');
  assert.equal(w.fetchOne(anna, ref).changeable, false);
  sync.state({ ref, state: 'received' });
  assert.equal(w.fetchOne(anna, ref).changeable, true);
});

/** Completed states block writing (409); done and ready for pickup still allow the reply to the workshop. */
function checkLateStates({ w, n, sync }, anna, ref) {
  for (const state of ['collected', 'rejected', 'withdrawn']) {
    sync.state({ ref, state, message: { text: `Werkstatt ${state}`, app_msg_id: 100 + state.length } });
    assert.match(error(() => n.post(anna, ref, { text: 'zu spät' }), 409), /abgeschlossen/);
  }
  for (const state of ['finished', 'ready_for_pickup']) {
    sync.state({ ref, state, message: { text: `W ${state}`, app_msg_id: 200 + state.length } });
    assert.equal(w.fetchOne(anna, ref).can_write, true, `${state}: Antwort auf die Werkstatt geht`);
  }
}

test('Nachrichtenregeln: eingegangen und Rückfrage immer; später nur als Antwort oder einmal je 24 Stunden; abgeschlossen nie', () => {
  const { db, w, n, sync, clockFn: clock } = layout();
  const anna = account(db, 'Anna', 1);
  const { ref } = w.createWish(anna, { title: 'T' });
  n.post(anna, ref, { text: 'one' });
  n.post(anna, ref, { text: 'zwei gleich hinterher' });
  sync.state({ ref, state: 'accepted' });
  assert.equal(w.fetchOne(anna, ref).can_write, false, 'letzte Nachricht ist vom Gast, noch keine 24 Stunden');
  assert.match(error(() => n.post(anna, ref, { text: 'three' }), 409), /einmal am Tag/);
  sync.state({ ref, message: { text: 'Frage der Werkstatt', app_msg_id: 1 } });
  assert.equal(w.fetchOne(anna, ref).can_write, true, 'Antwort auf die Werkstatt geht');
  n.post(anna, ref, { text: 'Antwort' });
  error(() => n.post(anna, ref, { text: 'noch eine' }), 409);
  clock.atSec += DAY - 1;
  error(() => n.post(anna, ref, { text: 'knapp davor' }), 409);
  clock.atSec += 2;
  assert.ok(n.post(anna, ref, { text: 'von sich aus nach 24 Stunden' }).id);
  checkLateStates({ w, n, sync }, anna, ref);
});

/** New workshop messages count as new, "gelesen" resets the marker, a later one counts again. */
function checkRead({ w, n, sync }, anna, ref) {
  sync.state({ ref, message: { text: 'W1', app_msg_id: 1 } });
  sync.state({ ref, message: { text: 'W2', app_msg_id: 2 } });
  assert.equal(w.list(anna).wishes[0].unread, 2);
  assert.deepEqual(w.fetchOne(anna, ref).messages.filter((m) => m.unread).map((m) => m.text), ['W1', 'W2']);
  n.markRead(anna, ref);
  assert.equal(w.list(anna).wishes[0].unread, 0);
  assert.equal(w.fetchOne(anna, ref).messages.some((m) => m.unread), false);
  sync.state({ ref, message: { text: 'W3', app_msg_id: 3 } });
  assert.equal(w.list(anna).wishes[0].unread, 1, 'eine neue Nachricht nach dem Lesen zählt wieder');
}

test('Nachrichten: Text geprüft und bereinigt, Mengenbremse je Tag (30) und je Wunsch (100), gelesen setzt den Stand der Markierung', () => {
  const { db, w, n, sync, clockFn: clock } = layout();
  const anna = account(db, 'Anna', 1);
  const { ref } = w.createWish(anna, { title: 'T' });
  const badTexts = [{}, { text: '' }, { text: 5 }, { text: `${ZWSP}${RLO}` }, { text: 'x'.repeat(1001) }, { text: 'ok', extra: 1 }, null, 'text'];
  for (const bad of badTexts) error(() => n.post(anna, ref, bad), 400);
  n.post(anna, ref, { text: `Hallo${RLO} Welt${BEL}` });
  assert.equal(w.fetchOne(anna, ref).messages[0].text, 'Hallo Welt');
  for (let i = 0; i < 29; i++) n.post(anna, ref, { text: `m${i}` });
  error(() => n.post(anna, ref, { text: 'dreißigste plus eins' }), 429);
  for (let tag = 0; tag < 3; tag++) {
    clock.atSec += DAY + 1;
    for (let i = 0; i < 30 && !(tag === 2 && i >= 10); i++) n.post(anna, ref, { text: `t${tag}-${i}` });
  }
  assert.equal(db.prepare('SELECT COUNT(*) n FROM messages WHERE wish_ref = ?').get(ref).n, 100);
  clock.atSec += DAY + 1;
  assert.match(error(() => n.post(anna, ref, { text: 'hundertundeins' }), 429), /sehr viele/);
  checkRead({ w, n, sync }, anna, ref);
});

test('/sync/state: Felder setzen, rev+1 und app_rev = rev; Nachricht idempotent über (ref, app_msg_id), Wiederholung ändert nichts', () => {
  const { db, w, n, sync } = layout();
  const anna = account(db, 'Anna', 1);
  const { ref } = w.createWish(anna, { title: 'T' });
  w.update(anna, ref, { title: 'T2' });
  assert.deepEqual({ ...db.prepare('SELECT rev, app_rev FROM wishes WHERE ref = ?').get(ref) }, { rev: 2, app_rev: 0 });
  const e1 = sync.state({ ref, state: 'accepted', parts_total: 4, message: { text: 'Angenommen!', app_msg_id: 7 } });
  assert.deepEqual(e1, { ok: true, rev: 3 });
  const line = db.prepare('SELECT rev, app_rev, state, parts_total FROM wishes WHERE ref = ?').get(ref);
  assert.deepEqual({ ...line }, { rev: 3, app_rev: 3, state: 'accepted', parts_total: 4 });
  const again = sync.state({ ref, state: 'accepted', parts_total: 4, message: { text: 'Angenommen!', app_msg_id: 7 } });
  assert.deepEqual(again, { ok: true, rev: 3 }, 'Wiederholung: nichts unread, rev bleibt');
  assert.equal(db.prepare('SELECT COUNT(*) n FROM messages').get().n, 1);
  error(() => w.update(anna, ref, { title: 'nicht möglich' }), 409);
});

test('/sync/state: Wiederholung nach einer Gast-Änderung setzt app_rev nicht still hoch (Gegenprobe: neue Nachricht tut es)', () => {
  const { db, w, n, sync } = layout();
  const anna = account(db, 'Anna', 1);
  const { ref } = w.createWish(anna, { title: 'T' });
  sync.state({ ref, state: 'query', message: { text: 'Frage?', app_msg_id: 1 } });
  n.post(anna, ref, { text: 'Antwort' });
  w.update(anna, ref, { title: 'T geändert' });
  const before = db.prepare('SELECT rev, app_rev FROM wishes WHERE ref = ?').get(ref);
  assert.ok(Number(before.rev) > Number(before.app_rev));
  sync.state({ ref, state: 'query', message: { text: 'Frage?', app_msg_id: 1 } });
  const now = db.prepare('SELECT rev, app_rev FROM wishes WHERE ref = ?').get(ref);
  assert.deepEqual({ ...now }, { ...before }, 'nichts geändert: app_rev bleibt, die App sieht den Unterschied im Abgleich');
  const fresh = sync.state({ ref, message: { text: 'Neue Frage', app_msg_id: 2 } });
  assert.equal(fresh.rev, Number(before.rev) + 1);
  assert.equal(db.prepare('SELECT app_rev FROM wishes WHERE ref = ?').get(ref).app_rev, fresh.rev);
});

test('/sync/state: strenge Prüfung (unbekannte Felder, Stände, Zahlen, Nachricht), „teilweise“ ist nur Anzeige, unbekannte Nummer 404', () => {
  const { db, w, sync } = layout();
  const anna = account(db, 'Anna', 1);
  const { ref } = w.createWish(anna, { title: 'T' });
  const bad = [{}, { ref }, { ref, state: 'partial' }, { ref, state: 'nonsense' }, { ref, state: 5 }, { ref, parts_done: -1 },
    { ref, parts_done: 1.5 }, { ref, parts_total: '4' },
    { ref, parts_total: 1001 }, { ref, parts_done: 3, parts_total: 2 }, { ref, parts_done: 1 }, { ref, extra: 1, state: 'finished' }, { ref, message: { text: 'x' } },
    { ref, message: { text: 'x', app_msg_id: 0 } }, { ref, message: { text: 'x', app_msg_id: '1' } }, { ref, message: { text: '', app_msg_id: 1 } },
    { ref, message: { text: 'x'.repeat(1001), app_msg_id: 1 } }, { ref, message: { text: 'x', app_msg_id: 1, extra: 1 } }, { ref, message: 'text' },
    { ref: 5, state: 'finished' },
    { ref: 'short', state: 'finished' }, null, [], 'x'];
  for (const b of bad) error(() => sync.state(b), 400);
  error(() => sync.state({ ref: 'aaaaaaaaaaaa', state: 'finished' }), 404);
  assert.equal(db.prepare('SELECT rev FROM wishes WHERE ref = ?').get(ref).rev, 1, 'nichts davon hat etwas verändert');
  sync.state({ ref, state: 'accepted', parts_total: 3 });
  sync.state({ ref, parts_done: 1 });
  const a = w.fetchOne(anna, ref);
  assert.equal(a.state, 'partial', 'Anzeige: angenommen mit 0 < fertig < gesamt');
  assert.equal(a.state_text, '1 von 3 Teilen gedruckt');
  assert.equal(db.prepare('SELECT state FROM wishes WHERE ref = ?').get(ref).state, 'accepted', 'gespeichert bleibt angenommen');
  sync.state({ ref, parts_done: 3 });
  assert.equal(w.fetchOne(anna, ref).state, 'accepted', 'alle Teile fertig: nicht mehr „teilweise“');
});

test('/sync/wish liefert Felder, Katalogantworten und den ganzen Verlauf mit Nummern der App; unbekannt 404, falsche Form 400', () => {
  const { db, w, n, sync } = layout();
  const anna = account(db, 'Anna', 77);
  const { ref } = w.createWish(anna, {
    title: 'T', colors: [{ name: 'Rot', hex: '#ff0000' }], answers: { place: 'outdoor', heat: 'sun', food: 'no' }, purpose: 'advice',
  });
  n.post(anna, ref, { text: 'Hallo' });
  sync.state({ ref, message: { text: 'Hi', app_msg_id: 9 } });
  const r = sync.read(address(`/sync/wish?ref=${ref}`));
  assert.equal(r.wish.ext_id, 77);
  assert.equal(r.wish.name, 'Anna');
  assert.equal(r.wish.account_id, anna.kid);
  assert.deepEqual(r.wish.catalog_answers, { place: 'outdoor', heat: 'sun', food: 'no' });
  assert.equal(r.wish.suggestion.suggestion, 'ASA');
  assert.equal(r.wish.catalog_version, 1);
  assert.deepEqual(r.messages.map((m) => [m.sender, m.text, m.app_msg_id]), [['guest', 'Hallo', null], ['workshop', 'Hi', 9]]);
  assert.ok(Number.isInteger(r.messages[0].created_at));
  error(() => sync.read(address('/sync/wish?ref=aaaaaaaaaaaa')), 404);
  error(() => sync.read(address('/sync/wish?ref=zz')), 400);
  error(() => sync.read(address('/sync/wish')), 400);
});

/** First sync page: fields of the first row, message numbers, the second row without messages. */
function checkSyncLines(s1) {
  const e = s1.wishes[0];
  const syncFields = ['app_rev', 'ext_id', 'account_id', 'guest_messages', 'workshop_messages_app', 'ref', 'rev', 'state', 'parts_done',
    'parts_total'];
  assert.deepEqual(Object.keys(e).sort(), syncFields.sort());
  assert.deepEqual([e.rev, e.app_rev, e.state, e.ext_id, e.workshop_messages_app], [2, 2, 'accepted', 5, 12]);
  assert.ok(e.guest_messages >= 2);
  assert.equal(s1.wishes[1].guest_messages, 0);
  assert.equal(s1.wishes[1].workshop_messages_app, 0);
}

test('/sync/reconcile: Seiten nach Nummer sortiert, „mehr“, höchste Nachrichten-Nummern, keine Texte; strenge Parameter', () => {
  const { db, w, n, sync } = layout();
  const anna = account(db, 'Anna', 5);
  const refs = Array.from({ length: 5 }, (_, i) => w.createWish(anna, { title: `GeheimerTitel${i}` }).ref).sort();
  n.post(anna, refs[0], { text: 'g1' });
  n.post(anna, refs[0], { text: 'g2' });
  sync.state({ ref: refs[0], state: 'accepted', message: { text: 'w', app_msg_id: 12 } });
  const s1 = sync.reconcile(address('/sync/reconcile?limit=2'));
  assert.deepEqual(s1.wishes.map((x) => x.ref), refs.slice(0, 2));
  assert.equal(s1.more, true);
  const s2 = sync.reconcile(address(`/sync/reconcile?since_ref=${refs[1]}&limit=2`));
  assert.deepEqual(s2.wishes.map((x) => x.ref), refs.slice(2, 4));
  assert.equal(s2.more, true);
  const s3 = sync.reconcile(address(`/sync/reconcile?since_ref=${refs[3]}&limit=2`));
  assert.deepEqual(s3.wishes.map((x) => x.ref), [refs[4]]);
  assert.equal(s3.more, false);
  checkSyncLines(s1);
  assert.doesNotMatch(JSON.stringify([s1, s2, s3]), /GeheimerTitel|g1|Hallo/, 'nur Zahlen und Stände');
  assert.equal(sync.reconcile(address('/sync/reconcile')).wishes.length, 5, 'ohne Angaben: alle (Seite bis 500)');
  for (const q of ['limit=0', 'limit=501', 'limit=abc', 'limit=-1', 'since_ref=zz', 'since_ref=AAAAAAAAAAAA']) error(() => sync.reconcile(address(`/sync/reconcile?${q}`)), 400);
});

test('Abgleich über 500 Wünsche: erste Seite 500, dann der Rest', () => {
  const { db, sync } = layout();
  account(db, 'Anna', 1);
  const insert = db.prepare('INSERT INTO wishes (ref, account_id, title, created_at, updated_at) VALUES (?, ?, ?, ?, ?)');
  const alphabet = 'abcdefghijklmnopqrstuvwxyz234567';
  for (let i = 0; i < 501; i++) insert.run(`${alphabet[Math.floor(i / 32) % 32]}${alphabet[i % 32]}aaaaaaaaaa`, 'k-Anna', 't', T0, T0);
  const s1 = sync.reconcile(address('/sync/reconcile'));
  assert.equal(s1.wishes.length, 500);
  assert.equal(s1.more, true);
  const s2 = sync.reconcile(address(`/sync/reconcile?since_ref=${s1.wishes[499].ref}`));
  assert.equal(s2.wishes.length, 1);
  assert.equal(s2.more, false);
});

test('Aufräumen: abgeschlossene Wünsche 30 Tage nach der letzten Änderung samt Nachrichten weg, offene nie (Gegenprobe: 30 Tage minus eine Sekunde)', () => {
  const { db, w, sync, clockFn: clock } = layout();
  const anna = account(db, 'Anna', 1);
  const refs = {};
  for (const state of ['collected', 'rejected', 'withdrawn', 'received', 'accepted', 'finished']) {
    refs[state] = w.createWish(anna, { title: state }).ref;
    sync.state({ ref: refs[state], state, message: { text: 'Hallo', app_msg_id: 1 } });
  }
  assert.equal(DELETE_DAYS_STANDARD, 30);
  assert.equal(rooms(db, T0 + 30 * DAY - 1).wishes, 0, 'noch nicht');
  assert.equal(rooms(db, T0 + 30 * DAY).wishes, 0, 'genau 30 Tage: noch nicht (strikt älter)');
  const e = rooms(db, T0 + 30 * DAY + 1);
  assert.equal(e.wishes, 3);
  assert.deepEqual(db.prepare('SELECT title FROM wishes ORDER BY title').all().map((z) => z.title), ['accepted', 'finished', 'received']);
  assert.equal(db.prepare('SELECT COUNT(*) n FROM messages').get().n, 3, 'Nachrichten der gelöschten Wünsche sind weg (CASCADE)');
  assert.equal(rooms(db, T0 + 1000 * DAY).wishes, 0, 'offene Wünsche bleiben für immer');
  clock.atSec = T0 + 40 * DAY;
  sync.state({ ref: refs.finished, state: 'collected' });
  setSetting(db, 'delete_days', '5');
  assert.equal(rooms(db, T0 + 45 * DAY).wishes, 0);
  assert.equal(rooms(db, T0 + 45 * DAY + 1).wishes, 1, 'loesch_tage aus der Einstellung (5)');
});

test('Befehl account_delete löscht Wünsche und Nachrichten (CASCADE) und liefert die Zahlen vorher; andere Konten bleiben', () => {
  const { db, w, n, sync, commands } = layout();
  const anna = account(db, 'Anna', 41);
  const bert = account(db, 'Bert', 42);
  const a1 = w.createWish(anna, { title: 'A1' }).ref;
  w.createWish(anna, { title: 'A2' });
  const b1 = w.createWish(bert, { title: 'B1' }).ref;
  n.post(anna, a1, { text: 'x' });
  sync.state({ ref: a1, message: { text: 'y', app_msg_id: 1 } });
  n.post(bert, b1, { text: 'z' });
  const r = commands.runCommand({ command_id: 'delete-anna-1', kind: 'account_delete', ext_id: 41 });
  assert.deepEqual(r.result, { accounts: 1, invitations: 0, sessions: 0, wishes: 2, messages: 2, files: 0, photos: 0, guest_images: 0, login_log: 0 });
  assert.equal(db.prepare('SELECT COUNT(*) n FROM wishes').get().n, 1);
  assert.equal(db.prepare('SELECT COUNT(*) n FROM messages').get().n, 1);
  assert.equal(db.prepare('SELECT title FROM wishes').get().title, 'B1');
  const again = commands.runCommand({ command_id: 'delete-anna-1', kind: 'account_delete', ext_id: 41 });
  assert.equal(again.repeated, true);
  const deleted = commands.runCommand({ command_id: 'delete-anna-2', kind: 'account_delete', ext_id: 41 }).result;
  assert.deepEqual(deleted, { accounts: 0, invitations: 0, sessions: 0, wishes: 0, messages: 0, files: 0, photos: 0, guest_images: 0, login_log: 0 });
});

test('Befehl wish_delete: löscht einen Wunsch mit Nachrichten, prüft die Form, ist wiederholbar', () => {
  const { db, w, n, commands } = layout();
  const anna = account(db, 'Anna', 1);
  const a = w.createWish(anna, { title: 'A' }).ref;
  const b = w.createWish(anna, { title: 'B' }).ref;
  n.post(anna, a, { text: 'x' });
  assert.deepEqual(commands.runCommand({ command_id: 'wl-00000001', kind: 'wish_delete', ref: a }).result, { deleted: 1 });
  assert.equal(db.prepare('SELECT COUNT(*) n FROM messages').get().n, 0);
  assert.deepEqual(commands.runCommand({ command_id: 'wl-00000002', kind: 'wish_delete', ref: a }).result, { deleted: 0 });
  for (const ref of [undefined, 5, 'zz', "x' OR 1=1", 'AAAAAAAAAAAA']) {
    const commandId = `wl-${String(ref).length}x${Math.random()}`.replace('.', '').slice(0, 20);
    error(() => commands.runCommand({ command_id: commandId, kind: 'wish_delete', ref }), 400);
  }
  assert.equal(w.fetchOne(anna, b).title, 'B', 'der andere Wunsch bleibt');
});

test('Befehl offer_set: streng geprüft, ersetzt das Angebot, Gäste sehen es in den Optionen (Gegenprobe: schlechte Angebote ändern nichts)', () => {
  const { db, w, commands } = layout();
  assert.deepEqual(w.options().materials, []);
  const good = { materials: ['PLA', 'PETG', 'pla'], colors: [{ name: 'Rot', hex: '#FF0000' }, { name: 'Natur', hex: null }] };
  const r = commands.runCommand({ command_id: 'offer-001', kind: 'offer_set', ...good });
  assert.deepEqual(r.result, { materials: 2, colors: 2 });
  const o = w.options();
  assert.deepEqual(o.materials, ['PLA', 'PETG']);
  assert.deepEqual(o.colors, [{ name: 'Rot', hex: '#ff0000' }, { name: 'Natur', hex: null }]);
  assert.deepEqual(Object.keys(o.limits).sort(), ['color_name', 'colors', 'link', 'material', 'message', 'note', 'quantity', 'title']);
  assert.deepEqual(o.limits, { title: 120, note: 1000, link: 500, colors: 4, quantity: 99, message: 1000, color_name: 60, material: 30 });
  const bad = [{ materials: 'PLA', colors: [] }, { materials: [], colors: 'rot' }, { materials: Array.from({ length: 41 }, (_, i) => `M${i}`), colors: [] },
    { materials: [], colors: Array.from({ length: 61 }, (_, i) => ({ name: `F${i}`, hex: null })) }, { materials: ['x'.repeat(31)], colors: [] },
    { materials: [5], colors: [] },
    { materials: [''], colors: [] }, { materials: [`${RLO}${ZWSP}`], colors: [] }, { materials: [], colors: [{ name: 'Rot', hex: '#12' }] },
    { materials: [], colors: [{ name: 'Rot', hex: 5 }] },
    { materials: [], colors: [{ name: 'x'.repeat(61), hex: null }] }, { materials: [], colors: [{ name: 'Rot', extra: 1 }] }, { materials: [], colors: ['Rot'] },
    { materials: [] }, { colors: [] }];
  bad.forEach((s, i) => error(() => commands.runCommand({ command_id: `angebot-s${i}x00`, kind: 'offer_set', ...s }), 400, JSON.stringify(s).slice(0, 60)));
  assert.deepEqual(w.options().materials, ['PLA', 'PETG'], 'nichts davon hat das Angebot verändert');
  const max = { materials: Array.from({ length: 40 }, (_, i) => `M${i}`), colors: Array.from({ length: 60 }, (_, i) => ({ name: `F${i}`, hex: '#000000' })) };
  assert.equal(commands.runCommand({ command_id: 'offer-max0', kind: 'offer_set', ...max }).result.colors, 60, 'Grenzwerte gehen noch');
  assert.ok(db.prepare("SELECT value FROM settings WHERE key = 'offer'").get().value.length < 10000);
});

test('Katalog beim Anlegen: Antworten werden geprüft und mit Vorschlag gespeichert; Lebensmittel = Rückfrage; Vorschlag nur aus dem Angebot', () => {
  const { db, w, commands } = layout();
  const anna = account(db, 'Anna', 1);
  const base = { place: 'outdoor', heat: 'sun', load: 'bears', chemistry: 'no', look: 'any' };
  const a = w.createWish(anna, { title: 'T', purpose: 'advice', answers: { ...base, food: 'no' } }).ref;
  const d = w.fetchOne(anna, a);
  assert.deepEqual(d.answers, { ...base, food: 'no' });
  assert.equal(d.advice.suggestion, 'ASA');
  assert.equal(db.prepare('SELECT catalog_version v FROM wishes WHERE ref = ?').get(a).v, 1);
  const b = w.createWish(anna, { title: 'T2', answers: { ...base, food: 'yes' } }).ref;
  assert.equal(w.fetchOne(anna, b).advice.follow_up, true);
  assert.equal(w.fetchOne(anna, b).advice.suggestion, null);
  commands.runCommand({ command_id: 'offer-kat1', kind: 'offer_set', materials: ['PLA', 'PETG'], colors: [] });
  const c = w.createWish(anna, { title: 'T3', answers: { ...base, food: 'no' } }).ref;
  assert.equal(w.fetchOne(anna, c).advice.suggestion, 'PETG', 'ASA gibt es in der Werkstatt nicht');
  const before = db.prepare('SELECT COUNT(*) n FROM wishes').get().n;
  for (const bad of [{ place: 'mars' }, { nix: 'a' }, [], 'place', { place: 5 }]) error(() => w.createWish(anna, { title: 'X', answers: bad }), 400);
  assert.equal(db.prepare('SELECT COUNT(*) n FROM wishes').get().n, before, 'kein Wunsch ist entstanden');
  assert.equal(db.prepare('SELECT catalog_answers a FROM wishes WHERE ref = ?').get(w.createWish(anna, { title: 'empty', answers: {} }).ref).a, null, 'leere Antworten = keine');
  assert.deepEqual(w.advise({ place: 'indoor', load: 'decor' }).suggestion, 'PLA');
  for (const bad of [{}, null, [], 'x', { place: 'mars' }]) error(() => w.advise(bad), 400);
  assert.equal(w.advise({ place: 'indoor' }).catalog_version, 1);
});

test('Ereignisse: nachricht_neu trägt die Nachrichten-Nummer; kein Ereignis, wenn der Vorgang scheitert (Transaktion)', () => {
  const { db, w, n } = layout();
  const anna = account(db, 'Anna', 9);
  const { ref } = w.createWish(anna, { title: 'T' });
  const id = n.post(anna, ref, { text: 'Hallo' }).id;
  const ev = db.prepare("SELECT wish_ref, account_id, payload FROM events WHERE kind = 'message_new'").get();
  assert.deepEqual(JSON.parse(ev.payload), { account_id: anna.kid, ext_id: 9, ref, message_row_id: id });
  assert.equal(ev.wish_ref, ref);
  assert.equal(ev.account_id, anna.kid);
  const before = db.prepare('SELECT COUNT(*) n FROM events').get().n;
  error(() => w.createWish(anna, { title: 'X', answers: { place: 'mars' } }), 400);
  error(() => n.post(anna, 'aaaaaaaaaaaa', { text: 'x' }), 404);
  assert.equal(db.prepare('SELECT COUNT(*) n FROM events').get().n, before);
});

/** Outside: 2 hours idle - only background polls let the session expire, real requests keep it. */
function checkOutsideIdle({ db, clockFn: clock, sessions: sessions }, anna) {
  db.exec('DELETE FROM sessions');
  clock.atSec = T0;
  const outsideQuiet = sessions.create(anna.kid, true, true);
  const outsideActive = sessions.create(anna.kid, true, true);
  for (let t = 600; t <= 7000; t += 600) {
    clock.atSec = T0 + t;
    assert.ok(sessions.verify(outsideQuiet, true, true), `ruhig bei ${t}`);
    assert.ok(sessions.verify(outsideActive, true, false), `aktiv bei ${t}`);
  }
  clock.atSec = T0 + 7300;
  assert.equal(sessions.verify(outsideQuiet, true, true), null, 'nur Hintergrundabfragen: nach 2 Stunden Leerlauf abgelaufen');
  assert.ok(sessions.verify(outsideActive, true, false), 'Gegenprobe: mit echten Anfragen bleibt sie');
}

test('Hintergrundabfrage hält die Sitzung nicht wach (kein last_seen); gewöhnliche Anfragen tun es (Gegenprobe), außen läuft der Leerlauf trotz Abfragen ab', () => {
  const { db, clockFn: clock, nowSec } = layout();
  const anna = account(db, 'Anna', 1);
  const sessions = createSessions({ db, nowSec });
  /** last_seen of all sessions ascending; the index picks one of them. */
  const lastSeen = (token) => db.prepare('SELECT last_seen FROM sessions').all().map((z) => Number(z.last_seen)).sort()[token];
  const t1 = sessions.create(anna.kid, false, false);
  clock.atSec = T0 + 1000;
  assert.ok(sessions.verify(t1, false, true), 'Sitzung gilt');
  assert.equal(lastSeen(0), T0, 'ruhig: last_seen bleibt');
  assert.ok(sessions.verify(t1, false, false));
  assert.equal(lastSeen(0), T0 + 1000, 'gewöhnlich: last_seen wird gesetzt');
  assert.ok(sessions.verify(t1, false), 'ohne Angabe wie gewöhnlich');
  checkOutsideIdle({ db, clockFn: clock, sessions: sessions }, anna);
});

test('/sync/state: an unchanged state of the app never acknowledges a change of the guest it has not fetched; a repeat after a lost answer still passes', () => {
  const { db, w, sync } = layout();
  const anna = account(db, 'Anna', 1);
  const { ref } = w.createWish(anna, { title: 'Dose' });
  w.update(anna, ref, { title: 'Dose', note: 'innen 40 mm' });
  error(() => sync.state({ ref, state: 'received', parts_done: 0, parts_total: 0, expected_rev: 1 }), 409);
  assert.deepEqual(sync.state({ ref, state: 'received', expected_rev: 2 }), { ok: true, rev: 2 }, 'after fetching the change');
  assert.deepEqual(sync.state({ ref, state: 'accepted', expected_rev: 2 }), { ok: true, rev: 3 });
  assert.deepEqual(sync.state({ ref, state: 'accepted', expected_rev: 2 }), { ok: true, rev: 3 }, 'the answer got lost: the same request again');
});

test('/sync/state mit expected_rev: ein Stand der App überschreibt keine neuere Änderung des Gasts (409), ohne Angabe oder mit richtiger rev geht es', () => {
  const { db, w, sync } = layout();
  const anna = account(db, 'Anna', 1);
  const { ref } = w.createWish(anna, { title: 'T' });
  w.withdraw(anna, ref);
  error(() => sync.state({ ref, state: 'finished', expected_rev: 1 }), 409);
  assert.equal(db.prepare('SELECT state FROM wishes WHERE ref = ?').get(ref).state, 'withdrawn', 'der Rückzug des Gasts bleibt stehen');
  const ok = sync.state({ ref, parts_total: 2, expected_rev: 2 });
  assert.deepEqual(ok, { ok: true, rev: 3 }, 'mit der richtigen rev geht es');
  assert.deepEqual(sync.state({ ref, parts_total: 3 }), { ok: true, rev: 4 }, 'ohne Angabe wie bisher');
  error(() => sync.state({ ref, parts_total: 3, expected_rev: -1 }), 400);
  error(() => sync.state({ ref, parts_total: 3, expected_rev: 'x' }), 400);
});

test('/sync/state: an impossible date in the edition is a 400, not a crash (counter-check: a real date is stored)', () => {
  const { db, w, sync } = layout();
  const { ref } = w.createWish(account(db, 'Anna', 101), { title: 'Vase', quantity: 1 });
  /** State call with a desired date. */
  const send = (day) => sync.state({ ref, edition: { title: 'Vase', link: null, material: null, quantity: 1, wanted_by: day } });
  for (const day of ['2026-13-01', '2026-02-30', '2026-00-10', '2026-01-99', 'soon']) assert.match(error(() => send(day), 400), /wanted_by/);
  send('2028-02-29');
  assert.equal(db.prepare('SELECT wish_until FROM wishes WHERE ref = ?').get(ref).wish_until, '2028-02-29');
});
