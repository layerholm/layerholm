// Unit test (run 19, M1): a button whose question is cancelled inside the busy action is usable again; "Kleinteile abbuchen" is such a button
// when the question about changes of another device is cancelled.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';

const PUBLIC = new URL('../../layerholm/public/', import.meta.url);
const basics = fs.readFileSync(new URL('basics.js', PUBLIC), 'utf8');
const withBusySource = basics.slice(basics.indexOf('async function withBusy('), basics.indexOf('\n}\n', basics.indexOf('async function withBusy(')) + 2);
const queue = fs.readFileSync(new URL('queue.js', PUBLIC), 'utf8');
const useSource = queue.slice(queue.indexOf('async function queuePartsUse('), queue.indexOf('\n}\n', queue.indexOf('async function queuePartsUse(')) + 2);

test('an action that returns false releases a button that would stay blocked', async () => {
  const context = vm.createContext({ fail: assert.fail });
  vm.runInContext(withBusySource, context);
  for (const [answer, blocked] of [[false, false], [undefined, true]]) {
    const button = { textContent: 'Zurückspielen', disabled: false };
    await context.withBusy(button, async () => answer, 'läuft …', { staysBlocked: true });
    assert.deepEqual(button, { textContent: blocked ? 'läuft …' : 'Zurückspielen', disabled: blocked });
  }
});

test('parts booking: the question of another device cancelled, the button works again', async () => {
  const button = { textContent: 'Abbuchen', disabled: false };
  const context = vm.createContext({
    fail: assert.fail, typedNumber: Number, inputValue: () => '2', confirm: () => true, buttonEl: () => button,
    formOwnWindow: () => () => {}, queuePartsChanged: () => true, queuePartsSave: async () => false, queuePartsUseOnce: () => assert.fail('nothing is booked'),
  });
  vm.runInContext(`${withBusySource}\n${useSource}`, context);
  await context.queuePartsUse({ pid: 1, data: { name: 'Halter' } });
  assert.deepEqual(button, { textContent: 'Abbuchen', disabled: false });
});
