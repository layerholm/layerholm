// Look of the guest pages in headless Edge with a real gateway: the mark in the header is loaded, "Neuer Wunsch" takes the full width on a phone,
// "Konto löschen" has the danger color, the links in the privacy notice jump to their heading. With EDGE_SHOTS=<folder> a PNG per state.
import { ok } from './helpers.mjs';
import { waitInPage, shotOf, checkPage } from './edge-page.mjs';
import { guestEdgeStart, PASSWORD } from './guest-edge-setup.mjs';
import { edgeStop, edgeOpen, eachScreen, ERROR_CATCHER } from './edge-cdp.mjs';

const { s, token, begun, edge, inPage, button } = await guestEdgeStart('guestlook', {});
await edge.dispatch('Page.addScriptToEvaluateOnNewDocument', { source: ERROR_CATCHER });
const MARK = "(() => { const i = document.querySelector('.head-picture'); return i.complete && i.naturalWidth > 0 && i.getBoundingClientRect().width === 40; })()";

/** Redeem the invitation: the guest is signed in. */
async function join() {
  ok(await edgeOpen(edge, `${s.G}/e/${token}`, "!!document.querySelector('#pw2')"), 'invitation page');
  await inPage(`(() => { for (const id of ['pw', 'pw2']) { const f = document.getElementById(id); f.value = ${JSON.stringify(PASSWORD)};
    f.dispatchEvent(new Event('input', { bubbles: true })); } [...document.querySelectorAll('button')].find((b) => b.textContent === 'Konto anlegen').click(); return true; })()`);
  ok(await waitInPage(edge, `!!${button('Neuer Wunsch')}`), 'invitation redeemed, signed in');
}

/** Start page of the guest at one width. @param {{ tag: string, width: number }} at */
async function startPage(at) {
  ok(await edgeOpen(edge, `${s.G}/guest`, `!!${button('Neuer Wunsch')}`), `${at.tag}: start page`);
  ok(await waitInPage(edge, MARK), `${at.tag}: the mark is loaded`);
  const [own, card] = await inPage(`(() => { const b = ${button('Neuer Wunsch')}, c = b.parentElement, css = getComputedStyle(c);
    return [b.getBoundingClientRect().width, c.clientWidth - parseFloat(css.paddingLeft) - parseFloat(css.paddingRight)]; })()`);
  ok(at.width < 600 ? Math.abs(own - card) <= 1 : own < card / 2, `${at.tag}: width of „Neuer Wunsch“ (${own} of ${card})`);
  const danger = await inPage(`(() => { document.querySelectorAll('details').forEach((d) => { d.open = true; });
    const b = [...document.querySelectorAll('button')].find((x) => x.textContent === 'Konto löschen …'), probe = document.createElement('i');
    probe.style.color = 'var(--error)'; document.body.append(probe); const want = getComputedStyle(probe).color; probe.remove();
    return !!b && getComputedStyle(b).backgroundColor === want; })()`);
  ok(danger, `${at.tag}: „Konto löschen …“ in the danger color`);
  await checkPage(edge, at.tag, 'start', at.width);
  await shotOf(edge, `look-start-${at.tag.replace(/ /g, '')}`);
}

/** Privacy notice: every link brings its heading to the top part of the window. @param {{ tag: string, width: number }} at */
async function privacyPage(at) {
  ok(await edgeOpen(edge, `${s.G}/privacy`, "document.querySelectorAll('.privacy-jump a').length === 8"), `${at.tag}: privacy notice`);
  for (const k of [1, 4, 7]) {
    await inPage(`(document.querySelector('.privacy-jump a[href="#part-${k + 1}"]').click(), true)`);
    ok(await waitInPage(edge, `(() => { const r = document.querySelector('#part-${k + 1}').getBoundingClientRect(); return r.top >= 0 && r.bottom <= innerHeight; })()`),
      `${at.tag}: link ${k + 1} shows its heading`);
  }
  await checkPage(edge, at.tag, 'privacy', at.width);
  await inPage('(window.scrollTo(0, 0), true)');
  await shotOf(edge, `look-privacy-${at.tag.replace(/ /g, '')}`);
}

try {
  await join();
  await eachScreen(edge, async (at) => { await startPage(at); await privacyPage(at); });
} catch (e) {
  ok(false, `guest look: ${e.message}`);
} finally {
  await edgeStop(begun.start);
  await s.stop();
}
