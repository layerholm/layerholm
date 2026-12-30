// Feature "pickup_reminder": finished wishes and projects nobody picked up show up after the set days, can be put off, are reported once without a
// name over the workshop's own way (a local ntfy stub), and nothing is deleted or sent to a guest. All data made up.
// Run: node tests/pickup-test.mjs
import crypto from 'node:crypto';
import http from 'node:http';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { ok, startServer, client, setFeatures } from './helpers.mjs';

const PW = crypto.randomBytes(9).toString('hex');
const S = await startServer(), api = client(S.H);
const db = new DatabaseSync(path.join(S.data, 'layerholm.db'));
/** Run SQL on the server's database. @param {string} text @param {...any} values @returns {any[]} */
const sql = (text, ...values) => db.prepare(text).all(...values);
/** The due matters. @param {string} [who] @returns {Promise<any>} */
const pickup = async (who) => (await api('GET', 'pickup', undefined, who)).body;
/** Make everything seen so far look ten days older. */
const age = () => sql("UPDATE settings SET value = REPLACE(value, ?, ?) WHERE key = 'pickup_state'", new Date().toISOString().slice(0, 10),
  new Date(Date.now() - 10 * 86400000).toISOString().slice(0, 10));
/** A wish and a project of the given stage. */
async function sample() {
  await api('POST', 'wishes', { title: 'Vasenhalter für Kim' });
  sql("UPDATE wishes SET status = 'printed', updated_at = '2026-01-01T10:00:00.000Z'");
  for (const name of ['Regal', 'Eigenes']) await api('POST', 'projects', { name });
  sql("UPDATE projects SET stage = 'finished', person = 'Kim' WHERE name = 'Regal'");
  sql("UPDATE projects SET stage = 'finished' WHERE name = 'Eigenes'");
}

try {
  await api('POST', 'auth/setup', { name: 'chef', password: PW });
  ok((await api('GET', 'pickup')).status === 404, 'ab Werk aus');
  await setFeatures(api, { pickup_reminder: true, wishes: true, projects: true, waiting_list: true });
  await sample();
  let d = await pickup();
  ok(d.days === 7 && d.items.length === 1 && d.items[0].kind === 'wish' && d.items[0].waited > 7, `alter Wunsch fällig, das Projekt zählt erst ab jetzt (${JSON.stringify(d)})`);
  age();
  d = await pickup();
  ok(d.items.map((x) => x.title).sort().join() === 'Regal,Vasenhalter für Kim', `Projekt für jemanden dabei, eigenes nicht (${d.items.map((x) => x.title)})`);
  ok((await api('PUT', 'pickup/days', { days: 30 })).body.items.length === 1, 'Frist 30 Tage: nur der alte Wunsch bleibt');
  ok((await api('PUT', 'pickup/days', { days: 0 })).status === 400 && (await api('PUT', 'pickup/days', { days: 'x' })).status === 400, 'Unsinn abgelehnt');
  await api('PUT', 'pickup/days', { days: 7 });

  await api('POST', 'users', { name: 'viewer', password: PW, role: 'view' });
  const viewer = client(S.H);
  await viewer('POST', 'auth/login', { name: 'viewer', password: PW });
  ok((await viewer('GET', 'pickup')).body.items.length === 0 && (await viewer('POST', 'pickup/later', { key: d.items[0].key })).status === 403, '„Nur ansehen“: nichts');

  const wish = d.items.find((x) => x.kind === 'wish');
  const list = (await api('GET', 'waiting')).body.items.filter((i) => i.source === 'pickup');
  ok(list.length === 2 && list.some((i) => i.link === `#wishes?id=${wish.id}`), `beide in „Wartet auf dich“, je einmal (${list.map((i) => i.link)})`);
  const away = (await api('POST', 'waiting/snooze', { key: `pickup:${wish.key}` })).body;
  ok(away.snoozed === 1 && !away.items.some((i) => i.key === `pickup:${wish.key}`), `„Später erinnern“ in der Liste: wie jeder Punkt gezählt (${away.snoozed})`);
  ok((await pickup()).items.length === 2, 'die Karte bleibt, die Liste verschiebt nur für das eigene Konto');
  await api('POST', 'users', { name: 'helper', password: PW, role: 'workshop' });
  const other = client(S.H);
  await other('POST', 'auth/login', { name: 'helper', password: PW });
  ok((await other('GET', 'waiting')).body.items.some((i) => i.key === `pickup:${wish.key}`), 'ein anderes Konto sieht den Punkt noch');
  const back = (await api('DELETE', 'waiting/snooze')).body;
  ok(back.snoozed === 0 && back.items.some((i) => i.key === `pickup:${wish.key}`), '„Jetzt zeigen“ holt ihn zurück');
  ok((await api('POST', 'pickup/later', { key: wish.key })).body.items.length === 1, '„Später erinnern“ auf der Karte: um die Frist');
  const project = (await pickup()).items[0];
  ok((await api('POST', 'pickup/later', { key: project.key })).body.items.length === 0, '„Später erinnern“ auf der Karte');
  ok((await api('POST', 'pickup/later', { key: project.key })).status === 404, 'nicht zweimal');

  sql("UPDATE wishes SET status = 'collected'");
  sql("UPDATE projects SET stage = 'delivered', handover = 'collected'");
  await pickup();
  ok(sql("SELECT value FROM settings WHERE key = 'pickup_state'")[0].value === '{}', 'abgeholt: auch der Merker ist weg');
  ok(sql('SELECT COUNT(*) AS n FROM wishes')[0].n === 1 && sql('SELECT COUNT(*) AS n FROM projects')[0].n === 2, 'nichts gelöscht');
} finally {
  db.close();
  await S.stop();
}
