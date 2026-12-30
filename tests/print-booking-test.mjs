// Booking prints: a deleted print no longer counts as consumption; one job books only once, measured power.
// One server for all parts, run in this order: the consumption figures need a list without prints.
import { ok, sharedServer } from './helpers.mjs';
import crypto from 'node:crypto';
import { DatabaseSync } from 'node:sqlite';

const { s, admin, peer } = await sharedServer();
await admin('POST', 'auth/setup', { name: 'chef', password: 'print-booking-password' });

// ---------- consumption-deleted-print ----------
// A deleted print "with filament back" no longer counts as consumption (check run 9, F9-02): overview (consumption by
// material, bars) shows 0; restored from the trash it counts again. Control test: without consumptionCounts
// (lib/inventory/spool-booking.js) 0.3 kg / 7.50 € would remain after deleting.
{
  const call = peer({ strictMode: true });
  /** Consumption by material in kg. @param {any} j response of insights @returns {number} */
  const kg = (j) => Math.round((j.use_by_material || []).reduce((a, x) => a + x.kg, 0) * 1000) / 1000;
  /** Sum of the consumption bars in kg. @param {any} j @returns {number} */
  const barsKg = (j) => Math.round((j.months || []).reduce((a, m) => a + m.kg, 0) * 1000) / 1000;
  try {
    const sp = await call('POST', 'spools', { manufacturer: 'M', material: 'PETG', color: 'Blau', weight_g: 1000, price: 25, status: 'opened', remaining_g: 900 });
    const d = await call('POST', 'prints', { name: 'versehentlich doppelt', duration_s: 3600, items: [{ spool_id: sp.id, grams: 300 }] });
    const before = await call('GET', 'insights?period=month');
    ok(kg(before) === 0.3 && barsKg(before) === 0.3, `vorher: 0,3 kg Verbrauch (${kg(before)} / ${barsKg(before)})`);
    const way = await call('DELETE', `prints/${d.id}?restore=1`);
    const to = await call('GET', 'insights?period=month');
    ok(to.prints.count === 0 && kg(to) === 0 && barsKg(to) === 0,
      `nach Löschen mit Gutschrift: kein Verbrauch mehr (Drucke ${to.prints.count}, ${kg(to)} kg, Balken ${barsKg(to)} kg)`);
    await call('POST', `trash/${way.trash_id}/restore`);
    const again = await call('GET', 'insights?period=month');
    ok(kg(again) === 0.3 && barsKg(again) === 0.3, `aus dem Papierkorb zurückgeholt: zählt wieder (${kg(again)} / ${barsKg(again)})`);
  } catch (e) {
    ok(false, `Abbruch: ${e.stack}`);
  }
}

// ---------- overfilled spool ----------
// A spool that holds more than its nominal weight (two part spools merged) gets the grams of a deleted or changed print back in full; a normal spool
// is still capped at its nominal weight.
{
  const call = peer({ strictMode: true });
  /** Spool of 1000 g with this remaining weight. */
  const make = (rest) => call('POST', 'spools', { manufacturer: 'M', material: 'PETG', color: 'Rot', weight_g: 1000, price: 25, status: 'opened', remaining_g: rest });
  /** Remaining weight of a spool. */
  const left = async (id) => (await call('GET', `spools/${id}`)).remaining_g;
  /** A print from one spool. */
  const print = (id, grams) => call('POST', 'prints', { name: 'Druck', duration_s: 60, items: [{ spool_id: id, grams }] });
  try {
    const merged = await make(900);
    await call('PUT', `spools/${merged.id}`, { remaining_g: 1500 });
    const one = await print(merged.id, 100);
    await call('PUT', `prints/${one.id}`, { items: [{ id: (await call('GET', 'prints')).find((p) => p.id === one.id).items[0].id, grams: 50 }] });
    ok(await left(merged.id) === 1450, `100 g changed to 50 g: 1450 g (${await left(merged.id)})`);
    await call('DELETE', `prints/${one.id}?restore=1`);
    ok(await left(merged.id) === 1500, `deleted with filament back: 1500 g again (${await left(merged.id)})`);
    const slight = await make(900);
    await call('PUT', `spools/${slight.id}`, { remaining_g: 1050 });
    const two = await print(slight.id, 100);
    await call('DELETE', `prints/${two.id}?restore=1`);
    ok(await left(slight.id) === 1050, `below the nominal weight after the print: still 1050 g (${await left(slight.id)})`);
    const normal = await make(1000);
    const three = await print(normal.id, 100);
    await call('PUT', `spools/${normal.id}`, { remaining_g: 1000 });
    await call('DELETE', `prints/${three.id}?restore=1`);
    ok(await left(normal.id) === 1000, `a spool weighed full after the print stays at 1000 g (${await left(normal.id)})`);
  } catch (e) {
    ok(false, `Abbruch: ${e.stack}`);
  }
}

// ---------- print-capture ----------
// Capture print: the same job from the printer only once (spool not charged repeatedly), measured power from the input.
{
  const app = s;
  const call = peer();

  try {
    await call('PUT', 'settings', { power_price: 0.32, consumables_default_per_h: 0, failure_markup_pct: 0 });
    const printer = (await call('GET', 'printers')).body[0];
    await call('PUT', `printers/${printer.id}`, { name: printer.name, price: 0, lifetime_hours: 3000, power_w: 120, active: true });
    const spool = (await call('POST', 'spools', { manufacturer: 'Test', material: 'PLA', weight_g: 1000, price: 20, status: 'new' })).body;
    const db = new DatabaseSync(`${app.data}/layerholm.db`);
    const jobId = Number(db.prepare("INSERT INTO printer_jobs (task_key, name, state, started_at, ended_at, printer_id) VALUES ('t1', 'Job', 'FINISH', ?, ?, ?)")
      .run('2026-11-27T08:00:00Z', '2026-11-27T09:00:00Z', printer.id).lastInsertRowid);
    db.close();

    // ---- same job: twice at the same time and once afterwards ----
    const body = { name: 'Job', job_id: jobId, duration_s: 3600, items: [{ spool_id: spool.id, grams: 10 }] };
    const [a, b] = await Promise.all([call('POST', 'prints', body), call('POST', 'prints', body)]);
    const c = await call('POST', 'prints', body);
    const codes = [a.status, b.status, c.status].sort();
    ok(JSON.stringify(codes) === '[201,409,409]', `nur ein Druck angelegt, sonst 409: ${codes.join(', ')}`);
    const duplicate = [a, b, c].find((r) => r.status === 409);
    ok(/schon als Druck #\d+ erfasst/.test(duplicate.body.error), `verständliche Meldung: ${duplicate.body.error}`);
    const rest = (await call('GET', `spools/${spool.id}`)).body;
    ok(Math.abs(rest.remaining_g - 990) < 0.01, `Rolle nur einmal belastet: ${rest.remaining_g} g`);
    const prints = (await call('GET', 'prints')).body;
    const list = Array.isArray(prints) ? prints : prints.items;
    ok(list.filter((p) => p.name === 'Job').length === 1, 'genau ein Druck zum Auftrag');
    // a deleted print releases the job again (capture anew after an error)
    const first = [a, b, c].find((r) => r.status === 201).body.id;
    const deleted = await call('DELETE', `prints/${first}?restore=1`);
    ok((await call('POST', 'prints', body)).status === 201, 'nach dem Löschen lässt sich der Auftrag neu erfassen');
    // the old print from the trash would charge the spool a second time → 409
    const back = await call('POST', `trash/${deleted.body.trash_id}/restore`);
    ok(back.status === 409 && /neu erfasst/.test(back.body.error || ''), `Wiederherstellen nach Neuerfassung abgelehnt: ${back.status} ${back.body.error}`);
    const rest2 = (await call('GET', `spools/${spool.id}`)).body;
    ok(Math.abs(rest2.remaining_g - 990) < 0.01, `Rolle weiter nur einmal belastet: ${rest2.remaining_g} g`);

    // ---- measured power from the input: 450 Wh × 0.32 €/kWh = 0.14 € instead of flat rate 120 W × 1 h = 0.04 € ----
    const power = await call('POST', 'prints', { name: 'Strom', duration_s: 3600, energy_wh: 450, items: [] });
    ok(power.status === 201 && power.body.cost.power === 0.14, `Strom gemessen: ${power.body.cost && power.body.cost.power} €`);
    const saved = (await call('GET', 'prints')).body;
    const line = (Array.isArray(saved) ? saved : saved.items).find((p) => p.id === power.body.id);
    ok(line && line.energy_wh === 450, `energy_wh gespeichert: ${line && line.energy_wh}`);
    // implausible power (typo 1e9 Wh = €320,000) is rejected
    const huge = await call('POST', 'prints', { name: 'Strom', duration_s: 3600, energy_wh: 1e9, items: [] });
    ok(huge.status === 400 && /Strom/.test(huge.body.error), `1e9 Wh abgelehnt: ${huge.status} ${huge.body.error}`);
    ok((await call('POST', 'prints', { name: 'Strom', duration_s: 3600, energy_wh: -5, items: [] })).status === 400, 'negativer Strom abgelehnt');

    // ---- same file printed twice: capturing via the file binds only the most recent open job ----
    const db2 = new DatabaseSync(`${app.data}/layerholm.db`);
    /**
     * Create a finished print job for the file zweimal.3mf.
     * @param {string} key job key
     * @returns {number} id of the job
     */
    const newJob = (key) => Number(db2.prepare("INSERT INTO printer_jobs (task_key, name, state, started_at, ended_at, printer_id, file_name) "
       + "VALUES (?, 'Twice', 'FINISH', ?, ?, ?, 'twice.3mf')")
      .run(key, '2026-11-27T10:00:00Z', '2026-11-27T11:00:00Z', printer.id).lastInsertRowid);
    const j1 = newJob('z1'), j2 = newJob('z2');
    db2.close();
    const overFile = await call('POST', 'prints', { name: 'Twice', file_name: 'twice.3mf', duration_s: 3600, items: [], delete_file: false });
    ok(overFile.status === 201, 'Druck über die Datei erfasst');
    const withJob = await call('POST', 'prints', { name: 'Twice', job_id: j1, duration_s: 3600, items: [] });
    ok(withJob.status === 201, `der andere Auftrag derselben Datei lässt sich noch mit seiner job_id erfassen (${withJob.status}, j2=${j2})`);
  } catch (err) {
    ok(false, `Abbruch: ${err.message}`);
  }
}

await s.stop();
