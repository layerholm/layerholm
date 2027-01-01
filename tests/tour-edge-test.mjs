// The guided tour (public/tour.js): through all steps at phone and PC width, the bubble beside the marked place and inside the window,
// ending at every step, keyboard, no change of data, the account „Nur ansehen“, functions switched off.
// EDGE_SHOTS=<folder> writes a picture of what is on the screen at every step.
import { ok, setFeatures } from './helpers.mjs';
import { freshEdgeApp } from './edge-app.mjs';
import { edgeCookie, settled } from './edge-cdp.mjs';
import { APP_STARTED, edgeSession, screenShot, screenSize } from './edge-page.mjs';

const PHONE = { width: 375, height: 740 }, DESK = { width: 1280, height: 800 };
const PASSWORD = 'tour-password-1234';
const ALL = ['Lager und neue Rolle', 'Drucker', 'Druck erfassen', 'Preis ausrechnen', 'Mehr und Suche', 'Hilfe und Käfer-Knopf', 'Jetzt bist du dran'];
/** The scroll to the place and the placing of the bubble are done after this. */
const STILL_MS = 1100;
/** Steps that must mark one certain control, not just the head of their page. */
const MARKED = new Map([['Druck erfassen', 'pf-manual'], ['Preis ausrechnen', 'pf-upload'], ['Lager', 'f-q'], ['Lager und neue Rolle', 'add-single']]);

const BOX = "document.querySelector('.tour-bubble')";
/** Title, count and place of the bubble against the marked element, the bar and the window. */
const LOOK = `(() => { const box = ${BOX}, mark = document.querySelector('.jump-target'), b = box.getBoundingClientRect(),
  m = mark && mark.getBoundingClientRect(), bar = document.querySelector('.tabbar').getBoundingClientRect(),
  free = (btn) => { const r = btn.getBoundingClientRect(); return document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2) === btn; };
  return { title: box.querySelector('#tour-title').textContent, count: box.querySelector('#tour-count').textContent,
    text: box.querySelector('#tour-text').innerText, inside: b.left >= 0 && b.top >= 0 && b.right <= innerWidth && b.bottom <= innerHeight,
    covers: !m || !(b.right <= m.left || b.left >= m.right || b.bottom <= m.top || b.top >= m.bottom),
    seen: !!m && m.width > 0 && m.top >= -1 && m.top < innerHeight - 40, onBar: bar.top > innerHeight / 2 && b.bottom > bar.top + 1,
    buttons: [...box.querySelectorAll('button:not([disabled])')].every(free), focus: document.activeElement.dataset.tour || '',
    motion: mark ? getComputedStyle(mark).animationName : '', id: mark ? mark.id || mark.querySelector('input')?.id || '' : '' }; })()`;

/** A real key press. */
const press =(edge, key, code) => edge.dispatch('Input.dispatchKeyEvent', { type: 'keyDown', key, code: key, windowsVirtualKeyCode: code,
  ...(key === 'Enter' && { text: '\r' }) }).then(() => edge.dispatch('Input.dispatchKeyEvent', { type: 'keyUp', key, code: key, windowsVirtualKeyCode: code }));

/** Wait until step number nr is on its page, and let the page come to rest. */
async function arrived(page, edge, nr) {
  const there = await page.waitFor(`${BOX}?.dataset.arrived === '${nr}'`);
  await page.inPage(`new Promise((r) => setTimeout(r, ${STILL_MS}))`);
  await settled(edge);
  return there;
}
/** Tap a button of the bubble. */
const tap = (page, act) => page.inPage(`${BOX}.querySelector('[data-tour="${act}"]').click(); true`);

/** Open the start page and start the tour from the help page. */
async function start(page, edge) {
  await page.open('#help', `${APP_STARTED} && !!document.querySelector('#tour-start')`);
  await page.inPage("localStorage.removeItem('tourOffer'); document.querySelector('#tour-start').click(); true");
  return arrived(page, edge, 1);
}

/** Every step: what the bubble says and where it stands. Returns the titles. */
async function walk(page, edge, tag) {
  ok(await start(page, edge), `${tag}: the tour starts at step 1`);
  const titles = [];
  for (let nr = 1; nr <= 8; nr++) {
    const at = await page.inPage(LOOK), where = `${tag} step ${nr} „${at.title}“`;
    titles.push(at.title);
    const count = Number(at.count.split(' von ')[1]);
    ok(at.count === `Schritt ${nr} von ${count}`, `${where}: counts (${at.count})`);
    ok(at.inside && !at.onBar, `${where}: the bubble is inside the window and above the bar`);
    ok(at.seen && !at.covers, `${where}: the marked place is in view and free of the bubble ${JSON.stringify(at)}`);
    ok(at.buttons, `${where}: every button of the bubble can be tapped`);
    ok(!MARKED.has(at.title) || at.id === MARKED.get(at.title), `${where}: marks the control of the step (${at.id})`);
    ok(at.focus === 'next' && at.motion === 'none', `${where}: keyboard on „Weiter“, the mark stands still (${at.focus}, ${at.motion})`);
    await page.check(tag, where, tag.startsWith('375') ? PHONE.width : DESK.width);
    await screenShot(edge, `${tag.replaceAll(' ', '-')}-step${nr}`);
    if (nr === count) break;
    await tap(page, 'next');
    ok(await arrived(page, edge, nr + 1), `${tag}: step ${nr + 1} arrives`);
  }
  return titles;
}

/** The last button closes, and nothing is left over. */
async function finish(page, tag) {
  ok(await page.inPage(`${BOX}.querySelector('[data-tour="next"]').textContent`) === 'Fertig', `${tag}: the last button says „Fertig“`);
  await tap(page, 'next');
  ok(await page.inPage(`!${BOX} && !document.querySelector('.jump-target') && !document.documentElement.dataset.touring`), `${tag}: nothing is left`);
  const back = await page.waitFor("location.hash === '#help'");
  ok(back, `${tag}: „Fertig“ leads back to where the tour started${back ? '' : `: ${await page.inPage('location.hash')}`}`);
}

/** Neither bubble nor mark is left. */
const GONE = `!${BOX} && !document.querySelector('.jump-target') && !document.documentElement.dataset.touring`;

/** Back, Enter and „Beenden“ at every step. */
async function buttons(page, edge) {
  await start(page, edge);
  ok(await page.inPage(`${BOX}.querySelector('[data-tour="back"]').disabled`), '„Zurück“ is off at step 1');
  await press(edge, 'Enter', 13);
  ok(await arrived(page, edge, 2), 'Enter on „Weiter“ goes on');
  await tap(page, 'back');
  ok(await arrived(page, edge, 1) && (await page.inPage(LOOK)).title === ALL[0], '„Zurück“ returns to step 1');
  await press(edge, 'Tab', 9);
  ok(await page.inPage("new Promise((r) => setTimeout(() => r(!!document.querySelector('.jump-target')), 3400))"), // longer than the 3 s of jumpMark
    'the mark stays as long as the step: longer than 3 seconds and after a key');
  for (let nr = 1; nr <= ALL.length; nr++) {
    await start(page, edge);
    for (let next = 2; next <= nr; next++) { await tap(page, 'next'); await page.waitFor(`${BOX}?.dataset.arrived === '${next}'`); }
    await tap(page, 'end');
    ok(await page.inPage(GONE), `„Beenden“ at step ${nr} takes everything away`);
    ok(await page.waitFor("location.hash === '#help'"), `„Beenden“ at step ${nr} leads back`);
  }
}

/** Esc, another page, a reload. */
async function leaving(page, edge) {
  await start(page, edge);
  await press(edge, 'Escape', 27);
  ok(await page.inPage(GONE), 'Esc ends the tour');
  ok(await page.waitFor("location.hash === '#help'"), 'Esc leads back');
  await page.open('#purchase', APP_STARTED);
  await page.inPage('tourStart(), true');
  await arrived(page, edge, 1);
  await tap(page, 'end');
  ok(await page.waitFor("location.hash === '#purchase'"), 'started on another page, the tour returns there');
  await start(page, edge);
  await page.inPage("document.querySelector('#add-single').click(); true");
  await press(edge, 'Escape', 27);
  ok(await page.waitFor("!document.querySelector('#modal[open]')") && await page.inPage(`!!${BOX}`), 'Esc in an open window closes the window only');
  await page.inPage("location.hash = '#trash'; true");
  ok(await page.waitFor(GONE), 'another page chosen by the person ends the tour');
  ok(await page.inPage("location.hash === '#trash'"), 'and the person stays there');
  await start(page, edge);
  await page.open('#stock', `${APP_STARTED} && !!document.querySelector('#add-single')`);
  ok(await page.inPage(GONE), 'after a reload there is no tour');
}

/** The tour itself writes nothing: notes every request of a page that is not a read. */
const WATCH = `window.__writes = []; window.fetch = ((real) => (url, opt) => { if (opt && opt.method && opt.method !== 'GET') window.__writes.push(opt.method + ' ' + url);
  return real(url, opt); })(window.fetch);`;

/** Functions off: their steps are gone, the count follows. */
async function off(page, edge, call) {
  await setFeatures(call, { report_issue: false, calculator: false, quotation: false, projects: false });
  await page.open('#help', APP_STARTED);
  const titles = await walk(page, edge, '375 px features off');
  ok(titles.join() === ['Lager und neue Rolle', 'Drucker', 'Druck erfassen', 'Mehr und Suche', 'Hilfe', 'Jetzt bist du dran'].join(), `without them: ${titles.join()}`);
  await finish(page, 'features off');
  await setFeatures(call, { printing: false });
  await page.open('#help', APP_STARTED);
  const without = await walk(page, edge, '375 px no printers');
  ok(without.join() === ['Lager und neue Rolle', 'Mehr und Suche', 'Hilfe', 'Jetzt bist du dran'].join(), `without printers: ${without.join()}`);
  await finish(page, 'no printers');
  await setFeatures(call, { report_issue: true, calculator: true, quotation: true, projects: true, printing: true });
}

/** „Nur ansehen“: only what this account sees. */
async function viewer(page, edge, call) {
  await call('POST', 'users', { name: 'gucker', password: PASSWORD, role: 'view' });
  await call('POST', 'auth/login', { name: 'gucker', password: PASSWORD }, 'b');
  await edgeCookie(edge, call.jar.b, page.base);
  ok(await page.open('#help', "document.querySelector('#tour-start')?.checkVisibility()"), '„Nur ansehen“ sees „Tour starten“');
  const titles = await walk(page, edge, '375 px view only');
  ok(titles.join() === ['Lager', 'Drucker', 'Projekte', 'Mehr und Suche', 'Hilfe', 'Jetzt bist du dran'].join(), `„Nur ansehen“ gets ${titles.join()}`);
  await finish(page, 'view only');
}

/** A new installation without a single roll. */
async function emptyApp(page, edge) {
  const empty = await walk(page, edge, '375 px empty');
  ok(empty.join() === ALL.join(), `empty app, all steps: ${empty.join()}`);
  const end = await page.inPage(`({ at: location.hash, text: ${BOX}.querySelector('#tour-text').innerText })`);
  ok(end.at.startsWith('#stock') && /Einstellungen › Funktionen/.test(end.text), `the tour ends in the stock and says where the functions are: ${end.at}`);
  await finish(page, 'empty');
  await start(page, edge);
  const hint = await page.inPage(LOOK);
  ok(/Noch ist dein Lager leer/.test(hint.text) && /Beispieldaten/.test(hint.text), `the empty app is pointed to sample data: ${hint.text}`);
}

/** With sample data: phone and PC, light and dark. */
async function looks(page, edge) {
  for (const [size, scheme] of [[PHONE, 'light'], [PHONE, 'dark'], [DESK, 'light'], [DESK, 'dark']]) {
    await screenSize(edge, size.width, size.height);
    await edge.dispatch('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-color-scheme', value: scheme }] });
    await page.open('#help', APP_STARTED);
    const titles = await walk(page, edge, `${size.width} px ${scheme}`);
    ok(titles.join() === ALL.join(), `${size.width} px ${scheme}: ${titles.join()}`);
    ok(!/Noch ist/.test((await page.inPage(LOOK)).text), 'with rolls no empty sentence');
    await finish(page, `${size.width} px ${scheme}`);
    const writes = await page.inPage('window.__writes.join()');
    ok(!writes, `the walk writes nothing: ${writes}`);
  }
}

const { app, call } = await freshEdgeApp();
await edgeSession('edge-tour-', app, call, async (helpers, edge) => {
  const page = { ...helpers, base: app.H };
  await edge.dispatch('Page.addScriptToEvaluateOnNewDocument', { source: WATCH });
  await screenSize(edge, PHONE.width, PHONE.height);
  await emptyApp(page, edge);
  await call('POST', 'demo/seed', { mixed: true });
  await call('PUT', 'settings', { liability_confirmed: true });
  await looks(page, edge);
  await screenSize(edge, PHONE.width, PHONE.height);
  await buttons(page, edge);
  await leaving(page, edge);
  await off(page, edge, call);
  await viewer(page, edge, call);
});
