// german-all: allow legacy names (this test uses old names as test data: aliases, old stored words and the way back)
// D2: way back to the REAL previous version 599c08d2 (NAMES_VERSION 5), extracted with git archive.
// This version renames twelve stock columns (NAMES_VERSION 6): customers.kundenart, hotends.platz/platz_fach/wechsler/vermisst,
// locations.materialien/nur_status/nur_zubehoer, printers.kamera_url, purchase_receipt_devices.beleg_id/inklusive, spools.wiegen_g.
// A. 1. The previous app creates its database; the test fills all twelve columns (and the rows around them) under the old names.
//    2. The new app starts (update): new names, the rows are the same (checksum over every row of the six tables), user_version 6; a second start changes
//       nothing and makes no empty old column (R2: the creation texts use the new names).
//    3. The real sequence of install.sh and rollback-windows.ps1: `--check` (nothing to restore, 3), `--values-back --check` (0), `--values-back`: the old
//       names are back, the checksum is the same as before the update, user_version 5; a second run does nothing.
//    4. The previous app starts on it and leaves it as it is; a row it adds moves with the next update.
// B. R11 with the real versions: the previous app is started on the new database WITHOUT the way back. It makes empty old columns next to the new ones.
//    The next update puts them aside with their data (nothing is lost), the status names each, and `--drop-aside` removes them while the real data stays.
// Counter-check: the way-back tool of the previous version itself leaves the new names (it does not know them); without the tool the previous app makes the
// empty duplicates (part B).
// Run: node tests/rollback-d2-real-old-test.mjs
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { ok } from './helpers.mjs';
import { asideDay, previousSetup, put, runRollback, startsFine as bootsFine, statusHintLines, previousToolSays } from './legacy/old-commit.mjs';
import { d2Names } from './legacy/d2-columns.mjs';
import { OLD_APP_ROW } from './legacy/step-words.mjs';
import { undoD3 } from './legacy/d3-columns.mjs';
import { NAMES_VERSION } from '../layerholm/lib/db/names-migration.js';

const PREVIOUS = '599c08d2';
const { oldApp, rollbackTool, data, dbFile } = previousSetup(PREVIOUS, 'lh-d2-');
/** Words of the old data that the way back writes (the comparison reads old and new alike). */
const oldWord = (v) => (v === 'open' ? 'offen' : v === 'later' ? 'spaeter' : v);
const TABLES = ['customers', 'hotends', 'locations', 'printers', 'purchase_receipt_devices', 'spools'];
/** old name → new name per table (the twelve) */
const NAMES = d2Names();
const ALL_OLD = Object.values(NAMES).flatMap((m) => Object.keys(m));
const ALL_NEW = Object.values(NAMES).flatMap((m) => Object.values(m));

/** Columns added after the previous version (additive, the way back keeps them and keeps their data): not part of the comparison. */
const ADDITIVE_COLUMNS = new Set(['printers.lock_reason', 'printers.locked_by', 'printers.locked_at',
  'planned_prints.hints', 'spools.reel_id', 'customers.is_test',
  'locations.custom_kinds', 'locations.position', 'locations.product_store', 'spools.custom_kind',
  'printers.notes_at', 'printers.notes_by', 'printers.notes_done', 'printers.ip_before', 'printers.ip_moved_at', 'printers.ip_found', 'printers.ip_found_why',
  'printers.ha_sensors', 'printers.added_by_user']);

/**
 * What the database holds of the twelve names: which of them exist per table, a checksum over every row of the six tables (values by position, so it is the
 * same under old and new names), the filled twelve columns and the version.
 * @param {string} file database file
 * @returns {{ columns: string[], sum: string, twelve: string, version: number }}
 */
function snapshot(file = dbFile) {
  const db = new DatabaseSync(file, { readOnly: true });
  try {
    const columns = [];
    const hash = crypto.createHash('sha256');
    const twelve = [];
    for (const table of TABLES) {
      const names = db.prepare(`PRAGMA table_info("${table}")`).all().map((c) => String(c.name));
      columns.push(...names.filter((n) => ALL_OLD.includes(n) || ALL_NEW.includes(n) || /_aside_/.test(n)).map((n) => `${table}.${n}`));
      // an old column next to its new one is a duplicate, not data; additive columns are no part of the comparison
      const keep = names.filter((n) => !/_aside_/.test(n) && !ADDITIVE_COLUMNS.has(`${table}.${n}`) &&
        !(NAMES[table][n] && names.includes(NAMES[table][n]))); // an old column next to its new one is a duplicate, not data
      hash.update(JSON.stringify(db.prepare(`SELECT ${keep.map((n) => `"${n}"`).join(', ')} FROM "${table}" ORDER BY rowid`).all().map((r) => Object.values(r).map(oldWord))));
      const here = Object.entries(NAMES[table]).map(([old, now]) => (names.includes(now) ? now : old));
      twelve.push(JSON.stringify(db.prepare(`SELECT ${here.join(', ')} FROM "${table}" ORDER BY rowid`).all().map((r) => Object.values(r).map(oldWord))));
    }
    return { columns, sum: hash.digest('hex'), twelve: twelve.join('\n'), version: Number(db.prepare('PRAGMA user_version').get()?.user_version) };
  } finally { db.close(); }
}

/**
 * Run the way-back tool of this version on a data folder.
 * @param {string} folder data folder
 * @param {...string} args tool arguments
 * @returns {{ code: number|null, text: string }}
 */
const wayBack = (folder, ...args) => runRollback(rollbackTool, folder, oldApp, args);

/** Start an app (the previous one with `dir`) on a data folder, check that it comes up, stop it. @type {(label: string, dir?: string, folder?: string) => Promise<void>} */
const startsFine = (label, dir, folder = data) => bootsFine(label, folder, dir);

// A.1 the previous app creates the database, we fill all twelve columns under the old names
await startsFine('alte Fassung', oldApp);
const seed = new DatabaseSync(dbFile);
put(seed, 'customers', { name: 'Musterverein', customer_no: 'K0001', kundenart: 'club' });
put(seed, 'customers', { name: 'Behörde', customer_no: 'K0002', kundenart: 'authority' });
put(seed, 'hotends', { name: 'Hotend A', platz: 1, wechsler: 1, platz_fach: 3, vermisst: 'offen', serial: 'SN-A' });
put(seed, 'hotends', { name: 'Hotend B', platz: 0, wechsler: 0, platz_fach: 0, vermisst: 'spaeter', serial: 'SN-B' });
put(seed, 'locations', { name: 'Box PLA', materialien: 'PLA, PETG', nur_status: 'opened', nur_zubehoer: 0 });
put(seed, 'locations', { name: 'Schublade', materialien: 'TPU', nur_status: 'sample', nur_zubehoer: 1 });
put(seed, 'printers', { name: 'Zusatzkamera-Drucker', kamera_url: 'http://192.0.2.50/snap' });
put(seed, 'spools', { material: 'PLA', color: 'rot', wiegen_g: 42.5 });
put(seed, 'spools', { material: 'PETG', color: 'blau', wiegen_g: 7 });
put(seed, 'purchase_receipt_docs', { shop: 'Testshop', receipt_no: 'RE-1' });
put(seed, 'purchase_receipt_devices', { beleg_id: 1, kind: 'printer', ref_id: 1, amount: 99, position: 1, inklusive: 0 });
put(seed, 'purchase_receipt_devices', { beleg_id: 1, kind: 'ams', ref_id: 2, amount: 0, position: 2, inklusive: 1 });
seed.close();
const before = snapshot();
ok(before.version === 5 && ALL_OLD.every((n) => before.columns.some((c) => c.endsWith(`.${n}`))), `Vorlage: alle zwölf alten Spalten, user_version 5 (${before.version})`);
ok(['Musterverein', 'http://192.0.2.50'].length && before.twelve.includes('"club"') && before.twelve.includes('42.5') && before.twelve.includes('"offen"'),
  'Vorlage: die zwölf Spalten sind gefüllt');

// A.2 the new app starts (update), twice
await startsFine('neue Fassung');
const updated = snapshot();
ok(updated.version === NAMES_VERSION, `Update: user_version ${NAMES_VERSION} (${updated.version})`);
ok(ALL_NEW.every((n) => updated.columns.some((c) => c.endsWith(`.${n}`))) && !ALL_OLD.some((n) => updated.columns.some((c) => c.endsWith(`.${n}`))),
  `Update: zwölf neue Spalten, keine alte daneben (${updated.columns.join(' ')})`);
ok(updated.sum === before.sum && updated.twelve === before.twelve, 'Update: dieselben Zeilen und Werte in allen sechs Tabellen (Prüfsumme gleich)');
await startsFine('neue Fassung zum zweiten Mal');
ok(JSON.stringify(snapshot()) === JSON.stringify(updated), 'zweiter Start ändert nichts, keine alte Spalte kommt zurück (R2)');
fs.cpSync(data, `${data}-neu`, { recursive: true });

// A.3 the way back, the real sequence
const plain = wayBack(data, '--check');
ok(plain.code === 3 && /kein Zurückspielen nötig/.test(plain.text), `--check: kein Zurückspielen (3) (${plain.text.trim().split('\n').pop()})`);
ok(/50 Namen \(Spalten, Tabellen, Einstellungen\)/.test(plain.text), 'der Hinweis nennt die Namen von D2, D3, D4 und J1 und last_version, die --values-back zurückbenennt');
const check = wayBack(data, '--values-back', '--check');
ok(check.code === 0 && /zurücksetzen nötig/.test(check.text), `--values-back --check: nötig (${check.text.trim()})`);
const back = wayBack(data, '--values-back');
ok(back.code === 0 && /Namen zurückbenannt \(48 Spalten, 0 Tabellen, 2 Einstellungen\)/.test(back.text), `--values-back (${back.text.trim().split('\n').pop()})`);
const returned = snapshot();
ok(returned.version === 5, `user_version 5 (${returned.version})`);
ok(ALL_OLD.every((n) => returned.columns.some((c) => c.endsWith(`.${n}`))) && !ALL_NEW.some((n) => returned.columns.some((c) => c.endsWith(`.${n}`))),
  'die zwölf Spalten heißen wieder wie in der vorigen Fassung');
ok(returned.sum === before.sum && returned.twelve === before.twelve, 'Zeilen und Werte sind dieselben wie vor dem Update (Prüfsumme gleich)');
ok(/nichts zurückzusetzen/.test(wayBack(data, '--values-back').text), 'ein zweiter Lauf tut nichts');
ok(fs.readdirSync(path.join(data, 'backups')).some((f) => /^vorher-rueckweg-.*\.db$/.test(f)), 'vorher wurde der laufende Stand gesichert');

// A.4 the previous app on it, then the next update
await startsFine('alte Fassung auf dem zurückgesetzten Stand', oldApp);
const old = snapshot();
ok(old.sum === before.sum && old.twelve === before.twelve && old.version === 5 && ALL_OLD.every((n) => old.columns.some((c) => c.endsWith(`.${n}`))),
  'alte Fassung lässt Spalten, Zeilen, Werte und Version, wie sie sind (keine leeren Doppel)');
const work = new DatabaseSync(dbFile);
put(work, 'customers', { name: 'in der alten Fassung', customer_no: 'K0003', kundenart: 'company' });
put(work, 'hotends', { name: 'Hotend C', platz: 2, wechsler: 0, vermisst: 'offen', serial: 'SN-C' });
work.close();
await startsFine('neue Fassung nach dem Rückweg');
const again = snapshot();
const check2 = new DatabaseSync(dbFile, { readOnly: true });
ok(again.version === NAMES_VERSION && check2.prepare(`SELECT customer_type AS v FROM customers WHERE name = '${OLD_APP_ROW}'`).get()?.v === 'company'
  && check2.prepare("SELECT tool_slot AS s, missing AS m FROM hotends WHERE name = 'Hotend C'").get()?.s === 2,
  'erneutes Update: auch die in der alten Fassung angelegten Zeilen stehen unter den neuen Namen');
check2.close();

// counter-check: the tool of the previous version leaves the new names (on the copy from after the update)
const stuck = `${data}-neu`;
const oldTool = previousToolSays(oldApp, stuck);
ok(oldTool.ignores, `Gegenprobe: das Werkzeug der alten Fassung hält nichts für nötig (${oldTool.said})`);
const left = snapshot(path.join(stuck, 'layerholm.db'));
ok(ALL_NEW.every((n) => left.columns.some((c) => c.endsWith(`.${n}`))), 'Gegenprobe: die neuen Namen bleiben stehen (die alte Fassung läse sie nicht)');

// B. R11 with the real versions: the previous app runs on the new names without the way back
// the names of D3 (wish columns) are put back first: the real previous version crashes at start on `wish_messages.sender`, which is not the case this part shows
await undoD3(path.join(stuck, 'layerholm.db'));
await startsFine('alte Fassung ohne Rückweg auf den neuen Namen', oldApp, stuck);
const stuckFile = path.join(stuck, 'layerholm.db');
const doubled = snapshot(stuckFile);
const made = ['customers.kundenart', 'hotends.platz', 'hotends.platz_fach', 'hotends.wechsler', 'hotends.vermisst', 'locations.materialien', 'locations.nur_status',
  'locations.nur_zubehoer', 'printers.kamera_url', 'spools.wiegen_g'];
ok(made.every((c) => doubled.columns.includes(c)) && doubled.columns.includes('customers.customer_type'),
  `Gegenprobe: ohne Rückweg legt die alte Fassung leere alte Spalten neben die neuen (${made.filter((c) => doubled.columns.includes(c)).length} von ${made.length})`);
const lost = new DatabaseSync(stuckFile);
lost.exec("UPDATE hotends SET platz = 3 WHERE name = 'Hotend A'; UPDATE spools SET wiegen_g = 99 WHERE color = 'rot'");
lost.close();
const newBefore = snapshot(stuckFile);
await startsFine('neue Fassung mit beiden Namen', undefined, stuck);
const aside = snapshot(stuckFile);
const TODAY = asideDay(aside.columns);
ok(made.every((c) => aside.columns.includes(`${c}_aside_${TODAY}`) && !aside.columns.includes(c)), 'die zehn alten Spalten liegen beiseite, keine unter dem alten Namen');
ok(aside.sum === newBefore.sum, 'die neuen Spalten behalten ihre Zeilen und Werte (Prüfsumme der Zeilen ohne die beiseitegelegten Spalten)');
const asideDb = new DatabaseSync(stuckFile, { readOnly: true });
ok(asideDb.prepare(`SELECT platz_aside_${TODAY} AS v FROM hotends WHERE name = 'Hotend A'`).get()?.v === 3, 'der Wert der alten Spalte ist nicht verloren');
ok(asideDb.prepare(`SELECT wiegen_g_aside_${TODAY} AS v FROM spools WHERE color = 'rot'`).get()?.v === 99, 'auch der Wert der alten Gramm-Spalte ist nicht verloren');
asideDb.close();
const hints = await statusHintLines(stuckFile);
ok(hints.length === made.length && hints.every((h) => /^warn\|/.test(h) && /--drop-aside/.test(h)), `Mehr › Status nennt jede der zehn Spalten mit Anleitung (${hints.length})`);

// B.2 --drop-aside after the check: the aside names go, the real data stays
const drop = wayBack(stuck, '--drop-aside');
ok(drop.code === 0 && /0 beiseitegelegte Tabelle\(n\) gelöscht, 10 Spalte\(n\), 0 Einstellung\(en\)/.test(drop.text), `--drop-aside (${drop.text.trim().split('\n').pop()})`);
const cleaned = snapshot(stuckFile);
ok(!cleaned.columns.some((c) => /aside/.test(c)) && cleaned.sum === aside.sum, 'danach steht nichts Beiseitegelegtes mehr da, die echten Zeilen und Werte sind unberührt');
for (const d of [data, `${data}-neu`]) fs.rmSync(d, { recursive: true, force: true });
