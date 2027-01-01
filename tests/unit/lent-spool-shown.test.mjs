// A lent spool is marked wherever a spool is chosen and in the head of its card; the name only where the server sends it.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';

/** A function or one-line constant of a browser script. @param {string} file @param {string} name */
function part(file, name) {
  const source = fs.readFileSync(new URL(`../../layerholm/public/${file}`, import.meta.url), 'utf8');
  return source.match(new RegExp(`^function ${name}\\b[\\s\\S]*?^\\}`, 'm'))?.[0] ?? source.match(new RegExp(`^const ${name} = [\\s\\S]*?;$`, 'm'))?.[0] ?? '';
}
const SPOOL = { id: 7, manufacturer: 'Acme', material: 'PLA', color: 'Rot', location: 'Regal', status: 'opened' };
/** The browser scripts with what they need around them. @param {boolean} on is lending switched on? */
function page(on) {
  const code = [part('print-form.js', 'pfSpoolLent'), part('print-form.js', 'pfSpoolWhere'), part('spool-card.js', 'cardHeadHtml'), '({ pfSpoolWhere, cardHeadHtml })'];
  return vm.runInNewContext(code.join('\n'), { feat: () => on, esc: String, fmtNum: String, iconHtml: () => '', spoolDot: () => '', spoolPill: () => '[offen]',
    stockRemainingInfo: () => ({ g: 500 }), stockSpoolNo: () => 'Nr. 7', pfSpoolPlace: () => 'Regal', stockPlaceName: () => 'Regal', locPath: String,
    binsSuffix: () => '', viewerOnly: () => true });
}

test('lists to choose a spool from and the card head say that it is lent', () => {
  const { pfSpoolWhere, cardHeadHtml } = page(true), lent = { ...SPOOL, lent_to: 'Kim' };
  assert.equal(pfSpoolWhere(lent), 'Nr. 7 · verliehen an Kim · Regal · 500 g');
  assert.match(cardHeadHtml(lent), /\[offen\] <span class="pill"> ?verliehen an Kim<\/span>/);
  assert.equal(pfSpoolWhere(SPOOL), 'Nr. 7 · Regal · 500 g');
  assert.doesNotMatch(cardHeadHtml(SPOOL), /verliehen/);
});

test('without the name (view only) it says just verliehen; switched off it says nothing', () => {
  const hidden = { ...SPOOL, lent_to: 'verliehen' };
  assert.equal(page(true).pfSpoolWhere(hidden), 'Nr. 7 · verliehen · Regal · 500 g');
  assert.doesNotMatch(page(true).cardHeadHtml(hidden), /an verliehen/);
  assert.doesNotMatch(page(false).pfSpoolWhere(hidden) + page(false).cardHeadHtml(hidden), /verliehen/);
});
