// Address ranges of the home network apply to addresses only: a public name that starts like one is not at home
// (receipts would leave unredacted). Counter-check: with the old receipt-redaction.js / spoolman.js the names below count as home.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { aiOnHomeNetwork } from '../../layerholm/lib/billing/receipt-redaction.js';
import { isPrivateIp } from '../../layerholm/lib/inventory/spoolman.js';
import { isExternalIp } from '../../layerholm/lib/auth/outside.js';

const NAMES = ['10.example.org', '127.example.org', '192.168.example.org', '172.16.example.org', '169.254.example.org', 'fc-example.org',
  'fd.example.org', 'fe80.example.org'];
const HOME = ['localhost', '127.0.0.1', '10.1.2.3', '192.168.178.20', '172.31.0.5', '169.254.3.3', '[::1]', '[fd12::7]', '[fe80::1]',
  'nas.local', 'ki.fritz.box', 'box.lan', 'pc.home'];
const OUTSIDE = ['api.example.org', '8.8.8.8', '172.32.0.1', '[2001:db8::1]'];

/** Is the AI at this host treated as in the home network? */
const at = (host) => aiOnHomeNetwork({ provider: 'openai', url: `http://${host}:8000/v1` });

test('a public name is outside, whatever it starts with', () => {
  for (const host of [...NAMES, ...OUTSIDE]) assert.equal(at(host), false, host);
  for (const name of NAMES) assert.equal(isPrivateIp(name), false, name);
  assert.equal(isExternalIp('10.example.org'), true);
});

test('Ollama is judged by its address like every other AI', () => {
  /** @param {string} url @returns {boolean} */
  const ollama = (url) => aiOnHomeNetwork({ provider: 'ollama', url });
  for (const url of ['http://192.168.178.20:11434', 'http://ollama:11434', 'http://localhost:11434', 'http://ki.fritz.box:11434']) assert.equal(ollama(url), true, url);
  for (const url of ['https://ollama.example.org', 'http://8.8.8.8:11434']) assert.equal(ollama(url), false, url);
});

test('addresses and home network names stay at home', () => {
  for (const host of HOME) assert.equal(at(host), true, host);
  assert.equal(isPrivateIp('::ffff:192.168.1.1'), true);
});
