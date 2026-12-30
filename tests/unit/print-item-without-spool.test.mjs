// A print taken over from a CSV file has no spool: its window must not claim the spool was deleted.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import { source, cut } from './browser-source.mjs';

/** The select of one position with no spool in the list. @param {number|null} spoolId @returns {string} */
function select(spoolId) {
  const context = vm.createContext({ esc: String, printsPrintDetailSpoolOptions: () => '' });
  vm.runInContext(cut(source('prints.js'), 'function printsItemSpoolSelectHtml'), context);
  return context.printsItemSpoolSelectHtml({ id: 1, spool_id: spoolId, label: 'PLA Schwarz' }, []);
}

test('no spool number: "keine Rolle"; a number that is gone: "gelöschte Rolle"', () => {
  assert.match(select(null), />keine Rolle: PLA Schwarz</);
  assert.match(select(7), />gelöschte Rolle: PLA Schwarz</);
});
