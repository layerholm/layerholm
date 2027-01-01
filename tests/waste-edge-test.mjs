// Flush and prime tower in the window (feature "waste"): the fields when capturing, the line and the fields of a print, the card of the
// overview with the look-up of older prints, year and month review. Clicked in headless Edge at 375 px light and 1280 px dark
// (127.0.0.1 only; without Edge: skipped). Run: node tests/waste-edge-test.mjs
import fs from 'node:fs';
import path from 'node:path';
import { ok, setFeatures } from './helpers.mjs';
import { requireEdge, edgeSession, ownerServer, screenSize, APP_STARTED } from './edge-page.mjs';
import { zipBuild } from './zip-build.mjs';

requireEdge();
const GCODE = 'M83\nT0\nG1 X1 E10\n; FLUSH_START\nG1 E30\n; FLUSH_END\n; WIPE_TOWER_START\nG1 X2 E10\n; WIPE_TOWER_END';
const FILE = zipBuild([['Metadata/slice_info.config', '<config><plate><metadata key="index" value="1"/><filament id="1" type="PLA" color="#FFFFFF" used_g="50" '
  + 'used_m="16" used_for_object="true"/></plate></config>'], ['Metadata/plate_1.gcode', GCODE]]);
const { S, call } = await ownerServer();

/** Put a text into a field as typing does. @param {any} page @param {string} selector @param {string} text */
const fill = (page, selector, text) => page.inPage(`(() => { const el = document.querySelector('${selector}'); el.value = ${JSON.stringify(text)};
  el.dispatchEvent(new Event('input', { bubbles: true })); el.dispatchEvent(new Event('change', { bubbles: true })); })()`);
/** The stored positions of a print. @param {number} id */
const stored = async (id) => (await call('GET', `prints?id=${id}`))[0].items[0];

/** Line and fields of one print; values typed there are stored. @param {any} page @param {number} id @param {number} width */
async function printWindow(page, id, width) {
  await call('PUT', `prints/${id}`, { waste: [{ id: (await stored(id)).id, flush_g: 25, tower_g: 10 }] });
  ok(await page.open(`#printer?t=history&id=${id}`, "document.querySelector('[data-waste-line]')"), 'print window with the line');
  const line = String(await page.inPage("document.querySelector('[data-waste-line]').innerText")).replace(/\s+/g, ' ');
  ok(/15 g Teil, 35 g Abfall \(Spülung 25 g, Wischturm 10 g\), 0,70 € \(von Hand\)/.test(line), `line of the print (${line})`);
  await page.check('print', 'window', width);
  await page.shot(`waste-print-${width}`);
  await fill(page, '#modal [data-waste="flush_g"]', '12,5');
  await page.inPage("document.querySelector('#modal button[type=submit]').click()");
  ok(await page.waitFor("!document.querySelector('#modal[open]')"), 'saved, window closed');
  const item = await stored(id);
  ok(item.flush_g === 12.5 && item.tower_g === 10 && item.grams === 50, `typed value stored (${item.flush_g}, ${item.tower_g})`);
}

/** Overview card, look-up of older prints, both reviews. @param {any} page @param {number} width */
async function reports(page, width) {
  ok(await page.open('#analysis', "document.querySelector('[data-waste-card] #waste-scan')"), 'overview with the card');
  await page.inPage("(document.querySelector('[data-fold=\"analysis-prints\"]').open = true)"); // the card is in the folded part about the prints
  await page.inPage("document.querySelector('#waste-scan').click()");
  ok(await page.waitFor("/Drucken ergänzt|Druck ergänzt|keine Druckdatei|noch eine Druckdatei/.test(document.body.innerText)"), 'look-up reports its end');
  await page.check('overview', 'card', width);
  await page.inPage("document.querySelector('[data-waste-card]').scrollIntoView()");
  await page.shot(`waste-overview-${width}`);
  ok(await page.open('#year-review', "document.querySelector('[data-waste-card]')"), 'year review with the card');
  await page.check('year review', 'card', width);
  await page.shot(`waste-year-${width}`);
  ok(await page.open('#monthreview', `document.querySelector('[data-mropen="waste"]')`), 'month review with the card'); // the picture opens from the tile
  await page.check('month review', 'card', width);
  await page.shot(`waste-month-${width}`);
}

/** The two fields of the capture form are sent. @param {any} page @param {number} spool @param {number} width */
async function capture(page, spool, width) {
  ok(await page.open('#printer?t=record', `${APP_STARTED} && typeof pfPrintForm === 'function'`), 'capture page');
  await page.settled(); // the capture page draws itself after its requests; it must not overwrite the form
  await page.inPage("pfPrintForm('save', null)");
  ok(await page.waitFor("document.querySelector('#pf-save')"), 'form open');
  await page.inPage("document.querySelector('#pf-items [data-k]') || document.querySelector('#pf-add').click()");
  ok(await page.waitFor("document.querySelector('#pf-items [data-k=\"flush_g\"]')"), 'filament row with the two fields');
  await fill(page, '#pf-items [data-k="spool_id"]', String(spool));
  await fill(page, '#pf-items [data-k="grams"]', '20');
  await fill(page, '#pf-items [data-k="flush_g"]', '4');
  await fill(page, '#pf-name', `Form ${width}`);
  await page.inPage("document.querySelector('[data-res=\"good\"]')?.click()");
  await page.check('capture', 'form', width);
  await page.shot(`waste-form-${width}`);
  await page.inPage("window.confirm = () => true; document.querySelector('#pf-save').click()");
  ok(await page.waitFor("location.hash === '#prints' || location.hash.includes('history')"), 'saved');
  const made = (await call('GET', 'prints')).find((/** @type {any} */ p) => p.name === `Form ${width}`);
  ok(made?.items[0].flush_g === 4 && made.items[0].waste_source === 'hand', 'typed value of the form is stored as typed by hand');
}

try {
  await setFeatures(call, { waste: true });
  const spool = await call('POST', 'spools', { manufacturer: 'T', material: 'PLA', color: 'Weiß', weight_g: 1000, price: 20 });
  const folder = path.join(S.data, 'printfiles', 'Drucke');
  fs.mkdirSync(folder, { recursive: true });
  fs.writeFileSync(path.join(folder, 'turm.gcode.3mf'), FILE);
  const made = await call('POST', 'prints', { name: 'Turm', result: 'good', file_name: 'turm.gcode.3mf', delete_file: false, items: [{ spool_id: spool.id, grams: 50 }] });
  await edgeSession('edge-waste-', S, call, async (page, edge) => {
    for (const [width, theme] of [[375, 'light'], [1280, 'dark']]) {
      await screenSize(edge, width, 800);
      await edge.dispatch('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-color-scheme', value: theme }] });
      await printWindow(page, made.id, width);
      await reports(page, width);
      await capture(page, spool.id, width);
    }
  });
} catch (err) {
  ok(false, `Error: ${err.message}`);
  await S.stop();
}
