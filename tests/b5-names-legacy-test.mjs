// german-all: allow legacy names (this test uses old names as test data: aliases, old stored words and the way back)
// R32 package B5: answers of the stock, printer and camera routes carry English field names only.
// calib?spool= answers variety / spool / sheet (kind values stay), printer/list has tools[].compartments, printer/jobs has auto_reasons.
// Call: node tests/b5-names-legacy-test.mjs
import crypto from 'node:crypto';
import { ok, startServer, client, setFeatures } from './helpers.mjs';

const s = await startServer();
const call = client(s.H);
try {
  await call('POST', 'auth/setup', { name: 'chef', password: crypto.randomBytes(9).toString('hex') });
  await setFeatures(call, { calibration: true });
  const spool = (await call('POST', 'spools', { manufacturer: 'Sunlu', material: 'PETG', color: 'Weiß', weight_g: 1000, status: 'new' })).body;
  const save = await call('PUT', 'calib', { spool_id: spool.id, kind: 'variety', nozzle: '0.4', k: 0.02 });
  ok(save.status === 200, `calib saved (${save.status})`);
  const c = (await call('GET', `calib?spool=${spool.id}`)).body;
  ok(Array.isArray(c.variety) && c.variety.length === 1 && Array.isArray(c.spool) && c.spool.length === 0 && c.sheet !== undefined,
    `calib?spool= answers variety, spool, sheet (${Object.keys(c)})`);
  ok(c.sorte === undefined && c.rolle === undefined && c.steckbrief === undefined, 'calib?spool= has no old names');
  ok(c.variety[0].kind === 'variety', 'the stored value of kind is variety (renamed by step 18)');
  const printer = (await call('POST', 'printers', { name: 'P1' })).body;
  const list = (await call('GET', 'printer/list')).body;
  const mine = list.find((p) => p.id === printer.id);
  const toolsOk = mine && Array.isArray(mine.tools) && mine.tools.every((t) => 'compartments' in t && !('wechsler' in t));
  ok(toolsOk, `printer/list: tools[].compartments (${JSON.stringify(mine && mine.tools)})`);
  ok((await call('GET', 'printer/live')).body.hotend_bekannt === undefined, 'printer/live has no hotend_bekannt');
  const jobs = await call('GET', 'printer/jobs');
  ok(jobs.status === 200 && Array.isArray(jobs.body), 'printer/jobs answers');
  const st = (await call('GET', 'timelapse/status')).body;
  ok(!('bildfehler_laufend' in st) && !('letzter_aussetzer' in st), 'timelapse/status has no old names');
} finally { await s.stop(); }
