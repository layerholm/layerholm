// german-all: allow legacy names (old settings links in mails and notifications carry the old group names and the parameter 'drucker')
// The settings page still reads old jump links (layerholm/public/legacy/old-names.js, settings-jump.js).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import { loadScripts, source } from './browser-source.mjs';

const ctx = loadScripts(['legacy/old-names.js', 'settings-jump.js']);
/** Read a jump target from an address. @type {(hash: string) => any} */
const read = (hash) => ctx.jumpRead(new URLSearchParams(hash.split('?')[1] || ''));

test('old settings links: old group names and the parameter drucker are read', () => {
  assert.deepEqual({ ...read('#einstellungen?g=drucker&f=code&drucker=2') }, { g: 'printer', f: 'code', printer: 2 });
  assert.deepEqual({ ...read('#einstellungen?g=konto') }, { g: 'account', f: '', printer: null });
  assert.deepEqual({ ...read('#einstellungen?drucker=4') }, { g: 'printer', f: '', printer: 4 });
});

// source guard: contract between the table of old group names and the groups the settings pages open
test('every old group name has a new name that exists in the settings page', () => {
  const text = source('settings.js') + source('scale-kit.js');
  for (const [old, name] of Object.entries(vm.runInContext('LEGACY_VALUES', ctx).settingsGroup)) assert.ok(text.includes(`grpOpen('${name}'`), `${old} -> ${name}`);
});
