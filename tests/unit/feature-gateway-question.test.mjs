// p14c low 5: switching off the gateway or the print wishes asks first, because the gateway itself keeps accepting wishes.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';

const source = fs.readFileSync(new URL('../../layerholm/public/feature-switches.js', import.meta.url), 'utf8');
/** Run one switch click and return the questions asked and what was sent. @param {string} key @param {boolean} checked @param {boolean} answer */
async function click(key, checked, answer) {
  const asked = [], sent = [];
  const ctx = vm.createContext({
    console, window: {}, document: {}, state: {}, FEAT_BY_KEY: {}, $: () => null, $$: () => [],
    /** Stand-ins for the page. */
    confirm: (/** @type {string} */ text) => { asked.push(text); return answer; },
    /** Stand-ins for the page. */
    api: async (...a) => { sent.push(a); return {}; }, fail: assert.fail, toast: () => {}, feat: () => true, vatSwitchWarning: () => '',
  });
  vm.runInContext(source, ctx);
  /** Stand-ins for the page. */
  Object.assign(ctx, { featWithDependent: (k, v) => ({ [k]: v }), featSwitchSet: () => {}, applyFeatures: () => {}, featUpdateCounts: () => {},
    /** Stand-ins for the page. */
    featPageNew: async () => {}, feat: () => true });
  const box = { dataset: { feat: key }, checked };
  await /** @type {any} */ (ctx).featToggle({}, box);
  return { asked, sent, box };
}

test('switching off the gateway or the wishes asks; cancelling keeps the switch on', async () => {
  for (const key of ['guest_gateway', 'wishes']) {
    const no = await click(key, false, false);
    assert.match(no.asked.join(), /nimmt Wünsche an[\s\S]*Gast-Zugang sperren/);
    assert.equal(no.sent.length, 0, 'nothing saved');
    assert.equal(no.box.checked, true, 'switch is on again');
    assert.equal((await click(key, false, true)).sent.length, 1, 'saved after yes');
  }
});

test('other features and switching on do not ask', async () => {
  assert.deepEqual((await click('labels', false, false)).asked, []);
  assert.deepEqual((await click('wishes', true, false)).asked, []);
});
