// The question "changed elsewhere" compares with what the server held when the window opened, never with a suggestion, an example or a
// default that the window shows (the flows in the browser: tests/window-server-values-edge-test.mjs).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';

const DIR = new URL('../../layerholm/public/', import.meta.url);
/** A source file of the app's pages. @param {string} name @returns {string} */
const read = (name) => fs.readFileSync(new URL(name, DIR), 'utf8');

// source guard: without "seen" the question falls back to what the fields showed, which may be a default of the window
test('every edit window names the server values it was opened with', () => {
  const missing = [];
  for (const file of fs.readdirSync(DIR).filter((f) => f.endsWith('.js') && f !== 'form-changes.js')) {
    for (const call of read(file).match(/formChangesCheck\([^;]*;/g) ?? []) if (!/\bseen\b/.test(call)) missing.push(`${file}: ${call.slice(0, 80)}`);
  }
  assert.deepEqual(missing, []);
});

/** The page of the Telegram group: ticked boxes in the order of the page, the server's list in its own order. */
function telegramPage(serverTypes) {
  const boxes = ['print', 'hms', 'dry', 'wish'].map((type) => ({ dataset: { tgtype: type }, checked: true }));
  const asked = [], sent = [];
  /** Listeners and notices play no part here. @returns {void} */
  const nothing = () => {};
  const context = vm.createContext({
    document: { addEventListener: nothing }, $$: () => boxes, $: () => null, toast: nothing,
    /** Notes the question and answers no. @param {string} m */
    confirm: (m) => { asked.push(m); return false; },
    api: async (method, path, body) => (method === 'PUT' ? sent.push(body) : { tg_group_types: serverTypes }),
  });
  vm.runInContext(`${read('form-changes.js')}\n${read('settings-events.js')}\nthis.save = settingsEvSaveTgTypes; this.types = settingsEvTgTypes;`, context);
  return { boxes, asked, sent, context };
}

test('the kinds for the Telegram group: another order on the server is not a change', async () => {
  const page = telegramPage(['print', 'dry', 'hms', 'wish', 'report']); // the order of the server's default
  const drawn = page.context.types(() => true);
  page.boxes[1].checked = false;
  assert.equal(await page.context.save({ page: drawn, stored: drawn }), true);
  assert.deepEqual(page.asked, []);
  assert.equal(page.sent.length, 1);
});

test('the kinds for the Telegram group: really changed elsewhere, it asks', async () => {
  const page = telegramPage(['print']);
  const drawn = page.context.types(() => true);
  page.boxes[0].checked = false;
  assert.equal(await page.context.save({ page: drawn, stored: drawn }), false);
  assert.equal(page.asked.length, 1);
});
