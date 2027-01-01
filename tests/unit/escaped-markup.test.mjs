// Finished markup (an icon, a chip) never runs through esc() or textContent: the reader would see the code instead of the picture.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import test from 'node:test';

const folder = new URL('../../layerholm/public/', import.meta.url);
/** What makes a value markup. */
const MARKUP = /iconHtml\(|spoolDot\(|pill\(|<span|<svg|<b>/;
/** Calls that build markup: forbidden right inside an escaping place. */
const BUILDER = /iconHtml\(|spoolDot\(|pill\(/;

/** The argument of a call that opened just before `from`. @param {string} code @param {number} from */
function argument(code, from) {
  let depth = 1;
  let end = from;
  for (; end < code.length && depth; end++) depth += code[end] === '(' ? 1 : code[end] === ')' ? -1 : 0;
  return code.slice(from, end - 1);
}

/** Constants whose value holds markup. @param {string} code @param {RegExp} declaration */
const markupNames = (code, declaration) => [...code.matchAll(declaration)].filter((m) => MARKUP.test(m[2])).map((m) => m[1]);

/** The names that hold markup at a place: constants of the file and those of the function around it. @param {string} code @param {number} at */
function namesAt(code, at) {
  const start = [...code.slice(0, at).matchAll(/^(?:async )?(?:function|const|let) /gm)].pop()?.index ?? 0;
  const next = code.slice(at).search(/^(?:async )?(?:function|const|let) /m);
  return [...markupNames(code, /^(?:const|let)\s+(\w+)\s*=\s*([^;]*);/gm),
    ...markupNames(code.slice(start, next < 0 ? code.length : at + next), /\b(?:const|let)\s+(\w+)\s*=\s*([^;]*);/g)];
}

/** Places where markup is escaped or set as plain text. @param {string} code */
function escapedMarkup(code) {
  return [...code.matchAll(/\besc\(|\.textContent\s*=\s*|\btoast\(/g)].flatMap((m) => {
    const from = m.index + m[0].length;
    const value = m[0].endsWith('(') ? argument(code, from) : code.slice(from, code.indexOf(';', from));
    const bare = value.replace(/'[^']*'|"[^"]*"/g, '');
    const hit = BUILDER.test(value) || namesAt(code, m.index).some(
(name) => new RegExp(`(?<![.\\w-])${name}\\b(?!\\s*[.?:(\\[\\w])`).test(bare));
    return hit ? [`${code.slice(0, m.index).split('\n').length}: ${value.slice(0, 80)}`] : [];
  });
}

test('the check finds markup that is escaped, directly and through a constant', () => {
  assert.equal(escapedMarkup("x = esc(iconHtml('printer'));").length, 1);
  assert.equal(escapedMarkup("const printer = `${iconHtml('printer')} A`;\nx = esc([date, printer].join(' · '));").length, 1);
  assert.equal(escapedMarkup("const printer = `${iconHtml('printer')} A`;\nx = `${printer}${esc(printer.name)}`;").length, 0);
});

test('no page escapes finished markup', () => {
  const found = fs.readdirSync(folder).filter((file) => file.endsWith('.js'))
    .flatMap((file) => escapedMarkup(fs.readFileSync(new URL(file, folder), 'utf8')).map((hit) => `${file}:${hit}`));
  // source guard: finished markup passed through esc() is a mistake in any view, which no single page run would show
  assert.deepEqual(found, []);
});
