// The backup step of the setup wizard is complete on a phone of 375 x 667: nothing to scroll, both fields and both buttons in view.
import './offline.mjs';
import { ok } from './helpers.mjs';
import { ownerServer, requireEdge, edgeSession, screenSize, APP_STARTED } from './edge-page.mjs';

requireEdge();
const { S, call } = await ownerServer({ noPrinter: true });

await edgeSession('edge-wizard-backup-', S, call, async (page, edge) => {
  await screenSize(edge, 375, 667);
  await page.open('#stock', APP_STARTED);
  await page.inPage(`(sessionStorage.setItem('setupWizard', '1'), sessionStorage.setItem('setupWizardAt', JSON.stringify({ step: 4 })), true)`);
  await page.open('#stock', `${APP_STARTED} && !!document.querySelector('#modal[open] input[name="pw2"]')`);
  await page.settled();
  const over = await page.inPage("(() => { const b = document.querySelector('#modal .m-body'); return b.scrollHeight - b.clientHeight; })()");
  ok(over <= 1, `the backup step needs no scrolling (${over} px too high)`);
  const shown = await page.inPage(`[...document.querySelectorAll('#modal input[type=password], #modal .m-foot button')]
    .every((e) => { const r = e.getBoundingClientRect(); return r.height > 0 && r.bottom <= innerHeight && r.top >= 0; })`);
  ok(shown, 'fields and buttons are on the screen');
});
