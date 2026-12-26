// Purchase receipts without a transaction function of the app (the default with a savepoint): a save that fails half way leaves nothing
// behind, also inside an outer transaction, which stays usable. The running app passes its own transaction (lib/core/extra-modules.js).
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { startServer, client, ok } from './helpers.mjs';
import { createPurchaseReceipt } from '../layerholm/lib/billing/purchase-receipt.js';
import { nameKeyRegister } from '../layerholm/lib/util/name-key.js';
import { HttpError } from '../layerholm/lib/http/http-error.js';

const s = await startServer({ keepData: true });
const call = client(s.H);
await call('POST', 'auth/setup', { name: 'chef', password: 'receipt-transaction-password' });
const [one, two] = [(await call('POST', 'ams_units', { name: 'A', slots: 4 })).body.id, (await call('POST', 'ams_units', { name: 'B', slots: 4 })).body.id];
await s.stop();
const db = new DatabaseSync(path.join(s.data, 'layerholm.db'));
nameKeyRegister(db); // like the server's own connection
let body = {}, answer = null;
/** The module without a transaction of its own; date and switches are fixed. */
const receipts = createPurchaseReceipt({ db, DATA_DIR: s.data, HttpError, today: () => '2026-12-20', featOn: () => true,
  /** Keeps the answer. */
  send: (res, status) => { answer = status; }, readBody: async () => body });
/** POST purchase-receipts/receipt as admin; the status of the error or of the answer. @param {object} form @returns {Promise<number>} */
async function save(form) {
  body = form; answer = null;
  try {
    await receipts.handle(/** @type {any} */ ({ method: 'POST', me: { role: 'admin' } }), /** @type {any} */ ({}), ['purchase-receipts', 'receipt'], new URL('http://app/'));
  } catch (e) { return e.status || 500; } // the status of the refusal is what the test asks for
  return answer;
}
/** Stored receipts. @returns {number} */
const docs = () => db.prepare('SELECT COUNT(*) AS n FROM purchase_receipt_docs').get().n;
/** Device entry of the form. @param {number} id @returns {object} */
const ams = (id) => ({ kind: 'ams', id });
const broken = { shop: 'Laden', devices: [ams(two)] };

ok(await save({ shop: 'Laden', purchase_date: '2026-12-01', total: '10,50', devices: [ams(one)] }) === 201 && docs() === 1, 'a receipt is saved');
ok(await save({ shop: 'Laden', devices: [ams(two), ams(999999)] }) === 404 && docs() === 1, 'unknown device: refused');
const three = Number(db.prepare("INSERT INTO ams_units (name, slots) VALUES ('C', 4)").run().lastInsertRowid);
// the database refuses the device of `broken`: the receipt itself is already written then
db.exec(`CREATE TRIGGER stop_device BEFORE INSERT ON purchase_receipt_devices WHEN NEW.ref_id = ${two} BEGIN SELECT RAISE(ABORT, 'stopped'); END`);
ok(await save(broken) === 500 && docs() === 1, 'failure half way: no half receipt stays');
db.exec('BEGIN');
ok(await save({ shop: 'Zweiter', devices: [ams(three)] }) === 201, 'inside an outer transaction a save works');
ok(await save(broken) === 500 && docs() === 2, 'inside an outer transaction only the failed save is taken back');
db.exec('COMMIT');
ok(docs() === 2, 'the outer transaction commits what succeeded');
db.close();
