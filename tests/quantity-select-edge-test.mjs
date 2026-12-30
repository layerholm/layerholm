// Prefilled quantities in Edge: the first tap into the field marks the number, so typing replaces it ("5" into a field with "1" is 5, not 15).
// The second tap places the cursor as usual. Without Edge: skipped.
import crypto from 'node:crypto';
import { ok, setFeatures } from './helpers.mjs';
import { edgeCookie, edgeOpen, edgeStop, settled } from './edge-cdp.mjs';
import { APP_STARTED } from './edge-page.mjs';
import { pageStart } from './product-edge-page.mjs';

const { S, api, start, edge, run, until } = await pageStart('edge-qty-');

/** Tap with the mouse (a real event). @param {string} selector @returns {Promise<void>} */
async function tap(selector) {
  const at = JSON.parse(await run(`(() => { const e = document.querySelector(${JSON.stringify(selector)}); e.scrollIntoView({ block: 'center' });
    const r = e.getBoundingClientRect(); return JSON.stringify({ x: r.x + r.width / 2, y: r.y + r.height / 2 }); })()`));
  for (const type of ['mousePressed', 'mouseReleased']) await edge.dispatch('Input.dispatchMouseEvent', { type, ...at, button: 'left', clickCount: 1 });
}
/** Type like the keyboard does. @param {string} text @returns {Promise<any>} */
const type = (text) => edge.dispatch('Input.insertText', { text });
/** Value of a field. @param {string} selector @returns {Promise<string>} */
const value = (selector) => run(`document.querySelector(${JSON.stringify(selector)}).value`);

try {
  await api('POST', 'auth/setup', { name: 'chef', password: crypto.randomBytes(9).toString('hex') });
  await setFeatures(api, { product_stock: true });
  await api('POST', 'products', { name: 'Haken' });
  await edgeCookie(edge, api.jar.a.split('; ')[0], S.H);
  await edgeOpen(edge, `${S.H}/#prints`, `document.readyState === "complete" && typeof pfPrintForm === "function" && ${APP_STARTED}`);
  await settled(edge); // the page draws itself first, otherwise it draws over the form
  await run("window.confirm = () => true; pfPrintForm('manual', null)");
  ok(await until('document.querySelector("#pf-stock select")'), 'new print: "Für den Vorrat" is there');
  await run("const s = document.querySelector('#pf-stock select'); s.selectedIndex = 1; s.dispatchEvent(new Event('change', { bubbles: true }))");
  const pieces = '#pf-stock [data-proda=qty]';
  ok(await value(pieces) === '1', 'the field starts with 1');
  await tap(pieces);
  await type('5');
  ok(await value(pieces) === '5', `tapped and typed 5: ${await value(pieces)}`);
  await tap(pieces);
  await type('2');
  ok((await value(pieces)).length === 2, `the second tap places the cursor: ${await value(pieces)}`);
  await run("document.querySelector('#modal').close()");
  const fields = '<input type="number" name="a" value="3"><input inputmode="decimal" data-ppq="0" value="4"><input inputmode="decimal" name="price" value="7">';
  await run(`formOpenModal({ title: 'Probe', body: ${JSON.stringify(fields)}, onSubmit() {} })`);
  for (const [selector, after] of [['#modal [name=a]', '9'], ['#modal [data-ppq]', '9']]) {
    await tap(selector);
    await type('9');
    ok(await value(selector) === after, `${selector}: typing replaces (${await value(selector)})`);
  }
  await tap('#modal [name=price]');
  await type('9');
  ok((await value('#modal [name=price]')).length === 2, 'a price is no quantity and keeps the usual cursor');
} finally {
  await edgeStop(start);
  await S.stop();
}
process.exit(0);
