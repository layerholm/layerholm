// german-all: allow legacy names (the table of old and new folder and file names is the test subject)
// Audit run 12, m12-9: The rule "rename the old folder if the new one is missing" exists in several places (docker-entrypoint.sh, Inno Setup).
// The table old → new lives only in lib/core/data-names.js (OLD_FOLDERS, OLD_FILES, ENTRYPOINT_FOLDERS). This test compares
// the other versions with it. A rename in only one version turns red.
// Control check: change one pair in layerholm.iss → test "Inno-Setup" red.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { OLD_FOLDERS, OLD_FILES, ENTRYPOINT_FOLDERS } from '../../layerholm/lib/core/data-names.js';

/** Source text of a repository path. @param {string} p path from the root @returns {string} */
function source(p) { return fs.readFileSync(new URL(`../../${p}`, import.meta.url), 'utf8').replace(/\r\n/g, '\n'); }
const TABLE = { ...OLD_FOLDERS, ...OLD_FILES, ...ENTRYPOINT_FOLDERS };

/**
 * Pairs old/new as sorted text, for comparing.
 * @param {[string, string][]} pairs pairs
 * @returns {string[]}
 */
function lines(pairs) { return pairs.map(([a, b]) => `${a} -> ${b}`).sort(); }

// source guard: the copy of the folder table in the Inno Setup script must match data-names.js; Inno cannot run here
test('Inno-Setup: jede RenameFile-Zeile für Datenordner steht in der Tabelle', () => {
  const pairs = [...source('tools/windows/layerholm.iss').matchAll(/RenameFile\(D \+ '\\(\S+?)', D \+ '\\(\S+?)'\)/g)].map((m) => /** @type {[string, string]} */ ([m[1], m[2]]));
  assert.ok(pairs.length >= 1, 'keine RenameFile-Zeile gefunden');
  for (const [from, to] of pairs) assert.equal(TABLE[from], to, `layerholm.iss: ${from} → ${to} fehlt in der Tabelle`);
});

// source guard: the entrypoint's one rename must match the table and it must not rename other folders on its own
test('docker-entrypoint.sh: Pforten-Ordner wird nach ENTRYPOINT_FOLDERS umbenannt; sonst benennt er nichts um', () => {
  const text = source('layerholm/docker-entrypoint.sh');
  const [from, to] = Object.entries(ENTRYPOINT_FOLDERS)[0];
  // the old folder name comes from the table (kind dir), the script moves "$DATA_DIR/$old" to "$DATA_DIR/<new>"
  const lines = source('layerholm/legacy/aliases-p1.tsv').split(/\r?\n/);
  assert.ok(lines.some((l) => l === `dir\t${from}\t${to}` || l.startsWith(`dir\t${from}\t${to}\t`)), `kein dir-Eintrag ${from} → ${to}`);
  assert.match(text, new RegExp(`mv "\\$DATA_DIR/\\$old" "\\$DATA_DIR/${to}"`));
  assert.ok(!/mv "\$DATA_DIR\/(druckdateien|bibliothek|kaufbelege)/.test(text), 'der Entrypoint benennt nichts außer dem Pforten-Ordner selbst um');
});
