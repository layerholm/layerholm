// Input limits and refusals through the real server: what was accepted silently or answered 500 is refused with 400.
// One server for all parts, run in this order: print-limits needs a list without prints and therefore runs before the print of input-form.
import { ok, sharedServer, setFeatures } from './helpers.mjs';
import { FEATURES } from '../layerholm/lib/core/features.js';
import crypto from 'node:crypto';
import { parseAmount } from '../layerholm/lib/util/util.js';
import { DatabaseSync } from 'node:sqlite';
import path from 'node:path';
import { localDay } from './local-day.mjs';
import http from 'node:http';

const { s, admin, peer } = await sharedServer();

const PASSWORD = 'testtest12345';
// ---------- input-form, before the set-up ----------
// Audit run 9, pass 5: A9e-04 – GET /x%00… gave 500 with a stack trace in the log without login (every request an entry);
// A9e-07 – a JSON body null, number or text gave 500, also unauthenticated at auth/login; items:[null] for a print likewise.
// Now 403 and 400 respectively. Counter-check (35e7a71): 500.
try {
  const paths = [];
  for (const p of ['/x%00y', '/index.html%00.png', '/%00']) paths.push((await fetch(`${s.H}${p}`)).status);
  ok(paths.every((x) => x === 403 || x === 404), `Pfad mit %00 → 403/404 statt 500 (${paths.join(',')})`);
  const body = [];
  for (const raw of ['null', '42', '"text"', 'true']) {
    body.push((await fetch(`${s.B}auth/login`, { method: 'POST', headers: { 'content-type': 'application/json', origin: s.H }, body: raw })).status);
  }
  ok(body.every((x) => x === 400), `Körper null/Zahl/Text/true bei auth/login → 400 (${body.join(',')})`);
} catch (e) {
  ok(false, `Abbruch: ${e.stack}`);
}
await admin('POST', 'auth/setup', { name: 'chef', password: PASSWORD });

// ---------- print-limits ----------
// Audit run 9 (pass 4, F9d-07): capturing a print accepted 99,999,999 g (material ~2 M €), 1e12 s print time (44 M € costs),
// date 3026 and unreadable/negative print time (silently 0). Now 400, nothing booked; normal prints continue to work.
// F9d-10: two identical bookings at once (double click) booked twice; now 409 for the second.
// Control (971c1b0): all 201.
{
  const call = peer();
  try {
    await call('POST', 'printers', { name: 'P1', power_w: 120 });
    const spool = (await call('POST', 'spools', { manufacturer: 'X', material: 'PLA', weight_g: 1000, price: 20 })).body;
    /** @param {object} extra @returns {Promise<number>} */
    const postPrint = async (extra) => (await call('POST', 'prints', { name: 'T', date: '2026-12-01', items: [{ spool_id: spool.id, grams: 10 }], ...extra })).status;
    const st = [
      await postPrint({ items: [{ spool_id: spool.id, grams: 99999999 }] }),
      await postPrint({ duration_s: 1e12 }),
      await postPrint({ duration_s: 'abc' }),
      await postPrint({ duration_s: -60 }),
      await postPrint({ date: '3026-01-01' }),
    ];
    ok(st.every((x) => x === 400), `unsinnige Drucke → 400 (${st.join(',')})`);
    ok((await call('GET', 'prints')).body.length === 0, 'nichts gebucht');
    const gut = [await postPrint({ duration_s: 3600 }), await postPrint({ duration_s: '' }), await postPrint({ date: '1999-01-01' })];
    ok(gut.every((x) => x === 201), `normale Drucke gehen (${gut.join(',')})`);
    const r = (await call('GET', `spools/${spool.id}`)).body;
    ok(r.remaining_g === 970, `Rolle um 3 × 10 g belastet (${r.remaining_g})`);
    // F9d-10: two identical requests at once (double click) → one booking, the second 409; differing input goes
    const duplicate = { name: 'Doppel', date: '2026-12-02', duration_s: 60, items: [{ spool_id: spool.id, grams: 5 }] };
    const two = await Promise.all([call('POST', 'prints', duplicate), call('POST', 'prints', duplicate)]);
    const other = await call('POST', 'prints', { ...duplicate, name: 'Doppel 2' });
    ok(two.map((x) => x.status).sort().join() === '201,409' && other.status === 201, `Druck doppelt → 201 + 409, anderer geht (${two.map((x) => x.status)}, ${other.status})`);
    const receipt = { date: '2026-12-02', shop: 'Shop', items: [{ kind: 'expense', description: 'Düse', category: 'Ersatzteile', qty: 1, price: '5' }] };
    const receipts = await Promise.all([call('POST', 'receipt', receipt), call('POST', 'receipt', receipt)]);
    ok(receipts.map((x) => x.status).sort().join() === '201,409', `Wareneingang doppelt → 201 + 409 (${receipts.map((x) => x.status)})`);
    const wrong = await call('POST', 'prints', { ...duplicate, name: 'Fehl', duration_s: -1 });
    const again = await call('POST', 'prints', { ...duplicate, name: 'Fehl', duration_s: -1 });
    ok(wrong.status === 400 && again.status === 400, `gescheiterte Eingabe sperrt nicht (${wrong.status}, ${again.status})`);
    // Pass 5: limits for weight, duration, date, power, names and small parts (F9e-01/02/03/06, A9e-01)
    const r2 = (await call('POST', 'spools', { manufacturer: 'Y', material: 'PETG', weight_g: 5000, price: 20 })).body;
    /** @param {object} extra @returns {Promise<number>} */
    const d5 = async (extra) => (await call('POST', 'prints', { name: 'D5', date: '2026-12-01', items: [{ spool_id: r2.id, grams: 10 }], ...extra })).status;
    const nonsense = [
      await d5({ items: [{ spool_id: r2.id, grams: 'abc' }] }), await d5({ items: [{ spool_id: r2.id, grams: -5 }] }),
      await d5({ items: [{ spool_id: r2.id, grams: '1e400' }] }), await d5({ items: 'x' }),
      await d5({ items: [{ spool_id: r2.id, grams: 15000 }, { spool_id: r2.id, grams: 15000 }] }),
      await d5({ parts: [{ part_id: 1, qty: 1e12 }] }), await d5({ parts: [{ part_id: 1, qty: 'many' }] }),
    ];
    ok(nonsense.every((x) => x === 400), `unlesbare Menge, 2 × 15 kg derselben Rolle, 1e12 Kleinteile → 400 (${nonsense.join(',')})`);
    ok(await d5({ job_id: 99999 }) === 404, 'erfundener Druckauftrag → 404 statt Buchung');
    ok(await d5({ name: 'Tausend', items: [{ spool_id: r2.id, grams: '1.000' }] }) === 201, '„1.000“ g geht');
    const rest2 = (await call('GET', `spools/${r2.id}`)).body.remaining_g;
    ok(rest2 === 4000, `„1.000“ g sind 1000 g wie bei der Rolle, nicht 1 g (${rest2})`);
    const forward = { name: 'Reihe', date: '2026-12-02', items: [{ spool_id: r2.id, grams: 1 }] };
    const backwards = { items: [{ grams: 1, spool_id: r2.id }], date: '2026-12-02', name: 'Reihe' };
    const row = [(await call('POST', 'prints', forward)).status, (await call('POST', 'prints', backwards)).status];
    ok(row.join() === '201,409', `andere Reihenfolge der Felder umgeht die Sperre nicht (${row})`);
    const offline = { name: 'Offline', date: '2026-12-02', items: [{ spool_id: r2.id, grams: 2 }] };
    const to = [(await call('POST', 'prints?vorgemerkt=2026-12-02T08:00:00.001Z', offline)).status,
      (await call('POST', 'prints?vorgemerkt=2026-12-02T08:00:05.002Z', offline)).status];
    ok(to.join() === '201,201', `zwei gleiche offline vorgemerkte Drucke werden beide gebucht (${to})`);
  } catch (e) {
    ok(false, `Abbruch: ${e.stack}`);
  }
}

// ---------- input-form, after the set-up (after print-limits, which needs a list without prints) ----------
{
  const call = peer();
  try {
    const empty = await call('POST', 'prints', { name: 'N', items: [null] });
    ok(empty.status === 201, `items:[null] beim Druck → kein 500 (${empty.status})`);
    ok(!/TypeError|ERR_INVALID_ARG/.test(s.log()), 'kein Stacktrace im Server-Protokoll');
  } catch (e) {
    ok(false, `Abbruch: ${e.stack}`);
  }
}

// ---------- input-low ----------
// Audit run 9, pass 5, low findings: inputs that were silently accepted now give 400.
// F9e-04 dunning levels/fees/calendar hours · F9e-05/A9e-06 goods receipt (quantity, weight, date, negative price) ·
// F9e-06 print name limited, electricity "1,5" · F9e-08 "1,5.0" is not an amount. Control check (7c4b274): all 200/201 or 15.
{
  ok(Number.isNaN(parseAmount('1,5.0')) && parseAmount('1.234,56') === 1234.56 && parseAmount('1,234.56') === 1234.56 && parseAmount('12,5') === 12.5,
    `„1,5.0“ ist kein Betrag, übliche Schreibweisen gehen (${parseAmount('1,5.0')})`);
  const call = peer();
  try {
    /** Set a setting, return the status @param {string} k @param {unknown} v @returns {Promise<number>} */
    const setting = async (k, v) => (await call('PUT', 'settings', { [k]: v })).status;
    const bad = [await setting('dun_days', 'abc'), await setting('dun_days', '7,5'), await setting('dun_days', '14;7'), await setting('dun_fees', 'x'),
      await setting('cal_hours', 'abc'), await setting('cal_hours', '7,5')];
    ok(bad.every((x) => x === 400), `Mahnstufen/Gebühren/Stunden unlesbar → 400 (${bad.join(',')})`);
    const gut = [await setting('dun_days', '7;14;21'), await setting('dun_fees', '0;2,50;5'), await setting('cal_hours', 10)];
    ok(gut.every((x) => x === 200), `gültige Werte gehen (${gut.join(',')})`);
    /** Book a goods receipt with one position @param {object} pos @param {object} [head] @returns {Promise<any>} */
    const receipt = (pos, head = {}) => call('POST', 'receipt', { date: '2026-12-01', shop: 'S', items: [{ kind: 'expense', description: 'D', price: '5', ...pos }], ...head });
    const we = [(await receipt({ qty: 0 })).status, (await receipt({ qty: -1 })).status, (await receipt({ qty: 'abc' })).status,
      (await receipt({ kind: 'spool', manufacturer: 'M', material: 'PLA', weight_g: 'abc' })).status, (await receipt({ price: '-30' })).status,
      (await receipt({}, { date: '3026-01-01' })).status];
    ok(we.every((x) => x === 400), `Wareneingang: Menge 0/−1/abc, Gewicht abc, Preis −30, Datum 3026 → 400 (${we.join(',')})`);
    ok((await receipt({ qty: 2, description: 'Zwei' })).status === 201, 'normale Position geht');
    const r = (await call('POST', 'spools', { manufacturer: 'X', material: 'PLA', weight_g: 1000, price: 20 })).body;
    const printRes = await call('POST', 'prints', { name: 'N'.repeat(5000), date: '2026-12-01', energy_wh: '1,5', items: [{ spool_id: r.id, grams: 1 }] });
    const all = (await call('GET', 'prints')).body;
    const d = (Array.isArray(all) ? all : all.items).find((p) => p.id === printRes.body.id) || {};
    ok(printRes.status === 201 && String(d.name).length <= 200 && Number(d.energy_wh) === 1.5,
       `Druckname gekürzt, Strom „1,5“ = 1,5 Wh (${String(d.name).length}, ${d.energy_wh})`);
  } catch (e) {
    ok(false, `Abbruch: ${e.stack}`);
  }
}

// ---------- history-limits ----------
// Changing a print in the history follows the limits of capturing (20 kg per spool, 30 days, date at most tomorrow, unreadable
// amounts). An older entry above a limit stays editable as long as that value stays. Counter-check: before, every value was stored.
{
  const call = peer();
  const PW = crypto.randomBytes(9).toString('hex');
  const FORTY_DAYS_S = 40 * 86400;
  const FUTURE = localDay(400); // later than "tomorrow", on whatever day the test runs

  try {
    const sp = (await call('POST', 'spools', { manufacturer: 'T', material: 'PLA', weight_g: 1000 })).body;
    const id = (await call('POST', 'prints', { name: 'Kiste', date: '2026-12-01', result: 'good', duration_s: 3600, items: [{ spool_id: sp.id, grams: 100 }] })).body.id;
    const db = new DatabaseSync(path.join(s.data, 'layerholm.db'));
    /** The print and its position. */
    const row = () => db.prepare('SELECT p.name, p.date, p.duration_s, i.id AS item, i.grams FROM prints p JOIN print_items i ON i.print_id = p.id WHERE p.id = ?').get(id);
    /** Status of a change. @param {Record<string, any>} body */
    const put = async (body) => (await call('PUT', `prints/${id}`, body)).status;
    const item = row().item;
    ok(await put({ items: [{ id: item, grams: 25000 }] }) === 400 && row().grams === 100, 'more than 20 kg per spool → 400, nothing booked');
    ok(await put({ items: [{ id: item, grams: 'many' }] }) === 400 && row().grams === 100, 'unreadable amount → 400 instead of 0 g');
    ok(await put({ duration_s: FORTY_DAYS_S }) === 400 && row().duration_s === 3600, 'more than 30 days → 400');
    ok(await put({ date: FUTURE }) === 400 && row().date === '2026-12-01', 'date in the future → 400');
    db.prepare('UPDATE prints SET duration_s = ?, date = ? WHERE id = ?').run(FORTY_DAYS_S + 20, FUTURE, id);
    db.prepare('UPDATE print_items SET grams = 30000 WHERE id = ?').run(item);
    const same = await put({ name: 'Alt', date: FUTURE, duration_s: FORTY_DAYS_S, items: [{ id: item, grams: 30000 }] });
    ok(same === 200 && row().name === 'Alt', `old entry above the limits: the name can still be changed (${same})`);
    ok(await put({ items: [{ id: item, grams: 25000 }] }) === 400, 'a new amount above the limit stays rejected');
    ok(await put({ items: [{ id: item, grams: 500 }], duration_s: 7200 }) === 200 && row().grams === 500 && row().duration_s === 7200, 'correcting it works');
    db.close();
  } catch (e) {
    ok(false, `Abbruch: ${e.stack}`);
  }
}

// ---------- hardening-r10 ----------
// Audit run 10, hardening: a1c-01 (413 ends the connection cleanly), a1c-02 (text fields limited, control characters removed).
{
  const call = peer();
  try {

    // a1c-02: names and notes that are too long → 400 with a clear message, nothing saved
    const long = await call('POST', 'projects', { name: 'N'.repeat(5000) });
    const message = JSON.stringify(long.body);
    ok(long.status === 400 && /zu lang/.test(message) && /200/.test(message), `Projektname 5000 Zeichen → 400 mit Grenze (${long.status} ${message})`);
    const note = await call('POST', 'projects', { name: 'P', notes: 'n'.repeat(2001) });
    ok(note.status === 400, `Notiz über 2000 Zeichen → 400 (${note.status})`);
    const gut = await call('POST', 'projects', { name: 'a\u0000b‮c\ud800x', notes: 'n'.repeat(2000) });
    ok(gut.status === 201, `Name mit Steuerzeichen, Notiz mit 2000 Zeichen → 201 (${gut.status})`);
    const list = (await call('GET', 'projects')).body;
    const entry = (Array.isArray(list) ? list : list.items).find((p) => p.id === gut.body.id);
    ok(entry && entry.name === 'abcx', `Steuerzeichen entfernt (${JSON.stringify(entry && entry.name)})`);
    const code = await call('PUT', 'codes', { code: '1234567890123', manufacturer: 'H'.repeat(3000), material: 'PLA', color: 'rot' });
    ok(code.status === 400, `Strichcode-Zuordnung mit 3000 Zeichen Hersteller → 400 (${code.status})`);
    const codeGut = await call('PUT', 'codes', { code: '1234567890123', manufacturer: 'Hersteller', material: 'PLA', color: 'rot' });
    ok(codeGut.status === 200, `normale Strichcode-Zuordnung geht (${codeGut.status})`);

    // a1c-01: after 413 the connection must not hang on (one socket, keep-alive)
    const agent = new http.Agent({ keepAlive: true, maxSockets: 1 });
    const cookie = Object.values(call.jar).filter(Boolean).join('; ');
    /** @param {string} path @param {Buffer|string} body @returns {Promise<{status:number, ms:number, connectionHeader:string}>} */
    const send = (path, body) => new Promise((resolve, reject) => {
      const t0 = Date.now();
      const headers = { 'content-type': 'application/json', origin: s.H, ...(cookie ? { cookie } : {}) };
      const req = http.request(`${s.H}${path}`, { method: 'POST', agent, headers, timeout: 8000 }, (res) => {
        res.resume();
        res.on('end', () => resolve({ status: res.statusCode || 0, ms: Date.now() - t0, connectionHeader: String(res.headers.connection || '') }));
      });
      req.on('timeout', () => { req.destroy(new Error('Zeitüberschreitung')); });
      req.on('error', reject);
      req.end(body);
    });
    const large = await send('/api/projects', Buffer.alloc(3_000_000, 0x20));
    ok(large.status === 413 && /close/i.test(large.connectionHeader), `3 MB JSON → 413 mit Connection: close (${large.status}, "${large.connectionHeader}")`);
    const after = await send('/api/projects', JSON.stringify({ name: 'nach 413' }));
    ok(after.ms < 3000 && after.status !== 0, `nächste Anfrage hängt nicht (${after.status} in ${after.ms} ms)`);
    agent.destroy();

    // 413 while the sender is still sending (fetch as in the browser): first 3 MB, pause, then the rest – the response must arrive,
    // the connection must not abort hard ("fetch failed", 8.12. in 'kaufbeleg-seriennummer')
    const parts = [Buffer.alloc(3_000_000, 0x20), Buffer.alloc(1_000_000, 0x20)];
    const body = new ReadableStream({
      /** next chunk, 300 ms pause before the last one @param {ReadableStreamDefaultController} c @returns {Promise<void>} */
      async pull(c) {
        const t = parts.shift();
        if (!t) return c.close();
        if (!parts.length) await new Promise((r) => setTimeout(r, 300)); // the slow sender under test
        c.enqueue(t);
      },
    });
    const piecewise = await fetch(`${s.H}/api/projects`, { method: 'POST', body: body, duplex: 'half',
      headers: { 'content-type': 'application/json', origin: s.H, ...(cookie ? { cookie } : {}) } })
      .then((r) => `status ${r.status}`, (e) => `Fehler ${e.cause?.code || e.message}`);
    ok(piecewise === 'status 413', `413 kommt an, obwohl der Rest erst nach einer Pause folgt (${piecewise})`);
  } catch (e) {
    ok(false, `Abbruch: ${e.stack}`);
  }
}

// ---------- device addresses ----------
// Every field for the address of a device refuses what looks like an IP address but cannot be one; names, ports and paths pass,
// and a value stored before the check stays and does not block saving the rest of the form.
try {
  await setFeatures(admin, Object.fromEntries(FEATURES.map((f) => [f.key, true])));
  const bad = '192.168.1.999';
  /** [name, method, path, body] per field @type {[string, string, string, any][]} */
  const fields = [
    ['Home Assistant', 'PUT', 'settings', { ha_url: `http://${bad}:8123` }], ['FRITZ!Box', 'PUT', 'settings', { fritz_host: '192.168.l78.1' }],
    ['QR-Adresse', 'PUT', 'settings', { qr_base: `http://${bad}` }], ['Pforte', 'PUT', 'settings', { gateway_guest_address: `https://${bad}` }],
    ['Drucker', 'PUT', 'printer/config', { iface: 'moonraker', ip: `http://${bad}:7125` }],
    ['Kamera', 'PUT', 'printer/config', { camera_url: `http://${bad}/snap` }], ['Steckdose', 'PUT', 'power/config', { strips: bad }],
    ['Broker', 'PUT', 'homeassistant', { host: bad }], ['Mailserver', 'PUT', 'mail/config', { host: bad }],
    ['Statuslicht', 'PUT', 'statuslight/config', { host: '192.168.1.5O' }], ['ntfy', 'PUT', 'notify/config', { ntfy_server: `https://${bad}` }],
    ['App-Adresse', 'PUT', 'notify/config', { app_url: `http://${bad}:3000` }], ['KI-Server', 'PUT', 'ai/settings', { ai_url: `http://${bad}:11434` }],
    ['KI-API', 'PUT', 'ai/settings', { ai_api_url: `https://${bad}/v1` }], ['Netzlaufwerk', 'PUT', 'offsite', { target: `\\\\${bad}\\backup` }],
    ['Webhook', 'POST', 'interface/hooks', { url: 'http://192.168.l.50/x', events: [] }], ['Spoolman', 'POST', 'import/spoolman', { url: `http://${bad}:7912` }],
  ];
  for (const [name, method, at, body] of fields) {
    const r = await admin(method, at, body);
    ok(r.status === 400 && /ungültig/.test(r.body.error), `${name}: unmögliche Adresse → 400 (${r.status} ${r.body?.error || ''})`);
  }
  const good = [await admin('PUT', 'settings', { fritz_host: 'fritz.box', ha_url: 'http://homeassistant.local:8123' }),
    await admin('PUT', 'mail/config', { host: 'mail.example.de' }), await admin('PUT', 'power/config', { strips: 'ha:switch.xy' }),
    await admin('PUT', 'printer/config', { iface: 'moonraker', ip: '192.168.1.30:7125', camera_url: 'http://cam.local:8080/snap' })];
  ok(good.every((r) => r.status === 200), `Namen, HA-Schalter, Port und Pfad bleiben erlaubt (${good.map((r) => r.status).join(',')})`);
  const db = new DatabaseSync(path.join(s.data, 'layerholm.db'));
  db.prepare("INSERT INTO settings (key, value) VALUES ('fritz_host', ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value").run(JSON.stringify(bad));
  db.prepare('UPDATE printers SET ip = ?').run(bad);
  db.close();
  const kept = [await admin('PUT', 'settings', { fritz_host: bad, fritz_user: 'chef' }),
    await admin('PUT', 'printer/config', { iface: 'moonraker', ip: bad, model: '' })];
  ok(kept.every((r) => r.status === 200), `gespeicherter alter Wert blockiert das Speichern nicht (${kept.map((r) => r.status).join(',')})`);
} catch (e) {
  ok(false, `Abbruch: ${e.stack}`);
}

await s.stop();
