// "In Home Assistant hinzufügen": the link of the README and the two guides opens Home Assistant's own dialog for this repository.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

const REPOSITORY = 'https://github.com/layerholm/layerholm';

// source guard: the address is only text in these three files, a typo would show up nowhere else
test('every guide with the Home Assistant steps offers the one-click link to our repository', () => {
  for (const file of ['README.md', 'docs/setup.md', 'layerholm/INSTALLATION.md']) {
    const found = /\[In Home Assistant hinzufügen\]\(([^)]+)\)/.exec(fs.readFileSync(new URL(`../../${file}`, import.meta.url), 'utf8'));
    assert.ok(found, `${file}: the link is missing`);
    const link = new URL(found[1]);
    assert.equal(`${link.origin}${link.pathname}`, 'https://my.home-assistant.io/redirect/supervisor_add_addon_repository/', file);
    assert.equal(link.searchParams.get('repository_url'), REPOSITORY, file);
  }
});
