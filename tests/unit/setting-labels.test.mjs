// Error messages name a setting by its German name, never by the internal key ("Ungültiger Wert für „cal_hours“").
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { fieldLabel } from '../../layerholm/lib/util/field-labels.js';
import { GATEWAY_SETTINGS } from '../../layerholm/lib/gateway/gateway-settings.js';
import { LEAD_SETTING_KEYS } from '../../layerholm/lib/inventory/lead-times.js';
import { TARIFF_SETTING_KEYS } from '../../layerholm/lib/power/tariff.js';
import { ZONE_SETTING } from '../../layerholm/lib/core/time-zone.js';

// source guard: the list of the keys lives inside createSettings, reading it there shows a new key at once
test('every setting that can be saved has a German name', () => {
  const code = fs.readFileSync(new URL('../../layerholm/lib/core/settings.js', import.meta.url), 'utf8');
  const start = code.indexOf('const SETTING_KEYS = [');
  const keys = [...code.slice(start, code.indexOf('];', start)).matchAll(/'([a-z0-9_]+)'/g)].map((m) => m[1]);
  assert.ok(keys.length > 70, `the list was found (${keys.length})`);
  assert.deepEqual([...keys, ...GATEWAY_SETTINGS, ...LEAD_SETTING_KEYS, ...TARIFF_SETTING_KEYS, ZONE_SETTING].filter((key) => fieldLabel(key) === key), []);
});
