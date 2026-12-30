// The label of a spool in the stock: one the stocktaking did not find was not used up.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import { source as browserSource } from './browser-source.mjs';

test('a lost spool says „Fehlbestand“, also from an older version; found again or used up it does not', () => {
  const lines = browserSource('basics.js').split('\n').filter((l) => /^const (SPOOL_STATUS|pill|spoolLost|spoolPill) = /.test(l)).join('\n');
  const label = vm.runInNewContext(`const esc = String;\n${lines}\n(s) => spoolPill(s).replace(/<[^>]*>/g, '')`);
  const note = 'bei Inventur 29.12.2026 nicht gefunden';
  const seen = [{ status: 'empty' }, { status: 'empty', missing_at: '2026-12-29' }, { status: 'empty', notes: note }, { status: 'opened', notes: note }].map(label);
  assert.deepEqual(seen, ['Verbraucht', 'Fehlbestand', 'Fehlbestand', 'Angebrochen']);
});
