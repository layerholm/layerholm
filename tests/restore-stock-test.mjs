// Restore and migration import keep the current state of accounts and invoices (decisions 01.12., audit run 7
// F7-1, F7-3/A1-713, J7-1): an invoice issued later together with payment and reminder stays, a since-deleted
// metrics key does not come back, and a deleted account does not return via the migration import of an own backup either.
// Only on an installation without accounts does the migration take over the accounts. Usage: node tests/restore-stock-test.mjs
import path from 'node:path';
import crypto from 'node:crypto';
import { DatabaseSync } from 'node:sqlite';
import { ok, startServer, client } from './helpers.mjs';

const s = await startServer();
const call = client(s.H);
const PW = crypto.randomBytes(9).toString('hex');
/**
 * Read or modify the database of the running app.
 * @template T
 * @param {string} data data folder
 * @param {(db: DatabaseSync) => T} fn
 * @returns {T}
 */
function withDb(data, fn) {
  const db = new DatabaseSync(path.join(data, 'layerholm.db'));
  try { return fn(db); } finally { db.close(); }
}
/**
 * Customer number counter (settings.customer_seq) and autoincrement of the customers table.
 * @param {string} data data folder
 * @returns {{ customers: number, seq: number }}
 */
function counterState(data) {
  return withDb(data, (db) => ({ customers: Number(JSON.parse(db.prepare("SELECT value FROM settings WHERE key = 'customer_seq'").get().value)),
    seq: Number(db.prepare("SELECT seq FROM sqlite_sequence WHERE name = 'customers'").get().seq) }));
}
const newest = async (/** @type {(m: string, p: string, b?: any) => Promise<any>} */ c) => (await c('POST', 'backups', {})).body[0].name;

try {
  await call('POST', 'auth/setup', { name: 'chef', password: PW });
  await call('POST', 'users', { name: 'shop', password: PW, role: 'workshop' });
  withDb(s.data, (db) => db.prepare("INSERT INTO settings (key, value) VALUES ('metrics_token', '\"old-secret\"')").run());
  const st = (await call('GET', 'settings')).body;
  await call('PUT', 'settings', { ui: { ...(st.ui || {}), features: { ...((st.ui || {}).features || {}), wishes: true, customers: true } } });
  const wish = (await call('POST', 'wishes', { title: 'Einzeln gelöscht' })).body;
  await call('POST', 'customers', { name: 'Kunde vor der Sicherung' });
  const before = await newest(call);
  // F6-1: customer after the backup: its number and ID must not be assigned again after the restore
  const customerTo = (await call('POST', 'customers', { name: 'Kunde nach der Sicherung' })).body;
  const counterTo = counterState(s.data);
  ok((await call('DELETE', `wishes/${wish.id}`)).status === 200, 'Wunsch einzeln gelöscht');

  // after the backup: invoice with payment and reminder, metrics key deleted, workshop account deleted
  withDb(s.data, (db) => {
    const inv = Number(db.prepare("INSERT INTO invoices (no, type, date, total, data) VALUES ('2026-900', 'invoice', '2026-12-01', 50, '{}')").run().lastInsertRowid);
    db.prepare("INSERT INTO payments (invoice_id, date, amount) VALUES (?, '2026-12-01', 20)").run(inv);
    db.prepare("INSERT INTO dunnings (invoice_id, level, date, pay_until, open_amount) VALUES (?, 1, '2026-12-01', '2026-12-15', 30)").run(inv);
    db.prepare("DELETE FROM settings WHERE key = 'metrics_token'").run();
  });
  const factory = (await call('GET', 'users')).body.users.find((u) => u.name === 'shop');
  ok((await call('DELETE', `users/${factory.id}`)).status === 200, 'Werkstatt-Konto gelöscht');

  const rs = await call('POST', `backups/${encodeURIComponent(before)}/restore`, {});
  ok(rs.status === 200, `ältere Sicherung zurückgespielt (${rs.status})`);
  const state = withDb(s.data, (db) => ({
    invoice: db.prepare("SELECT COUNT(*) AS n FROM invoices WHERE no = '2026-900'").get().n,
    payment: db.prepare('SELECT COUNT(*) AS n FROM payments').get().n, dunning: db.prepare('SELECT COUNT(*) AS n FROM dunnings').get().n,
    token: db.prepare("SELECT COUNT(*) AS n FROM settings WHERE key = 'metrics_token'").get().n,
    shopUsers: db.prepare("SELECT COUNT(*) AS n FROM users WHERE name = 'shop'").get().n,
    wish: db.prepare('SELECT COUNT(*) AS n FROM wishes WHERE id = ?').get(wish.id).n,
  }));
  ok(state.wish === 0, 'einzeln gelöschter Wunsch kommt nicht zurück (Löschliste)');
  ok(state.invoice === 1 && state.payment === 1 && state.dunning === 1, `später gestellte Rechnung, Zahlung und Mahnung bleiben (${JSON.stringify(state)})`);
  ok(state.token === 0, 'gelöschter Messwerte-Schlüssel bleibt gelöscht');
  ok(state.shopUsers === 0, 'gelöschtes Konto kommt nicht zurück');

  // move import of the own move package (accounts present): accounts stay current
  await call('POST', 'auth/login', { name: 'chef', password: PW });
  const counterAfter = counterState(s.data);
  ok(counterAfter.customers >= counterTo.customers && counterAfter.seq >= counterTo.seq,
    `F6-1: Kundenzähler und Autoincrement sinken beim Zurückspielen nicht (${JSON.stringify(counterTo)} → ${JSON.stringify(counterAfter)})`);
  const answerNew = await call('POST', 'customers', { name: 'Kunde nach dem Zurückspielen' });
  const customerNew = answerNew.body || {};
  ok(customerNew.id > customerTo.id && customerNew.customer_no > customerTo.customer_no,
    `F6-1: neuer Kunde bekommt weder Nummer noch ID des verschwundenen (${customerTo.customer_no}/${customerTo.id} → ${customerNew.customer_no}/${customerNew.id}`
    + `${customerNew.id ? '' : `, Antwort ${answerNew.status}: ${customerNew.error || ''}`})`);
  await call('POST', 'users', { name: 'shop2', password: PW, role: 'workshop' });
  const cookie = await (async () => { const r = await fetch(`${s.H}/api/auth/login`, { method: 'POST', headers: { 'content-type': 'application/json', origin: s.H },
    body: JSON.stringify({ name: 'chef', password: PW }) }); return (r.headers.get('set-cookie') || '').split(';')[0]; })();
  withDb(s.data, (db) => { // NAS copy and full backup are on, the restore must not lose them (BT9b-01)
    db.prepare('INSERT OR REPLACE INTO settings (key, value) VALUES (?, ?)').run('offsite', JSON.stringify({ enabled: true, target: '\\\\nas.invalid\\sich' }));
    db.prepare('INSERT OR REPLACE INTO settings (key, value) VALUES (?, ?)').run('complete_plan', JSON.stringify({ enabled: true }));
  });
  const pkg = Buffer.from(await (await fetch(`${s.H}/api/migration/export`, { headers: { cookie, origin: s.H } })).arrayBuffer());
  ok(pkg.length > 1000, `Umzugspaket geladen (${pkg.length} Byte)`);
  const w2 = (await call('GET', 'users')).body.users.find((u) => u.name === 'shop2');
  await call('DELETE', `users/${w2.id}`);
  const imp = await fetch(`${s.H}/api/migration/import`, { method: 'POST', headers: { cookie, origin: s.H, 'content-type': 'application/octet-stream' }, body: pkg });
  ok(imp.status === 200, `eigenes Umzugspaket eingespielt (${imp.status})`);
  ok(withDb(s.data, (db) => db.prepare("SELECT COUNT(*) AS n FROM users WHERE name = 'shop2'").get().n) === 0, 'Umzug-Import: gelöschtes Konto kommt nicht zurück');
  ok(withDb(s.data, (db) => JSON.parse(db.prepare("SELECT value FROM settings WHERE key = 'offsite'").get().value).enabled) === true,
    'BT9b-01: eigenes Paket in dieselbe Installation – NAS-Kopie bleibt an');

  // real migration to a new installation without accounts: accounts come along
  const fresh = await startServer();
  try {
    const r = await fetch(`${fresh.H}/api/migration/import`, { method: 'POST', headers: { origin: fresh.H, 'content-type': 'application/octet-stream' }, body: pkg });
    ok(r.status === 200, `Umzug auf leere Installation (${r.status})`);
    const names = withDb(fresh.data, (db) => db.prepare('SELECT name FROM users ORDER BY name').all().map((u) => u.name));
    ok(names.includes('chef') && names.includes('shop2'), `Konten aus dem Paket übernommen (${names.join(', ')})`);
    // BT9b-01: other installation → NAS copy and full backup off, notice until the owner switches them on again
    /** Read a setting. @param {string} k @returns {any} */
    const setting = (k) => withDb(fresh.data, (db) => JSON.parse(db.prepare('SELECT value FROM settings WHERE key = ?').get(k)?.value || 'null'));
    ok(setting('offsite')?.enabled === false && setting('complete_plan')?.enabled === false && setting('nas_after_migration'),
      `BT9b-01: nach dem Umzug NAS-Kopie und Komplettsicherung aus (${JSON.stringify([setting('offsite'), setting('complete_plan')])})`);
    ok(setting('offsite')?.target === '\\\\nas.invalid\\sich', 'BT9b-01: Ziel bleibt eingetragen (nur ausgeschaltet)');
    const nc = client(fresh.H);
    await nc('POST', 'auth/login', { name: 'chef', password: PW });
    const ueb = (await nc('GET', 'backup-plan')).body;
    ok((ueb.warnings || []).some((w) => /Nach dem Umzug/.test(w)), 'BT9b-01: Hinweis in der Sicherungs-Übersicht');
    // BT9c-01: refresh the test system (now with accounts) once more with the live package: stays off, notice stays
    const again = await nc('POST', 'migration/import', pkg, 'a', 'application/octet-stream');
    await nc('POST', 'auth/login', { name: 'chef', password: PW });
    ok(again.status === 200 && setting('complete_plan')?.enabled === false && setting('offsite')?.enabled === false && setting('nas_after_migration'),
      `BT9c-01: zweiter Import lässt NAS-Kopie und Komplettsicherung aus (${again.status}, ${JSON.stringify([setting('offsite'), setting('complete_plan')])})`);
    const an = await nc('PUT', 'offsite', { enabled: true, target: '\\\\nas.invalid\\sich' });
    ok(an.status === 200 && !setting('nas_after_migration'), `BT9b-01: Einschalten bestätigt, Hinweis weg (${an.status})`);
    // BT9b-01 rest: the test system now carries the installation_id of the live system; only the device ID (file, does not travel along)
    // recognizes the next live package as foreign and switches off again (before, the NAS copy stayed on and wrote to the live target)
    const info = JSON.parse(pkg.subarray(512, 512 + 4096).toString('utf8').split('\0')[0]); // identification file = first tar entry
    ok(/^[0-9a-f]{16}$/.test(info.device || ''), `BT9b-01: Paket trägt die Geräte-Kennung (${info.device})`);
    const third = await nc('POST', 'migration/import', pkg, 'a', 'application/octet-stream');
    await nc('POST', 'auth/login', { name: 'chef', password: PW });
    ok(third.status === 200 && setting('offsite')?.enabled === false && setting('nas_after_migration'),
      `BT9b-01: fremdes Paket nach Bestätigung – NAS-Kopie wieder aus (${third.status}, ${JSON.stringify(setting('offsite'))})`);
    ok(setting('device_id') !== info.device, 'BT9b-01: danach gilt wieder die eigene Geräte-Kennung');
  } finally { fresh.stop(); }
} catch (err) {
  ok(false, `Abbruch: ${err.message}`);
} finally {
  s.stop();
}
