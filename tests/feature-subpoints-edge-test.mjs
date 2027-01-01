// The function list folds subpoints under their main switch (public/feature-switches.js, assignment in lib/core/features.js): the folded line,
// opening by tap and keyboard, switching with effect on the server, the grey state under a switched-off main switch, search and jumps that
// unfold and mark the hit, and the open state after the page draws itself again. Phone and PC, light and dark. Without Edge: SKIPPED.
// EDGE_SHOTS=<folder> writes pictures.
import './offline.mjs';
import { ok } from './helpers.mjs';
import { freshEdgeApp } from './edge-app.mjs';
import { APP_STARTED, edgeSession, screenShot, screenSize } from './edge-page.mjs';

const S = await freshEdgeApp();
const SIZES = [[375, 812], [1280, 800]];
/** Page expression of the node of a main switch. */
const node = (key) => `document.querySelector('#set-features [data-fnode="${key}"]')`;
/** Page expression of its folded line. */
const more = (key) => `document.querySelector('#set-features [data-fnode="${key}"] > .feat-more')`;
/** Page expression of a switch. */
const sw = (key) => `document.querySelector('#set-features [data-feat="${key}"]')`;
/** Page expression of the row of a switch. */
const row = (key) => `document.querySelector('#set-features [data-frow="${key}"]')`;
/** The stored value of a switch on the server. */
const stored = async (key) => (await S.call('GET', 'settings')).body.ui?.features?.[key];

/** Open the function list with one area unfolded. @param {any} page @param {string} group @returns {Promise<void>} */
async function openArea(page, group) {
  await page.open('#settings?g=features&f=set-features', `${APP_STARTED} && !!${sw('qr')}`);
  await page.inPage(`document.querySelector('[data-fgrp="${group}"]').open = true`);
  await page.settled();
}
/** A real key press. */
const press = async (edge, key, code, text) => {
  await edge.dispatch('Input.dispatchKeyEvent', { type: 'keyDown', key, code: key === ' ' ? 'Space' : key, windowsVirtualKeyCode: code, ...(text && { text }) });
  await edge.dispatch('Input.dispatchKeyEvent', { type: 'keyUp', key, code: key === ' ' ? 'Space' : key, windowsVirtualKeyCode: code });
};

/** The folded line, its size, the grey state and the look at one size and scheme. */
async function look(page, edge, width, scheme) {
  const tag = `${width}-${scheme}`;
  await openArea(page, 'integrations');
  const folded = await page.inPage(`(() => { const b = ${more('guest_gateway')}; return { text: b.textContent.replace(/\\s+/g, ' ').trim(),
    high: b.getBoundingClientRect().height, expanded: b.getAttribute('aria-expanded'), seen: ${row('guest_gateway_photos')}.checkVisibility() }; })()`);
  ok(folded.text.includes('6 Unterpunkte: Modelle, Anmeldung zurücksetzen …') && folded.text.includes('0 von 6 an'), `${tag}: Zeile: ${folded.text}`);
  ok(folded.high >= 44 && folded.expanded === 'false' && !folded.seen, `${tag}: zu, ${folded.high} px hoch, Unterpunkte verborgen`);
  await page.inPage(`${node('guest_gateway')}.scrollIntoView({ block: 'center' })`);
  await screenShot(edge, `${tag}-folded`);
  await page.inPage(`${more('guest_gateway')}.click()`);
  const open = await page.inPage(`(() => { const sub = ${node('guest_gateway')}.querySelector('.feat-sub'), main = ${row('guest_gateway')};
    return { expanded: ${more('guest_gateway')}.getAttribute('aria-expanded'), seen: ${row('guest_gateway_photos')}.checkVisibility(),
      indent: sub.getBoundingClientRect().left - main.getBoundingClientRect().left, line: getComputedStyle(sub).borderLeftStyle,
      note: sub.querySelector('.feat-need').checkVisibility() && sub.querySelector('.feat-need').textContent,
      grey: getComputedStyle(${row('guest_gateway_photos')}.querySelector('b')).color !== getComputedStyle(main.querySelector('b')).color }; })()`);
  ok(open.expanded === 'true' && open.seen && open.indent >= 20 && open.line === 'solid', `${tag}: offen, eingerückt ${open.indent} px mit Linie`);
  ok(open.note === 'Der Schalter „Gast-Zugang“ ist aus. Ohne ihn wirken die grauen Schalter nicht.' && open.grey, `${tag}: grau mit Satz: ${open.note}`);
  await page.inPage(`${more('guest_gateway')}.scrollIntoView()`);
  await screenShot(edge, `${tag}-unfolded`);
  await page.check(tag, 'Funktionsliste', width);
}

/** Switching a subpoint saves it, keeps the node open and names what reaches outside; values stay when the main switch is off. */
async function switching(page) {
  await openArea(page, 'integrations');
  await page.inPage(`${more('guest_gateway')}.getAttribute('aria-expanded') === 'true' || ${more('guest_gateway')}.click()`);
  await page.inPage(`${sw('guest_gateway_photos')}.click()`);
  ok(await page.waitFor(`state.settings.ui.features.guest_gateway_photos === true && ${more('guest_gateway')}.textContent.includes('⚠ an: Fotos')`),
    'Unterpunkt an: die Zeile des Hauptschalters nennt ihn');
  await page.settled();
  ok(await stored('guest_gateway_photos') === true && await stored('guest_gateway') !== true, 'Server: Unterpunkt an, Hauptschalter unverändert aus');
  ok(await page.inPage(`${row('guest_gateway_photos')}.checkVisibility() && ${more('guest_gateway')}.textContent.includes('1 von 6 an')`),
    'nach dem Neuzeichnen noch offen, „1 von 6 an“');
  const count = await page.inPage('document.querySelector(\'[data-fcount="integrations"]\').textContent');
  ok(/^\d+ von \d+ an · Unterpunkte \d+ von 11 an$/.test(count), `Zähler getrennt: ${count}`);
  await page.inPage(`${sw('guest_gateway')}.click()`);
  ok(await page.waitFor(`state.settings.ui.features.guest_gateway === true && !${node('guest_gateway')}.classList.contains('off')`), 'Hauptschalter an: nicht mehr grau');
  await page.inPage(`(window.confirm = () => true, ${sw('guest_gateway')}.click())`);
  ok(await page.waitFor(`state.settings.ui.features.guest_gateway === false && ${node('guest_gateway')}.classList.contains('off')`), 'wieder aus: grau');
  ok(await stored('guest_gateway_photos') === true, 'der Wert des Unterpunkts bleibt stehen');
}

/** A printer switch under a main switch still asks first, and a subpoint that works alone says so. */
async function warningAndAlone(page) {
  await openArea(page, 'printing');
  await page.inPage(`(${more('queue')}.click(), window.asked = '', window.confirm = (t) => (window.asked = t, false), ${sw('batch_start')}.click())`);
  ok((await page.inPage('window.asked')).includes('Wirklich einschalten?') && await stored('batch_start') !== true, 'Rückfrage bleibt, Nein speichert nichts');
  await page.inPage(`(window.confirm = () => true, ${sw('batch_start')}.click())`);
  ok(await page.waitFor(`${more('queue')}.textContent.includes('⚠ an: Mehrere starten')`), 'eingeklappte Zeile zeigt: etwas steuert Drucker');
  await page.settled();
  await page.inPage(`${sw('ams')}.click()`);
  ok(await page.waitFor(`${node('ams')}.classList.contains('off')`), 'Mehrfarb-Einheit aus');
  await page.settled(); // the page draws itself again after a switch
  await page.inPage(`${more('ams')}.getAttribute('aria-expanded') === 'true' || ${more('ams')}.click()`);
  const alone = await page.inPage(`({ note: ${row('ams_auto')}.querySelector('.feat-alone').checkVisibility(), need: !!${node('ams')}.querySelector('.feat-need') })`);
  ok(alone.note && !alone.need, 'wirkt ohne Hauptschalter: Hinweis statt Grau');
  await page.inPage(`${sw('ams')}.click()`);
  ok(await page.waitFor(`state.settings.ui.features.ams === true`), 'wieder an');
}

/** Enter and space unfold, Tab goes on into the subpoints. */
async function keyboard(page, edge) {
  await openArea(page, 'purchasing');
  await page.inPage(`${more('shopping')}.focus()`);
  await press(edge, 'Enter', 13, '\r');
  ok(await page.waitFor(`${more('shopping')}.getAttribute('aria-expanded') === 'true' && ${row('wishlist')}.checkVisibility()`), 'Enter klappt auf');
  await press(edge, 'Tab', 9);
  ok(await page.inPage(`document.activeElement === ${sw('wishlist')}`), 'Tab geht in den Unterpunkt');
  await page.inPage(`${more('shopping')}.focus()`);
  await press(edge, ' ', 32, ' ');
  ok(await page.waitFor(`${more('shopping')}.getAttribute('aria-expanded') === 'false' && !${row('wishlist')}.checkVisibility()`), 'Leertaste klappt zu');
}

/** Search on one field: the subpoint is unfolded and marked, an emptied field puts things back. */
async function search(page, field, word, main, sub) {
  await page.inPage(`(() => { const e = document.querySelector('${field}'); e.value = '${word}'; e.dispatchEvent(new Event('input', { bubbles: true })); })()`);
  ok(await page.inPage(`${row(sub)}.checkVisibility() && ${row(sub)}.classList.contains('feat-hit') && ${row(main)}.checkVisibility()
    && ${more(main)}.getAttribute('aria-expanded') === 'true'`), `${field}: Treffer im Unterpunkt, aufgeklappt und hervorgehoben`);
  await page.inPage(`(() => { const e = document.querySelector('${field}'); e.value = ''; e.dispatchEvent(new Event('input', { bubbles: true })); })()`);
  ok(await page.inPage(`!document.querySelector('.feat-hit') && ${more(main)}.getAttribute('aria-expanded') === 'false'`), `${field}: leer wie vorher`);
}

/** Both searches and the jump (help, „hier einschalten“) unfold the main switch and mark the hit. */
async function searchAndJumps(page) {
  await openArea(page, 'purchasing');
  await page.inPage('localStorage.clear()');
  await search(page, '#feat-q', 'Wunschzettel', 'shopping', 'wishlist');
  await search(page, '#set-search', 'Lizenz', 'library', 'license_hint');
  await page.open(`#help?q=${encodeURIComponent('Wunschzettel')}`, "!!document.querySelector('#view a.menu-tile[href*=\"f_wishlist\"]')");
  await page.inPage("document.querySelector('#view a.menu-tile[href*=\"f_wishlist\"]').click()");
  ok(await page.waitFor(`!!${row('wishlist')} && ${row('wishlist')}.checkVisibility() && ${row('wishlist')}.classList.contains('jump-target')`),
    'Sprung aus der Hilfe: aufgeklappt und markiert');
  await page.open('#reprints', "!!document.querySelector('#view a[href*=\"f_reprint_missing\"]')");
  await page.inPage("document.querySelector('#view a[href*=\"f_reprint_missing\"]').click()");
  ok(await page.waitFor(`!!${row('reprint_missing')} && ${row('reprint_missing')}.checkVisibility()`), '„Einschalten“-Link: Unterpunkt sichtbar');
}

/** The setup wizard and the usage kinds use the same list: a subpoint is folded there too and follows its main switch. */
async function usageKind(page) {
  await openArea(page, 'comfort');
  await page.inPage(`${more('wishes')}.click()`);
  await page.inPage("(window.confirm = () => true, document.querySelector('#set-usage input[value=\"personal\"]').click())");
  ok(await page.waitFor(`${more('wishes')}.textContent.includes('0 von 3 an')`), '„Nur für mich“ schaltet die Unterpunkte aus');
  await page.inPage("document.querySelector('#set-usage input[value=\"friends\"]').click()");
  ok(await page.waitFor(`state.settings.ui.features.wish_dates === true && ${more('wishes')}.textContent.includes('3 von 3 an')`), 'Nutzungsart setzt Unterpunkte');
  ok(await page.inPage(`${row('wish_dates')}.checkVisibility()`), 'bleibt dabei aufgeklappt');
}

await edgeSession('edge-subpoints-', S.app, S.call, async (page, edge) => {
  for (const [width, height] of SIZES) {
    for (const scheme of ['light', 'dark']) {
      await screenSize(edge, width, height);
      await edge.dispatch('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-color-scheme', value: scheme }] });
      await page.open('#settings', APP_STARTED);
      await page.inPage('(localStorage.clear(), true)');
      await look(page, edge, width, scheme);
    }
  }
  await screenSize(edge, 375, 812);
  await switching(page);
  await warningAndAlone(page);
  await keyboard(page, edge);
  await searchAndJumps(page);
  await usageKind(page);
  await page.check('375', 'nach allem', 375);
  await screenShot(edge, '375-end');
});
