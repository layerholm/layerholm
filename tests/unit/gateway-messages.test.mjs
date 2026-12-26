// Guest gateway: log, throttled messages and the texts guests read

import test from 'node:test';
import assert from 'node:assert/strict';
import { logCount } from '../../layerholm/lib/gateway/gateway-guests.js';
import { createReportThrottle, addendumText, virusText } from '../../layerholm/lib/gateway/gateway-report-throttle.js';
import fs from 'node:fs';
import { DELETE_TEXT, infoFrame } from '../../layerholm/lib/guests/guest-data.js';
import { DatabaseSync } from 'node:sqlite';
import { guestEntry } from '../../layerholm/lib/gateway/gateway-rebuild-data.js';
import path from 'node:path';
import { openDb } from '../../layerholm/gateway/lib/db.js';
import { createCommands } from '../../layerholm/gateway/lib/commands.js';
import { writeEvent } from '../../layerholm/gateway/lib/helpers.js';
import { tempDir } from '../../tools/temp-run.mjs';

// ---------- gateway d2 log ----------
// Audit run 11, round 2: the deletion log offers all entries via ?all=1 (up to the upper limit), otherwise the last 100.

test('Löschprotokoll: Vorgabe 100, mit all=1 die Obergrenze (Gegenprobe: andere Werte gelten nicht als „alle“)', () => {
  assert.equal(logCount('/api/gateway/deletion-log'), 100);
  assert.equal(logCount('/api/gateway/deletion-log?all=1'), 500);
  assert.equal(logCount('/api/gateway/deletion-log?all=0'), 100);
  assert.equal(logCount('/api/gateway/deletion-log?all=yes'), 100);
  assert.equal(logCount(undefined), 100);
});

// ---------- gateway l11 report throttle ----------
// Audit run 11 (a11b-1): messages from the guest gateway are throttled per kind, without gateway text, and discarded ones are added as a count in the next window.

test('a11b-1: nach zehn Meldungen je Stunde wird verworfen, die erste verworfene steht im Protokoll; im nächsten Fenster kommt die Zahl nach', () => {
  let now = 1_000_000;
  const throttle = createReportThrottle({ nowMs: () => now, max: 10, windowMs: 3_600_000 });
  const results = Array.from({ length: 300 }, () => throttle('virus'));
  assert.equal(results.filter((r) => r.permitted).length, 10);
  assert.equal(results.filter((r) => r.firstDropped).length, 1);
  assert.equal(throttle('fresh').permitted, true, 'Gegenprobe: eine andere Art ist nicht betroffen');
  now += 3_600_000;
  const after = throttle('virus');
  assert.deepEqual({ permitted: after.permitted, followUp: after.followUp }, { permitted: true, followUp: 290 });
  assert.equal(throttle('virus').followUp, 0, 'der Nachtrag kommt nur einmal');
});

test('a11b-1: der Text der Virus-Meldung ist fest, ein Nachtrag nennt nur die Zahl', () => {
  assert.equal(virusText(0), 'Die Gast-Pforte hat eine Datei mit Schadsoftware abgewiesen. Sie wurde nicht gespeichert.');
  assert.match(virusText(7), /7 weitere Meldungen/);
  assert.equal(addendumText(0), '');
});

// ---------- gateway d2 texts ----------
// Audit run 11, round 2 (bk2-c6, c7, c8): privacy text of the gateway, deletion text of the app and record of processing activities name
// journal, counters and names in queue and capsule.

/** Read a file from the project as text. */
const read = (/** @type {string} */ p) => fs.readFileSync(new URL(`../../${p}`, import.meta.url), 'utf8');

// source guard: privacy notice, deletion text of the app and processing record are texts and must say the same
test('bk2-c6/c7/c8: die Texte sagen, was stimmt', () => {
  const ds = read('layerholm/gateway/public/privacy-text.js');
  assert.match(ds, /Journal der Pforte/, 'c6');
  assert.match(ds, /Zähler[^']*Ende des Tages[\s\S]*Ereignisse ohne Namen[^']*30 Tage/, 'c7');
  assert.match(ds, /trägt deinen Namen, bis die App sie ausführt/, 'c8');
  assert.doesNotMatch(ds, /nie deinen Namen\. Spielt/, 'der zu enge Satz ist weg');
  assert.match(DELETE_TEXT, /kurz warten muss, trägt ihn bis zur Ausführung/, 'c8 im Text der App');
  const vz = read('docs/legal/PROCESSING-RECORD.md');
  assert.match(vz, /Gast-Pforte: Journal \|[^\n]*gekürzte IP/, 'c6');
  assert.match(vz, /Gast-Pforte: Zähler und Ereignisse[^\n]*kontingent/, 'c7');
});

// ---------- gateway d3 guidance ----------
// Audit run 11, round 3 (s3-1, f3d3-5), without app guests since M9: The gateway guides every guest. guestEntry adds the entry in gateway_guests from the capsule
// (rebuild), and the data export always names the gateway's deadline for guests.

const NOW = Date.parse('2027-03-01T12:00:00.000Z');

test('s3-1: guestEntry legt den Eintrag an (Stand der Kapsel), ein zweiter Lauf ändert nur den Stand', () => {
  const db = new DatabaseSync(':memory:');
  db.exec(`CREATE TABLE gateway_guests (user_id INTEGER PRIMARY KEY, status TEXT NOT NULL DEFAULT 'invited', invitation_until INTEGER NOT NULL, expires_at INTEGER,
    permanent INTEGER NOT NULL DEFAULT 0, account_id TEXT, account_created_at TEXT NOT NULL)`);
  guestEntry(db, { id: 1 }, { status: 'blocked', expires_at: 1900000000, permanent: 0 }, NOW);
  const z = db.prepare('SELECT * FROM gateway_guests WHERE user_id = 1').get();
  assert.equal(z?.status, 'blocked');
  assert.equal(z?.expires_at, 1900000000);
  assert.equal(z?.invitation_until, 0);
  guestEntry(db, { id: 1 }, { status: 'active', expires_at: null, permanent: 1 }, NOW);
  const n = db.prepare('SELECT * FROM gateway_guests WHERE user_id = 1').get();
  assert.deepEqual([n?.status, n?.expires_at, n?.permanent], ['active', null, 1]);
  assert.equal(db.prepare('SELECT COUNT(*) AS n FROM gateway_guests').get()?.n, 1);
});

test('f3d3-5: die Auskunft nennt die Frist der Pforte (Dauer ab Einlösen, Löschung nach Ablauf), keine Sperre nach Nichtbenutzung', () => {
  const who = { workshop: 'W', contact: 'k@example.org' };
  const deadline = JSON.stringify(infoFrame(who, { gatewayDeleteDays: 14 }).retention_periods);
  assert.match(deadline, /Einlösen/);
  assert.match(deadline, /14 Tage nach Ablauf/);
  assert.doesNotMatch(deadline, /ohne Anmeldung gesperrt/, 'die frühere App-Regel „nach 30 Tagen ohne Anmeldung“ gibt es nicht mehr');
});

// ---------- gateway np ----------
// Audit run 11, re-check (np-1 to np-5, note from f3): small leftovers in the gateway and guest data export.

const SECRET = 'Geheimname-Zq7-Rest';

/** Does the text occur anywhere in the file? @param {string} file @returns {boolean} */
const contains = (file) => fs.existsSync(file) && fs.readFileSync(file).includes(Buffer.from(SECRET, 'utf8'));

test('np-1: nach der Quittung steht der Klarname nicht mehr in gateway.db (Hauptdatei), und secure_delete ist an', () => {
  const d = tempDir('lh-np1-');
  const file = path.join(d, 'gateway.db');
  const db = openDb(file, {});
  assert.equal(Object.values(/** @type {any} */ (db.prepare('PRAGMA secure_delete').get()))[0], 1, 'secure_delete an');
  const now = Math.floor(Date.now() / 1000);
  writeEvent(db, 'account_deleted', { ext_id: 5, self: true, name: SECRET }, now);
  db.exec('PRAGMA wal_checkpoint(TRUNCATE)');
  assert.equal(contains(file), true, 'Vorbedingung: der Name steht in der Hauptdatei');
  const b = createCommands({ db, nowSec: () => now, filesFolder: null });
  b.receipt({ until_seq: 1000000 });
  assert.equal(contains(file), false, 'nach der Quittung nicht mehr in der Hauptdatei');
  assert.equal(contains(`${file}-wal`), false, 'und nicht im Journal');
  db.close();
});

test('np-4: derselbe Gast steht nach zwei Meldungen nur einmal auf der Löschliste (Gegenprobe: andere Nummer oder anderer Name zählt extra)', async () => {
  const { createDeleteList, deleteListRead } = await import('../../layerholm/lib/db/delete-list.js');
  const dir = tempDir('np4-');
  const db = new DatabaseSync(':memory:');
  db.exec('CREATE TABLE settings (key TEXT PRIMARY KEY, value TEXT)');
  const list = createDeleteList({ db: /** @type {any} */ (db), DATA_DIR: dir, transaction: (/** @type {Function} */ f) => f(), deleteGuestData: () => {} });
  list.rememberGuest(4, 'Anna');
  list.rememberGuest(4, 'Anna');
  assert.equal(deleteListRead(dir).filter((e) => e.kind === 'guest' && e.id === 4).length, 1);
  list.rememberGuest(5, 'Anna');
  list.rememberGuest(4, 'Bert');
  assert.equal(deleteListRead(dir).length, 3);
});
