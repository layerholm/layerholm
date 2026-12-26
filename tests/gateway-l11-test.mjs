// Audit run 11, fix (agent LOGIC): self-deletion in the gateway really deletes in the app (E1, k11-1) - the app against a real gateway as a process.
// Every claim has a counter-check (state before or another case).
import fs from 'node:fs';
import { setFeatures, ok, lineRead } from './helpers.mjs';
import { guestInvite, startError, startWithApp } from './gateway-helpers.mjs';

const DELETED_GUEST = 'gelöschter Gast';
const { gateway, app, call, guest, stopServers, appWish, waitUntil } = await startWithApp('lh-gateway-l11-');
/** Row from the app database. @param {string} sql @param {...any} w @returns {any} */
const appDb = (sql, ...w) => lineRead(app.data, sql, ...w);
/** Number of rows of a query. @param {string} sql @param {...any} w @returns {number} */
const count = (sql, ...w) => Number(appDb(`SELECT COUNT(*) AS n FROM (${sql})`, ...w).n);

if (!gateway.running || !app.isReady) ok(false, startError(gateway, app));
else {
  await call('POST', 'auth/setup', { name: 'chef', password: 'admin-password-1234' });
  await setFeatures(call, { guest_gateway: true, wishes: true });
  ok(await waitUntil(async () => (await call('GET', 'gateway/status')).body.connected === true), 'Pforte verbunden');

  // ---- E1: self-deletion deletes in the app, as the guest text promises ----
  const selma = await guestInvite(call, guest, 'Selma');
  await guest('POST', '/api/wishes', { title: 'Open Wish', note: 'Telefon 0151 99999' }, selma.cookie);
  await guest('POST', '/api/wishes', { title: 'Accepted Wish', note: 'Telefon 0151 11111', link: 'https://sample.example/modell' }, selma.cookie);
  ok(await waitUntil(async () => !!(await appWish('Open Wish')) && !!(await appWish('Accepted Wish'))), 'Beide Wünsche sind in der App');
  const accepted = (await appWish('Accepted Wish')).id;
  await call('POST', `wishes/${accepted}/plan`);
  const backup = await call('POST', 'backups', {});
  const tar = (Array.isArray(backup.body) && backup.body[0] && backup.body[0].name) || '';
  ok(backup.status === 201 && !!tar, 'Sicherung vor der Löschung');
  const way = await guest('POST', '/api/auth/delete-account', { password: 'Lila-Pinguin-Tanzt-77!' }, selma.cookie);
  ok(way.status === 200, 'Selma löscht ihr Konto in der Pforte');
  ok(await waitUntil(async () => count('SELECT 1 FROM users WHERE id = ?', selma.id) === 0), 'Ihr App-Konto ist weg');
  ok(count("SELECT 1 FROM wishes WHERE title = 'Open Wish'") === 0, 'Der nicht angenommene Wunsch ist ganz gelöscht');
  ok(count("SELECT 1 FROM wishes WHERE title = 'Accepted Wish'") === 0,
    'Auch der angenommene Wunsch ist ganz gelöscht (Entscheidung 10.12.), nichts bleibt als „gelöschter Gast“');
  ok(count("SELECT 1 FROM wishes WHERE user_name = ? OR note LIKE '%0151%' OR link LIKE '%sample.example%'", DELETED_GUEST) === 0,
    'Keine Notiz, kein Link und kein Wunsch ohne Namen übrig');
  const list = fs.readFileSync(`${app.data}/delete-list.json`, 'utf8');
  ok(list.includes(`"id":${selma.id}`) && !/selma/i.test(list), 'Selma steht auf der Löschliste, ohne Klarnamen');
  const prot = (await call('GET', 'gateway/deletion-log')).body.entries.find((e) => e.account_no === selma.id);
  ok(prot && prot.kind === 'self' && prot.listed === true && prot.app?.wishes_deleted === 2 && prot.app?.wishes_anonymized === undefined
    && !JSON.stringify(prot).includes('Selma'), `Löschprotokoll mit Zählern, ohne Namen (${JSON.stringify(prot)})`);
  // counter-check: a guest who does not delete themselves keeps everything
  const bert = await guestInvite(call, guest, 'Bert');
  await guest('POST', '/api/wishes', { title: 'Berts Wish', note: 'stays' }, bert.cookie);
  ok(await waitUntil(async () => !!(await appWish('Berts Wish'))), 'Berts Wish ist in der App');
  ok(appDb("SELECT note FROM wishes WHERE title = 'Berts Wish'").note === 'stays' && count('SELECT 1 FROM users WHERE id = ?', bert.id) === 1,
    'Gegenprobe: Bert ist unberührt');
  // restoring the earlier backup: Selma does not come back, neither does her note
  const rs = await call('POST', `backups/${tar}/restore`, {});
  ok(rs.status === 200, 'Sicherung von vor der Löschung zurückgespielt');
  await call('POST', 'auth/login', { name: 'chef', password: 'admin-password-1234' });
  ok(count('SELECT 1 FROM users WHERE id = ?', selma.id) === 0, 'Nach dem Zurückspielen ist Selma in der App weiter weg');
  ok(count("SELECT 1 FROM wishes WHERE note LIKE '%0151%'") === 0, 'Ihre Telefonnummern stehen nach dem Zurückspielen nirgends mehr');
}
await stopServers();
