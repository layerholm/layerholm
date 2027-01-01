// A stored setting that cannot be read (damaged in the database) is named at the top of the settings page and at its field, the default is
// shown, and saving takes the default. Covers numbers that go into no amount, choices and lists, not only the amounts.
import './offline.mjs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { ok, setFeatures, waitUntil } from './helpers.mjs';
import { ownerServer, requireEdge, edgeSession, screenSize, screenShot } from './edge-page.mjs';

requireEdge();
const { S, call } = await ownerServer({ noPrinter: true });
/** The stored settings damaged by hand: each value is one the app cannot read. */
const DAMAGED = { shelf_days: '"lange"', drying_weeks: '-3', biz_pay_days: '"bald"', multicolor_name: '"beides"', vat_rates: '"19"', mail_templates: '{}',
  quiet_hours: '5', failure_markup_pct: '"much"' };
const db = new DatabaseSync(path.join(S.data, 'layerholm.db'));
for (const [key, value] of Object.entries(DAMAGED)) db.prepare('INSERT OR REPLACE INTO settings (key, value) VALUES (?, ?)').run(key, value);
db.close();
await setFeatures(call, { invoicing: true, quiet_hours: true }); // after the damage: the server keeps the settings in memory until its next own write

/** A field of the settings page. @param {string} name */
const field = (name) => `document.querySelector('#view [name="${name}"]')`;

const answer = await call('GET', 'settings');
ok(Object.keys(DAMAGED).every((key) => answer.unreadable_settings.includes(key)), `all are named (${answer.unreadable_settings})`);
ok(answer.shelf_days === undefined && answer.drying_weeks === 4 && answer.failure_markup_pct === 0, 'the app works with the defaults');

await edgeSession('edge-unreadable-', S, call, async (page, edge) => {
  for (const width of [375, 1280]) {
    await screenSize(edge, width, 800);
    await page.open('#settings', "!!document.querySelector('#set-unreadable')");
    const note = await page.inPage("document.querySelector('#set-unreadable').textContent");
    ok(['Ladenhüter', 'Steuersätze', 'Textbausteine', 'Ruhezeiten', 'Mehrfarb'].every((word) => note.includes(word)), `${width}: the note names them`);
    ok(await page.inPage(`${field('shelf_days')}.value === '90' && ${field('drying_weeks')}.value === '4'`), `${width}: the fields show the default`);
    for (const key of ['shelf_days', 'drying_weeks', 'biz_pay_days', 'multicolor_name']) {
      ok(await page.inPage(`!!${field(key)}.closest("label").querySelector(".warn-txt")`), `${width}: ${key} says it at its field`);
    }
    await page.check(String(width), 'settings with damaged values', width);
    await page.inPage("(document.querySelectorAll('dialog[open]').forEach((d) => d.close()), true)");
    await screenShot(edge, `unreadable-${width}`);
  }
  await page.inPage(`([...document.querySelectorAll('#set-unreadable a')].find((a) => a.textContent.includes('Ladenh')).click(), true)`);
  ok(await page.waitFor(`${field('shelf_days')}.checkVisibility()`), 'the name in the note leads to its field');
  await page.inPage("(document.querySelector('#set-form').requestSubmit(), true)");
  ok(await waitUntil(async () => !(await call('GET', 'settings')).unreadable_settings.includes('shelf_days'), 30000, 100), 'saving takes the default');
});
