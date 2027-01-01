// Every input field has a name for screen readers: aria-label, title or a label around it. A placeholder alone is no name.
// A new field without a name turns this red. Fields that another function puts into a <label> are listed below, with that function.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

const APP = path.join(import.meta.dirname, '..', '..', 'layerholm');
/** File and start of the tag: named elsewhere. */
const NAMED_ELSEWHERE = [
  ['auth-ui.js', '<select name="role"'], // the user form wraps it in a <label>
  ['basics.js', '<input type=color'], // only a comment
  ['data-import.js', '<select data-impcol='], // importBodyHtml: <label> with the column
  ['forms.js', '<select name="${name}"'], // formFieldHtml: <label class="field">
  ['forms.js', '<textarea name="${name}"'],
  ['forms.js', '<input type="date" name="${name}"'],
  ['forms.js', '<input type="text" ${QUANTITY_ATTRS}'],
  ['forms.js', '<input type="text" inputmode="decimal" name="${name}"'],
  ['forms.js', '<input type="text" name="${name}" value='],
  ['goods-receipt.js', '<select data-i="${i}" data-k="location"'], // goodsReceiptLineLocationHtml: <label>
  ['location-picker.js', '<select'], // only a comment
  ['spool-picker.js', '<select'], // only a comment
  ['what-costs.js', '<select name="${name}"'], // whatCostsDialogHtml: <label>
];
/** Kinds of fields that show their own text or are never seen. */
const OWN_TEXT = /type="?(hidden|submit|button|checkbox|radio|reset|image)|\shidden\b/;

/** The tag starting here, up to its closing ">" outside of ${…}. @param {string} src @param {number} from @returns {string} */
function tagAt(src, from) {
  let depth = 0, end = from;
  for (; end < src.length; end++) {
    if (src[end] === '{') depth++;
    else if (src[end] === '}') depth--;
    else if (src[end] === '>' && !depth) break;
  }
  return src.slice(from, end);
}

/** Fields of one script or page without a name. @param {string} dir @param {string} file @returns {string[]} */
function unnamed(dir, file) {
  const src = fs.readFileSync(path.join(APP, dir, file), 'utf8'), found = [];
  for (const m of src.matchAll(/<(input|select|textarea)\b/g)) {
    const tag = tagAt(src, m.index), before = src.slice(0, m.index);
    if (OWN_TEXT.test(tag) || /aria-label|\btitle=/.test(tag) || before.lastIndexOf('<label') > before.lastIndexOf('</label>')) continue;
    const id = /\bid="([^"]+)"/.exec(tag)?.[1];
    if ((id && src.includes(`for="${id}"`)) || NAMED_ELSEWHERE.some(([f, start]) => f === file && tag.startsWith(start))) continue;
    found.push(`${dir}/${file}:${before.split('\n').length} ${tag.replace(/\s+/g, ' ').slice(0, 100)}`);
  }
  return found;
}

test('every input field has a name, not only a placeholder', () => {
  const all = ['public', 'gateway/public'].flatMap((dir) => fs.readdirSync(path.join(APP, dir))
    .filter((f) => /\.(js|html)$/.test(f)).flatMap((f) => unnamed(dir, f)));
  assert.deepEqual(all, []);
});
