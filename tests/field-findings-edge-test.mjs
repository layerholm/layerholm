// Field test findings (L13) in Edge (headless, DevTools protocol, 127.0.0.1 only):
//  - "Undo" in the toast is readable in the dark, the search in the feature list stays when a switch is flipped,
//  - a weight of 50 g ticks "Probe"; the question about a lid comes only where lids are used and can be switched off,
//  - on the phone the capture page points to "by hand", and the icon buttons carry a word.
// With FIELD_SHOTS=<folder> the test also writes pictures (375 and 1280 px, light and dark). Without Edge it reports SKIPPED.
// The jumps into the settings are checked in tests/field-jumps-*-edge-test.mjs.
// Run: node tests/field-findings-edge-test.mjs
import { APP_STARTED } from './edge-page.mjs';
import { waitUntil, ok, skip } from './helpers.mjs';
import { EDGE, edgeStop, edgeOpen, edgeShot, wait } from './edge-cdp.mjs';
import { fieldBegin } from './field-jumps.mjs';

if (!EDGE) { skip('Edge nicht gefunden (EDGE_PATH setzen)'); process.exit(0); }

const SHOTS = process.env.FIELD_SHOTS || '';
const SETTLE_MS = 2500; // late content (lists "Loading …") has arrived
const { s, call, edge, start } = await fieldBegin();
const spool = (await call('POST', 'spools', { manufacturer: 'Bambu', material: 'PLA', color: 'Rot', weight_g: 1000 })).body.id;
await call('POST', 'shopping', { kind: 'filament', manufacturer: 'Bambu', material: 'PLA', color: 'Rot', qty: 1 });
/** Run JavaScript in the page. @param {string} code @returns {Promise<any>} */
const inPage = (code) => edge['evalInPage'](code);
/** Screen size and colour scheme. @param {number} width @param {boolean} [dark] @returns {Promise<void>} */
async function screen(width, dark = false) {
  await edge.dispatch('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-color-scheme', value: dark ? 'dark' : 'light' }] });
  await edge.dispatch('Emulation.setDeviceMetricsOverride', { width, height: 800, deviceScaleFactor: 1, mobile: width < 700 });
}
/** Open a page of the app. @param {string} hash @param {string} ready @returns {Promise<boolean>} */
const open = (hash, ready) => edgeOpen(edge, `${s.H}/${hash}`, ready);

// ---------- undo in the dark ----------
await screen(375, true);
await open('#stock', "document.querySelector('.tabbar')");
const UNDO_COLOURS = `(() => { toastWithButton('Als verbraucht markiert', 'Rückgängig', function () {});
  const b = document.querySelector('.toast-undo'); return b ? [getComputedStyle(b).color, getComputedStyle(b.closest('.toast')).color] : null; })()`;
const colours = await inPage(UNDO_COLOURS);
ok(colours ? colours[0] === colours[1] : false, `L13-12: „Rückgängig“ hat die Schriftfarbe der Meldung (${colours})`);
await edgeShot(edge, SHOTS, 'undo-375-dark');
// ---------- search in the feature list ----------
await screen(1280);
await open('#settings?g=features', "document.querySelector('#feat-q')");
await wait(SETTLE_MS);
/** Keys of the rows the search leaves visible. */
const visible = "[...document.querySelectorAll('[data-frow]')].filter((r) => !r.hidden).map((r) => r.dataset.frow).join()";
await inPage(`(() => { const q = document.querySelector('#feat-q'); q.value = 'kalend'; q.dispatchEvent(new Event('input', { bubbles: true })); })()`);
const found = await inPage(visible);
await inPage("document.querySelector('[data-feat=\"calendar\"]').click()");
await waitUntil(async () => (await call('GET', 'settings')).body.ui?.features?.calendar === false, 15000, 200);
await wait(SETTLE_MS);
ok(await inPage("document.querySelector('#feat-q')?.value") === 'kalend' && await inPage(visible) === found && found.split(',').length < 30,
  'L13-18: die Suche bleibt nach dem Umschalten stehen');
// ---------- 50 g is a sample ----------
await open('#stock', `${APP_STARTED} && typeof formEditRecord === 'function'`);
await inPage("formEditRecord('spools', { manufacturer: '', material: '' }, () => {})");
await waitUntil(() => inPage("!!document.querySelector('[data-wset=\"50\"]')"), 15000, 200);
/** Is "Probe" ticked? @returns {Promise<boolean>} */
const sample = () => inPage("document.querySelector('[name=\"is_sample\"]').checked");
await inPage("document.querySelector('[data-wset=\"50\"]').click()");
ok(await sample(), 'Knopf „50 g“ setzt „Probe“');
await inPage("document.querySelector('[data-wset=\"1000\"]').click()");
ok(!(await sample()), 'Knopf „1 kg“ nimmt „Probe“ wieder weg');
// ---------- remainder window: the same rule as the scale ----------
/** Type a remainder for the red roll and save. @param {number} rest @returns {Promise<string>} its status afterwards */
async function remainderOf(rest) {
  await open('#stock', "typeof remainingEdit === 'function' && state.spools.length");
  await inPage(`remainingEdit(state.spools.find((x) => x.id === ${spool}), () => {})`);
  await waitUntil(() => inPage("!!document.querySelector('#modal [name=\"rest\"]')"), 15000, 200);
  await inPage(`document.querySelector('#modal [name="rest"]').value = '${rest}'; document.querySelector('#modal button[type="submit"]').click()`);
  /** The stored roll. @returns {Promise<any>} */
  const row = async () => (await call('GET', 'spools')).body.find((x) => x.id === spool);
  await waitUntil(async () => (await row()).remaining_g === rest, 15000, 200);
  return (await row()).status;
}
ok(await remainderOf(970) === 'new', 'Restgewicht 970 von 1000 g: die Rolle bleibt neu');
ok(await remainderOf(900) === 'opened', 'Restgewicht 900 von 1000 g: angebrochen');
// ---------- lid question ----------
await open('#stock', "typeof spoolOfferCap === 'function' && state.spools.length");
/** Is the lid question open? @returns {Promise<boolean>} */
const modal = () => inPage("!!document.querySelector('#modal') && /Deckel aufstecken/.test(document.querySelector('#modal').textContent)");
ok(await inPage(`spoolOfferCap(state.spools.find((x) => x.id === ${spool})).then((x) => x)`) === false && !(await modal()), 'L13-13: ohne Deckel keine Frage');
const blue = (await call('POST', 'spools', { manufacturer: 'Bambu', material: 'PETG', color: 'Blau', weight_g: 1000 })).body.id;
await call('POST', 'caps/1/assign', { spool_id: blue });
ok((await call('GET', 'caps/info')).body.used === 1, 'ein Deckel ist zugeordnet');
await inPage(`spoolOfferCap(state.spools.find((x) => x.id === ${spool}))`);
ok(await waitUntil(modal, 10000, 200), 'L13-13: mit benutzten Deckeln kommt die Frage');
ok(await inPage("/gedruckter Stöpsel/.test(document.querySelector('#modal').textContent)"), 'L13-13: erklärt, was ein Deckel ist');
await screen(375);
await edgeShot(edge, SHOTS, 'lid-375-light');
await inPage("document.querySelector('#oc-never').click()");
ok(await inPage(`spoolOfferCap(state.spools.find((x) => x.id === ${spool}))`) === false, 'L13-13: „Nicht mehr fragen“ wirkt');
// ---------- phone: capture and icon buttons ----------
for (const dark of [false, true]) {
  await screen(375, dark);
  await open('#printer?t=record', "document.querySelector('#pf-manual')");
  await wait(SETTLE_MS);
  const text = await inPage('document.querySelector(\'.view\').textContent');
  ok(/Von Hand eintragen/.test(text) && !/geslicte Platte/.test(text), 'Druck erfassen am Handy: Hinweis „von Hand“ statt Freigabe');
  await edgeShot(edge, SHOTS, `capture-375-${dark ? 'dark' : 'light'}`);
  for (const [hash, name] of [['#purchase', 'shopping'], ['#stock', 'stock']]) {
    await open(hash, "document.querySelector('.ic-cap, .group-head')");
    await inPage("document.querySelector('.ic-cap') || document.querySelector('.group-head').click()");
    await waitUntil(() => inPage("!!document.querySelector('.ic-cap')"), 10000, 200);
    await wait(SETTLE_MS);
    ok(await inPage("document.querySelectorAll('.view .ic-cap').length > 0"
      + " && [...document.querySelectorAll('.view .icon-btn:has(.ic-cap)')].every((b) => "
      + "b.scrollWidth <= b.clientWidth + 1 && b.getBoundingClientRect().height >= 44)"),
      `Beschriftete Knöpfe passen (${name}, ${dark ? 'dark' : 'light'})`);
    ok(await inPage('document.documentElement.scrollWidth <= 375'), `kein Überlauf (${name})`);
    await edgeShot(edge, SHOTS, `${name}-375-${dark ? 'dark' : 'light'}`);
  }
}
await screen(1280);
await open('#purchase', "document.querySelector('.ic-cap')");
await edgeShot(edge, SHOTS, 'shopping-1280-light');
await open('#more', "document.querySelector('.menu-tile')");
await edgeShot(edge, SHOTS, 'more-1280-light');
edge['closeEdge']();
await edgeStop(start);
await s.stop();
