// Electricity price by time of day, over the API of a running app: settings, price line, preview, changed duration of a print, estimates,
// electricity page, and switching the mode leaves booked prints alone. Invented data, own server with an empty temp data folder.
import { ok } from './helpers.mjs';
import { serverWithData } from './period-data.mjs';

process.env.TZ = 'Europe/Berlin';
// 18 December 2026, 05:00 to 07:00 local (04:00Z to 06:00Z): one hour in the night window, one after it
const NIGHT = { power_price: 0.4, power_price_mode: 'time', power_windows: [{ from: '22:00', to: '06:00', price: '0,20', days: [] }] };

const { S, printerId, send, get } = await serverWithData('lh-power-tariff-', (db, printer) => {
  db.prepare('UPDATE printers SET power_w = 500, price = 0 WHERE id = ?').run(printer);
  db.exec(`INSERT INTO prints (id, printer_id, name, date, duration_s, grams, cost_total, cost_power, cost_material)
      VALUES (1, ${printer}, 'Gebucht', '2026-12-18', 7200, 10, 1.11, 1.11, 0);
    INSERT INTO printer_jobs (id, task_key, name, state, started_at, ended_at, start_exact, printer_id, print_id)
      VALUES (7, 'k', 'Gebucht', 'FINISH', '2026-12-18T04:00:00Z', '2026-12-18T06:00:00Z', 1, ${printer}, 1);
    INSERT INTO power_log (hour, key, role, wh, printing_wh) VALUES ('2026-12-18T04', 'a', 'printer', 500, 500), ('2026-12-18T05', 'a', 'printer', 500, 500)`);
});
/** Stored power cost of the booked print. @returns {Promise<number>} */
const stored = async () => (await get('prints')).j.find((p) => p.id === 1).cost_power;
/** Preview of the job. @param {Record<string, unknown>} body */
const preview = async (body) => (await send('POST', 'prints/preview', { printer_id: printerId, duration_s: 7200, items: [], ...body })).j;

try {
  ok((await get('pv/price')).j.mode === 'single', 'factory default: one price');
  await send('PUT', 'settings', { power_price: 0.4, ui: { features: { what_costs: true } } });
  const before = await preview({ job_id: 7 });
  ok(before.power === 0.4 && before.power_price === undefined, `one price: 1 kWh at 0.40, no price note (${before.power})`);

  const bad = await send('PUT', 'settings', { power_price_mode: 'time', power_windows: [{ from: '10:00', to: '10:00', price: 0.2 }] });
  ok(bad.s === 400, `an empty time window is refused (${bad.s})`);
  ok((await send('PUT', 'settings', NIGHT)).s === 200, 'night window saved');
  ok(await stored() === 1.11, 'switching leaves the booked print alone');

  const timed = await preview({ job_id: 7 });
  ok(timed.power === 0.3 && timed.power_price === 0.3, `preview of the job: the price of its time (${timed.power})`);
  const ahead = await preview({});
  ok(ahead.power === 0.4 && ahead.power_price_basis === 'base', `advance estimate: base price (${ahead.power})`);
  const rates = (await get('costrates')).j;
  ok(/Grundpreis von 0,40/.test(rates.power_note || ''), `rates name the price (${rates.power_note})`);
  const what = (await send('POST', 'what-costs', { grams: 100, seconds: 7200 })).j;
  ok(/Grundpreis von 0,40/.test(what.power_note || ''), `calculator names the price (${what.power_note})`);

  const page = (await get('power/stats?days=92')).j;
  const month = page.monthly.find((m) => m.month === '2026-12');
  ok(Math.round(month.eur * 100) === 30 && page.tariff.mode === 'time', `electricity page: the same 0.30 (${month.eur})`);

  // changed duration of an unmeasured print: flat power at the price of the job's time (05:00 to 06:00, night)
  await send('PUT', 'prints/1', { duration_s: 3600 });
  ok(await stored() === 0.1, `changed duration: 0.5 kWh in the night window (${await stored()})`);

  await send('PUT', 'settings', { power_price_mode: 'single' });
  ok(await stored() === 0.1, 'switching back leaves the print alone');
} finally {
  await S.stop();
}
