// "View only" gets no text about buttons it does not see (inspection run 17): the explanation of „Annehmen“ and
// „Als Projekt annehmen“ stands once above the cards and only where a card offers both.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';

const SOURCE = fs.readFileSync(new URL('../../layerholm/public/print-wishes.js', import.meta.url), 'utf8');

/** @returns {string} the explanation above these open requests as the role sees it */
function helpFor(userRole, open = [{ status: 'new' }]) {
  const context = vm.createContext({ WISH_OPEN: ['new'], feat: () => true, viewerOnly: () => userRole === 'view', open });
  const viewer = SOURCE.match(/^const wishViewer = .*$/m)?.[0], draw = SOURCE.match(/^function wishAcceptHelpHtml[\s\S]*?^}$/m)?.[0];
  return vm.runInContext(`${viewer}\n${draw}\nwishAcceptHelpHtml(open)`, context);
}

test('the explanation of the accept buttons is left out for "view only" and stays for the workshop', () => {
  assert.doesNotMatch(helpFor('view'), /Annehmen/);
  assert.match(helpFor('workshop'), /Annehmen<\/b> setzt den Wunsch in die Warteschlange, noch ohne Druckdatei/);
  assert.doesNotMatch(helpFor('workshop'), /Merkposten/);
});

test('no explanation where no card offers both buttons', () => {
  assert.equal(helpFor('workshop', [{ status: 'accepted' }]), '');
  assert.equal(helpFor('workshop', [{ status: 'new', project_id: 3 }]), '');
});
