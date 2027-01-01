// german-all: allow legacy names (the control tests feed the check with the old names the developer docs carried)
// j13-3, j13-6, j13-7, j13-10: identifiers, routes and command options in backticks of the developer docs exist in the code, and no route carries an
// old German name (tools/doc-names.mjs). File names and links: doc-links.test.mjs.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { checkDocNames, oldNames } from '../../tools/doc-names.mjs';
import { tempDir } from '../../tools/temp-run.mjs';

/**
 * Small example repository.
 * @param {Record<string, string>} files path -> content
 * @returns {string} root folder
 */
function fake(files) {
  const root = tempDir('doc-names-');
  for (const [rel, text] of Object.entries(files)) {
    fs.mkdirSync(path.dirname(path.join(root, rel)), { recursive: true });
    fs.writeFileSync(path.join(root, rel), text);
  }
  return root;
}

test('j13: the developer docs name only what the code has', () => {
  assert.deepEqual(checkDocNames(), []);
});

test('j13: the alias table gives the old route names, names that are still current are none', () => {
  const old = oldNames('# head\noldarea\tinvoices\toldsub=reminder;pdf=pdf\ttransition\npublic\tpublic\ta=public\ttransition\n');
  assert.deepEqual([...old], [['oldarea', 'invoices'], ['oldsub', 'reminder'], ['a', 'public']]);
});

test('j13 counter-proof: stale names, old routes and unknown options are found', () => {
  const root = fake({
    'layerholm/lib/http/api-aliases.tsv': 'rechnung\tinvoices\tmahnung=reminder\ttransition\n',
    'layerholm/lib/core.js': '// Prefix: shop\n/** @typedef {object} CoreThing */\nconst PARTS = []; // kern.spaet stood here\nexport const keys = 1;\n',
    'tools/check.mjs': "process.argv.includes('--report');\n",
    'docs/checklists.md': ['`PARTS` `CoreThing` `shop` `keys` `node tools/check.mjs --report` `POST invoices/<id>/reminder`',
      '`kern.spaet`', '`schluessel`', '`POST rechnung/<id>/mahnung`', '`node tools/check.mjs --bericht`', '- **Removed:** `gastKontenPflegen`',
      '```', '`not.checked_here`', '```'].join('\n'),
  });
  assert.deepEqual(checkDocNames(root).map((f) => f.replace('docs/checklists.md:', '')), [
    '2: "kern" in `kern.spaet` is no name in the code', '2: "spaet" in `kern.spaet` is no name in the code',
    '3: "schluessel" in `schluessel` is no name in the code',
    '4: old route name "rechnung" in `POST rechnung/<id>/mahnung`, now "invoices"',
    '4: old route name "mahnung" in `POST rechnung/<id>/mahnung`, now "reminder"',
    '5: tools/check.mjs knows no option --bericht',
  ]);
});

test('j13 counter-proof: a diagram of architecture.md is read, the code blocks of the other docs stay out', () => {
  const root = fake({
    'layerholm/lib/http/api-aliases.tsv': 'umzug\tmigration\t\ttransition\n',
    'layerholm/lib/core.js': 'export const core = { apiEntry: { apiUser: 1 } }, migration = { handle: 1 };\n',
    'docs/architecture.md': '```\ncore.apiEntry.apiUser  migration.handle  lib/http/static.js  sort by name\nschnittstelle.apiUser  umzug.handle\n```\n',
    'docs/checklists.md': '```\nnot.checked_here\n```\n',
  });
  assert.deepEqual(checkDocNames(root), ['docs/architecture.md:3: "schnittstelle" in the diagram is no name in the code',
    'docs/architecture.md:3: old route name "umzug" in the diagram, now "migration"']);
});

test('j13: a name that only a comment behind code still mentions does not count', () => {
  const root = fake({ 'layerholm/lib/core.js': 'export const keys = 1; /* was goneName */\n', 'docs/checklists.md': '`keys` `goneName`\n' });
  assert.deepEqual(checkDocNames(root), ['docs/checklists.md:1: "goneName" in `goneName` is no name in the code']);
});
