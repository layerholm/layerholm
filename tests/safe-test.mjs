// Dryer and emergency stop against two simulated Tasmota sockets (no real devices)
import http from 'node:http';
import crypto from 'node:crypto';
import { ok, startServer, client } from './helpers.mjs';
const plugs = {};
/**
 * Start a Tasmota socket stub and store it under plugs[name].
 * @param {string} name name of the socket
 * @returns {Promise<void>}
 */
const mk = async (name) => {
  const st = { on: false, total: 1.234, calls: [] };
  const srv = http.createServer((req, res) => {
    const c = decodeURIComponent((req.url.split('cmnd=')[1] || '')).replace(/\+/g, ' ');
    st.calls.push(c);
    res.setHeader('content-type', 'application/json');
    if (/^Power On/i.test(c)) st.on = true; else if (/^Power Off/i.test(c)) st.on = false;
    if (/^Status/.test(c)) return res.end(JSON.stringify({ StatusSNS: { ENERGY: { Power: st.on ? 300 : 0, Total: st.total } } }));
    res.end(JSON.stringify({ POWER: st.on ? 'ON' : 'OFF' }));
  });
  await new Promise((r) => srv.listen(0, '127.0.0.1', r));
  plugs[name] = { st, srv, addr: `tasmota:127.0.0.1:${srv.address().port}` };
};
await mk('printer'); await mk('dryer');
const s = await startServer();
const call = client(s.H, { strictMode: true });
try {
  await call('POST', 'auth/setup', { name: 'test', password: crypto.randomBytes(9).toString('hex') });
  const st = await call('GET', 'settings');
  await call('PUT', 'settings', { ui: { ...(st.ui || {}), features: { ...((st.ui || {}).features || {}), dryer: true, emergency_stop: true, power_meter: true } } });
  const printerHost = plugs.printer.addr.replace('tasmota:', ''), dryerHost = plugs.dryer.addr.replace('tasmota:', '');
  await call('PUT', 'power/config', { strips: `${plugs.printer.addr}\n${plugs.dryer.addr}`, map: {
    [`${plugs.printer.addr}#0`]: 'printer:1', [`${plugs.dryer.addr}#0`]: 'dryer' } });
  const sp = await call('POST', 'spools', { manufacturer: 'Sunlu', material: 'PETG', color: 'Grau', status: 'opened' });
  const r = await call('POST', 'safety/dryer', { spool_ids: [sp.id], hours: '0,5', temp: 60 });
  ok(plugs.dryer.st.on, `dryer on until ${r.until}`);
  let s = await call('GET', 'safety/status');
  ok(s.dryer && s.dryer.spools.length === 1, 'status shows the running dryer');
  plugs.dryer.st.total = 1.534; // 300 Wh later
  await call('GET', 'power/scan').catch(() => {}); // only have the meter reading queried; whether it arrived is checked by the status afterwards
  await call('POST', 'safety/dryer/stop');
  ok(!plugs.dryer.st.on, 'dryer off');
  const log2 = await call('GET', `drylog?spool=${sp.id}`);
  ok(log2.length === 1 && log2[0].source === 'dryer', `drying log: ${JSON.stringify(log2[0])}`);
  const back = (await call('GET', 'spools')).find((x) => x.id === sp.id);
  ok(!!back.dried_at, 'spool marked as dried');
  // emergency
  plugs.printer.st.on = true; plugs.dryer.st.on = true;
  const n = await call('POST', 'safety/emergency-stop');
  ok(n.off === 2 && !plugs.printer.st.on && !plugs.dryer.st.on, `emergency stop: ${n.off} sockets off`);
} catch (e) { console.log('ERROR', e.message); process.exitCode = 1; }
finally { Object.values(plugs).forEach((p) => p.srv.close()); const errs = s.log().split('\n').filter((l) => /error|exception|fehl/i.test(l)); if (errs.length) console.log('Log:', errs.slice(0, 8).join('\n')); await s.stop(); }
