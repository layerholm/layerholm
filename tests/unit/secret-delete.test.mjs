// Every password or key the app stores from a form of the interface can be deleted again (finding m13-2: the Home Assistant key and the
// FRITZ!Box password could only be overwritten). A new password field fails here until it has its button or is named as not stored.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { test } from 'node:test';

const PUBLIC = new URL('../../layerholm/public/', import.meta.url);
const SOURCES = fs.readdirSync(PUBLIC).filter((n) => n.endsWith('.js')).map((n) => ({ n, text: fs.readFileSync(new URL(n, PUBLIC), 'utf8') }));
const ALL = SOURCES.map((s) => s.text).join('\n');
/** Stored secrets: "file field" → what deletes it in the interface. */
const STORED = {
  'homeassistant.js pass': "secretDeleteHtml('mqtt-pass'", 'interface.js pass': 'id="mail-delpw"', 'offsite.js pass': "secretDeleteHtml('offsite-pass'",
  'receipt-archive.js pass': "secretDeleteHtml('archive-pass'", 'mail.js ai_api_key': "secretDeleteHtml('ai-key'", 'pv.js ha_token': "secretDeleteHtml('pv-token'",
  'settings.js ha_token': "secretDeleteHtml('ha-token'", 'settings.js fritz_pass': "secretDeleteHtml('fritz-pass'", 'settings.js code': "secretDeleteHtml('printer-code'",
  'settings.js key': "secretDeleteHtml('cloud-key'", 'settings.js tg_token': "secretDeleteHtml('tg-token'",
};
/** Files whose password fields are typed once and not kept: sign-in, own password, a new passkey, package password, setup. */
const TYPED_ONLY = new Set(['auth-ui.js', 'backup.js', 'demo.js', 'setup.js', 'passkeys.js']);

/** Names of the password inputs of one source. @param {string} text @returns {string[]} */
const passwordFields = (text) => [...text.matchAll(/<input[^<>]*type="password"[^<>]*>/g)].map((m) => /\bname="([\w-]+)"/.exec(m[0])?.[1] ?? '?');

test('every password field is a stored secret with a delete button, or typed only', () => {
  const found = SOURCES.filter((s) => !TYPED_ONLY.has(s.n)).flatMap((s) => passwordFields(s.text).map((f) => `${s.n} ${f}`));
  // source guard: inventory of the password fields of all forms; secret-delete-edge-test.mjs clicks the buttons
  assert.deepEqual([...new Set(found)].sort(), Object.keys(STORED).sort());
});

test('each stored secret has its delete button in the interface', () => {
  const missing = Object.entries(STORED).filter(([, button]) => !ALL.includes(button)).map(([field]) => field);
  // source guard: the same inventory, the other direction
  assert.deepEqual(missing, []);
});
