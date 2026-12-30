// A planned file in a narrow window: a weight and a duration never break between number and unit (seen while checking views with content).
import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import { source } from './browser-source.mjs';

test('every amount of a planned file stays on one line', () => {
  const ctx = vm.createContext({ esc: String, cssCol: String, fmtNum: String, pagesFmtDur: () => '1 h 02 min' });
  const part = /^const projectPlannedAmountsHtml = [\s\S]*?;$/m.exec(source('projects.js'))?.[0] ?? '';
  vm.runInContext(part.replace(/^const /, 'var '), ctx);
  const html = ctx.projectPlannedAmountsHtml({ qty: 1, duration_s: 3720, filaments: [{ type: 'PLA', color: 'red', used_g: 12.5 }] });
  assert.match(html, /<span class="nowrap">.*PLA 12\.5 g<\/span> · <span class="nowrap">1 h 02 min<\/span>$/);
  // source guard: a layout rule of the style sheet, which no script runs
  assert.match(source('style.css'), /^\.nowrap \{ white-space: nowrap; \}/m);
});
