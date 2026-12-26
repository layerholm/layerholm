// Point M, recovery code: shown once when switching on, opens packages like the password (also on a fresh installation),
// sets a new password, is replaced for new packages when renewed. Controls: wrong code, old code, code never in status/settings/package,
// skipping in the wizard (no password) = "open" and the nightly backup runs anyway. Call: node tests/backup-code-test.mjs
import { MAGIC } from '../layerholm/lib/auth/encryption.js';
import fs from 'node:fs';
import path from 'node:path';
import { ok, startServer, client } from './helpers.mjs';
import { backupTestEnvironment } from './backup-stub.mjs';

const { s, call, PW, makeBackup: create, backups, raw, customers, newestFile: newest, restore } = await backupTestEnvironment();
const SAFE = 'Password for the backup 1', NEW = 'New password after the code 2';
/** Trigger a new package and keep it under its own name (same day = same name, otherwise it overwrites the previous one). @param {number} nr @returns {Promise<string>} */
const record = async (nr) => {
  const copy = `layerholm-2020-01-0${nr}.tar`;
  fs.copyFileSync(path.join(backups, await newest()), path.join(backups, copy));
  return copy;
};
/** Log in again after restoring. @returns {Promise<void>} */
const newLogin = async () => { await call('POST', 'auth/login', { name: 'chef', password: PW }); };
const CODE = /^([A-HJ-NP-Z2-9]{4}-){6}[A-HJ-NP-Z2-9]{2}$/;
let s2 = null;

try {
  await create();

  // --- Skipping in the wizard: no call, state open, warning, the night runs anyway unencrypted
  const o = (await call('GET', 'backup-plan')).body;
  const clear = await newest();
  const v = o.encryption;
  ok(v.state === 'open' && v.has_code === false && o.warnings.some((w) => /unverschlüsselt/.test(w)), 'skipping: state "open" with warning, no code');
  ok(!raw(clear).subarray(0, MAGIC.length).equals(MAGIC), 'skipping: backup runs, package unencrypted');
  ok((await call('POST', 'backup-plan/encryption-code-new', { password: SAFE })).status === 409, 'creating a code without encryption switched on rejected');

  // --- switching on: the code comes once in the answer
  const inside = await call('POST', 'backup-plan/encryption-setup', { password: SAFE, confirmed: true });
  const code1 = inside.body.code;
  ok(inside.body.state === 'active' && CODE.test(code1) && inside.body.has_code === true, `switching on delivers a code once (${String(code1).slice(0, 4)}-…)`);
  const visible = JSON.stringify([(await call('GET', 'backup-plan/encryption')).body, (await call('GET', 'backup-plan')).body, (await call('GET', 'settings')).body]);
  ok(!visible.includes(code1) && !visible.includes(code1.replace(/-/g, '')), 'the code is neither in status nor in settings');
  ok(!fs.readFileSync(path.join(s.data, 'layerholm.db')).includes(code1.replace(/-/g, '')), 'the code is not in the database');
  ok((await call('POST', 'backup-plan/encryption-check', { password: code1 })).body.ok === true, 'check: the code is valid like the password');
  ok((await call('POST', 'backup-plan/encryption-check', { password: 'ABCD-EFGH-JKLM-NPQR-STUV-WXYZ-23' })).status === 400, 'check: wrong code rejected');

  // --- open a package with the code (restore), controls
  await call('POST', 'customers', { name: 'Kunde Beta' });
  const p1 = await record(1);
  ok(raw(p1).includes('wrappedCode'), 'package head carries the code wrapping (opens also without a database)');
  ok(!raw(p1).includes(code1.replace(/-/g, '')), 'the code is not in the package');
  await call('POST', 'customers', { name: 'Kunde Gamma' });
  const wrong = await restore(p1, 'ABCD-EFGH-JKLM-NPQR-STUV-WXYZ-23');
  ok(wrong.status === 400 && /passt nicht/.test(wrong.body.error) && await customers() === 'Kunde Alpha|Kunde Beta|Kunde Gamma', 'wrong code: message, nothing changed');
  const withCode = await restore(p1, code1.toLowerCase().replace(/-/g, ' '));
  await newLogin();
  ok(withCode.status === 200 && await customers() === 'Kunde Alpha|Kunde Beta', `restoring with the code (lower case, without dashes) (${withCode.body.error || ''})`);

  // --- move to a fresh installation with the code alone
  const ex = await call('GET', 'migration/export');
  s2 = await startServer();
  /** Headers of the move upload. @param {string} pw @returns {Record<string, string>} */
  const head = (pw) => ({ origin: s2.H, 'content-type': 'application/octet-stream', 'x-package-password': encodeURIComponent(pw) });
  /** Upload the move package. @param {string} pw @returns {Promise<Response>} */
  const imp = (pw) => fetch(`${s2.B}migration/import`, { method: 'POST', headers: head(pw), body: ex.buf });
  ok((await imp('ABCD-EFGH-JKLM-NPQR-STUV-WXYZ-23')).status === 400, 'move: wrong code rejected');
  const iOk = await imp(code1);
  ok(iOk.status === 200, `move to a fresh installation with the code alone (${iOk.status})`);
  const c2 = client(s2.H);
  await c2('POST', 'auth/login', { name: 'chef', password: PW });
  const names = (await c2('GET', 'customers')).body.map((k) => k.name).sort().join('|');
  ok(names === 'Kunde Alpha|Kunde Beta', 'move with code: data there');
  await s2.stop(); s2 = null;

  // --- password forgotten: new password via code, new code, old code only for old packages
  /** Set the password via the code. @param {Record<string, any>} b @returns {Promise<any>} */
  const set = (b) => call('POST', 'backup-plan/encryption-code-set', b);
  ok((await set({ code: 'ABCD-EFGH-JKLM-NPQR-STUV-WXYZ-23', new_password: NEW, confirmed: true })).status === 400, 'password via code: wrong code rejected');
  ok((await set({ code: code1, new_password: 'short', confirmed: true })).status === 400, 'password via code: too short password rejected');
  ok((await set({ code: code1, new_password: NEW })).status === 400, 'password via code: without confirmation rejected');
  const r = await set({ code: code1, new_password: NEW, confirmed: true });
  const code2 = r.body.code;
  ok(r.status === 200 && CODE.test(code2) && code2 !== code1, 'password set via code, new code created');
  const p2 = await record(2);
  ok((await restore(p2, SAFE)).status === 400, 'new package: old password no longer works');
  ok((await restore(p2, code1)).status === 400, 'new package: old code no longer works');
  ok((await restore(p2, NEW)).status === 200, 'new package: new password works');
  await newLogin();
  ok((await restore(p2, code2)).status === 200, 'new package: new code works');
  await newLogin();
  ok((await restore(p1, code1)).status === 200, 'old package: old code still works');
  await newLogin();
  ok((await restore(p1, SAFE)).status === 200, 'old package: old password still works');
  await newLogin();

  // --- renew the code: needs the password
  ok((await call('POST', 'backup-plan/encryption-code-new', { password: 'wrong wrong wrong' })).status === 400, 'new code: wrong password rejected');
  const n = await call('POST', 'backup-plan/encryption-code-new', { password: NEW });
  const code3 = n.body.code;
  ok(n.status === 200 && CODE.test(code3) && code3 !== code2, 'new code created with the password');
  const p3 = await record(3);
  ok((await restore(p3, code2)).status === 400 && (await restore(p3, code3)).status === 200, 'code renewed: the old code does not open new packages, the new one does');
  await newLogin();
  ok((await restore(p2, code2)).status === 200, 'code renewed: the old code still opens older packages');
} finally { if (s2) await s2.stop(); await s.stop(); }
