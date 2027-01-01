// Point M: encrypt backup packages – round trip back up → restore with a real server.
//   open/notice → switch on (password ≥ 10, confirmation) → package is encrypted and contains no plain text →
//   restore: without password / wrong password / damaged = clear message and nothing changed, right password = state restored →
//   switched off: new packages unencrypted, older encrypted ones stay readable with the password, old unencrypted ones without a password →
//   move: export encrypted, import into a fresh installation only with the password (even without the settings of the old one).
// Call: node tests/backup-encryption-test.mjs
import { MAGIC } from '../layerholm/lib/auth/encryption.js';
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { ok, startServer, client } from './helpers.mjs';
import { backupTestEnvironment } from './backup-stub.mjs';
import { BEFORE_SNAPSHOT_PLAIN, OLD_DEMO_FIELD } from './legacy/german-data.mjs';

const { s, call, PW, makeBackup: create, backups, raw, customers, newestFile: newest, restore } = await backupTestEnvironment();
const SAFE = 'Password for the backup 1', SAFE2 = 'Second backup password 2';
/** Does the package start with the "encrypted" marker? @param {Buffer} buf @returns {boolean} */
const encrypted = (buf) => buf.subarray(0, MAGIC.length).equals(MAGIC);
let s2 = null;

try {
  await create();

  // --- open: notice, nothing encrypted, never a night without a backup
  let o = (await call('GET', 'backup-plan')).body;
  ok(o.encryption.state === 'open' && o.warnings.some((w) => /unverschlüsselt/.test(w)), 'new installation: notice "packages unencrypted", state open');
  const plaintext = await newest();
  ok(!encrypted(raw(plaintext)), 'without a password the package stays unencrypted (backup runs anyway)');
  const old = 'layerholm-2020-01-01.tar';
  fs.copyFileSync(path.join(backups, plaintext), path.join(backups, old)); // "old" unencrypted package

  // --- switch on: rules
/** Switch on encryption. @param {Record<string, any>} b @returns {Promise<any>} */
  const inside = (b) => call('POST', 'backup-plan/encryption-setup', b);
  ok((await inside({ password: 'short', confirmed: true })).status === 400, 'password under 10 characters rejected');
  const withoutConfirm = await inside({ password: SAFE });
  ok(withoutConfirm.status === 400 && /Passwort und Wiederherstellungscode weg = Sicherung weg/.test(withoutConfirm.body.error),
    'without confirmation "password and code gone = backup gone" rejected');
  ok((await inside({ password: SAFE, confirmed: true })).body.state === 'active', 'switched on with password and confirmation');
  ok((await inside({ password: SAFE, confirmed: true })).status === 409, 'second switch-on rejected (use change password)');
  const setting = (await call('GET', 'settings')).body;
  ok(!('backup_encryption' in setting), 'key material does not go to the browser (settings)');
  await call('PUT', 'settings', { backup_encryption: { an: false } });
  ok((await call('GET', 'backup-plan/encryption')).body.state === 'active', 'encryption cannot be switched off via PUT settings');
  ok((await call('POST', 'backup-plan/encryption-check', { password: 'wrong wrong wrong' })).status === 400
    && (await call('POST', 'backup-plan/encryption-check', { password: SAFE })).body.ok === true, 'password check: wrong rejected, right ok');

  // --- package is encrypted
  await call('POST', 'customers', { name: 'Kunde Beta' });
  const enc = await newest();
  const buf = raw(enc);
  const noPlaintext = !buf.includes(Buffer.from('SQLite format 3')) && !buf.includes(Buffer.from('Kunde Beta'));
  ok(encrypted(buf) && noPlaintext, 'new package is encrypted, no plain text (neither database header nor customer name)');
  const list = (await call('GET', 'backups')).body;
  ok(list.find((b) => b.name === enc)?.encrypted === true && !list.find((b) => b.name === old)?.encrypted, 'list marks encrypted packages');
  const encCopy = 'layerholm-2020-02-02.tar';
  fs.copyFileSync(path.join(backups, enc), path.join(backups, encCopy));

  // --- round trip: customer Gamma after the backup, then restore
  await call('POST', 'customers', { name: 'Kunde Gamma' });
  ok(await customers() === 'Kunde Alpha|Kunde Beta|Kunde Gamma', 'initial state before restoring');
  const without = await restore(enc);
  ok(without.status === 400 && /verschlüsselt/.test(without.body.error) && /Passwort/.test(without.body.error), `without password: clear message (${without.body.error})`);
  ok(without.body.reason === 'password_needed', `p19a M1: the app asks for the password by the field reason (${without.body.reason})`);
  const wrong = await restore(enc, 'a wrong password');
  ok(wrong.status === 400 && /passt nicht/.test(wrong.body.error), `wrong password: clear message (${wrong.body.error})`);
  ok(await customers() === 'Kunde Alpha|Kunde Beta|Kunde Gamma', 'after the failed attempts nothing is changed');
  // damaged
  const broken = Buffer.from(buf); broken[broken.length - 40] ^= 0xff;
  fs.writeFileSync(path.join(backups, 'layerholm-2020-03-03.tar'), broken);
  const damaged = await restore('layerholm-2020-03-03.tar', SAFE);
  ok(damaged.status === 400 && /beschädigt|unvollständig/.test(damaged.body.error), `damaged package: clear message (${damaged.body.error})`);
  fs.writeFileSync(path.join(backups, 'layerholm-2020-04-04.tar'), buf.subarray(0, buf.length - 30));
  const short = await restore('layerholm-2020-04-04.tar', SAFE);
  ok(short.status === 400 && /beschädigt|unvollständig/.test(short.body.error), 'truncated package: clear message');
  ok(await customers() === 'Kunde Alpha|Kunde Beta|Kunde Gamma', 'after damaged packages nothing is changed');
  const good = await restore(enc, SAFE);
  ok(good.status === 200, `right password: restored (${good.body.error || ''})`);
  await call('POST', 'auth/login', { name: 'chef', password: PW }); // restoring logs everyone out
  ok(await customers() === 'Kunde Alpha|Kunde Beta', 'state from the encrypted package is back (Gamma gone)');
  ok((await call('GET', 'backup-plan/encryption')).body.state === 'active', 'encryption stays on after restoring');

  // --- a1b-5: the "Stand vorher" snapshot is encrypted and can be restored (only with a password)
  const beforeName = good.body.before;
  const beforeBuf = beforeName ? raw(beforeName) : Buffer.alloc(0);
  ok(beforeName && encrypted(beforeBuf) && !beforeBuf.includes(Buffer.from('SQLite format 3')) && !beforeBuf.includes(Buffer.from('Kunde Gamma')),
    'a1b-5: the snapshot is encrypted, no plain text');
  ok((await restore(beforeName)).status === 400, 'a1b-5: encrypted snapshot rejected without a password');
  const beforeBack = await restore(beforeName, SAFE);
  ok(beforeBack.status === 200, `a1b-5: encrypted snapshot restorable (${beforeBack.body.error || ''})`);
  await call('POST', 'auth/login', { name: 'chef', password: PW });
  ok(await customers() === 'Kunde Alpha|Kunde Beta|Kunde Gamma', 'a1b-5: snapshot (with Gamma) is back');
  await restore(enc, SAFE); await call('POST', 'auth/login', { name: 'chef', password: PW }); // back to the state of the following checks

  // --- a2bd2-1: plain-text package with encryption active (created before switching on or placed from outside)
  const listActive = (await call('GET', 'backups')).body;
  ok(listActive.find((b) => b.name === old)?.plaintext === true && !listActive.find((b) => b.name === enc)?.plaintext,
    'a2bd2-1: list marks plain-text packages while encryption is active');
  const plain1 = await restore(old);
  ok(plain1.status === 409 && /NICHT verschlüsselt/.test(plain1.body.error), `a2bd2-1: plain-text package rejected without confirmation (${plain1.body.error})`);
  ok(await customers() === 'Kunde Alpha|Kunde Beta', 'a2bd2-1: after the rejection nothing is changed');
  const plainDb = path.join(backups, BEFORE_SNAPSHOT_PLAIN); // plain-text "Stand vorher" snapshot (database only)
  fs.writeFileSync(plainDb, Buffer.concat([Buffer.from('SQLite format 3\0'), Buffer.alloc(100)]));
  ok((await restore(BEFORE_SNAPSHOT_PLAIN)).status === 409, 'a2bd2-1: a plain-text database (snapshot) needs the confirmation too');
  const plain2 = await call('POST', `backups/${encodeURIComponent(old)}/restore`, { plaintext_confirmed: 'yes' });
  ok(plain2.status === 409, 'a2bd2-1: only a real true confirms');
  const plain3 = await call('POST', `backups/${encodeURIComponent(old)}/restore`, { plaintext_confirmed: true });
  ok(plain3.status === 200, `a2bd2-1: restored with explicit confirmation (${plain3.body.error || ''})`);
  await call('POST', 'auth/login', { name: 'chef', password: PW });
  ok(await customers() === 'Kunde Alpha', 'a2bd2-1: plain-text state restored after confirmation');
  ok((await call('GET', 'backup-plan/encryption')).body.state === 'active', 'a2bd2-1: encryption stays on afterwards');
  await restore(enc, SAFE); await call('POST', 'auth/login', { name: 'chef', password: PW });
  fs.rmSync(plainDb, { force: true });

  // --- backup check
  const pr = (await call('POST', 'backups/check', {})).body;
  ok(pr.ok === true && /verschlüsselt/.test(pr.hint || ''), 'backup check without password: structure checked, notice');
  const pr2 = (await call('POST', 'backups/check', { password: SAFE })).body;
  ok(pr2.ok === true && !pr2.hint, 'backup check with password: fully checked');

  // --- move: encrypted export, import into a fresh installation
  await call('POST', 'customers', { name: 'Kunde Delta' });
  const ex = await call('GET', 'migration/export');
  const exBuf = ex.buf;
  ok(ex.status === 200 && encrypted(exBuf), 'move package is encrypted');
  s2 = await startServer();
/** Upload the move package into the fresh installation. @param {Record<string, string>} head additional headers @returns {Promise<Response>} */
  const imp = (head) => fetch(`${s2.B}migration/import`, { method: 'POST', headers: { origin: s2.H, 'content-type': 'application/octet-stream', ...head }, body: exBuf });
  const i1 = await imp({}); const j1 = await i1.json();
  ok(i1.status === 400 && /Passwort/.test(j1.error), `import without password: clear message (${j1.error})`);
  const i2 = await imp({ 'x-package-password': encodeURIComponent('wrong password!') }); const j2 = await i2.json();
  ok(i2.status === 400 && /passt nicht/.test(j2.error), 'import with wrong password: clear message');
  const i3 = await imp({ 'x-package-password': encodeURIComponent(SAFE) }); const j3 = await i3.json();
  ok(i3.status === 200 && j3.users === 1, `import with password into a fresh installation (${JSON.stringify(j3)})`);
  const c2 = client(s2.H);
  await c2('POST', 'auth/login', { name: 'chef', password: PW });
  ok((await c2('GET', 'customers')).body.map((k) => k.name).sort().join('|') === 'Kunde Alpha|Kunde Beta|Kunde Delta', 'move: data there');
  ok((await c2('GET', 'backup-plan/encryption')).body.state === 'active', 'move: encryption continues on the new installation (same password)');
  await s2.stop(); s2 = null;

  // --- switch off: new packages unencrypted; older ones stay readable
  ok((await call('POST', 'backup-plan/encryption-off', {})).status === 400, 'switching off without confirmation rejected');
  const out0 = await call('POST', 'backup-plan/encryption-off', { confirmed: true });
  ok(out0.status === 400 && /Passwort/.test(out0.body.error), 'a1b-4: switching off without a password rejected');
  ok((await call('POST', 'backup-plan/encryption-off', { confirmed: true, password: 'wrong password 12345' })).status === 400, 'a1b-4: wrong password rejected');
  ok((await call('GET', 'backup-plan/encryption')).body.state === 'active', 'a1b-4: stays active after a rejected switch-off');
  ok((await call('POST', 'backup-plan/encryption-off', { confirmed: true, password: SAFE })).body.state === 'off', 'switched off (with password)');
  const fresh = await newest();
  ok(!encrypted(raw(fresh)), 'after switching off the new package is unencrypted');
  const r1 = await restore(old); await call('POST', 'auth/login', { name: 'chef', password: PW });
  ok(r1.status === 200 && await customers() === 'Kunde Alpha', `old unencrypted package readable without a password (${r1.body.error || ''})`);
  const r2 = await restore(encCopy, SAFE); await call('POST', 'auth/login', { name: 'chef', password: PW });
  ok(r2.status === 200 && await customers() === 'Kunde Alpha|Kunde Beta', `older encrypted package stays readable with the password (${r2.body.error || ''})`);
  // change password
  await inside({ password: SAFE, confirmed: true });
  const ae = await call('POST', 'backup-plan/encryption-change', { old_password: 'not the old password', new_password: SAFE2, confirmed: true });
  ok(ae.status === 400 && /passt nicht/.test(ae.body.error), 'change password: the old password must match');
  ok((await call('POST', 'backup-plan/encryption-change', { old_password: SAFE, new_password: SAFE2, confirmed: true })).body.state === 'active', 'password changed');
  const new2 = await newest();
  ok(encrypted(raw(new2)) && (await restore(new2)).status === 400 && (await restore(new2, SAFE)).status === 400 && (await restore(new2, SAFE2)).status === 200,
    'new package readable only with the new password');

  // --- a2bd2-4: "reset everything" does not silently switch encryption off
  await call('POST', 'auth/login', { name: 'chef', password: PW });
  const resetBody = { password: PW, confirm: 'ZURÜCKSETZEN' };
  const demoState = (await call('GET', 'demo')).body;
  ok(demoState.encryption === true && !(OLD_DEMO_FIELD in demoState), 'a2bd2-4: status reports the switched-on encryption');
  const z1 = await call('POST', 'demo/reset', { ...resetBody, keep_settings: false });
  ok(z1.status === 409 && /Verschlüsselung/.test(z1.body.error), `a2bd2-4: without keeping the settings the confirmation is needed (${z1.body.error})`);
  ok((await call('GET', 'backup-plan/encryption')).body.state === 'active', 'a2bd2-4: after the rejection the encryption is still on');
  const factory = await call('POST', 'demo/reset', { ...resetBody, delete_accounts: true, confirm_accounts: 'KONTEN LÖSCHEN' });
  ok(factory.status === 409, 'a2bd2-4: the factory state needs the confirmation too');
  const z2 = await call('POST', 'demo/reset', resetBody); // keep settings (default): the encryption stays
  ok(z2.status === 200 && (await call('GET', 'backup-plan/encryption')).body.state === 'active', 'a2bd2-4: with "keep settings" the encryption stays on');
  ok(encrypted(raw(z2.body.backup)), 'a2bd2-4: the snapshot taken on reset is encrypted');
  const z3 = await call('POST', 'demo/reset', { ...resetBody, keep_settings: false, encryption_off: true });
  ok(z3.status === 200, `a2bd2-4: with explicit confirmation it works (${z3.body.error || ''})`);
} finally { if (s2) await s2.stop(); await s.stop(); }
