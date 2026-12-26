// source guard (file): a rule about the markup of all settings pages; the effect (hidden line) shows only in a browser
// Settings: a sub section heading (.section-title) is replaced by a copy in the fold row and hidden (public/settings-groups.js grpSubFold).
// Anything that is filled later through an id inside such a heading is never seen. This holds for every heading of the settings pages.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

const folder = new URL('../../layerholm/public/', import.meta.url);

// settings-list.js draws a page of its own without folding (its count in the heading stays visible).
test('no heading of a settings card holds an element with an id', () => {
  const found = fs.readdirSync(folder).filter((f) => /^settings.*\.js$/.test(f) && f !== 'settings-list.js').flatMap((f) =>
    [...fs.readFileSync(new URL(f, folder), 'utf8').matchAll(/<div class="section-title"[^>]*>(.*?)<\/div>/gs)]
      .filter((m) => /\sid="/.test(m[1])).map((m) => `${f}: ${m[1]}`));
  assert.deepEqual(found, []);
});
