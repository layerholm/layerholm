// Invitation page on a phone: one short line about the password, every rule folded below it; the rules themselves are unchanged.
// Real gateway, headless Edge. Without Edge: skipped.
import { ok } from './helpers.mjs';
import { shotOf, waitInPage, screenSize } from './edge-page.mjs';
import { guestEdgeStart, PASSWORD } from './guest-edge-setup.mjs';
import { edgeStop, edgeOpen } from './edge-cdp.mjs';

const { s, token, begun, edge, inPage } = await guestEdgeStart('invrules', {});
const SHORT = "document.querySelector('.rules-short')?.textContent";
/** Type into the password field. @param {string} value */
const type = (value) => inPage(`(() => { const e = document.querySelector('#pw'); e.value = ${JSON.stringify(value)}; e.dispatchEvent(new Event('input')); })()`);

try {
  await screenSize(edge, 375, 812);
  ok(await edgeOpen(edge, `${s.G}/e/${token}`, `!!${SHORT}`), 'invitation page');
  ok(await inPage(SHORT) === 'Mindestens 12 Zeichen.', `before typing: what is needed (${await inPage(SHORT)})`);
  ok(await inPage("!document.querySelector('.rules').checkVisibility() && document.querySelectorAll('.rules li').length === 8"), 'all eight rules, folded');
  await shotOf(edge, 'invitation');
  await type('abc');
  ok(await waitInPage(edge, `${SHORT} === 'Noch offen: mindestens 12 Zeichen.'`), `too short: what is missing (${await inPage(SHORT)})`);
  await type(PASSWORD);
  ok(await waitInPage(edge, `${SHORT} === '✓ Das Passwort passt.'`), 'good password: says so');
  await inPage("document.querySelector('.rules').closest('details').querySelector('summary').click()");
  ok(await inPage("document.querySelector('.rules').checkVisibility() && document.querySelectorAll('.rules li.ok').length === 8"), 'opened: every rule with its mark');
} finally {
  edge.closeEdge();
  await edgeStop(begun.start);
  await s.stop?.();
}
