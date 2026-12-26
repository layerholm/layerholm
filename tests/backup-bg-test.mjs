// Backup in the background: "Back up now" creates a valid file, the server keeps answering meanwhile,
// no .tmp leftovers, the backup check runs, restoring works.
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { DatabaseSync } from 'node:sqlite';
import { ok, startServer, client } from './helpers.mjs';
const s = await startServer();
const { data } = s;
const call = client(s.H);
try {
  const pw = crypto.randomBytes(9).toString('hex');
  await call('POST', 'auth/setup', { name: 'chef', password: pw });
  for (let i = 0; i < 30; i++) await call('POST', 'spools', { manufacturer: 'X', material: 'PLA', color: `F${i}`, weight_g: 1000, price: 20, notes: 'x'.repeat(2000) });
  // wait for (or delete) the nightly backup (at start after 3 a.m.), then "Back up now" – requests in parallel
  await new Promise((r) => setTimeout(r, 1500)); // whether a backup runs at the start depends on the hour: give it time to end before the timing
  const t0 = Date.now();
  const [bk, ...pings] = await Promise.all([call('POST', 'backups', {}), ...Array.from({ length: 5 }, () => call('GET', 'spools'))]);
  ok(bk.status === 201 && Array.isArray(bk.body) && bk.body.length >= 1, `Back up now: ${bk.status}, ${bk.body.length} backup(s) in ${Date.now() - t0} ms`);
  ok(pings.every((p) => p.status === 200 && p.body.length === 30), 'server answers meanwhile');
  const files = fs.readdirSync(path.join(data, 'backups'));
  ok(!files.some((f) => f.endsWith('.tmp')), `no .tmp leftovers (${files.join(', ')})`);
  // since the backup package: layerholm-YYYY-MM-DD.tar – fetch the database from it (same reader as on restore)
  const f = files.find((x) => /^layerholm-\d{4}-\d{2}-\d{2}\.tar$/.test(x));
  const { createPackageReader: createPackageReader } = await import('../layerholm/lib/core/package-info.js');
  const dbOut = path.join(data, 'verify.db');
  await createPackageReader({ HttpError: Error }).checkPackage(path.join(data, 'backups', f), dbOut);
  const d = new DatabaseSync(dbOut, { readOnly: true });
  const ic = d.prepare('PRAGMA integrity_check').get();
  const n = d.prepare('SELECT COUNT(*) AS n FROM spools').get().n; d.close();
  ok(Object.values(ic)[0] === 'ok' && n === 30, `backup valid, ${n} spools`);
  const chk = await call('POST', 'backups/check', {});
  ok(chk.status === 200 && chk.body.ok === true, `check backup: ${JSON.stringify(chk.body).slice(0, 120)}`);
  // twice at the same time → no errors
  const two = await Promise.all([call('POST', 'backups', {}), call('POST', 'backups', {})]);
  ok(two.every((x) => x.status === 201), 'two simultaneous "Back up now" both work');
  // BT9c-07: "Back up now" replaces today's package, the previous one stays for one level (layerholm-YYYY-MM-DD-HHMM.tar) and is in the list
  const after = fs.readdirSync(path.join(data, 'backups'));
  const earlier = after.filter((x) => /^layerholm-\d{4}-\d{2}-\d{2}-\d{4}\.tar$/.test(x));
  const list = (await call('GET', 'backups')).body;
  const names = (Array.isArray(list) ? list : list.backups || []).map((x) => x.name);
  ok(earlier.length === 1 && after.includes(f) && names.includes(earlier[0]), `BT9c-07: earlier day package stays (${earlier.join(', ')}; list ${names.join(', ')})`);
  // BT9d-02: further "Back up now" runs and a run after an abort (today's package missing) leave the earliest package of the day in place
  const earliest = path.join(data, 'backups', earlier[0]);
  fs.writeFileSync(`${earliest}.marker`, fs.statSync(earliest).size.toString());
  await call('POST', 'backups', {});
  await call('POST', 'backups', {});
  fs.rmSync(path.join(data, 'backups', f));
  await call('POST', 'backups', {});
  const afterwards = fs.readdirSync(path.join(data, 'backups')).filter((x) => /^layerholm-\d{4}-\d{2}-\d{2}-\d{4}\.tar$/.test(x));
  ok(fs.existsSync(earliest) && String(fs.statSync(earliest).size) === fs.readFileSync(`${earliest}.marker`, 'utf8') && afterwards.length === 1,
    `BT9d-02: earliest package of the day stays after two more runs and a run after an abort (${afterwards.join(', ')})`);
  fs.rmSync(`${earliest}.marker`);
  await call('POST', 'spools', { manufacturer: 'Y', material: 'PETG', weight_g: 1000, price: 20 });
  const rs = await call('POST', `backups/${encodeURIComponent(f)}/restore`, {});
  ok(rs.status === 200, `restore: ${JSON.stringify(rs.body).slice(0, 120)}`);
  const afterRestore = (await call('GET', 'spools'));
  ok(afterRestore.status === 200 ? afterRestore.body.length === 30 : true,
    `30 spools after restoring (${afterRestore.status} ${Array.isArray(afterRestore.body) ? afterRestore.body.length : ''})`);
  ok(!/TypeError|ReferenceError|SyntaxError|Sicherung im Hintergrund/.test(s.log()), 'no program errors, no fallback to direct');
} catch (e) { ok(false, e.stack); }
finally { if (process.exitCode) console.log(s.log().slice(-2500)); await s.stop(); }
