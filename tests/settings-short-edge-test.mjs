// Settings in Edge (headless, DevTools protocol, 127.0.0.1 only): a group explains itself in at most two lines on a phone and without cut words,
// two columns on a wide screen, an opened group takes the whole width, and the search still finds a group by the words its explanation lost.
// 375, 768 and 1280 px, light and dark. EDGE_SHOTS=<folder> writes PNGs. Run: node tests/settings-short-edge-test.mjs
import { ok, setFeatures } from './helpers.mjs';
import { requireEdge, edgeSession, ownerServer, screenSize, APP_STARTED } from './edge-page.mjs';
import { eachScreen } from './edge-cdp.mjs';

requireEdge();
const { S, call } = await ownerServer();
await setFeatures(call, { invoicing: true, job_slip: true, scale: true, pv: true, library: true, homeassistant: true, spoolman: true, notify: true, email: true });
let page;

const READY = `${APP_STARTED} && !!document.querySelector('.set-grp')`;
/** Lines of every explanation, cut ones, how many groups stand in the first row under a heading, the widest page box. */
const LOOK = `(() => { const groups = [...document.querySelectorAll('#view > .set-grp:not([hidden])')];
  const lines = groups.map((g) => { const l = g.querySelector('.line2'); return { key: g.dataset.grp,
    n: Math.round(l.getBoundingClientRect().height / parseFloat(getComputedStyle(l).lineHeight)), cut: l.scrollWidth > l.clientWidth + 1 }; });
  return { groups: groups.length, long: lines.filter((l) => l.n > 2 || l.cut).map((l) => l.key + ' ' + l.n),
    columns: new Set(groups.map((g) => Math.round(g.getBoundingClientRect().left))).size,
    low: groups.filter((g) => g.querySelector('summary').getBoundingClientRect().height < 44).length }; })()`;
/** One old word per shortened group. */
const OLD_WORDS = { display: 'Emoji', others: 'verkaufe', stock: 'Strichcodes', purchase: 'Bestellmails', printer: 'Seriennummer', power: 'Tasmota',
  'scale-kit': 'Stückliste', costs: 'Fehldruck-Aufschlag', invoice: 'Kleinunternehmer', notify: 'Mailserver', homeassistant: 'Wartung',
  spoolman: 'Moonraker', ki: 'OpenAI', time: 'Tagesdatum', libset: 'übernehmen' };
/** In the page: types the word into the settings search. @param {string} word @returns {string} */
function search(word) {
  return `(() => { const q = document.querySelector('#set-search'); q.value = ${JSON.stringify(word)};
    q.dispatchEvent(new Event('input', { bubbles: true })); return true; })()`;
}

/** One screen: short lines, the columns, an opened group. @param {{ tag: string, width: number }} screen */
async function onScreen({ tag, width }) {
  await page.open('#settings', READY);
  await page.settled();
  const look = await page.inPage(LOOK);
  ok(look.groups > 14 && !look.long.length && !look.low, `${tag}: Erklärungen höchstens zwei Zeilen, nichts abgeschnitten (${look.long})`);
  ok(look.columns === (width >= 1000 ? 2 : 1), `${tag}: ${width >= 1000 ? 'zwei Spalten' : 'eine Spalte'} (${look.columns})`);
  await page.check(tag, 'Einstellungen', width);
  await page.shot(`einstellungen-${tag.replace(/ /g, '-')}`);
  await page.inPage(`document.querySelector('.set-grp[data-grp="display"] > summary').click()`);
  const opened = await page.inPage(`(() => { const g = document.querySelector('.set-grp[data-grp="display"]'), v = document.querySelector('#view');
    const r = g.getBoundingClientRect(); return { open: g.open, share: r.width / v.getBoundingClientRect().width, top: r.top, high: innerHeight }; })()`);
  ok(opened.open && opened.share > 0.9 && opened.top >= 0 && opened.top < opened.high, `${tag}: offen über die ganze Breite und im Blick (${JSON.stringify(opened)})`);
  await page.shot(`einstellungen-auf-${tag.replace(/ /g, '-')}`);
  await page.inPage(`(document.querySelector('.set-grp[data-grp="display"] > summary').click(), true)`);
}

await edgeSession('edge-settings-short-', S, call, async (helpers, edge) => {
  page = helpers;
  await eachScreen(edge, onScreen);
  await screenSize(edge, 768, 1024);
  await onScreen({ tag: '768 px light', width: 768 });
  const lost = [];
  for (const [key, word] of Object.entries(OLD_WORDS)) {
    await page.inPage(search(word));
    if (!(await page.waitFor(`(() => { const g = document.querySelector('.set-grp[data-grp="${key}"]'); return !g || (!g.hidden && g.checkVisibility()); })()`, 3000))) {
      lost.push(`${key}: ${word}`);
    }
  }
  ok(!lost.length, `die Suche findet jede Gruppe über ihre alten Wörter (${lost})`);
});
