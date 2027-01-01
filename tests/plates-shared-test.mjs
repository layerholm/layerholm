// Test: one build plate for several printers – assign, move it, take that back, shared costs, a running print, trash, export, restart.
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { ok, startServer, client } from './helpers.mjs';
const s = await startServer();
const call = client(s.H, { short: true });
try {
  await call('POST', 'auth/setup', { name: 'admin', password: 'test-password-123' });
  const a = (await call('GET', 'printers')).j[0];
  const b = (await call('POST', 'printers', { name: 'Zweiter', active: true })).j;
  const c = (await call('POST', 'printers', { name: 'Dritter', active: true })).j;
  /** The stored plate. */
  const plate = async (id) => (await call('GET', `plates/${id}`)).j;
  /** What each printer carries of build plates. @returns {Promise<number[]>} */
  const costs = async () => {
    const rows = (await call('GET', 'insights')).j.by_printer.printers;
    return [a, b, c].map((p) => (rows.find((r) => r.id === p.id)?.items || []).filter((i) => i.kind === 'plate').reduce((sum, i) => sum + i.price, 0));
  };
  const made = await call('POST', 'plates', { name: 'PEI glatt', price: '10', printer_id: a.id, other_printers: [b.id, c.id, a.id, b.id], is_default: true });
  ok(made.s === 201 && made.j.other_printers === JSON.stringify([b.id, c.id]), `own printer and doubles leave the list (${made.j.other_printers})`);
  const pid = made.j.id;
  ok((await call('POST', 'plates', { name: 'X', printer_id: a.id, other_printers: [999] })).s === 400, 'unknown printer: 400');
  ok((await call('PUT', `plates/${pid}`, { other_printers: 'abc' })).s === 400, 'no list: 400');
  const before = await costs();
  ok(Math.round(before.reduce((x, y) => x + y, 0) * 100) === 1000 && before.join() === '3.34,3.33,3.33', `price shared to the cent (${before})`);
  const all = (await call('GET', 'costs')).j.find((e) => e.kind === 'plate' && e.id === pid);
  ok(all.amount === 10 && all.amount_shares[b.id] === 3.33, 'cost list: the whole price once, with the shares for the printer filter');
  // the account "view only" reads the cost list without amounts, so without the shares either
  await call('POST', 'users', { name: 'looker', password: 'view-password-123', role: 'view' });
  await call('POST', 'auth/login', { name: 'looker', password: 'view-password-123' }, 'v');
  const seen = (await call('GET', 'costs', undefined, 'v')).j.find((e) => e.kind === 'plate' && e.id === pid);
  ok(seen && seen.amount === undefined && seen.amount_shares === undefined, `view only: no amounts (${JSON.stringify(seen)})`);
  const old = await call('POST', 'plates', { name: 'Alt in B', printer_id: b.id, is_default: true });

  // ---- moving ----
  const moved = await call('PUT', `plates/${pid}`, { is_default: true, printer_id: b.id });
  ok(moved.s === 200 && moved.j.printer_id === b.id && moved.j.other_printers === JSON.stringify([a.id, c.id]), 'moved: the old printer stays in the list');
  ok((await plate(old.j.id)).is_default === 0, 'the plate that lay there is no longer in it');
  ok((await call('GET', 'plates')).j.filter((p) => p.is_default && p.printer_id === a.id).length === 0, 'the old printer has none');
  ok((await costs()).join() === before.join(), 'moving changes no costs');

  // ---- taking it back ----
  await call('PUT', `plates/${pid}`, { printer_id: a.id, other_printers: [b.id, c.id], is_default: true });
  await call('PUT', `plates/${old.j.id}`, { is_default: true });
  ok((await plate(pid)).printer_id === a.id && (await plate(pid)).is_default === 1 && (await plate(old.j.id)).is_default === 1, 'back as before');

  // ---- a running print on the printer that holds it ----
  const db = new DatabaseSync(path.join(s.data, 'layerholm.db'));
  db.prepare("INSERT INTO printer_jobs (task_key, name, state, started_at, printer_id) VALUES ('t1', 'part', 'RUNNING', datetime('now'), ?)").run(a.id);
  const busy = await call('PUT', `plates/${pid}`, { is_default: true, printer_id: b.id });
  ok(busy.s === 409 && busy.j.reason === 'plate_busy' && /läuft gerade ein Druck/.test(busy.j.error), `running print: asks first (${busy.s})`);
  ok((await plate(pid)).printer_id === a.id, 'and nothing moved');
  const yes = await call('PUT', `plates/${pid}`, { is_default: true, printer_id: b.id, take_anyway: true });
  ok(yes.s === 200 && yes.j.printer_id === b.id, 'after a yes it moves');
  db.prepare('DELETE FROM printer_jobs').run();
  db.close();

  // ---- deactivated printer, trash, export ----
  await call('PUT', `printers/${a.id}`, { active: false });
  ok((await call('PUT', `plates/${pid}`, { is_default: true, printer_id: c.id })).s === 200, 'owner or further printer deactivated: the rest still uses it');
  await call('PUT', `printers/${a.id}`, { active: true });
  const trash = await call('DELETE', `plates/${pid}`);
  const back = await call('POST', `trash/${trash.j.trash_id}/restore`);
  ok(back.s === 200 && (await plate(pid)).other_printers === JSON.stringify([a.id, b.id]), `back from the trash with its printers (${back.s})`);
  const zip = await fetch(`${s.B}comfort/all.zip`, { headers: { cookie: call.jar.a } });
  ok(zip.status === 200, `export as ZIP (${zip.status})`);
} catch (e) { ok(false, e.stack); } finally { await s.stop(); }
