// Help link of a printer message (tester report: the links ended on a dead page). One address for all places: the server builds it
// (hmsHelpUrl), the browser shows it as a link, and entries an older version stored with a web search get today's address.
import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import { DatabaseSync } from 'node:sqlite';
import { source, cut, iconHtml } from './browser-source.mjs';
import { hmsHelpUrl } from '../../layerholm/lib/printers/hms-texts.js';
import { eventsForView } from '../../layerholm/lib/printing/event-view.js';

const PAGE = 'https://e.bambulab.com/index.php?e=0701230000030001&s=device_hms&lang=en';

test('an HMS code leads to the Bambu page without underscores, a print_error number to the list of error codes', () => {
  assert.equal(hmsHelpUrl('0701_2300_0003_0001'), PAGE);
  assert.equal(hmsHelpUrl('HMS_0701-2300-0003-0001'), PAGE);
  assert.equal(hmsHelpUrl('0500_809C'), 'https://wiki.bambulab.com/en/hms/error-code');
  assert.equal(hmsHelpUrl('not a code'), null);
});

test('a stored entry with the old web search shows the new address', () => {
  const db = new DatabaseSync(':memory:');
  db.exec('CREATE TABLE job_events (id INTEGER PRIMARY KEY, job_id INTEGER, ts TEXT, kind TEXT, title TEXT, text TEXT);'
    + 'CREATE TABLE printers (id INTEGER, name TEXT); CREATE TABLE printer_jobs (id INTEGER, printer_id INTEGER)');
  db.prepare("INSERT INTO job_events (job_id, ts, kind, title, text) VALUES (1, '2026-12-28T17:43:00Z', 'warn', 'x', ?)")
    .run('Text\n(Code 0701_2300_0003_0001)\nLösung: https://duckduckgo.com/?q=site%3Awiki.bambulab.com%200701_2300_0003_0001');
  assert.equal(eventsForView(db, 1)[0].text, `Text\n(Code 0701_2300_0003_0001)\nLösung: ${PAGE}`);
});

/** The browser functions, with the feature "error_help" on or off. @param {boolean} on @returns {any} */
function browser(on) {
  const context = { iconHtml, feat: () => on, esc: (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/"/g, '&quot;') };
  const dr = source('printer-help.js');
  const names = ['function printerHelpAnchor', 'function printerEventTextHtml'].map((n) => cut(dr, n));
  vm.runInNewContext([...names, dr.match(/^const printerHmsHelpLink = .*;$/m)[0], 'this.f = { printerEventTextHtml, printerHmsHelpLink };'].join('\n'), context);
  return context.f;
}

test('the timeline shows the address as a link "Hilfe im Bambu-Wiki", not as text', () => {
  const html = browser(true).printerEventTextHtml(`<b>\nLösung: ${PAGE}`);
  assert.match(html, /^&lt;b>\n<a href="https:\/\/e\.bambulab\.com\/index\.php\?e=0701230000030001&amp;s=device_hms&amp;lang=en"[^>]*>.*Hilfe im Bambu-Wiki<\/a>$/);
});

test('a message gets its link from the address of the server; switched off there is none', () => {
  assert.match(browser(true).printerHmsHelpLink({ url: PAGE }), /href="https:\/\/e\.bambulab\.com/);
  assert.equal(browser(true).printerHmsHelpLink({}), '');
  assert.equal(browser(false).printerHmsHelpLink({ url: PAGE }), '');
});
