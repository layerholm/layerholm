// german-all: allow legacy names (this test uses old names as test data: aliases, old stored words and the way back)
// D3: way back to the REAL previous version 990044c9 (NAMES_VERSION 6), extracted with git archive.
// This version renames 24 columns of the wishes (NAMES_VERSION 7): wishes (guest, seen, colours, purpose, date, pickup, appointment, photo, gateway links),
// wish_messages.von/pforte_id, wish_images.pforte_id/message_pforte_id (tests/legacy/d3-columns.mjs).
// A. 1. The previous app creates its database; the test adds the thirteen gateway columns under their old names (the gateway modules do that at run time),
//       fills all 24 columns and the rows around them.
//    2. The new app starts (update): new names, the rows are the same (checksum over every row of the three tables), user_version = NAMES_VERSION; a second start changes
//       nothing and makes no empty old column (R2: the creation texts and the gateway modules use the new names).
//    3. The real sequence of install.sh and rollback-windows.ps1: `--check` (nothing to restore, 3), `--values-back --check` (0), `--values-back`: the old
//       names are back, the checksum is the same as before the update, user_version 6; a second run does nothing.
//    4. The previous app starts on it and leaves it as it is; a row it adds moves with the next update.
// B. R11 with the real versions: the previous app is started on the new database WITHOUT the way back. It stops at start: its creation text for the
//    messages names `von`, which is `sender` now (the message appears in the log). Before it stops it has made eight empty old columns (six of the wishes,
//    the link of the messages) next to the new ones.
//    The next update puts them aside with their data (nothing is lost), the status names each, and `--drop-aside` removes them while the real data stays.
// Counter-check: the way-back tool of the previous version itself leaves the new names (it does not know them); without the tool the previous app does not run.
// Run: node tests/rollback-d3-real-old-test.mjs
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { ok as expect } from './helpers.mjs';
import { asideDay, bootOnce, previousSetup, put, runRollback, startsFine as bootsFine, statusHintLines, previousToolSays } from './legacy/old-commit.mjs';
import { KIND_PAIR, MADE_AGAIN, OLD_WORDS, d3Names } from './legacy/d3-columns.mjs';
import { NAMES_VERSION } from '../layerholm/lib/db/names-migration.js';

const PREVIOUS = '990044c9';
const { oldApp, rollbackTool, data, dbFile } = previousSetup(PREVIOUS, 'lh-d3-');
const TABLES = ['wishes', 'wish_messages', 'wish_images'];
/** old name → new name per table (the 24) */
const NAMES = d3Names();
/** Step 16 added one more twin: wish_messages.art became kind (not one of the 24, but the old app makes the old column again) */
const TWINS = { ...NAMES, wish_messages: { ...NAMES.wish_messages, art: 'kind' } };
const ALL_OLD = Object.entries(NAMES).flatMap(([t, m]) => Object.keys(m).map((n) => `${t}.${n}`));
const ALL_NEW = Object.entries(NAMES).flatMap(([t, m]) => Object.values(m).map((n) => `${t}.${n}`));
/** The columns the gateway modules add to wishes at run time (old names and types of the previous version) */
const GATEWAY = { 'pforte_ref': 'TEXT', 'pforte_rev': 'INTEGER NOT NULL DEFAULT 0', 'pforte_gesendet': 'TEXT', 'pforte_msg_bis': 'INTEGER NOT NULL DEFAULT 0',
  'pforte_nachr_bis': 'INTEGER NOT NULL DEFAULT 0', 'abholbereit': 'INTEGER NOT NULL DEFAULT 0', 'abhol_hinweis': 'TEXT', 'termin_tag': 'TEXT', 'termin_zeit': 'TEXT',
  'termin_von': 'TEXT', 'termin_stand': 'TEXT', 'foto_fertig': 'TEXT', 'foto_fertig_gesendet': 'TEXT' };

/**
 * Column names of a table.
 * @param {DatabaseSync} db database
 * @param {string} table table
 * @returns {string[]}
 */
const namesOf = (db, table) => db.prepare(`PRAGMA table_info("${table}")`).all().map((c) => String(c.name));

/** Columns newer than the old version (18.12.): they are no data of the 24 names. */
const NEWER = new Set(['entered_by_workshop']);

/**
 * Is this column data of the 24 names (not newer than the old version, not put aside)?
 * @param {string} n column
 * @returns {boolean}
 */
function isData(n) {
  return !NEWER.has(n) && !/_aside_/.test(n);
}

/** Word pairs [now, old] of the wish values that package 2 moved into English (layerholm/legacy/values-p2.json), plus the words of OLD_WORDS. */
const WORD_PAIRS = JSON.parse(fs.readFileSync(new URL('../layerholm/legacy/values-p2.json', import.meta.url), 'utf8')).values
  .filter((/** @type {{ table: string }} */ v) => v.table === 'wishes')
  .flatMap((/** @type {{ map: Record<string, string> }} */ v) => Object.entries(v.map).map(([old, now]) => [now, old])).concat(OLD_WORDS);

/**
 * Compare in the old words: the words of WORD_PAIRS go back to their old form (plain and inside stored JSON text).
 * @param {string} text rows as JSON text
 * @returns {string}
 */
const stepWordsBack = (text) => WORD_PAIRS.reduce((out, [now, old]) => out.replaceAll(`"${now}"`, `"${old}"`).replaceAll(`\\"${now}\\"`, `\\"${old}\\"`), text);

/**
 * All rows of a table in insertion order, the given columns, values by position.
 * @param {DatabaseSync} db database
 * @param {string} table table
 * @param {string[]} cols columns
 * @returns {string}
 */
const dump = (db, table, cols) => {
  const list = cols.map((c) => '"' + c + '"').join(', ');
  return stepWordsBack(JSON.stringify(db.prepare(`SELECT ${list} FROM "${table}" ORDER BY rowid`).all().map((r) => Object.values(r))));
};

/**
 * What the database holds of the 24 names: which of them exist (with their table), a checksum over every row of the three tables (values by position, so it is
 * the same under old and new names), the 24 columns as they are filled, and the version.
 * @param {string} file database file
 * @returns {{ columns: string[], sum: string, filled: string, version: number }}
 */
function snapshot(file = dbFile) {
  const db = new DatabaseSync(file, { readOnly: true });
  try {
    const perTable = TABLES.map((table) => ({ table, names: namesOf(db, table) }));
    const columns = perTable.flatMap(({ table, names }) => names.map((n) => table + '.' + n))
      .filter((n) => ALL_OLD.includes(n) || ALL_NEW.includes(n) || ['wish_messages.art', 'wish_messages.kind'].includes(n) || /_aside_/.test(n));
    // an old column next to its new one is a duplicate, not data; columns put aside are not data either
    const real = perTable.map(({ table, names }) => dump(db, table, names.filter((n) => isData(n) && !(TWINS[table][n] && names.includes(TWINS[table][n])))));
    const filled = perTable.map(({ table, names }) => dump(db, table, Object.entries(NAMES[table]).map(([old, now]) => (names.includes(now) ? now : old))));
    const version = Number(db.prepare('PRAGMA user_version').get()?.user_version);
    return { columns, sum: crypto.createHash('sha256').update(real.join('')).digest('hex'), filled: filled.join('\n'), version };
  } finally { db.close(); }
}

/** Run the way-back tool of this version on a data folder (args: the tool arguments). @type {(folder: string, ...args: string[]) => { code: number|null, text: string }} */
function wayBack(folder, ...args) { return runRollback(rollbackTool, folder, oldApp, args); }

/** Start an app (the previous one with `dir`) on a data folder and check that it comes up. @type {(label: string, dir?: string, folder?: string) => Promise<void>} */
async function startsFine(label, dir, folder = data) { await bootsFine(label, folder, dir); }

// A.1 the previous app creates the database, we add the gateway columns and fill all 24 columns under the old names
await startsFine('alte Fassung', oldApp);
const seed = new DatabaseSync(dbFile);
for (const [name, type] of Object.entries(GATEWAY)) seed.exec(`ALTER TABLE wishes ADD COLUMN ${name} ${type}`);
seed.exec('CREATE UNIQUE INDEX IF NOT EXISTS wishes_pforte_ref ON wishes(pforte_ref)');
put(seed, 'wishes', { title: 'Vase', status: 'accepted', 'zweck': 'deko', 'gast_antwort': 'Ja, bitte', 'gast_hinweis': 'answer', 'gesehen': 1,
  'farben_mehr': '[{"color":"Blau","hex":null}]',
  'wunsch_bis': '2027-01-10', 'gast_gelesen_bis': 5, 'pforte_ref': 'abcdefghijkl', 'pforte_rev': 3,
  'pforte_gesendet': '{"titel":"Vase"}', 'pforte_msg_bis': 4, 'pforte_nachr_bis': 6,
  'abholbereit': 1, 'abhol_hinweis': 'Klingeln', 'termin_tag': '2027-01-15', 'termin_zeit': '14:00', 'termin_von': 'guest', 'termin_stand': 'proposed', 'foto_fertig': 'x.jpg',
  'foto_fertig_gesendet': '2026-12-01' });
put(seed, 'wishes', { title: 'Dose', status: 'new', 'zweck': 'aussen', 'gesehen': 0, 'wunsch_bis': '2027-02-01',
  'pforte_ref': 'mnopqrstuvwx', 'termin_von': 'workshop', 'termin_stand': 'confirmed' });
put(seed, 'wish_messages', { wish_id: 1, 'von': 'workshop', text: 'Passt Blau?', created_at: 't1', 'art': 'question', 'pforte_id': 42 });
put(seed, 'wish_messages', { wish_id: 1, 'von': 'guest', text: 'Ja', created_at: 't2', 'pforte_id': 43 });
put(seed, 'wish_images', { wish_id: 1, 'pforte_id': 'img0000000000001', 'message_pforte_id': 43, type: 'image/jpeg', size: 10, sha256: 'ab', created_at: 't3' });
seed.close();
const before = snapshot();
expect(before.version === 6 && ALL_OLD.every((n) => before.columns.includes(n)), `Vorlage: alle 24 alten Spalten, user_version 6 (${before.version})`);
expect(['Klingeln', 'abcdefghijkl', 'img0000000000001', '"werkstatt"', '"deko"'].every((w) => before.filled.includes(w)), 'Vorlage: die 24 Spalten sind gefüllt');

// A.2 the new app starts (update), twice
await startsFine('neue Fassung');
const updated = snapshot();
expect(updated.version === NAMES_VERSION, `Update: user_version ${NAMES_VERSION} (${updated.version})`);
expect(ALL_NEW.every((n) => updated.columns.includes(n)) && !ALL_OLD.some((n) => updated.columns.includes(n)),
  `Update: 24 neue Spalten, keine alte daneben (${updated.columns.length} Spalten)`);
expect(updated.sum === before.sum && updated.filled === before.filled, 'Update: dieselben Zeilen und Werte in allen drei Tabellen (Prüfsumme gleich)');
await startsFine('neue Fassung zum zweiten Mal');
expect(JSON.stringify(snapshot()) === JSON.stringify(updated), 'zweiter Start ändert nichts, keine alte Spalte kommt zurück (R2)');
fs.cpSync(data, `${data}-neu`, { recursive: true });

// A.3 the way back, the real sequence
const plain = wayBack(data, '--check');
expect(plain.code === 3 && /kein Zurückspielen nötig/.test(plain.text), `--check: kein Zurückspielen (3) (${plain.text.trim().split('\n').pop()})`);
expect(/51 Namen \(Spalten, Tabellen, Einstellungen\)/.test(plain.text),
  'der Hinweis nennt 24 von D3, 24 von D4 und device_id (J1) und last_version, die --values-back zurückbenennt');
const check = wayBack(data, '--values-back', '--check');
expect(check.code === 0 && /zurücksetzen nötig/.test(check.text), `--values-back --check: nötig (${check.text.trim()})`);
const back = wayBack(data, '--values-back');
expect(back.code === 0 && /Namen zurückbenannt \(49 Spalten, 0 Tabellen, 2 Einstellungen\)/.test(back.text), `--values-back (${back.text.trim().split('\n').pop()})`);
const returned = snapshot();
expect(returned.version === 6, `user_version 6 (${returned.version})`);
expect(ALL_OLD.every((n) => returned.columns.includes(n)) && !ALL_NEW.some((n) => returned.columns.includes(n)), 'die 24 Spalten heißen wieder wie in der vorigen Fassung');
expect(returned.sum === before.sum && returned.filled === before.filled, 'Zeilen und Werte sind dieselben wie vor dem Update (Prüfsumme gleich)');
const index = new DatabaseSync(dbFile, { readOnly: true });
expect(/UNIQUE INDEX wishes_pforte_ref ON wishes\("?pforte_ref"?\)/.test(String(index.prepare("SELECT sql FROM sqlite_master WHERE name = 'wishes_pforte_ref'").get()?.sql)),
  'der eindeutige Index auf der Pforten-Nummer steht wieder auf der alten Spalte');
index.close();
expect(/nichts zurückzusetzen/.test(wayBack(data, '--values-back').text), 'ein zweiter Lauf tut nichts');
expect(fs.readdirSync(path.join(data, 'backups')).some((f) => /^vorher-rueckweg-.*\.db$/.test(f)), 'vorher wurde der laufende Stand gesichert');

// A.4 the previous app on it, then the next update
await startsFine('alte Fassung auf dem zurückgesetzten Stand', oldApp);
const old = snapshot();
expect(old.sum === before.sum && old.filled === before.filled && old.version === 6 && ALL_OLD.every((n) => old.columns.includes(n)),
  'alte Fassung lässt Spalten, Zeilen, Werte und Version, wie sie sind (keine leeren Doppel)');
const work = new DatabaseSync(dbFile);
put(work, 'wishes', { title: 'in der alten Fassung', status: 'new', 'zweck': 'deko', 'abholbereit': 1, 'termin_tag': '2027-03-01', 'pforte_ref': 'zzzzzzzzzzzz' });
put(work, 'wish_messages', { wish_id: 2, 'von': 'guest', text: 'aus der alten Fassung', created_at: 't4', 'pforte_id': 44 });
work.close();
await startsFine('neue Fassung nach dem Rückweg');
const again = snapshot();
const check2 = new DatabaseSync(dbFile, { readOnly: true });
expect(again.version === NAMES_VERSION
  && check2.prepare("SELECT gateway_ref AS g FROM wishes WHERE title = 'in der alten Fassung'").get()?.g === 'zzzzzzzzzzzz'
  && check2.prepare("SELECT sender AS s, gateway_id AS g FROM wish_messages WHERE text = 'aus der alten Fassung'").get()?.g === 44,
  'erneutes Update: auch die in der alten Fassung angelegten Zeilen stehen unter den neuen Namen');
check2.close();

// counter-check: the tool of the previous version leaves the new names (on the copy from after the update)
const stuck = `${data}-neu`;
const oldTool = previousToolSays(oldApp, stuck);
expect(oldTool.ignores, `Gegenprobe: das Werkzeug der alten Fassung hält nichts für nötig (${oldTool.said})`);
const left = snapshot(path.join(stuck, 'layerholm.db'));
expect(ALL_NEW.every((n) => left.columns.includes(n)), 'Gegenprobe: die neuen Namen bleiben stehen (die alte Fassung läse sie nicht)');

// B. R11 with the real versions: the previous app on the new names without the way back
const stuckFile = path.join(stuck, 'layerholm.db');
const refused = await bootOnce(stuck, oldApp);
expect(!refused.ready && /no column named von/.test(refused.log),
  `alte Fassung ohne Rückweg auf den neuen Namen: stoppt beim Start mit Meldung (${refused.log.split('\n').find((l) => /Error/.test(l))})`);
const doubled = snapshot(stuckFile);
const made = ['wishes.zweck', 'wishes.gast_antwort', 'wishes.gast_hinweis', 'wishes.gesehen', 'wishes.farben_mehr', 'wishes.wunsch_bis',
  'wish_messages.pforte_id', 'wish_messages.art'];
expect(made.every((c) => doubled.columns.includes(c))
  && made.every((c) => doubled.columns.includes(c === 'wish_messages.art' ? 'wish_messages.kind' : `${c.split('.')[0]}.${TWINS[c.split('.')[0]][c.split('.')[1]]}`)),
  `Gegenprobe: ohne Rückweg legt die alte Fassung leere alte Spalten neben die neuen (${made.filter((c) => doubled.columns.includes(c)).length} von ${made.length})`);
const lost = new DatabaseSync(stuckFile);
lost.exec("UPDATE wishes SET zweck = 'nur-alt' WHERE title = 'Dose'; UPDATE wishes SET gast_antwort = 'nur-alt-2' WHERE title = 'Vase'");
lost.close();
const newBefore = snapshot(stuckFile);
await startsFine('neue Fassung mit beiden Namen', undefined, stuck);
const aside = snapshot(stuckFile);
const TODAY = asideDay(aside.columns);
expect(made.every((c) => aside.columns.includes(`${c}_aside_${TODAY}`) && !aside.columns.includes(c)), 'die acht alten Spalten liegen beiseite, keine unter dem alten Namen');
expect(aside.sum === newBefore.sum, 'die neuen Spalten behalten ihre Zeilen und Werte (Prüfsumme der Zeilen ohne die beiseitegelegten Spalten)');
const asideDb = new DatabaseSync(stuckFile, { readOnly: true });
expect(asideDb.prepare(`SELECT zweck_aside_${TODAY} AS v FROM wishes WHERE title = 'Dose'`).get()?.v === 'nur-alt', 'der Wert der alten Spalte ist nicht verloren');
expect(asideDb.prepare(`SELECT gast_antwort_aside_${TODAY} AS v FROM wishes WHERE title = 'Vase'`).get()?.v === 'nur-alt-2',
  'auch der Wert einer zweiten alten Spalte ist nicht verloren');
asideDb.close();
const hints = await statusHintLines(stuckFile);
expect(hints.length === made.length && hints.every((h) => /^warn\|/.test(h) && /--drop-aside/.test(h)),
  `Mehr › Status nennt jede der acht Spalten mit Anleitung (${hints.length})`);

// B.2 --drop-aside after the check: the aside names go, the real data stays
const drop = wayBack(stuck, '--drop-aside');
expect(drop.code === 0 && /0 beiseitegelegte Tabelle\(n\) gelöscht, 8 Spalte\(n\), 0 Einstellung\(en\)/.test(drop.text), `--drop-aside (${drop.text.trim().split('\n').pop()})`);
const cleaned = snapshot(stuckFile);
expect(!cleaned.columns.some((c) => /aside/.test(c)) && cleaned.sum === aside.sum, 'danach steht nichts Beiseitegelegtes mehr da, die echten Zeilen und Werte sind unberührt');
for (const d of [data, `${data}-neu`]) fs.rmSync(d, { recursive: true, force: true });
