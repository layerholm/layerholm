// Two devices: a remaining weight typed over one that changed meanwhile asks first, and a long note does not fill the question.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import { source, cut } from './browser-source.mjs';

/** The check with a person who answers this. @param {boolean} answer */
function page(answer) {
  const asked = [];
  /** The page notes the question and answers it. @param {string} m */
  const confirm = (m) => { asked.push(m); return answer; };
  const context = vm.createContext({ parseNum: Number, fmtNum: String, confirm });
  vm.runInContext(cut(source('remaining-weight.js'), 'function remainingMeasuredStands'), context);
  return { asked, stands: context.remainingMeasuredStands };
}

test('a measured value typed while the remainder changed elsewhere asks first; a consumption is simply taken off the new value', () => {
  const changed = page(false);
  assert.equal(changed.stands({ used: '', gross: '' }, 500, { g: 300 }), false);
  assert.match(changed.asked[0], /bei 300 g/);
  assert.equal(changed.stands({ gross: '900', used: '' }, 500, { g: 300 }), false);
  assert.equal(changed.stands({ used: '', gross: '' }, 500, { g: 500 }), true);
  assert.equal(changed.stands({ used: '50', gross: '' }, 500, { g: 300 }), true);
  assert.equal(changed.asked.length, 2);
});

test('a long text is shortened in the question', () => {
  const context = vm.createContext({});
  vm.runInContext(`const FORM_CHANGES_SHOWN_MAX = 60;${cut(source('form-changes.js'), 'function formChangesShort')}`, context);
  const short = context.formChangesShort(`Zeile eins\n${'x'.repeat(300)}`);
  assert.ok(short.length <= 62 && short.endsWith(' …'), short);
  assert.equal(context.formChangesShort('short'), 'short');
});

/** The question of the print form, with a server that answers these reports. @param {object[]|null} reports null = no connection @param {boolean} answer */
function strayPage(reports, answer) {
  const asked = [];
  /** The page notes the question and answers it. @param {string} m */
  const confirm = (m) => { asked.push(m); return answer; };
  const context = vm.createContext({ fmtNum: String, confirm,
    /** The preview answers with the reports, or the server is unreachable. */
    api: async () => { if (!reports) throw new Error('offline'); return { other_reports: reports }; } });
  vm.runInContext(`async ${cut(source('print-form.js'), 'function pfAskStrayUse')}`, context);
  return { asked, ask: context.pfAskStrayUse };
}

test('a report on another spool: asked, and only "OK" returns it; without a job or a connection the booking goes on unchanged', async () => {
  const report = [{ spool_id: 2, grams: 300, label: 'PLA Blau' }];
  const yes = strayPage(report, true), no = strayPage(report, false);
  assert.deepEqual([...(await yes.ask({ job_id: 1 })).return_reported], [2]);
  assert.match(yes.asked[0], /300 g auf „PLA Blau“/);
  assert.equal((await no.ask({ job_id: 1 })).return_reported, undefined);
  const manual = strayPage(report, true);
  await manual.ask({});
  assert.equal(manual.asked.length, 0);
  assert.equal((await strayPage(null, true).ask({ job_id: 1 })).return_reported, undefined);
});
