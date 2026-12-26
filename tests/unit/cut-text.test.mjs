// Unit tests: a long text is cut in front of the character that would be split, never between the two halves of an emoji
// (shared/cut-text.js, textCut in public/basics.js, Telegram messages, folder paths) – and no file cuts a typed text with slice alone.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import vm from 'node:vm';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { textCutSource } from './browser-source.mjs';

const APP = process.env.LAYERHOLM_APP || path.join(path.dirname(fileURLToPath(import.meta.url)), '..', '..', 'layerholm');
/** Load a module of the app under test. @param {string} file @returns {Promise<Record<string, any>>} */
const load = (file) => import(pathToFileURL(path.join(APP, file)).href);
/** Has the text a half character? @param {string} text @returns {boolean} */
const broken = (text) => /\p{Surrogate}/u.test(text);

test('cutText: the limit never splits a character', async () => {
  const { cutText } = await load('shared/cut-text.js');
  assert.equal(cutText(`${'y'.repeat(119)}😀`, 120), 'y'.repeat(119));
  assert.equal(cutText(`${'y'.repeat(118)}😀z`, 120), `${'y'.repeat(118)}😀`);
  assert.equal(cutText('ab\u0065\u0301', 3), 'ab', 'a letter keeps its accent');
  assert.equal(cutText('short', 120), 'short');
  assert.equal(cutText('a😀bcdef', 3, 2), '😀b', 'an excerpt that starts inside a character starts in front of it');
  assert.equal(cutText(12345, 3), '123');
});

test('textCut in the browser does the same', () => {
  const ctx = vm.createContext({ Intl });
  vm.runInContext(`${textCutSource()}\nglobalThis.cut = textCut;`, ctx);
  assert.equal(ctx.cut(`${'y'.repeat(119)}😀`, 120), 'y'.repeat(119));
  assert.equal(ctx.cut('abc', 120), 'abc');
});

test('a Telegram message and a folder path are cut in front of a character', async () => {
  const { splitTelegramMessage } = await load('lib/mail/notify.js');
  for (let head = 3000; head < 4200; head++) { // whatever the limit is, one of these sets the emoji across it
    const parts = splitTelegramMessage(`${'a'.repeat(head)}😀${'b'.repeat(200)}`);
    assert.ok(!parts.some(broken), `half a character with ${head} letters in front`);
  }
  const { cleanFolder } = await load('lib/library/library-folders.js');
  for (let head = 150; head < 320; head++) assert.ok(!broken(cleanFolder(`${'a/'.repeat(1)}${'b'.repeat(head)}😀x`)), `folder, ${head}`);
});

/** A text that was typed or sent, shortened with slice: after trim() or String(…) */
const PLAIN_CUT = /(\.trim\(\)|\bString\([^;]*?\))(\s*\|\|\s*'')?\)*\.slice\(0, *([A-Z0-9_]+)\)/;
/** Places where half a character cannot come about: dates, codes, header values (latin1), lists */
const NO_TEXT = [/toISOString|\.split\(|\.filter\(|\.map\(|\.\.\.String/, /slice\(0, *(2|4|7|10|DATE_CHARS|MONTH_CHARS|HOUR_KEY_LENGTH|ISO_DATE|DATE_LENGTH|TAG_LENGTH)\)/,
  /user-agent|headers\.host|PASSWORD_CHECK_MAX|REF_LENGTH|ADDRESS_MAX|password|\.toUpperCase\(\)\.slice\(0, *CURRENCY|MAX_HOST_LOG|MAX_ID_CHARS|MAX_QUERY_CHARS|QUERY_MAX/,
  /console\.(warn|log|error)|createHash|created_at|toHex|DURATION_TEXT_MAX|SCALE_URL_MAX|MAX_CODE_LENGTH|err\.message \? err\.message/];

/** All program files below a folder. @param {string} dir @returns {string[]} */
const programs = (dir) => fs.readdirSync(dir, { withFileTypes: true }).flatMap((e) => {
  const full = path.join(dir, e.name);
  if (e.isDirectory()) return e.name === 'vendor' ? [] : programs(full);
  return e.name.endsWith('.js') ? [full] : [];
});

test('no typed text is cut with slice alone', () => {
  const found = [];
  for (const dir of ['lib', 'shared', 'gateway/lib', 'public']) {
    for (const file of programs(path.join(APP, dir))) {
      fs.readFileSync(file, 'utf8').split('\n').forEach((line, i) => {
        if (PLAIN_CUT.test(line) && !NO_TEXT.some((re) => re.test(line))) found.push(`${path.relative(APP, file)}:${i + 1} ${line.trim().slice(0, 100)}`);
      });
    }
  }
  assert.deepEqual(found, [], 'cut these with cutText (shared/cut-text.js) or textCut (public/basics.js)');
});
