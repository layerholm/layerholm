// Owner decision 30.11. (review run 6, A1-04/K6-10): view-only users and API read keys see no guest names, notes and
// messages – requests only with title, status, material, color, quantity; projects and prints without the who-for field and notes.
// Control check: the workshop sees everything as before. Call: node tests/view-visibility-test.mjs
import crypto from 'node:crypto';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { ok, startServer, client, setFeatures, guestCreate } from './helpers.mjs';
import { LENT_OUT } from '../layerholm/lib/core/view-visibility.js';

const s = await startServer();
const call = client(s.H);
const PW = crypto.randomBytes(9).toString('hex');

try {
  await call('POST', 'auth/setup', { name: 'chef', password: PW });
  await setFeatures(call, { wishes: true, api_keys: true, per_person: true, part_traceback: true, lent: true, library: true });
  await call('POST', 'users', { name: 'reader', password: PW, role: 'view' });
  await call('POST', 'auth/login', { name: 'reader', password: PW }, 'v');
  const w = { body: { id: guestCreate(s.data, 'gerda', [{ title: 'Vase', note: 'für meine Oma Erna', material: 'PLA', color: 'Rot', qty: 2 }]).wishIds[0] } }; // gateway guest
  await call('POST', `wishes/${w.body.id}/question`, { text: 'Welche Höhe, Gerda?' });
  const pj = (await call('POST', 'projects', { name: 'Gift', person: 'Erna Beispiel', notes: 'Adresse: Weg 1' })).body;
  const printRes = (await call('POST', 'prints', { name: 'Vase', date: '2026-12-01', person: 'Erna Beispiel', notes: 'für Weg 1', grams: 10, duration_s: 600,
    project_id: pj.id })).body;
  const spool = (await call('POST', 'spools', { manufacturer: 'Test', material: 'PLA', color: 'Rot', weight_g: 1000, lent_to: 'Erna Beispiel' })).body;
  // Review run 7, A1-712: also the queue (reminder item from the request) and the trash (deleted print, deleted spool)
  ok((await call('POST', `wishes/${w.body.id}/plan`, {})).status === 200, 'Wunsch als Merkposten in die Warteschlange');
  const way = (await call('POST', 'prints', { name: 'Weg', date: '2026-12-01', person: 'Erna Zwei', notes: 'Oma', grams: 1, duration_s: 60 })).body;
  const waySpool = (await call('POST', 'spools', { manufacturer: 'T', material: 'PLA', color: 'Blau', weight_g: 1000, lent_to: 'Erna Drei' })).body;
  ok((await call('DELETE', `prints/${way.id}`)).status === 200 && (await call('DELETE', `spools/${waySpool.id}`)).status === 200, 'Druck und Rolle im Papierkorb');
  const key = (await call('POST', 'interface/keys', { name: 'dashboard', rights: 'read' })).body.key;
  ok(!!key, 'API-Leseschlüssel angelegt');
  const withKey = async (p) => (await fetch(`${s.H}/api/${p}`, { headers: { authorization: `Bearer ${key}` } })).json();

  // sec13b-8: the spool also inside a goods receipt and a batch: every answer hides the borrower, not only the spool routes
  const pool = new DatabaseSync(path.join(s.data, 'layerholm.db'));
  pool.prepare("INSERT INTO purchases (id, date, shop) VALUES (901, '2026-12-01', 'Shop')").run();
  pool.prepare("UPDATE spools SET purchase_id = 901, lot = 'L1' WHERE id = ?").run(spool.id);
  pool.close();
  const nested = ['purchases/901/items', 'stockplus/batch?lot=L1'];
  for (const route of nested) ok(/Erna Beispiel/.test(JSON.stringify((await call('GET', route)).body)), `Gegenprobe: Admin sieht in GET ${route} den Namen`);
  const telltale = /gerda|Oma|Erna|Höhe|Weg 1/i;
  // A1-712: one rule for all paths – every read path that shows prints, projects, queue or trash
  const ways = ['prints', `prints?id=${printRes.id}`, `prints?pj=${pj.id}`, 'prints?f=Vase', `prints/${printRes.id}/events`, `projects/${pj.id}`, 'projectsummary',
    `projectsummary?id=${pj.id}`, 'projectsummary?q=Gift&limit=10', 'planned', `planned?project_id=${pj.id}`, 'trash', 'insights', 'glance', ...nested];
  for (const [who, retrieve] of /** @type {const} */ ([['Nur ansehen', async (p) => (await call('GET', p, undefined, 'v')).body], ['API-Leseschlüssel', withKey]])) {
    const ws = await retrieve('wishes');
    const entry = ws.items && ws.items.find((x) => x.id === w.body.id);
    const numbered = `Druckwunsch ${w.body.id}`;
    ok(entry && entry.title === numbered && entry.qty === 2 && entry.color === 'Rot', `${who}: Wunsch mit Nummer statt Titel, Anzahl, Farbe`);
    ok(entry && !telltale.test(JSON.stringify(entry)) && !('messages' in entry) && !('user_name' in entry),
      `${who}: ohne Gastname, Notiz, Nachrichten (${JSON.stringify(entry).slice(0, 120)})`);
    const projects = await retrieve('projects');
    const p = (Array.isArray(projects) ? projects : projects.items || []).find((x) => x.id === pj.id);
    ok(p && p.name === 'Gift' && !('person' in p) && !('notes' in p), `${who}: Projekt ohne „für wen“ und Notizen`);
    // Traceability without the who-for field and note, spool only marked as lent (K8-02)
    const trace = await retrieve(`traceback/${printRes.id}`);
    ok(trace.print && trace.print.name === 'Vase' && !telltale.test(JSON.stringify(trace)),
      `${who}: Rückverfolgung ohne „für wen“ und Notiz (${JSON.stringify(trace.print).slice(0, 90)})`);
    const spools = await retrieve('spools');
    const r1 = (Array.isArray(spools) ? spools : spools.items || []).find((x) => x.id === spool.id);
    ok(r1 && r1.lent_to === LENT_OUT, `${who}: Rolle nur „verliehen“, ohne Namen (${r1 && r1.lent_to})`);
    const single = await retrieve(`spools/${spool.id}`);
    ok(single.lent_to === LENT_OUT && single.lent_to !== 'Erna Beispiel', `${who}: Einzelabruf der Rolle ohne Namen`);
    await waysCheck(who, retrieve, ways, telltale);
    const lent = await retrieve('stockplus/lent');
    ok(Array.isArray(lent) && !telltale.test(JSON.stringify(lent)), `${who}: Liste „verliehen“ ohne Namen`);
  }
  ok((await call('GET', `traceback/${printRes.id}`)).body.print.notes === 'für Weg 1', 'Gegenprobe: Admin sieht die Notiz in der Rückverfolgung');
  ok((await call('GET', `spools/${spool.id}`)).body.lent_to === 'Erna Beispiel', 'Gegenprobe: Admin sieht, an wen verliehen');
  const workshop = (await call('GET', 'wishes')).body.items.find((x) => x.id === w.body.id);
  ok(workshop.user_name === 'gerda' && /Oma/.test(workshop.note) && workshop.messages.length >= 1, 'Gegenprobe: Admin sieht Name, Notiz, Verlauf');
  ok(workshop.title === 'Vase', 'Gegenprobe: Admin sieht den Titel');
  const pjAdmin = (await call('GET', `projects/${pj.id}`)).body;
  ok(pjAdmin.person === 'Erna Beispiel', 'Gegenprobe: Admin sieht „für wen“ am Projekt');
  const adminSees = await Promise.all(['prints', `prints?pj=${pj.id}`, `projectsummary?id=${pj.id}`].map(async (p) => JSON.stringify((await call('GET', p)).body)));
  ok(adminSees.every((t) => /Weg 1/.test(t)), 'Gegenprobe: Admin sieht die Notizen in Druckliste und Projektübersicht (die Wege oben sind nicht leer)');
  // Review run 9, A9b-05: printer IP address and serial number not for view-only users and API read keys (test values, no printer)
  const db = new DatabaseSync(path.join(s.data, 'layerholm.db'));
  db.prepare("UPDATE printers SET ip = '192.0.2.10', serial = 'TESTSN0001'").run();
  db.close();
  const address = /192\.0\.2\.10|TESTSN0001/;
  ok(!address.test(JSON.stringify((await call('GET', 'printers', undefined, 'v')).body)), 'A9b-05: Nur ansehen sieht keine Drucker-IP/Seriennummer');
  ok(!address.test(JSON.stringify(await withKey('printers'))), 'A9b-05: API-Leseschlüssel sieht keine Drucker-IP/Seriennummer');
  ok(address.test(JSON.stringify((await call('GET', 'printers')).body)), 'Gegenprobe: Admin sieht IP und Seriennummer');
  // Review run 11, a11c-x2: no server paths of the library for view-only users (storage location, inbox folder, linked folders)
  const pathKey = ['lib_path', 'inbox_path', 'dir', 'default_dir', 'sources'];
  for (const route of ['library', 'library/settings']) {
    const reader = (await call('GET', route, undefined, 'v')).body;
    ok(pathKey.every((k) => !(k in reader)), `a11c-x2: Nur ansehen sieht in GET ${route} keinen Serverpfad (${Object.keys(reader).join(',')})`);
    const chef = (await call('GET', route)).body;
    ok(pathKey.some((k) => k in chef), `Gegenprobe: Admin sieht in GET ${route} die Pfade`);
  }
} catch (err) {
  ok(false, `Abbruch: ${err.message}`);
} finally {
  s.stop();
}

/**
 * Retrieve every read path: response present (no error) and without personal data.
 * @param {string} who role for the message
 * @param {(p: string) => Promise<any>} retrieve GET as this role
 * @param {string[]} ways paths after /api/
 * @param {RegExp} telltale personal data from the test setup
 * @returns {Promise<void>}
 */
async function waysCheck(who, retrieve, ways, telltale) {
  for (const way of ways) {
    const answer = JSON.stringify(await retrieve(way));
    const hit = answer.match(telltale);
    const place = hit ? ` (…${answer.slice(Math.max(0, hit.index - 50), hit.index + 30)}…)` : '';
    ok(!hit && !/"error"/.test(answer), `${who}: GET ${way} ohne Personenangaben${place}`);
  }
}
