// Excel files: a time cell ("3:30") is stored as a fraction of a day, and texts may carry numeric XML entities.
import test from 'node:test';
import assert from 'node:assert/strict';
import { zipFiles } from '../../layerholm/lib/util/zip.js';
import { readTable, toRecords, guessMapping } from '../../layerholm/lib/util/importer.js';

/** A cell with text. @param {string} ref @param {string} text */
const text = (ref, text) => `<c r="${ref}" t="inlineStr"><is><t>${text}</t></is></c>`;
/** A number cell with a style. @param {string} ref @param {number} style @param {number} value */
const number = (ref, style, value) => `<c r="${ref}" s="${style}"><v>${value}</v></c>`;

test('time cells are durations, numeric entities are characters', () => {
  const styles = '<styleSheet><numFmts><numFmt numFmtId="164" formatCode="[h]:mm"/><numFmt numFmtId="165" formatCode="0.00&quot; h&quot;"/></numFmts>'
    + '<cellStyleXfs><xf numFmtId="0"/></cellStyleXfs><cellXfs><xf numFmtId="0"/><xf numFmtId="20"/><xf numFmtId="164"/><xf numFmtId="165"/></cellXfs></styleSheet>';
  const sheet = `<worksheet><sheetData><row>${text('A1', 'Name')}${text('B1', 'Dauer h')}</row>`
    + `<row>${text('A2', 'T&#252;lle')}${number('B2', 1, 0.14583333333333334)}</row><row>${text('A3', 'Lang')}${number('B3', 2, 1.0625)}</row>`
    + `<row>${text('A4', 'Zahl')}${number('B4', 3, 2.5)}</row></sheetData></worksheet>`;
  const [header, ...rows] = readTable(zipFiles([['xl/styles.xml', styles], ['xl/worksheets/sheet1.xml', sheet]]), 'x.xlsx');
  const { items } = toRecords('prints', rows, guessMapping(header, 'prints'), { today: () => '2026-12-25' });
  assert.deepEqual(items.map((x) => [x.name, x.duration_s]), [['Tülle', 12600], ['Lang', 91800], ['Zahl', 9000]]);
});
