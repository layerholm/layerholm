// The label buttons of the cards take the layout chosen on the labels page ("Aufbau") along, to the print page and to a label printer.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import test from 'node:test';
import vm from 'node:vm';

const code = fs.readFileSync(new URL('../../layerholm/public/spool-card.js', import.meta.url), 'utf8');
/** The text of one top-level function of the file. @param {string} name */
const source = (name) => code.match(new RegExp(`^function ${name}\\([\\s\\S]*?^}|^function ${name}\\(.*}$`, 'm'))[0];
const NAMES = ['cardPrintLabels', 'cardOpenLabelSheet', 'cardPrintLabelsDialog', 'cardPrintPartLabels', 'cardPrintPartLabelsDialog', 'cardLabelImage'];

/** Press the buttons with these stored choices. @param {Record<string, string>} chosen @param {boolean} printer */
function press(chosen, printer) {
  const went = [];
  const page = vm.createContext({
    store: { get: (key, fallback) => chosen[key] ?? fallback },
    window: {
      /** Keeps the address. */
      open: (url) => { went.push(url); return true; },
    },
    /** Stays silent. */
    toast: () => {},
    labelPrinterReady: () => printer,
    labelPrinterPrintUrls: (urls) => went.push(...urls),
  });
  vm.runInContext(`${NAMES.map(source).join('\n')}\ncardPrintLabels([7]); cardPrintPartLabels([9]);`, page);
  return went;
}

test('the print page gets the layout', () => {
  const [spool, part] = press({ labelLayout: 'qr-large' }, false);
  assert.match(spool, /sheet\.html\?kind=spool&format=62x29&layout=qr-large&ids=7$/);
  assert.match(part, /sheet\.html\?kind=print&format=62x29&layout=qr-large&ids=9$/);
});

test('a label printer gets the layout', () => {
  assert.deepEqual([...press({ labelLayout: 'text-only', labelFormat: '50x30' }, true)],
    ['/api/labels/item.svg?kind=spool&id=7&format=50x30&layout=text-only', '/api/labels/item.svg?kind=print&id=9&format=50x30&layout=text-only']);
  assert.deepEqual([...press({}, true)], ['/api/labels/label.svg?id=7', '/api/labels/part.svg?id=9']);
});
