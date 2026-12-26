// german-all: allow legacy names (this test uses old names as test data: aliases, old stored words and the way back)
// E2 remainder 3: names-rollback.js '--aside-loeschen' is now --drop-aside; the old name keeps working (hint, note in legacy-names.tsv).
// Counter-check: without '--aside-loeschen' in OLD_FLAGS the old switch is ignored and the tables stay (test 2 red).
// Run: node --test tests/unit/e2-flags-legacy.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { main } from '../../layerholm/lib/db/names-rollback.js';
import { ASIDE_SETTING } from '../../layerholm/lib/db/names-migration.js';
import { tempDir } from '../../tools/temp-run.mjs';

/** @returns {string} data folder with a database that holds one set-aside table and the note about it */
function dataWithAside() {
  const dir = tempDir('lh-e2f-');
  const db = new DatabaseSync(path.join(dir, 'layerholm.db'));
  db.exec('CREATE TABLE settings (key TEXT PRIMARY KEY, value TEXT); CREATE TABLE sorte_tags_aside_20261215 (id INTEGER)');
  db.prepare('INSERT INTO settings (key, value) VALUES (?, ?)').run(ASIDE_SETTING, JSON.stringify([{ from: 'sorte_tags', to: 'sorte_tags_aside_20261215', rows: 3 }]));
  db.close();
  return dir;
}

/** @param {string} dir data folder @returns {boolean} the set-aside table is still there */
function asideThere(dir) {
  const db = new DatabaseSync(path.join(dir, 'layerholm.db'), { readOnly: true });
  try { return !!db.prepare("SELECT 1 FROM sqlite_master WHERE name = 'sorte_tags_aside_20261215'").get(); } finally { db.close(); }
}

/** @param {string[]} args @returns {Promise<{ code: number, out: string }>} */
async function run(args) {
  const log = console.log; const lines = [];
  /** @param {string} l collects one output line */
  console.log = (l) => { lines.push(l); };
  try { const code = await main(args); return { code, out: lines.join('\n') }; } finally { console.log = log; }
}

test('--drop-aside löscht die beiseitegelegten Tabellen, ohne Hinweis und ohne Vermerk', async () => {
  const dir = dataWithAside();
  const r = await run(['--data', dir, '--drop-aside']);
  assert.equal(r.code, 0);
  assert.match(r.out, /1 beiseitegelegte Tabelle\(n\) gelöscht/);
  assert.equal(asideThere(dir), false);
  assert.doesNotMatch(r.out, /veraltet/);
  assert.equal(fs.existsSync(path.join(dir, 'legacy-names.tsv')), false);
});

test('--aside-loeschen gilt weiter: gleiche Wirkung, Hinweis „veraltet“ und Vermerk in legacy-names.tsv', async () => {
  const dir = dataWithAside();
  const r = await run(['--data', dir, '--aside-loeschen']);
  assert.equal(r.code, 0);
  assert.equal(asideThere(dir), false, 'der alte Schalter wirkt');
  assert.match(r.out, /--aside-loeschen ist veraltet, bitte --drop-aside verwenden/);
  assert.match(fs.readFileSync(path.join(dir, 'legacy-names.tsv'), 'utf8'), /\t--aside-loeschen\t--drop-aside\n/);
});
