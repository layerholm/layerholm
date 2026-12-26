// german-all: allow legacy names (this test uses old names as test data: aliases, old stored words and the way back)
// D1: way back to the REAL previous version 27608bb8 (NAMES_VERSION 4), extracted with git archive.
// This version renames the table `unkosten` and the columns `users.dauerhaft` and `users.kennwort_stark` (NAMES_VERSION 5).
// A. 1. The previous app creates its database; the test stores rows in the old table and two users with the old columns
//       (a guest account would be cleaned up at the start without gateway rows).
//    2. The new app starts (update): new names, same rows and values, user_version 5; a second start changes nothing (no old name comes back, R2).
//    3. The real sequence of install.sh and rollback-windows.ps1: `--check` (nothing to restore, 3), `--values-back --check` (0), `--values-back`:
//       the old names are back, the rows are the same, user_version 4; a second run does nothing.
//    4. The previous app starts on it, leaves it as it is, and a row added by it moves with the next update.
// B. R11 with the real versions: the previous app is started on the new database WITHOUT the way back (the tool is skipped). It makes an empty `unkosten`
//    and empty old columns, the owner works there. The next update puts the old table and columns aside with their data (nothing is lost), the status
//    hint names them, and `--drop-aside` removes them after the check while the real data stays.
// Counter-check: the way-back tool of the previous version itself leaves the new names (it does not know them); without the tool the previous app makes the
// empty duplicates (part B).
// Run: node tests/rollback-d1-real-old-test.mjs
import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { ok } from './helpers.mjs';
import { undoD3 } from './legacy/d3-columns.mjs';
import { asideDay, previousSetup, put, runRollback, startsFine as bootsFine, statusHintLines, previousToolSays } from './legacy/old-commit.mjs';
import { NAMES_VERSION } from '../layerholm/lib/db/names-migration.js';

const PREVIOUS = '27608bb8';
const { oldApp, rollbackTool, data, dbFile } = previousSetup(PREVIOUS, 'lh-d1-');

/**
 * What the database holds of the three renamed names: tables, columns, rows and the version.
 * @param {string} file database file
 * @returns {{ tables: string[], userColumns: string[], contributions: string, guests: string, version: number }}
 */
function snapshot(file = dbFile) {
  const db = new DatabaseSync(file, { readOnly: true });
  try {
    const found = db.prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND (name LIKE 'unkosten%' OR name LIKE 'overhead%') ORDER BY name").all();
    const tables = found.map((t) => String(t.name));
    const userColumns = db.prepare('PRAGMA table_info(users)').all().map((c) => String(c.name));
    const table = tables.find((t) => t === 'unkosten' || t === 'overhead_contributions');
    const flag = userColumns.includes('permanent') ? 'permanent' : 'dauerhaft', strong = userColumns.includes('password_strong') ? 'password_strong' : 'kennwort_stark';
    return {
      tables, userColumns, version: Number(db.prepare('PRAGMA user_version').get()?.user_version),
      contributions: table ? JSON.stringify(db.prepare(`SELECT date, amount, person, note FROM "${table}" ORDER BY id`).all().map((r) => Object.values(r))) : '',
      guests: JSON.stringify(db.prepare(`SELECT name, ${flag}, ${strong} FROM users ORDER BY name`).all().map((r) => Object.values(r))),
    };
  } finally { db.close(); }
}

/**
 * Run the way-back tool of this version on a data folder.
 * @param {string} folder data folder
 * @param {...string} args tool arguments
 * @returns {{ code: number|null, text: string }}
 */
const tool = (folder, ...args) => runRollback(rollbackTool, folder, oldApp, args);

/** Start an app (the previous one with `dir`) on a data folder, check that it comes up, stop it. @type {(label: string, dir?: string, folder?: string) => Promise<void>} */
const startsFine = (label, dir, folder = data) => bootsFine(label, folder, dir);

// A.1 the previous app creates the database, we store the old names' rows
await startsFine('alte Fassung', oldApp);
const seed = new DatabaseSync(dbFile);
put(seed, 'unkosten', { date: '2026-12-01', amount: 4.5, person: 'Anna', note: 'Halter' });
put(seed, 'unkosten', { date: '2026-12-02', amount: 12, person: 'Bea', note: 'Filament' });
put(seed, 'users', { name: 'gast-a', pass: 'x', role: 'workshop', 'dauerhaft': 1, 'kennwort_stark': 1 });
put(seed, 'users', { name: 'gast-b', pass: 'x', role: 'view', 'dauerhaft': 0, 'kennwort_stark': 0 });
seed.close();
const before = snapshot();
ok(before.version === 4 && before.tables.join() === 'unkosten' && before.userColumns.includes('dauerhaft'), `Vorlage: alte Namen, user_version 4 (${before.tables})`);
ok(before.guests === JSON.stringify([['gast-a', 1, 1], ['gast-b', 0, 0]]), 'Vorlage: beide Konten mit ihren Werten');

// A.2 the new app starts (update), twice
await startsFine('neue Fassung');
const updated = snapshot();
ok(updated.tables.join() === 'overhead_contributions' && updated.version === NAMES_VERSION,
  `Update: Tabelle heißt overhead_contributions, user_version ${NAMES_VERSION} (${updated.tables})`);
ok(updated.contributions === before.contributions, 'Update: dieselben Zeilen in der Tabelle');
ok(updated.userColumns.includes('permanent') && updated.userColumns.includes('password_strong')
  && !updated.userColumns.includes('dauerhaft') && !updated.userColumns.includes('kennwort_stark'), 'Update: neue Spalten, keine alte daneben');
ok(updated.guests === JSON.stringify([['gast-a', 1, 1], ['gast-b', 0, 0]]), 'Update: dieselben Werte der Konten');
await startsFine('neue Fassung zum zweiten Mal');
ok(JSON.stringify(snapshot()) === JSON.stringify(updated), 'zweiter Start ändert nichts, keine alte Spalte und Tabelle kommt zurück (R2)');
fs.cpSync(data, `${data}-neu`, { recursive: true });

// A.3 the way back, the real sequence
const plain = tool(data, '--check');
ok(plain.code === 3 && /kein Zurückspielen nötig/.test(plain.text), `--check: kein Zurückspielen (3) (${plain.text.trim().split('\n').pop()})`);
ok(/53 Namen \(Spalten, Tabellen, Einstellungen\)/.test(plain.text),
  'der Hinweis nennt die drei Namen von D1 und die zwölf von D2 und die elf von D3 und die 24 von D4 und device_id von J1 und last_version, die --values-back zurückbenennt');
const check = tool(data, '--values-back', '--check');
ok(check.code === 0 && /zurücksetzen nötig/.test(check.text), `--values-back --check: nötig (${check.text.trim()})`);
const back = tool(data, '--values-back');
ok(back.code === 0 && /Namen zurückbenannt \(50 Spalten, 1 Tabelle, 2 Einstellungen\)/.test(back.text), `--values-back (${back.text.trim().split('\n').pop()})`);
const returned = snapshot();
ok(returned.tables.join() === 'unkosten' && returned.version === 4, `die vorige Fassung findet ihre Tabelle wieder, user_version 4 (${returned.tables})`);
ok(returned.contributions === before.contributions && returned.guests === before.guests, 'Zeilen und Werte sind dieselben wie vor dem Update');
ok(returned.userColumns.includes('dauerhaft') && !returned.userColumns.includes('permanent'), 'Spalten heißen wieder dauerhaft und kennwort_stark');
ok(/nichts zurückzusetzen/.test(tool(data, '--values-back').text), 'ein zweiter Lauf tut nichts');
ok(fs.readdirSync(path.join(data, 'backups')).some((f) => /^vorher-rueckweg-.*\.db$/.test(f)), 'vorher wurde der laufende Stand gesichert');

// A.4 the previous app on it, then the next update
await startsFine('alte Fassung auf dem zurückgesetzten Stand', oldApp);
const old = snapshot();
ok(old.tables.join() === 'unkosten' && old.contributions === before.contributions && old.guests === before.guests && old.version === 4,
  'alte Fassung lässt Tabelle, Zeilen, Werte und Version, wie sie sind (keine leeren Doppel)');
const work = new DatabaseSync(dbFile);
put(work, 'unkosten', { date: '2026-12-03', amount: 7, person: 'Cem', note: 'in der alten Fassung' });
work.close();
await startsFine('neue Fassung nach dem Rückweg');
const again = snapshot();
ok(again.tables.join() === 'overhead_contributions' && again.version === NAMES_VERSION && again.contributions.includes('in der alten Fassung')
  && again.contributions.includes('Halter'), 'erneutes Update: auch die in der alten Fassung angelegte Zeile steht unter dem neuen Namen');

// counter-check: the tool of the previous version leaves the new names (on the copy from after the update)
const stuck = `${data}-neu`;
const oldTool = previousToolSays(oldApp, stuck);
ok(oldTool.ignores, `Gegenprobe: das Werkzeug der alten Fassung hält nichts für nötig (${oldTool.said})`);
const left = snapshot(path.join(stuck, 'layerholm.db'));
ok(left.tables.join() === 'overhead_contributions' && left.userColumns.includes('permanent'), 'Gegenprobe: die neuen Namen bleiben stehen (die alte Fassung läse sie nicht)');

// B. R11 with the real versions: the previous app runs on the new names without the way back
// the names of D3 (wish columns) are put back first: the real previous version of D1 crashes at start on `wish_messages.sender`, which is not the case this part shows
await undoD3(path.join(stuck, 'layerholm.db'));
await startsFine('alte Fassung ohne Rückweg auf den neuen Namen', oldApp, stuck);
const doubled = snapshot(path.join(stuck, 'layerholm.db'));
ok(doubled.tables.join() === 'overhead_contributions,unkosten' && doubled.userColumns.includes('dauerhaft') && doubled.userColumns.includes('permanent'),
  `Gegenprobe: ohne Rückweg legt die alte Fassung leere alte Namen neben die neuen (${doubled.tables})`);
const stuckFile = path.join(stuck, 'layerholm.db');
const lost = new DatabaseSync(stuckFile);
put(lost, 'unkosten', { date: '2026-12-09', amount: 3, person: 'Dora', note: 'nur in der alten Tabelle' });
lost.exec("UPDATE users SET dauerhaft = 1, kennwort_stark = 1 WHERE name = 'gast-b'");
lost.close();
const newBefore = snapshot(stuckFile);
await startsFine('neue Fassung mit beiden Namen', undefined, stuck);
const aside = snapshot(stuckFile);
const TODAY = asideDay([...aside.tables, ...aside.userColumns]);
ok(aside.tables.join() === `overhead_contributions,unkosten_aside_${TODAY}`, `die alte Tabelle liegt beiseite (${aside.tables})`);
ok(aside.userColumns.includes(`dauerhaft_aside_${TODAY}`) && aside.userColumns.includes(`kennwort_stark_aside_${TODAY}`)
  && !aside.userColumns.includes('dauerhaft'), 'die alten Spalten liegen beiseite');
ok(aside.contributions === newBefore.contributions.replace(/,?\[[^\]]*nur in der alten Tabelle[^\]]*\]/, ''), 'die neue Tabelle behält ihre Zeilen');
const asideDb = new DatabaseSync(stuckFile, { readOnly: true });
ok(asideDb.prepare(`SELECT note FROM unkosten_aside_${TODAY}`).all().some((r) => r.note === 'nur in der alten Tabelle'), 'die Zeile der alten Tabelle ist nicht verloren');
ok(asideDb.prepare(`SELECT dauerhaft_aside_${TODAY} AS v FROM users WHERE name = 'gast-b'`).get()?.v === 1, 'der Wert der alten Spalte ist nicht verloren');
ok(asideDb.prepare("SELECT value FROM settings WHERE key = 'names_aside'").get() !== undefined, 'die Einstellung names_aside vermerkt die Tabelle');
asideDb.close();
const hints = await statusHintLines(stuckFile);
const hintNames = hints.map((h) => h.split('|')[1]).join('; ');
ok(hints.length === 13 && hints.every((h) => /^warn\|/.test(h) && /--drop-aside/.test(h)), `Mehr › Status nennt Tabelle und zwölf Spalten mit Anleitung (${hintNames})`);

// B.2 --drop-aside after the check: the aside names go, the real data stays
const drop = tool(stuck, '--drop-aside');
ok(drop.code === 0 && /1 beiseitegelegte Tabelle\(n\) gelöscht, 12 Spalte\(n\), 0 Einstellung\(en\)/.test(drop.text), `--drop-aside (${drop.text.trim().split('\n').pop()})`);
const cleaned = snapshot(stuckFile);
ok(cleaned.tables.join() === 'overhead_contributions' && !cleaned.userColumns.some((c) => /aside/.test(c)), 'danach steht nichts Beiseitegelegtes mehr da');
ok(cleaned.contributions === aside.contributions && cleaned.guests === aside.guests, 'die echten Zeilen und Werte sind unberührt');
for (const d of [data, `${data}-neu`]) fs.rmSync(d, { recursive: true, force: true });
