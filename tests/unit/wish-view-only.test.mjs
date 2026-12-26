// "View only" gets no text about buttons it does not see (inspection run 17): the explanation of „Annehmen“ and
// „Als Projekt annehmen“ belongs to the buttons.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';

const SOURCE = fs.readFileSync(new URL('../../layerholm/public/print-wishes.js', import.meta.url), 'utf8');

/** @returns {string} the card part of a new wish as the role sees it */
function buttonsFor(userRole) {
  /** A part of the card that this test leaves empty. @returns {string} */
  const nothing = () => '';
  const context = vm.createContext({ WISH_OPEN: ['new'], ICON: { trash: '' }, feat: () => true, viewerOnly: () => userRole === 'view',
    wishLeftoverHtml: nothing, pickupHtml: nothing, wmButtonHtml: nothing, inviteWishButtonsHtml: nothing });
  const viewer = SOURCE.match(/^const wishViewer = .*$/m)?.[0], draw = SOURCE.match(/^function wishAdminButtonsHtml[\s\S]*?^}$/m)?.[0];
  return vm.runInContext(`${viewer}\n${draw}\nwishAdminButtonsHtml({ id: 1, status: 'new', seen: true })`, context);
}

test('the explanation of the accept buttons is left out for "view only" and stays for the workshop', () => {
  assert.doesNotMatch(buttonsFor('view'), /Merkposten/);
  assert.match(buttonsFor('workshop'), /Merkposten/);
});
