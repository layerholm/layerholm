// What a first-time user stumbled over, in Edge at 375 and 1280 px, light and dark: an added printer is in the lists, the button to connect it, hours and
// minutes in the print window, the result changed by keyboard, one holder button, the way back to the invoice, the badge notice, and tabs, menu entry and
// search field in full view. Run: node tests/first-user-findings-edge-test.mjs
import './offline.mjs';
import { ok, setFeatures, waitUntil } from './helpers.mjs';
import { ownerServer, requireEdge, edgeSession, screenSize, APP_STARTED } from './edge-page.mjs';
import { eachScreen } from './edge-cdp.mjs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';

requireEdge();
const { S, call } = await ownerServer({ noPrinter: true });
await setFeatures(call, { printer_link: true, wishes: true, reprint_missing: true, badges: true, product_stock: true, invoicing: true, customers: true,
  projects: true, board: true, costs: true, calculator: true, dunning: true, yearly_list: true, queue: true });

/** Press a key as a person does. @param {any} edge @param {string} key @param {number} code */
async function press(edge, key, code) {
  for (const type of ['keyDown', 'keyUp']) await edge.dispatch('Input.dispatchKeyEvent', { type, key, code: key, windowsVirtualKeyCode: code });
}
/** Open a route once the app has started and the element is there. @param {any} page @param {string} route @param {string} selector */
const open = async (page, route, selector) => ok(await page.open(`#${route}`, `${APP_STARTED} && !!document.querySelector(${JSON.stringify(selector)})`), `${route} opens`);
/** Visible buttons with this text. @param {any} page @param {string} text @returns {Promise<number>} */
const buttons = (page, text) => page.inPage(`[...document.querySelectorAll('#view button')].filter((b) => b.textContent.includes(${JSON.stringify(text)})
      && b.getClientRects().length
  && !b.closest('details:not([open])')).length`);

/** Add a printer in the settings, then look at the page „Drucker“ and the button on the AMS page. @param {any} page */
async function addedPrinter(page) {
  await open(page, 'settings?g=printer', '#prn-add');
  await page.inPage(`document.querySelector('#prn-add').click()`);
  ok(await page.waitFor(`!!document.querySelector('form[data-prn]')`), 'the card of the new printer is there');
  await open(page, 'printer', '#ams-live-box');
  const text = await page.inPage(`document.querySelector('#view').innerText`);
  ok(/Drucker/.test(text) && !/Noch kein Drucker eingerichtet/.test(text), 'the added printer is on the page „Drucker“');
  await open(page, 'printer', '#view a.pc-cap');
  const links = await page.inPage(`[...document.querySelectorAll('#view a.btn, #view a[class*="btn"]')].map((a) => a.textContent.trim()).join('|')`);
  await page.shot('findings-printer-unconnected');
  ok(links.includes('Drucker verbinden') && !links.includes('Drucker eintragen'), `buttons on „Drucker“: ${links}`);
  await open(page, 'settings?g=printer', '#prn-add');
  await page.settled();
  ok(await buttons(page, 'Halterung anlegen') === 1, `one button for a holder: ${await buttons(page, 'Halterung anlegen')}`);
}

/** Hours and minutes keep the stored seconds; the result changes by Tab and arrow keys. @param {any} page @param {any} edge */
async function printWindow(page, edge) {
  const made = await call('POST', 'prints', { name: 'Dose', date: new Date().toISOString().slice(0, 10), result: 'good', items: [], duration_s: 5432 });
  /** The print as the server holds it. */
  const stored = async () => (await call('GET', `prints?id=${made.id}`))[0];
  /** Open the print window afresh. */
  const openWindow = async () => {
    await open(page, `prints?id=${made.id}`, '#modal [name="result"]');
    await page.settled();
  };
  await openWindow();
  ok(await page.inPage(`[...document.querySelectorAll('#modal [name="hours"], #modal [name="minutes"]')].map((i) => i.value).join(':')`) === '1:31', 'print time: 1 h 31 min');
  await page.shot('findings-print-window');
  await resultByKeyboard(page, edge, stored);
  await openWindow();
  await page.inPage(`(document.querySelector('#modal [name="hours"]').value = '2', true)`);
  await page.inPage(`document.querySelector('#modal form').requestSubmit()`);
  ok(await waitUntil(async () => (await stored()).duration_s === 9060, 10000, 200), `2 h 31 min is stored: ${(await stored()).duration_s}`);
}
/** Result by Tab and arrow key, then „Speichern“ by Enter. @param {any} page @param {any} edge @param {() => Promise<any>} stored */
async function resultByKeyboard(page, edge, stored) {
  /** Tab until the element with this name or text has the keyboard. @param {string} name */
  const tabTo = async (name) => {
    for (let i = 0; i < 80; i++) {
      if (await page.inPage(`document.activeElement?.name === '${name}' || document.activeElement?.textContent.trim() === '${name}'`)) return true;
      await press(edge, 'Tab', 9);
    }
    return false;
  };
  await page.inPage(`document.querySelector('#modal [name="hours"]').focus()`);
  ok(await tabTo('result'), 'Tab reaches the result');
  await press(edge, 'ArrowDown', 40);
  const chosen = await page.inPage(`document.querySelector('#modal [name="result"]').value`);
  ok(chosen !== 'good', `the arrow key changes the result (${chosen})`);
  ok(await tabTo('Speichern'), 'Tab reaches „Speichern“');
  await press(edge, 'Enter', 13);
  await page.inPage(`document.activeElement?.click?.()`);
  ok(await waitUntil(async () => (await stored()).success !== 1 || (await stored()).flawed, 10000, 200), 'the result chosen by keyboard is stored');
  ok((await stored()).duration_s === 5432, `the seconds stay: ${(await stored()).duration_s}`);
}

/** Each export button says what it exports. @param {any} page */
async function exportButtons(page) {
  await open(page, 'settings?g=backup', 'a[href*="year.csv"]');
  const texts = await page.inPage(`[...document.querySelectorAll('a[href*="year.csv"]')].map((a) => a.textContent.trim())`);
  ok(texts.length === 2 && texts.every((t) => t.startsWith('Einnahmen & Ausgaben ')), `export buttons: ${texts.join('|')}`);
}
/** From the invoice to the sender data and back. @param {any} page */
async function wayBack(page) {
  const project = await call('POST', 'projects', { name: 'Auftrag' });
  await call('PUT', `projects/${project.id}`, { name: 'Auftrag', price_agreed: 20 });
  await open(page, 'projects', '#view > *');
  await page.inPage(`invoiceIssueDialog({ id: ${project.id}, name: 'Auftrag', price_agreed: 20 }, () => {})`);
  ok(await page.waitFor(`!!document.querySelector('#modal [data-biz-return]')`), 'the invoice window links to the invoice details');
  await page.inPage(`document.querySelector('#modal [data-biz-return]').click()`);
  ok(await page.waitFor(`!!document.querySelector('#biz-form [name="biz_name"]')`), 'the invoice details are there');
  await page.settled();
  await page.inPage(`(() => { const f = document.querySelector('#biz-form'); f.querySelector('[name="biz_name"]').dispatchEvent(new Event('pointerdown', { bubbles: true }));
    f.querySelector('[name="biz_name"]').value = 'Werkstatt'; f.requestSubmit(); return true; })()`);
  ok(await page.waitFor(`!!document.querySelector('[data-biz-back]')`), 'after saving a button leads back');
  await page.inPage(`document.querySelector('[data-biz-back]').scrollIntoView({ block: 'center' })`);
  await page.shot('findings-way-back');
  await page.inPage(`document.querySelector('[data-biz-back]').click()`);
  ok(await page.waitFor(`document.querySelector('#modal[open]')?.textContent.includes('Rechnung stellen')`), 'back in the invoice window');
}

/** The badge notice does not follow to the next page. @param {any} page */
async function badgeNotice(page) {
  await open(page, 'stock', '#view > *');
  await page.settled();
  await page.inPage(`(toastWhenFree('Neues Abzeichen: Probe', 'Ansehen', () => {}, () => {}), true)`);
  ok(await page.waitFor(`document.querySelector('#toast.show')?.textContent.includes('Abzeichen')`), 'the notice shows');
  await page.inPage(`(location.hash = '#purchase', true)`);
  // well before the notice would leave by itself (7 s)
  ok(await waitUntil(() => page.inPage(`!document.querySelector('#toast.show')?.textContent.includes('Abzeichen')`), 2000, 100), 'it is gone on the next page');
}

/** A low window: the marked menu entry still stands above the faded edge. @param {any} page @param {string} tag @param {string} file */
async function sideEntry(page, tag, file) {
  for (const height of [900, 760, 640]) {
    await screenSize(page.edge, 1280, height);
    await open(page, 'calculator', '#side-more a.active');
    await page.settled();
    const cut = await page.inPage(`(() => { const r = document.querySelector('#side-more a.active').getBoundingClientRect(),
      b = document.querySelector('#side-more').getBoundingClientRect();
      return r.top >= b.top - 1 && r.bottom <= b.bottom - 1 ? '' : Math.round(r.top) + '-' + Math.round(r.bottom) + ' in ' + Math.round(b.top) + '-' + Math.round(b.bottom); })()`);
    ok(!cut, `${tag}, ${height} px high: the chosen menu entry is seen in full ${cut}`);
    await page.shot(`findings-side-${height}-${file}`);
  }
  await screenSize(page.edge, 1280, 900);
}
/** Tab, menu entry and search field are seen in full. @param {any} page @param {string} tag @param {number} width @param {string} file */
async function inView(page, tag, width, file) {
  await open(page, 'products', '#subnav .on');
  await page.settled();
  const tab = await page.inPage(`(() => { const on = document.querySelector('#subnav .on').getBoundingClientRect(),
      row = document.querySelector('#subnav .seg').getBoundingClientRect();
    return on.left >= row.left - 1 && on.right <= row.right + 1 ? '' : on.left + '-' + on.right + ' in ' + row.left + '-' + row.right; })()`);
  ok(!tab, `${tag}: the chosen tab is seen in full ${tab}`);
  await page.shot(`findings-tab-${file}`);
  await open(page, 'calculator', '#view > *');
  await page.settled();
  if (width > 900) await sideEntry(page, tag, file);
  await open(page, 'more', '#more-q input');
  await page.inPage(`(document.documentElement.dataset.style = 'material', true)`);
  const cut = await page.inPage(`(() => { const i = document.querySelector('#more-q input'), s = getComputedStyle(i), c = document.createElement('canvas').getContext('2d');
    c.font = s.font; const room = i.clientWidth - parseFloat(s.paddingLeft) - parseFloat(s.paddingRight), need = c.measureText(i.placeholder).width;
    return need <= room ? '' : Math.ceil(need) + ' px in ' + Math.floor(room) + ' px'; })()`);
  ok(!cut, `${tag}: the placeholder of the search is whole in Material ${cut}`);
  await page.shot(`findings-more-${file}`);
  await page.inPage(`(delete document.documentElement.dataset.style, true)`);
}

/** A failed print for a wish: the plate count is asked for, the reprint speaks of no missing file. @param {any} page @param {string} tag @param {string} file */
async function plateCount(page, tag, file) {
  const wish = await call('POST', 'wishes', { title: `Knopf ${file}`, qty: 12 });
  await call('PUT', `wishes/${wish.id}`, { status: 'accepted' });
  await open(page, 'library', '#view > *');
  await page.inPage(`pfPrintForm('save', null)`);
  ok(await page.waitFor(`!!document.querySelector('#pf-wish option[value="${wish.id}"]')`), `${tag}: the form offers the wish`);
  await page.inPage(`(() => { const w = document.querySelector('#pf-wish'); w.value = '${wish.id}'; w.dispatchEvent(new Event('change', { bubbles: true }));
    document.querySelector('#pf-name').value = 'Versuch ${file}'; document.querySelector('[data-res="failed"]').click(); return true; })()`);
  ok(await page.waitFor(`document.querySelector('#pf-plate-qty')?.value === '12'`), `${tag}: the plate count is prefilled with the open pieces`);
  await page.inPage(`(document.querySelector('#pf-plate-qty-wrap').scrollIntoView({ block: 'center' }), true)`);
  await page.check(tag, 'Druck erfassen', Number(tag.split(' ')[0]));
  await page.shot(`findings-plate-${file}`);
  await page.inPage(`(window.confirm = () => true, document.querySelector('#pf-save').click(), true)`);
  ok(await page.waitFor(`/12/.test(document.querySelector('#modal[open]')?.textContent || '')`), `${tag}: the question about the reprint names the 12 pieces`);
  ok(!(await page.inPage(`/Datei nicht zerlegen|Druckdatei/.test(document.querySelector('#modal').textContent)`)), `${tag}: no word about a print file`);
  await page.shot(`findings-reprint-${file}`);
  await page.inPage(`([...document.querySelectorAll('#modal button')].find((b) => b.textContent.includes('Warteschlange')).click(), true)`);
  ok(await page.waitFor(`/Liegt in der Warteschlange/.test(document.querySelector('#toast')?.textContent || '')`), `${tag}: queued`);
  await open(page, 'printer?t=queue', '#view [data-qwish]');
  ok(await page.inPage(`document.querySelector('#view').innerText.includes('Für den Druckwunsch „Knopf ${file}“')`), `${tag}: the entry named like the print names the wish`);
}
/** A good print for a wish counts its pieces: the form asks for the rest next time. @param {any} page @param {string} tag @param {string} file */
async function plateGood(page, tag, file) {
  const wish = await call('POST', 'wishes', { title: `Gut ${file}`, qty: 12 });
  await call('PUT', `wishes/${wish.id}`, { status: 'accepted' });
  /** Open the form and choose the wish. */
  const choose = async () => {
    await open(page, 'library', '#view > *');
    await page.inPage(`pfPrintForm('save', null)`);
    await page.waitFor(`!!document.querySelector('#pf-wish option[value="${wish.id}"]')`);
    await page.inPage(`(() => { const w = document.querySelector('#pf-wish'); w.value = '${wish.id}'; w.dispatchEvent(new Event('change', { bubbles: true })); return true; })()`);
  };
  await choose();
  await page.inPage(`(document.querySelector('#pf-name').value = 'Platte gut ${file}', document.querySelector('#pf-plate-qty').value = '5',
    window.confirm = () => true, document.querySelector('#pf-save').click(), true)`);
  ok(await page.waitFor(`/Druck gespeichert/.test(document.querySelector('#toast')?.textContent || '')`), `${tag}: the good print is saved`);
  await choose();
  ok(await page.waitFor(`document.querySelector('#pf-plate-open')?.textContent.startsWith('offen: 7.')`), `${tag}: 5 of 12 good leave 7 open`);
  await page.inPage(`(document.querySelector('#pf-plate-qty-wrap').scrollIntoView({ block: 'center' }), true)`);
  await page.shot(`findings-plate-good-${file}`);
}
/** Dunning a test invoice that is not due: the window says so. @param {any} page @param {number} id @param {string} tag @param {string} file */
async function earlyDunning(page, id, tag, file) {
  await open(page, 'dunnings', `[data-dun="${id}"]`);
  await page.inPage(`(document.querySelector('[data-dun="${id}"]').click(), true)`);
  ok(await page.waitFor(`/noch nicht fällig/.test(document.querySelector('#modal[open]')?.textContent || '')`), `${tag}: the window says the invoice is not due yet`);
  await page.shot(`findings-dunning-${file}`);
  ok(await page.inPage(`document.querySelector('#view').textContent.includes('Bisherige Mahnungen')`), `${tag}: the list says „Bisherige Mahnungen“`);
}
/** A test invoice that is due in 30 days. @returns {Promise<number>} */
async function testInvoice() {
  await call('PUT', 'settings', { biz_name: 'Werkstatt', biz_street: 'Weg 1', biz_zip: '12345', biz_city: 'Ort', biz_taxno: '11/111/11111', biz_small: '1' });
  const customer = await call('POST', 'customers', { name: 'Kunde', street: 'Str. 2', zip: '12345', city: 'Ort' });
  const project = await call('POST', 'projects', { name: 'Probe' });
  await call('PUT', `projects/${project.id}`, { name: 'Probe', customer_id: customer.id, price_agreed: 20 });
  const invoice = await call('POST', `invoices/project/${project.id}`, { service_date: new Date().toISOString().slice(0, 10) });
  const db = new DatabaseSync(path.join(S.data, 'layerholm.db'));
  try { db.prepare("UPDATE invoices SET is_test = 1, due_date = date('now', '+30 days') WHERE id = ?").run(invoice.id); } finally { db.close(); }
  return invoice.id;
}

await edgeSession('edge-first-user-', S, call, async (page, edge) => {
  page.edge = edge;
  await addedPrinter(page);
  await printWindow(page, edge);
  await wayBack(page);
  await exportButtons(page);
  await badgeNotice(page);
  const invoice = await testInvoice();
  await eachScreen(edge, async ({ tag, width }) => {
    const file = tag.replaceAll(' ', '-');
    await inView(page, tag, width, file);
    await open(page, 'settings?g=printer', '#prn-add');
    await page.check(tag, 'Einstellungen Drucker', width);
    await page.shot(`findings-settings-printer-${file}`);
    await open(page, 'ams', '#view a[href*="settings"]');
    await page.check(tag, 'AMS', width);
    await page.shot(`findings-ams-${file}`);
    await plateCount(page, tag, file);
    await plateGood(page, tag, file);
    await earlyDunning(page, invoice, tag, file);
  });
});
