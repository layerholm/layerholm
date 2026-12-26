// p14c M6: no error message that reaches the screen names an internal key. Every record field and every setting gets an unusable value; the answer
// must name it in German.
import fs from 'node:fs';
import crypto from 'node:crypto';
import { ok, startServer, client } from './helpers.mjs';
import { TABLES } from '../layerholm/lib/db/tables.js';
import { fieldLabel } from '../layerholm/lib/util/field-labels.js';
import { GATEWAY_SETTINGS } from '../layerholm/lib/gateway/gateway-settings.js';

/** An internal key: words joined with an underscore (two_factor, ams_hum_max). */
const INTERNAL = /(?<![\w.\/-])[a-z]+(_[a-z0-9]+)+(?![\w.])/;
const source = fs.readFileSync(new URL('../layerholm/lib/core/settings.js', import.meta.url), 'utf8');
const [, list] = /const SETTING_KEYS = \[([\s\S]*?)\];/.exec(source);
const keys = [...list.replace(/\/\/.*$/gm, '').matchAll(/'([a-z0-9_]+)'/g)].map((m) => m[1]);
/** Settings whose own check words the message; their keys need no label. */
const OWN_WORDS = new Set([...GATEWAY_SETTINGS, 'vat_rates', 'dun_days', 'dun_fees', 'dun_flat_fee', 'multicolor_name', 'einvoice_format',
  'mail_templates', 'sales_channels', 'style_default', 'material_help', 'guest_privacy_contact', 'guest_customers', 'guest_imprint',
  'guest_privacy_policy', 'gateway_guest_delete', 'gateway_guest_address']);

/** Field types that never refuse a value or bring their own words. */
const SILENT = /^(bool|boolnull|extra|dry)!?$/;

const S = await startServer(), call = client(S.H);
const seen = [];
/** Send and keep the error text. @param {string} where @param {string} method @param {string} path @param {unknown} body */
async function refused(where, method, path, body) {
  const res = await call(method, path, body);
  if (res.status >= 400) seen.push([where, String(res.body?.error ?? res.text)]);
}
try {
  await call('POST', 'auth/setup', { name: 'chef', password: crypto.randomBytes(9).toString('hex') });
  // source guard: precondition: the keys read from the source are what the requests below walk through
  ok(keys.length > 60, `Einstellungsschlüssel gelesen: ${keys.length}`);
  for (const key of keys) await refused(key, 'PUT', 'settings', { [key]: { nested: true } });
  for (const key of keys.filter((k) => !OWN_WORDS.has(k))) await refused(key, 'PUT', 'settings', { [key]: 'x'.repeat(3) });
  const paths = { spools: 'spools', hotends: 'hotends', expenses: 'expenses', shopping: 'shopping', locations: 'locations', plates: 'plates',
    projects: 'projects', customers: 'customers', printers: 'printers', ams_units: 'ams-units', shop_groups: 'shop-groups' };
  for (const [table, path] of Object.entries(paths)) {
    await refused(`${table} leer`, 'POST', path, {});
    for (const field of Object.keys(TABLES[table].fields)) {
      for (const bad of ['x'.repeat(2001), '32.13.2026', 'abc']) await refused(`${table}.${field}`, 'POST', path, { [field]: bad });
    }
  }
  const leaking = seen.filter(([, text]) => INTERNAL.test(text));
  ok(seen.length > 100, `Fehlermeldungen geprüft: ${seen.length}`);
  ok(!seen.some(([, text]) => /Zuerst ein Admin|Bitte anmelden/.test(text)), 'die Anfragen kamen an');
  ok(!leaking.length, `keine Meldung nennt einen internen Schlüssel: ${JSON.stringify(leaking.slice(0, 8))}`);
  const whole = Object.keys(JSON.parse(fs.readFileSync(new URL('../layerholm/lib/core/setting-limits.json', import.meta.url), 'utf8')).integers);
  const fields = [...keys.filter((k) => !OWN_WORDS.has(k) && !whole.includes(k) && !/^(shop_lead_days|timezone|utc_offset)/.test(k)),
    ...Object.values(TABLES).flatMap((t) => Object.entries(t.fields)).filter(([name, type]) => !SILENT.test(type) && name !== 'amount').map(([name]) => name)];
  const unnamed = [...new Set(fields.filter((f) => fieldLabel(f) === f))];
  // source guard: completeness: every known field has a label, the list comes from the code
  ok(!unnamed.length, `jedes Feld hat einen Namen: ${unnamed.join(' ')}`);
} catch (e) { ok(false, e.stack); } finally { await S.stop(); }
