// Several printers with different rates: the cost preview and the saved print take the same printer (the job's or the chosen one), the printer of a
// recorded print can be changed, the overview names the rates of each, the queue says nothing is missing that it only does not know, and the
// Snapmaker U1 gets no "Spule am Drucker" slot. Stand-ins only.
import { DatabaseSync } from 'node:sqlite';
import { ok, startServer, client, setFeatures, waitUntil } from './helpers.mjs';
import { startFakeMoonraker, queueTestFile, statePolls } from './fake-moonraker.mjs';

const s = await startServer();
const call = client(s.H);
const moon = await startFakeMoonraker('plain'), u1 = await startFakeMoonraker('u1');
try {
  await call('POST', 'auth/setup', { name: 'chef', password: 'printer-choice-password' });
  await call('PUT', 'settings', { power_price: 0.3, consumables_default_per_h: 0, failure_markup_pct: 0 });
  const first = (await call('GET', 'printers')).body[0];
  await call('PUT', `printers/${first.id}`, { name: 'Alt', price: 0, lifetime_hours: 3000, power_w: 100, active: true });
  const second = (await call('POST', 'printers', { name: 'Neu', price: 600, lifetime_hours: 3000, power_w: 200, active: true })).body;
  const spool = (await call('POST', 'spools', { manufacturer: 'M', material: 'PLA', color: 'Rot', weight_g: 1000, price: 20, status: 'new' })).body;
  const db = new DatabaseSync(`${s.data}/layerholm.db`);
  const jobId = Number(db.prepare("INSERT INTO printer_jobs (task_key, name, state, started_at, ended_at, printer_id) VALUES ('c1', 'Job', 'FINISH', ?, ?, ?)")
    .run('2026-12-20T08:00:00Z', '2026-12-20T09:00:00Z', second.id).lastInsertRowid);
  db.close();

  // ---- preview and saved print: the job's printer ----
  const body = { name: 'Job', job_id: jobId, duration_s: 3600, items: [{ spool_id: spool.id, grams: 30 }] };
  const preview = (await call('POST', 'prints/preview', body)).body;
  const saved = (await call('POST', 'prints', body)).body.cost;
  ok(preview.total === saved.total && preview.depreciation === saved.depreciation && saved.depreciation === 0.2,
    `preview equals saved print of the second printer (preview ${preview.total} / ${preview.depreciation}, saved ${saved.total} / ${saved.depreciation})`);

  // ---- change the printer of a recorded print ----
  const hand = (await call('POST', 'prints', { name: 'Hand', printer_id: first.id, duration_s: 3600, items: [{ spool_id: spool.id, grams: 10 }] })).body;
  await call('PUT', `prints/${hand.id}`, { printer_id: second.id });
  const moved = (await call('GET', `prints?id=${hand.id}`)).body[0];
  ok(moved.printer_id === second.id && moved.cost_depreciation === 0.2 && moved.cost_power === 0.06,
    `the other printer: its depreciation and watts (${moved.printer_id}, ${moved.cost_depreciation}, ${moved.cost_power})`);
  const unknown = await call('PUT', `prints/${hand.id}`, { printer_id: 9999 });
  ok(unknown.status === 400, `a printer that does not exist is refused (${unknown.status})`);

  // ---- rates per printer ----
  for (const [what, got] of [['overview', (await call('GET', 'insights?period=all')).body.rates], ['settings', (await call('GET', 'costrates')).body]]) {
    const lines = (got.per_printer || []).map((p) => `${p.name}:${p.depreciation_per_h}`).join(' ');
    ok(lines === 'Alt:0 Neu:0.2', `${what}: rates of each printer (${lines})`);
  }
  await call('PUT', `printers/${second.id}`, { name: 'Neu', active: false });
  ok(!(await call('GET', 'costrates')).body.per_printer.length, 'one printer: the rates as before');
  await call('PUT', `printers/${second.id}`, { name: 'Neu', active: true });

  // ---- U1: no holder outside its tool heads ----
  /** Printers that have a holder slot. @returns {Promise<number[]>} */
  const extern = async () => (await call('GET', 'ams_units')).body.filter((u) => u.type === 'Extern').map((u) => u.printer_id);
  await call('PUT', 'printer/config', { id: first.id, ip: `127.0.0.1:${u1.port}`, iface: 'moonraker', enabled: true, model: 'U1' });
  await call('PUT', 'printer/config', { id: second.id, ip: `127.0.0.1:${moon.port}`, iface: 'moonraker', enabled: true, model: 'VORON' });
  await waitUntil(async () => u1.polls > 1 && moon.polls > 1, 30000);
  ok(JSON.stringify(await extern()) === JSON.stringify([second.id]), `only the other printer gets a holder slot (${JSON.stringify(await extern())})`);
  const live = (await call('GET', `printer/live?id=${first.id}`)).body;
  ok(!(live.ext || []).length, `U1: no holder in the live view (${JSON.stringify(live.ext)})`);

  // ---- sending to a paused printer ----
  await setFeatures(call, { direct_send: true });
  await queueTestFile(call, 0.4);
  const entry = (await call('GET', 'queue/fit')).body[0];
  moon.state = 'paused';
  await statePolls(moon, 3);
  const sent = await call('POST', `planned/${entry.id}/send`, { printer_id: second.id, start: false });
  ok(sent.status === 409 && /ist pausiert/.test(sent.body.error), `a paused printer is called paused (${sent.status} ${sent.body.error})`);
} finally {
  await s.stop();
  moon.srv.close();
  u1.srv.close();
}
