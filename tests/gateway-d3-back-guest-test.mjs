// Audit run 11, round 3, f3d3-4 (variant with a gateway guest, M9): If a guest is deleted and an older backup is restored afterwards,
// the deletion list deletes their wishes again, and this deletion appears in the deletion log (kind "restored", number only, never a name).
// Counter-check: a guest who was not deleted stays untouched with their wish. Usage: node tests/gateway-d3-back-guest-test.mjs
import { setFeatures, ok, lineRead } from './helpers.mjs';
import { guestInvite, startWithApp } from './gateway-helpers.mjs';

const h = await startWithApp('lh-gateway-d3z-');
const { call, app, gateway } = h;
const PW = 'admin-password-1234';
/** Rows of the app database (read only). */
const lines = (/** @type {string} */ q, /** @type {any[]} */ ...w) => [lineRead(app.data, q, ...w)].filter(Boolean);

try {
  if (!gateway.running || !app.isReady) throw new Error(`Start fehlgeschlagen: Pforte ${gateway.log()} App ${app.log()}`);
  await call('POST', 'auth/setup', { name: 'chef', password: PW });
  await setFeatures(call, { wishes: true, wish_link: true, guest_gateway: true });
  ok(await h.waitUntil(async () => (await call('GET', 'gateway/status')).body.connected === true), 'Pforte verbunden');
  const gerda = await guestInvite(call, h.guest, 'Gerda');
  const hans = await guestInvite(call, h.guest, 'Hans');
  await h.guest('POST', '/api/wishes', { title: 'Vase of Gerda', note: 'Telefon 0151 22222' }, gerda.cookie);
  await h.guest('POST', '/api/wishes', { title: 'Box of Hans', note: 'stays' }, hans.cookie);
  ok(await h.waitUntil(async () => (await h.appWish('Vase of Gerda')) && (await h.appWish('Box of Hans'))), 'beide Wünsche sind in der App');
  const backup = (await call('POST', 'backups', {})).body[0].name;
  ok((await call('DELETE', `gateway/guests/${gerda.id}`)).status === 200, 'Gerda gelöscht');
  ok(lines("SELECT id FROM wishes WHERE title = 'Vase of Gerda' AND user_id IS NOT NULL").length === 0, 'Gerdas Wunsch ist nach dem Löschen nicht mehr ihrem Konto zugeordnet');
  const before = lines("SELECT COUNT(*) AS n FROM gateway_deletion_log WHERE kind = 'restored'")[0].n;
  const rs = await call('POST', `backups/${encodeURIComponent(backup)}/restore`, {});
  ok(rs.status === 200, `Zurückspielen (${rs.status})`);
  const to = lines("SELECT COUNT(*) AS n FROM gateway_deletion_log WHERE kind = 'restored'")[0].n;
  ok(to > before, 'f3d3-4: die erneute Löschung nach dem Zurückspielen steht im Protokoll');
  const entry = lines("SELECT * FROM gateway_deletion_log WHERE kind = 'restored' ORDER BY id DESC LIMIT 1")[0];
  ok(entry && entry.account_no === gerda.id && !/Gerda/.test(JSON.stringify(entry)), 'der Eintrag nennt die Nummer, nie den Namen');
  ok(lines("SELECT id FROM wishes WHERE title = 'Vase of Gerda'").length === 0, 'Gerdas Wunsch ist nach dem Zurückspielen wieder gelöscht');
  ok(lines("SELECT id FROM wishes WHERE title = 'Box of Hans'").length === 1, 'Gegenprobe: Hans bleibt mit seinem Wunsch unberührt');
  ok(to - before === 1, `Gegenprobe: genau ein Eintrag, nicht mehr (${to - before})`);
} catch (err) {
  ok(false, `Abbruch: ${err.message}`);
} finally {
  await h.stopServers();
}
