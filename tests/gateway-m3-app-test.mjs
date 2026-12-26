// Guest gateway M3, app side (lib/gateway/gateway-wishes.js): the app against a real gateway. A gateway guest's wish arrives in the app, the guest's messages and changes
// follow, query, acceptance, parts (n of m) and done go back, withdrawal, offer from stock, delete, sync after a rebuild. With counter-checks.
import { client, setFeatures, ok, startServer, tempDir, lineRead } from './helpers.mjs';
import crypto from 'node:crypto';
import fs from 'node:fs';
import { guestInvite, guestPort, run, start, sync, wishHelpers, syncRounds } from './gateway-helpers.mjs';

const data = tempDir('lh-gateway-m3app-');
run(data, {}, '--create-key');
const KEY_FILE = `${data}/sync-key.json`;
const KEY = Buffer.from(JSON.parse(fs.readFileSync(KEY_FILE, 'utf8')).key, 'hex');
const PW = 'Lila-Pinguin-Tanzt-77!';
const gateway = await start(data);
const app = await startServer({ env: { GATEWAY_URL: gateway.I, GATEWAY_KEY_FILE: KEY_FILE, GATEWAY_INTERVAL_MS: '200' } });
const call = client(app.H);

/** Request to the guest port of the running gateway. @type {ReturnType<typeof guestPort>} */
const guest = (method, path, body, cookie) => guestPort(gateway.G)(method, path, body, cookie);
/** Invite a guest and log in; returns { id, cookie }. @param {string} name @returns {Promise<{ id: number, cookie: string }>} */
async function guestAccount(name) {
  return guestInvite(call, guest, name);
}
const { appWish, gatewayWish, waitUntil } = wishHelpers(call, guest);

if (!gateway.running || !app.isReady) ok(false, `Start fehlgeschlagen: Pforte ${gateway.log()} App ${app.log()}`);
else {
  await call('POST', 'auth/setup', { name: 'chef', password: 'admin-password-1234' });
  await call('POST', 'spools', { manufacturer: 'Test', material: 'PLA', color: 'Rot', color_hex: '#ff0000', weight_g: 1000, price: 20 });
  await call('POST', 'spools', { manufacturer: 'Test', material: 'PETG', color: 'Grün', color_hex: '#00aa00', weight_g: 1000, price: 20 });
  await setFeatures(call, { guest_gateway: true, wishes: true });
  ok(await waitUntil(async () => (await call('GET', 'gateway/status')).body.connected === true), 'Pforte verbunden');
  const anna = await guestAccount('Anna');

  // ---- Offer from stock ----
  /** Offer that the guest sees in the gateway. */
  const offer = async () => (await guest('GET', '/api/wishes/options', undefined, anna.cookie)).data;
  ok(await waitUntil(async () => (await offer()).materials?.includes('PETG')), 'Angebot: die Materialien aus dem Lager stehen in der Pforte');
  const opt = await offer();
  ok(opt.materials.includes('PLA') && !opt.materials.includes('ASA'), 'Angebot: PLA da, ASA (nicht im Lager) nicht');
  ok(opt.colors.some((f) => f.name === 'Rot' && f.hex === '#ff0000'), 'Angebot: Farbe Rot mit Farbcode');
  await call('POST', 'spools', { manufacturer: 'Test', material: 'ASA', color: 'Schwarz', weight_g: 1000, price: 20 });
  ok(await waitUntil(async () => (await offer()).materials.includes('ASA')), 'Angebot: neue Rolle im Lager erscheint von selbst');

  // ---- Wish arrives in the app ----
  const fresh = await guest('POST', '/api/wishes', { title: 'Vase', material: 'PLA', colors: [{ name: 'Rot', hex: '#ff0000' }, { name: 'Grün', hex: '#00aa00' }], quantity: 2,
    note: 'für Mama' }, anna.cookie);
  ok(fresh.status === 201 || fresh.status === 200, 'Anna stellt einen Wunsch in der Pforte');
  const ref = fresh.data.ref;
  ok(await waitUntil(async () => !!(await appWish('Vase'))), 'Der Wunsch kommt in die App');
  const w = await appWish('Vase');
  ok(w.status === 'new' && w.user_name === 'Anna' && w.qty === 2 && w.material === 'PLA' && w.color === 'Rot' && w.note === 'für Mama',
    'Felder stimmen (Status neu, Anna, 2 Stück, PLA, Rot, Notiz)');
  ok(JSON.stringify(w.more_colors).includes('Grün'), 'Weitere Farbe übernommen');
  const line = lineRead(app.data, 'SELECT user_id, gateway_ref FROM wishes WHERE id = ?', w.id);
  ok(line.user_id === anna.id && line.gateway_ref === ref, 'Der Wunsch gehört dem Gast-Benutzer der App (ext_id) und kennt seine Nummer in der Pforte');
  await syncRounds(call);
  ok(lineRead(app.data, 'SELECT COUNT(*) AS n FROM wishes WHERE title = ?', 'Vase').n === 1, 'Gegenprobe: der Wunsch ist nur einmal da (kein Doppelimport)');

  // ---- Message and change by the guest ----
  await guest('POST', `/api/wishes/${ref}/message`, { text: 'Bitte in Glanz' }, anna.cookie);
  ok(await waitUntil(async () => (await appWish('Vase')).messages?.some((n) => n.sender === 'guest' && n.text === 'Bitte in Glanz')),
    'Nachricht des Gasts im Verlauf der App');
  const written = await appWish('Vase');
  ok(written.status === 'new' && written.unread_messages === 1 && (await call('GET', 'wishes/count')).body.open === 1,
    `Eine Nachricht ändert den neuen Wunsch nicht, sie zählt als ungelesen (${written.status}, ${written.unread_messages})`);
  await guest('PUT', `/api/wishes/${ref}`, { title: 'Vase groß', quantity: 3 }, anna.cookie);
  ok(await waitUntil(async () => !!(await appWish('Vase groß'))), 'Änderung des Gasts kommt in die App (neuer Titel)');
  ok((await appWish('Vase groß')).qty === 3, 'Änderung: Anzahl 3');

  // ---- Query from the workshop goes back ----
  await call('POST', `wishes/${w.id}/question`, { text: 'Welche Höhe?' });
  ok(await waitUntil(async () => (await gatewayWish(anna.cookie, ref)).state === 'query'), 'Stand „Rückfrage“ kommt beim Gast an');
  ok(await waitUntil(async () => (await gatewayWish(anna.cookie, ref)).messages?.some((n) => n.by === 'workshop' && n.text === 'Welche Höhe?')),
    'Frage der Werkstatt steht beim Gast');
  await syncRounds(call);
  ok((await gatewayWish(anna.cookie, ref)).messages.filter((n) => n.text === 'Welche Höhe?').length === 1,
    'Gegenprobe: die Frage steht nur einmal da (Wiederholung ist wirkungslos)');

  // ---- acceptance, parts, done ----
  await call('POST', `wishes/${w.id}/plan`);
  ok(await waitUntil(async () => (await gatewayWish(anna.cookie, ref)).state === 'accepted'), 'Stand „Angenommen“ kommt an');
  const parts = await gatewayWish(anna.cookie, ref);
  ok(parts.parts_total >= 1 && parts.parts_done === 0, 'Teile: 0 von m (m aus der Warteschlange)');
  ok((await guest('PUT', `/api/wishes/${ref}`, { title: 'doch anders' }, anna.cookie)).status === 409, 'Gegenprobe: nach der Annahme kann der Gast nichts mehr ändern (409)');
  await call('PUT', `wishes/${w.id}`, { status: 'printed' });
  ok(await waitUntil(async () => (await gatewayWish(anna.cookie, ref)).state === 'finished'), 'Stand „Fertig“ kommt an');
  const done = await gatewayWish(anna.cookie, ref);
  ok(done.parts_done === done.parts_total, 'Alle Teile gedruckt');

  // ---- Withdraw in the gateway ----
  await guest('POST', '/api/wishes', { title: 'Hook' }, anna.cookie);
  ok(await waitUntil(async () => !!(await appWish('Hook'))), 'Zweiter Wunsch in der App');
  const ref2 = lineRead(app.data, "SELECT gateway_ref AS r FROM wishes WHERE title = 'Hook'").r;
  ok((await guest('POST', `/api/wishes/${ref2}/withdraw`, {}, anna.cookie)).status === 200, 'Anna zieht den Wunsch in der Pforte zurück');
  ok(await waitUntil(async () => (await appWish('Hook')).status === 'withdrawn'), 'In der App steht er als zurückgezogen');

  // ---- Foreign wishes, foreign accounts ----
  const bob = await guestAccount('Bob');
  ok((await guest('GET', `/api/wishes/${ref}`, undefined, bob.cookie)).status === 404, 'Gegenprobe: Bob sieht Annas Wunsch in der Pforte nicht');
  await guest('POST', '/api/wishes', { title: 'Bobs Part' }, bob.cookie);
  ok(await waitUntil(async () => !!(await appWish('Bobs Part'))), 'Bobs Wunsch kommt an');
  ok(lineRead(app.data, "SELECT user_id AS u FROM wishes WHERE title = 'Bobs Part'").u === bob.id, 'und gehört Bob, nicht Anna');

  // ---- Deleting in the app also deletes in the gateway ----
  const bw = await appWish('Bobs Part');
  const bref = lineRead(app.data, 'SELECT gateway_ref AS r FROM wishes WHERE id = ?', bw.id).r;
  await call('DELETE', `wishes/${bw.id}`);
  ok(await waitUntil(async () => (await guest('GET', `/api/wishes/${bref}`, undefined, bob.cookie)).status === 404), 'Wunsch in der App gelöscht: auch in der Pforte weg');
  ok((await guest('GET', `/api/wishes/${ref}`, undefined, anna.cookie)).status === 200, 'Gegenprobe: Annas Wunsch bleibt');

  // ---- Wish of a guest without an app account is not created (and blocks nothing) ----
  const token = crypto.randomBytes(18).toString('base64url');
  const cmd = { command_id: `b-${crypto.randomBytes(6).toString('hex')}`, kind: 'account_create_invitation',
    token_hash: crypto.createHash('sha256').update(token).digest('hex'), name: 'Cara',
    ext_id: 987654, valid_until: Math.floor(Date.now() / 1000) + 3600, account_expires_at: null };
  await sync(gateway.I, KEY, '/sync/command', { httpMethod: 'POST', payload: JSON.stringify(cmd) });
  const withoutAccount = { cookie: (await guest('POST', `/api/public/invitation/${token}`, { password: PW })).cookie };
  await guest('POST', '/api/wishes', { title: 'Heimlich' }, withoutAccount.cookie);
  await guest('POST', '/api/wishes', { title: 'Danach' }, anna.cookie);
  ok(await waitUntil(async () => !!(await appWish('Danach'))), 'Ein Wunsch ohne Gast-Konto hält die späteren nicht auf');
  ok(!(await appWish('Heimlich')), 'Gegenprobe: der Wunsch ohne Gast-Konto wird nicht angelegt');
}
await app.stop();
await gateway.stop();
