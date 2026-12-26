// Real typing in Edge (headless, 127.0.0.1 only). A type="number" field hands on "1.000" as it stands, which is one; so fields for
// grams and pieces are text fields. There „1.000“ is a thousand, and a stored value with three decimals shows a comma and stays what
// it is when the dialog is saved. Without Edge: skipped.
// Control: before, the spool dialog had type="number", and saving a print with 12.345 g or a part with a price of 1.125 € was at risk.
import { ok, startServer, client, lineRead } from './helpers.mjs';
import { requireEdge, edgeSession } from './edge-page.mjs';

requireEdge();
const S = await startServer();
const call = client(S.H, { strictMode: true });
const PASSWORD = 'number-fields-0815';

/** Type into an element as a person does: empty it, then one key after the other. @param {any} edge @param {string} selector @param {string} text */
async function type(edge, selector, text) {
  await edge.evalInPage(`(() => { const el = document.querySelector('${selector}'); el.value = ''; el.focus(); })()`);
  for (const key of text) {
    await edge.dispatch('Input.dispatchKeyEvent', { type: 'keyDown', key, text: key, unmodifiedText: key });
    await edge.dispatch('Input.dispatchKeyEvent', { type: 'keyUp', key });
  }
}
/** Value of a field. @param {any} page @param {string} selector @returns {Promise<string>} */
const valueOf = (page, selector) => page.inPage(`document.querySelector('${selector}').value`);
/** Save the open dialog and wait until it is closed. @param {any} page @returns {Promise<boolean>} */
async function save(page) {
  await page.inPage("document.querySelector('#modal form .btn.primary').click()");
  return page.waitFor("!document.querySelector('#modal').open");
}
/** One row of the database. @param {string} sql @returns {any} */
const read = (sql) => lineRead(S.data, sql);

/** A number field next to a text field: what each of them hands on. @param {any} page @param {any} edge */
async function twoKindsOfField(page, edge) {
  await page.inPage("document.body.insertAdjacentHTML('afterbegin', '<input type=number id=probe-number><input type=text id=probe-text>')");
  await type(edge, '#probe-number', '1.000');
  await type(edge, '#probe-text', '1.000');
  const [number, text] = [await valueOf(page, '#probe-number'), await valueOf(page, '#probe-text')];
  ok(number === '1.000' && Number(number) === 1, `number field: typed „1.000“ is "${number}", for the browser one`);
  ok(await page.inPage(`parseNum(${JSON.stringify(text)})`) === 1000, `text field: typed „1.000“ is a thousand ("${text}")`);
}

/** Spool dialog: the weight fields are text fields, „1.000“ g is stored as 1000 g, other text is not saved. */
async function spoolDialog(page, edge, id) {
  await page.inPage(`formEditRecord('spools', state.spools.find((s) => s.id === ${id}))`);
  ok(await page.waitFor("document.querySelector('#modal [name=remaining_g]')?.type === 'text'"), 'spool: „Restgewicht“ is a text field');
  await type(edge, '#modal [name=remaining_g]', 'abc');
  await page.inPage("document.querySelector('#modal form .btn.primary').click()");
  await page.settled(); // a save would have sent its request by now
  ok(await page.inPage("document.querySelector('#modal').open && !document.querySelector('#modal [name=remaining_g]').checkValidity()"), 'spool: „abc“ is not saved');
  await type(edge, '#modal [name=remaining_g]', '1.000');
  ok(await save(page), 'spool: saved');
  ok(read(`SELECT remaining_g FROM spools WHERE id = ${id}`).remaining_g === 1000, 'spool: typed „1.000“ g = 1000 g');
}

/** Print dialog: 12.345 g shows as „12,345“ and is not rebooked as 12345 g. */
async function printDialog(page) {
  await page.inPage("(async () => { const d = await api('GET', 'prints'); printsPrintDetail((d.items || d.prints || d)[0], [], []); })()");
  ok(await page.waitFor("document.querySelector('#modal [data-pi-g]')"), 'print: dialog open');
  ok(await valueOf(page, '#modal [data-pi-g]') === '12,345', `print: 12.345 g shows as „${await valueOf(page, '#modal [data-pi-g]')}“`);
  ok(await save(page), 'print: saved');
  const grams = read('SELECT grams FROM print_items').grams;
  ok(Math.abs(grams - 12.345) < 0.006, `print: still about 12.345 g (${grams})`);
}

/** Small part dialog: a unit price of 1.125 € survives saving, typed „1.000“ pieces are a thousand. */
async function partDialog(page, edge) {
  await page.inPage("(async () => { const d = await api('GET', 'parts'); partsDialog(d.items[0], d.categories); })()");
  ok(await page.waitFor("document.querySelector('#modal [name=price]')"), 'small part: dialog open');
  ok(await valueOf(page, '#modal [name=price]') === '1,125', 'small part: price shows as „1,125“');
  await type(edge, '#modal [name=stock]', '1.000');
  ok(await save(page), 'small part: saved');
  const row = read('SELECT stock, price FROM parts');
  ok(row.price === 1.125 && row.stock === 1000, `small part: price and stock (${JSON.stringify(row)})`);
}

try {
  await call('POST', 'auth/setup', { name: 'chef', password: PASSWORD });
  const settings = await call('GET', 'settings');
  await call('PUT', 'settings', { ui: { ...(settings.ui || {}), features: { ...((settings.ui || {}).features || {}), small_parts: true } } });
  const spool = await call('POST', 'spools', { manufacturer: 'T', material: 'PLA', weight_g: 5000 });
  await call('POST', 'prints', { name: 'Kiste', date: '2026-12-23', result: 'good', duration_s: 60, items: [{ spool_id: spool.id, grams: 12.345 }] });
  await call('POST', 'parts', { name: 'Magnet', stock: 5, price: 1.125 });
  await edgeSession('edge-numbers-', S, call, async (page, edge) => {
    ok(await page.open('#stock', 'state.spools.length === 1'), 'stock page open');
    await twoKindsOfField(page, edge);
    await spoolDialog(page, edge, spool.id);
    await printDialog(page);
    await partDialog(page, edge);
    await page.check('number fields', 'after the dialogs', 1280);
  });
} catch (err) {
  ok(false, `Error: ${err.message}`);
  await S.stop();
}
