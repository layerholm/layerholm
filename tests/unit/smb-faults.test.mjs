// A share that fails: the reason is named in German, a replaced file is never lost, umlauts arrive whole. smbclient is the stand-in
// tests/receipt-archive-smb.mjs, the folder behind it is the share.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { tempDir } from '../helpers.mjs';
import { createNetworkTarget } from '../../layerholm/lib/backup/network-target.js';
import { createSmbClient } from '../../layerholm/lib/backup/network-target-smb.js';

const TESTS = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const root = tempDir('lh-smb-faults-');
const share = path.join(root, 'nas', 'backup');
fs.mkdirSync(share, { recursive: true });
Object.assign(process.env, { SMBCLIENT: process.execPath, SMBCLIENT_SCRIPT: path.join(TESTS, 'receipt-archive-smb.mjs'), FAKE_SMB_ROOT: root });
const data = tempDir('lh-smb-data-');
const net = createNetworkTarget({ DATA_DIR: data });
const access = { target: '//nas/backup', user: 'workshop', pass: 'nas-test', domain: '' };

/** Run with a fault switched on in the stand-in. */
async function withFault(name, value, run) {
  process.env[name] = value;
  try { return await run(); } finally { delete process.env[name]; }
}

test('wrong login, missing share and locked account are named, no password file stays', async () => {
  await assert.rejects(net.probe({ ...access, pass: 'wrong' }), { message: 'Anmeldung abgelehnt: Benutzer/Passwort prüfen' });
  await assert.rejects(net.probe({ ...access, target: '//nas/weg' }), { message: 'Freigabe nicht gefunden: Name prüfen' });
  await assert.rejects(withFault('FAKE_SMB_STATUS', 'NT_STATUS_ACCOUNT_LOCKED_OUT', () => net.probe(access)), { message: 'Anmeldung abgelehnt: Das Konto ist gesperrt' });
  await assert.rejects(withFault('FAKE_SMB_STATUS', 'NT_STATUS_NETWORK_NAME_DELETED', () => net.probe(access)), /Die Freigabe ist verschwunden/);
  await assert.rejects(withFault('FAKE_SMB_STATUS', 'NT_STATUS_SOMETHING_NEW', () => net.probe(access)), { message: 'smbclient meldet NT_STATUS_SOMETHING_NEW' });
  assert.deepEqual(fs.readdirSync(data).filter((n) => n.startsWith('.smb-auth')), []);
});

test('full share: the reason is named and no half file stays', async () => {
  await assert.rejects(withFault('FAKE_SMB_FAIL_PUT', 'full.txt', () => net.writeNew(access, [], 'full.txt', Buffer.from('x'))), { message: 'Freigabe ist voll' });
  assert.deepEqual(fs.readdirSync(share), []);
});

test('a slow share: the time limit is named, not the command line', async () => {
  const { smb } = createSmbClient({ DATA_DIR: data });
  await assert.rejects(withFault('FAKE_SMB_DELAY_MS', '20000', () => smb(access, 'ls', 500)),
    { message: 'Server antwortet nicht rechtzeitig, die Übertragung wurde abgebrochen' });
});

test('umlauts in folder and file names arrive whole', async () => {
  await net.ensureDir(access, ['Kundendaten Büro']);
  await net.writeNew(access, ['Kundendaten Büro'], 'Aufträge (ö).csv', Buffer.from('Grüße'));
  assert.deepEqual((await net.list(access, ['Kundendaten Büro'])).map((e) => e.name), ['Aufträge (ö).csv']);
  assert.equal((await net.read(access, ['Kundendaten Büro'], 'Aufträge (ö).csv')).toString(), 'Grüße');
});

test('replace: when the last rename fails, the old content is still there', async () => {
  await net.writeNew(access, [], 'customers.csv', Buffer.from('old'));
  await assert.rejects(withFault('FAKE_SMB_FAIL_RENAME', 'customers.csv', () => net.replace(access, [], 'customers.csv', Buffer.from('new'))),
    { message: 'Die Verbindung zum Server ist abgebrochen' });
  assert.equal(fs.readFileSync(path.join(share, 'customers.csv'), 'utf8'), 'old');
  assert.deepEqual(fs.readdirSync(share).filter((n) => n.endsWith('.part')), []);
  await net.replace(access, [], 'customers.csv', Buffer.from('new'));
  assert.equal(fs.readFileSync(path.join(share, 'customers.csv'), 'utf8'), 'new');
  assert.deepEqual(fs.readdirSync(share).filter((n) => n.endsWith('.part')), []);
});
