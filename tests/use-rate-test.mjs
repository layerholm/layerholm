// Grams per week of a spool: the card (empty forecast), the range table of the overview and the order suggestion calculate alike.
// Invented test data only, own server with an empty temp data folder on 127.0.0.1.
import { ok } from './helpers.mjs';
import { serverWithData } from './period-data.mjs';

/** Date n days before today (local). @param {number} n @returns {string} */
function daysAgo(n) {
  const d = new Date(Date.now() - n * 86400000);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

const { S, get } = await serverWithData('lh-use-rate-', (db) => {
  const spool = db.prepare("INSERT INTO spools (manufacturer, material, color, weight_g, remaining_g, status, price) VALUES (?, 'PLA', ?, 1000, ?, 'opened', 20)");
  const red = Number(spool.run('Testmarke', 'Rot', 100).lastInsertRowid);
  const old = Number(spool.run('Testmarke', 'Blau', 900).lastInsertRowid);
  const booking = db.prepare("INSERT INTO usage_log (spool_id, date, delta_g, source) VALUES (?, ?, ?, 'manual')");
  booking.run(red, daysAgo(30), -200);
  booking.run(red, daysAgo(2), -100);
  booking.run(old, daysAgo(80), -100); // makes the log older than the use of the red spool
});

try {
  const forecast = (await get('forecast')).j, reach = (await get('insights')).j.reach;
  const red = (await get('spools')).j.find((s) => s.color === 'Rot'), card = forecast[red.id];
  const table = reach.find((r) => r.label === 'Testmarke PLA Rot');
  ok(!!card && !!table, `both show the red spool (${JSON.stringify(card)} / ${JSON.stringify(table)})`);
  ok(card.per_week_g === table.per_week_g, `same grams per week: card ${card?.per_week_g}, overview ${table?.per_week_g}`);
  ok(card.days === table.days, `same range in days: ${card?.days} / ${table?.days}`);
  const need = (await get('order/suggest')).j, week = JSON.stringify(need).match(/\((\d+) g\/Woche\)/);
  ok(Number(week?.[1]) === card.per_week_g, `order suggestion: ${week?.[1]} g per week, card ${card.per_week_g}`);
} catch (e) {
  ok(false, `stopped: ${e.stack}`);
} finally {
  await S.stop();
}
