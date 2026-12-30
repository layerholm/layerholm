// german-all: allow legacy names (this test uses old names as test data: aliases, old stored words and the way back)
// Way back to the REAL previous version (git commit PREVIOUS = 07d2fcbf: English table names, German values, NAMES_VERSION 1), extracted from the repository.
// 1. The previous app creates its database and rows with German words. 2. The new app starts on it (update): values and DEFAULTs are English, user_version 6
//    (F3: the document types of the receipts too; tests/rollback-invoice-types-real-old-test.mjs is the way back to a version that knows the E1b3 values).
// 3. The way back (`names-rollback.js --values-back`, what install.sh and the Windows script call): the German words are back, nothing lost, user_version 1.
// 4. The previous app starts on it and leaves the words and the table set alone. 5. The new app starts again (second update) and moves the values again.
// Counter-check: the tool of the commit BEFORE this fix (BASE) says "kein Zurückspielen nötig" and leaves the English words, which the previous app does not read.
// Run: node tests/rollback-values-real-old-test.mjs
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { DatabaseSync } from 'node:sqlite';
import { ok, skip, startServer, tempDir, TESTS, APP } from './helpers.mjs';
import { extractCommit, put } from './legacy/old-commit.mjs';
import { NAMES_VERSION } from '../layerholm/lib/db/names-migration.js';

/** Tables added after the previous version (additive): the way back keeps them with their data, so they are left out of the comparison. */
const ADDITIVE_TABLES = new Set(['spool_photos', 'quote_photos', 'spoolman_job_use',
  'own_kinds', 'power_price_log', 'products', 'product_variants', 'product_parts', 'print_products', 'product_moves', 'product_transfers',
  'queue_ticks', 'print_reprints', 'project_slips', 'slip_steps']);
const PREVIOUS = '07d2fcbf';
const BASE = '0740aa12';
const ROOT = path.resolve(TESTS, '..');
const GIT_BUFFER_BYTES = 1024 * 1024 * 1024;
const NODE = ['--disable-warning=ExperimentalWarning'];

/**
 * The tool of the commit before the fix, inside a copy of the current lib (so its imports resolve).
 * @returns {string|null} path of that names-rollback.js
 */
function baseTool() {
  const shown = spawnSync('git', ['-c', 'safe.directory=*', 'show', `${BASE}:layerholm/lib/db/names-rollback.js`], { timeout: 300000, cwd: ROOT, maxBuffer: GIT_BUFFER_BYTES });
  if (shown.status !== 0) return null;
  const dir = tempDir('lh-base-tool-');
  for (const d of ['lib', 'shared', 'legacy']) fs.cpSync(path.join(APP, d), path.join(dir, d), { recursive: true });
  fs.copyFileSync(path.join(APP, 'package.json'), path.join(dir, 'package.json'));
  // the old tool imports `istEncrypted` from the current tree; that export is now `isEncrypted` (F9)
  fs.writeFileSync(path.join(dir, 'lib', 'db', 'names-rollback.js'), shown.stdout.toString().replace(/\bistEncrypted\b/g, 'isEncrypted'));
  return path.join(dir, 'lib', 'db', 'names-rollback.js');
}

/**
 * Stored words and the state of the database.
 * @param {string} file database
 * @returns {{ words: string[], version: number, tables: string[], spoolDefault: string, rows: Record<string, number> }}
 */
function look(file) {
  const db = new DatabaseSync(file, { readOnly: true });
  try {
    const words = [
      ...db.prepare('SELECT status FROM spools ORDER BY id').all().map((r) => `spool:${r.status}`),
      ...db.prepare('SELECT name, role FROM users ORDER BY id').all().map((r) => `${r.name}:${r.role}`),
      ...db.prepare('SELECT status FROM hotends ORDER BY id').all().map((r) => `hotend:${r.status}`),
      ...db.prepare('SELECT type, data FROM invoices ORDER BY id').all().map((r) => `invoice:${r.type}:${JSON.parse(String(r.data)).type}`),
    ];
    const tables = db.prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%' ORDER BY name").all().map((r) => String(r.name))
      .filter((t) => !ADDITIVE_TABLES.has(t));
    const rows = Object.fromEntries(tables.map((t) => [t, Number(db.prepare(`SELECT COUNT(*) AS n FROM "${t}"`).get().n)]));
    return { words, version: Number(db.prepare('PRAGMA user_version').get().user_version), tables, rows,
      spoolDefault: /DEFAULT\s+'(\w+)'/.exec(String(db.prepare("SELECT sql FROM sqlite_master WHERE name = 'spools'").get().sql))?.[1] ?? '' };
  } finally { db.close(); }
}

/**
 * Run the tool of the new app against the data folder.
 * @param {string} tool names-rollback.js
 * @param {string} data data folder
 * @param {string[]} more switches
 * @returns {{ code: number|null, text: string }}
 */
function tool(tool0, data, more) {
  const r = spawnSync(process.execPath, [...NODE, tool0, '--data', data, '--previous', path.join(prev, 'layerholm'), ...more], { timeout: 300000, encoding: 'utf8' });
  return { code: r.status, text: `${r.stdout}${r.stderr}` };
}

const prev = extractCommit(PREVIOUS, ['layerholm', 'server.js']);
if (!prev) { skip(`git oder Commit ${PREVIOUS} fehlt: Rückweg-Test gegen die echte alte Fassung übersprungen`); process.exit(0); }
const oldApp = path.join(prev, 'layerholm');
const TOOL = path.join(APP, 'lib', 'db', 'names-rollback.js');
const data = tempDir('lh-rbfix-');
const dbFile = path.join(data, 'layerholm.db');
const env = { DRUCKORDNER_PRIVAT: '0' };

// 1. the previous app creates the database, we add rows with German words
const o1 = await startServer({ data, keepData: true, dir: oldApp, env });
ok(o1.isReady, `alte Fassung startet (${o1.log().trim().split('\n').pop()})`);
await o1.stop();
const seed = new DatabaseSync(dbFile);
put(seed, 'spools', { status: 'angebrochen' }); put(seed, 'spools', { status: 'leer' }); put(seed, 'spools', { status: 'neu' });
put(seed, 'users', { name: 'Werkstatt Wilma', role: 'werkstatt', pass: 'x' }); put(seed, 'users', { name: 'Ansicht Anna', role: 'ansicht', pass: 'x' });
put(seed, 'hotends', { status: 'verbaut' });
put(seed, 'invoices', { no: '2026-001', type: 'rechnung', date: '2026-06-01', total: 119, data: JSON.stringify({ v: 2, type: 'rechnung', title: 'Rechnung', no: '2026-001' }) });
seed.close();
const german = look(dbFile);
const germanOk = german.version === 1 && german.words.includes('spool:angebrochen') && german.words.includes('Ansicht Anna:ansicht');
ok(germanOk && german.spoolDefault === 'neu', 'Vorlage: Namen der alten Fassung (user_version 1), deutsche Werte');
fs.cpSync(data, `${data}-gegen`, { recursive: true });

// 2. the new app starts (update)
const n1 = await startServer({ data, keepData: true, env });
ok(n1.isReady, `neue Fassung startet (${n1.log().trim().split('\n').pop()})`);
await n1.stop();
const english = look(dbFile);
const englishOk = english.version === NAMES_VERSION && ['spool:opened', 'Ansicht Anna:view', 'invoice:invoice:invoice'].every((w) => english.words.includes(w));
ok(englishOk && english.spoolDefault === 'new', `Update: englische Werte und DEFAULT, aktuelle NAMES_VERSION (${english.words.join(", ")})`);
ok(fs.readdirSync(path.join(data, 'backups')).some((f) => /^before-update-.*\.db$/.test(f)), 'die neue Fassung hat den Stand vor dem Update gesichert');
fs.cpSync(data, `${data}-englisch`, { recursive: true });

// 3. the way back
const planned = tool(TOOL, data, ['--check']);
ok(planned.code === 3, `Datenstand zurückspielen ist nicht nötig, die vorige Fassung kennt die Tabellen (Rückgabe ${planned.code})`);
const check = tool(TOOL, data, ['--values-back', '--check']);
ok(check.code === 0 && /zurücksetzen nötig/.test(check.text), `--values-back --check meldet: nötig (${check.text.trim()})`);
const back = tool(TOOL, data, ['--values-back']);
ok(back.code === 0 && /zurückgesetzt/.test(back.text), `--values-back (${back.text.trim().split('\n').pop()})`);
const after = look(dbFile);
/**
 * JSON text of a value, to compare two lists of words.
 * @param {unknown} x value
 * @returns {string}
 */
function asJson(x) { return JSON.stringify(x); }
ok(asJson(after.words) === asJson(german.words), `die alte Fassung findet ihre deutschen Werte wieder (${asJson(after.words)} gegen ${asJson(german.words)})`);
ok(after.version === 1 && after.spoolDefault === 'neu', 'user_version 1, DEFAULT wieder deutsch');
ok(fs.readdirSync(path.join(data, 'backups')).some((f) => /^vorher-rueckweg-.*\.db$/.test(f)), 'der Stand von vor dem Rückweg liegt als vorher-rueckweg-….db');

// 4. the previous app on it
const o2 = await startServer({ data, keepData: true, dir: oldApp, env });
ok(o2.isReady, `alte Fassung startet auf dem zurückgesetzten Stand (${o2.log().trim().split('\n').pop()})`);
await o2.stop();
const old = look(dbFile);
ok(asJson(old.words) === asJson(german.words) && old.version === 1, `alte Fassung lässt Werte und Version, wie sie sind (${asJson(old.words)} ${old.version})`);
ok(JSON.stringify(old.tables) === JSON.stringify(german.tables), `kein Tabellenrest (${old.tables.length} Tabellen wie vorher)`);

// 5. the second update moves the values again
const n2 = await startServer({ data, keepData: true, env });
ok(n2.isReady, 'neue Fassung startet zum zweiten Mal');
await n2.stop();
const again = look(dbFile);
const sameWords = JSON.stringify(again.words) === JSON.stringify(english.words);
ok(sameWords && again.version === NAMES_VERSION && again.spoolDefault === 'new',
  'erneutes Update: englische Werte, neueste 14');
const tables = ['spools', 'users', 'hotends'];
ok(tables.every((t) => again.rows[t] === english.rows[t]), `keine Zeile verloren (${tables.map((t) => `${t} ${english.rows[t]} → ${again.rows[t]}`).join(', ')})`);

// counter-check: the tool before the fix leaves the English words
const bad = `${data}-englisch`;
const base = baseTool();
if (!base) skip(`Commit ${BASE} fehlt: Gegenprobe mit dem alten Werkzeug übersprungen`);
else {
  const res = spawnSync(process.execPath, [...NODE, base, '--data', bad, '--vorige', oldApp, '--auto', '--no-warning'], { timeout: 300000, encoding: 'utf8' });
  ok(/kein Zurückspielen nötig/.test(res.stdout), 'Gegenprobe: das alte Werkzeug meldet „kein Zurückspielen nötig“');
  ok(look(path.join(bad, 'layerholm.db')).words.includes('spool:opened'), 'Gegenprobe: die englischen Werte bleiben stehen (die alte Fassung läse sie nicht)');
  const o3 = await startServer({ data: bad, keepData: true, dir: oldApp, env });
  await o3.stop();
  const broken = look(path.join(bad, 'layerholm.db'));
  ok(broken.version === 1 && broken.words.includes('Ansicht Anna:view'), 'Gegenprobe: die alte Fassung setzt user_version auf 1 und sieht Rolle „view“ (Befund)');
}
for (const d of [data, `${data}-gegen`, `${data}-englisch`]) fs.rmSync(d, { recursive: true, force: true });
