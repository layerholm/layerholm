// german-all: allow legacy names (this test uses old names as test data: aliases, old stored words and the way back)
// Z: 'Mehr > Status > Alte Namen' counts the old names of every package block: the fields of the blocks in lib/http/field-aliases.tsv (B, D, F), the
// old gateway protocol (S), and what the start moved from old stored names to new ones (D tables and columns, J settings, K values).
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import { FIELD_ALIASES, fieldAliasBegin, fieldAliasBody, fieldAliasParse } from '../../layerholm/lib/http/field-aliases.js';
import { legacyUseReport } from '../../layerholm/lib/core/legacy-use.js';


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
test('every package block of the field table is there (B3, D2, D3)', () => {
  assert.deepEqual(BLOCKS, ['B3', 'D2', 'D3']);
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

test('K1: old stored fields read at run time are counted under read (German encryption fields); new fields count nothing', async () => {
  const { encryptionRead, encryptionStored } = await import('../../layerholm/lib/auth/backup-setting.js');
  const { packageKind } = await import('../../layerholm/lib/core/package-info.js');
  /** The read counters as name → count. @returns {Record<string, number>} */
  const read = () => Object.fromEntries(legacyUseReport().read.map((h) => [h.old, h.count]));
  assert.deepEqual(read(), {});
  encryptionRead(JSON.stringify(encryptionStored({ enabled: true, key: { x: 1 }, since: 't' })));
  assert.equal(packageKind({ kind: 'media' }), 'media');
  assert.deepEqual(read(), {}, 'new names and the echo count nothing');
  const oldText = '{"an":true,"schluessel":{"x":1},"seit":"t"}'; // the way the previous version stores it
  encryptionRead(oldText);
  encryptionRead('{"enabled":true,"key":{"x":1},"since":"t","an":false,"schluessel":{"x":1},"seit":"t"}');
  assert.deepEqual(read(), { 'Sicherungs-Verschlüsselung: Felder an, schluessel, seit': 2 });
});

test('K1: the status page lists what was read (Gegenprobe: without the field nothing appears)', async () => {
  // public/status.js is a browser script: take the one function out of its source and run it with the helper it needs
  const source = fs.readFileSync('layerholm/public/status.js', 'utf8');
  const fn = source.slice(source.indexOf('function statusLegacyReadHtml'), source.indexOf('/** @typedef {{ text: string, available'));
  const statusLegacyHtml = new Function('esc', `${fn}; return statusLegacyHtml;`)((/** @type {string} */ t) => String(t));
  const base = { since: new Date().toISOString(), api_paths: [], env: [] };
  assert.ok(!statusLegacyHtml(base).includes('Alte Wörter gelesen'));
  const html = statusLegacyHtml({ ...base, read: [{ old: 'Paketkopf: art', new: 'kind', count: 3 }] });
  assert.ok(html.includes('Alte Wörter gelesen (Adressen, Telegram-Tasten, gespeicherte Daten): Paketkopf: art (3×)'), html);
});
