// The filament line of the print file repeats nothing; the guests tab needs the gateway or stored guests.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';

const PUBLIC = new URL('../../layerholm/public/', import.meta.url);
/** Source text of a browser script. @param {string} name */
const publicSource = (name) => fs.readFileSync(new URL(name, PUBLIC), 'utf8');

test('a file that names only the material shows it once, without stray dots', () => {
  const code = publicSource('print-form.js').match(/^function pfFileFilamentHtml[\s\S]*?^\}/m)[0];
  const label = vm.runInNewContext(`${code}\npfFileFilamentHtml`, { esc: String, cssCol: String });
  /** Visible text of the line. @param {object} f */
  const text = (f) => label(f).replace(/<[^>]*>/g, '').trim();
  assert.equal(text({ type: 'PLA', profile: 'PLA' }), 'PLA');
  assert.equal(text({ type: 'PLA', profile: 'Bambu PLA Basic', volume_type: 'Standard' }), 'Bambu PLA Basic · PLA · Standard');
});

test('the guests tab: only with the gateway on, with guests stored, or on that page', () => {
  const code = publicSource('router.js').match(/^const routerGuestsTab = .*$/m)[0];
  /** Is the tab shown? @param {boolean} gateway @param {boolean} data @param {string} [hash] */
  const shown = (gateway, data, hash = '#library') => vm.runInNewContext(`${code}\nrouterGuestsTab()`,
    { feat: () => gateway, state: { settings: { guest_data: data } }, location: { hash } });
  assert.equal(shown(false, false), false);
  assert.equal(shown(true, false), true);
  assert.equal(shown(false, true), true);
  assert.equal(shown(false, false, '#guests'), true);
});
