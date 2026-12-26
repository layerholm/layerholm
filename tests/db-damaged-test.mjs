// Damaged database at start (lib/db/database-start.js, audit run 8 BT8-06): the server starts anyway, sets the file
// aside as layerholm.corrupt-….db (nothing deleted), the setup page gets the hint (db_aside); an intact
// database stays as it is. Run: node tests/db-damaged-test.mjs
import fs from 'node:fs';
import path from 'node:path';
import { ok, startServer, tempDir, client, lineRead, setFeatures, waitUntil } from './helpers.mjs';

/** Finished nightly backup */
const NIGHTLY = /^layerholm-\d{4}-\d{2}-\d{2}\.tar$/;
const data = tempDir('lh-damaged-');
// Head of an SQLite file with destroyed content (as after a power failure on an SD card)
fs.writeFileSync(path.join(data, 'layerholm.db'), Buffer.concat([Buffer.from('SQLite format 3\0'), Buffer.alloc(8192, 0xab)]));
// start both servers at the same time (independent data folders)
const [s, whole] = await Promise.all([startServer({ data }), startServer()]);
try {
  const st = await (await fetch(`${s.H}/api/auth/state`)).json();
  ok(st.setup === true && /^layerholm\.corrupt-.*\.db$/.test(st.db_aside || ''), `Server läuft, Einrichtung mit Hinweis (${st.db_aside})`);
  const files = fs.readdirSync(data);
  ok(files.some((f) => /^layerholm\.corrupt-.*\.db$/.test(f)), `beschädigte Datei beiseitegelegt, nicht gelöscht (${files.filter((f) => /corrupt/.test(f)).join(', ')})`);
  ok(files.includes('layerholm.db'), 'neue, leere Datenbank angelegt');
  // round 20: the empty database is not backed up, or it would stand above the good backups in the list to restore from
  await waitUntil(() => { const dir = path.join(whole.data, 'backups'); return fs.existsSync(dir) && fs.readdirSync(dir).some((f) => NIGHTLY.test(f)); }, 20000, 100);
  const nightly = fs.existsSync(path.join(data, 'backups')) ? fs.readdirSync(path.join(data, 'backups')).filter((f) => NIGHTLY.test(f)) : [];
  ok(nightly.length === 0, `leere Datenbank nach dem Schaden: keine nächtliche Sicherung (${nightly.join(', ')})`);
  // BT9c-08: the backups of this device can be restored directly without an account (in the HA add-on backups is in no share)
  const source = await startServer();
  const qc = client(source.H);
  await qc('POST', 'auth/setup', { name: 'chef', password: 'old-password-123' });
  await qc('POST', 'backups', {});
  const pkg = fs.readdirSync(path.join(source.data, 'backups')).find((n) => NIGHTLY.test(n));
  fs.mkdirSync(path.join(data, 'backups'), { recursive: true });
  fs.copyFileSync(path.join(source.data, 'backups', pkg), path.join(data, 'backups', pkg));
  // Recheck of round 20: deleted after the backup; the list stays beside the damaged database, the restored counters are lower
  await setFeatures(qc, { wishes: true });
  const goneWish = (await qc('POST', 'wishes', { title: 'Gone' })).body.id;
  await qc('DELETE', `wishes/${goneWish}`);
  const [entry] = JSON.parse(fs.readFileSync(path.join(source.data, 'delete-list.json'), 'utf8'));
  const GONE_GUEST = 50;
  fs.writeFileSync(path.join(data, 'delete-list.json'), JSON.stringify([entry, { kind: 'guest', id: GONE_GUEST, name_check: 'x', inst: entry.inst }]));
  await source.stop(); // clears away its data folder, so copy before
  /** Request without login. @param {string} m @param {string} p @param {any} [b] @returns {Promise<any>} */
  const without = async (m, p, b) => (await fetch(`${s.H}/api/${p}`, { method: m, headers: { 'content-type': 'application/json' }, body: b && JSON.stringify(b) })).json();
  const list = await without('POST', 'migration/nas/list', { target: '', local: true });
  ok(Array.isArray(list) && list.some((x) => x.name === pkg && x.kind === 'night'),
    `BT9c-08: lokale Sicherungen ohne Konto (${JSON.stringify(list).slice(0, 120)})`);
  const { token } = await without('POST', 'migration/nas/restore', { target: '', local: true, name: pkg, kind: 'night', save: true });
  let state = {};
  await waitUntil(async () => ['done', 'error'].includes((state = await without('GET', `migration/nas/state?token=${token}`)).phase), 20000, 100);
  const st2 = await (await fetch(`${s.H}/api/auth/state`)).json();
  ok(state.phase === 'done' && st2.setup === false, `BT9c-08: eingespielt, Konto wieder da (${state.phase} ${state.error || ''}; setup ${st2.setup})`);
  const back = client(s.H);
  await back('POST', 'auth/login', { name: 'chef', password: 'old-password-123' });
  await setFeatures(back, { wishes: true });
  const newWish = (await back('POST', 'wishes', { title: 'New' })).body.id;
  ok(newWish > goneWish, `a new wish does not get the number of a deleted one (deleted ${goneWish}, new ${newWish})`);
  await back('POST', 'users', { name: 'helper', password: 'long-password-456', role: 'workshop' });
  const helper = lineRead(data, 'SELECT id FROM users WHERE name = ?', 'helper')?.id;
  ok(helper > GONE_GUEST, `a new account does not get the number of a deleted guest (deleted ${GONE_GUEST}, new ${helper})`);
  const target = lineRead(data, "SELECT value FROM settings WHERE key = 'offsite'");
  ok(!String(target?.value || '').includes('backups'), `Sicherungsordner nicht als NAS-Ziel gespeichert (${target?.value || 'kein Ziel'})`);
} catch (err) {
  ok(false, `Abbruch: ${err.message}`);
} finally {
  await s.stop();
}
try {
  const st = await (await fetch(`${whole.H}/api/auth/state`)).json();
  ok(st.setup === true && !('db_aside' in st), 'heile (neue) Datenbank: kein Hinweis');
  // s12d3-3: before the first account the NAS paths stay open for setup, but at most 20 calls per minute
  /** @param {string} m @param {string} p @param {any} [b] @returns {Promise<number>} */
  const statusOf = async (m, p, b) => (await fetch(`${whole.H}/api/${p}`, { method: m, headers: { 'content-type': 'application/json' }, body: b && JSON.stringify(b) })).status;
  const codes = [];
  for (let i = 0; i < 24; i++) codes.push(await statusOf('POST', 'migration/nas/list', { target: '', local: true }));
  ok(codes.slice(0, 20).every((c) => c === 200) && codes.slice(20).every((c) => c === 429), `s12d3-3: 20 Aufrufe ohne Konto gehen, danach 429 (${codes.join(',')})`);
  ok(await statusOf('GET', 'migration/nas/state?token=wrong') === 404, 's12d3-3: Fortschrittsabfrage zählt nicht mit');
} finally { await whole.stop(); }
