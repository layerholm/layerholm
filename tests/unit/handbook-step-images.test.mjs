// The manual chapters that are written as walk-throughs keep one image per step, the images come from tools/guide-images-steps.mjs,
// and chapter 7 names the switch of the small AMS overview the way the app calls it.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { FEATURES } from '../../layerholm/lib/core/features.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const book = fs.readFileSync(path.join(ROOT, 'docs/handbook.md'), 'utf8').replace(/\r\n/g, '\n');
/** Text of one chapter. @param {number} n @returns {string} */
const chapter = (n) => new RegExp(`\\n## ${n}\\. [\\s\\S]*?(?=\\n## |$)`).exec(book)?.[0] ?? '';

/** Images each chapter must show (names behind "desk-step-"). */
const STEPS = {
  7: ['ams-mini'],
  10: ['queue-pin'],
  13: ['library-upload', 'library-model'],
  16: ['direct-new', 'direct-window', 'direct-issue', 'invoice-details', 'customer-new', 'offer-buttons', 'invoice-preview', 'invoice', 'payment', 'reminder', 'cancel', 'credit'],
  19: ['power-price', 'power-page', 'power-idle', 'pv'],
  20: ['more', 'switchover', 'status'],
  21: ['settings-search', 'feature-search'],
  23: ['notify-way', 'notify-quiet', 'mail-server'],
  24: ['backup-now', 'backup-encryption', 'backup-nas', 'trash', 'cleanup', 'demo', 'import', 'export'],
  27: ['alert-switch', 'lock', 'locked'],
};

// source guard: the handbook and the image tool are the product here; a missing image only shows in the built PDF
test('every step of the walk-through chapters has its image, as a file and as a shot of the image tool', () => {
  const tool = fs.readFileSync(path.join(ROOT, 'tools/guide-images-steps.mjs'), 'utf8');
  for (const [n, names] of Object.entries(STEPS)) {
    for (const name of names) {
      assert.ok(chapter(Number(n)).includes(`images/desk-step-${name}.jpg`), `chapter ${n}: ${name}`);
      assert.ok(fs.existsSync(path.join(ROOT, `booklets/images/desk-step-${name}.jpg`)), `file of ${name}`);
      assert.ok(tool.includes(`step('${name}',`), `shot of ${name}`);
    }
  }
});

// source guard: the book must name the switch the way the app does; only reading both shows it
test('chapter 7 names the switch of the small AMS overview, chapter 8 points there', () => {
  const title = FEATURES.find((f) => f.key === 'ams_overview').title;
  assert.ok(chapter(7).includes(`Einstellungen › Funktionen › ${title}`));
  assert.match(chapter(8), /unten in der Druckerkarte \(Kapitel 7\)/);
});
