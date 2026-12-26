// Messages of a real print run against an invented Moonraker printer: the warning at the start (spool runs short, which replacement
// spool is named), the buttons of the "finished" message and the duration the finished print gets (measured, not the slicer's).
import { ok, waitUntil } from './helpers.mjs';
import { printWorld } from './print-world.mjs';

const { calls, message, printer, srv, s, call, inDb, spool, connect } = await printWorld();
/** Print the file `name` until it has started (file fetched), and wait for the warning. @param {string} name */
async function start(name) {
  printer.file = `${name}.gcode`;
  printer.state = 'printing';
  return message(`${name}: Filament wird knapp`);
}
try {
  const added = await connect({ printing: true, spool_enough: true, multi_slot: true });

  const low = await spool({});
  inDb((db) => db.prepare('UPDATE spools SET remaining_g = 100 WHERE id = ?').run(low));
  const first = await start('Clip');
  ok(first.text.includes('braucht 500 g, Rest laut App ca. 100 g') && first.text.includes('keine Ersatzrolle mit genug Rest im Lager'),
    `short, nothing to replace it (${first.text})`);
  // this printer has no multi-colour unit: no talk of a slot
  ok(first.text.includes('Leg eine Ersatzrolle bereit.') && first.text.includes('„Spule am Drucker“') && !first.text.includes('Fach'),
    `advice for the replacement spool (${first.text})`);

  // the job ends: "finished" with three buttons that book this job
  printer.state = 'complete';
  const done = await message('Clip', 2);
  const job = inDb((db) => db.prepare("SELECT id FROM printer_jobs WHERE name LIKE 'Clip%'").get().id);
  const buttons = done.reply_markup?.inline_keyboard;
  ok(buttons?.[0].map((b) => b.callback_data).join() === `b:${job}:good,b:${job}:flawed,b:${job}:failed`, `three booking buttons (${JSON.stringify(buttons)})`);
  ok(buttons?.[0].map((b) => b.text).join() === '✓ Gut,~ Mängel,✗ Fehldruck', 'button labels');

  // three spools are enough now: same maker and colour before similar colour, opened before new, then the smallest
  const big = await spool({ location: 'Gross' }), small = await spool({ location: 'Klein' }), fresh = await spool({ status: 'new', location: 'Neu' });
  const near = await spool({ manufacturer: 'Other', color: 'Feuer', color_hex: '#FE0101', location: 'Aehnlich' });
  inDb((db) => {
    for (const [id, rest] of [[big, 900], [small, 600], [fresh, 550], [near, 520]]) db.prepare('UPDATE spools SET remaining_g = ? WHERE id = ?').run(rest, id);
    db.prepare("UPDATE spools SET status = 'empty', remaining_g = 0 WHERE id <> ? AND id NOT IN (?, ?, ?, ?)").run(low, big, small, fresh, near);
  });
  /** Change the spools, let the printer finish and start the next file; returns the line naming the replacement. @param {string} name @param {string} [sql] */
  const replacement = async (name, sql) => {
    printer.state = 'standby';
    await waitUntil(() => inDb((db) => !db.prepare('SELECT 1 FROM printer_jobs WHERE ended_at IS NULL').get()), 20000);
    if (sql) inDb((db) => db.exec(sql));
    return (await start(name)).text.split('\n')[2];
  };
  const spare = await replacement('Zweiter');
  ok(spare === '   → Ersatz: Acme PLA Rot (Klein), ca. 600 g', `opened before new, the smallest that is enough (${spare})`);
  const unit = inDb((db) => db.prepare("INSERT INTO ams_units (name, type, slots, sort, printer_id) VALUES ('Box', 'AMS', 4, 9, ?)").run(added.id).lastInsertRowid);
  const inUnit = await replacement('Dritter', `UPDATE spools SET ams_unit_id = ${Number(unit)}, ams_slot = 2 WHERE id = ${fresh};
    UPDATE spools SET ams_unit_id = ${Number(unit)}, ams_slot = 1 WHERE id = ${low}`);
  ok(inUnit.includes('(Neu), ca. 550 g'), `a spool already in the unit comes first (${inUnit})`);
  const bigger = await replacement('Vierter', `UPDATE spools SET status = 'empty', ams_unit_id = NULL, remaining_g = 0 WHERE id IN (${fresh}, ${small})`);
  ok(bigger.includes('(Gross), ca. 900 g'), `the next one of the same maker and colour (${bigger})`);
  const similar = await replacement('Fünfter', `UPDATE spools SET status = 'empty', remaining_g = 0 WHERE id = ${big}`);
  ok(similar === '   → Ersatz: Other PLA Feuer (Aehnlich), ca. 520 g, ähnliche Farbe', `similar colour last, 520 g just enough for 500 g (${similar})`);
  const none = await replacement('Sechster', `UPDATE spools SET remaining_g = 519 WHERE id = ${near}`);
  ok(none === '   → keine Ersatzrolle mit genug Rest im Lager', `519 g is under 3 % + 5 g of reserve (${none})`);

  // booked automatically: the finished print gets the measured time (2 h), not the 1 h 2 min of the slicer, and can be rated
  await call('PUT', 'settings', { auto_book: 1 });
  printer.state = 'standby';
  await waitUntil(() => inDb((db) => !db.prepare('SELECT 1 FROM printer_jobs WHERE ended_at IS NULL').get()), 20000);
  inDb((db) => db.exec(`UPDATE spools SET remaining_g = 900 WHERE id = ${low}`));
  printer.file = 'Siebter.gcode';
  printer.state = 'printing';
  /** The job of the seventh file. @returns {any} */
  const running = () => inDb((db) => db.prepare("SELECT id, print_id FROM printer_jobs WHERE name LIKE 'Siebter%'").get());
  await waitUntil(() => !!running()?.print_id, 20000);
  inDb((db) => db.prepare('UPDATE printer_jobs SET started_at = ?, start_exact = 1 WHERE id = ?').run(new Date(Date.now() - 7200000).toISOString(), running().id));
  printer.state = 'complete';
  /** Its print. @returns {any} */
  const printed = () => inDb((db) => db.prepare('SELECT id, duration_s FROM prints WHERE id = ?').get(running().print_id));
  await waitUntil(() => printed()?.duration_s > 7000, 20000);
  ok(printed()?.duration_s >= 7200 && printed().duration_s < 7260, `duration of the print is the measured one (${printed()?.duration_s} s)`);
  await waitUntil(() => calls().some((c) => JSON.stringify(c.fields).includes(`r:${printed().id}:good`)), 20000);
  const rate = calls().find((c) => c.fields.reply_markup && JSON.stringify(c.fields.reply_markup).includes(`r:${printed().id}:good`));
  ok(rate?.fields.reply_markup.inline_keyboard[0].map((b) => b.callback_data).join() === ['good', 'flawed', 'failed'].map((r) => `r:${printed().id}:${r}`).join(),
    'three rating buttons for the booked print');
} finally {
  await s.stop();
  srv.close();
}
