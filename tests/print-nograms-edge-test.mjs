// History in the browser: the filter „Ohne Gramm“, its buttons, the window that suggests the grams of the print file, the mark of a print at
// recording and in its dialog; phone and desktop, light and dark.
import './offline.mjs';
import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { ok } from './helpers.mjs';
import { ownerServer, requireEdge, edgeSession, userActions } from './edge-page.mjs';
import { eachScreen } from './edge-cdp.mjs';
import { testGcode } from './fake-moonraker.mjs';
import { spoolCreate } from './mqtt-stub.mjs';

requireEdge();
const { S, call } = await ownerServer();
const spool = await spoolCreate(async (...a) => ({ body: await call(...a) }), { manufacturer: 'Acme', color: 'Rot', color_hex: '#ff0000' });
const day = new Date().toISOString().slice(0, 10);
/** Record a print. @param {string} name @param {object} [extra] */
const record = (name, extra = {}) => call('POST', 'prints', { name, date: day, duration_s: 3723, items: [{ spool_id: spool.id, grams: 100 }], ...extra });
await record('Halter', { result: 'good' });
await record('Testwürfel', { result: 'failed', mark: 'test' });
const bare = (await record('Kabelclip für die Werkbank unter dem Fenster', { items: [{ spool_id: spool.id, grams: 0 }] })).id;
await record('Deckel', { items: [] });
fs.mkdirSync(path.join(S.data, 'archive'), { recursive: true });
fs.writeFileSync(path.join(S.data, 'archive', 'Kabelclip.gcode'), testGcode(0.4));
const db = new DatabaseSync(path.join(S.data, 'layerholm.db'));
db.prepare('UPDATE prints SET file_name = ? WHERE id = ?').run('Kabelclip.gcode', bare);
db.close();

/** Grams of the spool as the server has them. */
const rest = async () => (await call('GET', 'spools')).find((/** @type {any} */ s) => s.id === spool.id).remaining_g;
const ROWS = `document.querySelectorAll('#view [data-pid]').length`;

/** The chip, the filtered rows and the pill of the marked print. @param {any} page @param {any} edge */
async function looked(page, edge) {
  await eachScreen(edge, async ({ tag, width }) => {
    const file = tag.replaceAll(' ', '-');
    await page.open('#printer?t=history', `document.querySelector('[data-df="nograms"]')`);
    await page.inPage(`document.querySelector('[data-df="nograms"].on')?.click()`); // the filter of the screen before is remembered
    await page.waitFor(`${ROWS} === 4`);
    ok(await page.inPage(`document.querySelector('[data-df="nograms"]').textContent`) === 'Ohne Gramm 2', `${tag}: chip with the count`);
    ok(await page.inPage(`/Testdruck/.test(document.querySelector('#view').innerText)`), `${tag}: the marked print says so`);
    await page.check(tag, 'history', width);
    await page.shot(`history-${file}`);
    await page.open('#printer?t=history&f=nograms', `document.querySelector('#view [data-gok]')`);
    ok(await page.inPage(ROWS) === 2, `${tag}: the link from the help shows the two`);
    await page.check(tag, 'filtered', width);
    await page.shot(`nograms-${file}`);
    await page.inPage(`document.querySelector('[data-gfile="${bare}"]').click()`);
    await page.waitFor(`document.querySelector('#pg-checks')`);
    await page.settled();
    await page.check(tag, 'suggestion window', width);
    await page.shot(`suggestion-${file}`);
    await page.inPage(`document.querySelector('#modal dialog, dialog[open]').close()`);
  });
}

/** Book the suggestion, take it back, say „Braucht keins“. @param {any} page */
async function clicked(page) {
  const { run } = userActions(() => page);
  await page.open('#printer?t=history&f=nograms', `document.querySelector('#view [data-gfile]')`);
  const before = await rest();
  await run(`document.querySelector('[data-gfile="${bare}"]').click()`);
  await page.waitFor(`document.querySelector('#pg-checks')`);
  ok(await rest() === before, 'the window books nothing by itself');
  ok(await page.inPage(`document.querySelector('[name="pg_grams0"]').value`) === '12,5', 'suggests the grams of the file');
  await run(`document.querySelector('dialog[open] form').requestSubmit()`);
  await page.waitFor(`${ROWS} === 1`);
  ok(await rest() === before - 12.5, 'booked after the confirmation');
  await run(`[...document.querySelectorAll('button')].find((b) => b.textContent === 'Rückgängig').click()`);
  await page.waitFor(`${ROWS} === 2`);
  ok(await rest() === before, 'and taken back');
}

/** „Filament nachtragen“, the mark in the dialog, „Braucht keins“ until none is left. @param {any} page */
async function completed(page) {
  const { run } = userActions(() => page);
  await run(`document.querySelector('[data-gadd="${bare}"]').click()`);
  await page.waitFor(`document.querySelector('dialog[open] [name="add_spool"]')`);
  ok(await page.inPage(`document.activeElement?.matches('[name="add_spool"] + .spool-pick')`), '„Filament nachtragen“ leads to the field');
  ok(await page.inPage(`!!document.querySelector('#pd-grams') && document.querySelector('dialog[open] [name="mark"]').value === ''`), 'box and select in the dialog');
  await page.shot('dialog-desktop');
  await run(`(() => { const d = document.querySelector('dialog[open]'); d.querySelector('[name="mark"]').value = 'aborted'; d.querySelector('form').requestSubmit(); })()`);
  await page.waitFor(`/Absichtlich abgebrochen/.test(document.querySelector('#view').innerText)`);
  ok((await call('GET', `prints?id=${bare}`))[0].mark === 'aborted', 'mark saved from the dialog');
  for (const left of [1, 0]) {
    await run(`document.querySelector('#view [data-gok]').click()`);
    await page.waitFor(left ? `${ROWS} === ${left}` : `!document.querySelector('[data-df="nograms"]')`);
  }
  ok(await page.inPage(`location.hash`) === '#printer?t=history' && await page.inPage(ROWS) === 4, 'none left: back to all prints, the chip is gone');
}

/** The mark at recording. @param {any} page */
async function recorded(page) {
  const { run, type } = userActions(() => page);
  await page.open('#printer?t=history', `document.querySelector('#view [data-pid]')`);
  await run(`pfPrintForm('save', null)`);
  await page.waitFor(`document.querySelector('#pf-mark')`);
  await type('#pf-name', 'Probeteil');
  await run(`document.querySelector('#pf-mark').value = 'test'`);
  await page.shot('record-desktop');
  const choices = await page.inPage(`[...document.querySelector('#pf-mark').options].map((o) => o.textContent).join('|')`);
  ok(choices === 'Normaler Druck|Testdruck|Absichtlich abgebrochen', 'the choices');
}

/** The answer „Warum fehlen die Gramm?“ in the help, with its way to the filter. @param {any} page @param {any} edge */
async function helped(page, edge) {
  const answer = `[...document.querySelectorAll('.help-faq')].find((d) => d.querySelector('summary').textContent.includes('Warum fehlen die Gramm?'))`;
  await eachScreen(edge, async ({ tag, width }) => {
    await page.open('#help', `document.querySelector('#help-q')`);
    await page.inPage(`(() => { const q = document.querySelector('#help-q'); q.value = 'warum fehlen die gramm'; q.dispatchEvent(new Event('input', { bubbles: true })); })()`);
    await page.waitFor(`document.querySelectorAll('.help-faq').length <= 12 && ${answer}`); // the search result, not the whole list
    await page.inPage(`${answer}.open = true`);
    await page.check(tag, 'help answer', width);
    await page.shot(`help-${tag.replaceAll(' ', '-')}`);
    await page.inPage(`${answer}.querySelector('.help-go a').click()`);
    await page.waitFor(`location.hash.startsWith('#printer') && document.querySelector('[data-df="nograms"].on')`);
    ok(await page.inPage(ROWS) === 2, `${tag}: the answer leads to the prints without grams`);
  });
}

await edgeSession('edge-nograms-', S, call, async (page, edge) => {
  await helped(page, edge);
  await looked(page, edge);
  await clicked(page);
  await completed(page);
  await recorded(page);
});
