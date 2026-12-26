// Messages on the real way: set up the state, the app's own timers run (tests/fake-telegram.mjs makes hourly checks quick, fake-clock.mjs
// sets the day) and the message arrives at the stand-in Telegram. Checks text, numbers, dates, one and several, the calendar week at the
// turn of the year and days across the change to summer time.
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { pathToFileURL } from 'node:url';
import { startServer, client, ok, tempDir, waitUntil, TESTS } from './helpers.mjs';

const LOG = path.join(tempDir('tg-'), 'telegram.jsonl');
/** Offset so that the app believes it is `iso`. @param {string} iso @returns {Record<string, string>} */
const at = (iso) => ({ LAYERHOLM_TEST_CLOCK_OFFSET_MS: String(Date.parse(iso) - Date.now()), TZ: 'Europe/Berlin', LAYERHOLM_FAKE_TG: LOG, LAYERHOLM_FAKE_TICK_MS: '300' });
/** Everything Telegram got so far. @returns {Array<{ method: string, fields: any }>} */
const calls = () => (fs.existsSync(LOG) ? fs.readFileSync(LOG, 'utf8').split('\n').filter(Boolean).map((l) => JSON.parse(l)) : []);
/** Texts of the messages whose text contains `part`. @param {string} part @returns {string[]} */
const texts = (part) => calls().filter((c) => c.method === 'sendMessage').map((c) => c.fields.text).filter((t) => t.includes(part));
/** Wait for a message with `part`; '' if none comes. @param {string} part @returns {Promise<string>} */
const message = async (part) => ((await waitUntil(() => texts(part).length > 0, 20000)) ? texts(part)[0] : '');

const load = ['fake-clock.mjs', 'fake-telegram.mjs'].map((f) => `--import=${pathToFileURL(path.join(TESTS, f)).href}`);
// Friday 1 January 2027, 10:05 in Berlin: still calendar week 53 of 2026
let s = await startServer({ args: load, env: at('2026-12-31T09:05:00Z') });
const call = client(s.H);
/** Change the database of the app directly (states the interface cannot set in the past). @param {(db: DatabaseSync) => void} fn */
function inDb(fn) {
  const db = new DatabaseSync(path.join(s.data, 'layerholm.db'));
  try { fn(db); } finally { db.close(); }
}
/**
 * Restart on another day. A message is taken out of the queue only after Telegram has it; ended in between, the app sends it again on purpose.
 * So wait until nothing is on its way any more.
 * @param {string} iso
 * @returns {Promise<any>} the new server
 */
async function restart(iso) {
  let waiting = 0;
  const count = 'SELECT COUNT(*) AS n FROM notify_queue';
  if (!(await waitUntil(() => { inDb((db) => { waiting = Number(db.prepare(count).get()?.n); }); return waiting === 0; }, 20000))) throw new Error('messages stay in the queue');
  return s.restartServer(at(iso));
}
/** A spool. @param {object} more @returns {Promise<number>} id */
const spool = async (more) => (await call('POST', 'spools', { manufacturer: 'Acme', material: 'PETG', color: 'Rot',
  weight_g: 1000, price: 20, status: 'opened', ...more })).body.id;
try {
  await call('POST', 'auth/setup', { name: 'chef', password: crypto.randomBytes(9).toString('hex') });
  // fourteen opened PETG spools, opened 1 November: 61 days open, PETG may lie 4 weeks
  const ids = [];
  for (let i = 0; i < 14; i++) ids.push(await spool({ color: `Farbe ${i}`, location: 'Regal' }));
  inDb((db) => db.exec("UPDATE spools SET opened_at = '2026-11-01', unpacked_at = NULL, dried_at = NULL"));
  await call('PUT', 'notify/config', { channel: 'telegram', tg_token: `123456:${'a'.repeat(30)}`, tg_chat: '42' });

  const dry = await message('getrocknet werden');
  ok(dry.includes('14 Rollen sollten getrocknet werden'), `dry hint counts the spools (${dry.split('\n')[0]})`);
  ok(dry.split('\n• ').length - 1 === 12 && dry.includes('… und 2 weitere'), 'twelve lines, then "… und 2 weitere"');
  ok(dry.includes('(Regal): seit 60 Tagen offen/ungetrocknet'), 'days open: 1 November to 31 December = 60');

  // Sunday 3 January is still week 2026-W53: nothing new. Monday 4 January is week 1: again, and the shelf warmers
  s = await restart('2027-01-03T09:05:00Z');
  await new Promise((r) => setTimeout(r, 2000)); // several 300 ms ticks have to pass to see that nothing is sent
  ok(texts('getrocknet werden').length === 1, 'same calendar week over the turn of the year: not sent again');
  for (const id of ids.slice(1)) await call('PUT', `spools/${id}`, { location: 'Keller' });
  inDb((db) => db.prepare("UPDATE spools SET opened_at = '2027-01-01' WHERE id <> ?").run(ids[0]));
  s = await restart('2027-01-04T09:05:00Z');
  ok(await waitUntil(() => texts('getrocknet werden').length === 2, 20000), 'Monday of week 1: sent again');
  ok(texts('getrocknet werden')[1]?.includes('1 Rolle sollte getrocknet werden'), 'one spool: singular');
  const shelf1 = await message('offen herum');
  ok(shelf1 === '', 'shelf warmers: none is unused for more than 90 days yet');

  // summer time starts on 28 March 2027: 1 March to 31 March are still 30 days; shelf warmers: one spool, 150 days unused
  inDb((db) => {
    db.prepare("UPDATE spools SET status = 'empty', remaining_g = 0 WHERE id <> ?").run(ids[0]);
    db.prepare("UPDATE spools SET opened_at = '2027-03-01' WHERE id = ?").run(ids[0]);
    db.exec("DELETE FROM alert_state WHERE key LIKE 'n:dryrec%' OR key LIKE 'n:shelf%'");
  });
  s = await restart('2027-03-31T08:05:00Z');
  ok((await message('seit 30 Tagen offen')) !== '', 'days across the clock change: 30');
  const old = await spool({ color: 'Blau', location: 'Kiste' });
  inDb((db) => db.prepare("UPDATE spools SET opened_at = '2026-11-03' WHERE id = ?").run(old));
  s = await restart('2027-04-05T08:05:00Z');
  const shelf = await message('offen herum');
  ok(shelf.includes('1 Rolle liegt offen herum') && /Blau \(Kiste\): 153 Tage/.test(shelf), `one shelf warmer, 3 Nov to 5 Apr = 153 days (${shelf.split('\n')[0]})`);

  // almost empty in the AMS: samples are no stock; minimum stock
  s = await restart('2027-06-07T12:00:00Z');
  const low = await spool({ material: 'PLA', color: 'Gold' });
  await spool({ material: 'PLA', color: 'Gold' });
  const sample = await spool({ material: 'PLA', color: 'Gold' });
  inDb((db) => {
    const unit = db.prepare("INSERT INTO ams_units (name, type, slots, sort, printer_id) VALUES ('AMS A', 'AMS', 4, 1, 1)").run().lastInsertRowid;
    db.prepare('UPDATE spools SET ams_unit_id = ?, ams_slot = 1, remaining_g = 40 WHERE id = ?').run(Number(unit), low);
    db.prepare('UPDATE spools SET is_sample = 1 WHERE id = ?').run(sample);
    db.prepare("INSERT INTO sorts (manufacturer, material, color, min_stock) VALUES ('Acme', 'PLA', 'Gold', 3)").run();
  });
  const empty = await message('Rolle fast leer');
  ok(empty.includes('(AMS A, Fach 1) hat nur noch 40 g. Im Lager: 1 Rolle.'), `sample spool is not counted as spare (${empty.split('\n')[1]})`);
  const min = await message('Mindestbestand');
  ok(min.includes('Acme PLA Gold: noch 2 von mindestens 3.'), `minimum stock without samples (${min.split('\n')[1]})`);

  // delivery date: one part, the date was yesterday; lent spool overdue (reminders at 10 o'clock)
  await call('PUT', 'settings', { ui: { features: { delivery_date: true, parts_list: true, lent: true, dunning: true, invoicing: true, customers: true, board: true } } });
  const project = (await call('POST', 'projects', { name: 'Halter' })).body;
  await call('POST', 'planned/upload?name=Holder.gcode', '; estimated printing time (normal mode) = 1h 0m 0s\n; filament used [g] = 1\n; filament_type = PLA\nG28\n', 'a',
    'application/octet-stream');
  inDb((db) => {
    db.prepare('UPDATE planned_prints SET project_id = ?').run(project.id);
    db.prepare("UPDATE projects SET due_date = '2027-06-09' WHERE id = ?").run(project.id);
    db.prepare("UPDATE spools SET lent_at = '2027-05-01', lent_until = '2027-06-01', lent_to = 'Kim' WHERE id = ?").run(old);
  });
  s = await restart('2027-06-10T08:05:00Z');
  const due = await message('Liefertermin Halter');
  ok(due.includes('1 Tag überfällig · 0 von 1 Teil fertig · noch ca. 1 h Druck'), `overdue by one day, one part (${due.split('\n')[1]})`);
  const lent = await message('noch verliehen');
  ok(lent.includes('Verliehen seit 01.05.2027, zurück sollte sie bis 01.06.2027.') && !lent.includes('Kim'), 'lent spool: dates, no name');
  // due in two days (warn from two days before), due today: the calendar days count, not the hours to midnight
  for (const [day, label] of [['2027-06-12', 'noch 2 Tage'], ['2027-06-10', 'heute fällig'], ['2027-06-11', 'noch 1 Tag']]) {
    inDb((db) => {
      db.prepare('UPDATE projects SET due_date = ? WHERE id = ?').run(day, project.id);
      db.exec("DELETE FROM alert_state WHERE key LIKE 'n:due%'");
    });
    s = await restart('2027-06-10T08:05:00Z');
    ok((await message(`${label} · 0 von 1 Teil`)) !== '', `due ${day}, seen on 10 June: ${label}`);
  }

  // price alert and dunning: comma in amounts, one day overdue
  const item = (await call('POST', 'shopping', { kind: 'other', description: 'Kleber', url: 'https://x.test/p', target_price: 13 })).body;
  inDb((db) => db.prepare('UPDATE shopping SET shop_price = 12.5, target_price = 13 WHERE id = ?').run(item.id));
  await call('POST', 'shopping/check', { id: item.id });
  const price = await message('Wunschpreis erreicht');
  ok(price.includes('Kleber: 12,50 € bei x.test (Wunsch 13,00 €)'), `price alert (${price.split('\n')[1]})`);
  await call('PUT', 'settings', { biz_name: 'Werkstatt', biz_street: 'Weg 1', biz_zip: '12345', biz_city: 'Ort', biz_taxno: '11/111/11111', biz_small: '1' });
  await call('PUT', 'settings', { dun_days: [1, 7, 14] });
  const customer = (await call('POST', 'customers', { name: 'Kunde Kim', street: 'Str. 2', zip: '12345', city: 'Ort' })).body;
  await call('PUT', `projects/${project.id}`, { name: 'Halter', customer_id: customer.id, price_agreed: 120.5 });
  const invoice = (await call('POST', `invoices/project/${project.id}`, { service_date: '2027-06-01' })).body;
  inDb((db) => db.prepare("UPDATE invoices SET due_date = '2027-06-10' WHERE id = ?").run(invoice.id));
  s = await restart('2027-06-11T08:05:00Z');
  const dunning = await message('offen 120,50 €');
  ok(dunning.includes('1 Tag überfällig · offen 120,50 €') && !dunning.includes('Kim'), `dunning reminder, no name (${dunning.split('\n')[1]})`);
  // a fee of an earlier reminder belongs to what is open
  inDb((db) => db.prepare("INSERT INTO dunnings (invoice_id, level, date, pay_until, fee, open_amount) VALUES (?, 1, '2027-06-01', '2027-06-08', 5, 120.5)").run(invoice.id));
  s = await restart('2027-06-11T08:05:00Z');
  ok((await message('offen 125,50 € mit Mahngebühr')) !== '', 'next reminder: the total with the dunning fee');

  // one print in a month, and stock that lasts one day: singular in the monthly report and the order suggestion
  inDb((db) => {
    db.exec("INSERT INTO prints (date, name, success, duration_s, grams, cost_total, created_at) VALUES ('2027-05-10', 'Vase', 1, 3600, 10, 1, 'x')");
    db.prepare("UPDATE spools SET status = 'opened', remaining_g = 10 WHERE id = ?").run(low);
    db.prepare("UPDATE spools SET status = 'empty', remaining_g = 0 WHERE id <> ?").run(low);
    db.exec('DELETE FROM usage_log; DELETE FROM sorts');
    db.prepare("INSERT INTO usage_log (spool_id, date, delta_g) VALUES (?, '2027-03-13', -900)").run(low);
  });
  const report = (await call('GET', 'comfort/report?month=2027-05')).body;
  ok(/🖨 1 Druck, alle gelungen/.test(report.text), `monthly report, one print (${report.text.split('\n')[0]})`);
  const suggestions = JSON.stringify((await call('GET', 'order/suggest')).body);
  ok(/reicht nur noch ~1 Tag \(/.test(suggestions), `order suggestion: one day (${suggestions.slice(0, 300)})`);
} finally {
  await s.stop();
}
