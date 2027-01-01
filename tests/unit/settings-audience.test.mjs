// Audit run 18 (p18g, question 1): every setting is assigned to who may read it (lib/core/settings-audience.js). "Nur ansehen" gets no
// tax number, bank details, private address or other operating data, neither from GET settings nor from GET insights.
// A new key without a line turns this red. Run: node --test tests/unit/
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { SETTINGS_EVERYONE, SETTINGS_STAFF } from '../../layerholm/lib/core/settings-audience.js';
import { DEFAULT_SETTINGS } from '../../layerholm/lib/db/schema.js';
import { SECRET_KEY } from '../../layerholm/lib/core/setting-save.js';
import { startServer, client } from '../helpers.mjs';

const LIB = new URL('../../layerholm/lib/', import.meta.url);
const FILES = fs.readdirSync(LIB, { recursive: true }).filter((f) => String(f).endsWith('.js')).map((f) => String(f).replace(/\\/g, '/'));
const CODE = FILES.map((f) => fs.readFileSync(new URL(f, LIB), 'utf8')).join('\n');

/** Value of a text constant, "" if the name is none. @param {string} name @returns {string} */
const constant = (name) => new RegExp(`const ${name} = '([\\w]+)'`).exec(CODE)?.[1] || '';
/** The texts of a list constant; names in it are looked up. @param {string} name @returns {string[]} */
function list(name) {
  const body = new RegExp(`const ${name} = \\[([\\s\\S]*?)\\];`).exec(CODE)?.[1] || '';
  return [...body.replace(/\/\/.*$/gm, '').matchAll(/'(\w+)'|\.\.\.(\w+)|\b([A-Z][A-Z_]+)\b/g)]
    .flatMap(([, text, spread, one]) => (text ? [text] : spread ? list(spread) : [constant(one)])).filter(Boolean);
}
/** Keys the code writes, named as a text or a constant. @returns {string[]} */
const written = () => [...CODE.matchAll(/(?:setSettingValue\(|setting(?:Raw)?Set\(db, |upsert\.run\()(?:'(\w+)'|([A-Z][A-Z_]+)\b)/g)]
  .map(([, text, name]) => text || constant(name)).filter(Boolean);
/** Never sent to a browser, whoever asks (they have their own routes). */
const NEVER = list('ADMIN_PARTS');
/** Built for the admin's own page, reaches nobody else. */
const ADMIN_ONLY = ['guest_data', 'unreadable_settings', 'unreadable_labels'];
/** The name under which a key leaves the server. @param {string} key @returns {string} */
const outward = (key) => (SECRET_KEY.test(key) && !key.endsWith('_set') ? `${key}_set` : key);
/** Is the key assigned? @param {string} key @returns {boolean} */
const assigned = (key) => NEVER.includes(key) || SETTINGS_EVERYONE.includes(outward(key)) || SETTINGS_STAFF.includes(outward(key));

// source guard: the keys the code knows come from its text; a new key without an audience is red
test('every setting the code knows says who may read it', () => {
  const keys = [...new Set([...list('SETTING_KEYS'), ...Object.keys(DEFAULT_SETTINGS), ...written()])];
  assert.ok(keys.length > 100 && keys.includes('biz_taxno') && keys.includes('ui'), `keys found: ${keys.length}`);
  assert.deepEqual(keys.filter((k) => !assigned(k)).sort(), []);
});

// source guard: the keys the code knows come from its text; a new key without an audience is red
test('no key stands in two lists', () => {
  assert.deepEqual(SETTINGS_EVERYONE.filter((k) => SETTINGS_STAFF.includes(k)), []);
});

/** Business, device and guest data that "Nur ansehen" must never get. */
const PRIVATE = /^(biz_|guest_|dun_|smtp_|fritz_|ha_|gateway_|ai_|backup_|power_|quote_|invoice_seq|customer_seq|mail_|sale)|printer_ip|printer_serial|lib_dir|_set$/;

// source guard: the keys the code knows come from its text; a new key without an audience is red
test('"Nur ansehen" gets no tax number, bank details or address; "Werkstatt" keeps them', async () => {
  const S = await startServer();
  try {
    const call = client(S.H, { strictMode: true }), password = 'audience-pass-1';
    await call('POST', 'auth/setup', { name: 'chef', password });
    for (const [name, level, jar] of [['viewer', 'view', 'v'], ['staff', 'workshop', 'w']]) {
      await call('POST', 'users', { name, password, role: level });
      await call('POST', 'auth/login', { name, password }, jar);
    }
    await call('PUT', 'settings', { biz_taxno: '11/222/333', biz_vatid: 'DE123456789', biz_iban: 'DE89370400440532013000', biz_street: 'Privatweg 1',
      guest_imprint: 'Privatweg 1', guest_privacy_contact: 'me@example.org', ha_url: 'http://192.0.2.1:8123', fritz_user: 'box', liability_confirmed: true });
    const admin = await call('GET', 'settings');
    assert.deepEqual(Object.keys(admin).filter((k) => !assigned(k) && !ADMIN_ONLY.includes(k)), [], 'unassigned keys in GET settings');
    for (const route of ['settings', 'insights']) {
      const seen = await call('GET', route, undefined, 'v');
      const own = route === 'settings' ? seen : seen.settings;
      assert.deepEqual(Object.keys(own).filter((k) => PRIVATE.test(k)), [], `viewer, GET ${route}`);
      assert.ok(!/Privatweg|11\/222|DE89370|DE123456789|example\.org/.test(JSON.stringify(seen)), `viewer, GET ${route}: no private value`);
      assert.ok(own.ui !== undefined || own.style_default, `viewer, GET ${route}: the display settings are there`);
    }
    const staff = await call('GET', 'settings', undefined, 'w');
    assert.deepEqual(ADMIN_ONLY.filter((k) => k in staff), [], 'admin only');
    assert.equal(staff.biz_taxno, '11/222/333', 'workshop writes invoices');
  } finally { await S.stop(); }
});
