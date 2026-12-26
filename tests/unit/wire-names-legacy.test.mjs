// german-all: allow legacy names (the 13 German wire names of protocol 9 and their English inside names)
// Package wire: 13 names of the wire between app and gateway are English inside both programs; protocol 9 still carries the German word (translated at the border).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { KEY_TABLE, keysFromWire9, keysToWire9 } from '../../layerholm/shared/sync-names.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../layerholm');
/** German wire name → English inside. */
const NAMES = Object.fromEntries([['befehl_id', 'command_id'], ['bis_seq', 'until_seq'], ['quittiert', 'acknowledged'], 
  ['aelteste_offen', 'oldest_open'], ['fassung', 'edition'], ['rev_erwartet', 'expected_rev'], 
  ['nachr_gast_bis', 'guest_messages_until'], ['nachricht_id', 'message_row_id'], ['nachrichten_gast', 'guest_messages'], ['nachrichten_werkstatt_app', 'workshop_messages_app'], 
  ['pforte_protokoll', 'gateway_protocol'], ['pforte_version', 'gateway_version'], ['notfall', 'emergency']]);

/**
 * German names used as property of an object in code lines (`.name`, `name:`, `'name':`), without comments and the tables of the old German schema.
 * @param {string} text file content
 * @param {string[]} names German names
 * @returns {string[]}
 */
function usedAsProperty(text, names) {
  const code = text.split('\n').filter((l) => !/^\s*(\/\/|\/?\*)/.test(l)).join('\n');
  return names.filter((n) => new RegExp(`(\\.${n}\\b|[{,\\s]['"]?${n}['"]?\\s*:)`).test(code));
}

/**
 * Production files of the gateway and of the gateway link in the app that must not use the German names any more.
 * @returns {string[]}
 */
function files() {
  return ['gateway/lib', 'lib/gateway'].flatMap((d) => fs.readdirSync(path.join(ROOT, d)).filter((f) => f.endsWith('.js') && !/^(sync-names|db-names|db-legacy)\.js$/.test(f))
    .map((f) => path.join(ROOT, d, f)));
}

test('wire: the 13 names are English inside and German on protocol 9', () => {
  for (const [german, english] of Object.entries(NAMES)) {
    assert.equal(KEY_TABLE.toEnglish.get(german), english, `${german} is listed`);
    assert.deepEqual(keysToWire9({ [english]: 1 }), { [german]: 1 }, `${english} → ${german} on the wire`);
    assert.deepEqual(keysFromWire9({ [german]: 1 }), { [english]: 1 }, `${german} → ${english} inside`);
  }
});

test('wire: no German name of the 13 is a property in the gateway or in the gateway link of the app (counter-test: a planted line is found)', () => {
  const found = files().map((f) => [path.basename(f), usedAsProperty(fs.readFileSync(f, 'utf8'), Object.keys(NAMES))]).filter(([, list]) => list.length);
  assert.deepEqual(found, []);
  assert.deepEqual(usedAsProperty('const a = { befehl_id: 1 };\nreturn x.bis_seq;', Object.keys(NAMES)), ['befehl_id', 'bis_seq']);
});
