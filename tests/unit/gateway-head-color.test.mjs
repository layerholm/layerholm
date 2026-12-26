// The guest gateway has its own style sheet (no imports from the app): its header colour must stay the petrol of the app style that a new
// installation starts with. Run: node --test tests/unit/
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const APP = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..', 'layerholm');
/** A file of the app as text. @param {string} rel */
const read = (rel) => fs.readFileSync(path.join(APP, rel), 'utf8');
/** Every value of one CSS variable inside the blocks that match. @param {string} css @param {RegExp} blocks @param {string} name */
const values = (css, blocks, name) => [...css.matchAll(blocks)].map((m) => m[0].match(new RegExp(`${name}:\\s*(#[0-9a-fA-F]{6})`))?.[1].toLowerCase()).filter(Boolean);

// source guard (file): two style sheets must agree; the gateway cannot import the app's, so there is nothing to run
test('Kopffarbe der Gast-Pforte ist die Farbe der Seitenleiste im Stil, mit dem eine neue Installation startet (hell und dunkel)', () => {
  const style = /fresh \? '([a-z]+)' : 'standard'/.exec(read('lib/db/schema.js'))?.[1];
  assert.ok(style, 'Vorgabe-Stil in schema.js gefunden');
  const app = read('public/style.css');
  const [light] = values(app, new RegExp(`:root\\[data-style="${style}"\\] \\{[^}]*\\}`, 'g'), '--lh-side');
  const [dark] = values(app, new RegExp(`:root\\[data-style="${style}"\\]\\[data-dark\\] \\{[^}]*\\}`, 'g'), '--lh-side');
  const gateway = read('gateway/public/gateway.css');
  assert.deepEqual(values(gateway, /:root \{[^}]*\}/g, '--head'), [light, dark]);
});
