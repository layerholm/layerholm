// Entry point for "node --test tests/unit/": with --test Node (from 22) does not take a folder but loads it like a
// module – so this file. It loads all *.test.mjs next to it; their tests then run in this one process.
// Equivalent (each file in its own process): node --test "tests/unit/*.test.mjs"
'use strict';
const fs = require('node:fs');
const path = require('node:path');
const { pathToFileURL } = require('node:url');

for (const file of fs.readdirSync(__dirname).filter((f) => f.endsWith('.test.mjs')).sort()) {
  import(pathToFileURL(path.join(__dirname, file)).href);
}
