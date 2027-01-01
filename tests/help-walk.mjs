// Every answer and search target of the help, clicked once per account: the click must not end in the help, the place it names must be
// there, in view and marked. A note that says why it is not there is good only for a reason this account really has.
// Entry point: helpWalk(role, part, parts); the addresses are shared out over help-walk-*-edge-test.mjs, which run side by side.
import { ok, setFeatures, waitUntil } from './helpers.mjs';
import { freshEdgeApp } from './edge-app.mjs';
import { edgeSession } from './edge-page.mjs';
import { wait } from './edge-cdp.mjs';
import { FEATURES } from '../layerholm/lib/core/features.js';

const PASSWORD = 'walk-password-1234';
/** Reasons a note may give per account; „unknown“ is never one. */
const ALLOWED = { admin: [], workshop: ['admin'], view: ['admin', 'role'] };
/** Places the demo data cannot show: the note is the right answer there. */
const ALSO_ALLOWED = { '#printer?t=history&f=nograms': ['empty'], // every demo print has its grams
  '#settings?g=notify&f=tg-group-box': ['empty'], '#settings?g=notify&f=tg-book-box': ['empty'] }; // needs Telegram chosen as the service
const LAND_MS = 9000, STEP_MS = 100;

/** Every address the help offers to this account, made with the functions that draw the help. */
const ADDRESSES = `(() => { const index = helpBuildIndex(), box = document.createElement('div');
  const pages = index.pages.filter((p) => (!p.f || feat(p.f)) && !(p.go === '#scale-kit' && routeOff('scale-kit')));
  box.innerHTML = helpPageHitsHtml(pages) + index.faq.map((f) => helpFaqHtml(f)).join('') + index.topics.map((t) => helpTopicHtml(t)).join('')
    + (isAdmin() ? FEAT_INFOS.map(featAdjustHtml).join('') : '');
  const links = [...box.querySelectorAll('a[href^="#"]')].map((a) => a.getAttribute('href'));
  return [...new Set([...links, ...helpTargetList().map((t) => t.go)])].sort(); })()`;

/** What the page shows after the click: '' = as it should be, otherwise what is wrong. */
const LANDED = `((href, allowed) => {
  const [route] = location.hash.slice(1).split('?'), [wanted, query] = href.slice(1).split('?');
  if (!ROUTES[wanted]) return 'no such page';
  if (route === 'help') return 'still in the help';
  const el = document.querySelector('.jump-target');
  if (!el) return 'nothing is marked';
  const box = el.getBoundingClientRect(), header = el.closest('.topbar, dialog') ? 0 : document.querySelector('.topbar').getBoundingClientRect().bottom;
  if (!el.checkVisibility() || box.bottom <= header || box.top >= innerHeight - 40 || box.top < header - 6) return 'marked but out of view ' + Math.round(box.top);
  const note = el.closest('[data-jump-reason]')?.dataset.jumpReason;
  if (note) return allowed.includes(note) ? '' : 'note „' + note + '“: ' + el.textContent.trim().slice(0, 80);
  const place = new URLSearchParams(query || '').get('f');
  if (!place || place === 'page') return '';
  const names = '[data-jump="' + place + '"], #' + CSS.escape(place) + ', [name="' + place + '"]';
  return el.matches(names) || el.querySelector(names) ? '' : 'another element is marked than ' + place;
})`;

/** Click one address in the help, as a person does, and wait until the page is as it should be. @returns {Promise<string>} */
async function click(page, userRole, href) {
  await page.inPage(`document.querySelectorAll('dialog[open]').forEach((d) => d.close()); location.hash = '#help'; true`);
  await page.waitFor("!!document.querySelector('#help-out .help-faq')");
  await page.inPage(`(() => { document.querySelectorAll('.jump-target').forEach((e) => e.classList.remove('jump-target'));
    const a = document.createElement('a'); a.href = ${JSON.stringify(href)}; a.textContent = 'x'; document.querySelector('#help-out').append(a); a.click(); })()`);
  const allowed = JSON.stringify([...ALLOWED[userRole], ...ALSO_ALLOWED[href] || []]);
  const look = `(() => { try { return ${LANDED}(${JSON.stringify(href)}, ${allowed}); } catch (e) { return String(e.message); } })()`;
  // the mark goes away after a moment: what was wrong while it stood says more than that it is gone now
  let state = 'not looked', seen = '';
  await waitUntil(async () => {
    state = await page.inPage(look);
    if (state !== 'nothing is marked') seen = state;
    return !state;
  }, LAND_MS, STEP_MS);
  return state && (seen || state);
}

/** The app with demo data and all functions on, and a client signed in with this role. */
async function walkApp(userRole) {
  const S = await freshEdgeApp();
  await S.call('POST', 'demo/seed', { mixed: true });
  // the demo has no nozzle in a printer: with one, „Düse wechseln“ has its button to lead to
  const printer = (await S.call('GET', 'printer/list')).body[0].id;
  await S.call('POST', 'hotends', { name: 'Messing', size: 0.6, nozzle_type: 'Messing', status: 'installed', printer_id: printer });
  await setFeatures(S.call, Object.fromEntries(FEATURES.map((f) => [f.key, true])));
  if (userRole === 'admin') return { ...S, signedIn: S.call };
  await S.call('POST', 'users', { name: 'second', password: PASSWORD, role: userRole });
  await S.call('POST', 'auth/login', { name: 'second', password: PASSWORD }, 'b');
  return { ...S, signedIn: { jar: { a: S.call.jar.b } } };
}

/**
 * Click a share of all addresses at phone width.
 * @param {'admin'|'workshop'|'view'} userRole
 * @param {number} part 0-based share
 * @param {number} parts number of shares
 */
export async function helpWalk(userRole, part, parts) {
  const { app, signedIn } = await walkApp(userRole);
  await edgeSession(`edge-walk-${userRole}-`, app, signedIn, async (page, edge) => {
    await edge.dispatch('Emulation.setDeviceMetricsOverride', { width: 375, height: 812, deviceScaleFactor: 1, mobile: true });
    await page.open('#help', "!!document.querySelector('#help-out .help-faq')");
    const all = await page.inPage(ADDRESSES), mine = all.filter((_a, i) => i % parts === part), bad = [];
    ok(all.length > 100, `${userRole}: ${all.length} different addresses in the help`);
    for (const href of mine) {
      const state = await click(page, userRole, href);
      if (process.env.SHOW) console.log(userRole, href, state || 'ok');
      if (state) bad.push(`${href}: ${state}`);
      await wait(50);
    }
    for (const line of bad) console.log(`FEHLER ${userRole} ${line}`);
    ok(!bad.length, `${userRole} ${part + 1}/${parts}: ${mine.length} clicks, ${bad.length} of them miss their place`);
  });
}
