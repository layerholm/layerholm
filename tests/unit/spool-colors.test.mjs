// The display of several filament colours (public/spool-colors.js): split background of a dot, bands in the drawings, and each drawn
// spool of the AMS and printer pictures uses them. One colour stays exactly as it was.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';

/** A browser script of the app. @param {string} name @returns {string} */
const source = (name) => fs.readFileSync(new URL(`../../layerholm/public/${name}`, import.meta.url), 'utf8').replace(/\r\n/g, '\n');
/** One top-level function of a script. @param {string} file @param {string} name @returns {string} */
const cut = (file, name) => source(file).match(new RegExp(`^function ${name}\\([\\s\\S]*?^}`, 'm'))[0];
/** Stand-in for normHex of basics.js: six or eight digits. @param {string} value @returns {string} */
function normHex(value) {
  const digits = String(value).trim().replace('#', '').toLowerCase();
  return /^[0-9a-f]{6}([0-9a-f]{2})?$/.test(digits) ? `#${digits}` : '';
}
/** The browser's document as far as the script registers its listeners. */
const document = {
  /** Nothing is clicked here. */
  addEventListener() {},
};
const ctx = vm.createContext({ document, state: { spools: [] }, esc: String, cssCol: String, core: 8, normHex });
vm.runInContext(source('spool-colors.js'), ctx);
/** Evaluate in the context. @param {string} code */
const run = (code) => vm.runInContext(code, ctx);

test('one colour is filled as before, further ones split the area', () => {
  assert.equal(run("colorFill('#ff0000', null)"), '#ff0000');
  assert.equal(run("colorFill('#ff0000', '#00ff00')"), 'conic-gradient(#ff0000 0% 50%, #00ff00 50% 100%)');
  assert.match(run("colorFill('#ff000080', '#00ff00')"), /repeating-conic-gradient/, 'a see-through colour keeps its checkerboard');
  assert.equal(run("moreColors('#111111,#222222,#333333,nonsense').length"), 2, 'never more than two further ones');
  assert.equal(run("spoolSvgPaint('a', '#ff0000')"), null);
});

test('drawings get bands, one per colour, under a name of their own', () => {
  const paint = run("spoolSvgPaint('a', spoolPaint('#ff0000', '#00ff00,#0000ff'))");
  assert.equal((paint.defs.match(/<stop /g) || []).length, 6);
  const id = paint.defs.match(/id="([^"]+)"/)[1];
  assert.equal(paint.attr, `fill="url(#${id})"`);
  assert.notEqual(run("spoolSvgPaint('b', '#ff0000,#00ff00')").attr, run("spoolSvgPaint('c', '#ff0000,#00ff00')").attr);
});

test('the bands of an AMS spool lie over its grey core, not under it', () => {
  vm.runInContext(cut('gfx.js', 'gfxAmsSpool'), ctx);
  const svg = run("gfxAmsSpool('u', 50, 50, 30, '#ff0000,#00ff00', 50, false, 0)");
  assert.ok(svg.indexOf('fill="url(#u-sc-') > svg.indexOf('fill="#8c9298"'), 'otherwise the core hides the middle of the bands');
});

test('the spool of each AMS and printer drawing shows every colour', () => {
  ctx.DRAWING_CFS_RADII = { outer: 8, inner: 6, hub: 2 };
  vm.runInContext([cut('gfx.js', 'gfxAmsSpool'), cut('gfx.js', 'gfxLiteSpoolFace'), cut('printer-drawings.js', 'drawingCfsSpool'),
    cut('printer-drawings.js', 'drawingH3Spool')].join('\n'), ctx);
  const two = "'#ff0000,#00ff00'";
  for (const call of [`gfxAmsSpool('u', 50, 50, 30, ${two}, 50, false, 0)`,
    `gfxLiteSpoolFace({ x: 10, c: 10, r: 30 }, { t: {}, pct: 50, col: '#ff0000', paint: ${two} })`,
    `drawingCfsSpool(10, 10, ${two})`,
    `drawingH3Spool('h', 50, 50, 30, 40, { paint: ${two}, color: '#ff0000' }, false)`]) {
    const svg = run(call);
    assert.match(svg, /<linearGradient[\s\S]*#00ff00/, call);
    assert.match(svg, /fill="url\(#[^)]*-sc-/, call);
    assert.doesNotMatch(run(call.replace(/'#ff0000,#00ff00'/g, "'#ff0000'")), /linearGradient/, `${call}: one colour`);
  }
});
