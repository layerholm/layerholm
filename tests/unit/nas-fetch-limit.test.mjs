// Unit test: fetching from the NAS aborts when the target delivers more than it reported (lib/backup/network-target.js fetchFile, audit round 9,
// A9b-06). Before, the restore checked the space only against the reported size – a faked target could
// report little and deliver a lot. Checked via the smbclient stand-in (tests/receipt-archive-smb.mjs, its test password) and a local folder.
// Run: node --test tests/unit/
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createNetworkTarget } from '../../layerholm/lib/backup/network-target.js';
import { tempDir } from '../../tools/temp-run.mjs';

const TESTS = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const base = tempDir('lh-nas-fetch-');
const smbRoot = path.join(base, 'nas'), data = path.join(base, 'data');
fs.mkdirSync(path.join(smbRoot, 'nas', 'share'), { recursive: true });
fs.mkdirSync(data);
fs.writeFileSync(path.join(smbRoot, 'nas', 'share', 'layerholm-2026-12-01.tar'), Buffer.alloc(5000));
Object.assign(process.env, { SMBCLIENT: process.execPath, SMBCLIENT_SCRIPT: path.join(TESTS, 'receipt-archive-smb.mjs'), FAKE_SMB_ROOT: smbRoot });
const net = createNetworkTarget({ DATA_DIR: data });
/** Remove the temp folder. @returns {void} */
const cleanup = () => fs.rmSync(base, { recursive: true, force: true });
test.after(cleanup);

for (const [kind, target] of [['NAS (smbclient)', '//nas/share'], ['local folder', path.join(smbRoot, 'nas', 'share')]]) {
  test(`A9b-06: ${kind} delivers more than reported → abort`, async () => {
    const file = path.join(data, `.nas-${kind.length}.tar`);
    await assert.rejects(net.fetchFile({ target: target, user: 'test', domain: '', pass: 'nas-test' }, [], 'layerholm-2026-12-01.tar', file, 100),
      (e) => e.code === 'EFBIG');
  });
  test(`${kind}: matching size is fetched`, async () => {
    const file = path.join(data, `.ok-${kind.length}.tar`);
    await net.fetchFile({ target: target, user: 'test', domain: '', pass: 'nas-test' }, [], 'layerholm-2026-12-01.tar', file, 5000);
    assert.equal(fs.statSync(file).size, 5000);
  });
}
