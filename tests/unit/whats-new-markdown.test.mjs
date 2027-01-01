// "Was ist neu?": nothing of the Markdown in CHANGELOG.md reaches the reader raw (the window after an update and „Was ist neu?“ on the status page).
import assert from 'node:assert/strict';
import fs from 'node:fs';
import test from 'node:test';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';
import { changelogEntries } from '../../layerholm/lib/core/changelog.js';

const app = new URL('../../layerholm/', import.meta.url);
/** A browser file as text. @param {string} name */
const source = (name) => fs.readFileSync(new URL(`public/${name}`, app), 'utf8');
const basics = source('basics.js'), status = source('status.js');
const page = vm.createContext({});
vm.runInContext(basics.match(/^const esc = .*$/m)[0]
  + status.slice(status.indexOf('const STATUS_MD_LIST_ITEM'), status.indexOf('/** Remembers the version shown last'))
  + ';this.md = statusMdLite', page);

test('a link opens https in a new window, any other target stays text', () => {
  const html = page.md('- **Siehe [die *Anleitung*](https://example.org/a_b?x=1&y=*2*)** und [hier](LEGACY.md), [nie](javascript:alert(1))');
  assert.match(html, /<a href="https:\/\/example\.org\/a_b\?x=1&amp;y=\*2\*" target="_blank" rel="noopener">die <i>Anleitung<\/i><\/a><\/b>/);
  assert.match(html, /und hier, nie/);
  assert.doesNotMatch(html, /javascript:|LEGACY|href="http:/);
  assert.equal(page.md('[x](https://a.org/"onclick="y)').includes('"onclick="'), false, 'a quote cannot leave the attribute');
});

test('stars inside code stay stars', () => {
  assert.match(page.md('- aus `pforte_*` wird `gateway_*`, **alle in `tests/**`**'),
    /<code>pforte_\*<\/code> wird <code>gateway_\*<\/code>, <b>alle in <code>tests\/\*\*<\/code><\/b>/);
});

test('the whole CHANGELOG arrives without raw signs', () => {
  for (const { title, md } of changelogEntries(fileURLToPath(app))) {
    const seen = page.md(md).replace(/<code>.*?<\/code>/g, '').replace(/<[^>]*>/g, '');
    const raw = seen.match(/.{0,30}(\]\(|\*\*|`|^#+ |^\|).{0,30}/m);
    assert.equal(raw, null, `${title}: ${raw?.[0]}`);
  }
});
