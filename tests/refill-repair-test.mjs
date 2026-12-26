// Test: refill checkbox + reusable spool sync, repair process with spare part and costs, filament templates
import { ok, startServer, client } from './helpers.mjs';
const s = await startServer();
const call = client(s.H, { short: true });
try {
  await call('POST', 'auth/setup', { name: 'admin', password: 'test-password-123' });
  // reusable spools + refill
  const es = await call('POST', 'emptyspools', { manufacturer: 'Bambu Lab', name: 'Mehrweg-Spule', size_g: 1000, reusable: true, count: 3 });
  ok(es.s < 300, `Mehrweg-Spulen angelegt (${es.s})`);
  const auto = await call('POST', 'spools', { manufacturer: 'Bambu Lab', material: 'PLA Basic Refill', color: 'Schwarz', weight_g: 1000 });
  ok(auto.j.refill === 1, 'Refill am Namen erkannt');
  const plain = await call('POST', 'spools', { manufacturer: 'Bambu Lab', material: 'PLA Basic', color: 'Weiß', weight_g: 1000 });
  ok(plain.j.refill === 0, 'normale Rolle kein Refill');
  const man = await call('POST', 'spools', { manufacturer: 'Bambu Lab', material: 'PETG HF', color: 'Grau', weight_g: 1000, refill: true });
  ok(man.j.refill === 1, 'Refill per Häkchen');
  await call('PUT', `spools/${auto.j.id}`, { status: 'opened' });
  let l = await call('GET', 'emptyspools');
  let e = l.j.items[0];
  ok(e.count === 2 && e.refills_in_use === 1, `Refill angebrochen → Spule belegt (frei ${e.count}, in Gebrauch ${e.refills_in_use})`);
  ok(e.refills_stock === 1, `1 neuer Refill braucht noch eine Spule (${e.refills_stock})`);
  await call('PUT', `spools/${auto.j.id}`, { status: 'empty' });
  l = await call('GET', 'emptyspools'); e = l.j.items[0];
  ok(e.count === 3 && e.refills_in_use === 0, `Refill leer → Spule wieder frei (frei ${e.count})`);
  await call('PUT', `spools/${plain.j.id}`, { status: 'empty' });
  l = await call('GET', 'emptyspools'); e = l.j.items[0];
  ok(e.count === 4, `normale Rolle leer → +1 Spule (${e.count})`);
  // repair
  const st = await call('GET', 'settings');
  const ui = st.j.ui || {}; ui.features = { ...(ui.features || {}), queue: true };
  await call('PUT', 'settings', { ui });
  const pr = (await call('GET', 'printers')).j[0];
  const rep = await call('POST', 'repairs', { device_kind: 'printer', device_id: pr.id, title: 'Lüfter laut', warranty: 'nein' });
  ok(rep.s === 201 && rep.j.status === 'defective', 'Defekt gemeldet');
  const list = await call('GET', 'printer/list');
  ok(list.j.find((p) => p.id === pr.id)?.defect === true, 'Drucker gilt als defekt');
  const part = await call('POST', `repairs/${rep.j.id}/part`, { description: 'Lüfter 4010', qty: 2, price: '7,50', shop: 'Bambu Store' });
  ok(part.j.status === 'waiting_part' && part.j.parts.length === 1, 'Ersatzteil eingetragen, Stand „wartet auf Ersatzteil“');
  const inc = await call('GET', 'incoming');
  const it = inc.j[0] && inc.j[0].draft.items[0];
  ok(it && it.kind === 'expense' && it.printer_id === pr.id && it.price === '7,5', `Ersatzteil im Zulauf mit Drucker (${JSON.stringify(it).slice(0, 120)})`);
  const done = await call('PUT', `repairs/${rep.j.id}`, { status: 'ok', cost: '25,00', note: 'replaced' });
  ok(done.j.status === 'ok' && done.j.expense_id, 'Wieder OK, Kosten gebucht');
  const exp = (await call('GET', 'expenses')).j.find((x) => x.id === done.j.expense_id);
  ok(exp && exp.price === 25 && exp.printer_id === pr.id && exp.category === 'Reparatur', 'Kosten beim Drucker');
  const list2 = await call('GET', 'printer/list');
  ok(list2.j.find((p) => p.id === pr.id)?.defect === false, 'Drucker wieder OK');
  const w = await call('PUT', `repairs/${rep.j.id}`, { warranty: 'yes' });
  ok(!w.j.expense_id && !(await call('GET', 'expenses')).j.some((x) => x.category === 'Reparatur'), 'Garantie nachträglich → Kosten wieder weg');
  ok(w.j.log.length >= 3, `Verlauf mit ${w.j.log.length} Einträgen`);
  // commercially rounded as everywhere (round2): 1.005 € → 1.01 € (Math.round(x*100)/100 gave 1.00)
  const rep2 = await call('POST', 'repairs', { device_kind: 'printer', device_id: pr.id, title: 'Düse', warranty: 'nein' });
  const done2 = await call('PUT', `repairs/${rep2.j.id}`, { status: 'ok', cost: '1,005' });
  const exp2 = (await call('GET', 'expenses')).j.find((x) => x.id === done2.j.expense_id);
  ok(exp2 && exp2.price === 1.01, `Reparaturkosten 1,005 → ${exp2 && exp2.price} (erwartet 1,01)`);
  // templates in the filament search
  const fdb = await call('GET', 'filamentdb?q=princore%20signalorange');
  ok(fdb.j.items.some((x) => x.m === 'Princore' && x.src === 'template'), 'Princore-Vorlage gefunden');
} catch (err) { console.log('FEHLER', err.message); process.exitCode = 1; }
const errs = s.log().split('\n').filter((x) => /TypeError|ReferenceError|SyntaxError|Error:/.test(x) && !/Filament-Datenbank|fetch failed/.test(x));
ok(!errs.length, `keine Programmfehler im Log${errs.length ? `: ${errs.slice(0, 3).join(' | ')}` : ''}`);
await s.stop();
