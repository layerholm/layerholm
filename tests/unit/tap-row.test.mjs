// A tappable text next to a button carries the arrow „›“ (art finding A2 of audit run 1): waiting list, order mails, small parts, not picked up.
import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import { source } from './browser-source.mjs';

/** One function of a page script; an arrow function becomes a `var`, so the page context has it too. @param {string} file @param {string} name @returns {string} */
const functionOf = (file, name) => (new RegExp(`^function ${name}\\([\\s\\S]*?^}|^const ${name} = [\\s\\S]*?;$`, 'm').exec(source(file))?.[0] ?? '')
  .replace(/^const /, 'var ');

test('every text that leads somewhere beside a button shows the arrow', () => {
  const ctx = vm.createContext({
    esc: String, fmtDate: String, ICON: { trash: '' }, PRESSABLE: 'role="button"', waitingSince: () => '', mailJobStatusPill: () => '', mailJobInfo: () => '',
    fmtNum: String, iconHtml: String, calibFmtCount: String, plural: String,
  });
  for (const [file, name] of [['waiting.js', 'WAITING_KINDS'], ['waiting.js', 'waitingKind'], ['waiting.js', 'waitingLaterHtml'],
    ['waiting.js', 'waitingRowHtml'], ['mail.js', 'mailJobRowHtml'], ['small-parts.js', 'partsRowHtml'], ['uncollected.js', 'uncollectedLink'],
    ['uncollected.js', 'uncollectedRowHtml']]) {
    vm.runInContext(functionOf(file, name), ctx);
  }
  for (const html of [ctx.waitingRowHtml({ key: 'k', text: 't', link: '#x', snooze: true }), ctx.mailJobRowHtml({ id: 1, name: 'n' }),
    ctx.partsRowHtml({ id: 1, name: 'n', unit: 'Stk', stock: 1, min: null }),
    ctx.uncollectedRowHtml({ key: 'k', kind: 'wish', id: 1, title: 't', waited: 3 })]) {
    assert.match(html, /class="grow tap-row[^"]*"[\s\S]*class="chev-r" aria-hidden="true">›</);
  }
});
