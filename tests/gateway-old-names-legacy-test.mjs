// german-all: allow legacy names (old data folder names 'pforte.db', 'sync-schluessel.json', 'trennung.json', 'dateien' and the old cookie)
// R32 E1b: A gateway data folder with the old names ('pforte.db', 'sync-schluessel.json' with the field "schluessel", 'trennung.json', 'dateien/') starts with the new
// program, renames everything once, keeps all data and lets the guests stay logged in (cookie pforte_sitzung, answered with gateway_session). The way back
// (--names-back) restores the old names. Counter-check: the same checks fail against a data folder the new program has not touched (see `before`).
// Usage: node tests/gateway-old-names-legacy-test.mjs
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { ok, tempDir } from './helpers.mjs';
import { run, start, sync, guestRequest, accountPerCommand } from './gateway-helpers.mjs';

const data = tempDir('lh-gw-oldnames-');
/** The folder as the version before R32 E1b left it: build it with the new program, then give every file its old name. */
async function oldFolder() {
  run(data, {}, '--create-key');
  const key = Buffer.from(JSON.parse(fs.readFileSync(path.join(data, 'sync-key.json'), 'utf8')).key, 'hex');
  const s = await start(data);
  const guest = guestRequest(s.G);
  /** Sync command to the gateway. @param {string} kind @param {object} fields @returns {Promise<any>} */
  const command = async (kind, fields) => JSON.parse((await sync(s.I, key, '/sync/command', {
    httpMethod: 'POST', payload: JSON.stringify({ command_id: `b${crypto.randomBytes(8).toString('hex')}`, kind: kind, ...fields }) })).text);
  const cookie = await accountPerCommand(guest, command, 'Alt Gast', 4711);
  const token = /gateway_session=([a-f0-9]{64})/.exec(cookie)?.[1] || '';
  await s.stop();
  fs.mkdirSync(path.join(data, 'files'), { recursive: true });
  fs.writeFileSync(path.join(data, 'files', 'x.bin'), 'x');
  const pairs = [['gateway.db', 'pforte.db'], ['gateway.db-wal', 'pforte.db-wal'], ['gateway.db-shm', 'pforte.db-shm'],
    ['sync-key.json', 'sync-schluessel.json'], ['files', 'dateien']];
  for (const [from, to] of pairs) if (fs.existsSync(path.join(data, from))) fs.renameSync(path.join(data, from), path.join(data, to));
  fs.writeFileSync(path.join(data, 'trennung.json'), '{"ergebnis":"ok","geprueft_am":1}');
  const k = path.join(data, 'sync-schluessel.json');
  fs.writeFileSync(k, JSON.stringify({ version: 1, schluessel: key.toString('hex') })); // the old format: only "schluessel"
  return { key, token };
}

const { key, token } = await oldFolder();
/** @returns {string[]} sorted names in the data folder */
const names = () => fs.readdirSync(data).sort();
const before = names();
ok(before.includes('pforte.db') && before.includes('sync-schluessel.json') && before.includes('dateien') && before.includes('trennung.json'), 'Vorlage: alte Namen da');
ok(!before.includes('gateway.db') && !before.includes('sync-key.json'), 'Vorlage: keine neuen Namen');

// start with the old folder: names move, data stays, the old key (field "schluessel") still works
const s = await start(data);
ok(s.running, `Pforte startet mit altem Datenordner (${s.log().trim().split('\n').pop()})`);
const after = names();
ok(after.includes('gateway.db') && !after.includes('pforte.db'), 'Datenbank heißt jetzt gateway.db');
ok(after.includes('sync-key.json') && !after.includes('sync-schluessel.json'), 'Schlüsseldatei heißt jetzt sync-key.json');
ok(after.includes('files') && !after.includes('dateien') && after.includes('separation.json') && !after.includes('trennung.json'), 'Ordner files und separation.json');
ok(/„pforte\.db“ heißt jetzt „gateway\.db“/.test(s.log()), 'das Protokoll sagt, was umbenannt wurde');
ok(fs.readFileSync(path.join(data, 'files', 'x.bin'), 'utf8') === 'x', 'Inhalt des Ordners files bleibt');
const db = new DatabaseSync(path.join(data, 'gateway.db'), { readOnly: true });
ok(Number(db.prepare('SELECT COUNT(*) n FROM accounts').get().n) === 1, 'das Konto des Gasts ist noch da');
db.close();
const answer = await sync(s.I, key, '/sync/events?since=0');
ok(answer.status === 200, 'App-Anfrage mit dem Schlüssel aus der alten Datei: 200');

// the guest stays logged in with the old cookie; the answer carries the new cookie and deletes the old one
const old = await fetch(`${s.G}/api/auth/state`, { headers: { cookie: `pforte_sitzung=${token}`, 'x-guest-dialect': 'en2' } });
const oldBody = await old.json();
const setCookie = old.headers.getSetCookie().join('\n');
ok(oldBody.signed_in === true, 'alter Cookie pforte_sitzung gilt weiter (niemand wird abgemeldet)');
ok(new RegExp(`gateway_session=${token}`).test(setCookie) && /pforte_sitzung=;[^\n]*Max-Age=0/.test(setCookie), 'Antwort setzt den neuen Cookie und löscht den alten');
const now = await fetch(`${s.G}/api/auth/state`, { headers: { cookie: `gateway_session=${token}`, 'x-guest-dialect': 'en2' } });
ok((await now.json()).signed_in === true && !now.headers.getSetCookie().length, 'neuer Cookie gilt, ohne weiteres Setzen');
const wrong = await fetch(`${s.G}/api/auth/state`, { headers: { cookie: `pforte_sitzung=${'0'.repeat(64)}`, 'x-guest-dialect': 'en2' } });
ok((await wrong.json()).signed_in === false, 'ein alter Cookie mit falschem Wert meldet nicht an');
// a page from before the update marks its background poll with the old header: the poll does not keep the session awake
const sessions = new DatabaseSync(path.join(data, 'gateway.db'));
sessions.exec('UPDATE sessions SET last_seen = last_seen - 1000');
/** Newest last_seen of the sessions. @returns {number} */
const lastSeen = () => Number(sessions.prepare('SELECT MAX(last_seen) AS m FROM sessions').get().m);
const aged = lastSeen();
const own = { cookie: `gateway_session=${token}`, 'x-guest-dialect': 'en2' };
const poll = await fetch(`${s.G}/api/wishes`, { headers: { ...own, 'x-pforte-hintergrund': '1' } });
ok(poll.status === 200 && lastSeen() === aged, 'alter Kopf x-pforte-hintergrund: Hintergrundabfrage lässt last_seen stehen');
await fetch(`${s.G}/api/wishes`, { headers: own });
ok(lastSeen() > aged, 'Gegenprobe: eine gewöhnliche Anfrage setzt last_seen');
sessions.close();
await s.stop();

// a second start changes nothing
const again = await start(data);
ok(again.running && !/heißt jetzt/.test(again.log()), 'zweiter Start: nichts mehr umzubenennen');
await again.stop();

// both names present: the new one wins, the old one stays untouched
fs.writeFileSync(path.join(data, 'sync-schluessel.json'), 'ALT');
const both = run(data, {}, '--create-key');
ok(/„sync-schluessel\.json“ und „sync-key\.json“ beide/.test(both.text)
  && fs.readFileSync(path.join(data, 'sync-schluessel.json'), 'utf8') === 'ALT', 'beide Namen da: der neue gilt, der alte bleibt');
fs.rmSync(path.join(data, 'sync-schluessel.json'));

// the way back: old names again, then the migration finds them again
const back = run(data, {}, '--names-back');
const names2 = names();
ok(back.code === 0 && names2.includes('pforte.db')
  && names2.includes('sync-schluessel.json') && names2.includes('dateien') && !names2.includes('gateway.db'), 'Rückweg: alte Namen sind wieder da');
const fwd = run(data, {}, '--create-key');
ok(/heißt jetzt/.test(fwd.text) && names().includes('gateway.db'), 'danach zieht der nächste Start wieder um');
