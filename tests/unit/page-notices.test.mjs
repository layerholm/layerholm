// What the pages say: refused uploads stay readable after the loop, the answer of "put into the share", the address in the QR
// dialog, the costs of a repair, and the line top right that belongs to the page. The real functions of public/ in a VM.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import { iconHtml } from './browser-source.mjs';

/** Source of the named top level functions of a page script. @param {string} file @param {...string} names */
function functions(file, ...names) {
  const code = fs.readFileSync(new URL(`../../layerholm/public/${file}`, import.meta.url), 'utf8').replace(/\r\n/g, '\n');
  return names.map((name) => {
    const found = new RegExp(`^(async )?function ${name}\\b[\\s\\S]*?^}$`, 'm').exec(code);
    assert.ok(found, `${file}: ${name}`); // source guard: the function is cut out of the file and then run
    return found[0];
  }).join('\n');
}
/** Escape like the app, enough for these texts. */
const esc = (/** @type {unknown} */ s) => String(s).replace(/</g, '&lt;');

test('library upload: every refused file is named after the loop', async () => {
  const windows = /** @type {any[]} */ ([]), toasts = /** @type {string[]} */ ([]);
  const ctx = vm.createContext({ iconHtml, esc, $: () => ({}), renderLibrary: Boolean, libraryCurrentFolder: () => '', libraryUi: {}, prompt: () => '',
    formOpenModal: (w) => windows.push(w), toast: (t) => toasts.push(t), inputValue: () => '',
  });
  vm.runInContext(functions('forms.js', 'formShowRejected'), ctx);
  vm.runInContext(functions('library.js', 'libraryUploadAll'), ctx);
  /** Stand-in: only good.stl is accepted. */
  ctx.libraryUploadOne = async (file, position, target) => {
    if (file.name === 'good.stl') return true;
    target.rejected.push(`${file.name}: broken`);
    return false;
  };
  await ctx.libraryUploadAll([{ name: 'a.stl' }, { name: 'good.stl' }, { name: 'b.stl' }]);
  assert.equal(windows.length, 1);
  assert.match(windows[0].title, /2 Dateien/);
  assert.match(windows[0].body, /a\.stl: broken[\s\S]*b\.stl: broken/);
});

test('the queue, profile and mail uploads end in the same window', async () => {
  const shown = /** @type {string[][]} */ ([]);
  /** Upload stand-in: only good.* is accepted. */
  const upload = async (file) => { if (!file.name.startsWith('good')) throw new Error('broken'); return { ids: [1], imported: 1 }; };
  const ctx = vm.createContext({ iconHtml, formShowRejected: (lines) => shown.push([...lines]), queueUploadFile: upload, profImportFile: upload, mailFileToB64: upload,
    mailSubmitPayloads: Boolean, MAIL_MAX_FILE_BYTES: 10, $: () => ({}), location: { hash: '' }, toast: Boolean, queueRerender: Boolean });
  const code = [functions('queue.js', 'queueUpload'), functions('profile.js', 'profImportFiles', 'profSettingsImportFiles'), functions('mail.js', 'mailTakeFiles')];
  vm.runInContext(code.join('\n'), ctx);
  const files = [{ name: 'a.eml', size: 1, type: '' }, { name: 'good.eml', size: 1, type: '' }, { name: 'b.eml', size: 1, type: '' }];
  await ctx.queueUpload({ target: { files } });
  await ctx.profImportFiles(files);
  await ctx.profSettingsImportFiles(files);
  await ctx.mailTakeFiles(files);
  assert.equal(shown.length, 4);
  for (const lines of shown) assert.deepEqual(lines, ['a.eml: broken', 'b.eml: broken']);
});

test('put into the share: already there, new, or under another name', () => {
  const ctx = vm.createContext({ iconHtml });
  vm.runInContext(functions('forms.js', 'formShareText'), ctx);
  assert.equal(ctx.formShareText({ file: 'a.stl', present: true, renamed: false }), 'Liegt schon im Druckordner: a.stl');
  assert.equal(ctx.formShareText({ file: 'a.stl', present: false, renamed: false }), 'Liegt im Druckordner: a.stl');
  assert.match(ctx.formShareText({ file: 'a (2).stl', present: false, renamed: true }), /a \(2\)\.stl.*andere Datei/);
});

test('QR dialog: shows the address and warns only for an address of this computer', () => {
  let base = '';
  const ctx = vm.createContext({ iconHtml, esc, qrBase: () => base, jumpLinkHtml: (text, group, field) => `<a href="#settings?g=${group}&f=${field}">${text}</a>` });
  vm.runInContext(functions('qr-print.js', 'qrBaseHintHtml'), ctx);
  for (const [address, warns] of [['HTTP://LOCALHOST:8321', true], ['HTTP://127.0.0.1:8321', true], ['HTTP://[::1]', true], ['HTTP://LAGER.LOCAL:8321', false],
    ['HTTP://192.168.1.5', false], ['HTTPS://LOCALHOST.EXAMPLE.ORG', false]]) {
    base = String(address);
    const html = ctx.qrBaseHintHtml();
    assert.ok(html.includes(String(address)) && html.includes('#settings?g=stock&f=qr-base'), `${address}: address and link`);
    assert.equal(html.includes('qr-base-local'), warns, `${address}: warning`);
  }
});

test('repair list: parts and further costs named, the amount is their sum', () => {
  const ctx = vm.createContext({ iconHtml, esc, fmtEur: (n) => `${n.toFixed(2)} €`, fmtDate: (d) => d, repWarrantyText: () => '', repSuchText: () => '',
    repTicketHtml: () => '', REP_ICON: {}, REP_DRAWING: {}, iconHtml });
  vm.runInContext(functions('repair.js', 'repCostsText', 'repCardHtml'), ctx);
  const html = ctx.repCardHtml({ id: 1, status: 'ok', parts: [{ price: 6, qty: 2 }], cost: 5 }, { ok: 'Wieder OK' });
  assert.match(html, /1 Ersatzteil 12\.00 € · weitere Kosten 5\.00 €/);
  assert.match(html, /class="price">17\.00 €</);
});

test('a page without a line top right does not keep the previous one', () => {
  // source guard: route() touches the whole page; only the order "clear, then draw" is held here
  assert.match(functions('router.js', 'route'), /routerSetTopinfo\(''\)[\s\S]*await fn\(/);
});

test('QR lids: a ticked hot spool with normal lids shows the warning, the button switches to heat-resistant lids', () => {
  const heat = { checked: false }, warn = { hidden: true }, handlers = /** @type {Record<string, Function>} */ ({});
  let ticked = 0;
  /** A box of the form that records its listener. @param {string} id */
  const box = (id) => ({ addEventListener: (event, fn) => { handlers[id] = fn; } });
  const ctx = vm.createContext({ iconHtml, inputEl: () => heat, stockPlaceName: (/** @type {any} */ s) => s.location || '', stockUnitTitle: (/** @type {any} */ u) => u.name,
    $: (selector) => (selector === '#lid-hotwarn' ? warn : box('fix')),
    $$: (selector) => (selector.includes(':checked') ? Array(ticked).fill(null) : [box('tick')]) });
  vm.runInContext(functions('qr-print.js', 'qrWireCapsHot'), ctx);
  ctx.qrWireCapsHot({});
  ticked = 1;
  handlers.tick();
  assert.equal(warn.hidden, false);
  handlers.fix();
  assert.ok(heat.checked && warn.hidden);
  Object.assign(ctx, { esc, stockHotDry: () => true, dot: () => '', spoolDot: () => '', stockSpoolTitle: () => 'ASA', stockSpoolNo: () => 'Rolle 1', SPOOL_STATUS: {} });
  vm.runInContext(functions('qr-print.js', 'qrCapsCandidateHtml'), ctx);
  assert.match(ctx.qrCapsCandidateHtml({ id: 1 }, ''), /data-hot/);
});
