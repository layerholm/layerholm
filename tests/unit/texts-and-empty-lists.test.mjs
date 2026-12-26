// The monthly report names every channel it can take, the status link says that it rests while the project is closed, and a list whose
// filter finds nothing says so instead of claiming there is nothing.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import { source, cut } from './browser-source.mjs';

/** A file of the repository. @param {string} name @returns {string} */
const repo = (name) => fs.readFileSync(new URL(`../../${name}`, import.meta.url), 'utf8');

// source guard: wording only; tests/monthly-report-mail-test.mjs sends the report through every channel
test('monthly report: settings card, guides and refusal name Telegram, ntfy and e-mail', () => {
  const ctx = vm.createContext({ feat: (name) => name === 'monthly_report' });
  vm.runInContext(cut(source('settings.js'), 'function settingsExportCardsHtml'), ctx);
  const card = ctx.settingsExportCardsHtml();
  const refusal = /Nicht gesendet: [^']*/.exec(repo('layerholm/lib/billing/monthly-report.js'))[0];
  const install = /\*\*Monatsbericht\*\*.*/.exec(repo('layerholm/INSTALLATION.md'))[0];
  for (const text of [card, refusal, install]) assert.match(text, /Telegram, ntfy (oder|und) E-Mail|Telegram, ntfy oder E-Mail/, text);
});

// source guard: the same sentence in every text about the link
test('status link: every text that explains it says that it does not open while the project is closed', () => {
  const sentence = 'Solange das Projekt abgeschlossen ist, öffnet der Link nicht mehr';
  const hint = /const FRIEND_STATE_LINK_HINT[\s\S]*?;\r?\n/.exec(source('friends.js'))[0].replace(/'\s*\+\s*'/g, '');
  const texts = { handbook: /- \*\*Stand-Link\*\*.*/.exec(repo('docs/handbook.md'))[0], friends: hint,
    feature: /key: 'guest_link'[\s\S]*?\},/.exec(repo('layerholm/lib/core/features.js'))[0] };
  for (const [name, text] of Object.entries(texts)) assert.ok(text.includes(sentence), name);
  const help = source('help-faq-2.js').split(sentence).length - 1;
  assert.equal(help, 2, 'both help answers about the link');
});

/** The paged list of pages.js with what it needs. @returns {any} */
function pagedList() {
  const ctx = vm.createContext({ esc: (v) => String(v) });
  const code = source('pages.js');
  const lines = ['const pagesEmptyHtml = ', 'const pagesNoMatchHtml = '].map((start) => {
    const from = code.indexOf(start);
    return from < 0 ? '' : code.slice(from, code.indexOf(';\n', from) + 1);
  });
  vm.runInContext(`${lines.join('\n')}\n${cut(code, 'function pagesShowPage')}`, ctx);
  return ctx;
}

test('paged list: an empty result of a search says that nothing matches and offers the way back', () => {
  const ctx = pagedList();
  /** A part the test does not need. */
  const nothing = () => {};
  const opts = { box: { innerHTML: '' }, more: {}, row: nothing, wire: nothing, empty: 'Noch keine Kunden.', noun: 'Kunden',
    noMatch: { text: 'Kein Kunde passt zur Suche.', active: (query) => query.q, reset: nothing } };
  ctx.pagesShowPage(opts, { items: [], total: 0, query: { q: 'zz' } }, { items: [], total: 0 }, false);
  assert.match(opts.box.innerHTML, /Kein Kunde passt zur Suche\.[\s\S]*data-resetfilter/);
  ctx.pagesShowPage(opts, { items: [], total: 0, query: { q: '' } }, { items: [], total: 0 }, false);
  assert.match(opts.box.innerHTML, /Noch keine Kunden\./);
});

// source guard: a list added later needs its text too; the filter Edge test clicks the reset
test('every paged list with a search has a text for an empty result', () => {
  for (const file of ['projects.js', 'sales.js', 'print-statistics.js']) {
    const code = source(file);
    const lists = code.split('pagesPagedList(').length - 1;
    assert.equal(code.split('noMatch:').length - 1, lists, `${file}: ${lists} lists`);
  }
});
