// An unknown identifier never reports success: every route that takes one answers 404 (not 200 with "ok", not an empty list, not 400 for the
// missing row), and the same delete on an existing entry still works. The message is the one of the route, so a 404 for a wrong path
// does not count. New routes with an identifier belong into ROUTES or TABLE_ROUTES.
import fs from 'node:fs';
import path from 'node:path';
import { startServer, client, ok, guestCreate, lineRead } from './helpers.mjs';
import { FEATURES } from '../layerholm/lib/core/features.js';
import { TABLES } from '../layerholm/lib/db/tables.js';

const X = 999999; // no table of a fresh instance gets near this
const s = await startServer();
const call = client(s.H);
await call('POST', 'auth/setup', { name: 'chef', password: 'unknown-id-test-password' });
const settings = (await call('GET', 'settings')).body;
await call('PUT', 'settings', { ui: { ...(settings.ui || {}), features: Object.fromEntries(FEATURES.map((f) => [f.key, true])) } });

/** A real row of one kind, so that "unknown child of a known parent" can be asked. @param {string} p @param {object} body @returns {Promise<any>} */
const create = async (p, body) => (await call('POST', p, body)).body;
const spool = await create('spools', { material: 'PLA', manufacturer: 'M', color: 'Rot', weight_g: 1000 });
const item = await create('shopping', { kind: 'spool', manufacturer: 'M', material: 'PLA', color: 'Rot', qty: 1 });
const part = await create('parts', { name: 'Schraube M3', stock: 5 });
const accessory = await create('accessories', { date: '2026-12-01', description: 'Düse 0,4', category: 'Zubehör', price: 3 });

/** Routes of the generic tables: every table, unknown number. */
const TABLE_ROUTES = Object.keys(TABLES).flatMap((t) => [['GET', `${t}/${X}`], ['PUT', `${t}/${X}`, {}],
  ...(t === 'printers' ? [] : [['DELETE', `${t}/${X}`]])]); // printers are never deleted (400 by design)

/** All other routes that take an identifier: [method, path, body]. */
const ROUTES = [
  ['DELETE', `trash/${X}`], ['POST', `trash/${X}/restore`, {}], ['POST', `shop_groups/${X}/move`, { wish: true }], ['POST', 'spools/bulk', { items: [{ id: X, body: {} }] }],
  // queue, prints, print files
  ['DELETE', `planned/${X}`], ['PUT', `planned/${X}`, { qty: 2 }], ['GET', `planned/${X}/link`], ['POST', `planned/${X}/send`, {}], ['POST', `planned/${X}/move`,
  { direction: 'up' }],
  ['GET', `planned/${X}/parts`], ['PUT', `planned/${X}/parts`, { items: [] }], ['POST', `planned/${X}/parts-use`, {}],
  ['PUT', `prints/${X}`, {}], ['DELETE', `prints/${X}`], ['GET', `prints/${X}/events`], ['POST', `prints/${X}/rate`, { result: 'ok' }], ['GET', `prints/${X}/photo`],
  ['DELETE', 'printfiles/nix.gcode'], ['GET', `spoolusage/${X}`], ['GET', `projectquote/${X}`],
  // stock
  ['DELETE', 'stockplus/sort?key=Nix%7CPLA%7CRot'], ['DELETE', `drylog/${X}`], ['POST', 'drylog', { spool_id: X, hours: 2, temp: 50 }],
  ['POST', 'drylog', { spool_ids: [spool.id, X], hours: 2 }],
  ['DELETE', `emptyspools/${X}`], ['PUT', `emptyspools/${X}`, { manufacturer: 'M', qty: 1 }], ['POST', `emptyspools/${X}/move`, { delta: 1, reason: 'sold' }],
  ['POST', 'emptyspools/from-spool', { spool_id: X }], ['POST', 'stocktaking/dismiss', { id: X }], ['POST', 'stocktaking/restore', { id: X }],
  ['GET', `sort-card/${X}`], ['POST', `sort-card/${X}/shop`, {}], ['DELETE', 'codes/4006381333931'], ['DELETE', `calib/${X}`],
  // small parts and accessories
  ['DELETE', `parts/${X}`], ['PUT', `parts/${X}`, { name: 'a' }], ['POST', `parts/${X}/move`, { delta: 1, reason: 'bought' }], ['POST', `parts/${X}/shop`, {}],
  ['POST', `parts/${X}/split`, {}], ['POST', `parts/${part.id}/merge`, { into: X }], ['GET', `parts/${X}/log`],
  ['GET', `parts/bom/${X}`], ['PUT', `parts/bom/${X}`, { items: [{ part_id: part.id, qty: 1 }] }], ['POST', `parts/bom/${X}`, { times: 1 }],
  ['POST', 'parts/from-expense', { expense_id: X }], ['PUT', `accessories/${X}`, {}], ['POST', `accessories/${X}/withdrawal`, { qty: 1 }],
  ['PUT', `accessories/${X}/stock/1`, {}], ['POST', `accessories/${accessory.id}/merge`, { into: X }],
  // shopping, incoming goods, purchases, receipts
  ['DELETE', `shopping/${X}/links/1`], ['DELETE', `shopping/${item.id}/links/${X}`], ['PUT', `shopping/${X}/links/1`, { pack_qty: 2 }],
  ['PUT', `shopping/${item.id}/links/${X}`, { pack_qty: 2 }], ['GET', `shopping/${X}/history`], ['POST', `shopping/${X}/links`, { links: ['https://a.test/x'] }],
  ['POST', `shopping/${X}/find`, {}], ['POST', 'alerts/snooze', { id: X }], ['POST', 'alerts/dismiss', { id: X }], ['POST', 'alerts/warranty', { id: X }],
  ['PUT', `incoming/${X}`, { draft: { items: [{ kind: 'spool', qty: 1 }] } }], ['DELETE', `incoming/${X}`], ['DELETE', `purchases/${X}`], ['GET', `purchases/${X}/items`],
  ['POST', `purchases/${X}/inflow`, {}], ['DELETE', `purchase-receipts/receipt/${X}`], ['PUT', `purchase-receipts/receipt/${X}`, {}],
  ['DELETE', `purchase-receipts/receipt/${X}/file`], ['DELETE', `purchase-receipts/printer/${X}/file`], ['PUT', `purchase-receipts/printer/${X}`, {}],
  ['GET', `purchase-receipts/printer/${X}`], ['PUT', `purchase-receipts/ams/${X}`, {}],
  // maintenance, repairs
  ['PUT', `maintenance/${X}`, { title: 'x', every_hours: 10 }], ['POST', `maintenance/${X}/done`, {}], ['DELETE', `maintenance/${X}`], ['DELETE', `maintenance/log/${X}`],
  ['PUT', `repairs/${X}`, {}], ['POST', `repairs/${X}/part`, {}], ['DELETE', `repairs/${X}`],
  // integrations, accounts, labels, chips, profiles, AI jobs
  ['DELETE', `interface/keys/${X}`], ['DELETE', `interface/hooks/${X}`], ['PUT', `interface/hooks/${X}`, {}], ['POST', `interface/hooks/${X}/test`, {}],
  ['PUT', `users/${X}`, {}], ['DELETE', `users/${X}`], ['DELETE', 'nfc/tags/AABBCCDD'], ['POST', `scale/${X}/book`, {}], ['POST', 'label-printers/nix/test', {}],
  ['DELETE', 'profiles/nix'], ['DELETE', 'labels/clips/0123456789ab'], ['PUT', 'labels/clips/0123456789ab', {}],
  ['GET', `ai/jobs/${X}`], ['DELETE', `ai/jobs/${X}`], ['POST', `ai/jobs/${X}/retry`, {}],
  // library, wishes, photos
  ['GET', `library/${X}`], ['DELETE', `library/${X}`], ['PUT', `library/${X}`, { name: 'x' }], ['POST', `library/${X}/share`, {}],
  ['DELETE', `library/sources/${X}`], ['POST', `library/sources/${X}/scan`, {}],
  ['DELETE', `wishes/${X}`], ['PUT', `wishes/${X}`, {}], ['POST', `wishes/${X}/scan`, {}], ['POST', `wishes/${X}/plan`, {}], ['POST', `wishes/${X}/project`, {}],
  ['POST', `wishes/${X}/question`, { text: 'x' }], ['POST', `wishes/${X}/material`, {}], ['POST', `wishes/${X}/parts`, {}], ['POST', `wishes/${X}/printfile`, {}],
  ['POST', `wishes/${X}/library`, {}], ['POST', `wishes/${X}/appointment`, {}],
  ['DELETE', `quotephoto/remove?id=${X}`], ['PUT', `quotephoto/update?id=${X}`, { caption: 'x' }], ['DELETE', `spoolphoto/remove?spool=${X}`],
  ['PUT', `spoolphoto/save?spool=${X}`, { image: 'x' }],
  // sales and invoices
  ['POST', `sales/link/${X}`, {}], ['DELETE', `sales/link/${X}`], ['GET', `sales/gdpr/${X}`], ['POST', `sales/gdpr/${X}`, {}],
  ['GET', `invoices/${X}`], ['GET', `invoices/${X}/pdf`], ['POST', `invoices/${X}/payment`, { amount: 5 }], ['POST', `invoices/${X}/cancel`, {}],
  ['POST', `invoices/${X}/credit-note`, {}], ['POST', `invoices/${X}/reminder`, {}], ['GET', `invoices/reminders/${X}`], ['GET', `invoices/reminder/${X}/pdf`],
  ['POST', `invoices/payment/${X}`, {}], ['GET', `invoices/project/${X}`], ['POST', `invoices/project/${X}`, {}], ['GET', `invoices/tax-mode/${X}`],
  ['POST', `invoices/quote/${X}`, {}],
  // printer (with a confirmation where the route asks for one: nothing is ever sent, the printer does not exist)
  ['GET', `printer/live?id=${X}`], ['GET', `printer/config?id=${X}`], ['GET', `printer/raw?id=${X}`], ['PUT', 'printer/config', { id: X, name: 'x' }],
  ['POST', 'printer/control', { id: X, action: 'pause', confirm: true }], ['DELETE', `printer/jobs/${X}`], ['POST', `printer/jobs/${X}/fetch`, {}],
  ['POST', 'printer/book', { job_id: X, result: 'ok' }], ['POST', 'printer/ams-open', { id: X }], ['POST', 'printer/hotends/remaining', { id: X, answer: 'later' }],
  ['POST', 'backups/nix.zip/restore', {}],
];

const wrong = [];
for (const [m, p, body] of [...TABLE_ROUTES, ...ROUTES]) {
  const r = await call(m, p, body);
  const message = r.body && r.body.error;
  if (r.status !== 404 || !message || message === 'Unbekannte Anfrage') wrong.push(`${m} ${p}: ${r.status} ${r.text.slice(0, 80)}`);
}
ok(!wrong.length, `${TABLE_ROUTES.length + ROUTES.length} routes answer 404 with their own message for an unknown identifier${wrong.length ? `:\n  ${wrong.join('\n  ')}` : ''}`);
ok(lineRead(s.data, 'SELECT COUNT(*) AS n FROM dry_log').n === 0, 'a drying entry for a known and an unknown spool writes nothing (all or nothing)');

// The same deletes on entries that exist still work (the check must not refuse real ones)
/** DELETE and report. @param {string} p @param {string} what @returns {Promise<void>} */
const gone = async (p, what) => { const r = await call('DELETE', p); ok(r.status === 200,
  `existing ${what} is deleted (${r.status} ${r.status === 200 ? '' : r.text.slice(0, 80)})`); };
await call('POST', 'drylog', { spool_id: spool.id, hours: 2, temp: 50 });
await gone(`drylog/${lineRead(s.data, 'SELECT id FROM dry_log').id}`, 'drying entry');
const empty = await create('emptyspools', { manufacturer: 'M', qty: 2 });
await gone(`emptyspools/${empty.id || lineRead(s.data, 'SELECT id FROM empty_spools').id}`, 'empty spool kind');
await gone(`parts/${part.id}`, 'small part');
await call('POST', 'maintenance', { title: 'Prüfen', every_hours: 10, printer_id: 1 });
const task = lineRead(s.data, "SELECT id FROM maint_tasks WHERE title = ?", 'Prüfen').id;
await call('POST', `maintenance/${task}/done`, {});
await gone(`maintenance/log/${lineRead(s.data, 'SELECT id FROM maint_log').id}`, 'maintenance log entry');
await gone(`maintenance/${task}`, 'maintenance task');
ok((await call('DELETE', `maintenance/${task}`)).status === 404, 'the same maintenance task a second time: 404');
await call('POST', 'nfc/tags', { uid: 'AABBCCDD', kind: 'spool', ref: String(spool.id) });
await gone('nfc/tags/AABBCCDD', 'chip');
await call('PUT', 'codes', { code: '4006381333931', manufacturer: 'M', material: 'PLA', color: 'Rot' });
await gone('codes/4006381333931', 'carton code');
await call('PUT', 'calib', { kind: 'spool', spool_id: spool.id, k: 0.02 });
await gone(`calib/${lineRead(s.data, 'SELECT id FROM calib').id}`, 'calibration value');
await call('PUT', 'sorts', { manufacturer: 'N', material: 'PETG', color: 'Blau', min_stock: 1 });
await gone('stockplus/sort?key=N%7CPETG%7CBlau', 'variety profile');
const printDir = path.join(s.data, 'printfiles', 'Drucke');
fs.mkdirSync(printDir, { recursive: true });
fs.writeFileSync(path.join(printDir, 'a.gcode'), ';TIME:10\n');
await gone('printfiles/a.gcode', 'print file');
ok(!fs.existsSync(path.join(printDir, 'a.gcode')), 'the print file is gone from disk');
const queued = await create('spools', { material: 'PLA', manufacturer: 'M', color: 'Grün', weight_g: 500 });
await call('DELETE', `spools/${queued.id}`);
await gone(`trash/${lineRead(s.data, 'SELECT id FROM trash').id}`, 'trash entry');
const [wish] = guestCreate(s.data, 'Gast', [{ title: 'Haken' }]).wishIds;
await gone(`wishes/${wish}`, 'wish');
ok((await call('PUT', `printer/config`, { id: 1, name: 'Werkstatt' })).status === 200, 'the existing printer can still be saved');
ok((await call('GET', 'printer/live?id=1')).status === 200, 'the existing printer still has a live view');
ok((await call('GET', `shopping/${item.id}/history`)).status === 200 && (await call('POST', 'alerts/snooze', { id: item.id })).status === 200,
  'an existing shopping entry has a history and can be snoozed');
await s.stop();
