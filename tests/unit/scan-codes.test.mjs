// Producer and reader together: the codes come from the label generators of the app, are drawn as they are printed, read with the QR
// reader of the app (public/vendor/jsQR.js) and then handed to every way of scanning. A new kind of label without a reader turns this red.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { DatabaseSync } from 'node:sqlite';
import { fileURLToPath } from 'node:url';
import { source, loadScripts, cut } from './browser-source.mjs';
import { labelSvg, createPartLabels, printerLabelSvg } from '../../layerholm/lib/labels/spool-labels.js';
import { createLabelSheet } from '../../layerholm/lib/labels/label-sheet.js';
import { createCompartmentLabels } from '../../layerholm/lib/labels/compartment-labels.js';
import { capParts } from '../../layerholm/lib/library/lid-geometry.js';
import { previewSvg } from '../../layerholm/lib/labels/preview-svg.js';
import { parseQrLink, qrLink, qrLinkScript } from '../../layerholm/lib/util/qr-link.js';
import { redirectQrCode } from '../../layerholm/lib/http/public-pages.js';
import { createNfc } from '../../layerholm/lib/labels/nfc.js';
import { slipPrintHtml } from '../../layerholm/lib/billing/job-slip-print.js';

const APP = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..', 'layerholm');
const BASE = 'HTTP://LAGER.LOCAL:3000';
const PIXELS_PER_UNIT = 12;

/** The QR reader of the app. @returns {any} */
function loadJsQr() {
  const self = /** @type {any} */ ({});
  vm.runInNewContext(source('vendor/jsQR.js'), { self });
  return self.jsQR;
}
const jsQR = loadJsQr();

/** Attributes of an SVG tag. @param {string} tag @returns {Record<string, string>} */
const attributes = (tag) => Object.fromEntries([...tag.matchAll(/([\w-]+)="([^"]*)"/g)].map((m) => [m[1], m[2]]));

/** Black areas of one SVG tag as polygons (rect, polygon, path of squares). @param {string} tag @returns {number[][][]} */
function shapes(tag) {
  const a = attributes(tag);
  if (tag.startsWith('<rect') && (!a.fill || a.fill === '#000') && a.width && !a.stroke) {
    const x = Number(a.x || 0), y = Number(a.y || 0), w = Number(a.width), h = Number(a.height);
    return [[[x, y], [x + w, y], [x + w, y + h], [x, y + h]]];
  }
  if (tag.startsWith('<polygon') && a.fill === '#000') return [a.points.trim().split(' ').map((p) => p.split(',').map(Number))];
  if (!tag.startsWith('<path') || a.fill !== '#000') return [];
  return [...a.d.matchAll(/M([\d.]+) ([\d.]+)h1v1h-1z/g)].map(([, x, y]) => shapes(`<rect x="${x}" y="${y}" width="1" height="1"/>`)[0]);
}
/** Is the point inside the polygon (ray to the right)? @param {number[][]} points @param {number} x @param {number} y @returns {boolean} */
function isInside(points, x, y) {
  let inside = false;
  points.forEach(([x1, y1], i) => {
    const [x2, y2] = points[(i + 1) % points.length];
    if ((y1 > y) !== (y2 > y) && x < (x2 - x1) * (y - y1) / (y2 - y1) + x1) inside = !inside;
  });
  return inside;
}
/** Paint a convex polygon black (the shapes of the labels are rectangles and thin polygons). */
function paint(image, width, points) {
  const xs = points.map((p) => p[0]), ys = points.map((p) => p[1]);
  const left = Math.max(0, Math.floor(Math.min(...xs))), wide = Math.min(width, Math.max(...xs)) - left, top = Math.floor(Math.min(...ys));
  for (let n = 0; n < Math.ceil(wide) * Math.ceil(Math.max(...ys) - top); n++) {
    const px = left + (n % Math.ceil(wide)), py = top + Math.floor(n / Math.ceil(wide));
    if (px < width && isInside(points, px + 0.5, py + 0.5)) image.fill(0, (py * width + px) * 4, (py * width + px) * 4 + 3);
  }
}
/** Draw a label like the printer and read its QR code. @param {string} svg @returns {string} text in the code */
function readLabel(svg) {
  const [, , w, h] = /viewBox="([^"]+)"/.exec(svg)[1].split(' ').map(Number);
  const margin = 4 * PIXELS_PER_UNIT, width = Math.round(w * PIXELS_PER_UNIT) + 2 * margin, height = Math.round(h * PIXELS_PER_UNIT) + 2 * margin;
  const image = new Uint8ClampedArray(width * height * 4).fill(255);
  let dx = 0, dy = 0, k = 1;
  for (const tag of svg.match(/<\/?(g|rect|polygon|path)\b[^>]*>/g)) {
    const move = /translate\(([\d.]+) ([\d.]+)\) scale\(([\d.]+)\)/.exec(tag);
    if (move) [dx, dy, k] = move.slice(1).map(Number);
    if (tag === '</g>') [dx, dy, k] = [0, 0, 1];
    for (const points of shapes(tag)) paint(image, width, points.map(([x, y]) => [margin + (dx + x * k) * PIXELS_PER_UNIT, margin + (dy + y * k) * PIXELS_PER_UNIT]));
  }
  const found = jsQR(image, width, height);
  assert.ok(found, `kein QR-Code lesbar in ${svg.slice(0, 120)}`);
  return found.data;
}

/** Answer of a route that writes its body itself. @returns {any} */
function answer() {
  /** Stand-ins for what the page offers. */
  return { body: '', writeHead() { }, end(text) { this.body = text; }, setHeader() { } };
}

/** Database with one of everything that gets a label. @returns {DatabaseSync} */
function stock() {
  const db = new DatabaseSync(':memory:');
  db.exec(`CREATE TABLE parts (id INTEGER PRIMARY KEY, name TEXT, category TEXT, location TEXT, min REAL, unit TEXT);
    INSERT INTO parts VALUES (5, 'Schrauben M3', '', '', NULL, 'Stück');
    CREATE TABLE label_map (code TEXT PRIMARY KEY, location TEXT);
    CREATE TABLE print_items (print_id INTEGER, spool_id INTEGER, label TEXT, grams REAL);
    CREATE TABLE spools (id INTEGER PRIMARY KEY, material TEXT, color TEXT, color_hex TEXT, more_colors TEXT, manufacturer TEXT);
    CREATE TABLE plates (id INTEGER PRIMARY KEY, name TEXT);`);
  return db;
}
const SPOOLS = { 1: { id: 1, cap_no: 1, manufacturer: 'M', material: 'PLA', color: 'Rot' }, 4: { id: 4, manufacturer: 'M', material: 'PLA', color: 'Blau' } };

/** SVGs of the label sheet. @param {DatabaseSync} db @param {string} query @returns {string[]} */
function sheet(db, query) {
  /** Stand-ins for what the page offers. */
  const x = /** @type {any} */ ({ db, HttpError: Error, send() { }, getRow: (_t, id) => SPOOLS[id], qrBase: () => BASE });
  const res = answer(), url = new URL(`http://x/api/labels/sheet.html?${query}`);
  createLabelSheet(x, { varietyIdOf: () => 1 }).handleRoutes({ method: 'GET' }, res, 'sheet.html', url);
  return res.body.match(/<svg[\s\S]*?<\/svg>/g);
}

/** Preview of a shelf label from its route. @param {DatabaseSync} db @param {string} code @returns {string} */
function shelfPreview(db, code) {
  let svg = '';
  /** Stand-ins for what the page offers. */
  const x = /** @type {any} */ ({ db, HttpError: Error, qrBase: () => BASE, capHole: () => undefined, sendSvg: (_res, text) => { svg = text; } });
  const url = new URL(`http://x/api/labels/preview.svg?kind=compartment&mount=flat&codes=${code}`);
  createCompartmentLabels(x, /** @type {any} */ ({})).previewLabel(/** @type {any} */ ({ req: {}, res: {}, url }));
  return svg;
}
/** Preview of a QR lid from the same route. @param {DatabaseSync} db @param {number} no @returns {string} */
function lidPreview(db, no) {
  let svg = '';
  /** Stand-ins for what the page offers. */
  const x = /** @type {any} */ ({ db, HttpError: Error, qrBase: () => BASE, capHole: () => undefined, sendSvg: (_res, text) => { svg = text; } });
  const url = new URL(`http://x/api/labels/preview.svg?kind=lid&no=${no}`);
  createCompartmentLabels(x, /** @type {any} */ ({})).previewLabel(/** @type {any} */ ({ req: {}, res: {}, url }));
  return svg;
}

/** Every printed label of the app with what its code has to mean. @returns {[string, string, string][]} name, kind, text read from the drawn label */
function printedLabels() {
  const db = stock();
  const part = createPartLabels(/** @type {any} */ ({ db })).partLabelSvg({ id: 9, name: 'Teil', date: '2026-12-01' }, BASE);
  const made = [
    ['Rollen-Etikett mit Deckel', 'R:1', labelSvg(SPOOLS[1], BASE)],
    ['Rollen-Etikett ohne Deckel', 'S:4', labelSvg(SPOOLS[4], BASE)],
    ['Teile-Etikett', 'D:9', part],
    ['Bogen Rolle mit Deckel', 'R:1', sheet(db, 'kind=spool&ids=1')[0]],
    ['Bogen Rolle ohne Deckel', 'S:4', sheet(db, 'kind=spool&ids=4')[0]],
    ['Bogen Kleinteil', 'P:5', sheet(db, 'kind=part&ids=5')[0]],
    ['Bogen Fach', 'F:1-03', sheet(db, 'kind=compartment&ids=1-03')[0]],
    ['Fachschild', 'F:1-03', shelfPreview(db, '1-03')],
    ['Fachschild mit Buchstaben', 'F:E-12', shelfPreview(db, 'E-12')],
    ['QR-Deckel', 'R:1', lidPreview(db, 1)],
    ['Drucker-Aufkleber', 'G:2', printerLabelSvg({ id: 2, name: 'Werkstatt', model: 'P1S' }, BASE)],
    ['QR-Deckel dreistellig', 'R:901', previewSvg(capParts({ url: qrLink(BASE, 'R', 901), text: '901' }), { round: true })],
  ];
  made.push(['Auftragszettel', 'J:7', slipCode(7)]);
  return made.map(([name, means, svg]) => [name, means, readLabel(svg)]);
}

/** The code on the printed job slip of a project. @param {number} id @returns {string} its SVG */
function slipCode(id) {
  const view = { project: { id, name: 'Auftrag', due_date: null }, parts: [], stock: [], steps: [], shipping: { carrier: null, shipped_on: null } };
  return slipPrintHtml([view], BASE).match(/<svg[\s\S]*?<\/svg>/)[0];
}

const LABELS = printedLabels();
/** Old labels that are already stuck on things: written here by hand on purpose. */
const OLD = [['alt Deckel', 'R:1', 'HTTP://LAGER.LOCAL:3000/R/1'], ['alt Fach', 'F:1-03', 'HTTP://LAGER.LOCAL:3000/F/1-03'],
  ['alt Sorte', 'T:12', 'HTTP://LAGER.LOCAL:3000/T/12'], ['alt Druck', 'D:9', 'http://lager.local:3000/d/9'], ['alt Rolle', 'S:4', '/S/4?x=1'],
  ['Chip-Text', 'R:1', '  http://lager.local:3000/r1#a\r\n'], ['Variante Kurzform', 'T:12', 'http://lager.local/T12/'],
  // small-part labels printed up to 21.12.2026 carry the old page name, on the label sheet in capital letters
  ['alt Kleinteil', 'P:5', 'HTTP://LAGER.LOCAL:3000/#KLEINTEILE?ID=5'], ['alt Kleinteil auf Chip', 'P:5', 'http://lager.local:3000/#kleinteile?id=5']];
const ALL = [...LABELS, ...OLD];
const PAGES = { R: 'lid?no=', S: 'spool?id=', T: 'variety?id=', D: 'prints?id=', F: 'compartment?code=', P: 'small-parts?id=', G: 'printer?t=live&at=device&p=', J: 'slip?id=' };
/** "R:1" → parts. @param {string} means @returns {{ kind: string, value: string }} */
const expected = (means) => ({ kind: means.split(':')[0], value: means.split(':')[1] });

test('jedes gedruckte Etikett trägt den Code, den die gemeinsame Funktion versteht', () => {
  for (const [name, means, text] of ALL) {
    const link = parseQrLink(text);
    assert.equal(link && `${link.kind}:${link.value.toUpperCase()}`, means, `${name}: ${text}`);
  }
});

test('der Browser liest mit genau derselben Funktion (/gen/rules.js)', () => {
  const ctx = vm.createContext({});
  vm.runInContext(qrLinkScript(), ctx);
  for (const [name, , text] of ALL) assert.deepEqual({ ...ctx.parseQrLink(text) }, parseQrLink(text), name);
});

/** Run scripts of public/ with the shared reader. @param {string[]} files @param {Record<string, any>} globals @returns {any} */
function browser(files, globals) {
  return loadScripts(files, { parseQrLink, ...globals });
}

test('Scan-Knopf oben und Foto öffnen die Seite zu jedem Etikett', async () => {
  for (const [name, means, text] of ALL) {
    const location = { hash: '' }, said = [];
    const ctx = browser(['scan.js'], { location, window: {}, document: {}, toast: (m) => said.push(m), feat: () => true });
    ctx.scanReadCodeFromFile = async () => ({ kind: 'qr', value: text });
    await ctx.scanHandleScannedPhoto({});
    const { kind, value } = expected(means);
    assert.equal(location.hash.toUpperCase(), `#${PAGES[kind]}${value}`.toUpperCase(), `${name}: ${said.join()}`);
  }
});

test('Handscanner: Tastenfolge jedes Etiketts wird als Link erkannt, auch mit langer Adresse', async () => {
  const long = qrLink(`HTTP://${'SEHR-LANGER-NAME.'.repeat(5)}BEISPIEL.DE:8443`, 'R', 1);
  assert.ok(long.length > 80, 'the example is longer than a barcode');
  for (const [name, , text] of [...ALL, ['lange Adresse', 'R:1', long]]) {
    const opened = [], keys = [];
    /** Stand-ins for what the page offers. */
    const ctx = browser(['usb-scanner.js'], { location: { hash: '#stock' }, document: { addEventListener: (_t, f) => keys.push(f) }, toast() { }, fail(e) { throw e; },
      feat: () => true, scanOpenScanned: (t) => opened.push(t) });
    ctx.usbscanWire();
    const code = text.trim().replace(/\r\n$/, '');
    let at = 1000;
    /** Stand-ins for what the page offers. */
    for (const key of [...code, 'Enter']) keys[0]({ key, timeStamp: (at += 5), target: {}, preventDefault() { }, stopPropagation() { } });
    await new Promise((r) => setTimeout(r, 0));
    assert.deepEqual(opened, [code], name);
  }
});

test('NFC: jeder Link als Text- und als Adress-Eintrag wird gelesen', () => {
  const ctx = browser(['nfc.js'], { TextDecoder });
  for (const [name, , text] of ALL) {
    for (const recordType of ['url', 'text']) {
      assert.equal(ctx.nfcParseRecords([{ recordType, data: new TextEncoder().encode(text) }]).url, text, `${name} als ${recordType}`);
    }
  }
});

/** Stocktaking page with a record of what a scan did. @returns {{ ctx: any, log: any[][], work: any }} */
function stocktaking() {
  const log = /** @type {any[][]} */ ([]), spool = (id) => ({ id, status: 'opened', location: 'Regal' });
  /** Lid behind a path. @param {string} p */
  const caps = (p) => ({ no: Number(p.split('/')[1]), spool: spool(1) });
  const ctx = browser(['scan.js', 'stocktaking.js'], {
    window: {}, document: {},
    PAGES_NO_BREAK_SPACE: ' ', feat: () => true, toast: (m) => log.push(['said', m]), fail: (e) => log.push(['error', e.message]),
    api: async (_m, p) => (p.startsWith('caps/') ? caps(p) : [spool(1), spool(4)]), state: { spools: [] }, stockSpoolTitle: (s) => `Rolle ${s.id}`,
  });
  Object.assign(ctx, { scanPickPhoto: async () => ({ name: 'a.jpg' }), scanResolveCompartmentLocation: async (code) => ({ name: `Ort ${code}` }) });
  ctx.invMarkSpool = async (_c, s) => log.push(['tick', s.id]);
  ctx.invStartAt = (_all, loc) => log.push(['start', loc]);
  /** Stand-ins for what the page offers. */
  return { ctx, log, work: { inv: { loc: 'Regal', expected: [], found: [] }, byId: new Map(), save() { }, isNone: () => false, atLoc: () => true } };
}
/** What one code has to do during a stocktaking. @param {string} means @param {any[][]} log @param {string} name */
function checkCounted(means, log, name) {
  const { kind, value } = expected(means);
  if (kind === 'R' || kind === 'S') { assert.deepEqual(log.filter((l) => l[0] === 'tick'), [['tick', kind === 'R' ? 1 : Number(value)]], `${name}: ${log}`); return; }
  const said = log.filter((l) => l[0] === 'said').map((l) => l[1]).join();
  assert.ok(/Etikett/.test(said) && !/Kein Layerholm-Code/.test(said), `${name}: ${said}`);
}

test('Inventur: „Rolle scannen“, „Mehrere Fotos“, Handscanner und Tippfeld verstehen jedes Etikett', async () => {
  const cases = ALL.flatMap((label) => ['one', 'many', 'usb', 'field'].map((way) => ({ label, way })));
  for (const { label: [name, means, text], way } of cases) {
      const { ctx, log, work } = stocktaking();
      ctx.scanReadCodeFromFile = async () => ({ kind: 'qr', value: text });
      ctx.invReadCode = ctx.scanReadCodeFromFile;
      ctx.inputValue = () => text.trim().toUpperCase();
      if (way === 'one') await ctx.invScanSpool(work);
      if (way === 'many') await ctx.invScanOnePhoto(work, {});
      if (way === 'usb') await ctx.invHandleCode(work, { kind: 'qr', value: text });
      /** Stand-ins for what the page offers. */
      if (way === 'field') await ctx.invSubmitTypedCode(work, { preventDefault() { } });
      checkCounted(means, log, `${name} (${way})`);
  }
});

test('Inventur-Start: jedes Fach-Etikett startet das Fach, andere nicht', async () => {
  for (const [name, means, text] of ALL) {
    const { ctx, log } = stocktaking();
    ctx.invReadCode = async () => ({ kind: 'qr', value: text });
    await ctx.invScanShelfLabel([]);
    const { kind, value } = expected(means);
    assert.deepEqual(log.filter((l) => l[0] === 'start').map((l) => l[1].toUpperCase()), kind === 'F' ? [`ORT ${value}`] : [], `${name}: ${log}`);
  }
});

test('„Deckel scannen“ an der Rolle nimmt jeden Deckel-Code an und sonst keinen', async () => {
  for (const [name, means, text] of ALL) {
    const assigned = [], said = [];
    const ctx = vm.createContext({ parseQrLink, scanPickPhoto: async () => ({}), scanReadQrFromFile: async () => text, toast: (m) => said.push(m),
      /** No window is open here. */
      formModal: { close() {} },
      /** Stand-ins for what the page offers. */
      fail(e) { throw e; } });
    vm.runInContext(cut(source('forms.js'), 'function formOwnWindow') + cut(source('spool-actions.js'), 'async function spoolScanCapForSpool'), ctx);
    /** Stand-ins for what the page offers. */
    ctx.spoolAssignCapTo = async (no) => { assigned.push(no); return true; };
    await ctx.spoolScanCapForSpool({}, () => { });
    const { kind, value } = expected(means);
    assert.deepEqual(assigned, kind === 'R' ? [Number(value)] : [], `${name}: ${said.join()}`);
  }
});

test('Server: Kamera-Aufruf wird weitergeleitet, die Pforte für Chips findet das Ziel', () => {
  const db = new DatabaseSync(':memory:');
  db.exec(`CREATE TABLE label_map (code TEXT, location TEXT); CREATE TABLE sorts (id INTEGER); CREATE TABLE prints (id INTEGER);
    CREATE TABLE parts (id INTEGER PRIMARY KEY, name TEXT); INSERT INTO parts VALUES (5, 'Schrauben M3')`);
  const nfc = createNfc(/** @type {any} */ ({ db, HttpError: Error, getRow: () => null, caps: { info: () => [] }, spoolLabel: () => '' }));
  for (const [name, means, text] of ALL) {
    const { kind } = expected(means);
    /** Stand-ins for what the page offers. */
    const res = { status: 0, location: '', writeHead(status, head) { this.status = status; this.location = head.Location; }, end() { } };
    const url = new URL(text.trim(), 'http://lager.local');
    if (kind === 'P') {
      assert.equal(url.pathname, '/', `${name}: the app itself answers, the page reads the address`);
      const chip = nfc.resolve({ url: text });
      assert.deepEqual([chip.kind, chip.label, chip.hash], ['part', 'Kleinteil Schrauben M3', '#small-parts?id=5'], name);
      continue;
    }
    if (kind === 'J') { assert.equal(url.pathname + url.hash, '/#slip?id=7', name); continue; } // the app itself answers, the page reads the address
    assert.ok(redirectQrCode(/** @type {any} */ (res), url), name);
    assert.ok(res.location.startsWith(`/#${PAGES[kind]}`), `${name}: ${res.location}`);
    if (kind === 'F') assert.equal(nfc.resolve({ url: text }).kind, 'loc', name);
  }
});

test('Kleinteil-Etikett in Großbuchstaben, neu und alt: die Kamera öffnet die Seite mit dem Teil', () => {
  for (const [name, , text] of ALL.filter(([, means]) => means === 'P:5')) {
    const location = { hash: new URL(text).hash };
    /** Stand-ins for what the page offers. */
    const ctx = vm.createContext({ parseQrLink, location, history: { replaceState: (_a, _b, hash) => { location.hash = hash; } } });
    vm.runInContext(cut(source('router.js'), 'function routerFixPartAddress'), ctx);
    ctx.routerFixPartAddress();
    assert.equal(location.hash, '#small-parts?id=5', name);
  }
});

// source guard: a new generator of codes has to be added to printedLabels() above, a new letter needs a page in every reader
test('jeder Ort, der einen Code erzeugt, ist hier erfasst', () => {
  const files = fs.readdirSync(path.join(APP, 'lib'), { recursive: true }).map((f) => String(f).replaceAll('\\', '/')).filter((f) => f.endsWith('.js'));
  /** Files of lib that match. @param {RegExp} pattern */
  const using = (pattern) => files.filter((f) => pattern.test(fs.readFileSync(path.join(APP, 'lib', f), 'utf8'))).sort();
  assert.deepEqual(using(/\bqr(Matrix|Link)\(/), ['auth/auth.js', 'billing/job-slip-print.js', 'core/ui-texts.js', 'inventory/own-clip.js', 'inventory/own-clips.js',
    'inventory/slot-holder.js', 'labels/compartment-labels.js',
    'labels/label-sheet.js','labels/spool-labels.js', 'library/lid-geometry.js', 'library/lid.js', 'util/qr-link.js', 'util/qr.js']);
  const letters = files.flatMap((f) => [...fs.readFileSync(path.join(APP, 'lib', f), 'utf8').matchAll(/(?:qrLink\([\w.]+, '|base\}\/|qrBase\(req\)\}\/)([A-Z#][\w-]*)/g)])
    .map((m) => m[1]);
  assert.deepEqual([...new Set(letters)].sort(), ['#slip', '#small-parts', 'D', 'F', 'G', 'R', 'S', 'T']);
  const scan = browser(['scan.js'], { window: {} });
  assert.deepEqual(Object.keys(vm.runInContext('SCAN_PAGES', scan)).sort(), Object.keys(PAGES).sort());
});
