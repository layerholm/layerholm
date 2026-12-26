// m9p-1: After restoring an older backup the deletion list deletes ALL data of deleted guests again, even if the row in "users" no longer exists:
// the wishes (also the accepted ones), name, person and note in the project.
// Two cases: a gateway guest (deleted by the admin) and an old app guest (removed during the update, m9p-2).
// Counter-check: a guest who was not deleted keeps name and note. Usage: node tests/guest-restore-test.mjs
import { DatabaseSync } from 'node:sqlite';
import path from 'node:path';
import { setFeatures, ok, lineRead } from './helpers.mjs';
import { guestCreate } from './helpers.mjs';
import { guestInvite, startWithApp } from './gateway-helpers.mjs';

const h = await startWithApp('lh-guest-restore-');
const { call, gateway } = h;
let app = h.app;
const PW = 'admin-password-1234';
/** One row of the app database (read only), otherwise undefined. */
const line = (/** @type {string} */ q, /** @type {any[]} */ ...w) => lineRead(app.data, q, ...w);
/** Name, person and note of a guest in the wish and in the project. */
const state = (/** @type {string} */ title) => line(
  'SELECT w.user_name AS name, p.person, p.notes FROM wishes w LEFT JOIN projects p ON p.id = w.project_id WHERE w.title = ?', title);
/** Accept a wish as a project: person and note (the guest's message) come from the wish. */
async function projectCreate(/** @type {number} */ wishId) {
  const r = await call('POST', `wishes/${wishId}/project`);
  ok(r.status === 201, `Projekt zum Wunsch ${wishId} angelegt (${r.status})`);
}

try {
  if (!gateway.running || !app.isReady) throw new Error(`Start fehlgeschlagen: Pforte ${gateway.log()} App ${app.log()}`);
  await call('POST', 'auth/setup', { name: 'chef', password: PW });
  await setFeatures(call, { wishes: true, guest_gateway: true });
  ok(await h.waitUntil(async () => (await call('GET', 'gateway/status')).body.connected === true), 'Pforte verbunden');
  // Gateway guests: Karla is deleted, Hans stays
  const karla = await guestInvite(call, h.guest, 'Karla Realname');
  const hans = await guestInvite(call, h.guest, 'Hans Heiter');
  await h.guest('POST', '/api/wishes', { title: 'Vase Karla', note: 'Tel 0151-999 privat' }, karla.cookie);
  await h.guest('POST', '/api/wishes', { title: 'Dose Hans', note: 'Tel 0151-111 Hans' }, hans.cookie);
  ok(await h.waitUntil(async () => (await h.appWish('Vase Karla')) && (await h.appWish('Dose Hans'))), 'beide Wünsche sind in der App');
  await projectCreate((await h.appWish('Vase Karla')).id);
  await projectCreate((await h.appWish('Dose Hans')).id);
  // old app guest (role "gast" without a row in gateway_guests): as in the database before M9
  const olga = guestCreate(app.data, 'Olga Formerguest', [{ title: 'Haken Olga', status: 'accepted', note: 'Tel 0151-777' }, { title: 'Offen Olga', status: 'new' }]);
  const dd = new DatabaseSync(path.join(app.data, 'layerholm.db'));
  try { dd.exec('PRAGMA busy_timeout = 5000'); dd.prepare('DELETE FROM gateway_guests WHERE user_id = ?').run(olga.userId); } finally { dd.close(); }
  await projectCreate(olga.wishIds[0]);
  ok(state('Haken Olga').person === 'Olga Formerguest', 'Ausgangslage: Olgas Projekt trägt ihren Namen');

  const backup = (await call('POST', 'backups', {})).body[0].name;
  ok((await call('DELETE', `gateway/guests/${karla.id}`)).status === 200, 'Karla gelöscht');
  app = await app.restartServer(); // update: the migration removes Olga
  ok(app.isReady, `App nach dem Neustart bereit: ${app.log().slice(-300)}`);
  ok(!line('SELECT id FROM users WHERE id = ?', olga.userId), 'Olgas Konto ist durch die Migration weg');
  const entry = line("SELECT notice FROM gateway_deletion_log WHERE kind = 'app_guests'");
  const hint = entry ? entry.notice : '';
  const expected = /^1 alter App-Gast und 2 Wünsche entfernt, auch angenommene/;
  ok(expected.test(hint), `m9p-2: das Löschprotokoll nennt Gäste und gelöschte Wünsche (${hint})`);
  ok(!line('SELECT id FROM wishes WHERE title IN (?, ?, ?)', 'Offen Olga', 'Haken Olga', 'Vase Karla'),
    'm9p-2: alle Wünsche von Olga und Karla sind gelöscht, auch die angenommenen');
  /** Remains of the guest in the workshop's project (name, note with phone number, title of the wish). */
  const projectRest = (/** @type {string} */ title) => line(
    "SELECT id FROM projects WHERE name = ? OR person LIKE '%Realname%' OR person LIKE '%Formerguest%' OR notes LIKE '%0151-999%' OR notes LIKE '%0151-777%'", title);
  for (const t of ['Vase Karla', 'Haken Olga']) ok(!projectRest(t), `vor dem Zurückspielen: das Projekt zu ${t} trägt weder Titel, Namen noch Notiz`);
  ok(line('SELECT id FROM projects WHERE name = ?', 'Projekt aus gelöschtem Wunsch'), 'die Projekte bleiben als Werkstatt-Historie, neutral benannt');

  const rs = await call('POST', `backups/${encodeURIComponent(backup)}/restore`, {});
  ok(rs.status === 200, `Zurückspielen (${rs.status})`);
  ok(!line('SELECT id FROM users WHERE id IN (?, ?)', karla.id, olga.userId), 'die Konten der gelöschten Gäste kommen nicht zurück');
  for (const [t, what] of [['Vase Karla', 'Pforten-Gast'], ['Haken Olga', 'App-Gast']]) {
    ok(!line('SELECT id FROM wishes WHERE title = ?', t), `${what}: der Wunsch ${t} ist nach dem Zurückspielen wieder gelöscht`);
    ok(!projectRest(t), `${what}: das Projekt trägt weder Titel, Namen noch Notiz mit Telefonnummer`);
  }
  ok(!line('SELECT id FROM wishes WHERE user_name IN (?, ?, ?)', 'Karla Realname', 'Olga Formerguest', 'gelöschter Gast'), 'kein Wunsch dieser Gäste, auch keiner ohne Namen');
  const hs = state('Dose Hans');
  ok(hs && hs.name === 'Hans Heiter' && hs.person === 'Hans Heiter' && /0151-111/.test(String(hs.notes)), 'Gegenprobe: Hans behält Namen, Person und Notiz');
  await call('POST', 'auth/login', { name: 'chef', password: PW }); // restoring ends the sessions
  const list = await call('GET', 'wishes');
  ok(list.status === 200 && !/Realname|Formerguest/.test(list.text), `die Wunschliste der API nennt die Namen nicht mehr (${list.status})`);
} catch (err) {
  ok(false, `Abbruch: ${err.stack}`);
} finally {
  await app.stop();
  await h.stopServers();
}
