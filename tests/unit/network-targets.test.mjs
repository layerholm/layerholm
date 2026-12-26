// Copy targets: local folder, read-only target and Windows share

import test from 'node:test';
import fs from 'node:fs';
import path from 'node:path';
import assert from 'node:assert/strict';
import { brokenAddress } from '../../layerholm/lib/util/util.js';
import { createNetworkTarget, sameDisk, targetFolderExists } from '../../layerholm/lib/backup/network-target.js';
import { tempDir } from '../../tools/temp-run.mjs';
import { shareLogin, releasesForgotten } from '../../layerholm/lib/backup/windows-share.js';

// ---------- network target erofs ----------
// Audit round 11, pass 3, bk3-C: if the target of the NAS copy or the receipt archive lies outside the write paths of the service (EROFS), the app shows an
// understandable hint without a path instead of the raw system message.

test('bk3-C: EROFS when writing to the target gives the hint about ReadWritePaths, without the path (negative check: another error stays unchanged)', async () => {
  const data = tempDir('lh-nz-');
  const target = tempDir('lh-target-');
  const network = createNetworkTarget({ DATA_DIR: data });
  const a = { target: target, user: '', password: '', domain: '' };
  const real = fs.writeFileSync;
  /** @type {any} */
  let thrown = Object.assign(new Error(`EROFS: read-only file system, open '${target}/secret.txt'`), { code: 'EROFS' });
  fs.writeFileSync = /** @type {any} */ (() => { throw thrown; });
  try {
    await assert.rejects(() => network.writeNew(/** @type {any} */ (a), [], 'x.txt', Buffer.from('x')), (e) => {
      assert.match(e.message, /schreibgeschützt/);
      assert.match(e.message, /ReadWritePaths/);
      assert.ok(!e.message.includes(target), 'no path in the message');
      return true;
    });
    thrown = Object.assign(new Error('Something else'), { code: 'EBUSY' }); // EIO has its own German text by now (failed writes)
    await assert.rejects(() => network.writeNew(/** @type {any} */ (a), [], 'x.txt', Buffer.from('x')), /Something else/);
  } finally { fs.writeFileSync = real; }
});

// ---------- network target folder ----------
// Unit tests: local target folder of the NAS copy (lib/backup/network-target.js) – if it is missing (NAS not mounted), nothing is written and
// nothing is created instead of silently copying to the own disk; subfolders in an existing target work; same disk detected.

test('missing target folder: error, nothing created; existing one: subfolder and file', async () => {
  const tmp = tempDir('nettarget-');
  const data = path.join(tmp, 'data'); fs.mkdirSync(data);
  const source = path.join(tmp, 'q.txt'); fs.writeFileSync(source, 'x');
  const net = createNetworkTarget({ DATA_DIR: data });
  const missing = { target: path.join(tmp, 'mnt', 'nas'), user: '', pass: '', domain: '' };
  await assert.rejects(() => net.put(missing, ['complete'], source, 'q.txt'), /nicht gefunden. Ist das NAS/);
  await assert.rejects(() => net.probe(missing), /nicht gefunden/);
  assert.ok(!fs.existsSync(path.join(tmp, 'mnt')), 'neither target nor parent folder created');
  fs.mkdirSync(missing.target, { recursive: true });
  await net.put(missing, ['complete'], source, 'q.txt');
  assert.ok(fs.existsSync(path.join(missing.target, 'complete', 'q.txt')), 'in the existing target: subfolder created, file there');
  assert.throws(() => targetFolderExists(source), /nicht gefunden/, 'a file is not a target folder');
  // share not visible: hint about credentials (the Windows service otherwise logs in anonymously); negative check: folder path without
  assert.throws(() => targetFolderExists('\\\\lh-does-not-exist.invalid\\backup'), /Benutzer und Passwort eintragen/);
  assert.throws(() => targetFolderExists(missing.target + '-gone'), (e) => /nicht gefunden/.test(e.message) && !/Benutzer und Passwort/.test(e.message));
  assert.equal(sameDisk(missing.target, data), true, 'temp folder and data are on the same disk');
});

// ---------- network target list ----------
// Listing a local backup folder (lib/backup/network-target.js, list): an entry that is gone by the time its size is asked for (a backup renaming its
// .tmp file, an import removing its work file, a dead link) is left out of the list instead of failing the whole list with 400. The server starts its
// backup while the first set-up calls arrive, so on a slower disk (Linux test container) the race showed up in tests/setup-code-test.mjs
// ("with the code the local backups are listed"). Counter-test: without the ENOENT handling the list rejects.

/**
 * Folder with two files and a sub folder.
 * @returns {string} folder
 */
function folder() {
  const dir = tempDir('lh-nl-');
  fs.writeFileSync(path.join(dir, 'layerholm-2026-12-16.tar'), 'abc');
  fs.writeFileSync(path.join(dir, 'layerholm-2026-12-16.tar.tmp'), 'partial');
  fs.mkdirSync(path.join(dir, 'complete'));
  return dir;
}

/**
 * Run fn while stat reports ENOENT for the given file name (as if it was renamed right after the directory was read).
 * @param {string} gone file name that vanishes
 * @param {() => Promise<void>} fn test body
 * @returns {Promise<void>}
 */
async function withVanishing(gone, fn) {
  const real = fs.promises.stat;
  fs.promises.stat = /** @type {typeof fs.promises.stat} */ (async (file, ...rest) => {
    if (path.basename(String(file)) === gone) throw Object.assign(new Error(`ENOENT: no such file or directory, stat '${file}'`), { code: 'ENOENT' });
    return /** @type {any} */ (real)(file, ...rest);
  });
  try { await fn(); } finally { fs.promises.stat = real; }
}

test('list: a file that vanishes between readdir and stat is left out, the others stay with their size', async () => {
  const dir = folder();
  const net = createNetworkTarget({ DATA_DIR: dir });
  await withVanishing('layerholm-2026-12-16.tar.tmp', async () => {
    const list = await net.list({ target: dir, user: '', domain: '', pass: '' });
    assert.ok(list);
    assert.deepEqual(list.map((e) => e.name).sort(), ['complete', 'layerholm-2026-12-16.tar']);
    assert.equal(list.find((e) => e.name === 'layerholm-2026-12-16.tar')?.size, 3);
    assert.equal(list.find((e) => e.name === 'complete')?.dir, true);
  });
});

test('list: another error of stat still fails (only a vanished file is tolerated)', async () => {
  const dir = folder();
  const net = createNetworkTarget({ DATA_DIR: dir });
  const real = fs.promises.stat;
  fs.promises.stat = /** @type {typeof fs.promises.stat} */ (async () => { throw Object.assign(new Error('EACCES'), { code: 'EACCES' }); });
  try { await assert.rejects(net.list({ target: dir, user: '', domain: '', pass: '' }), /EACCES/); } finally { fs.promises.stat = real; }
});

test('list: a missing folder is still null', async () => {
  const dir = folder();
  const net = createNetworkTarget({ DATA_DIR: dir });
  assert.equal(await net.list({ target: path.join(dir, 'nope'), user: '', domain: '', pass: '' }), null);
});

// ---------- windows share ----------
// Windows share with credentials (audit round 8, BT8-04): on Windows the app logs in with user/password before accessing \\server\share;
// the password goes only through standard input (not onto the command line). On other platforms,
// without a user or with a folder path nothing happens. Real Windows login: check in the Windows VM.

/**
 * Call stand-in: remembers the inputs and answers with a fixed Windows code.
 * @param {number} code Return value of WNetAddConnection2
 * @returns {{ callLog: any[], run: (input: string) => string }}
 */
function stub(code) {
  const callLog = [];
  /** Remember the input, return the code like PowerShell with a line ending. @type {(input: string) => string} */
  const run = (input) => { callLog.push(JSON.parse(input)); return `${code}\r\n`; };
  return { callLog, run };
}

const TARGET = { target: '\\\\nas\\backup\\layerholm', user: 'backupuser', pass: 'secret', domain: 'HOME' };

test('Windows: log in once per share, domain before the user, password in the input', () => {
  releasesForgotten();
  const a = stub(0);
  shareLogin(TARGET, { platform: 'win32', run: a.run });
  shareLogin({ ...TARGET, target: '\\\\nas\\backup\\other-folder' }, { platform: 'win32', run: a.run });
  assert.deepEqual(a.callLog, [{ remote: '\\\\nas\\backup', user: 'HOME\\backupuser', pass: 'secret' }]);
});

test('rejected login: understandable message, not remembered as logged in', () => {
  releasesForgotten();
  const wrong = stub(1326);
  assert.throws(() => shareLogin(TARGET, { platform: 'win32', run: wrong.run }), /Benutzer oder Passwort stimmt nicht/);
  assert.throws(() => shareLogin(TARGET, { platform: 'win32', run: wrong.run }), /fehlgeschlagen/);
  assert.equal(wrong.callLog.length, 2, 'after an error it is tried again on the next access');
  assert.throws(() => shareLogin(TARGET, { platform: 'win32', run: stub(4242).run }), /Windows-Fehler 4242/);
});

test('new password: log in again instead of trusting the old connection (negative check: key without password)', () => {
  releasesForgotten();
  const a = stub(0);
  shareLogin(TARGET, { platform: 'win32', run: a.run });
  shareLogin(TARGET, { platform: 'win32', run: a.run });
  shareLogin({ ...TARGET, pass: 'new-on-nas' }, { platform: 'win32', run: a.run });
  assert.deepEqual(a.callLog.map((x) => x.pass), ['secret', 'new-on-nas'], 'same password once, new password anew');
  // negative check: the old key (share|user) would never have sent the new password
  /** Key as before 02.12. (without password). @param {typeof TARGET} z @returns {string} */
  const ageKey = (z) => `${z.target.toLowerCase()}|${z.user.toLowerCase()}`;
  assert.equal(ageKey(TARGET), ageKey({ ...TARGET, pass: 'new-on-nas' }));
});

// source guard: C# code that calls mpr.dll inside PowerShell; it cannot run without a real share. That the message reaches the user is run below
test('Error 1219 (old connection with other credentials): script disconnects exactly this share and tries once more', async () => {
  const fs = await import('node:fs');
  const src = fs.readFileSync(new URL('../../layerholm/lib/backup/windows-share.js', import.meta.url), 'utf8');
  assert.match(src, /if \(r != 1219\) return r;\s*WNetCancelConnection2\(remote, 0, true\);\s*return WNetAddConnection2\(/);
  releasesForgotten();
  assert.throws(() => shareLogin(TARGET, { platform: 'win32', run: stub(1219).run }), /Windows neu starten/);
});

test('nothing to do: Linux, without a user, folder instead of share', () => {
  releasesForgotten();
  const a = stub(0);
  shareLogin(TARGET, { platform: 'linux', run: a.run });
  shareLogin({ ...TARGET, user: '' }, { platform: 'win32', run: a.run });
  shareLogin({ ...TARGET, target: 'D:\\Backup' }, { platform: 'win32', run: a.run });
  assert.equal(a.callLog.length, 0);
});

test('the password never appears in the arguments of PowerShell, it goes in through standard input', async (t) => {
  const childProcess = (await import('node:child_process')).default;
  const { syncBuiltinESMExports } = await import('node:module');
  const calls = [];
  // stand-in for PowerShell: the real run of shareLogin is used, only the process is not started
  t.mock.method(childProcess, 'execFileSync', (file, args, options) => { calls.push({ file, args, options }); return '0'; });
  syncBuiltinESMExports();
  t.after(() => { t.mock.restoreAll(); syncBuiltinESMExports(); });
  releasesForgotten();
  shareLogin({ ...TARGET, pass: 'very-secret-pass-77' }, { platform: 'win32' });
  assert.equal(calls.length, 1);
  const { args, options } = calls[0];
  const decoded = Buffer.from(args[args.indexOf('-EncodedCommand') + 1], 'base64').toString('utf16le');
  assert.ok(![...args, decoded].some((x) => x.includes('very-secret-pass-77')), args.join(' '));
  assert.equal(JSON.parse(options.input).pass, 'very-secret-pass-77');
  releasesForgotten();
});

test('digits and dots without a valid IPv4 address are a typo, names and addresses are not', () => {
  for (const host of ['999.999.1.1', '192.168.1', '1.2.3.4.5']) assert.equal(brokenAddress(host), true, host);
  for (const host of ['192.168.1.50', 'octopi.local', 'printer-2', '']) assert.equal(brokenAddress(host), false, host);
  for (const typed of ['http://192.168.1.999:80/x', 'rtsp://cam:pw@192.168.l.50/live', '\\\\192.168.1.999\\backup', '192.168.1. 50', 'mail. example.de']) {
    assert.equal(brokenAddress(typed), true, typed);
  }
  for (const typed of ['fritz.box', 'mail.example.de', 'switch.xy', 'http://ha.local:8123/api', '\\\\nas\\backup', '/mnt/backup', 'C:\\My Folder', 'fe80::1', '[fd00::2]:80']) {
    assert.equal(brokenAddress(typed), false, typed);
  }
  assert.equal(brokenAddress('192.168.1.999', '192.168.1.999'), false, 'stored value');
});
