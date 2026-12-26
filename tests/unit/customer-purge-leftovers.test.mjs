// A deleted customer has to disappear from the customer lists on the share, also when the connection breaks while a list is replaced:
// the deletion stays pending until neither the list nor a temporary file holds the customer any more.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { tempDir } from '../helpers.mjs';
import { createNetworkTarget } from '../../layerholm/lib/backup/network-target.js';
import { asideName, partName, isAside } from '../../layerholm/lib/backup/network-target-smb.js';
import { createCustomersStates } from '../../layerholm/lib/billing/receipt-archive-customers.js';
import { CUSTOMERS_FILE, CUSTOMERS_FOLDER } from '../../layerholm/lib/util/user-file-names.js';

const root = tempDir('lh-purge-');
Object.assign(process.env, { SMBCLIENT: process.execPath, FAKE_SMB_ROOT: root,
  SMBCLIENT_SCRIPT: path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'receipt-archive-smb.mjs') });
const access = { target: '//nas/archive', user: 'workshop', pass: 'nas-test', domain: '' };
const LIST = 'Kundennr.;Name\r\nK-1;Anna Muster\r\nK-2;Ben Beispiel\r\n';

/** Snapshot folder on the share with the given files, and the housekeeping with customer K-1 still to be removed. */
function world(files) {
  fs.rmSync(path.join(root, 'nas'), { recursive: true, force: true });
  const dir = path.join(root, 'nas', 'archive', CUSTOMERS_FOLDER, '2026-01-02_03-04-05');
  fs.mkdirSync(dir, { recursive: true });
  for (const [name, content] of Object.entries(files)) fs.writeFileSync(path.join(dir, name), content);
  const settings = { receipt_archive_targets: [access.target], receipt_archive_delete: ['K-1'] };
  const net = createNetworkTarget({ DATA_DIR: tempDir('lh-purge-data-') });
  const cfg = { ...access, customers: { keep: 5 } };
  /** Store a setting. */
  const setKey = (key, value) => { settings[key] = value; };
  /** Not needed here. */
  const nothing = () => {};
  /** The archive target. */
  const target = () => access;
  /** Settings, the archive target and no second place outside the house. */
  const inputs = { getSettings: () => settings, cfg: () => cfg, access: target, needAccess: target, offsite: { access: () => ({ target: '' }) } };
  const states = createCustomersStates({ ...inputs, db: null, net, setKey, invoiceMod: {}, setStatus: nothing, sendAlert: nothing, serial: nothing });
  /** Names and contents of everything in the snapshot. @returns {Record<string, string>} */
  const all = () => Object.fromEntries(fs.readdirSync(dir).map((n) => [n, fs.readFileSync(path.join(dir, n), 'utf8')]));
  return { states, all };
}
/** Nothing in the folder names the deleted customer, the list is there with the other one. */
function clean(all) {
  assert.deepEqual(Object.keys(all), [CUSTOMERS_FILE]);
  assert.ok(!all[CUSTOMERS_FILE].includes('Anna Muster'));
  assert.ok(all[CUSTOMERS_FILE].includes('Ben Beispiel'));
}

test('the old list cannot be deleted: the deletion stays pending and the next run finishes it', async () => {
  const { states, all } = world({ [CUSTOMERS_FILE]: LIST });
  process.env.FAKE_SMB_FAIL_DEL = CUSTOMERS_FILE;
  try { await states.housekeeping(); } finally { delete process.env.FAKE_SMB_FAIL_DEL; }
  assert.deepEqual(states.pendingPurges(), ['K-1']);
  await states.housekeeping();
  assert.deepEqual(states.pendingPurges(), []);
  clean(all());
});

test('only the set aside list is left: it comes back without the deleted customer', async () => {
  const { states, all } = world({ [asideName(CUSTOMERS_FILE)]: LIST, [partName(CUSTOMERS_FILE)]: 'half' });
  await states.housekeeping();
  assert.deepEqual(states.pendingPurges(), []);
  clean(all());
});

test('a list set aside is told apart from an upload', () => {
  assert.ok(isAside(asideName('a.csv'), 'a.csv'));
  assert.ok(!isAside(partName('a.csv'), 'a.csv'));
  assert.ok(!isAside('.a.csv.01d0000000000000000000000000000000000.part'.slice(0, partName('a.csv').length - 5) + '.part', 'a.csv'));
});
