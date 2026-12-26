// Test: TD/HueForge, import (costs, printer, prints) with the templates, live control against a fake Klipper
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { APP, ok, startServer, client, setFeatures } from './helpers.mjs';
// Fake Moonraker: remembers the requests
const seen = [];
const fake = http.createServer((req, res) => { seen.push(`${req.method} ${req.url}`); res.setHeader('content-type', 'application/json');
  if (req.url.startsWith('/printer/objects') || req.url.startsWith('/server')) { res.end(JSON.stringify({ result: { status: { print_stats: { state: 'printing', filename: 'x.gcode' }, extruder: { temperature: 200, target: 210 }, heater_bed: { temperature: 60, target: 60 } } } })); return; }
  res.end(JSON.stringify({ result: 'ok' })); });
await new Promise((r) => fake.listen(0, '127.0.0.1', r));
const fport = fake.address().port;
const S = await startServer();
const call = client(S.H, { strictMode: true });
const setFeat = (k, v) => setFeatures(call, { [k]: v });
try {
  await call('POST', 'auth/setup', { name: 'test', password: crypto.randomBytes(9).toString('hex') });

  // ---- TD / HueForge ----
  await call('POST', 'spools', { manufacturer: 'Filament Unger', material: 'PETG', color: 'Bronze', status: 'new' });
  await call('POST', 'spools', { manufacturer: 'Polymaker', material: 'PLA', color: 'Weiß', color_hex: '#ffffff', status: 'new' });
  let info = await call('GET', 'hueforge/info');
  ok(info.count === 1 && info.noTd.length === 1, `Export: ${info.count} mit TD (Unger aus Tabelle), ohne TD: ${info.noTd.join(', ')}`);
  await call('PUT', 'sorts', { manufacturer: 'Polymaker', material: 'PLA', color: 'Weiß', td: '2,9' });
  const ex = await call('GET', 'hueforge/export.json');
  const pm = ex.Filaments.find((f) => f.Brand === 'Polymaker'), un = ex.Filaments.find((f) => f.Brand === 'Filament Unger');
  ok(ex.Filaments.length === 2 && pm.Transmissivity === 2.9 && un.Transmissivity === 1.7 && un.Color === '#B07342' && /^[0-9a-f-]{36}$/.test(un.uuid) && un.Owned, `Export JSON: ${JSON.stringify(un)}`);
  // save the profile sheet without the td field → TD stays
  await call('PUT', 'sorts', { manufacturer: 'Polymaker', material: 'PLA', color: 'Weiß', notes: 'x' });
  ok((await call('GET', 'sorts')).find((s) => s.manufacturer === 'Polymaker').td === 2.9, 'TD bleibt beim Speichern ohne TD-Feld');
  const imp = await call('POST', 'hueforge/import', JSON.stringify({ Filaments: [{ Brand: 'Polymaker', Name: 'Weiß', Type: 'PLA', Transmissivity: 3.4, Color: '#FFFFFF' }, { Brand: 'Foo', Name: 'Bar', Type: 'PLA', Transmissivity: 1 }] }), 'a', 'application/octet-stream');
  ok(imp.updated === 1 && imp.unmatched_count === 1, `HueForge-Import: ${imp.updated} aktualisiert, ${imp.unmatched_count} ohne Treffer`);
  ok((await call('GET', 'sorts')).find((s) => s.manufacturer === 'Polymaker').td === 3.4, 'TD aus HueForge übernommen');

  // ---- Import with the templates ----
  for (const kind of ['costs', 'printers', 'prints', 'spools']) {
    const file = fs.readFileSync(path.join(APP, 'public', 'templates', `import-${kind}.csv`));
    const p = await call('POST', `import/file?name=import-${kind}.csv&kind=${kind}`, file, 'a', 'application/octet-stream');
    const missing = Object.keys(p.labels).filter((k) => p.mapping[k] === undefined);
    ok(!missing.length && p.count > 0, `Vorlage ${kind}: ${p.count} erkannt, alle Spalten zugeordnet${missing.length ? ` (FEHLT: ${missing})` : ''} – ${p.view[0].title} | ${p.view[0].sub}`);
    if (kind === 'printers') {
      // create before the prints so that "printer" is assigned
    }
    const r = await call('POST', 'import/run', { token: p.token, mapping: p.mapping });
    ok(r.created === p.count, `${kind}: ${r.created} angelegt`);
  }
  const prints = await call('GET', 'prints');
  const list = Array.isArray(prints) ? prints : prints.items || prints.prints || [];
  const w = list.find((x) => x.name === 'Werkzeughalter 6er');
  ok(w && w.duration_s === 12600 && w.grams === 117 && w.success, `Druck: ${w && `${w.duration_s}s ${w.grams}g ok=${w.success} Drucker=${w.printer_id}`}`);
  ok(list.find((x) => x.name === 'Kabelclip Test')?.success === 0 || list.find((x) => x.name === 'Kabelclip Test')?.success === false, 'Gelungen „nein“ erkannt');
  const exps = await call('GET', 'expenses');
  ok(exps.some((e) => e.description === 'Hotend 0,4 mm gehärtet ×2' && e.price === 35.99), 'Kosten mit Anzahl');
  const last = await call('GET', 'import/last');
  ok(last.kind === 'spools' && last.count === 6, `Letzter Import: ${last.count} ${last.kind_label}`);

  // ---- live control against a fake Klipper ----
  const pr = await call('POST', 'printers', { name: 'Klipper Test', active: true });
  await call('PUT', 'printer/config', { id: pr.id, ip: `127.0.0.1:${fport}`, iface: 'moonraker', enabled: true, model: 'VORON' });
  const drs = await call('GET', 'printers');
  const prusa = drs.find((d) => d.name === 'Prusa Keller');
  ok(prusa && prusa.model === 'MK4', `Import-Drucker: ${drs.filter((d) => d.name !== 'Klipper Test').map((d) => `${d.name}=${d.model}`).join(', ')}`);
  let denied = false;
  try { await call('POST', 'printer/control', { id: pr.id, action: 'pause', confirm: true }); } catch (e) { denied = /403/.test(e.message); }
  ok(denied, 'Steuerung aus (Standard): abgelehnt');
  await setFeat('live_control', true);
  const lst = await call('GET', 'printer/list');
  console.log('   Druckerliste:', JSON.stringify(lst.map((p) => ({ n: p.name, iface: p.iface, c: p.control }))));
  try {
    seen.length = 0;
    // without confirm:true (confirmation) nothing goes to the printer, not even with the feature on (H, product liability)
    let without = '';
    try { await call('POST', 'printer/control', { id: pr.id, action: 'pause' }); } catch (e) { without = e.message; }
    ok(/400/.test(without) && !seen.some((x) => x.startsWith('POST')), `ohne Bestätigung abgelehnt, nichts gesendet (${without.slice(0, 60)})`);
    await call('POST', 'printer/control', { id: pr.id, action: 'pause', confirm: true });
    await call('POST', 'printer/control', { id: pr.id, action: 'nozzle', value: '215', confirm: true });
    await call('POST', 'printer/control', { id: pr.id, action: 'stop', confirm: true });
    ok(seen.includes('POST /printer/print/pause') && seen.some((s) => s === 'POST /printer/gcode/script?script=M104%20S215') && seen.includes('POST /printer/print/cancel'), `Klipper bekam: ${seen.filter((s) => s.startsWith('POST')).join(' | ')}`);
  } catch (e) { ok(false, `Steuerung Klipper: ${e.message}`); }
  let bad = '';
  try { await call('POST', 'printer/control', { id: pr.id, action: 'nozzle', value: 400, confirm: true }); } catch (e) { bad = e.message; }
  ok(/0 bis 320/.test(bad), 'zu heiß wird abgelehnt');
  ok(!seen.some((x) => x.includes('S400')), 'zu heißer Befehl ging nicht an den Drucker');
  // log: every command (sent and rejected) is in the event log
  const prot = JSON.stringify(await call('GET', 'log?limit=200'));
  ok(prot.includes('Pausieren gesendet') && prot.includes('Düse heizen 215 °C gesendet') && prot.includes('Abbrechen gesendet'), 'Protokoll: gesendete Befehle');
  ok(prot.includes('Düse heizen 400 NICHT gesendet'), 'Protokoll: abgelehnter Befehl');
} catch (e) { console.log('FEHLER', e.message); process.exitCode = 1; }
finally { fake.close(); await S.stop(); const errs = S.log().split('\n').filter((l) => /error|exception/i.test(l)); if (errs.length) console.log('Log:', errs.slice(0, 8).join('\n')); }
