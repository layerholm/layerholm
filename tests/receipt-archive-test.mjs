// Receipt archive: store receipts as files (folder and SMB stub), never overwrite, report changed content,
// rotate customer data versions (own folders only), schedule, feature off → nothing happens, only admin may configure,
// password never to the browser, notification on errors (only to a local ntfy stub), status/HA, NAS copy stays intact.
import fs from 'node:fs';
import path from 'node:path';
import http from 'node:http';
import crypto from 'node:crypto';
import { DatabaseSync } from 'node:sqlite';
import { pathToFileURL, fileURLToPath } from 'node:url';
import { APP, ok, startServer, client, waitUntil, fontsMissing, tempDir } from './helpers.mjs';
import { ARCHIVE_NOTIFY_KIND } from './legacy/german-data.mjs';
import { CUSTOMERS_FOLDER, RECEIPTS_FOLDER, CUSTOMERS_FILE, ORDERS_FILE, LEDGER_FILE } from '../layerholm/lib/util/user-file-names.js';

const SP = path.dirname(fileURLToPath(import.meta.url));
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const tmp = tempDir('lh-ba-');
const ls = (d) => (fs.existsSync(d) ? fs.readdirSync(d).sort() : []);

// ---------- Part 1: pure functions and timer in the process (without server) ----------
const ba = await import(pathToFileURL(`${APP}/lib/billing/receipt-archive.js`).href);
{
  const d = (s) => new Date(s); // local time
  const daily = { mode: 'daily', time: '02:30', day: 0 };
  const weekly = { mode: 'weekly', time: '03:30', day: 0 }; // Sunday
  const iso = (x) => `${x.getFullYear()}-${String(x.getMonth() + 1).padStart(2, '0')}-${String(x.getDate()).padStart(2, '0')} ${String(x.getHours()).padStart(2, '0')}:${String(x.getMinutes()).padStart(2, '0')}`;
  ok(iso(ba.lastSlot(daily, d('2026-11-25T10:00:00'))) === '2026-11-25 02:30', 'daily: last slot today 02:30');
  ok(iso(ba.lastSlot(daily, d('2026-11-25T01:00:00'))) === '2026-11-24 02:30', 'daily before the time: yesterday');
  ok(iso(ba.nextSlot(daily, d('2026-11-25T10:00:00'))) === '2026-11-26 02:30', 'daily: next slot tomorrow');
  ok(iso(ba.lastSlot(weekly, d('2026-11-25T10:00:00'))) === '2026-11-22 03:30', 'weekly (Sun 03:30) on Wednesday: last Sunday');
  ok(iso(ba.lastSlot(weekly, d('2026-11-29T03:00:00'))) === '2026-11-22 03:30', 'weekly on Sunday before the time: previous week');
  ok(iso(ba.lastSlot(weekly, d('2026-11-29T03:31:00'))) === '2026-11-29 03:30', 'weekly on Sunday after the time: today');
  ok(ba.isDue(daily, undefined, d('2026-11-25T10:00:00')) && ba.isDue(daily, '2026-11-24T23:00:00', d('2026-11-25T10:00:00'))
    && !ba.isDue(daily, d('2026-11-25T02:31:00').toISOString(), d('2026-11-25T10:00:00')), 'due: never run / before the slot; not due: already run afterwards');
  ok(!ba.isDue({ mode: 'manual', time: '02:30', day: 0 }, undefined) && ba.lastSlot({ mode: 'per_receipt', time: '02:30', day: 0 }) === null, '"manual only" and "after each receipt" have no slot');
  class E extends Error { constructor(s, m) { super(m); this.status = s; } }
  const bad = (input, keep) => { try { ba.checkPlan(input, { mode: 'daily', time: '02:30', day: 0, ...(keep ? { keep: 5 } : {}) }, ['daily', 'weekly', 'manual'], E); return false; } catch (e) { return e.status === 400; } };
  ok(bad({ time: '25:00' }) && bad({ mode: 'per_receipt' }) && bad({ day: 7 }) && bad({ keep: 0 }, true) && bad({ keep: 101 }, true), 'Schedule: wrong time/mode/weekday/count rejected');
  const pdfA = Buffer.from('%PDF-1.7\n/ModDate (D:20261125101010Z) <xmp:CreateDate>2026-11-25T10:10:10Z</xmp:CreateDate> /ID [<0123456789abcdef0123456789abcdef> <0123456789abcdef0123456789abcdef>]\nInhalt', 'latin1');
  const pdfB = Buffer.from('%PDF-1.7\n/ModDate (D:20261126111111Z) <xmp:CreateDate>2026-11-26T11:11:11Z</xmp:CreateDate> /ID [<fedcba9876543210fedcba9876543210> <fedcba9876543210fedcba9876543210>]\nInhalt', 'latin1');
  ok(ba.stableHash(pdfA) === ba.stableHash(pdfB) && ba.stableHash(pdfA) !== ba.stableHash(Buffer.from(pdfB.toString('latin1').replace('Inhalt', 'Anders'), 'latin1')), 'Comparison: creation time/ID do not count, content does');

  // Timer with stubs: feature off → nothing; on → due runs; ZUGFeRD fallback
  // Date-independent: simulated clock from the fixed "today" 25.11.2026. receipt-archive.js stamps its runs with
  // new Date() - with the real clock the result would depend on the day and time of the test run.
  const RealDate = Date;
  let simNow = d('2026-11-25T09:00:00').getTime();
  /** Date with simulated clock: without argument = simNow. */
  class SimDate extends RealDate {
    /** Build a date; without argument at the simulated time. @param {...any} a like Date */
    constructor(...a) { super(...(a.length ? a : [simNow])); }
    /** Now according to the simulated clock. @returns {number} simulated time */
    static now() { return simNow; }
  }
  globalThis.Date = /** @type {DateConstructor} */ (/** @type {unknown} */ (SimDate));
  /**
   * Set the clock to t and run the timer.
   * @param {Date} t point in time
   * @returns {Promise<void>}
   */
  const tickAt = async (t) => { simNow = t.getTime(); await mod.tick(new Date(simNow)); };
  /**
   * Point in time a few minutes after the simulated clock.
   * @param {number} min minutes after the simulated clock
   * @returns {Date}
   */
  const later = (min) => new Date(simNow + min * 60000);
  const db = new DatabaseSync(':memory:');
  db.exec(`CREATE TABLE settings (key TEXT PRIMARY KEY, value TEXT); CREATE TABLE invoices (id INTEGER PRIMARY KEY, no TEXT, type TEXT, date TEXT, data TEXT, is_test INTEGER);
    CREATE TABLE dunnings (id INTEGER PRIMARY KEY, invoice_id INTEGER, level INTEGER, date TEXT);
    CREATE TABLE customers (id INTEGER PRIMARY KEY, customer_no TEXT, name TEXT, contact_person TEXT, street TEXT, zip TEXT, city TEXT, country TEXT, email TEXT, phone TEXT, vat_id TEXT, buyer_ref TEXT, notes TEXT, created_at TEXT, is_test INTEGER);
    CREATE TABLE projects (id INTEGER PRIMARY KEY, name TEXT, customer_id INTEGER, stage TEXT, price_agreed REAL, paid INTEGER, invoice_no TEXT, invoice_date TEXT, due_date TEXT, closed INTEGER, created_at TEXT);
    INSERT INTO invoices (id, no, type, date, data) VALUES (1, 'R-2025-001', 'invoice', '2025-12-30', '{"title":"Rechnung"}'), (2, 'R-2026-001', 'invoice', '2026-01-02', NULL);
    INSERT INTO dunnings VALUES (1, 1, 2, '2026-02-01'); INSERT INTO customers (id, customer_no, name) VALUES (1, 'K0001', '@SUMME(1)');`);
  const getSettings = () => Object.fromEntries(db.prepare('SELECT key, value FROM settings').all().map((r) => [r.key, JSON.parse(r.value)]));
  let on = false; const notes = [];
  const unit = path.join(tmp, 'unit-dir');
  fs.mkdirSync(unit, { recursive: true }); // "mounted NAS": the app never creates the target folder itself
  const mod = ba.createReceiptArchive({ db, DATA_DIR: tmp, getSettings, notify: async (k, key, m) => { notes.push([k, key, m.title]); }, HttpError: E,
    featOn: () => on, today: () => '2026-11-25', offsite: { access: () => ({ target: unit, user: '', pass: '', domain: '' }) },
    invoiceMod: { defaultFormat: () => 'zugferd', bookCsv: () => '\uFEFFNummer', attachmentsFor: (id, f) => { if (id === 2 && f === 'zugferd') throw new E(400, 'Käufer-Anschrift fehlt'); return [{ content: Buffer.from(`${f}-${id}`) }]; } },
    dunning: { levelTitle: (l) => ['Zahlungserinnerung', '1. Mahnung', '2. Mahnung'][l - 1], mailParts: (id) => ({ attachment: { content: Buffer.from(`mahnung-${id}`) } }) } });
  db.prepare("INSERT INTO settings VALUES ('receipt_archive', ?)").run(JSON.stringify({ destination: 'nas', receipts: { mode: 'daily', time: '02:30', day: 0 }, customers: { mode: 'manual', time: '03:30', day: 0, keep: 3 } }));
  await tickAt(d('2026-11-25T10:00:00'));
  ok(fs.readdirSync(unit).length === 0, 'Feature off: timer stores nothing');
  let threw = ''; try { mod.publicConfig(); } catch (e) { threw = `${e.status}`; }
  ok(threw === '404', 'Feature off: settings respond 404');
  on = true;
  await tickAt(d('2026-11-25T10:00:00'));
  const f25 = ls(path.join(unit, RECEIPTS_FOLDER, '2025')), f26 = ls(path.join(unit, RECEIPTS_FOLDER, '2026'));
  ok(f25.join() === '2025-12-30_Rechnung_R-2025-001.pdf' && f26.join() === '2026-01-02_Rechnung_R-2026-001.pdf,2026-02-01_1.Mahnung_R-2025-001-M2.pdf', `due → stored, one folder per year: ${[...f25, ...f26].join(', ')}`);
  ok(fs.readFileSync(path.join(unit, RECEIPTS_FOLDER, '2026', '2026-01-02_Rechnung_R-2026-001.pdf'), 'utf8') === 'pdf-2', 'ZUGFeRD not possible → normal PDF (with notice)');
  let st = getSettings().receipt_archive_status.receipts;
  ok(st.ok && st.written === 3 && st.warning_count === 1, `Status: ${st.written} new, ${st.warning_count} notice`);
  ok(!fs.existsSync(path.join(unit, CUSTOMERS_FOLDER)), 'Customer data "manual only": no run');
  await tickAt(d('2026-11-25T11:00:00'));
  ok(getSettings().receipt_archive_status.receipts.at === st.at, 'same day: no second run');
  db.prepare("UPDATE settings SET value = ? WHERE key = 'receipt_archive'").run(JSON.stringify({ destination: 'nas', receipts: { mode: 'per_receipt', time: '02:30', day: 0 }, customers: { mode: 'daily', time: '03:30', day: 0, keep: 3 } }));
  fs.writeFileSync(path.join(unit, RECEIPTS_FOLDER, '2025', '2025-12-30_Rechnung_R-2025-001.pdf'), 'verändert!');
  await tickAt(d('2026-11-26T04:00:00'));   // "tomorrow" after the slots 02:30/03:30
  st = getSettings().receipt_archive_status;
  // "after each receipt" checks once at start (and then hourly) whether anything is missing - here it finds the changed file
  ok(st.receipts.conflict_count === 1 && fs.existsSync(path.join(unit, CUSTOMERS_FOLDER)), `"after each receipt": check run at start finds the changed file (${st.receipts.conflict_count}); customer data due daily → backed up`);
  const kd = ls(path.join(unit, CUSTOMERS_FOLDER));
  const kcsv = fs.readFileSync(path.join(unit, CUSTOMERS_FOLDER, kd[0], CUSTOMERS_FILE), 'utf8');
  ok(kd.length === 1 && /^\uFEFFKundennr\./.test(kcsv) && kcsv.includes("K0001;'@SUMME(1)"), 'Customer data CSV with BOM and formula protection');
  ok(notes.length === 1 && notes[0][1].startsWith('receipt-archive:conflict:'), `without errors only the conflict notification (${notes.map((n) => n[1]).join(', ')})`);
  // Catch up on missed items: a receipt is added without afterNewReceipt having run (e.g. restart) → stored after an hour at the latest
  db.exec("INSERT INTO invoices (id, no, type, date, data) VALUES (3, 'R-2026-002', 'invoice', '2026-03-01', NULL)");
  const atBefore = getSettings().receipt_archive_status.receipts.at;
  await tickAt(later(10));
  ok(getSettings().receipt_archive_status.receipts.at === atBefore && !ls(path.join(unit, RECEIPTS_FOLDER, '2026')).some((f) => f.includes('R-2026-002')), 'within the hour: no new check run');
  await tickAt(later(61));
  ok(ls(path.join(unit, RECEIPTS_FOLDER, '2026')).some((f) => f.includes('R-2026-002')), 'after an hour: missed receipt caught up');
  ok(notes.length === 1, `the same conflict is not reported again in the hourly run (${notes.length})`);
  // Error: target gone → notification (own kind), "after each receipt" catches up after an hour
  db.prepare("UPDATE settings SET value = ? WHERE key = 'receipt_archive'").run(JSON.stringify({ destination: 'own', target: path.join(unit, 'file.txt', 'x'), receipts: { mode: 'per_receipt', time: '02:30', day: 0 }, customers: { mode: 'manual', time: '03:30', day: 0, keep: 3 } }));
  fs.writeFileSync(path.join(unit, 'file.txt'), 'kein Ordner');
  mod.afterNewReceipt();
  await waitUntil(() => getSettings().receipt_archive_status.receipts.ok === false && notes.some(([k]) => k === 'receipt_archive'));
  st = getSettings().receipt_archive_status.receipts;
  ok(st.ok === false && notes.some(([k]) => k === 'receipt_archive'), `Error remembered and reported (kind "receipt_archive"): ${st.error}`);
  const before = st.at;
  await tickAt(later(10));
  ok(getSettings().receipt_archive_status.receipts.at === before, 'after error: not again immediately');
  await tickAt(later(61));
  ok(getSettings().receipt_archive_status.receipts.at !== before, 'after error: new attempt after an hour');
  db.close();
  globalThis.Date = RealDate;

  // daily/weekly after an error: repeat hourly (not only at the next slot), not any more after success
  const now = d('2026-11-25T10:00:00'), hAgo = (h) => new Date(now.getTime() - h * 3600000).toISOString();
  ok(ba.planDue(daily, {}, now) && !ba.planDue(daily, { ok: true, at: hAgo(1), ok_at: hAgo(1) }, now), 'planDue: never run → due; after success today → not');
  ok(!ba.planDue(daily, { ok: false, at: hAgo(0.5), failed_at: hAgo(0.5), ok_at: hAgo(30) }, now) && ba.planDue(daily, { ok: false, at: hAgo(1.1), failed_at: hAgo(1.1), ok_at: hAgo(30) }, now),
    'planDue: error 30 min ago → not yet; 66 min ago → again (although the slot has already passed)');
  ok(!ba.planDue(daily, { ok: true, at: hAgo(2) }, now), 'planDue: old status without ok_at (success) still counts');
  // Remove the CSV rows of a customer (quotation marks, line break, semicolon in the field)
  const csvIn = Buffer.from('﻿Kundennr.;Name;Notiz\r\nK0001;"Erika; Muster";"Zeile1\r\nZeile2"\r\nK0002;Max;\r\nK00011;Lang;x', 'utf8');
  const csvOut = ba.dropCsvRows(csvIn, 0, new Set(['K0001']));
  ok(csvOut && csvOut.toString('utf8') === '﻿Kundennr.;Name;Notiz\r\nK0002;Max;\r\nK00011;Lang;x' && ba.dropCsvRows(csvIn, 0, new Set(['K9999'])) === null,
    'dropCsvRows: only the exact customer number, multi-line field removed completely, header and BOM remain');
}

// ---------- Part 1b: SMB stub in the process - lock, intermediate name, rotation, deletion after anonymizing ----------
{
  const smb1 = path.join(tmp, 'smb1'), data1 = path.join(tmp, 'data-dir-1');
  fs.mkdirSync(path.join(smb1, 'fakesrv', 'share'), { recursive: true }); fs.mkdirSync(data1);
  Object.assign(process.env, { SMBCLIENT: process.execPath, SMBCLIENT_SCRIPT: path.join(SP, 'receipt-archive-smb.mjs'), FAKE_SMB_ROOT: smb1 });
  // credentials file left behind by a crash (old) and one currently in use (new)
  fs.writeFileSync(path.join(data1, '.smb-auth-0a1b2c'), 'password = geheim'); fs.utimesSync(path.join(data1, '.smb-auth-0a1b2c'), new Date(Date.now() - 3600000), new Date(Date.now() - 3600000));
  fs.writeFileSync(path.join(data1, '.smb-auth-3d4e5f'), 'password = geheim');
  const db = new DatabaseSync(':memory:');
  db.exec(`CREATE TABLE settings (key TEXT PRIMARY KEY, value TEXT); CREATE TABLE invoices (id INTEGER PRIMARY KEY, no TEXT, type TEXT, date TEXT, data TEXT, is_test INTEGER);
    CREATE TABLE customers (id INTEGER PRIMARY KEY, customer_no TEXT, name TEXT, contact_person TEXT, street TEXT, zip TEXT, city TEXT, country TEXT, email TEXT, phone TEXT, vat_id TEXT, buyer_ref TEXT, notes TEXT, created_at TEXT, is_test INTEGER);
    CREATE TABLE projects (id INTEGER PRIMARY KEY, name TEXT, customer_id INTEGER, stage TEXT, price_agreed REAL, paid INTEGER, invoice_no TEXT, invoice_date TEXT, due_date TEXT, closed INTEGER, created_at TEXT);
    INSERT INTO customers (id, customer_no, name, notes) VALUES (1, 'K0001', 'Erika; Muster', 'Zeile1
Zeile2'), (2, 'K0002', 'Max Kunde', NULL);
    INSERT INTO projects (id, name, customer_id, price_agreed) VALUES (1, 'Erikas Halter', 1, 1.005), (2, 'Max Schild', 2, 10);`);
  const getSettings = () => Object.fromEntries(db.prepare('SELECT key, value FROM settings').all().map((r) => [r.key, JSON.parse(r.value)]));
  const setS = (k, v) => db.prepare('INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value').run(k, JSON.stringify(v));
  class E extends Error { constructor(s, m) { super(m); this.status = s; } }
  let on = true, pass = 'nas-test';
  const mod = ba.createReceiptArchive({ db, DATA_DIR: data1, getSettings, notify: async () => {}, HttpError: E, featOn: () => on, today: () => '2026-11-25',
    offsite: { access: () => ({ target: '\\\\fakesrv\\share\\p', user: 'u', pass, domain: '' }) },
    invoiceMod: { defaultFormat: () => 'xrechnung', bookCsv: () => '﻿Nummer;Kunde\r\nR1;Erika; Muster', attachmentsFor: () => [{ content: Buffer.from('x') }] },
    dunning: { levelTitle: () => '', mailParts: () => ({ attachment: { content: Buffer.from('') } }) } });
  ok(!fs.existsSync(path.join(data1, '.smb-auth-0a1b2c')) && fs.existsSync(path.join(data1, '.smb-auth-3d4e5f')), 'Start: old credentials file (plain-text password) cleaned up, the one in use stays');
  fs.rmSync(path.join(data1, '.smb-auth-3d4e5f'));
  setS('receipt_archive', { destination: 'nas', receipts: { mode: 'manual', time: '02:30', day: 0 }, customers: { mode: 'daily', time: '00:00', day: 0, keep: 2 } });
  const K = path.join(smb1, 'fakesrv', 'share', 'p', CUSTOMERS_FOLDER);
  // Fixed point in time instead of the real clock: with t0 = now, t0 + 2 h would fall on the next day from 22:00 - then the
  // daily slot 00:00 would be due again and after the cleanup the timer would create a new version from the test database
  // (which still contains K0001; in operation the customer is anonymized beforehand). If t0 is before the real clock, the
  // success stamps (new Date()) count for all slots up to t0 + 4 h - only the first pass creates a version.
  const t0 = new Date(2026, 10, 25, 10, 0, 0);
  // The run stamps come from new Date(): the app's clock stands at the same simulated time (a stamp ahead of it counts as a wrong clock).
  const RealDate = Date;
  let simNow = t0.getTime();
  globalThis.Date = /** @type {DateConstructor} */ (/** @type {unknown} */ (class extends RealDate {
    /** Build a date; without argument at the simulated time. @param {...any} a like Date */
    constructor(...a) { super(...(a.length ? a : [simNow])); }
    /** Now according to the simulated clock. @returns {number} simulated time */
    static now() { return simNow; }
  }));
  /** Run the timer this many hours after t0. @param {number} hours @returns {Promise<void>} */
  const tickAfter = async (hours) => { simNow = t0.getTime() + hours * 3600000; await mod.tick(new Date(simNow)); };
  await Promise.all([mod.tick(t0), mod.tick(t0), mod.tick(t0)]);
  ok(ls(K).length === 1, `Lock: three simultaneous timer passes → one version (${ls(K).join(', ')})`);
  const calls = fs.readFileSync(path.join(smb1, 'calls.log'), 'utf8');
  const csvRe = CUSTOMERS_FILE.replace('.', '\\.');
  ok(new RegExp(`put "[^"]+" "\\.${csvRe}\\.[0-9a-f]+\\.part"`).test(calls) && new RegExp(`rename "\\.${csvRe}\\.[0-9a-f]+\\.part" "${csvRe}"`).test(calls) && !ls(path.join(K, ls(K)[0])).some((f) => f.endsWith('.part')),
    'SMB: first uploaded under an intermediate name, then renamed; no .part file remains');
  const ordersCsv = fs.readFileSync(path.join(K, ls(K)[0], ORDERS_FILE), 'utf8');
  ok(ordersCsv.includes('1,01'), `Amounts with round2 as in the invoice ledger (1.005 → 1.01): ${ordersCsv.split('\r\n')[1]}`);
  // Overwrite protection: existing final name → do not overwrite, intermediate file removed
  const net1 = (await import(pathToFileURL(`${APP}/lib/backup/network-target.js`).href)).createNetworkTarget({ DATA_DIR: data1 });
  const acc = { target: '\\\\fakesrv\\share\\p', user: 'u', pass: 'nas-test', domain: '' };
  await net1.writeNew(acc, [], 'new.txt', Buffer.from('one'));
  let e2 = null; try { await net1.writeNew(acc, [], 'new.txt', Buffer.from('two')); } catch (e) { e2 = e; }
  ok(e2 && e2.code === 'EEXIST' && fs.readFileSync(path.join(smb1, 'fakesrv', 'share', 'p', 'new.txt'), 'utf8') === 'one' && !ls(path.join(smb1, 'fakesrv', 'share', 'p')).some((f) => f.endsWith('.part')),
    'SMB: existing file not overwritten, intermediate file deleted again');
  let e3 = null; try { await net1.list({ ...acc, target: '\\\\fakesrv\\share\\p;del *' }); } catch (e) { e3 = e; }
  ok(e3 && /nicht erlaubte Zeichen/.test(e3.message), 'quote(): ";" in the path flatly rejected (no second smbclient command)');

  // Batching: many files in packages - few smbclient calls; collision in a package; package error cleans up
  const logFile = path.join(smb1, 'calls.log');
  const callLines = () => fs.readFileSync(logFile, 'utf8').split('\n').filter(Boolean);
  const PK = path.join(smb1, 'fakesrv', 'share', 'p', 'bundle');
  fs.mkdirSync(PK);
  const items = (pre, n) => Array.from({ length: n }, (_, i) => ({ name: `${pre}-${String(i).padStart(3, '0')}.pdf`, content: Buffer.from(`${pre} ${i}`) }));
  const noPart = () => !ls(PK).some((f) => f.endsWith('.part'));
  let c0 = callLines().length;
  let res = await net1.writeNewMany(acc, ['bundle'], items('a', 100));
  const newLines = callLines().slice(c0), maxPuts = Math.max(...newLines.map((l) => (l.match(/\bput "/g) || []).length));
  ok(res.every((r) => !r.error) && ls(PK).length === 100 && newLines.length === 6 && maxPuts <= 40 && noPart(),
    `Batching: 100 files in ${newLines.length} smbclient calls (3 packages × upload/rename, at most ${maxPuts} per call), no .part left`);
  ok(fs.readFileSync(path.join(PK, 'a-042.pdf'), 'utf8') === 'a 42' && newLines.every((l) => /; ls$/.test(l)), 'Batching: content correct; listed again after upload and after rename');
  fs.writeFileSync(path.join(PK, 'b-001.pdf'), 'schon da');
  res = await net1.writeNewMany(acc, ['bundle'], items('b', 3));
  ok(res[1].error?.code === 'EEXIST' && !res[0].error && !res[2].error && fs.readFileSync(path.join(PK, 'b-001.pdf'), 'utf8') === 'schon da' && noPart(),
    'Collision in a package (name already existed): not overwritten, others stored, intermediate file deleted');
  process.env.FAKE_SMB_RACE = 'c-001.pdf'; // appears "from elsewhere" between upload and rename
  res = await net1.writeNewMany(acc, ['bundle'], items('c', 3));
  delete process.env.FAKE_SMB_RACE;
  const c2ok = !res[2].error || !fs.existsSync(path.join(PK, 'c-002.pdf'));
  ok(!res[0].error && res[1].error?.code === 'EEXIST' && fs.readFileSync(path.join(PK, 'c-001.pdf'), 'utf8') === 'foreign' && c2ok && noPart(),
    `Collision on rename: foreign file stays (EEXIST), intermediate files gone; rest: ${res[2].error ? res[2].error.message : 'stored'}`);
  if (res[2].error) res = await net1.writeNewMany(acc, ['bundle'], [items('c', 3)[2]]);
  ok(fs.readFileSync(path.join(PK, 'c-002.pdf'), 'utf8') === 'c 2', 'Rest of the package stored in the next run');
  process.env.FAKE_SMB_FAIL_PUT = 'd-002.pdf';
  res = await net1.writeNewMany(acc, ['bundle'], items('d', 4));
  delete process.env.FAKE_SMB_FAIL_PUT;
  ok(res.every((r) => r.error) && /voll/.test(res[0].error.message) && !ls(PK).some((f) => f.startsWith('d-')) && noPart(),
    `Package error (${res[0].error && res[0].error.message}): whole package not stored, already uploaded intermediate files cleaned up`);
  // a folder target can also do writeNewMany (one by one, without packages)
  const dirT = { target: path.join(tmp, 'folder-many'), user: '', pass: '', domain: '' };
  fs.mkdirSync(dirT.target); fs.writeFileSync(path.join(dirT.target, 'x-001.pdf'), 'alt');
  res = await net1.writeNewMany(dirT, [], items('x', 3));
  ok(!res[0].error && res[1].error?.code === 'EEXIST' && fs.readFileSync(path.join(dirT.target, 'x-001.pdf'), 'utf8') === 'alt' && ls(dirT.target).length === 3, 'Folder target: written one by one, existing file not overwritten');

  // "Back up now" in the background: returns at once, double start rejected, progress x of y, batched calls
  const idle = async () => { for (let i = 0; mod.publicConfig().running && i < 2000; i++) await sleep(20); };
  const insInv = db.prepare("INSERT INTO invoices (id, no, type, date, data) VALUES (?, ?, 'invoice', '2026-05-01', NULL)");
  for (let i = 1; i <= 100; i++) insInv.run(i, `R-${i}`);
  c0 = callLines().length;
  const started = mod.runNow({ what: 'receipts' });
  let dbl = null; try { mod.runNow({ what: 'both' }); } catch (e) { dbl = e.status; }
  ok(started.started === true && started.running === true && dbl === 409, `runNow returns at once (running), second start rejected (${dbl})`);
  const samples = [];
  for (let i = 0; mod.publicConfig().running && i < 2000; i++) { samples.push(mod.publicConfig().progress); await sleep(15); }
  const mid = samples.filter((p) => p && p.phase === 'receipts' && p.total === 200 && p.done > 0 && p.done < 200);
  const sbg = getSettings().receipt_archive_status.receipts, runCalls = callLines().length - c0;
  ok(mid.length > 0 && sbg.ok && sbg.written === 200 && mod.publicConfig().progress === null,
    `Progress during the run (e.g. ${mid[0] && mid[0].done} of 200), then done: ${sbg.written} stored`);
  ok(runCalls <= 15, `200 receipt files in ${runCalls} smbclient calls (1× list, create folder, 5 packages × 2)`);

  // second version, then anonymizing with an unreachable target → pending; caught up later
  mod.runNow({ what: 'customers' });
  await idle();
  ok(ls(K).length === 2, `two versions (${ls(K).join(", ")}; running ${mod.publicConfig().running})`);
  pass = 'wrong';
  mod.purgeCustomer('K0001');
  await waitUntil(() => { const s = getSettings(); return (s.receipt_archive_delete || []).includes('K0001') && s.receipt_archive_status.purge &&
    s.receipt_archive_status.purge.ok === false && mod.summary().purge_pending === 1; });
  let s1 = getSettings();
  ok((s1.receipt_archive_delete || []).includes('K0001') && s1.receipt_archive_status.purge.ok === false && mod.summary().purge_pending === 1, `Target unreachable → deletion pending (${s1.receipt_archive_status.purge && s1.receipt_archive_status.purge.error})`);
  pass = 'nas-test';
  await tickAfter(2);
  s1 = getSettings();
  const csvs = ls(K).map((n) => [fs.readFileSync(path.join(K, n, CUSTOMERS_FILE), 'utf8'), fs.readFileSync(path.join(K, n, ORDERS_FILE), 'utf8'), fs.readFileSync(path.join(K, n, LEDGER_FILE), 'utf8')]);
  ok(!(s1.receipt_archive_delete || []).length && s1.receipt_archive_status.purge.ok === true && csvs.length >= 2
    && csvs.every(([k, a]) => !k.includes('K0001') && !k.includes('Erika') && k.includes('K0002') && !a.includes('Erikas') && a.includes('Max Schild')),
    'caught up at the next cleanup: customer removed from kunden.csv and auftraege.csv of all versions, others remain');
  ok(csvs.every(([, , b]) => b.includes('Erika')), 'Outgoing invoice ledger stays unchanged (retention obligation)');
  // Rotation also "manual" and with the feature switched off (fewer versions configured)
  setS('receipt_archive', { destination: 'nas', receipts: { mode: 'manual', time: '02:30', day: 0 }, customers: { mode: 'manual', time: '00:00', day: 0, keep: 1 } });
  on = false;
  await tickAfter(4);
  ok(ls(K).length === 1, `Feature off, "manual": rotated to 1 version anyway (${ls(K).join(', ')})`);
  // Target change: former target with versions is reported
  on = true;
  setS('receipt_archive', { destination: 'own', target: path.join(tmp, 'own1'), receipts: { mode: 'manual', time: '02:30', day: 0 }, customers: { mode: 'manual', time: '00:00', day: 0, keep: 1 } });
  const pc = mod.publicConfig();
  ok(pc.old_targets.length === 1 && /fakesrv/.test(pc.old_targets[0]), `former target with versions reported: ${pc.old_targets.join(', ')}`);
  for (const k of ['SMBCLIENT', 'SMBCLIENT_SCRIPT', 'FAKE_SMB_ROOT']) delete process.env[k];
  db.close();
  globalThis.Date = RealDate;
}

// ---------- Part 2: real server, folder and SMB stub ----------
// Part 2 stores invoices as PDF and counts the files - without a system font there is no PDF, the part is skipped
if (await fontsMissing('Part 2 (server: store invoice as PDF, NAS folder, SMB archive)')) {
  try { fs.rmSync(tmp, { recursive: true, force: true }); } catch { /* does not matter */ }
  process.exit(process.exitCode || 0);
}
const data = path.join(tmp, 'data-dir'), dirA = path.join(tmp, 'nas-a'), dirB = path.join(tmp, 'nas-b'), smbRoot = path.join(tmp, 'smb');
for (const d of [dirA, dirB]) fs.mkdirSync(d, { recursive: true }); // mounted NAS folders
fs.mkdirSync(data); fs.mkdirSync(path.join(smbRoot, 'fakesrv', 'share'), { recursive: true });
const ntfyHits = [];
const ntfy = http.createServer((req, res) => { let b = ''; req.on('data', (c) => (b += c)); req.on('end', () => { ntfyHits.push(b); res.end('{}'); }); });
await new Promise((r) => ntfy.listen(0, '127.0.0.1', r));
const S = await startServer({ data, env: { SMBCLIENT: process.execPath, SMBCLIENT_SCRIPT: path.join(SP, 'receipt-archive-smb.mjs'), FAKE_SMB_ROOT: smbRoot } });
const call = client(S.H, { whoFirst: true });
const A = async (m, p, body) => { const r = await call('admin', m, p, body); if (r.status >= 400) throw new Error(`${m} ${p}: ${r.status} ${r.text}`); return r.body; };
// "Back up now" answers at once (202) and runs in the background - wait until GET receipt-archive no longer reports "running"
/**
 * Trigger the receipt archive "back up now" and wait until it is done.
 * @param {any} [body] request body (sent as JSON)
 * @returns {Promise<any>} state of the receipt archive afterwards
 */
const runWait = async (body) => {
  const r = await call('admin', 'POST', 'receipt-archive/run', body);
  if (r.status !== 202) throw new Error(`POST receipt-archive/run: ${r.status} ${r.text}`);
  let c = r.body;
  await waitUntil(async () => !(c.running && (c = await A('GET', 'receipt-archive')).running), 60000, 100);
  return c;
};
const year = new Date().getFullYear();
try {
  const pw = crypto.randomBytes(9).toString('hex');
  await A('POST', 'auth/setup', { name: 'chef', password: pw });
  const st0 = await A('GET', 'settings');
  const features = (extra) => ({ ui: { ...(st0.ui || {}), features: { ...((st0.ui || {}).features || {}), invoicing: true, customers: true, board: true, dunning: true, ...extra } } });
  await A('PUT', 'settings', { ...features({}), quote_vat_pct: 19, biz_name: 'Muster 3D', biz_owner: 'Max Muster', biz_street: 'Werkstattweg 1', biz_zip: '12345', biz_city: 'Musterstadt',
    biz_taxno: '12/345/67890', biz_email: 'rechnung@example.org', biz_phone: '01234 5678', biz_iban: 'DE89 3704 0044 0532 0130 00', biz_bic: 'COBADEFFXXX', biz_pay_days: 14 });
  await A('PUT', 'offsite', { enabled: false, target: dirA, keep: 5 });
  const c = await A('POST', 'customers', { name: '=HYPERLINK("http://x";"y")', street: 'Industriestr. 10', zip: '54321', city: 'Beispielstadt', email: 'einkauf@example.com' });
  const p = await A('POST', 'projects', { name: 'Halter' });
  await A('PUT', `projects/${p.id}`, { name: 'Halter', customer_id: c.id, price_agreed: 595, quote_qty: 5 });
  const inv = await A('POST', `invoices/project/${p.id}`, { service_date: '2026-11-20' });
  await sleep(2500); // longer than the 1.5 s the app waits after a receipt before it stores it
  ok(!fs.existsSync(path.join(dirA, RECEIPTS_FOLDER)), 'Feature off: new invoice → nothing stored');
  ok((await call('admin', 'GET', 'receipt-archive')).status === 404, 'Feature off: GET receipt-archive → 404');

  await A('PUT', 'settings', features({ receipt_archive: true }));
  // Permissions: workshop may neither read nor configure nor trigger
  await A('POST', 'users', { name: 'workshop1', password: pw, role: 'workshop' });
  await call('workshop', 'POST', 'auth/login', { name: 'workshop1', password: pw });
  const wg = await call('workshop', 'GET', 'receipt-archive'), wp = await call('workshop', 'PUT', 'receipt-archive', { destination: 'own', target: dirB }), wr = await call('workshop', 'POST', 'receipt-archive/run', {});
  ok(wg.status === 403 && wp.status === 403 && wr.status === 403, `Workshop: read/configure/back up forbidden (${wg.status}/${wp.status}/${wr.status})`);
  const ws = await call('workshop', 'GET', 'settings');
  ok(ws.status === 200 && !('receipt_archive' in ws.body) && !('receipt_archive_status' in ws.body), 'Settings for workshop without receipt archive details');

  let cfg = await A('GET', 'receipt-archive');
  ok(cfg.destination === 'nas' && cfg.nas_target === dirA && cfg.receipts.mode === 'per_receipt' && cfg.customers.mode === 'weekly' && cfg.customers.keep === 8, 'Defaults: target of the NAS copy, after each receipt, customer data weekly, 8 versions');
  const t1 = await A('POST', 'receipt-archive/test');
  ok(/beschreibbar/.test(t1.message), `Test connection: ${t1.message}`);
  cfg = await runWait({ what: 'both' });
  const yA = path.join(dirA, RECEIPTS_FOLDER, inv.date.slice(0, 4));
  const filesA = ls(yA);
  ok(filesA.length === 2 && filesA.every((f) => f.startsWith(`${inv.date}_Rechnung_${inv.no}`)) && filesA.some((f) => f.endsWith('.pdf')) && filesA.some((f) => f.endsWith('.xml')),
    `Back up now: invoice as PDF + XRechnung in Belege/${inv.date.slice(0, 4)}: ${filesA.join(', ')}`);
  ok(fs.readFileSync(path.join(yA, filesA.find((f) => f.endsWith('.pdf')))).subarray(0, 5).toString() === '%PDF-' && /<ubl:Invoice /.test(fs.readFileSync(path.join(yA, filesA.find((f) => f.endsWith('.xml'))), 'utf8')), 'Content: real PDF and XRechnung');
  const kA = ls(path.join(dirA, CUSTOMERS_FOLDER));
  const customers = fs.readFileSync(path.join(dirA, CUSTOMERS_FOLDER, kA[0], CUSTOMERS_FILE), 'utf8');
  ok(kA.length === 1 && /^\d{4}-\d{2}-\d{2}_\d{2}-\d{2}-\d{2}$/.test(kA[0]) && ls(path.join(dirA, CUSTOMERS_FOLDER, kA[0])).join() === [ORDERS_FILE, CUSTOMERS_FILE, LEDGER_FILE].sort().join(), `Customer data version ${kA[0]} with 3 CSV`);
  ok(customers.includes(`"'=HYPERLINK(""http://x"";""y"")"`) && fs.readFileSync(path.join(dirA, CUSTOMERS_FOLDER, kA[0], ORDERS_FILE), 'utf8').includes('Halter'),
    'CSV: formula protection on the customer name, order with customer included');
  ok(cfg.status.receipts.ok && cfg.status.receipts.written === 2 && cfg.archived === 2 && cfg.status.customers.ok, `Status: ${cfg.status.receipts.written} new, ${cfg.archived} in the archive, customer data ok`);

  // "after each new receipt": credit note and reminder arrive on their own
  const pdfName = filesA.find((f) => f.endsWith('.pdf')), xmlName = filesA.find((f) => f.endsWith('.xml'));
  const pdfBefore = fs.readFileSync(path.join(yA, pdfName));
  fs.mkdirSync(dirB, { recursive: true });
  fs.cpSync(path.join(dirA, RECEIPTS_FOLDER), path.join(dirB, RECEIPTS_FOLDER), { recursive: true }); // unchanged copy for the adoption test
  const gs = await A('POST', `invoices/${inv.id}/credit-note`, { amount: 95.2, reason: 'Preisnachlass' });
  // until both files are there and the run is finished (afterwards it is checked that the invoice was not rewritten)
  await waitUntil(async () => ls(yA).some((f) => f.includes(`_Gutschrift_${gs.no}.xml`)) && ls(yA).some((f) => f.includes(`_Gutschrift_${gs.no}.pdf`)) && !(await A('GET',
    'receipt-archive')).running);
  ok(ls(yA).some((f) => f.includes(`_Gutschrift_${gs.no}.pdf`)) && ls(yA).some((f) => f.includes(`_Gutschrift_${gs.no}.xml`)), 'Credit note stored on its own after creation');
  ok(fs.readFileSync(path.join(yA, pdfName)).equals(pdfBefore), 'existing invoice not rewritten');

  // Changed content on the target → reported, not overwritten
  fs.appendFileSync(path.join(yA, xmlName), '<!-- von Hand geändert -->');
  const changed = fs.readFileSync(path.join(yA, xmlName));
  cfg = await runWait({ what: 'receipts' });
  ok(cfg.status.receipts.conflict_count === 1 && cfg.status.receipts.conflicts[0].startsWith(xmlName) && fs.readFileSync(path.join(yA, xmlName)).equals(changed), `changed file reported, not overwritten: ${cfg.status.receipts.conflicts[0]}`);
  ok(cfg.status.receipts.written === 0 && cfg.status.receipts.skipped === 3, `second run: nothing new, ${cfg.status.receipts.skipped} skipped`);
  const stat1 = await A('GET', 'status');
  ok(JSON.stringify(stat1).includes('Belegarchiv') && /nicht überschrieben/.test(JSON.stringify(stat1)), 'Status page shows receipt archive with warning');

  // Own target with already existing (identical) files → adopted; foreign file with different content → reported
  fs.writeFileSync(path.join(dirB, RECEIPTS_FOLDER, inv.date.slice(0, 4), ls(yA).find((f) => f.includes('_Gutschrift_') && f.endsWith('.xml'))), 'fremder Inhalt');
  cfg = await A('PUT', 'receipt-archive', { destination: 'own', target: dirB, receipts: { mode: 'manual', time: '02:30', day: 0 },
    customers: { mode: 'manual', time: '03:30', day: 0, keep: 2 } });
  ok(cfg.destination === 'own' && cfg.effective === dirB, 'own target saved');
  cfg = await runWait({ what: 'receipts' });
  const sb = cfg.status.receipts;
  ok(sb.adopted === 2 && sb.written === 1 && sb.conflict_count === 1 && /anderer Inhalt/.test(sb.conflicts[0]) && fs.readFileSync(path.join(dirB, RECEIPTS_FOLDER, inv.date.slice(0, 4), sb.conflicts[0].split(' ')[0]), 'utf8') === 'fremder Inhalt',
    `existing identical PDFs/XML adopted (${sb.adopted}), missing ones written (${sb.written}), foreign content reported and kept`);

  // Rotate customer data: own versions only, folders with foreign files remain
  const kB = path.join(dirB, CUSTOMERS_FOLDER);
  fs.mkdirSync(path.join(kB, '2020-01-01_00-00-00'), { recursive: true }); fs.writeFileSync(path.join(kB, '2020-01-01_00-00-00', CUSTOMERS_FILE), 'alt');
  fs.mkdirSync(path.join(kB, '2020-01-02_00-00-00')); fs.writeFileSync(path.join(kB, '2020-01-02_00-00-00', 'private.txt'), 'mine');
  fs.mkdirSync(path.join(kB, 'Privat')); fs.writeFileSync(path.join(kB, 'Privat', 'x.csv'), 'x');
  for (let i = 0; i < 3; i++) cfg = await runWait({ what: 'customers' });
  const stands = ls(kB);
  const own = stands.filter((n) => /^\d{4}-\d{2}-\d{2}_\d{2}-\d{2}-\d{2}$/.test(n) && !n.startsWith('2020'));
  ok(!stands.includes('2020-01-01_00-00-00') && stands.includes('2020-01-02_00-00-00') && stands.includes('Privat') && own.length === 2,
    `Rotation (2 versions): oldest own one gone, folder with foreign file and the "Privat" folder remain: ${stands.join(', ')}`);
  ok((cfg.status.customers.warnings || []).some((w) => /fremde Dateien/.test(w)), 'Notice: version with foreign files not deleted');

  // SMB stub: receipts and customer data via smbclient, password stays in the server
  cfg = await A('PUT', 'receipt-archive', { destination: 'own', target: '\\\\fakesrv\\share\\archive', user: 'office', pass: 'nas-test', receipts: { mode: 'manual', time: '02:30', day: 0 }, customers: { mode: 'manual', time: '03:30', day: 0, keep: 1 } });
  ok(cfg.kind === 'smb' && cfg.pass_set === true && !JSON.stringify(cfg).includes('nas-test'), 'SMB target saved, password not in the response');
  const sAll = await A('GET', 'settings');
  ok(!JSON.stringify(sAll).includes('nas-test') && !('receipt_archive_pass' in sAll), 'Password not in GET settings either');
  ok(/beschreibbar/.test((await A('POST', 'receipt-archive/test')).message), 'SMB: test connection');
  // Background run via HTTP: 202 at once with "running", second click 409, then done
  const r1 = await call('admin', 'POST', 'receipt-archive/run', { what: 'both' }), r2 = await call('admin', 'POST', 'receipt-archive/run', { what: 'both' });
  ok(r1.status === 202 && r1.body.started === true && r1.body.running === true && r1.body.progress && r2.status === 409 && /läuft schon/.test(r2.body.error),
    `POST receipt-archive/run: at once ${r1.status} (running, ${JSON.stringify(r1.body.progress)}), double start ${r2.status}`);
  cfg = r1.body;
  await waitUntil(async () => !(cfg = await A('GET', 'receipt-archive')).running, 60000, 100);
  ok(!cfg.running && cfg.progress === null && cfg.status.customers.ok, 'Background run finished: running false, customer data backed up');
  const ySmb = path.join(smbRoot, 'fakesrv', 'share', 'archive', RECEIPTS_FOLDER, inv.date.slice(0, 4));
  ok(ls(ySmb).length === 4 && cfg.status.receipts.written === 4, `SMB: 4 receipt files stored (${ls(ySmb).join(', ')})`);
  cfg = await runWait({ what: 'both' });
  const kSmb = ls(path.join(smbRoot, 'fakesrv', 'share', 'archive', CUSTOMERS_FOLDER));
  ok(cfg.status.receipts.skipped === 4 && cfg.status.receipts.written === 0 && kSmb.length === 1 && cfg.status.customers.removed === 1, `SMB: second run skips everything, customer data rotated (1 version: ${kSmb.join()})`);
  fs.appendFileSync(path.join(ySmb, ls(ySmb)[0]), 'x');
  cfg = await runWait({ what: 'receipts' });
  ok(cfg.status.receipts.conflict_count === 1, 'SMB: changed (size) → reported');

  // Error: wrong password → status + notification (only to the local ntfy stub)
  await A('PUT', 'notify/config', { channel: 'ntfy', ntfy_server: `http://127.0.0.1:${ntfy.address().port}`, ntfy_topic: 'receipt_archive_test' });
  await A('PUT', 'receipt-archive', { destination: 'own', target: '\\\\fakesrv\\share\\archive', pass: 'wrong', receipts: { mode: 'per_receipt', time: '02:30', day: 0 }, customers: { mode: 'manual', time: '03:30', day: 0, keep: 1 } });
  const run = await runWait({ what: 'receipts' });
  const bad = run.status.receipts;
  ok(bad.ok === false && /Anmeldung abgelehnt/.test(bad.error), `Back up now with wrong password: error in the status (${bad.error})`);
  // The notification "Belegarchiv: Belege nicht abgelegt" (receipt archive: receipts not stored) goes out only once per day (key 'belegarchiv:belege:<day>', markSentOnce in
  // lib/mail/notifications.js). An earlier run after a receipt (reminder, invoice) may already have sent it, and its delivery
  // to the stub can shift relative to the cancellation. Therefore the stub is not cleared (that depended on the order and
  // lost the notification under load, 0 hits): what counts is that after the cancellation another automatic run fails and the notification
  // has arrived at the stub.
  const beforeCancel = (await A('GET', 'receipt-archive')).status.receipts.failed_at;
  await A('POST', `invoices/${inv.id}/reminder`, {}).catch(() => {}); // the reminder may not work (not overdue) - then cancellation
  await A('POST', `invoices/${inv.id}/cancel`, { reason: 'Test' });
  // The run starts 1.5 s after the receipt and calls the SMB replacement as its own Node process for each step: under load this takes longer than
  // the 10 s default of waitUntil. The wait is for the event, the time is only the upper limit for "never comes".
  const t0 = Date.now();
  await waitUntil(async () => {
    const c = await A('GET', 'receipt-archive');
    return c.status.receipts.failed_at !== beforeCancel && !c.running && ntfyHits.some((h) => /Belegarchiv/.test(h));
  }, 90000);
  const cfgErr = await A('GET', 'receipt-archive');
  ok(cfgErr.status.receipts.ok === false && cfgErr.status.receipts.failed_at !== beforeCancel && ntfyHits.some((h) => /Belegarchiv/.test(h)),
    `automatic run after a new receipt fails → notification "Belegarchiv" (${ntfyHits.length} to the stub, after ${Date.now() - t0} ms)`);
  const stat2 = JSON.stringify(await A('GET', 'status'));
  ok(/Belegarchiv/.test(stat2) && /fehlgeschlagen/.test(stat2), 'Status page: receipt archive failed');
  const ha = await call('admin', 'GET', 'homeassistant/preview');
  ok(ha.status !== 200 || /belegarchiv_problem/.test(ha.text), `Home Assistant sensor list ${ha.status === 200 ? 'contains belegarchiv_problem' : `(not available: ${ha.status})`}`);
  ok(ha.status !== 200 || (/"receipts_last"/.test(ha.text) && /"belege_zuletzt"/.test(ha.text) && /"conflicts"/.test(ha.text) && /"konflikte"/.test(ha.text)),
    'Home Assistant: attributes of the receipt archive carry the new and (transition period) the old name');

  // Input: ";", quotation marks and line break in the target rejected (receipt archive and NAS copy)
  const bad1 = await call('admin', 'PUT', 'receipt-archive', { destination: 'own', target: '\\\\nas\\x;del *' });
  const bad2 = await call('admin', 'PUT', 'offsite', { enabled: false, target: '\\\\nas\\x"y' });
  const bad3 = await call('admin', 'PUT', 'receipt-archive', { destination: 'own', target: '/mnt/a\nb' });
  ok(bad1.status === 400 && bad2.status === 400 && bad3.status === 400, `Target with ; " or line break rejected (${bad1.status}/${bad2.status}/${bad3.status}: ${bad1.body.error})`);
  // Anonymizing: reachable versions (NAS folder) cleaned at once; SMB target with wrong password → pending
  const cno = (await A('GET', `customers/${c.id}`)).customer_no;
  const an = await call('admin', 'POST', `sales/gdpr/${c.id}`, { confirm: 'ANONYMISIEREN' });
  await waitUntil(async () => { const cfg = await A('GET', 'receipt-archive'); return cfg.purge_pending === 1 && cfg.status.purge && cfg.status.purge.ok === false; });
  const cfgP = await A('GET', 'receipt-archive');
  const kAll = ls(path.join(dirA, CUSTOMERS_FOLDER)).map((n) => fs.readFileSync(path.join(dirA, CUSTOMERS_FOLDER, n, CUSTOMERS_FILE), 'utf8'));
  ok(an.status === 200 && kAll.length && kAll.every((t) => !t.includes(cno) && !t.includes('HYPERLINK')), `Anonymizing: customer ${cno} removed from the versions on the reachable target (${an.status})`);
  ok(cfgP.purge_pending === 1 && cfgP.status.purge && cfgP.status.purge.ok === false, `unreachable target: deletion pending in the status (${cfgP.purge_pending}, ${cfgP.status.purge && cfgP.status.purge.error})`);
  ok(Array.isArray(cfgP.old_targets) && cfgP.old_targets.some((t) => t.includes('nas-b')), `former target without access reported: ${cfgP.old_targets.join(', ')}`);

  // NAS copy of the backup still fine after the rework (shared helpers): folder and SMB
  fs.mkdirSync(path.join(tmp, 'bk'), { recursive: true }); // mounted NAS
  await A('PUT', 'offsite', { enabled: true, target: path.join(tmp, 'bk'), keep: 2 });
  ok(/beschreibbar/.test((await A('POST', 'offsite/test')).message), 'NAS copy (folder): test connection');
  await A('POST', 'offsite/run');
  ok(ls(path.join(tmp, 'bk')).some((f) => /^layerholm-\d{4}-\d{2}-\d{2}\.(db|tar)$/.test(f)), 'NAS copy (folder): backup copied');
  await A('PUT', 'offsite', { enabled: true, target: '\\\\fakesrv\\share\\bk', pass: 'nas-test', keep: 2 });
  await A('POST', 'offsite/run');
  ok(ls(path.join(smbRoot, 'fakesrv', 'share', 'bk')).some((f) => /.(db|tar)$/.test(f)), 'NAS copy (SMB): backup copied');
  ok(!ls(data).some((f) => f.startsWith('.smb-auth') || f.endsWith('.tmp')), 'no credentials or intermediate files in the data folder');
  ok(!/TypeError|ReferenceError|SyntaxError/.test(S.log()), 'no program errors in the server log');
} catch (e) { ok(false, e.stack); }
finally {
  await S.stop(); ntfy.close();
  if (process.exitCode) console.log(S.log().slice(-2500));
  try { fs.rmSync(tmp, { recursive: true, force: true }); } catch { /* does not matter */ }
}
