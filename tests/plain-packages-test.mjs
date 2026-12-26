// Unencrypted packages after switching encryption on (release test E1/F3): Settings › Backup counts them (number, size, oldest date) and deletes them on a click.
//   Deleted: only plain Layerholm packages directly in the folder backups (name AND head fit). Kept: encrypted packages, files that only look like a package by
//   name, a "before update" copy with a rollback marker, everything in subfolders. Only admins; without confirmation nothing happens; a log entry follows.
//   Also the E3 way: back up now after switching encryption off must not replace the encrypted package of today.
// Run: node tests/plain-packages-test.mjs
import fs from 'node:fs';
import path from 'node:path';
import { ok } from './helpers.mjs';
import { backupTestEnvironment } from './backup-stub.mjs';
import { MAGIC } from '../layerholm/lib/auth/encryption.js';
import { OLD_MARK } from './legacy/german-data.mjs';
import { OLD_BEFORE_PREFIX } from './legacy/german-data-slice2.mjs';

const { s, call, PW, backups, makeBackup: create, newestFile: newest, raw } = await backupTestEnvironment();
const SAFE = 'Password for the backup 1';
/** Does the file start with the encryption head? @param {string} name @returns {boolean} */
const encrypted = (name) => raw(name).subarray(0, MAGIC.length).equals(MAGIC);
/** Content of a package as text, to compare. @param {string} name @returns {string} */
function hash(name) { return raw(name).toString('base64'); }
/** Names in the backup folder that start with the package prefix. @returns {string[]} */
const packages = () => fs.readdirSync(backups).filter((n) => /^layerholm-\d{4}-\d{2}-\d{2}(-\d{4})?\.tar$/.test(n)).sort();

try {
  await create();
  const today = await newest(); // plain package of today (real tar)
  fs.copyFileSync(path.join(backups, today), path.join(backups, 'layerholm-2020-01-01.tar')); // old plain package, real head
  fs.writeFileSync(path.join(backups, 'layerholm-2020-02-02.tar'), 'not a package, only the name fits'); // name fits, head does not
  fs.writeFileSync(path.join(backups, `${OLD_BEFORE_PREFIX}2020-01-01-000000.db`), Buffer.concat([Buffer.from('SQLite format 3\0', 'latin1'), Buffer.alloc(200)]));
  const aged = new Date(Date.now() - 30 * 86400000);
  fs.utimesSync(path.join(backups, `${OLD_BEFORE_PREFIX}2020-01-01-000000.db`), aged, aged); // old state copy before a restore: goes
  fs.writeFileSync(path.join(backups, `${OLD_BEFORE_PREFIX}2026-12-20-101010.db`), Buffer.concat([Buffer.from('SQLite format 3\0', 'latin1'),
    Buffer.alloc(200)])); // young (today): stays
  fs.writeFileSync(path.join(backups, `${OLD_BEFORE_PREFIX}update-1.2.3.db`), Buffer.concat([Buffer.from('SQLite format 3\0', 'latin1'), Buffer.alloc(200)]));
  fs.writeFileSync(path.join(backups, `${OLD_BEFORE_PREFIX}update-1.2.3.db${OLD_MARK.names}`), '{}'); // rollback marker of an earlier version: the copy stays
  fs.writeFileSync(path.join(backups, 'before-update-1.2.4.db'), Buffer.concat([Buffer.from('SQLite format 3\0', 'latin1'), Buffer.alloc(200)]));
  fs.writeFileSync(path.join(backups, 'before-update-1.2.4.db.names'), '{}'); // rollback marker: the copy stays
  fs.mkdirSync(path.join(backups, 'receipt-archive'));
  fs.copyFileSync(path.join(backups, today), path.join(backups, 'receipt-archive', 'layerholm-2020-05-05.tar')); // subfolder: never touched

  const off = await call('POST', 'backup-plan/plain-packages', { confirmed: true });
  ok(off.status === 409 && /nicht eingeschaltet/.test(off.body.error), `encryption off: nothing is deleted (${off.status})`);
  ok(!('plain_packages' in (await call('GET', 'backup-plan')).body), 'encryption off: the overview carries no numbers');
  ok(fs.existsSync(path.join(backups, 'layerholm-2020-01-01.tar')), 'encryption off: the old plain package is still there');

  ok((await call('POST', 'backup-plan/encryption-setup', { password: SAFE, confirmed: true })).body.state === 'active', 'encryption on');
  await call('POST', 'backups', {}); // first encrypted package of today; the plain one of today goes aside or is replaced by the plain earlier one
  const info = (await call('GET', 'backup-plan')).body.plain_packages;
  ok(info.count === 3 && info.kept === 4 && info.kinds.before === 1 && info.kinds.night + info.kinds.earlier === 2 && info.kinds.media === 0
    && info.bytes > 200 && /^\d{4}-/.test(info.oldest),
    `overview: 3 plain packages (old copy, today as earlier, old state copy), 4 kept (two rollback copies, young state copy, the only media package) (${JSON.stringify(info)})`);
  const early = fs.readdirSync(backups).find((n) => /^layerholm-\d{4}-\d{2}-\d{2}-\d{4}\.tar$/.test(n));
  ok(early && !encrypted(early) && packages().some((n) => encrypted(n)), 'setup put the plain package of today aside and wrote an encrypted one');

  await call('POST', 'users', { name: 'maker', password: PW, role: 'workshop' });
  await call('POST', 'auth/login', { name: 'maker', password: PW }, 'w');
  ok((await call('POST', 'backup-plan/plain-packages', { confirmed: true }, 'w')).status === 403, 'workshop role: 403');
  ok((await call('GET', 'backup-plan/plain-packages', undefined, 'w')).status === 403, 'workshop role: numbers 403');
  ok((await call('POST', 'backup-plan/plain-packages', {})).status === 400, 'admin without confirmation: 400, nothing deleted');
  ok(fs.existsSync(path.join(backups, 'layerholm-2020-01-01.tar')), 'still there after the refused calls');

  const done = await call('POST', 'backup-plan/plain-packages', { confirmed: true });
  ok(done.status === 200 && done.body.deleted === 3 && done.body.freed > 400 && done.body.count === 0 && done.body.kept === 4, `delete: 3 gone (${JSON.stringify(done.body)})`);
  const left = fs.readdirSync(backups);
  ok(!left.includes('layerholm-2020-01-01.tar') && !left.includes(early) && !left.includes(`${OLD_BEFORE_PREFIX}2020-01-01-000000.db`), 'plain packages are gone');
  ok(left.includes(`${OLD_BEFORE_PREFIX}2026-12-20-101010.db`), 'young state copy (under 7 days) stays: it is the way back from the last restore');
  ok(left.includes('layerholm-2020-02-02.tar'), 'name-only look-alike stays (the head is checked, not just the name)');
  const subfolder = fs.existsSync(path.join(backups, 'receipt-archive', 'layerholm-2020-05-05.tar'));
  ok(left.includes(`${OLD_BEFORE_PREFIX}update-1.2.3.db`) && left.includes('before-update-1.2.4.db') && left.some((n) => /^layerholm-media-/.test(n)) && subfolder,
    'rollback copy, the only media package and the subfolder stay');
  const enc = packages().filter((n) => encrypted(n));
  ok(enc.length >= 1, `the encrypted package stays (${enc.join(', ')})`);
  const restoreEnc = await call('POST', `backups/${encodeURIComponent(enc[0])}/restore`, { password: SAFE });
  ok(restoreEnc.status === 200, `the encrypted package still restores (${restoreEnc.status})`);
  await call('POST', 'auth/login', { name: 'chef', password: PW });
  const log = (await call('GET', 'log')).body;
  ok(JSON.stringify(log).includes('Unverschlüsselte Pakete gelöscht: 3'), 'log entry names the count');
  const again = await call('POST', 'backup-plan/plain-packages', { confirmed: true });
  ok(again.status === 200 && again.body.deleted === 0, 'second click deletes nothing');

  // no encrypted package at all: nothing may be deleted, so a click can never leave an installation without a backup
  for (const n of packages().filter((x) => encrypted(x))) fs.rmSync(path.join(backups, n));
  fs.copyFileSync(path.join(backups, 'layerholm-2020-02-02.tar'), path.join(backups, 'x.tmp'));
  const lone = await call('POST', 'backup-plan/plain-packages', { confirmed: true });
  ok(lone.status === 409 && /verschlüsseltes Paket/.test(lone.body.error), `no encrypted package: refused (${lone.status})`);

  // E3: encrypted package of today, encryption off, back up now: the encrypted one is put aside, not replaced
  await call('POST', 'backups', {}); // new encrypted package of today
  const encToday = packages().filter((n) => encrypted(n));
  ok(encToday.length >= 1, 'encrypted package of today is there again');
  const todayFile = encToday.find((n) => /^layerholm-\d{4}-\d{2}-\d{2}\.tar$/.test(n));
  const before = hash(todayFile);
  fs.writeFileSync(path.join(backups, todayFile.replace('.tar', '-0101.tar')), 'plain earlier package of today'); // a plain earlier one: the old code kept only this
  ok((await call('POST', 'backup-plan/encryption-off', { password: SAFE, confirmed: true })).status === 200, 'encryption off');
  await call('POST', 'backups', {});
  const after = packages();
  ok(encrypted(todayFile) === false && after.some((n) => n !== todayFile && encrypted(n) && hash(n) === before),
    `E3: the encrypted package of today is put aside, intact (${after.join(', ')})`);
  // opposite direction: plain package of today, encryption on, back up now: the plain one goes aside, the encrypted one is new
  for (const n of packages().filter((x) => /-\d{4}\.tar$/.test(x) && !encrypted(x))) fs.rmSync(path.join(backups, n)); // no plain earlier one left
  const plainToday = hash(todayFile);
  ok((await call('POST', 'backup-plan/encryption-setup', { password: SAFE, confirmed: true })).body.state === 'active', 'encryption on again');
  await call('POST', 'backups', {});
  const kept = packages().some((n) => n !== todayFile && !encrypted(n) && hash(n) === plainToday);
  ok(encrypted(todayFile) && kept, 'opposite direction: the plain package of today is kept as an earlier one');
} finally { await s.stop(); }
