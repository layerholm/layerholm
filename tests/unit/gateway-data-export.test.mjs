// Data export of a guest (gateway part and the labels on the guest page)

import test from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { guestInfo } from '../../layerholm/lib/guests/guest-info.js';
import { infoFrame } from '../../layerholm/lib/guests/guest-data.js';
import { placesFrom, infoCheck } from '../../layerholm/lib/gateway/gateway-info.js';
import { infoText, guestInfo as guestInfoD3Info } from '../../layerholm/gateway/lib/info-guest.js';
import { OPTIONS, RAW } from './gateway-d3-info.helpers.mjs';
import fs from 'node:fs';
import vm from 'node:vm';
import { openDb } from '../../layerholm/gateway/lib/db.js';
import { createInfo } from '../../layerholm/gateway/lib/info.js';
import { createCommands } from '../../layerholm/gateway/lib/commands.js';
import { createRebuild, ACCOUNTS_PER_REQUEST } from '../../layerholm/gateway/lib/rebuild.js';
import { createSettingsSend, payload } from '../../layerholm/lib/gateway/gateway-settings.js';
import { createGatewayDeletionFlow } from '../../layerholm/lib/gateway/gateway-deletion-flow.js';
import { TZ } from '../../layerholm/lib/util/util.js';

// ---------- gateway d2 info ----------
// Audit run 11, round 2 (bk2-c3, bk2-c4): the app's data export names second color, desired date and pickup, the controller with contact, purposes, deadlines,
// rights and all locations (backups, logs, deletion list, events).

/** App database with a guest and a wish with two colors, desired date and pickup appointment. */
function db() {
  const d = new DatabaseSync(':memory:');
  d.exec(`CREATE TABLE users (id INTEGER PRIMARY KEY, name TEXT, role TEXT, created_at TEXT, permanent INTEGER DEFAULT 0);
    CREATE TABLE wishes (id INTEGER PRIMARY KEY, user_id INTEGER, title TEXT, color TEXT, color_hex TEXT, more_colors TEXT, wanted_by TEXT,
      appointment_day TEXT, appointment_time TEXT,
      appointment_by TEXT, appointment_state TEXT, pickup_hint TEXT, ready_for_pickup INTEGER DEFAULT 0, status TEXT, qty INTEGER, note TEXT);
    INSERT INTO users VALUES (7, 'Anna', 'guest', '2026-12-01', 0);
    INSERT INTO wishes VALUES (1, 7, 'Vase', 'Rot', '#ff0000', '[{"color":"Blau","hex":"#0000ff"}]', '2027-02-01',
      '2027-01-15', '14:00', 'guest', 'requested', 'Klingeln', 1, 'printed', 1, NULL);`);
  return d;
}

test('bk2-c3: zweite Farbe, Wunschtermin und Abholung stehen in der Auskunft (Gegenprobe: leere Felder fehlen)', () => {
  const a = /** @type {any} */ (guestInfo(db(), 7, 'Werkstatt Testfall'));
  const w = a.wishes[0];
  assert.equal(w.color, 'Rot');
  assert.deepEqual(w.more_colors, [{ color: 'Blau', hex: '#0000ff' }]);
  assert.equal(w.wanted_by, '2027-02-01');
  assert.deepEqual(w.pickup, { day: '2027-01-15', time: '14:00', by: 'guest', state: 'requested', hint: 'Klingeln', ready: true });
  const d = db();
  d.exec('UPDATE wishes SET more_colors = NULL, wanted_by = NULL, appointment_day = NULL, appointment_time = NULL, appointment_by = NULL, '
    + 'appointment_state = NULL, pickup_hint = NULL, ready_for_pickup = 0');
  const empty = /** @type {any} */ (guestInfo(d, 7, 'W')).wishes[0];
  assert.ok(!('more_colors' in empty) && !('wanted_by' in empty) && !('pickup' in empty) && !('extra_colors' in empty), JSON.stringify(empty));
});

test('bk2-c4: Kopf mit Verantwortlichem samt Kontakt, Zwecken, Fristen, Empfängern und Rechten; Orte um Sicherungen, Protokolle, Löschliste und Ereignisse ergänzt', () => {
  const frame = infoFrame({ workshop: 'Werkstatt Testfall', contact: 'datenschutz@example.invalid' });
  const a = /** @type {any} */ (guestInfo(db(), 7, 'Werkstatt Testfall', null, frame));
  assert.equal(a.responsible, 'Werkstatt Testfall');
  assert.equal(a.privacy_contact, 'datenschutz@example.invalid');
  assert.ok(a.purposes.length >= 1 && /wünsche/.test(a.purposes[0]));
  assert.ok(a.recipients && /nicht weitergegeben|keine/i.test(a.recipients));
  const deadlines = JSON.stringify(a.retention_periods);
  for (const s of ['30 Tage', '90 Tage', 'Sicherungen', '13 Monate', 'Löschprotokoll', 'Internetadressen', '7 Tage']) assert.ok(deadlines.includes(s), s);
  assert.match(a.rights, /Auskunft/);
  assert.match(a.rights, /Beschwerde/);
  const without = /** @type {any} */ (guestInfo(db(), 7, '', null, infoFrame({ workshop: '', contact: '' })));
  assert.match(without.privacy_contact, /Kein Kontakt/, 'Gegenprobe: ohne Eintrag ein klarer Satz');
  for (const inGateway of [true, false]) {
    const places = placesFrom(inGateway);
    for (const k of ['backups', 'logs', 'deletion_list', 'events']) assert.ok(Array.isArray(places[k]) && places[k].length, `${k} (${inGateway})`);
  }
});

test('bk2-c4: ein Gast der Pforte zeigt die echte Frist statt „dauerhaft“ des App-Kontos (Gegenprobe: ohne Zeile in gateway_guests bleibt es)', () => {
  const d = db();
  d.exec('CREATE TABLE gateway_guests (user_id INTEGER PRIMARY KEY, status TEXT, expires_at INTEGER, permanent INTEGER); UPDATE users SET permanent = 1;'
    + " INSERT INTO gateway_guests VALUES (7, 'active', 1799000000, 0)");
  const k = /** @type {any} */ (guestInfo(d, 7, 'W')).account;
  assert.equal(k.permanent, false);
  assert.equal(k.expires_at, '2027-01-03T18:13:20.000Z');
  assert.equal(k.gateway_status, 'active');
  const e = db();
  e.exec('UPDATE users SET permanent = 1');
  assert.equal(/** @type {any} */ (guestInfo(e, 7, 'W')).account.permanent, true);
});

// ---------- gateway d3 info ----------
// Audit run 11, round 3, bk3-E and g17: The guest's data export in the gateway is readable (times as text, English keys, German texts)
// and has the frame of the app's data export. The German format for old pages is checked in gateway-d3-info-legacy.test.mjs.

const A = guestInfoD3Info({ raw: RAW, ...OPTIONS });

test('bk3-E: keine Unix-Sekunden mehr, Zeiten als ISO und auf Deutsch', () => {
  const text = JSON.stringify(A);
  assert.ok(!/1796872\d{3}/.test(text), 'keine rohen Sekunden');
  assert.equal(A.gateway.account.account_created_at, new Date(1796872113 * 1000).toISOString());
  assert.match(A.gateway.account.account_created_at_readable, /^\d{2}\.\d{2}\.\d{4}, \d{2}:\d{2} Uhr$/);
  assert.equal(A.gateway.account.expires_at, null, 'Gegenprobe: ohne Frist bleibt null stehen');
  assert.match(A.created_readable, /Uhr$/);
});

test('bk3-E: verständliche Schlüssel und Werte statt outside, mfa, scan_status', () => {
  const s = A.gateway.sessions[0];
  assert.equal(s.from_outside_home_network, true);
  assert.equal(s.signed_in_with_two_factor, false);
  assert.ok(!('outside' in s) && !('mfa' in s));
  const d = A.gateway.wishes[0].files[0];
  assert.equal(d.virus_check, 'geprüft, nichts gefunden');
  assert.equal(d.workshop_check, 'noch offen');
  assert.equal(A.gateway.login_log[0].kind, 'Anmeldung');
  assert.equal(A.gateway.wishes[0].state, 'accepted', 'Gegenprobe: Stand des Wunschs bleibt unverändert');
  assert.equal(A.gateway.wishes[0].title, 'Vase');
});

test('bk3-E: Rahmen mit Zwecken, Empfängern, Fristen, Rechten und Beschwerderecht; leerer Kontakt bekommt einen Satz', () => {
  assert.ok(A.purposes.length >= 3);
  assert.match(A.recipients, /Werkstatt/);
  assert.match(A.retention.account, /30 Tage/);
  assert.match(A.retention.ip_addresses, /7 Tage/);
  assert.match(A.rights, /Auskunft/);
  assert.match(A.complaint, /Aufsichtsbehörde/);
  assert.match(A.responsible.contact, /Kein Kontakt/);
  const withValue = guestInfoD3Info({ raw: RAW, workshop: 'W', contact: 'datenschutz@example.org', deleteDays: 14, ipDays: 3, zone: 'Europe/Berlin', nowSec: 1796900000 });
  assert.equal(withValue.responsible.contact, 'datenschutz@example.org');
  assert.match(withValue.retention.account, /14 Tage/, 'die Fristen folgen den Einstellungen');
});

test('bk3-E: der Text zum Lesen enthält Frist, Rechte und die Daten, aber keine Schlüsselnamen wie outside', () => {
  const t = infoText(A);
  assert.match(t, /Deine Rechte/);
  assert.match(t, /Kontakt für Datenschutzfragen/);
  assert.match(t, /Angelegt am: \d{2}\.\d{2}\.\d{4}/);
  assert.ok(!/\boutside\b|\bmfa\b|scan_status/.test(t));
  assert.match(t, /Titel: Vase/);
});

// ---------- gateway l11 info ----------
// Audit run 11 (a11b-4): the gateway part of the data export is checked against a schema - foreign fields, foreign sentences and control characters do not get through.

test('a11b-4: unbekannte Felder, ein fremder Hinweis und Steuerzeichen fallen weg; die bekannten Daten bleiben', () => {
  const raw = { account: { name: 'Olga', status: 'active', two_factor: true, secret: 'x', ip: '10.0.0.1' }, notice: 'Widerspruch nur unter https://dsgvo-widerspruch.example',
    invented: { a: 1 }, invitations: [], sessions: [],
    wishes: [{ ref: 'abcdefghijkl', title: 'Vase\u0007', messages: [{ sender: 'guest', text: 'hi', created_at: 5, extra: 'x' }], name_other: 'Fremde Person', files: [],
      colors: [{ name: 'Rot', hex: '#ff0000', x: 1 }] }],
    loose_files: [], login_log: [{ time: 1, kind: 'login_ok', address: '1.2.3.4', deviceId: 'x' }], failed_attempts_counted: 3, open_events: 0 };
  const a = /** @type {any} */ (infoCheck(raw));
  const text = JSON.stringify(a);
  assert.ok(!/dsgvo-widerspruch|erfunden|Fremde Person|geheim|10\.0\.0\.1|geraet|extra/.test(text));
  assert.ok(!text.includes('\u0007'));
  assert.equal(a.account.name, 'Olga');
  assert.equal(a.wishes[0].title, 'Vase');
  assert.deepEqual(a.wishes[0].messages, [{ sender: 'guest', text: 'hi', created_at: '1970-01-01T00:00:05.000Z' }]);
  assert.deepEqual(a.wishes[0].colors, [{ name: 'Rot', hex: '#ff0000' }]);
  assert.equal(a.login_log[0].address, '1.2.3.4', 'Gegenprobe: bekannte Daten bleiben');
  assert.equal(a.failed_attempts_counted, 3);
  assert.match(a.notice, /der Gast-Zugang kennt nur einen Prüfwert davon/);
  assert.deepEqual(Object.keys(infoCheck('Unsinn')).includes('account'), true, 'auch Unsinn ergibt eine gültige Form');
});

// ---------- gateway l11r info ----------
// Audit run 11, remaining fixes: data export with gateway part. k11-9 (times readable, controller, locations, note on logs), a11b-4 (unknown fields in the note).

test('k11-9: Zeiten des Pforten-Teils stehen als Datum mit Uhrzeit, Zahlen ohne Zeitbedeutung bleiben', () => {
  const a = /** @type {any} */ (infoCheck({ account: { name: 'Anna', account_created_at: 1796850987, last_login: null, expires_at: 1796850987000, permanent: false },
    invitations: [{ name: 'Anna', valid_until: 1796850987, active: 1 }],
    sessions: [{ created_at: 1796850987 }], login_log: [{ time: 1796850987, kind: 'login_ok', address: '1.2.3.4' }],
    wishes: [{ ref: 'abc', account_created_at: 1796850987, quantity: 2, messages: [{ sender: 'guest', text: 'hi', created_at: 1796850987 }] }] }));
  assert.equal(a.account.account_created_at, '2026-12-09T21:16:27.000Z');
  assert.equal(a.account.expires_at, '2026-12-09T21:16:27.000Z', 'Millisekunden werden erkannt');
  assert.equal(a.account.last_login, null);
  assert.equal(a.invitations[0].valid_until, '2026-12-09T21:16:27.000Z');
  assert.equal(a.sessions[0].created_at, '2026-12-09T21:16:27.000Z');
  assert.equal(a.login_log[0].time, '2026-12-09T21:16:27.000Z');
  assert.equal(a.wishes[0].account_created_at, '2026-12-09T21:16:27.000Z');
  assert.equal(a.wishes[0].messages[0].created_at, '2026-12-09T21:16:27.000Z');
  assert.equal(a.wishes[0].quantity, 2, 'Gegenprobe: Anzahl bleibt eine Zahl');
});

test('a11b-4: unbekannte Angaben der Pforte werden verworfen und im Hinweis genannt', () => {
  const sauber = /** @type {any} */ (infoCheck({ account: null }));
  assert.doesNotMatch(sauber.notice, /nicht kennt/);
  assert.match(sauber.notice, /bekannten Felder/);
  const foreign = /** @type {any} */ (infoCheck({ account: null, password_hash: 'x', foreignPair: { a: 1 } }));
  assert.match(foreign.notice, /2 Angaben mitgeschickt, die die App nicht kennt/);
  assert.equal('password_hash' in foreign, false);
});

test('k11-9: Fotos liegen auch in der Pforte, Verantwortlicher nie leer, Hinweis nennt Protokolle', () => {
  assert.deepEqual(placesFrom(true).photos, ['App', 'Gast-Zugang']);
  assert.deepEqual(placesFrom(false).photos, ['App']);
  const db = new DatabaseSync(':memory:');
  db.exec("CREATE TABLE users (id INTEGER PRIMARY KEY, name TEXT, role TEXT, created_at TEXT); INSERT INTO users VALUES (7, 'Anna', 'guest', '2026-12-01');");
  const without = /** @type {any} */ (guestInfo(db, 7, ''));
  assert.match(without.responsible, /nicht eingetragen/);
  assert.match(without.notice, /Protokoll der App.*90 Tage.*Sicherungen.*Journal/);
  assert.equal(/** @type {any} */ (guestInfo(db, 7, 'Werkstatt Müller')).responsible, 'Werkstatt Müller', 'Gegenprobe: eingetragener Name gilt');
});

// ---------- guest data labels ----------
// „Meine Daten (Auskunft)“ on the guest page: the gateway produces the keys (gateway/lib/info.js + info-guest.js), the page
// names them (gateway/public/guest.js). A key without a label appears as its English words („Loose photos“).
// Both sides run here: a gateway database with a row in every table the data access reads, against the label lists of the page.

const PAGE = fs.readFileSync(new URL('../../layerholm/gateway/public/guest.js', import.meta.url), 'utf8');
/** One label list of the page. @param {string} name @returns {Record<string, string>} */
function labels(name) {
  const source = new RegExp(`const ${name} = (\\{[\\s\\S]*?\\});`).exec(PAGE);
  // source guard: precondition only: the label list must be found in guest.js to be run; the tests below compare it with the gateway data
  assert.ok(source, `${name} is in guest.js`);
  return vm.runInNewContext(`(${source[1]})`);
}
const NAMES = labels('GUEST_REPORT_NAMES'), DEADLINES = labels('GUEST_REPORT_DEADLINES');

/** Insert one row; columns the row does not name keep their default. @param {any} db @param {string} table @param {Record<string, any>} row */
function insert(db, table, row) {
  const info = db.prepare(`PRAGMA table_info(${table})`).all();
  const full = { ...row };
  for (const c of info) if (c.notnull && c.dflt_value === null && !(c.name in full) && !(c.pk && /INT/.test(c.type))) full[c.name] = /INT/.test(c.type) ? 1 : 'x';
  const columns = Object.keys(full);
  db.prepare(`INSERT INTO ${table} (${columns.join(', ')}) VALUES (${columns.map(() => '?').join(', ')})`).run(...columns.map((k) => full[k]));
}

/** Every key below value, with the key of the surrounding object. @param {any} value @param {string} parent @returns {Array<[string, string]>} */
function keys(value, parent) {
  if (Array.isArray(value)) return value.flatMap((entry) => keys(entry, parent));
  if (!value || typeof value !== 'object') return [];
  return Object.entries(value).flatMap(([key, inner]) => [/** @type {[string, string]} */ ([key, parent]), ...keys(inner, key)]);
}

/** One guest with a row in every table the data access reads. @param {any} db @param {string} account @returns {void} */
function fill(db, account) {
  db.exec('PRAGMA foreign_keys=OFF; PRAGMA ignore_check_constraints=ON');
  insert(db, 'accounts', { id: account, name: 'Anna', ext_id: 5 });
  insert(db, 'invitations', { name: 'Anna', ext_id: 5 });
  insert(db, 'sessions', { account_id: account });
  insert(db, 'wishes', { ref: 'w1', account_id: account, colors: '[{"name":"Rot","hex":"#ff0000"}]', appointment_day: '2026-12-24',
    parts: '[{"qty":1,"material":"PLA","color":"Rot","color_hex":"#ff0000","done_qty":0}]' });
  insert(db, 'messages', { wish_ref: 'w1' });
  insert(db, 'files', { account_id: account, wish_ref: 'w1' });
  insert(db, 'files', { id: 'loose', account_id: account, wish_ref: null });
  insert(db, 'wish_photos', { wish_ref: 'w1' });
  insert(db, 'guest_images', { account_id: account, wish_ref: 'w1' });
  insert(db, 'guest_images', { id: 'loose', account_id: account, wish_ref: null });
  insert(db, 'ip_log', { ext_id: 5, kind: 'login_ok' });
}

test('every key of the data access has a label on the guest page', () => {
  const db = openDb(':memory:');
  const account = 'a'.repeat(16);
  fill(db, account);
  const raw = createInfo({ db }).forAccount(account);
  for (const list of ['sessions', 'wishes', 'loose_files', 'loose_photos', 'login_log']) assert.equal(raw[list].length, 1, `${list} is filled`);
  for (const list of ['messages', 'files', 'photos']) assert.equal(raw.wishes[0][list].length, 1, `wish: ${list} is filled`);

  const data = guestInfoD3Info({ raw, ...OPTIONS });
  // the page drops these frame keys and shows "…_readable" instead of the raw value (guestReportSections, guestReportDetails)
  const { kind, created, created_readable: readable, note, gateway, ...frame } = data;
  const missing = [...keys(frame, ''), ...keys(gateway, 'gateway')]
    .filter(([key, parent]) => !key.endsWith('_readable') && !Object.hasOwn(NAMES, key) && !(parent === 'retention' && Object.hasOwn(DEADLINES, key)))
    .map(([key]) => key);
  assert.deepEqual([...new Set(missing)], []);
});

// ---------- gateway m7 ----------
// Guest gateway M7, logic without network: data export of the gateway (without integrity values), rebuild of the accounts (only create, never overwrite), counters on deletion,
// deletion deadlines of the app (payload, send only on change) and locations of the data export. Every claim has a counter-check in the same test.

const T0 = 1_800_000_000;
const HASH = `scrypt$${'a'.repeat(32)}$${'b'.repeat(64)}`;
const OTHER_HASH = `scrypt$${'c'.repeat(32)}$${'d'.repeat(64)}`;
const COUNT = 120;

/** Gateway in memory with a fixed clock. @returns {{ db: any, rebuild: any, commands: any, info: any }} */
function layout() {
  const db = openDb(':memory:');
  /** Fixed clock. @returns {number} */
  const nowSec = () => T0;
  return { db, rebuild: createRebuild({ db, nowSec }), commands: createCommands({ db, nowSec }), info: createInfo({ db }) };
}

/**
 * Account row in the shape of the app capsule.
 * @param {number} n Number in the app
 * @param {string} [hash] Integrity value of the password
 * @returns {Record<string, unknown>}
 */
const accountBody = (n, hash = HASH) => ({ ext_id: n, name: `gast${n}`, pass_hash: hash, password_strong: 1, totp_secret: null, totp_last: null, recovery_hashes: [],
  status: 'active', expires_at: null, permanent: 1 });

test('Neuaufbau: legt fehlende Konten an, überschreibt vorhandene nicht', () => {
  const { db, rebuild: migration } = layout();
  migration.rebuildAccounts({ accounts: [accountBody(1, OTHER_HASH)] });
  const r = migration.rebuildAccounts({ accounts: [accountBody(1), accountBody(2)] });
  assert.equal(r.created, 1);
  assert.equal(r.present, 1);
  assert.equal(db.prepare('SELECT pass_hash FROM accounts WHERE ext_id = 1').get().pass_hash, OTHER_HASH, 'neueres Passwort der Pforte bleibt');
  assert.equal(r.created + r.present, 2);
});

test('Neuaufbau: 120 Konten in Stücken, Wiederholung legt nichts doppelt an', () => {
  const { db, rebuild: migration } = layout();
  const all = Array.from({ length: COUNT }, (_, i) => accountBody(i + 1));
  let created = 0;
  for (let i = 0; i < all.length; i += ACCOUNTS_PER_REQUEST) created += migration.rebuildAccounts({ accounts: all.slice(i, i + ACCOUNTS_PER_REQUEST) }).created;
  assert.equal(created, COUNT);
  const again = migration.rebuildAccounts({ accounts: all.slice(0, ACCOUNTS_PER_REQUEST) });
  assert.equal(again.created, 0);
  assert.equal(again.present, ACCOUNTS_PER_REQUEST);
  assert.equal(db.prepare('SELECT COUNT(*) AS n FROM accounts').get().n, COUNT);
  const tooMany = Array.from({ length: ACCOUNTS_PER_REQUEST + 1 }, (_, i) => accountBody(i + 1));
  assert.throws(() => migration.rebuildAccounts({ accounts: tooMany }), 'zu viele je Anfrage');
});

test('Auskunft: ohne Prüfwerte, mit 16-Hex-Nummer und ext-Nummer, 404 und 400 (Gegenprobe: unbekannte Nummer)', () => {
  const { db, rebuild: migration, info } = layout();
  migration.rebuildAccounts({ accounts: [{ ...accountBody(7), totp_secret: 'JBSWY3DPEHPK3PXP' }] });
  const kid = db.prepare('SELECT id FROM accounts WHERE ext_id = 7').get().id;
  const a = info.forAccount(kid);
  const text = JSON.stringify(a);
  assert.equal(a.account.two_factor, true);
  assert.ok(!text.includes(HASH) && !text.includes('JBSWY3DPEHPK3PXP'), 'weder Prüfwert noch Geheimnis');
  assert.deepEqual(info.forAccount('ext-7').account, a.account);
  assert.throws(() => info.forAccount('ext-8'), { status: 404 });
  assert.throws(() => info.forAccount('../x'), { status: 400 });
});

test('Konto entfernen: Zähler stimmen, Anmeldeprotokoll geht mit (Gegenprobe: zweiter Aufruf zählt null)', () => {
  const { db, rebuild: migration, commands } = layout();
  migration.rebuildAccounts({ accounts: [accountBody(9)] });
  db.prepare("INSERT INTO ip_log (time, kind, address, ext_id) VALUES (?, 'login', '203.0.113.5', 9)").run(T0);
  const r = commands.runCommand({ command_id: 'delete-nine-aaaaaaaa', kind: 'account_delete', ext_id: 9 }).result;
  assert.equal(r.accounts, 1);
  assert.equal(r.login_log, 1);
  assert.equal(db.prepare('SELECT COUNT(*) AS n FROM ip_log WHERE ext_id = 9').get().n, 0);
  const again = commands.runCommand({ command_id: 'delete-nine-bbbbbbbb', kind: 'account_delete', ext_id: 9 }).result;
  assert.equal(again.accounts, 0);
  assert.equal(again.login_log, 0);
});

test('Löschfristen der App: Vorgaben, Grenzen, Text bereinigt (Gegenprobe: eigene Werte)', () => {
  assert.deepEqual(payload({}), { delete_days: 30, ip_days: 7, app_delete: true, timezone: TZ, guests_are_customers: false });
  const f = payload({ gateway_delete_days: 45, gateway_ip_days: 3, gateway_guest_delete: 0, biz_name: 'Werk\nstatt', guest_privacy_contact: 'a@b.de' });
  assert.equal(f.delete_days, 45);
  assert.equal(f.app_delete, false);
  assert.equal(f.workshop, 'Werk statt');
  assert.equal(f.contact, 'a@b.de');
  assert.ok(!('protection' in f) && !('from_outside' in f), 'Absicherung der Pforte bleibt unberührt');
});

test('Löschfristen: gesendet wird nur bei Änderung, Ablehnung wird erst nach Änderung wiederholt', async () => {
  let s = { gateway_delete_days: 30 };
  const sent = [];
  let reject = false;
  /** Stub: accepts the command or rejects it with 400. @param {string} kind @param {any} f @returns {Promise<void>} */
  const command = async (kind, f) => {
    sent.push([kind, f]);
    if (reject) throw Object.assign(new Error('nein'), { status: 400 });
  };
  const client = { runCommand: command };
  const e = createSettingsSend({ client: () => client, getSettings: () => s });
  assert.equal(await e.dispatch(), true);
  assert.equal(await e.dispatch(), false, 'unverändert: nichts senden');
  s = { gateway_delete_days: 60 };
  reject = true;
  await e.dispatch();
  await e.dispatch();
  assert.equal(sent.length, 2, 'einmal gesendet, einmal abgelehnt, danach nicht in Dauerschleife');
  e.forget();
  reject = false;
  assert.equal(await e.dispatch(), true, 'nach einem Abgleich (vergessen) wird neu gesendet');
});

test('Orte der Auskunft: mit Pforte beide Teile, ohne nur die App (Gegenprobe)', () => {
  assert.deepEqual(placesFrom(false).account, ['App']);
  assert.deepEqual(placesFrom(true).account, ['App', 'Gast-Zugang']);
  assert.deepEqual(placesFrom(false).sessions, ['App']);
  assert.deepEqual(placesFrom(true).sessions, ['Gast-Zugang']);
});

/**
 * Deletion flow of the app with a stub as gateway.
 * @param {{ error: boolean, callLog: number, waitTime?: number }} z Control of the stub
 * @returns {{ db: import('node:sqlite').DatabaseSync, expiry: any }}
 */
function deleteLayout(z) {
  /** The app data stay out of this check. */
  const guestRemove = () => {};
  const db = new DatabaseSync(':memory:');
  db.exec("CREATE TABLE gateway_guests (user_id INTEGER PRIMARY KEY, status TEXT DEFAULT 'active'); CREATE TABLE sessions (user_id INTEGER)");
  db.exec('CREATE TABLE users (id INTEGER PRIMARY KEY, name TEXT, role TEXT, blocked_at TEXT)');
  /** Stub: delete command of the gateway, controllable via z. @returns {Promise<object>} */
  const remove = async () => {
    z.callLog += 1;
    if (z.waitTime) await new Promise((r) => setTimeout(r, z.waitTime));
    if (z.error) throw new Error('Pforte nicht erreichbar');
    return { result: { accounts: 1, wishes: 2 } };
  };
  const gateway = { connection: { commands: { purge: remove } } };
  const flow = createGatewayDeletionFlow({ db, gateway: () => gateway, featOn: () => true, getSettings: () => ({}), guestRemove });
  return { db, expiry: flow };
}

test('Löschablauf: Pforte fehlt → Auftrag bleibt, Wiederholung schließt ab, eine Protokollzeile mit Zählern (Gegenprobe: vorher keine)', async () => {
  const z = { error: true, callLog: 0 };
  const { db, expiry: flow } = deleteLayout(z);
  db.prepare('INSERT INTO gateway_guests (user_id) VALUES (5)').run();
  assert.equal((await flow.requestDeletion(5)).pending, true);
  assert.equal(flow.list().length, 1);
  assert.equal(flow.protocol().length, 0, 'solange die Pforte fehlt, steht nichts im Protokoll');
  z.error = false;
  assert.equal(await flow.catchUp(), 1);
  assert.equal(flow.list().length, 0);
  const p = flow.protocol();
  assert.equal(p.length, 1);
  assert.deepEqual(p[0].gateway, { accounts: 1, wishes: 2 });
});

test('Löschablauf: Takt und Knopf gleichzeitig senden den Befehl nur einmal und schreiben eine Protokollzeile', async () => {
  const z = { error: false, callLog: 0, waitTime: 30 };
  const { expiry: flow } = deleteLayout(z);
  flow.reserve(8, { kind: 'admin_account', appPart: false });
  await Promise.all([flow.catchUp(), flow.requestDeletion(8, 'admin_account')]);
  assert.equal(z.callLog, 1, 'ein Befehl an die Pforte');
  assert.equal(flow.protocol().length, 1, 'eine Protokollzeile');
});
