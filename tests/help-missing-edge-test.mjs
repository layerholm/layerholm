// A place that is not there: the page says why (function off, no printer, no right) and offers the way there. It never ends on a silent
// page and never back in the help. An app without printers and without demo data, at phone width.
import { ok, setFeatures } from './helpers.mjs';
import { freshEdgeApp } from './edge-app.mjs';
import { edgeSession, screenSize } from './edge-page.mjs';

const PASSWORD = 'missing-password-1234';
const NOTE = "document.querySelector('.jump-target')?.closest('[data-jump-reason]')";

/** address, account, the reason the page gives, words it says, and the way it offers (part of a link; '' = none) */
const CASES = [
  ['#settings?g=printer&f=printer-diag', 'chef', 'feature', ' ausgeschaltet', 'g=features'],
  ['#maintenance?f=m-add', 'chef', 'feature', ' ausgeschaltet', 'g=features'],
  ['#printer?t=live&f=b-emergency-stop', 'chef', 'feature', ' ausgeschaltet', 'g=features'],
  ['#printer?t=live&f=printer-note', 'view', 'role', 'Nur ansehen', ''],
  // only the empty printer record of an older installation counts as no printer
  ['#printer?t=live&f=printer-sticker', 'chef', 'printer', 'zuerst einen Drucker', 'f=prn-add'],
  ['#printer?t=live&f=printer-note', 'chef', 'printer', 'zuerst einen Drucker', 'f=prn-add'],
  ['#costs?f=add-exp', 'view', 'role', 'Nur ansehen', ''],
  ['#settings?g=printer&f=printer-find', 'view', 'admin', 'Admin', ''],
  ['#settings?g=account&f=usr-add', 'view', 'admin', 'Admin', ''],
  ['#log?f=lg-q', 'view', 'admin', 'Admin', ''],
];

const { app, call } = await freshEdgeApp({ noPrinter: true });
await setFeatures(call, { printer_memo: true, qr: true, printer: true, diagnostics: false, maintenance: false, emergency_stop: false, costs: true });
await call('POST', 'users', { name: 'viewer', password: PASSWORD, role: 'view' });
await call('POST', 'auth/login', { name: 'viewer', password: PASSWORD }, 'b');
const viewer = { jar: { a: call.jar.b } };

for (const [account, client] of [['chef', call], ['view', viewer]]) {
  // each account gets its own window; the server stays for the second one
  const server = { H: app.H, log: app.log, stop: account === 'view' ? app.stop : async () => {} };
  await edgeSession(`edge-missing-${account}-`, server, client, async (page, edge) => {
    await screenSize(edge, 375, 812);
    await page.open('#more', "typeof jumpGo === 'function' && !!document.querySelector('#view .card')");
    const none = await page.inPage(`jumpReason('printer-note', false)`);
    ok(account !== 'chef' || none[0] === 'printer' && none[1].includes('zuerst einen Drucker') && none[1].includes('f=prn-add'), `no printer: ${none[1]}`);
    for (const [address, , reason, words, way] of CASES.filter((c) => c[1] === account)) {
      await page.inPage(`location.hash = '#more'; true`);
      await page.waitFor("location.hash === '#more' && !document.querySelector('[data-jump-reason]')");
      await page.inPage(`jumpGo(${JSON.stringify(address)}); true`);
      const there = await page.waitFor(`!!${NOTE}`);
      const note = there ? await page.inPage(`(() => { const n = ${NOTE}; return { reason: n.dataset.jumpReason, text: n.textContent,
        links: [...n.querySelectorAll('a')].map((a) => a.getAttribute('href')), page: location.hash.slice(1).split('?')[0] }; })()`) : {};
      ok(note.reason === reason && String(note.text).includes(words), `${account} ${address}: says why (${note.reason}: ${String(note.text).trim().slice(0, 90)})`);
      ok(note.page === address.slice(1).split('?')[0], `${account} ${address}: stays on its page (${note.page})`);
      ok(!way || (note.links || []).some((href) => href.includes(way)), `${account} ${address}: offers the way (${(note.links || []).join(' ')})`);
    }
  });
}
