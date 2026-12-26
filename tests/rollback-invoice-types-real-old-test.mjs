// german-all: allow legacy names (rollback test: the real previous version stores German document types, templates and the way-back file name)
// F3: way back to the REAL previous version 5f7b0950 (NAMES_VERSION 2: English names and values, but German document types), extracted with git archive.
// 1. The previous app creates its database; we add receipts with German types (column, frozen receipt, mail templates) and one English E1b3 word.
// 2. The new app starts (update): the document types are English, user_version 6, every other byte of the receipts stays, the archive record stays.
// 3. `names-rollback.js --values-back` (what install.sh and the Windows script call): only the document types are German again, the E1b3 words stay
//    English, user_version 2. 4. The previous app starts on it and leaves everything as it is. 5. The new app moves the types again.
// Counter-check: the tool of the previous version itself says "knows the new values" and leaves the English types, which that version does not read.
// Usage: node tests/rollback-invoice-types-real-old-test.mjs
import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { ok } from './helpers.mjs';
import { OLD_ASIDE } from './legacy/german-data.mjs';
import { bootOnce, previousSetup, put, runRollback } from './legacy/old-commit.mjs';
import { NAMES_VERSION } from '../layerholm/lib/db/names-migration.js';

const PREVIOUS = '5f7b0950';
const GERMAN_TYPES = ['rechnung', 'gutschrift', 'storno'];
const ENGLISH_TYPES = ['invoice', 'credit_note', 'cancellation'];
const TEMPLATES = [{ name: 'Dank', kind: 'rechnung', subject: '', text: 'Danke' }, { name: 'Alle', kind: 'alle', subject: '', text: 'x' }];

/**
 * The receipts and what must not change.
 * @param {string} file database
 * @returns {{ types: string[], dataTypes: string[], rest: string[], kinds: string, spool: string, version: number, archive: string }}
 */
function snapshot(file) {
  const db = new DatabaseSync(file, { readOnly: true });
  try {
    const rows = db.prepare('SELECT * FROM invoices ORDER BY id').all();
    const templates = JSON.parse(String(db.prepare("SELECT value FROM settings WHERE key = 'mail_templates'").get()?.value ?? '[]'));
    return { types: rows.map((r) => String(r.type)), dataTypes: rows.map((r) => String(JSON.parse(String(r.data)).type)),
      // everything of a receipt except the type word: the bytes of the frozen document with the word cut out
      rest: rows.map((r) => `${r.no}|${r.date}|${r.total}|${String(r.data).replace(/"type":"[a-z_]+"/, '"type":"-"')}`),
      kinds: templates.map((t) => String(t.kind)).join(), spool: String(db.prepare('SELECT status FROM spools').get().status),
      version: Number(db.prepare('PRAGMA user_version').get().user_version), archive: JSON.stringify(db.prepare('SELECT * FROM receipt_archive_files').all()) };
  } finally { db.close(); }
}

/**
 * Do column, frozen receipts and templates carry these words?
 * @param {ReturnType<typeof snapshot>} s state
 * @param {string[]} words document types
 * @param {string} kinds template kinds, comma separated
 * @returns {boolean}
 */
function carries(s, words, kinds) {
  return s.types.join() === words.join() && s.dataTypes.join() === words.join() && s.kinds === kinds;
}

/**
 * Is there a safety copy of that kind in the backups folder?
 * @param {string} data data folder
 * @param {string} kind 'update' or 'rueckweg'
 * @returns {boolean}
 */
function hasCopy(data, kind) {
  const prefix = kind === 'rollback' ? OLD_ASIDE : `before-${kind}-`; // the way back gives the old prefix to the previous version
  return fs.readdirSync(path.join(data, 'backups')).some((f) => f.startsWith(prefix) && f.endsWith('.db'));
}

const { oldApp, rollbackTool, data, dbFile } = previousSetup(PREVIOUS, 'lh-f3-');

// 1. the previous app creates the database, we add receipts with German types
const first = await bootOnce(data, oldApp);
ok(first.ready, `previous version starts (${first.last})`);
const seed = new DatabaseSync(dbFile);
GERMAN_TYPES.forEach((type, i) => put(seed, 'invoices', { no: `2026-00${i + 1}`, type, date: '2026-06-01', total: 119 + i,
  data: JSON.stringify({ v: 2, type, title: ['Rechnung', 'Gutschrift', 'Stornorechnung'][i], no: `2026-00${i + 1}`, to: { name: 'Käthe Ünal' }, total: 119 + i }) }));
put(seed, 'spools', { status: 'opened' });
put(seed, 'receipt_archive_files', { target: 't', name: '2026-06-01_Rechnung_2026-001.pdf', size: 99, hash: 'cd'.repeat(32), at: '2026-06-01T10:00:00Z' });
seed.prepare("INSERT OR REPLACE INTO settings (key, value) VALUES ('mail_templates', ?)").run(JSON.stringify(TEMPLATES));
seed.close();
const german = snapshot(dbFile);
ok(german.version === 2 && carries(german, GERMAN_TYPES, 'rechnung,alle'), 'Template: names and values of the previous version, German document types');
fs.cpSync(data, `${data}-gegen`, { recursive: true });

// 2. the new app starts (update)
const update = await bootOnce(data);
ok(update.ready, `new version starts (${update.last})`);
const english = snapshot(dbFile);
ok(carries(english, ENGLISH_TYPES, 'invoice,all'), `Update: document types English (${english.types.join()})`);
ok(english.version === NAMES_VERSION && english.spool === 'opened', 'user_version NAMES_VERSION');
ok(JSON.stringify(english.rest) === JSON.stringify(german.rest), 'Receipts unchanged except for the word (every other byte of the stored data)');
ok(english.archive === german.archive && JSON.parse(english.archive)[0].hash === 'cd'.repeat(32), 'Archive record with checksum unchanged');
ok(hasCopy(data, 'update'), 'the new version saved the state from before the update');
fs.cpSync(data, `${data}-englisch`, { recursive: true });

// 3. the way back
const check = runRollback(rollbackTool, data, oldApp, ['--values-back', '--check']);
ok(check.code === 0 && /zurücksetzen nötig/.test(check.text), `--values-back --check reports: needed (${check.text.trim()})`);
const back = runRollback(rollbackTool, data, oldApp, ['--values-back']);
ok(back.code === 0 && /zurückgesetzt/.test(back.text), `--values-back (${back.text.trim().split('\n').pop()})`);
const after = snapshot(dbFile);
ok(carries(after, GERMAN_TYPES, 'rechnung,alle'), `the previous version finds its document types again (${after.types.join()})`);
ok(after.spool === 'opened' && after.version === 2, 'the English values of stage E1b3 stay, user_version 2');
ok(JSON.stringify(after.rest) === JSON.stringify(german.rest) && after.archive === german.archive, 'Receipts and archive record as before the update');
ok(hasCopy(data, 'rollback'), 'the state from before the way back is stored as vorher-rueckweg-….db');
const second = runRollback(rollbackTool, data, oldApp, ['--values-back']);
ok(second.code === 0 && /nichts zurückzusetzen/.test(second.text), `a second run does nothing (${second.text.trim()})`);

// 4. the previous app on it
const old = await bootOnce(data, oldApp);
ok(old.ready, `previous version starts on the reset state (${old.last})`);
ok(JSON.stringify(snapshot(dbFile)) === JSON.stringify(after), 'previous version leaves values and version as they are');

// 5. the second update moves the types again
ok((await bootOnce(data)).ready, 'new version starts for the second time');
ok(JSON.stringify(snapshot(dbFile)) === JSON.stringify(english), 'repeated update: the same English state again, user_version NAMES_VERSION');

// counter-check: the tool of the previous version itself leaves the English types
const stuck = `${data}-englisch`;
const res = runRollback(path.join(oldApp, 'lib', 'db', 'names-rollback.js'), stuck, oldApp, ['--values-back']);
ok(/kennt die neuen Werte|nicht nötig/.test(res.text), `Counter-check: the tool of the previous version considers nothing necessary (${res.text.trim().split('\n').pop()})`);
ok(snapshot(path.join(stuck, 'layerholm.db')).types.join() === ENGLISH_TYPES.join(), 'Counter-check: the English document types stay (the previous version would not read them)');
for (const d of [data, `${data}-gegen`, `${data}-englisch`]) fs.rmSync(d, { recursive: true, force: true });
