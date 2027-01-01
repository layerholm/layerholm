// Every link of the help opens what it names, or the app says which function is missing: defaults and all functions on.
// Without Edge: skipped. SHOW=1 lists every link with its result.
import { ok, skip, startServer, client, setFeatures } from './helpers.mjs';
import { EDGE, edgeBegin, edgeCookie, edgeStop, edgeOpen, wait } from './edge-cdp.mjs';

/** State of the page behind a help link: '' = good, otherwise what is wrong. */
const STATE = `((link) => {
  const [name, qs] = link.slice(1).split('?'), params = new URLSearchParams(qs || '');
  const view = document.getElementById('view');
  if (!ROUTES[name]) return 'no such page';
  if (name === 'help' && !params.get('t')) return 'leads back to the help';
  if (routeOff(name)) return view.textContent.includes('Funktion') ? '' : 'page is off and does not say so';
  if (name !== 'settings') {
    const tab = params.get('t');
    if (tab === 'queue' && !feat('queue')) return view.textContent.includes('Warteschlange ist ausgeschaltet') ? '' : 'queue is off and the page does not say so';
    return view.children.length && !view.textContent.includes('Fehler beim Laden') ? '' : 'empty page';
  }
  const target = jumpRead(params);
  if (!target) return '';
  const area = jumpArea(target);
  if (!area) return 'no such settings group';
  if (area.hidden) return area.dataset.need ? '' : 'settings group is hidden';
  if (!target.f) return '';
  const el = jumpFind(area, target.f);
  // a section a switched off function takes away: the page says so (jump-page.js)
  const why = view.querySelector('.jump-note')?.dataset.jumpReason;
  if (!el) return why && why !== 'unknown' ? '' : 'section is missing in the group';
  return (el.closest('label') || el).closest('[hidden]') ? 'section is hidden' : '';
})`;

/** Every link of the help: the "Zur Seite" button of a topic or question and the links inside its text. */
const LINKS = `(() => { const inside = (html) => [...String(html).matchAll(/href="(#[^"]+)"/g)].map((m) => m[1]);
  return [...new Set([...HELP_DATA.topics.flatMap((t) => [t.go, ...inside(t.html)]), ...HELP_DATA.faq.flatMap((f) => [f[4], ...inside(f[2])])].filter(Boolean))]; })()`;

// A link that needs a choice in the settings, not a function: the help has to name the choice
const CHOICES = { '#settings?g=notify&f=tg-group-box': 'Telegram als Dienst', '#settings?g=notify&f=tg-book-box': 'Telegram als Dienst' };

/** What the help offers for a link: the link itself, or the switch of the function it names as missing. @returns {Promise<string>} */
const offered = (edge, link) => edge.evalInPage(`(() => { const html = typeof helpGoHtml === 'function' ? helpGoHtml(${JSON.stringify(link)}) : '';
  return html.includes('ausgeschaltet') ? html.match(/href="([^"]+)"/)[1].replace(/&amp;/g, '&') : ${JSON.stringify(link)}; })()`);

/** Open one link from the help page and wait until it is good, at most 6 s. @returns {Promise<string>} */
async function follow(edge, link) {
  await edge.evalInPage(`location.hash = '#help'`);
  await wait(150); // the router has to leave #help first, else the same link does not fire hashchange again
  await edge.evalInPage(`location.hash = ${JSON.stringify(link)}`);
  let state = 'not loaded';
  for (let i = 0; i < 24 && state; i++) {
    await wait(250); // sections load later: ask again until the target is there
    state = await edge.evalInPage(`(() => { try { return ${STATE}(${JSON.stringify(link)}); } catch (e) { return String(e.message); } })()`);
  }
  return state;
}

/** Check all links with the features as they are now. @param {any} edge @param {string} base @param {string} label */
async function checkAll(edge, base, label) {
  await edgeOpen(edge, `${base}/#help`, "typeof HELP_DATA === 'object' && document.querySelector('#view .help-search')");
  const links = await edge.evalInPage(LINKS);
  ok(links.length > 40, `${label}: ${links.length} different links found`);
  const bad = [];
  for (const link of links) {
    let state = await follow(edge, await offered(edge, link));
    const choice = CHOICES[link];
    if (choice && state === 'section is hidden' && await edge.evalInPage(`HELP_DATA.faq.some((f) => f[2].includes('${choice}'))`)) state = '';
    if (process.env.SHOW) console.log(label, link, state || 'ok');
    if (state) bad.push(`${link}: ${state}`);
  }
  ok(!bad.length, `${label}: every help link leads to its target ${bad.join(' | ')}`);
}

if (!EDGE) { skip('help links: no Edge'); process.exit(0); }
const s = await startServer(), call = client(s.H);
await call('POST', 'auth/setup', { name: 'chef', password: 'help-links-1' });
const { edge, start } = await edgeBegin('edge-helplinks-');
try {
  for (const pair of String(call.jar.a).split('; ')) await edgeCookie(edge, pair, s.H);
  await checkAll(edge, s.H, 'defaults');
  await edgeOpen(edge, `${s.H}/#help`, "typeof FEAT_INFOS !== 'undefined'");
  const keys = await edge.evalInPage('FEAT_INFOS.map((f) => f.key)');
  await setFeatures(call, Object.fromEntries(keys.map((k) => [k, true])));
  await checkAll(edge, s.H, 'all on');
} finally {
  await edgeStop(start);
  await s.stop();
}
