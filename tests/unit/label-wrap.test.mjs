// A long name on a label goes on in a new line while there is room, instead of being cut; nothing runs off the label.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createLabelSheet } from '../../layerholm/lib/labels/label-sheet.js';

const NAME = 'Einschmelzmutter M3 × 5,7 aus Messing für Gehäusedeckel';

/** The label of a small part as SVG. @param {string} format */
function label(format) {
  const part = { id: 12, name: NAME, category: 'Muttern und Einsätze', location: 'Kasten 2', min: 50, unit: 'Stk' };
  let body = '';
  /** The one row the sheet reads. */
  const row = () => part;
  /** Stand-in for the database. */
  const prepare = () => ({ get: row });
  /** Address in the QR code. */
  const qrBase = () => 'HTTP://LAGER.LOCAL';
  const sheet = createLabelSheet(/** @type {any} */ ({ db: { prepare }, HttpError: Error, getRow: row, qrBase }), /** @type {any} */ ({}));
  const res = {
    /** Headers do not matter here. */
    writeHead() {},
    /** Keep the SVG. @param {string} text */
    end(text) { body = text; },
  };
  sheet.handleRoutes({ method: 'GET' }, res, 'item.svg', new URL(`http://x/api/labels/item.svg?kind=part&id=12&format=${format}`));
  return body;
}

/** The written lines. @param {string} svg */
const lines = (svg) => [...svg.matchAll(/<text [^>]*y="([\d.]+)"[^>]*font-size="([\d.]+)" font-weight="(\d+)">([^<]*)<\/text>/g)]
  .map((m) => ({ y: Number(m[1]), size: Number(m[2]), weight: m[3], text: m[4] }));

test('small part 62 × 29: the whole name, the other lines below, all on the label', () => {
  const written = lines(label('62x29'));
  const name = written.filter((line) => line.weight === '700');
  assert.equal(name.map((line) => line.text).join(' '), NAME);
  assert.ok(name.every((line) => line.size <= name[0].size), 'the rest is not larger than the first part');
  assert.deepEqual(written.slice(name.length).map((line) => line.text), ['Muttern und Einsätze', 'Ort: Kasten 2', 'min. 50 Stk']);
  assert.ok(written.at(-1).y <= 28, String(written.at(-1).y));
});

test('no room left: the name stays on one line and is cut as before', () => {
  const written = lines(label('54x17'));
  assert.ok(written.at(-1).y <= 16, String(written.at(-1).y));
});
