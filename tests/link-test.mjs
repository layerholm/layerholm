// Connections with fakes: Creality WebSocket, Klipper MMU/toolchanger, Bambu sending (mapping + locks), label photo (fake AI)
import http from 'node:http';
import crypto from 'node:crypto';
import { ok, startServer, client, setFeatures, waitUntil } from './helpers.mjs';
const L = '../layerholm/lib/';
const { createCreality } = await import(`${L}printers/adapters/creality.js`);
const { createMoonraker } = await import(`${L}printers/adapters/moonraker.js`);
const { amsMapping, bambuSend } = await import(`${L}printers/bambu-send.js`);
const { summarize } = await import(`${L}printers/printer-state.js`);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// ---------- Creality: Fake-WebSocket ----------
class FakeWS {
  /**
   * "Open" the connection and shortly after send a heartbeat and a printer status.
   * @param {string} url address of the printer
   */
  constructor(url) { this.url = url; this.readyState = 0; this.sent = []; FakeWS.last = this;
    setTimeout(() => { this.readyState = 1; this.onopen && this.onopen(); setTimeout(() => {
      this.onmessage({ data: 'heart_beat' });
      this.onmessage({ data: JSON.stringify({ state: 1, printProgress: 42, printLeftTime: 1800, printJobTime: 600, printFileName: '/usr/data/printer_data/gcodes/Hook.gcode', printStartTime: 1700000000,
        nozzleTemp: '219.8', targetNozzleTemp: 220, bedTemp0: '60.1', targetBedTemp0: 60, layer: 12, TotalLayer: 120,
        boxsInfo: { materialBoxs: [{ type: 0, materials: [{ type: 'PLA', color: '#0FF0000', name: 'Hyper PLA' }, { type: 'PETG', color: '#000ff00' }, { type: 'PLA', color: '#0ffffff' }, { type: '', color: '' }] }, { type: 1, materials: [{ type: 'TPU' }] }] } }) });
    }, 20); }, 10); }
  send(x) { this.sent.push(x); }
  close() { this.readyState = 3; }
}
let rep = null;
const cr = createCreality({ getConfig: () => ({ ip: '192.0.2.90', enabled: true }), onReport: (r) => { rep = r; }, feat: () => true, WebSocketImpl: FakeWS, log: { error() {}, log() {} } });
cr.start();
await waitUntil(() => rep, 20000);
cr.stop();
ok(FakeWS.last && FakeWS.last.url === 'ws://192.0.2.90:9999', `Creality verbindet auf ${FakeWS.last && FakeWS.last.url}`);
ok(FakeWS.last.sent.includes('ok'), 'Creality: heart_beat → ok');
const p = rep && rep.print;
ok(p && p.gcode_state === 'RUNNING' && p.mc_percent === 42 && p.mc_remaining_time === 30 && p.subtask_name === 'Hook' && p.nozzle_temper === 219.8, `Creality-Stand: ${p && `${p.gcode_state} ${p.mc_percent}% ${p.mc_remaining_time} min ${p.subtask_name}`}`);
const sum = summarize(rep);
ok(sum.ams.length === 1 && sum.ams[0].trays.filter((t) => !t.empty).length === 3 && sum.ams[0].trays[0].color === '#ff0000', `CFS als AMS: ${JSON.stringify(sum.ams.map((a) => a.trays.map((t) => `${t.type}${t.color || ''}`)))}`);

// ---------- Klipper: MMU (Happy Hare) via fake Moonraker ----------
const objects = { result: { objects: ['print_stats', 'virtual_sdcard', 'display_status', 'extruder', 'heater_bed', 'mmu', 'toolhead'] } };
const query = { result: { status: { print_stats: { state: 'printing', filename: 'part.gcode', print_duration: 100, total_duration: 120, info: {} }, virtual_sdcard: { progress: 0.5 }, extruder: { temperature: 215, target: 215 }, heater_bed: { temperature: 60, target: 60 },
  mmu: { gate: 2, num_gates: 6, gate_material: ['PLA', 'PLA', 'PETG', 'ABS', '', 'TPU'], gate_color: ['ff0000', '00ff00', '0000ff', 'ffffff', '', '000000'], gate_status: [1, 1, 1, 1, 0, 1] } } } };
const srv = http.createServer((req, res) => {
  res.setHeader('content-type', 'application/json');
  if (req.url.startsWith('/printer/objects/list')) return res.end(JSON.stringify(objects));
  if (req.url.startsWith('/printer/objects/query')) return res.end(JSON.stringify(query));
  if (req.url.startsWith('/server/history')) return res.end(JSON.stringify({ result: { jobs: [{ job_id: 5, filename: 'part.gcode' }] } }));
  return res.end(JSON.stringify({ result: {} }));
}).listen(0, '127.0.0.1');
await new Promise((r) => srv.once('listening', r));
const port = srv.address().port;
rep = null;
let multiOn = true;
const mr = createMoonraker({ getConfig: () => ({ ip: `127.0.0.1:${port}`, enabled: true }), onReport: (r) => { rep = r; }, feat: () => multiOn, log: { error() {}, log() {} } });
mr.start();
await waitUntil(() => rep, 20000);
const ms = summarize(rep);
ok(ms.ams.length === 2 && ms.ams[0].trays[2].type === 'PETG' && ms.ams[1].trays[1].type === 'TPU', `MMU 6 Fächer → 2 Einheiten: ${JSON.stringify(ms.ams.map((a) => a.trays.map((t) => t.type || '-')))}`);
ok(rep.print.ams.tray_now === '2' && ms.nozzles[0].loaded && ms.nozzles[0].loaded.ams === 0 && ms.nozzles[0].loaded.slot === 3, `aktives Fach: tray_now ${rep.print.ams.tray_now}`);
multiOn = false; rep = null;
await waitUntil(() => rep, 20000);
ok(rep && !(rep.print.ams.ams), 'Funktion „mehrfach“ aus → wieder eine Spule am Drucker');
mr.stop(); srv.close();

// ---------- Bambu send: mapping and locks ----------
const live = { nozzles: [{ id: 0 }], ams: [{ id: 0, name: 'AMS 1', ht: false, trays: [{ slot: 1, type: 'PLA', color: '#ffffff' }, { slot: 2, type: 'PLA', color: '#101010' }, { slot: 3, type: 'PETG', color: '#ff0000' }, { slot: 4, empty: true }] },
  { id: 128, name: 'AMS HT 1', ht: true, trays: [{ slot: 1, type: 'ABS', color: '#00aa00' }] }] };
const m1 = amsMapping([{ id: 1, type: 'PLA', color: '#000000' }, { id: 3, type: 'ABS', color: '#00b000' }], live);
ok(JSON.stringify(m1.mapping) === '[1,-1,128]' && !m1.missing.length, `Zuordnung: ${JSON.stringify(m1.mapping)}`);
const m2 = amsMapping([{ id: 1, type: 'TPU', color: '#000000' }], live);
ok(m2.missing.length === 1, 'fehlendes Filament erkannt');
let e1 = ''; try { await bambuSend({ cfg: { name: 'X' }, live, full: 'x', name: 'part.3mf', filaments: [] }); } catch (e) { e1 = e.message; }
ok(/geslicte/.test(e1), 'ungeslicte .3mf abgelehnt');
let e2 = ''; try { await bambuSend({ cfg: { name: 'X' }, live: { ...live, nozzles: [{ id: 0 }, { id: 1 }] }, full: 'x', name: 't.gcode.3mf', filaments: [] }); } catch (e) { e2 = e.message; }
ok(/zwei Düsen/.test(e2), 'zwei Düsen: starten gesperrt');
let e3 = ''; try { await bambuSend({ cfg: { name: 'X' }, live, full: 'x', name: 't.gcode.3mf', filaments: [{ id: 1, type: 'TPU', color: '#000' }] }); } catch (e) { e3 = e.message; }
ok(/Nicht im AMS/.test(e3), 'fehlendes Filament: nicht gestartet');

// ---------- Label photo via fake AI (OpenAI-compatible) + send lock via the API ----------
let aiBody = null, receipt = null;
const ai = http.createServer(async (req, res) => {
  let b = ''; for await (const c of req) b += c; aiBody = JSON.parse(b || '{}');
  res.setHeader('content-type', 'application/json');
  res.end(JSON.stringify({ choices: [{ message: { content: JSON.stringify(receipt ?? { manufacturer: 'sunlu', material: 'PETG', color: 'Transparent Blau', weight_g: 1000, lot: 'B2311', color_hex: '1e90ff', nozzle_temp: '220-250 °C' }) } }] }));
}).listen(0, '127.0.0.1');
await new Promise((r) => ai.once('listening', r));
const S = await startServer();
const call = client(S.H, { strictMode: true });
try {
  await call('POST', 'auth/setup', { name: 'test', password: crypto.randomBytes(9).toString('hex') });
  let off = ''; try { await call('POST', 'comfort/label', { image: 'data:image/jpeg;base64,AAAA' }); } catch (e) { off = e.message; }
  ok(/403/.test(off) && /(aus|ab)geschaltet/.test(off), 'Etikett-Foto aus → 403 mit Hinweis (Aktion im Bereich komfort)');
  await setFeatures(call, { label_photo: true });
  await call('PUT', 'ai/settings', { ai_provider: 'openai', ai_api_url: `http://127.0.0.1:${ai.address().port}/v1`, ai_api_model: 'test-vision', ai_api_key: 'sk-test-fake' });
  const r = await call('POST', 'comfort/label', { image: `data:image/jpeg;base64,${Buffer.from('fakejpeg').toString('base64')}` });
  ok(r.manufacturer === 'sunlu' && r.material === 'PETG' && r.weight_g === 1000 && r.color_hex === '#1e90ff' && r.lot === 'B2311', `KI-Etikett: ${JSON.stringify(r)}`);
  const content = aiBody && aiBody.messages && aiBody.messages[aiBody.messages.length - 1].content;
  ok(Array.isArray(content) && content.some((c) => c.type === 'image_url' && /^data:image\/jpeg;base64,/.test(c.image_url.url)), 'Bild geht als image_url an die KI');
  // the same AI reads a photo of a receipt
  await setFeatures(call, { purchase_receipts: true });
  await call('PUT', 'purchase-receipts/parse', { ocr: false });
  const photo = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0, 16, 74, 70, 73, 70, 0, 1, 1, 0, 0, 1, 0, 1, 0, 0, 0xff, 0xd9]);
  receipt = { vendor: 'Beispielmarkt', date: '2026-03-04', total: 24.9, currency: 'EUR' };
  const headers = { cookie: call.jar.a, 'content-type': 'image/jpeg', origin: S.H };
  const read = await (await fetch(`${S.H}/api/purchase-receipts/parse`, { method: 'POST', headers, body: photo })).json();
  ok(read.vendor === 'Beispielmarkt' && read.total === 24.9, `KI-Beleg: ${JSON.stringify(read)}`);
  // Creality only with the feature
  let ce = ''; try { await call('PUT', 'printer/config', { iface: 'creality', ip: '192.0.2.90' }); } catch (e) { ce = e.message; }
  ok(/abgeschaltet|400/.test(ce), `Creality ohne Funktion abgelehnt (${ce.slice(0, 80)})`);
} catch (e) { console.log('FEHLER', e.message); process.exitCode = 1; }
finally { ai.close(); await S.stop(); const errs = S.log().split('\n').filter((l2) => /error|exception/i.test(l2)); if (errs.length) console.log('Log:', errs.slice(0,
  8).join('\n')); }
