// Change material and color of an accepted wish (owner's request 15.12.), app against a real gateway:
// - changing works only for "angenommen" and "gedruckt" (not before, not after pickup, not rejected), and only with a real change (older form with material/color,
// the parts list is checked by wish-parts-gateway-test.mjs);
// - the project from the wish follows as long as nothing is printed there; after that it stays and the app says so;
// - the guest sees a "changed by the workshop" message with before -> now, tag and note (text, never HTML), as a new message, exactly once;
// - the gateway shows the guest the new material and the new color;
// - the gateway's data export contains the entry; deleting a guest removes it in the app and in the gateway.
// Every claim has a counter-check in the same test. Usage: node tests/wish-material-gateway-test.mjs
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { setFeatures, ok, lineRead } from './helpers.mjs';
import { guestInvite, startWithApp, syncRounds } from './gateway-helpers.mjs';

const h = await startWithApp('lh-gateway-wm-');
const { call, app, gateway } = h;
const EVIL = '<img src=x onerror=alert(1)> & "quote"';
/** Change the app's database (create a print in the project). @param {(db: DatabaseSync) => void} fn @returns {void} */
function withDb(fn) {
  const db = new DatabaseSync(path.join(app.data, 'layerholm.db'));
  try { db.exec('PRAGMA busy_timeout = 5000'); fn(db); } finally { db.close(); }
}
/** Wish of the workshop in the list. @param {number} id @returns {Promise<any>} */
const wish = async (id) => ((await call('GET', 'wishes')).body.items || []).find((w) => w.id === id);

try {
  if (!gateway.running || !app.isReady) throw new Error(`Start fehlgeschlagen: Pforte ${gateway.log()} App ${app.log()}`);
  await call('POST', 'auth/setup', { name: 'chef', password: 'admin-password-1234' });
  await setFeatures(call, { guest_gateway: true, wishes: true });
  await call('POST', 'spools', { manufacturer: 'Test', material: 'PLA', color: 'Rot', color_hex: '#ff0000', weight_g: 1000, price: 20 });
  await call('POST', 'spools', { manufacturer: 'Test', material: 'PETG', color: 'Schwarz', color_hex: '#111111', weight_g: 1000, price: 20 });
  ok(await h.waitUntil(async () => (await call('GET', 'gateway/status')).body.connected === true), 'Pforte verbunden');
  const anna = await guestInvite(call, h.guest, 'Anna');
  const fresh = await h.guest('POST', '/api/wishes', { title: 'Vase', material: 'PLA', colors: [{ name: 'Rot', hex: '#ff0000' }], quantity: 1 }, anna.cookie);
  const ref = fresh.data.ref;
  ok(await h.waitUntil(async () => !!(await h.appWish('Vase'))), 'Der Wunsch kommt in die App');
  const w = await h.appWish('Vase');
  /** Change material and color of the wish. @param {Record<string, any>} body @returns {Promise<any>} */
  const change = (body) => call('POST', `wishes/${w.id}/material`, body);

  // ---- before acceptance it does not work (the guest changes it themselves) ----
  ok((await change({ material: 'PETG', color: 'Schwarz' })).status === 400, 'Gegenprobe: ein neuer Wunsch lässt sich nicht von der Werkstatt ändern (der Gast ändert ihn selbst)');
  ok((await wish(w.id)).material === 'PLA', 'vorher unverändert');

  // ---- accept as a project, then change ----
  const pr = await call('POST', `wishes/${w.id}/project`);
  ok(pr.status === 201, 'Als Projekt angenommen');
  const projectId = (await wish(w.id)).project_id;
  ok(/Farbe: PLA Rot/.test(lineRead(app.data, 'SELECT notes FROM projects WHERE id = ?', projectId).notes), 'Das Projekt trägt „Farbe: PLA Rot“');
  ok((await change({ material: 'PLA', color: 'Rot' })).status === 400, 'Gegenprobe: ohne Änderung gibt es 400 (kein leerer Eintrag im Verlauf)');
  const r = await change({ material: 'PETG', color: 'Schwarz', color_hex: '#111111', note: `Rot war aus ${EVIL}` });
  ok(r.status === 200 && r.body.material === 'PETG' && r.body.color === 'Schwarz' && r.body.color_hex === '#111111' && r.body.project_material === 'updated',
    `Ändern nach dem Annehmen geht (${r.status}), Projekt angepasst`);
  ok(/Farbe: PETG Schwarz/.test(lineRead(app.data, 'SELECT notes FROM projects WHERE id = ?', projectId).notes)
    && !/PLA Rot/.test(lineRead(app.data, 'SELECT notes FROM projects WHERE id = ?', projectId).notes), 'Das Projekt zieht mit: neue Zeile, die alte ist weg');
  const entry = (await wish(w.id)).messages.find((m) => m.kind === 'change');
  const expected = `1 Teil jetzt PETG Schwarz statt PLA Rot\nNotiz der Werkstatt: Rot war aus ${EVIL}`;
  ok(entry && entry.sender === 'workshop' && entry.text === expected, 'Der Verlauf der App hat den Eintrag');

  // ---- the guest sees it, exactly once, as text ----
  ok(await h.waitUntil(async () => (await h.gatewayWish(anna.cookie, ref)).messages?.some((m) => m.kind === 'change')), 'Die Änderung kommt beim Gast an');
  const seen = await h.gatewayWish(anna.cookie, ref);
  const gm = seen.messages.find((m) => m.kind === 'change');
  ok(gm.text === entry.text && gm.unread === true && /^\d{4}-\d{2}-\d{2}$/.test(gm.day) && gm.by === 'workshop', 'Gast: Text mit vorher → jetzt und Notiz, neu, mit Tag');
  ok(seen.material === 'PETG' && seen.colors.length === 1 && seen.colors[0].name === 'Schwarz', 'Gast: Material und Farbe stehen jetzt neu bei „Mein Wunsch“');
  ok(seen.unread === 1 && (await h.guest('GET', '/api/wishes', undefined, anna.cookie)).data.wishes.find((x) => x.ref === ref).unread === 1,
    'Gast-Liste: eine ungelesene Nachricht (die vorhandene Marke „Neue Nachricht“)');
  await syncRounds(call);
  const again = (await h.gatewayWish(anna.cookie, ref)).messages.filter((m) => m.kind === 'change');
  ok(again.length === 1, 'Gegenprobe: der Eintrag steht nur einmal da (Wiederholung wirkungslos)');
  ok((await h.gatewayWish(anna.cookie, ref)).messages.filter((m) => !m.kind).every((m) => !('day' in m)), 'Gegenprobe: gewöhnliche Nachrichten tragen weder kind noch day');

  // ---- note limited, note optional ----
  const long = await change({ material: 'PETG', color: '', note: 'x'.repeat(900) });
  ok(long.status === 200, 'zweite Änderung (nur Farbe weg)');
  const second = (await wish(w.id)).messages.filter((m) => m.kind === 'change')[1];
  ok(second.text === `1 Teil jetzt PETG statt PETG Schwarz\nNotiz der Werkstatt: ${'x'.repeat(500)}`, 'Notiz höchstens 500 Zeichen');
  await change({ material: 'PLA', color: 'Rot' });
  const third = (await wish(w.id)).messages.filter((m) => m.kind === 'change')[2];
  ok(third.text === '1 Teil jetzt PLA Rot statt PETG', 'ohne Notiz steht nur vorher → jetzt');

  // ---- Project: already printed, then only a note ----
  withDb((db) => db.prepare("INSERT INTO prints (name, date, project_id) VALUES ('Vase', '2026-12-15', ?)").run(projectId));
  const notesBefore = lineRead(app.data, 'SELECT notes FROM projects WHERE id = ?', projectId).notes;
  const late = await change({ material: 'PETG', color: 'Schwarz' });
  ok(late.status === 200 && late.body.project_material === 'already_printed', 'Im Projekt ist schon gedruckt: die App sagt es');
  ok(lineRead(app.data, 'SELECT notes FROM projects WHERE id = ?', projectId).notes === notesBefore, 'Gegenprobe: die Notizen des Projekts bleiben unverändert');
  ok((await wish(w.id)).material === 'PETG', 'der Wunsch selbst ist geändert');

  // ---- Data export of the gateway ----
  const info = await call('GET', `wishes/data-info/${anna.id}`);
  ok(info.status === 200 && JSON.stringify(info.body).includes('1 Teil jetzt PETG Schwarz statt PLA Rot'), 'Auskunft enthält die Änderung');

  // ---- after "gedruckt" it still works, after "abgeholt" no more ----
  await call('PUT', `wishes/${w.id}`, { status: 'printed' });
  ok((await change({ material: 'ASA', color: 'Grau' })).status === 200, 'nach „gedruckt“ geht es noch (Nachdruck in anderem Material)');
  await call('PUT', `wishes/${w.id}`, { status: 'collected' });
  ok((await change({ material: 'ASA', color: 'Grau' })).status === 400, 'Gegenprobe: abgeholt: nicht');
  for (const status of ['rejected', 'withdrawn']) {
    await call('PUT', `wishes/${w.id}`, { status });
    ok((await change({ material: 'ASA', color: 'Grau' })).status === (status === 'withdrawn' ? 409 : 400), `Gegenprobe: ${status}: nicht`);
  }

  // ---- Delete guest: entry gone (app and gateway) ----
  ok(lineRead(app.data, "SELECT COUNT(*) AS n FROM wish_messages WHERE kind = 'change'").n === 5, 'vor dem Löschen: fünf Einträge in der App');
  ok((await call('DELETE', `gateway/guests/${anna.id}`)).status === 200, 'Anna gelöscht');
  ok(lineRead(app.data, "SELECT COUNT(*) AS n FROM wish_messages WHERE kind = 'change'").n === 0, 'nach dem Löschen: keine Einträge mehr in der App');
  ok(await h.waitUntil(async () => (await h.guest('GET', `/api/wishes/${ref}`, undefined, anna.cookie)).status !== 200), 'und in der Pforte ist der Wunsch weg');
} catch (err) {
  ok(false, `Abbruch: ${err.message}`);
} finally {
  await h.stopServers();
}
