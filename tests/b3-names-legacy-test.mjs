// german-all: allow legacy names (this test uses old names as test data: aliases, old stored words and the way back)
// B3: English request and answer names of backup, move, package and receipt archive. Old request fields still work for a signed-in caller with
// the right role (table block "# B3" in lib/http/field-aliases.tsv), are counted under 'Mehr > Status > Alte Namen', and never pass a check.
// Answers carry the new names only. Passwords, keys and the recovery code appear nowhere (log, status, plan, settings, receipt archive answer).
// Counter-check: without the block "# B3" the old fields do nothing (red); with encryptionRequest/encryptionAnswer switched off the routes are red.
// Run: node tests/b3-names-legacy-test.mjs
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { ok, startServer, client, tempDir, setFeatures } from './helpers.mjs';

const PW = crypto.randomBytes(9).toString('hex');
const SAFE = `Sicher-${crypto.randomBytes(6).toString('hex')}-Passwort`;
const OLD_ANSWER_KEYS = ['zustand', 'seit', 'min_laenge', 'hat_code', 'warnung', 'verschluesselung', 'warnungen', 'platz', 'komplett', 'stufen', 'belege_nur_neue'];
const s = await startServer();
const call = client(s.H);
const dir = tempDir('lh-b3-');
const seen = /** @type {string[]} */ ([]);
/** @param {any} a answer of the client @returns {any} the same, remembered for the secrecy check */
const note = (a) => { seen.push(a.text || ''); return a; };
/** @param {string} old old field name @returns {Promise<number>} how often it was counted */
async function counted(old) {
  const list = (await call('GET', 'status')).body.legacy_use.api_paths;
  return list.filter((/** @type {any} */ p) => String(p.old).endsWith(`: ${old}`)).reduce((n, /** @type {any} */ p) => n + p.count, 0);
}
try {
  await call('POST', 'auth/setup', { name: 'chef', password: PW });
  await call('POST', 'users', { name: 'leser', password: PW, role: 'view' });
  await call('POST', 'auth/login', { name: 'leser', password: PW }, 'leser');

  // 1. Backup plan: old fields work, the answer has the new names only
  const plan = note(await call('PUT', 'backup-plan', { komplett: { time: '04:15' }, belege_nur_neue: true, stufen: { lokal: { daily: 3, weekly: 0, monthly: 0, yearly: 0 } } }));
  ok(plan.status === 200 && plan.body.complete?.complete?.time === '04:15', `PUT backup-plan mit alten Feldern wirkt (${plan.status} ${plan.text.slice(0, 100)})`);
  ok(plan.body.complete.receipts_only_new === true && plan.body.complete.levels.local.daily === 3, 'Stufen und „nur neue Belege“ übernommen');
  ok(!OLD_ANSWER_KEYS.some((k) => k in plan.body), `die Antwort trägt keinen alten Feldnamen (${Object.keys(plan.body).join(',')})`);
  const fresh = note(await call('PUT', 'backup-plan', { complete: { time: '05:30' } }));
  ok(fresh.status === 200 && fresh.body.complete.complete.time === '05:30', 'Gegenprobe: das neue Feld allein geht wie vorher');
  ok(await counted('komplett') >= 1 && await counted('stufen') >= 1, 'Status › Alte Namen zählt komplett und stufen');
  const both = note(await call('PUT', 'backup-plan', { komplett: { time: '06:00' }, complete: { time: '07:00' } }));
  ok(both.body.complete.complete.time === '07:00', 'alt und neu zugleich: neu gilt');

  // 2. Rights: the alias never opens a door
  ok((await call('PUT', 'backup-plan', { komplett: { time: '08:00' } }, 'leser')).status === 403, 'Rolle „Nur ansehen“: PUT backup-plan mit altem Feld bleibt verboten');
  ok((await call('POST', 'migration/nas/list', { lokal: true }, 'leser')).status >= 400, 'Rolle „Nur ansehen“: Umzug mit altem Feld bleibt verboten');
  const anon = client(s.H);
  ok((await anon('PUT', 'backup-plan', { komplett: { time: '08:00' } })).status === 401, 'anonym: PUT backup-plan mit altem Feld bleibt 401');
  ok((await anon('POST', 'migration/nas/list', { lokal: true })).status >= 400, 'anonym: Umzug mit altem Feld bleibt abgewiesen');

  // 3. Encryption: old request names, new answer names, no secret anywhere
  ok((await call('POST', 'backup-plan/encryption-setup', { passwort: 'kurz', bestaetigt: true })).status === 400, 'altes Feld passwort wirkt: zu kurzes Passwort abgelehnt');
  const on = note(await call('POST', 'backup-plan/encryption-setup', { passwort: SAFE, bestaetigt: true }));
  ok(on.status === 200 && on.body.state === 'active' && on.body.has_code === true && !('zustand' in on.body),
    `Einschalten mit alten Feldern, Antwort mit neuen Namen (${on.text.slice(0, 80)})`);
  const code = String(on.body.code || '');
  ok(await counted('passwort') >= 2 && await counted('bestaetigt') >= 1, 'Status › Alte Namen zählt passwort und bestaetigt');
  const chk = await call('POST', 'backup-plan/encryption-check', { password: SAFE });
  const wrong = await call('POST', 'backup-plan/encryption-check', { password: 'falsch falsch falsch' });
  ok(chk.status === 200 && wrong.status === 400, 'neues Feld password: richtig ok, falsch abgelehnt');
  const overview = note(await call('GET', 'backup-plan'));
  ok(overview.body.encryption?.state === 'active' && !('verschluesselung' in overview.body), 'Übersicht: encryption.state statt verschluesselung.zustand');

  // 4. Receipt archive: old request names, new answer names
  await setFeatures(call, { invoicing: true, customers: true, receipt_archive: true });
  const put = note(await call('PUT', 'receipt-archive', {
    ziel: 'own', target: dir, belege: { mode: 'manual', time: '02:30', day: 0 }, kunden: { mode: 'manual', time: '03:30', day: 0, keep: 2 } }));
  ok(put.status === 200 && put.body.destination === 'own' && put.body.receipts.mode === 'manual' && put.body.customers.keep === 2,
    `PUT receipt-archive mit alten Feldern (${put.text.slice(0, 100)})`);
  ok(!['ziel', 'belege', 'kunden'].some((k) => k in put.body) && !('belege' in (put.body.status || {})), 'Antwort ohne ziel/belege/kunden');
  const db = new DatabaseSync(path.join(s.data, 'layerholm.db'), { readOnly: true });
  const stored = JSON.parse(String(db.prepare("SELECT value FROM settings WHERE key = 'receipt_archive'").get()?.value || '{}'));
  db.close();
  const onlyNew = Object.keys(stored).every((k) => ['destination', 'target', 'user', 'domain', 'receipts', 'customers'].includes(k));
  ok(stored.destination === 'own' && stored.receipts?.mode === 'manual' && stored.customers?.keep === 2 && onlyNew,
    'gespeicherte Einstellung receipt_archive trägt die neuen Namen und Werte');
  ok((await call('POST', 'receipt-archive/run', { was: 'receipts' })).status < 300 && (await counted('was')) >= 1, 'POST run mit altem Feld was wirkt und wird gezählt');
  ok((await call('PUT', 'receipt-archive', { ziel: 'own', target: dir }, 'leser')).status === 403, 'Rolle „Nur ansehen“: Belegarchiv mit altem Feld bleibt verboten');

  // 5. Move routes: old fields work for the admin only
  const list = note(await call('POST', 'migration/nas/list', { lokal: true }));
  ok(list.status === 200, `Umzug: lokal wirkt für den Admin (${list.status} ${list.text.slice(0, 80)})`);
  ok((await call('POST', 'migration/nas/list', { local: true })).status === 200, 'Umzug: das neue Feld local geht wie vorher');
  ok((await call('GET', 'migration/export?nur=db')).status === 200, 'Umzug: Query nur=db wirkt');

  // 6. Secrets: nowhere in what the app says
  const plans = [note(await call('GET', 'backup-plan')), note(await call('GET', 'status')), note(await call('GET', 'receipt-archive')), note(await call('GET', 'settings'))];
  const everything = seen.join('\n') + plans.map((p) => p.text).join('\n') + s.log();
  ok(!everything.includes(SAFE), 'das Passwort der Sicherung erscheint in keiner Antwort und in keinem Log');
  ok(!code || !everything.replace(on.text, '').includes(code), 'der Wiederherstellungscode erscheint nur in der einen Antwort beim Einschalten');
  const logDir = path.join(s.data, 'log');
  const inFiles = fs.existsSync(logDir) && fs.readdirSync(logDir).some((f) => fs.readFileSync(path.join(logDir, f), 'utf8').includes(SAFE));
  ok(!inFiles, 'auch nicht in Logdateien im Datenordner');
} finally { await s.stop(); }
