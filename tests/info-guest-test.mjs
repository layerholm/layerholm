// Data export for a gateway guest (audit run 8, K8-04): the admin downloads as a file what is stored for a guest - account, wishes,
// queries; without password hash; workshop and non-guest accounts get nothing. Usage: node tests/info-guest-test.mjs
import crypto from 'node:crypto';
import { ok, startServer, client, setFeatures, guestCreate } from './helpers.mjs';

const s = await startServer();
const call = client(s.H);
const PW = crypto.randomBytes(9).toString('hex');
try {
  await call('POST', 'auth/setup', { name: 'chef', password: PW });
  await setFeatures(call, { wishes: true });
  await call('POST', 'users', { name: 'shop', password: PW, role: 'workshop' });
  await call('POST', 'auth/login', { name: 'shop', password: PW }, 'w');
  const gerda = guestCreate(s.data, 'gerda', [{ title: 'Vase für Oma', note: 'bitte in Blau', color: 'Blau' }]);
  const w = { id: gerda.wishIds[0] };
  await call('POST', `wishes/${w.id}/question`, { text: 'Wie hoch soll sie werden?' });
  const accounts = (await call('GET', 'users')).body.users;
  const guestId = gerda.userId, factoryId = accounts.find((u) => u.name === 'shop')?.id;
  ok(Number.isInteger(guestId) && Number.isInteger(factoryId), 'Gast und Werkstatt-Konto angelegt');

  const ak = await call('GET', `wishes/data-info/${guestId}`);
  ok(ak.status === 200 && /attachment/.test(ak.headers.get('content-disposition') || ''), `Auskunft als Datei (${ak.status})`);
  ok(ak.body.account?.name === 'gerda' && ak.body.wishes?.length === 1, `Konto und Wunsch: ${JSON.stringify(ak.body).slice(0, 200)}`);
  const wish = ak.body.wishes?.[0] || {};
  ok(wish.title === 'Vase für Oma' && wish.note === 'bitte in Blau' && wish.messages?.some((n) => /Wie hoch/.test(n.text)),
    `Wunsch mit Notiz und Rückfrage: ${JSON.stringify(wish).slice(0, 240)}`);
  ok(!/scrypt|"pass"|totp_secret|recovery/.test(JSON.stringify(ak.body)), 'kein Passwort-Prüfwert, kein Zwei-Faktor-Schlüssel');
  ok((await call('GET', `wishes/data-info/${guestId}`, undefined, 'w')).status === 403, 'Werkstatt bekommt keine Auskunft');
  ok(!(await call('GET', 'users')).body.users.some((u) => u.name === 'gerda'), 'Gäste stehen nicht in der Benutzerliste der App');
  ok((await call('GET', `wishes/data-info/${factoryId}`)).status === 404, 'Werkstatt-Konto ist kein Gast → 404');
  ok((await call('GET', 'wishes/data-info/abc')).status === 404, 'ungültige Nummer → 404');

  // ---- Names in free text (K8-04): find, admin only, remove only with 'ENTFERNEN' ----
  const printRow = (await call('POST', 'prints', { name: 'Halter', date: '2026-11-30', duration_s: 60, items: [] })).body;
  await call('PUT', `prints/${printRow.id}`, { person: 'Jürgen Bär', notes: 'für JÜRGEN BÄR, Abholung Freitag' });
  const search = await call('GET', `sales/names?q=${encodeURIComponent('jürgen bär')}`);
  ok(search.status === 200 && search.body.count === 2, `Name gefunden: ${JSON.stringify(search.body).slice(0, 200)}`);
  ok((await call('GET', 'sales/names?q=j%C3%BCrgen', undefined, 'w')).status === 403, 'Namenssuche nur Admin');
  ok((await call('GET', 'sales/names?q=ab')).status === 400, 'zu kurzer Name → 400');
  ok((await call('POST', 'sales/names', { q: 'Jürgen Bär', confirmation: 'yes' })).status === 400, 'Entfernen ohne ENTFERNEN abgelehnt');
  const way = await call('POST', 'sales/names', { q: 'Jürgen Bär', confirmation: 'ENTFERNEN' });
  ok(way.status === 200 && way.body.changed === 2, `entfernt: ${JSON.stringify(way.body)}`);
  const after = (await call('GET', 'prints')).body;
  const d2 = (Array.isArray(after) ? after : after.items || []).find((x) => x.id === printRow.id) || {};
  ok(!d2.person && d2.notes === 'für [entfernt], Abholung Freitag', `Druck danach: person=${d2.person} notes=${d2.notes}`);
} catch (err) {
  ok(false, `Abbruch: ${err.message}`);
} finally {
  s.stop();
}
