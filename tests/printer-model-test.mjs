// A change of the printer model removes only what is impossible on the new model: the large AMS (3H only on an H3C, 3P only on a
// P3C). It goes to the trash like a removed unit; with spools in it the change is refused. No printer, no network.
// Run: node tests/printer-model-test.mjs
import crypto from 'node:crypto';
import { ok, startServer, client } from './helpers.mjs';

const S = await startServer();
const call = client(S.H);
await call('POST', 'auth/setup', { name: 'chef', password: crypto.randomBytes(9).toString('hex') });
const id = (await call('GET', 'printers')).body[0].id;
/** Set the model of the printer. @param {string} model */
const setModel = (model) => call('PUT', 'printer/config', { id, iface: 'bambu', model });
/** Names of the units of the printer. */
const units = async () => (await call('GET', 'ams_units')).body.filter((u) => u.printer_id === id).map((u) => u.type).sort().join(',');
/** Create a unit. @param {string} type @param {number} slots */
const unit = async (type, slots) => (await call('POST', 'ams_units', { name: `${type} X`, type, slots, printer_id: id })).body.id;

await setModel('P3C');
for (const u of (await call('GET', 'ams_units')).body) await call('DELETE', `ams_units/${u.id}`);
const large = await unit('AMS 3P', 7);
await unit('AMS 2 Pro', 4);
await unit('AMS HT', 1);
const made = (await call('POST', 'spools', { manufacturer: 'Marke', material: 'PLA', color: 'Rot' })).body;
await call('POST', 'ams/load', { unit_id: large, slot: 2, spool_id: made.id });
const spool = (await call('GET', `spools/${made.id}`)).body;
ok(spool.ams_unit_id === large, `spool lies in the large AMS (${JSON.stringify(spool).slice(0, 120)})`);

let r = await setModel('H3C');
ok(r.status === 400 && /AMS 3P X/.test(r.body.error), `with a spool in it the change is refused: ${r.status} ${r.body.error}`);
ok((await call('GET', `printer/config?id=${id}`)).body.model === 'P3C', 'model unchanged');
ok((await units()) === 'AMS 2 Pro,AMS 3P,AMS HT', 'all units still there');

await call('POST', 'ams/unload', { unit_id: large, slot: 2 });
r = await setModel('H3C');
ok(r.status === 200 && String(r.body.removed_units) === 'AMS 3P X', `saved, the answer names the removed unit: ${r.status} ${JSON.stringify(r.body.removed_units)}`);
ok((await units()) === 'AMS 2 Pro,AMS HT', `only the large AMS is gone: ${await units()}`);
ok((await call('GET', `spools/${spool.id}`)).body.id === spool.id, 'the spool is still there');
const trashed = (await call('GET', 'trash')).body.find((t) => t.label.includes('AMS 3P X'));
ok(!!trashed, 'the unit lies in the trash');

await unit('AMS 3H', 9);
r = await setModel('');
ok(r.status === 200 && !r.body.removed_units && (await units()).includes('AMS 3H'), 'an unknown model removes nothing');
r = await setModel('H3C');
ok(r.status === 200 && !r.body.removed_units, 'a fitting model removes nothing');
r = await setModel('H2S');
ok(r.status === 200 && (await units()) === 'AMS 2 Pro,AMS HT', `no large AMS on an H2S: ${await units()}`);
await S.stop();
