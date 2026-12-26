// Test wish list: AMS serial number, purchase receipts (upload/download/delete, type/size, permissions, warranty,
// feature off, migration package), warranty suggestion in repairs, serial number from Bambu live data
import fs from 'node:fs'; import path from 'node:path'; import crypto from 'node:crypto';
import { DatabaseSync } from 'node:sqlite';
import { startServer, client } from './helpers.mjs';
import { localDay } from './local-day.mjs';
const URLAPP = '../layerholm/';
let okN = 0, bad = 0;
const ok = (c, t) => { if (c) { okN++; console.log('OK  ', t); } else { bad++; console.log('FEHLER', t); } };

// ---------- 1. pure helpers ----------
const kb = await import(URLAPP + 'lib/billing/purchase-receipt.js');
ok(kb.addMonths('2026-01-15', 24) === '2028-01-15', 'Warranty: 15.01.2026 + 24 months = 15.01.2028');
ok(kb.addMonths('2026-01-31', 1) === '2026-02-28', 'Warranty: 31.01. + 1 month = 28.02. (end of month)');
ok(kb.addMonths('2027-11-30', 3) === '2028-02-29', 'Warranty: leap year 29.02.');
ok(kb.addMonths('', 24) === null && kb.addMonths('broken', 24) === null, 'Warranty without purchase date = none');
ok(kb.receiptTypeOf(Buffer.from('%PDF-1.7\nabcdefgh')) === 'pdf' && kb.receiptTypeOf(Buffer.from('<html><script>x</script>')) === null, 'File header: PDF yes, HTML no');

// ---------- 2. Serial number from the Bambu live data (without server) ----------
{
  const { migrate } = await import(URLAPP + 'lib/db/schema.js');
  const { createAssist } = await import(URLAPP + 'lib/bot/assist.js');
  const { summarize } = await import(URLAPP + 'lib/printers/printer-state.js');
  const db = new DatabaseSync(':memory:');
  db.exec(`CREATE TABLE locations (id INTEGER PRIMARY KEY AUTOINCREMENT, name TEXT NOT NULL UNIQUE COLLATE NOCASE, sort INTEGER NOT NULL DEFAULT 0, created_at TEXT DEFAULT CURRENT_TIMESTAMP);
    CREATE TABLE spools (id INTEGER PRIMARY KEY AUTOINCREMENT, manufacturer TEXT, material TEXT, color TEXT, weight_g INTEGER, price REAL, purchase_date TEXT, shop TEXT, location TEXT, status TEXT DEFAULT 'new', opened_at TEXT, emptied_at TEXT, notes TEXT, created_at TEXT DEFAULT CURRENT_TIMESTAMP);
    CREATE TABLE expenses (id INTEGER PRIMARY KEY AUTOINCREMENT, description TEXT, amount REAL, date TEXT, category TEXT);
    CREATE TABLE settings (key TEXT PRIMARY KEY, value TEXT);`);
  try { migrate(db); } catch { /* reduced database: later steps are missing */ }
  try { db.exec("ALTER TABLE ams_units ADD COLUMN serial TEXT"); } catch { /* already there */ }
  db.exec("INSERT INTO printers (id, name) VALUES (1, 'H2D')");
  const units = (pid) => db.prepare('SELECT * FROM ams_units WHERE printer_id = ? ORDER BY sort').all(pid);
  const a = createAssist({ db, getRow: (t, id) => db.prepare(`SELECT * FROM ${t} WHERE id = ?`).get(id), getSettings: () => ({ ui: { features: {} } }),
    notify: () => {}, clearNotify: () => {}, notifyConfig: () => ({}), TZ: 'Europe/Berlin', DATA_DIR: '.', PRINTFILES_DIR: '.', summarize, mainPrinterId: () => 1,
    roleOf: () => 'printer', printerIds: () => [], prTag: () => '', unitsOf: units, today: () => '2026-11-25', outlets: () => [], powerConfig: () => ({}) });
  const tray = (id) => ({ id: String(id), tray_type: 'PLA' });
  const report = { print: { ams: { ams: [{ id: '0', sn: '19c06a4b1200123', dry_time: 0, humidity: '4', tray: [0, 1, 2, 3].map(tray) }, { id: '1', sn: 'xx', tray: [0, 1, 2, 3].map(tray) }] } } };
  const sum = summarize(report);
  ok(sum.ams[0].sn === '19C06A4B1200123' && sum.ams[1].sn === null, 'Live data: serial number read (invalid ones discarded)');
  a.amsSync(sum, 1);
  a.amsSerialSync(sum, 1);
  let u = units(1);
  ok(u.length === 2 && u[0].serial === '19C06A4B1200123' && !u[1].serial, `Serial number adopted automatically (${u.map((x) => x.serial).join(', ')})`);
  db.prepare("UPDATE ams_units SET serial = 'OWN123' WHERE id = ?").run(u[0].id);
  a.amsSerialSync(sum, 1);
  ok(units(1)[0].serial === 'OWN123', 'entered serial number is not overwritten');
}

// ---------- 3. Server ----------
const S = await startServer();
const call = client(S.H, { whoFirst: true, short: true });
try {
  await call('admin', 'POST', 'auth/setup', { name: 'chef', password: crypto.randomBytes(9).toString('hex') });
  const pwW = crypto.randomBytes(9).toString('hex'), pwV = crypto.randomBytes(9).toString('hex');
  await call('admin', 'POST', 'users', { name: 'worker', password: pwW, role: 'workshop' });
  await call('admin', 'POST', 'users', { name: 'viewer', password: pwV, role: 'view' });
  await call('workshop', 'POST', 'auth/login', { name: 'worker', password: pwW });
  await call('view', 'POST', 'auth/login', { name: 'viewer', password: pwV });
  ok(call.jar.workshop && call.jar.view, 'Workshop and "view only" logged in');

  // --- AMS serial number ---
  const pr = (await call('admin', 'POST', 'printers', { name: 'Testdrucker', price: 0 })).j;
  const unit = await call('admin', 'POST', 'ams_units', { name: 'AMS Test', type: 'AMS 2 Pro', slots: 4, printer_id: pr.id, serial: ' 19c0-6a4b 12 ' });
  ok(unit.s === 201 && unit.j.serial === '19C06A4B12', `AMS created with serial number, normalized (${unit.j.serial})`);
  const badSn = await call('admin', 'PUT', `ams_units/${unit.j.id}`, { serial: 'ä<script>' });
  ok(badSn.s === 400, `invalid serial number rejected (${badSn.s})`);
  const ams = (await call('view', 'GET', 'ams')).j.find((x) => x.id === unit.j.id);
  ok(ams && ams.serial === '19C06A4B12', 'Serial number in the AMS view');
  const clr = await call('admin', 'PUT', `ams_units/${unit.j.id}`, { serial: '' });
  ok(clr.s === 200 && clr.j.serial === null, 'Clearing the serial number works');
  await call('admin', 'PUT', `ams_units/${unit.j.id}`, { serial: '19C06A4B12' });

  // --- Purchase receipt: details ---
  // bought some months before today, so the two years of warranty are still running whenever the test runs
  const bought = localDay(-280), until = kb.addMonths(bought, 24);
  const put = await call('admin', 'PUT', `purchase-receipts/ams/${unit.j.id}`, { purchase_date: bought, shop: 'Bambu Store', price: '349,00', warranty_months: '24' });
  ok(put.s === 200 && put.j.warranty_until === until && put.j.price === 349 && !put.j.expired, `AMS receipt saved, warranty until ${put.j.warranty_until}`);
  const putP = await call('admin', 'PUT', `purchase-receipts/printer/${pr.id}`, { purchase_date: '2023-05-02', shop: 'Händler X', price: '1299', warranty_months: 24 });
  ok(putP.s === 200 && putP.j.expired === true && putP.j.warranty_until === '2025-05-02', 'Printer receipt: expired warranty detected');
  const prRow = (await call('admin', 'GET', `printers/${pr.id}`)).j;
  ok(prRow.price === 1299 && prRow.purchase_date === '2023-05-02', 'Printer: purchase price/date are the same fields as in the cost calculation');
  ok((await call('admin', 'PUT', `purchase-receipts/ams/${unit.j.id}`, { price: '-5' })).s === 400, 'negative price rejected');
  ok((await call('admin', 'PUT', `purchase-receipts/ams/${unit.j.id}`, { purchase_date: '10.03.2026' })).s === 400, 'wrong date rejected');
  ok((await call('admin', 'GET', 'purchase-receipts/ams/99999')).s === 404, 'unknown device → 404');
  ok((await call('admin', 'GET', 'purchase-receipts/..%2F..%2Fetc/1')).s === 404, 'unknown kind → 404');

  // --- Purchase receipt: file ---
  const pdf = Buffer.concat([Buffer.from('%PDF-1.4\n% Testbeleg\n'), crypto.randomBytes(2000)]);
  const up = await call('admin', 'PUT', `purchase-receipts/ams/${unit.j.id}/file?name=${encodeURIComponent('../../Rechnung März.pdf')}`, pdf, 'application/pdf');
  ok(up.s === 200 && up.j.file && up.j.file.name === 'Rechnung März.pdf' && up.j.file.size === pdf.length, `PDF uploaded, name without path (${up.j.file && up.j.file.name})`);
  const files = fs.readdirSync(path.join(S.data, 'purchase-receipts'));
  ok(files.length === 1 && /^beleg-\d+-[0-9a-f]{16}\.pdf$/.test(files[0]), `File in the data folder under purchase-receipts/ (${files[0]})`);
  const dl = await call('workshop', 'GET', `purchase-receipts/ams/${unit.j.id}/file`);
  ok(dl.s === 200 && Buffer.compare(dl.j, pdf) === 0 && dl.ct === 'application/pdf', 'Workshop downloads the receipt (same content)');
  ok(/^attachment; filename="Rechnung M_rz.pdf"; filename\*=UTF-8''Rechnung%20M%C3%A4rz.pdf$/.test(dl.cd) && dl.nosniff === 'nosniff', `Content-Disposition correct (${dl.cd})`);
  const html = await call('admin', 'PUT', `purchase-receipts/ams/${unit.j.id}/file?name=x.pdf`, Buffer.from('<html><script>alert(1)</script></html>'), 'application/pdf');
  ok(html.s === 415, `wrong file type (HTML passed off as PDF) rejected (${html.s})`);
  const big = await call('admin', 'PUT', `purchase-receipts/ams/${unit.j.id}/file?name=gross.pdf`, Buffer.concat([Buffer.from('%PDF-1.4\n'), Buffer.alloc(15 * 1024 * 1024 + 10)]), 'application/pdf');
  ok(big.s === 413, `file too large rejected (${big.s})`);
  ok((await call('admin', 'GET', `purchase-receipts/ams/${unit.j.id}`)).j.file.size === pdf.length, 'after rejections the old receipt is still there');
  const png = Buffer.concat([Buffer.from('89504e470d0a1a0a', 'hex'), crypto.randomBytes(500)]);
  const up2 = await call('admin', 'PUT', `purchase-receipts/ams/${unit.j.id}/file?name=foto.png`, png, 'image/png');
  ok(up2.s === 200 && up2.j.file.type === 'image/png' && fs.readdirSync(path.join(S.data, 'purchase-receipts')).length === 1, 'Photo replaces the old receipt (old file deleted)');

  // --- Permissions ---
  ok((await call('workshop', 'PUT', `purchase-receipts/ams/${unit.j.id}/file?name=a.pdf`, pdf, 'application/pdf')).s === 403, 'Workshop must not upload');
  ok((await call('workshop', 'DELETE', `purchase-receipts/ams/${unit.j.id}/file`)).s === 403, 'Workshop must not delete');
  ok((await call('workshop', 'PUT', `purchase-receipts/ams/${unit.j.id}`, { price: 1 })).s === 403, 'Workshop must not change details');
  const wv = (await call('workshop', 'GET', `purchase-receipts/ams/${unit.j.id}`)).j;
  ok(wv.price === 349 && wv.shop === 'Bambu Store' && wv.file, 'Workshop sees shop, price and receipt');
  const vv = await call('view', 'GET', `purchase-receipts/ams/${unit.j.id}`);
  ok(vv.s === 200 && vv.j.warranty_until === until && !('price' in vv.j) && !('shop' in vv.j) && !('file' in vv.j), '"View only": warranty yes, price/shop/file no');
  const vl = (await call('view', 'GET', 'purchase-receipts')).j.items;
  ok(vl.length >= 2 && vl.every((x) => !('price' in x) && !('file' in x)), '"View only": list without prices');
  ok((await call('view', 'GET', `purchase-receipts/ams/${unit.j.id}/file`)).s === 403, '"View only" cannot download the receipt');
  ok((await call('view', 'PUT', `purchase-receipts/ams/${unit.j.id}/file?name=a.pdf`, pdf, 'application/pdf')).s === 403, '"View only" must not upload');
  // imported database with a path trick: is never read
  const dbx = new DatabaseSync(path.join(S.data, 'layerholm.db'));
  dbx.prepare(`UPDATE purchase_receipt_docs SET file = '../layerholm.db' WHERE id = (SELECT receipt_id FROM purchase_receipt_devices
    WHERE kind = 'printer' AND ref_id = ?)`).run(pr.id);
  dbx.close();
  ok((await call('admin', 'GET', `purchase-receipts/printer/${pr.id}/file`)).s === 404, 'Path traversal via a manipulated file name → 404');

  // --- Repair: warranty from the purchase receipt ---
  const st = (await call('admin', 'GET', 'settings')).j;
  const ui = st.ui || {}; ui.features = { ...(ui.features || {}), repairs: true };
  await call('admin', 'PUT', 'settings', { ui });
  const r1 = await call('workshop', 'POST', 'repairs', { device_kind: 'ams', device_id: unit.j.id, title: 'zieht nicht ein' });
  ok(r1.s === 201 && r1.j.warranty === true && r1.j.receipt && r1.j.receipt.has_file && r1.j.receipt.warranty_until === until, 'Repair on the AMS: warranty suggested from purchase receipt, receipt linked');
  const r2 = await call('workshop', 'POST', 'repairs', { device_kind: 'printer', device_id: pr.id, title: 'Lüfter laut' });
  ok(r2.s === 201 && r2.j.warranty === false, 'Repair on the printer: expired warranty → no warranty');
  const r3 = await call('workshop', 'POST', 'repairs', { device_kind: 'ams', device_id: unit.j.id, title: 'x', warranty: null });
  ok(r3.j.warranty === null, 'explicitly "still unclear" stays unclear');
  const dev = (await call('view', 'GET', 'repairs')).j.devices.find((x) => x.kind === 'ams' && x.id === unit.j.id);
  ok(dev && dev.receipt  && dev.receipt.warranty_until && !('price' in dev.receipt), 'Device list of the repairs: warranty without price');

  // --- Migration package contains the receipt ---
  const tar = await call('admin', 'GET', 'migration/export');
  const stored = fs.readdirSync(path.join(S.data, 'purchase-receipts'))[0];
  ok(tar.s === 200 && tar.j.includes(Buffer.from(`purchase-receipts/${stored}`)) && tar.j.includes(png), `Migration package contains purchase-receipts/${stored}`);

  // --- Delete ---
  const del = await call('admin', 'DELETE', `purchase-receipts/ams/${unit.j.id}/file`);
  ok(del.s === 200 && del.j.file === null && fs.readdirSync(path.join(S.data, 'purchase-receipts')).length === 0, 'Receipt deleted (file gone, details remain)');
  ok(del.j.shop === 'Bambu Store', 'Details remain after the file is deleted');
  ok((await call('admin', 'GET', `purchase-receipts/ams/${unit.j.id}/file`)).s === 404, 'no receipt afterwards');

  // --- Feature off ---
  ui.features.purchase_receipts = false;
  await call('admin', 'PUT', 'settings', { ui });
  ok((await call('admin', 'GET', 'purchase-receipts')).s === 404 && (await call('admin', 'PUT', `purchase-receipts/ams/${unit.j.id}/file?name=a.pdf`, pdf, 'application/pdf')).s === 404, 'Feature off → blocked');
  const r4 = await call('workshop', 'POST', 'repairs', { device_kind: 'ams', device_id: unit.j.id, title: 'y' });
  ok(r4.j.warranty === null && !r4.j.receipt , 'Feature off → repair without suggestion');
} catch (e) { bad++; console.log('FEHLER Ausnahme', e.stack); }
finally {
  await S.stop();
  if (/Error|TypeError/.test(S.log()) && bad) console.log(S.log().slice(-2000));
  console.log(`\n${okN} OK, ${bad} Fehler`);
  process.exitCode = bad ? 1 : 0;
}
