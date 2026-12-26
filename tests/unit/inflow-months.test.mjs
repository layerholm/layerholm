// Warranty from a goods receipt: date plus months as on the server (run 13, f13o). A month without that day ends on its last day.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import { addMonths } from '../../layerholm/lib/billing/purchase-receipt-data.js';

const source = fs.readFileSync(new URL('../../layerholm/public/inflow.js', import.meta.url), 'utf8');
const code = /^function inflowMonthsFrom\([\s\S]*?^\}/m.exec(source)?.[0] || '';
/** Stand-in for the helper of the app. @param {Date} d @returns {string} */
const localIsoDate = (d) => [d.getFullYear(), d.getMonth() + 1, d.getDate()].map((n) => String(n).padStart(2, '0')).join('-');

test('31.08. plus 6 months is the end of February, in the browser as on the server', () => {
  const months = vm.runInNewContext(`${code}; inflowMonthsFrom`, { localIsoDate });
  const cases = [['2026-08-31', 6, '2027-02-28'], ['2027-08-31', 6, '2028-02-29'], ['2026-01-31', 1, '2026-02-28'], ['2026-03-31', 1, '2026-04-30'],
    ['2028-02-29', 12, '2029-02-28'], ['2026-12-24', 24, '2028-12-24']];
  for (const [date, count, want] of cases) {
    assert.equal(months(date, count), want, `${date} + ${count}`);
    assert.equal(addMonths(date, count), want, `server: ${date} + ${count}`);
  }
});
