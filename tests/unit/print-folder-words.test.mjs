// The app names a network share only where there is one, and every job from the printer that is not booked can be recorded.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';

const PUBLIC = new URL('../../layerholm/public/', import.meta.url);
/** @param {string} file @returns {string} */
const read = (file) => fs.readFileSync(new URL(file, PUBLIC), 'utf8');

/**
 * Browser scripts with the few helpers they need.
 * @param {string} share state.share: samba, ha, none or '' (not read)
 * @returns {{ run: (code: string) => any, opened: any[] }}
 */
function browser(share) {
  /** @type {any[]} */
  const opened = [];
  /** @type {Array<() => void>} */
  const clicks = [];
  const button = { dataset: { jmanual: '7' }, /** Keep the listener. @param {string} _type @param {() => void} fn */ addEventListener: (_type, fn) => clicks.push(fn) };
  const ctx = vm.createContext({
    state: { share, printers: [], settings: {} }, location: { hostname: 'layerholm', hash: '' }, view: {}, ICON: { trash: '' }, ROUTES: {},
    document: { addEventListener() {} }, URLSearchParams, deviceMode: () => 'pc', esc: (/** @type {unknown} */ s) => String(s ?? ''), fmtNum: String, cssCol: String,
    pagesTimeHhmm: () => '08:00', pagesFmtDur: () => '1 h', fmtDate: String, localIsoDate: () => '2026-12-26', lockedClick: (/** @type {any} */ fn) => fn,
    $$: (/** @type {string} */ sel) => (sel === '[data-jmanual]' ? [button] : []), $: () => null,
    pfPrintForm: (/** @type {string} */ _mode, /** @type {any} */ src) => opened.push(src),
  });
  for (const file of ['legacy/old-names.js', 'terms.js', 'printer.js']) vm.runInContext(read(file), ctx, { filename: file });
  /** Run code in the page. @param {string} code */
  const run = (code) => vm.runInContext(code, ctx);
  return { opened, run: (code) => (code === 'click' ? clicks.forEach((fn) => fn()) : run(code)) };
}

test('the hint names an address only where there is a share', () => {
  assert.match(browser('samba').run('printerCaptureHintHtml()'), /Freigabe <b>\\\\layerholm\\druckdateien\\Drucke<\/b>/);
  assert.match(browser('ha').run('printerCaptureHintHtml()'), /Freigabe <b>\\\\layerholm\\share\\layerholm\\Drucke<\/b>/);
  for (const share of ['none', '']) {
    const { run } = browser(share);
    assert.doesNotMatch(run('printerCaptureHintHtml()'), /Freigabe|\\\\/, `share "${share}"`);
    assert.equal(run("termsPrintFolderHtml('Warteschlange')"), '<b>Warteschlange</b> im Druckordner');
  }
  assert.match(browser('samba').run("termsPrintFolderHtml('Warteschlange')"), /Netzlaufwerk <b>\\\\layerholm\\druckdateien\\Warteschlange</);
});

const JOB = { id: 7, name: 'Halter', state: 'FINISH', started_at: '2026-12-26T08:00:00Z', plate: null, plates: [], events: [], auto_reasons: [] };
const PLATE = { index: 1, name: 'Halter', filaments: [], duration_s: 60, weight_g: 5 };

test('a job can always be recorded: without a file, and with a file whose plate is missing', () => {
  const { run } = browser('none');
  /** Card of a job. @param {object} job @returns {string} */
  const card = (job) => run(`printerJobCardHtml(${JSON.stringify({ ...JOB, ...job })})`);
  assert.match(card({}), /data-jmanual="7">Ohne Datei erfassen</);
  assert.match(card({ can_fetch: true }), /data-jfetch="7">↻ Datei holen</);
  assert.doesNotMatch(card({ can_fetch: false }), /data-jfetch/);
  assert.match(card({ file_name: 'a.gcode.3mf' }), /data-jmanual="7">Von Hand erfassen</);
  assert.match(card({ file_name: 'a.gcode.3mf', plate: 3, plates: [PLATE] }), /data-jmanual="7">Von Hand erfassen</);
  const usable = card({ file_name: 'a.gcode.3mf', plate: 1, plates: [PLATE] });
  assert.match(usable, /class="item plate-pick"/);
  assert.doesNotMatch(usable, /data-jmanual/);
});

test('recording by hand keeps the file with the print', () => {
  const { run, opened } = browser('none');
  run(`printerWirePrintStartJobs('save', [${JSON.stringify({ ...JOB, file_name: 'a.gcode.3mf' })}])`);
  run('click');
  assert.equal(opened[0].file, 'a.gcode.3mf');
  assert.equal(opened[0].job.id, 7);
});

// source guard: the words stand in many texts; "Freigabe" is meant for a real share, a target on a NAS, the router or a right
test('no text calls the print folder a share', () => {
  const wrong = /[Ii]n die Freigabe“|📂 In die Freigabe|Dateien? (in|aus) der Freigabe|Druckdateien (in der|\(|aus der Netzwerk)Freigabe|Freigabe \(Druckdateien\)/;
  for (const file of fs.readdirSync(PUBLIC).filter((f) => f.endsWith('.js'))) assert.doesNotMatch(read(file), wrong, file);
  for (const file of ['docs/handbook.md', 'docs/setup.md', 'layerholm/INSTALLATION.md', 'layerholm/OPERATION.md']) {
    assert.doesNotMatch(fs.readFileSync(new URL(`../../${file}`, import.meta.url), 'utf8'), wrong, file);
  }
});
