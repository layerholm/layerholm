// german-all: allow legacy names (this test uses old names as test data: aliases, old stored words and the way back)
// Z: 'Mehr > Status > Alte Namen' counts the old names of every package block: the fields of the blocks in lib/http/field-aliases.tsv (B, D, F), the
// old gateway protocol (S), and what the start moved from old stored names to new ones (D tables and columns, J settings, K values).
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { startServer, client, waitUntil } from '../helpers.mjs';
import { tempDir } from '../../tools/temp-run.mjs';
import { FIELD_ALIASES, fieldAliasBegin, fieldAliasBody, fieldAliasParse } from '../../layerholm/lib/http/field-aliases.js';
import { legacyStoredNote, legacyUseReport } from '../../layerholm/lib/core/legacy-use.js';
/** What is noted right after loading, before any test has run. */
const STORED_AT_LOAD = legacyUseReport().stored;
import { protocolReport, startGuestGateway } from '../../layerholm/lib/gateway/gateway-start.js';
import { namesMigrate } from '../../layerholm/lib/db/names-migration.js';

const TSV = fs.readFileSync('layerholm/lib/http/field-aliases.tsv', 'utf8');
/** The packages that have a block (`# B4 (…)`, `# F3: …`) in the table. */
const BLOCKS = [...new Set([...TSV.matchAll(/^# ([A-Z]\d)[ :(]/gm)].map((m) => m[1]))].sort();

/**
 * Total of the counted uses of old paths, fields and settings.
 * @returns {number}
 */
function total() {
  return legacyUseReport().api_paths.reduce((n, h) => n + h.count, 0);
}

/**
 * Send one old field through the real table the way the server does (after login and rights).
 * @param {import('../../layerholm/lib/http/field-aliases.js').FieldRule} rule rule of the table
 * @returns {void}
 */
function useOld(rule) {
  const parts = [...rule.segs.map((s) => (s === '*' ? '1' : s)), ...(rule.rest ? ['x'] : [])];
  const req = { url: `/api/${parts.join('/')}` };
  const url = new URL(`http://x${req.url}${rule.query ? `?${rule.old}=1` : ''}`);
  fieldAliasBegin(req, rule.method || 'POST', parts, url);
  if (rule.body) fieldAliasBody(req, { [rule.old]: 'x' });
}

// source guard: contract on the shipped alias table: exactly the known package blocks are in it
test('every package block of the field table is there (B1 to B5, D2, D3, F3, P6)', () => {
  assert.deepEqual(BLOCKS, ['B1', 'B2', 'B3', 'B4', 'B5', 'D2', 'D3', 'F3', 'P6']);
});

// source guard: contract on the shipped alias table: no package block is an empty heading
test('every old field of every block is counted as soon as a signed-in request sends it (Gegenprobe: a rule that does not count leaves the total as it is)', () => {
  /** @type {Map<string, string[]>} lines of the table by block */
  const byBlock = new Map();
  let block = '';
  for (const line of TSV.split(/\r?\n/)) {
    const head = /^# ([A-Z]\d)[ :(]/.exec(line);
    if (head) block = head[1];
    else if (line.trim() && !line.startsWith('#')) byBlock.set(block, [...(byBlock.get(block) || []), line]);
  }
  assert.deepEqual([...byBlock.keys()].sort(), BLOCKS, 'every block has rules');
  let rules = 0;
  for (const [name, lines] of byBlock) {
    for (const rule of fieldAliasParse(lines.join('\n'))) {
      const before = total();
      useOld(rule);
      assert.ok(total() > before, `${name}: ${rule.route} ${rule.old} is not counted`);
      rules++;
    }
  }
  assert.equal(rules, FIELD_ALIASES.length, 'the blocks hold the whole table');
});

test('S: a switch to protocol 9 (older gateway) is counted under Alte Namen, protocol 10 is not', () => {
  const lines = [];
  const key = 'Gast-Pforte: Protokoll 9 (deutsche Namen)';
  /**
   * Count of the protocol 9 note.
   * @returns {number}
   */
  function count() {
    return legacyUseReport().api_paths.find((h) => h.old === key)?.count ?? 0;
  }
  protocolReport(10, 'Die Pforte spricht Protokoll 10', (_level, text) => lines.push(text));
  assert.equal(count(), 0);
  protocolReport(9, 'Die Pforte kennt Protokoll 10 nicht', (_level, text) => lines.push(text));
  assert.equal(count(), 1);
  assert.equal(lines.length, 2, 'the message to the log stays');
});

test('D, J, K: what the start moved from old stored names is listed under stored; nothing renamed, nothing listed', () => {
  assert.deepEqual(STORED_AT_LOAD, [], 'nothing noted before the first start step');
  const before = legacyUseReport().stored;
  legacyStoredNote({ settings: 0, tables: 0, columns: 0, values: 0 });
  assert.deepEqual(legacyUseReport().stored, before, 'zero counts are not noted');
  legacyStoredNote({ settings: 5, tables: 2, columns: 31, values: 7 });
  const stored = Object.fromEntries(legacyUseReport().stored.map((h) => [h.old, h.count]));
  assert.deepEqual(stored, { 'Tabellen der Datenbank': 2, 'Spalten der Datenbank': 31, 'Einstellungen': 5, 'gespeicherte Werte': 7 });
});

test('the report of namesMigrate feeds legacyStoredNote: an old database carries its renames to the page (Gegenprobe: a current database adds nothing)', async () => {
  const db = new DatabaseSync(':memory:');
  db.exec('CREATE TABLE settings (key TEXT PRIMARY KEY, value TEXT)');
  db.exec("INSERT INTO settings VALUES ('geraet_kennung', '\"abc\"')");
  const done = namesMigrate(/** @type {any} */ (db));
  assert.ok(done.settings >= 1, JSON.stringify(done));
  legacyStoredNote(done);
  assert.ok(legacyUseReport().stored.some((h) => h.old === 'Einstellungen' && h.count >= 1));
  const again = namesMigrate(/** @type {any} */ (db));
  assert.deepEqual([again.settings, again.tables, again.columns, again.values], [0, 0, 0, 0], 'the second start renames nothing');
});

test('after a start on a database with an old name, the status page lists what was moved', async () => {
  const first = await startServer({ keepData: true });
  const who = client(first.H);
  await who('POST', 'auth/setup', { name: 'chef', password: 'a long test password 1' }, 'chef');
  await first.stop();
  const db = new DatabaseSync(path.join(first.data, 'layerholm.db'));
  db.exec("INSERT INTO settings (key, value) VALUES ('geraet_kennung', '\"abc\"')");
  db.close();
  const second = await startServer({ data: first.data });
  try {
    const call = client(second.H);
    await call('POST', 'auth/login', { name: 'chef', password: 'a long test password 1' }, 'chef');
    const stored = (await call('GET', 'status', undefined, 'chef')).body.legacy_use.stored;
    assert.ok(stored.some((h) => h.old === 'Einstellungen' && h.count >= 1), JSON.stringify(stored));
  } finally { await second.stop(); }
});

test('a connection to a gateway that only knows the old paths is counted through protocolReport', async () => {
  const old = http.createServer((req, res) => { res.writeHead(404, { 'Content-Type': 'application/json' }); res.end('{}'); });
  await new Promise((done) => old.listen(0, '127.0.0.1', () => done(null)));
  const dir = tempDir('lh-protocol-');
  fs.writeFileSync(path.join(dir, 'key.json'), JSON.stringify({ key: 'ab'.repeat(32) }));
  const env = { GATEWAY_URL: `http://127.0.0.1:${/** @type {any} */ (old.address()).port}`, GATEWAY_KEY_FILE: path.join(dir, 'key.json') };
  const key = 'Gast-Pforte: Protokoll 9 (deutsche Namen)';
  /** Count of the note. @returns {number} */
  const count = () => legacyUseReport().api_paths.find((h) => h.old === key)?.count ?? 0;
  const before = count();
  /** The log lines do not matter here. @returns {void} */
  const quiet = () => {};
  const gateway = startGuestGateway({ env, dataDir: dir, featOn: () => true, intervalMs: 50, log: quiet });
  try { assert.ok(await waitUntil(() => count() > before, 10000), 'the switch to protocol 9 is counted'); } finally {
    gateway?.stop(); old.closeAllConnections(); old.close();
  }
});

test('K1: old stored fields read at run time are counted under read (German encryption fields, package head art); new fields count nothing', async () => {
  const { encryptionRead, encryptionNewForm, encryptionStored } = await import('../../layerholm/lib/auth/backup-setting.js');
  const { packageKind } = await import('../../layerholm/lib/core/package-info.js');
  /** The read counters as name → count. @returns {Record<string, number>} */
  const read = () => Object.fromEntries(legacyUseReport().read.map((h) => [h.old, h.count]));
  assert.deepEqual(read(), {});
  encryptionRead(JSON.stringify(encryptionStored({ enabled: true, key: { x: 1 }, since: 't' })));
  assert.equal(packageKind({ kind: 'media' }), 'media');
  assert.equal(packageKind(JSON.parse('{"kind":"media","art":"medien"}')), 'media');
  assert.deepEqual(read(), {}, 'new names and the echo count nothing');
  const oldText = '{"an":true,"schluessel":{"x":1},"seit":"t"}'; // the way the previous version stores it
  encryptionNewForm(oldText);
  assert.deepEqual(read(), {}, 'the conversion of the start is reported as renamed values, not counted twice');
  encryptionRead(oldText);
  encryptionRead('{"enabled":true,"key":{"x":1},"since":"t","an":false,"schluessel":{"x":1},"seit":"t"}');
  assert.equal(packageKind(JSON.parse('{"art":"medien"}')), 'medien');
  assert.deepEqual(read(), { 'Sicherungs-Verschlüsselung: Felder an, schluessel, seit': 2, 'Paketkopf: art': 1 });
});

test('K1: the status page lists what was read (Gegenprobe: without the field nothing appears)', async () => {
  // public/status.js is a browser script: take the one function out of its source and run it with the helper it needs
  const source = fs.readFileSync('layerholm/public/status.js', 'utf8');
  const fn = source.slice(source.indexOf('function statusLegacyReadHtml'), source.indexOf('/** @typedef {{ text: string, available'));
  const statusLegacyHtml = new Function('esc', `${fn}; return statusLegacyHtml;`)((/** @type {string} */ t) => String(t));
  const base = { since: new Date().toISOString(), api_paths: [], env: [] };
  assert.ok(!statusLegacyHtml(base).includes('gespeicherten Daten gelesen'));
  const html = statusLegacyHtml({ ...base, read: [{ old: 'Paketkopf: art', new: 'kind', count: 3 }] });
  assert.ok(html.includes('Alte Felder in gespeicherten Daten gelesen: Paketkopf: art (3×)'), html);
});
