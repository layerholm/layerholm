// Creates the backups in tests/fixtures/old-state/ with the state BEFORE the removal of the switch (R25, predecessor commit).
// Run only once and checked in afterwards; tests/unit/sicherungen-old-state.test.mjs restores them with the current state.
// Run in a clone of the old state:  node tests/legacy/state-old-create.mjs <target folder>
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { backupTestEnvironment } from '../backup-stub.mjs';
import { haCopyWrite } from '../../layerholm/lib/backup/ha-backup.js';

const target = path.resolve(process.argv[2] || 'fixtures-old-state');
fs.mkdirSync(target, { recursive: true });
const { s, call, PW, backups, makeBackup: create, newestFile: newest, raw } = await backupTestEnvironment();
const PASSWORD = 'Altes Sicherungspasswort 7';
const GATEWAY_KEY = crypto.createHash('sha256').update('pforte-kapsel-testschluessel').digest('hex');
const GATEWAY_CAPSULES = JSON.stringify({ kapseln: ['a', 'b'], stand: 1 });
try {
  await create();
  fs.mkdirSync(path.join(s.data, 'fotos'), { recursive: true });
  fs.mkdirSync(path.join(s.data, 'kaufbelege'), { recursive: true });
  fs.writeFileSync(path.join(s.data, 'fotos', 'f1.jpg'), 'Foto-Inhalt-1');
  fs.writeFileSync(path.join(s.data, 'kaufbelege', 'k1.pdf'), 'Beleg-Inhalt-1');
  fs.writeFileSync(path.join(s.data, 'pforte-kapsel.key'), GATEWAY_KEY);
  fs.writeFileSync(path.join(s.data, 'pforte-kapseln.json'), GATEWAY_CAPSULES);
  const inside = await call('POST', 'backup-plan/encryption-setup', { passwort: PASSWORD, bestaetigt: true });
  // everything from before switching on (plain text) gone: a new, encrypted package becomes due
  for (const n of fs.readdirSync(backups)) if (/^layerholm-.*\.tar$/.test(n)) fs.rmSync(path.join(backups, n));
  const night = await newest();
  const files = fs.readdirSync(backups).filter((n) => /^layerholm-.*\.tar$/.test(n));
  for (const n of files) fs.copyFileSync(path.join(backups, n), path.join(target, n));
  const ex = await call('GET', 'migration/export');
  fs.writeFileSync(path.join(target, 'layerholm-move-old.tar'), ex.buf);
  await haCopyWrite(s.data);
  fs.copyFileSync(path.join(s.data, 'ha-sicherung.db'), path.join(target, 'ha-backup.db'));
  const expected = { account: { name: 'chef', password: PW }, password: PASSWORD, code: inside.body.code, night, files, customer: 'Kunde Alpha',
    gatewayKey: GATEWAY_KEY, gatewayCapsules: GATEWAY_CAPSULES,
    photo: 'Foto-Inhalt-1', receipt: 'Beleg-Inhalt-1', plaintextInPackage: raw(night).includes('Kunde Alpha') };
  fs.writeFileSync(path.join(target, 'expected.json'), JSON.stringify(expected, null, 1));
  console.log(JSON.stringify(expected));
} finally { await s.stop(); }
