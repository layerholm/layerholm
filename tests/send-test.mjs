// Printer choice and direct send against dummy printers: two dummy Klippers (nozzle 0.4 and 0.6), queue recommends, sending only with
// "at own risk", feature off → blocked; AMS slot command as a pure function.
import crypto from 'node:crypto';
import { APP_URL, ok, startServer, client } from './helpers.mjs';
import { startFakeMoonraker, addFakePrinter, waitQueueFit, queueTestFile , bedMark } from './fake-moonraker.mjs';
const { amsFilamentCommand, materialKey } = await import(`${APP_URL}/lib/inventory/ams-slot.js`);

// ---- Command for the AMS slot ----
const live = { status: 'connected', print: { state: 'IDLE' }, ams: [{ id: 0, ht: false, trays: [{ slot: 1, type: 'PLA', rfid: 'A1B2C3' }, { slot: 2, type: '', empty: true, rfid: '' }, { slot: 3, type: 'PLA', rfid: '00000000000000000000000000000000' }, { slot: 4 }] }, { id: 128, ht: true, trays: [{ slot: 1, type: 'ABS' }] }], ext: [{ slot: 1, id: 254, type: '' }] };
const c1 = amsFilamentCommand(live, { ams_id: 0, slot: 3, material: 'PETG HF', color: '#1f4fa3' });
ok(c1.command.print.command === 'ams_filament_setting' && c1.command.print.ams_id === 0 && c1.command.print.tray_id === 2 && c1.command.print.slot_id === 2 && c1.command.print.tray_info_idx === 'GFG99' && c1.command.print.tray_color === '1F4FA3FF' && c1.command.print.nozzle_temp_min === 220 && c1.command.print.nozzle_temp_max === 270, `PETG in AMS 0 Fach 3: ${JSON.stringify(c1.command.print)}`);
const c2 = amsFilamentCommand(live, { ams_id: 128, slot: 1, material: 'TPU 95A', color: '#101010', temp_min: 210, temp_max: 235 });
ok(c2.command.print.ams_id === 128 && c2.command.print.tray_id === 128 && c2.command.print.tray_info_idx === 'GFU99' && c2.command.print.nozzle_temp_min === 210, `TPU in AMS HT: ${JSON.stringify(c2.summary)}`);
const c3 = amsFilamentCommand(live, { ams_id: 'ext', slot: 1, material: 'PLA Silk', color: '#d4af37' });
ok(c3.command.print.ams_id === 255 && c3.command.print.tray_id === 254 && c3.command.print.tray_info_idx === 'GFL96', `Externe Spule: ${JSON.stringify(c3.summary)}`);
const err = (b, l = live) => { try { amsFilamentCommand(l, b); return ''; } catch (e) { return e.message; } };
ok(/Bambu-Chip/.test(err({ ams_id: 0, slot: 1, material: 'PLA', color: '#ffffff' })), 'Fach mit Bambu-Chip abgelehnt');
ok(/kein passendes Drucker-Profil/.test(err({ ams_id: 0, slot: 2, material: 'Holz-Filament', color: '#ffffff' })), 'unbekanntes Material abgelehnt');
ok(/Druck/.test(err({ ams_id: 0, slot: 2, material: 'PLA', color: '#ffffff' }, { ...live, print: { state: 'RUNNING' } })), 'während des Drucks abgelehnt');
ok(/#RRGGBB/.test(err({ ams_id: 0, slot: 2, material: 'PLA', color: 'rot' })), 'falsche Farbe abgelehnt');
ok(/150–350/.test(err({ ams_id: 0, slot: 2, material: 'PLA', color: '#ffffff', temp_min: 100, temp_max: 400 })), 'unsinnige Temperatur abgelehnt');
const mk = { 'PLA Basic': 'PLA', 'PLA+': 'PLA', 'PolyTerra PLA': 'PLA', 'PLA Matte': 'PLA', 'PLA-CF': 'PLA-CF', 'PETG': 'PETG', 'PETG-CF': 'PETG-CF', 'PolyLite ASA': 'ASA', 'PCTG': null, 'PC': 'PC', 'PA6-CF': 'PA-CF', 'Nylon': 'PA', 'PPA-CF': null, 'TPU 95A': 'TPU' };
const wrong = Object.entries(mk).filter(([k, v]) => materialKey(k) !== v).map(([k, v]) => `${k}→${materialKey(k)} (soll ${v})`);
ok(!wrong.length, `Materialerkennung ${wrong.join(', ')}`);

// ---- Printer choice and sending via the app ----
const fakes = [];
/** Start a dummy Moonraker printer and remember it for cleanup. @param {string} label @returns {Promise<any>} */
async function mkFake(label) { const f = await startFakeMoonraker(label); fakes.push(f); return f; }
const A = await mkFake('A'), Bf = await mkFake('B');
const s = await startServer();
const call = client(s.H);
const setFeat = async (k, v) => { const st = (await call('GET', 'settings')).body; await call('PUT', 'settings', { ui: { ...(st.ui || {}), features: { ...((st.ui || {}).features || {}), [k]: v } } }); };
try {
  await call('POST', 'auth/setup', { name: 'test', password: crypto.randomBytes(9).toString('hex') });
  await setFeat('direct_send', true); // off by default (point H, product liability): the test switches it on explicitly
  const pA = await addFakePrinter(call, 'Voron A', A), pB = await addFakePrinter(call, 'Voron B', Bf);
  await call('POST', 'hotends', { name: 'Düse 0,4', size: 0.4, status: 'installed', printer_id: pA.id });
  await call('POST', 'hotends', { name: 'Düse 0,6', size: 0.6, status: 'installed', printer_id: pB.id });
  const up = await queueTestFile(call, 0.6);
  ok(up.ids && up.ids.length === 1, `Datei in der Warteschlange (${JSON.stringify(up)})`);
  // wait until both dummy Klippers are connected
  const q = await waitQueueFit(call, 2);
  const it = q[0];
  const a = it.printers.find((p) => p.id === pA.id), b = it.printers.find((p) => p.id === pB.id);
  ok(a && b && a.connected && b.connected, `beide Schein-Klipper verbunden (${it.printers.map((p) => `${p.name}:${p.connected}`).join(', ')})`);
  ok(a.nozzle && a.nozzle.ok === false && a.nozzle.need === 0.6 && a.nozzle.have.includes(0.4), `Voron A: Düse passt nicht (${JSON.stringify(a.nozzle)})`);
  ok(b.nozzle && b.nozzle.ok === true, `Voron B: Düse passt (${JSON.stringify(b.nozzle)})`);
  ok(it.best && it.best.id === pB.id, `Empfehlung: ${JSON.stringify(it.best)}`);
  // feature off → recommendation and nozzle check gone
  await setFeat('printer_pick', false);
  const q2 = (await call('GET', 'queue/fit')).body[0];
  ok(q2.best === null && q2.printers.every((p) => p.nozzle.ok), 'Funktion „druckerwahl“ aus: keine Empfehlung, keine Düsenprüfung');
  await setFeat('printer_pick', true);
  // sending
  const s0 = await call('POST', `planned/${it.id}/send`, { printer_id: pB.id, start: true, bed_clear: true });
  ok(s0.status === 400 && /eigene Gefahr/.test(s0.body.error), `ohne „eigene Gefahr“ abgelehnt (${s0.status})`);
  const s1 = await call('POST', `planned/${it.id}/send`, { printer_id: pB.id, start: true, bed_clear: true, own_risk: true,
    bed: await bedMark(call, it.id, pB.id) });
  ok(s1.status === 200 && s1.body.started === true && Bf.got.length === 1 && Bf.got[0].print === true, `an Voron B geschickt und gestartet (${JSON.stringify(s1.body)}, empfangen ${JSON.stringify(Bf.got)})`);
  const s2 = await call('POST', `planned/${it.id}/send`, { printer_id: pA.id, start: false });
  ok(s2.status === 200 && s2.body.started === false && A.got.length === 1 && A.got[0].print === false, 'nur hochladen geht ohne Bestätigungen');
  await setFeat('direct_send', false);
  const s3 = await call('POST', `planned/${it.id}/send`, { printer_id: pB.id, start: true, bed_clear: true, own_risk: true,
    bed: await bedMark(call, it.id, pB.id) });
  ok(s3.status === 403 && Bf.got.length === 1, `Funktion „direktsenden“ aus: gesperrt (${s3.status})`);
  await setFeat('direct_send', true);
  // AMS slot via the app: feature off → 403, Klipper → 400
  ok((await call('POST', 'printer/ams-slot', { id: pA.id, ams_id: 0, slot: 1, material: 'PLA', color: '#ffffff', confirm: true })).status === 403, 'AMS-Fach: Funktion aus → gesperrt');
  await setFeat('ams_slot_edit', true);
  const n6 = await call('POST', 'printer/ams-slot', { id: pA.id, ams_id: 0, slot: 1, material: 'PLA', color: '#ffffff', confirm: true });
  ok(n6.status === 400 && /nur bei Bambu/.test(n6.body.error), `AMS-Fach bei Klipper abgelehnt (${n6.body.error})`);
  ok(!/TypeError|ReferenceError|SyntaxError/.test(s.log()), 'keine Programmfehler im Log');
} catch (e) { ok(false, e.stack); }
finally { fakes.forEach((f) => f.srv.close()); if (process.exitCode) console.log(s.log().slice(-2500)); await s.stop(); process.exit(process.exitCode || 0); }
