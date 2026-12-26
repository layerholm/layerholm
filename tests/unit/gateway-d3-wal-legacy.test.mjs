// german-all: allow legacy names (old backup copies named 'vor-beispieldaten')
// Audit run 11, round 3, bk3-D: copies made before the example data (old name prefix) still show up in the cleanup list.
import { test } from 'node:test';
import assert from 'node:assert/strict';

test('bk3-D: alte „vor-beispieldaten“-Kopien erscheinen unter „Daten aufräumen › Sicherungen“ (Gegenprobe: eine fremde Datei nicht)', async () => {
  const { KINDS } = await import('../../layerholm/lib/core/cleanup.js');
  const fits = /** @type {any} */ (KINDS.find((a) => a.key === 'backups')).matches;
  assert.equal(fits('vor-beispieldaten-2026-11-23-101500.db'), true);
  assert.equal(fits('notizen.db'), false);
});
