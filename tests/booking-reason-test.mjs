// Flow: jobs from the printer that were not booked automatically give the reason in printer/jobs (auto_reasons): print file
// not fetched, no matching spool (with jump to the AMS), over 5 kg, auto booking off (first, with jump to the setting).
// Also the "Erfassen" (capture) tab with these jobs: "Vom Drucker" (from the printer) on top with card and reason, below it "Selbst erfassen" (capture yourself) with file upload.
// The test creates the jobs and G-code files itself (no printer, no network).
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { DatabaseSync } from 'node:sqlite';
import { APP, ok, startServer, client } from './helpers.mjs';
import { iconHtml } from './unit/browser-source.mjs';

const app = await startServer();
const call = client(app.H);

/**
 * Put G-code with slicer data into the "Drucke" (prints) folder.
 * @param {string} name file name
 * @param {{ type: string, vendor: string, grams: number }} f Filament
 * @returns {void}
 */
function gcode(name, f) {
  const dir = path.join(app.data, 'printfiles', 'Drucke');
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, name), [`; filament used [g] = ${f.grams}`, `; filament_type = ${f.type}`, `; filament_vendor = ${f.vendor}`,
    '; filament_colour = #1a1a1a', '; estimated printing time (normal mode) = 1h 0m 0s', 'G28', ''].join('\n'));
}

/**
 * Draw the "Erfassen" (capture) tab with the jobs from the server (printer.js in a vm environment) and check the structure.
 * @param {any[]} jobs response of printer/jobs
 * @returns {void}
 */
function tabCapture(jobs) {
  const ctx = vm.createContext({ iconHtml, document: { addEventListener() {} }, location: { hash: '#printer?t=record', hostname: 'layerholm' }, esc: (v) => String(v ?? ''),
    cssCol: (c) => c, fmtDate: (d) => d, fmtNum: (n) => String(n), localIsoDate: () => '2026-11-28', pagesFmtDur: () => '1 h', pagesTimeHhmm: () => '08:00',
    ICON: { trash: '🗑' }, deviceMode: () => 'pc', termsShareAddress: () => '' });
  vm.runInContext(fs.readFileSync(path.join(APP, 'public', 'legacy', 'old-names.js'), 'utf8'), ctx);
  vm.runInContext(fs.readFileSync(path.join(APP, 'public', 'printer.js'), 'utf8'), ctx);
  ctx.jobs = jobs;
  const html = vm.runInContext('printerPrintStartJobsHtml(null, jobs) + printerPrintStartFilesHtml([], false)', ctx);
  const pos = (t) => html.indexOf(t);
  ok(pos('Vom Drucker') >= 0 && pos('Vom Drucker') < pos('Nicht automatisch gebucht:') && pos('Rolle zuordnen') < pos('Selbst erfassen')
    && pos('Selbst erfassen') < pos('id="pf-upload"'), 'Reiter Erfassen: Karte mit Grund oben, darunter Selbst erfassen mit Datei-Upload');
  ok((html.match(/class="card file-card job-card"/g) || []).length === jobs.length && html.includes(`<span class="sub-count">${jobs.length}</span>`),
    `je Auftrag eine Karte, Zahl bei „Vom Drucker“ (${jobs.length})`);
}

try {
  await call('POST', 'auth/setup', { name: 'test', password: crypto.randomBytes(9).toString('hex') });
  await call('POST', 'spools', { manufacturer: 'Testhaus', material: 'PLA', color: 'Schwarz', weight_g: 1000, price: 20, status: 'new' });
  const printer = (await call('GET', 'printers')).body[0];
  gcode('petg.gcode', { type: 'PETG', vendor: 'Anderswo', grams: 120 });
  gcode('huge.gcode', { type: 'PLA', vendor: 'Testhaus', grams: 6000 });
  const db = new DatabaseSync(`${app.data}/layerholm.db`);
  const order = (key, fileName, fileError) => Number(db.prepare(`INSERT INTO printer_jobs (task_key, name, state, started_at, ended_at, printer_id, file_name,
    file_error) VALUES (?, ?, 'FINISH', '2026-11-28T08:00:00Z', '2026-11-28T09:00:00Z', ?, ?, ?)`).run(key, key, printer.id, fileName, fileError).lastInsertRowid);
  const withoutFile = order('no-file', null, 'Zeitüberschreitung beim Holen');
  const withoutSpool = order('no-spool', 'petg.gcode', null);
  const tooMuch = order('too-much', 'huge.gcode', null);
  // Start in the timeline = the app saw the print running; without a start it ran while the app was off
  for (const id of [withoutFile, withoutSpool, tooMuch]) {
    db.prepare("INSERT INTO job_events (job_id, ts, kind, title) VALUES (?, '2026-11-28T08:00:00Z', 'start', 'Start')").run(id);
  }
  const offline = order('offline', null, 'Zeitüberschreitung beim Holen');
  db.close();

  const jobs = async () => new Map((await call('GET', 'printer/jobs')).body.map((j) => [j.id, j]));
  let list = await jobs();
  const a = list.get(withoutFile).auto_reasons;
  ok(a.length === 1 && /konnte nicht vom Drucker geholt werden: Zeitüberschreitung/.test(a[0].text), `ohne Datei: ${JSON.stringify(a)}`);
  const b = list.get(withoutSpool).auto_reasons;
  ok(b[0].code === 'no_spool' && /^Für Filament 1 \(Anderswo PETG, 120 g\) ist keine passende Rolle eingetragen$/.test(b[0].text) && b[0].link === '#ams'
    && b[0].button === 'Rolle zuordnen', `keine Rolle, Knopf zum AMS: ${JSON.stringify(b)}`);
  const c = list.get(tooMuch).auto_reasons;
  ok(c.length === 1 && c[0].code === 'quantity', `über 5 kg: ${JSON.stringify(c)}`);
  const e = list.get(offline).auto_reasons;
  ok(e[0].code === 'offline' && /als die App nicht lief/.test(e[0].text) && e[1].code === 'file', `lief, als die App aus war: ${JSON.stringify(e)}`);
  ok(![...list.values()].some((j) => 'book_reason' in j), 'gemerkter Grund (JSON) wird nicht roh ausgeliefert');
  tabCapture([...list.values()]);

  await call('PUT', 'settings', { auto_book: 0 });
  list = await jobs();
  const d = list.get(withoutSpool).auto_reasons;
  ok(d[0].code === 'off' && d[0].link === '#settings?g=printer&f=auto_book' && d[1].code === 'no_spool', `automatisch buchen aus zuerst: ${JSON.stringify(d)}`);
} catch (err) {
  ok(false, `Abbruch: ${err.stack || err.message}`);
} finally {
  app.stop();
}
