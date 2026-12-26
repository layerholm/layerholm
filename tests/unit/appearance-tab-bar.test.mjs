// "Adjust the bar at the bottom" counts for the account on all devices. It must not stand under the "only this device" heading of the appearance page.
import fs from 'node:fs';
import vm from 'node:vm';
import test from 'node:test';
import assert from 'node:assert/strict';

const SOURCE = fs.readFileSync(new URL('../../layerholm/public/appearance.js', import.meta.url), 'utf8').replace(/\r\n/g, '\n');
/** Source of one top-level function. @param {string} name @returns {string} */
const source = (name) => SOURCE.match(new RegExp(`^function ${name}\\([\\s\\S]*?^}`, 'm'))[0];

test('the tab bar stands above the device block and says that it counts on all devices', () => {
  const ctx = vm.createContext({
    featUiCfg: () => ({}), toolbarSettingHtml: () => '<p>choice</p>', displayFoldOpen: {},
    displayDeviceHtml: () => '<div data-sub>device</div>', displayColorsHtml: () => '', displayBackgroundImageHtml: () => '', displayPrintFigureHtml: () => '',
  });
  vm.runInContext(source('displaySettingsHtml') + source('displayBarFoldHtml'), ctx);
  const html = vm.runInContext('displaySettingsHtml()', ctx);
  assert.ok(html.indexOf('data-dispfold="tab-bar"') >= 0, 'the tab bar section is there');
  assert.ok(html.indexOf('data-dispfold="tab-bar"') < html.indexOf('data-sub'), 'it comes before the first heading, so it is not part of "this device"');
  assert.match(html, /Gilt für dein Konto auf allen Geräten\./);
});
