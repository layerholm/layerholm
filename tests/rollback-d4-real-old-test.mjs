// german-all: allow legacy names (this test uses old names as test data: aliases, old stored words and the way back)
// D4: way back to the REAL previous version 0cbcaba7 (NAMES_VERSION 7), extracted with git archive.
// This version renames the gateway part of the app database (NAMES_VERSION 8): 24 columns of seven gateway tables, the tables pforte_dateien → gateway_files
// and pforte_geloescht → gateway_deleted with their 7 columns (tests/legacy/d4-columns.mjs).
// A. 1. The previous app creates its database (it makes the seven gateway tables at start); the test adds the two tables that only the gateway run makes
//       and fills all 31 columns: four guests with deadlines, two open deletions, a waiting block, a waiting self deletion, the log, an open inquiry, a file.
//    2. The new app starts (update): new names, the same rows, user_version = NAMES_VERSION; a second start changes nothing, no empty old column or table (R2).
//    3. The real sequence of install.sh and rollback-windows.ps1: `--check` (3), `--values-back --check` (0), `--values-back`: old names back, the rows are
//       the same as before the update (guests, deadlines and open deletions), user_version 7; a second run does nothing.
//    4. The previous app starts on it and leaves it as it is; rows it adds (a guest, an open deletion) move with the next update.
// B. R11 with the real versions: the previous app is started on the new database WITHOUT the way back. It starts (the gateway is off, its queries are not run)
//    and makes one empty old column, konto_tage, next to account_days. The next update puts it aside with its data, the status names it, `--drop-aside`
//    removes it while the real data stays. Whether the previous version can run the gateway on the new names is not tested (it cannot: its queries name
//    the old columns); the way back exists for that.
// Counter-check: the way-back tool of the previous version itself leaves the new names (it does not know them).
// Run: node tests/rollback-d4-real-old-test.mjs
import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { ok as expect } from './helpers.mjs';
import { asideDay, bootOnce, previousSetup, put, runRollback, startsFine as bootsFine, statusHintLines, previousToolSays } from './legacy/old-commit.mjs';
import { d4WordsNow } from './legacy/step-words.mjs';
import { D4_TABLES, LATE_DDL, d4Names, d4Snapshot as snapshot, fillOld, marksInto } from './legacy/d4-columns.mjs';
import { NAMES_VERSION } from '../layerholm/lib/db/names-migration.js';

const { oldApp, rollbackTool, data, dbFile } = previousSetup('0cbcaba7', 'lh-d4-');
const stuck = `${data}-neu`;
const NAMES = d4Names();
const OLD_COLS = Object.entries(NAMES).flatMap(([t, m]) => Object.keys(m).map((n) => `${t}.${n}`));
const NEW_COLS = Object.entries(NAMES).flatMap(([t, m]) => Object.values(m).map((n) => `${t}.${n}`));
/**
 * Does the snapshot hold all these columns?
 * @param {{ columns: string[] }} s snapshot
 * @param {string[]} list `table.column` names
 * @returns {boolean}
 */
function has(s, list) { return list.every((c) => s.columns.includes(c)); }
const lateNames = Object.keys(D4_TABLES);

/**
 * Run the way-back tool of this version on a data folder.
 * @param {string} folder data folder
 * @param {...string} args tool arguments
 * @returns {{ code: number|null, text: string }}
 */
function wayBack(folder, ...args) { return runRollback(rollbackTool, folder, oldApp, args); }

/**
 * Start an app on a data folder and check that it comes up.
 * @param {string} label name of the check
 * @param {string} [dir] the app to start (default: this version)
 * @param {string} [folder] data folder
 * @returns {Promise<void>}
 */
async function boot(label, dir, folder = data) { await bootsFine(label, folder, dir); }

// A.1 the previous app creates the database; we add the two late tables and fill all 31 columns under the old names
await boot('alte Fassung', oldApp);
const seed = new DatabaseSync(dbFile);
for (const sql of LATE_DDL) seed.exec(sql);
fillOld(seed);
seed.close();
const before = snapshot(dbFile);
expect(before.version === 7 && has(before, OLD_COLS), `Vorlage: alle 31 alten Spalten, user_version 7 (${before.version})`);
const WORDS = ['Pforte nicht erreichbar', 'abcdef0123456789', 'Prüfsumme stimmt nicht', '1950000000', 'selbst', 'konten'];
expect(WORDS.every((w) => before.filled.includes(w)), 'Vorlage: die 31 Spalten sind gefüllt');

// A.2 the new app starts (update), twice
await boot('neue Fassung');
const updated = snapshot(dbFile);
expect(updated.version === NAMES_VERSION && has(updated, NEW_COLS) && !OLD_COLS.some((c) => updated.columns.includes(c)),
  `Update: user_version ${NAMES_VERSION}, 31 neue Spalten, keine alte daneben (${updated.columns.length})`);
expect(updated.tables.includes('gateway_files') && updated.tables.includes('gateway_deleted') && !updated.tables.some((t) => lateNames.includes(t)),
  'Update: die zwei Tabellen heißen gateway_files und gateway_deleted');
const kindsNow = d4WordsNow(before.filled);
expect(updated.filled === kindsNow, 'Update: dieselben Zeilen und Werte (Gäste, Fristen, offene Löschungen, Protokoll; Arten englisch)');
await boot('neue Fassung zum zweiten Mal');
expect(JSON.stringify(snapshot(dbFile)) === JSON.stringify(updated), 'zweiter Start ändert nichts, keine alte Spalte und keine alte Tabelle kommt zurück (R2)');
fs.cpSync(data, stuck, { recursive: true });

// A.3 the way back, the real sequence
const hint = wayBack(data, '--check');
expect(hint.code === 3 && /kein Zurückspielen nötig/.test(hint.text), `--check: kein Zurückspielen (3) (${hint.text.trim().split('\n').pop()})`);
expect(/36 Namen \(Spalten, Tabellen, Einstellungen\)/.test(hint.text), 'der Hinweis nennt 31 Spalten, 2 Tabellen device_id und last_version, die --values-back zurückbenennt');
const need = wayBack(data, '--values-back', '--check');
expect(need.code === 0 && /zurücksetzen nötig/.test(need.text), `--values-back --check: nötig (${need.text.trim()})`);
const done = wayBack(data, '--values-back');
expect(done.code === 0 && /Namen zurückbenannt \(32 Spalten, 2 Tabellen, 2 Einstellungen\)/.test(done.text), `--values-back (${done.text.trim().split('\n').pop()})`);
const returned = snapshot(dbFile);
expect(returned.version === 7 && has(returned, OLD_COLS) && !NEW_COLS.some((c) => returned.columns.includes(c)),
  'user_version 7, die 31 Spalten heißen wieder wie in der vorigen Fassung');
expect(lateNames.every((t) => returned.tables.includes(t)) && !returned.tables.some((t) => /^gateway_(files|deleted)$/.test(t)),
  'die zwei Tabellen heißen wieder pforte_dateien und pforte_geloescht');
expect(returned.filled === before.filled, 'Gäste, Fristen und offene Löschungen sind dieselben wie vor dem Update (Zeilen und Werte gleich)');
expect(/nichts zurückzusetzen/.test(wayBack(data, '--values-back').text), 'ein zweiter Lauf tut nichts');
expect(fs.readdirSync(path.join(data, 'backups')).some((f) => /^vorher-rueckweg-.*\.db$/.test(f)), 'vorher wurde der laufende Stand gesichert');

// A.4 the previous app on it, then the next update
await boot('alte Fassung auf dem zurückgesetzten Stand', oldApp);
const stays = snapshot(dbFile);
expect(stays.filled === before.filled && stays.version === 7 && has(stays, OLD_COLS), 'alte Fassung lässt Spalten, Zeilen, Werte und Version, wie sie sind');
const work = new DatabaseSync(dbFile);
put(work, 'gateway_guests', { user_id: 6, status: 'active', 'einladung_bis': 0, 'laeuft_ab_am': 1970000000, 'dauerhaft': 0, 'konto_id': 'k6',
  'angelegt_am': '2026-12-12T10:00:00Z', 'konto_tage': 7 });
put(work, 'gateway_deletion', { ext_id: 6, 'art': 'admin', 'app_teil': 1, 'seit': '2026-12-12T08:00:00Z', 'versuche': 0 });
work.close();
await boot('neue Fassung nach dem Rückweg');
const next = new DatabaseSync(dbFile, { readOnly: true });
const guest6 = next.prepare('SELECT account_days AS d FROM gateway_guests WHERE user_id = 6').get();
const queue = next.prepare('SELECT COUNT(*) AS n, MAX(kind) AS k FROM gateway_deletion').get();
expect(snapshot(dbFile).version === NAMES_VERSION && guest6?.d === 7 && queue?.n === 3 && queue?.k === 'admin_account',
  'erneutes Update: auch die in der alten Fassung angelegten Zeilen stehen unter den neuen Namen, die offenen Löschungen sind alle da');
next.close();

// counter-check: the tool of the previous version leaves the new names (on the copy from after the update)
const oldTool = previousToolSays(oldApp, stuck);
expect(oldTool.ignores, `Gegenprobe: das Werkzeug der alten Fassung hält nichts für nötig (${oldTool.said})`);
const stillNew = snapshot(path.join(stuck, 'layerholm.db'));
expect(has(stillNew, NEW_COLS), 'Gegenprobe: die neuen Namen bleiben stehen (die alte Fassung läse sie nicht)');

// B. R11 with the real versions: the previous app on the new names without the way back
const stuckFile = path.join(stuck, 'layerholm.db');
const refused = await bootOnce(stuck, oldApp);
expect(refused.ready, 'alte Fassung ohne Rückweg auf den neuen Namen: startet (die Gast-Pforte ist aus, ihre Abfragen laufen erst mit ihr)');
const doubled = snapshot(stuckFile);
const madeCols = OLD_COLS.filter((c) => doubled.columns.includes(c));
expect(JSON.stringify(madeCols) === JSON.stringify(['gateway_guests.konto_tage']) && !doubled.tables.some((t) => lateNames.includes(t)),
  `Gegenprobe: ohne Rückweg legt die alte Fassung nur die leere Spalte konto_tage neben account_days an, keine Tabelle (${madeCols})`);
marksInto(stuckFile, madeCols);
const mixed = snapshot(stuckFile);
await boot('neue Fassung mit beiden Namen', undefined, stuck);
// the previous app also makes the old wish_messages.art again (step 16 renamed it to kind): one more column to put aside
const STEP16_ASIDE = 1;
const aside = snapshot(stuckFile);
const DAY = asideDay(aside.columns);
expect(madeCols.every((c) => !aside.columns.includes(c) && aside.columns.includes(`${c}_aside_${DAY}`)), 'die alte Spalte liegt beiseite, mit Datum, keine unter dem alten Namen');
expect(aside.filled === mixed.filled, 'die neuen Spalten behalten ihre Zeilen und Werte');
const hints = await statusHintLines(stuckFile);
// the previous app also creates wish_messages.art again next to kind (package 2 renamed it)
expect(hints.length === madeCols.length + STEP16_ASIDE && hints.every((h) => /^warn\|/.test(h) && /--drop-aside/.test(h)),
  `Mehr › Status nennt die beiseitegelegten Spalten mit Anleitung (${hints.length})`);

// B.2 --drop-aside: the aside names go, the real data stays
const drop = wayBack(stuck, '--drop-aside');
expect(drop.code === 0 && new RegExp(`${1 + STEP16_ASIDE} Spalte\\(n\\)`).test(drop.text), `--drop-aside (${drop.text.trim().split('\n').pop()})`);
const cleaned = snapshot(stuckFile);
expect(!cleaned.columns.some((c) => /aside/.test(c)) && cleaned.filled === aside.filled,
  'danach steht nichts Beiseitegelegtes mehr da, die echten Zeilen und Werte sind unberührt');
for (const d of [data, stuck]) fs.rmSync(d, { recursive: true, force: true });
