// A switch command counts only when the device did it: Tasmota, Home Assistant and the FRITZ!Box answer 200 also when they did not.
import test, { mock } from 'node:test';
import assert from 'node:assert/strict';
import { createPowerSources } from '../../layerholm/lib/power/powersrc.js';

const settings = { ha_url: 'http://ha.invalid', ha_token: 't', fritz_user: 'u', fritz_pass: 'p' };
const sources = createPowerSources({ getSettings: () => settings, getMeter: () => null });
/** Answer every request with what the function returns for its address. @param {(url: URL) => string} body */
const answer = (body) => mock.method(globalThis, 'fetch', async (url) => new Response(body(new URL(url))));

test('Tasmota with a warning instead of the new state has not switched', async () => {
  answer(() => '{"WARNING":"Need user=<username>&password=<password>"}');
  try { await assert.rejects(sources.setSwitch('tasmota:plug.invalid', 0, false), /nicht geschaltet/); } finally { mock.restoreAll(); }
});

test('Home Assistant: the switch is gone, although the service call answered 200', async () => {
  answer((u) => (u.pathname.startsWith('/api/states/') ? '{"state":"unavailable"}' : '[]'));
  try { await assert.rejects(sources.setSwitch('ha:switch.plug', 0, false), /switch\.plug ist nicht erreichbar/); } finally { mock.restoreAll(); }
});

test('FRITZ!DECT out of reach answers "inval"', async () => {
  answer((u) => (u.pathname === '/login_sid.lua' ? `<SessionInfo><Challenge>c</Challenge><SID>${u.search.includes('response') ? '1' : ''}</SID></SessionInfo>` : 'inval\n'));
  try { await assert.rejects(sources.setSwitch('fritz:11111', 0, false), /nicht geschaltet/); } finally { mock.restoreAll(); }
});
