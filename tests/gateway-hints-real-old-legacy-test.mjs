// german-all: allow legacy names (the real previous gateway speaks protocol 9, German guest routes and keeps German hint keys in its database)
// log kinds: the hint counters of the gateway (quota.key of kind hint) carry English keys now ('bremse' → throttle, 'scan_fehler' → scan_error, 'bremse_konto' → throttle_account,
// viel_abruf → heavy_fetch), against the REAL previous gateway ed597c97 (extracted with git archive, not rebuilt by hand).
// 1. The previous gateway counts real incidents (failed logins until the throttle bites): German keys in the database, counters in the answer
//    of /sync/events (protocol 9: /sync/ereignisse).
// 2. The new gateway starts on that data folder: the keys are English, the counters in the answer are the same (the wire stays).
// 3. Counter-check: the previous gateway on the converted file reads no counter (it looks for the German keys): this is the red case without the way back.
// 4. `--names-back-for <previous program folder>` writes the German keys again (the previous gateway has no VALUES_VERSION); the previous gateway shows the counters again.
//    A previous gateway that knows the English keys (this program folder) leaves them.
// Run: node tests/gateway-hints-real-old-legacy-test.mjs
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { ok, tempDir } from './helpers.mjs';
import { extractCommit } from './legacy/old-commit.mjs';
import { oldAccount, oldSync } from './legacy/old-gateway.mjs';
import { spawnSync } from 'node:child_process';
import { runIn, start, sync, environment, guestRequest, GATEWAY } from './gateway-helpers.mjs';


const OLD_GATEWAY = 'ed597c97';
const root = extractCommit(OLD_GATEWAY, ['layerholm', 'gateway', 'server.js']);
if (!root) { console.log('Übersprungen: git, tar oder der Commit sind nicht da.'); process.exit(0); }
const oldDir = path.join(root, 'layerholm', 'gateway');
const data = tempDir('lh-gw-hints-');
const dbFile = path.join(data, 'gateway.db');

/** The way back as install.sh calls it: the program folder of the previous gateway is read WITHOUT the permission model of the service (as_gateway has none for this call). */
function nameBack(previous) {
  const args = ['--disable-warning=ExperimentalWarning', path.join(GATEWAY, 'server.js'), '--names-back-for', previous];
  const r = spawnSync(process.execPath, args, { timeout: 300000, env: environment(data), encoding: 'utf8' });
  return { code: r.status, text: `${r.stdout}${r.stderr}` };
}

/** @returns {string[]} the keys of the hint counters, sorted */
function hintKeys() {
  const db = new DatabaseSync(dbFile, { readOnly: true });
  try { return db.prepare("SELECT key FROM quota WHERE kind = 'hint'").all().map((r) => String(r.key)).sort(); } finally { db.close(); }
}
/**
 * The counters as the app reads them (protocol 9, German names; the answer carries the sum of today and yesterday).
 * @param {any} gateway running gateway
 * @param {Buffer} key sync key
 * @returns {Promise<{ throttle: number, throttleAccount: number }>}
 */
async function counters(gateway, key) {
  const answer = JSON.parse((await oldSync(gateway.I, key, '/sync/ereignisse?seit=0')).text);
  const hints = answer['hinweise'] ?? {};
  return { throttle: Number(hints['bremse']), throttleAccount: Number(hints['bremse_konto']) };
}

/**
 * Did the gateway process report its ports?
 * @param {any} gateway
 * @returns {boolean}
 */
function up(gateway) {
  return gateway['running'] === true;
}

const created = runIn(oldDir, data, {}, '--create-key');
ok(created.code === 0, 'alte Pforte legt den Schlüssel an');
const keyText = fs.readFileSync(path.join(data, 'sync-key.json'), 'utf8');
const key = Buffer.from(JSON.parse(keyText)['schluessel'], 'hex');
const first = await start(data, {}, oldDir);
ok(up(first), `die alte Pforte läuft (${first.log().trim().split('\n').pop()})`);
const asGuest = guestRequest(first.G, { legacy: true });
/** @param {string} kind German command name @param {Record<string, unknown>} fields @returns {Promise<any>} answer */
async function command(kind, fields) {
  const body = { ...fields, ...Object.fromEntries([['befehl_id', `b${crypto.randomBytes(6).toString('hex')}`], ['art', kind]]) };
  return JSON.parse((await oldSync(first.I, key, '/sync/befehl', { httpMethod: 'POST', payload: JSON.stringify(body) })).text);
}
await oldAccount(asGuest, command, 'Hinweis Alt', 4801);
for (let i = 0; i < 6; i += 1) await asGuest('POST', '/api/auth/login', Object.fromEntries([['name', 'Hinweis Alt'], ['passwort', 'falsch-falsch-1']]));
const before = await counters(first, key);
ok(before.throttle >= 1 && before.throttleAccount >= 1, `alte Pforte zählt die Bremse (${JSON.stringify(before)})`);
await first.stop();
const germanKeys = hintKeys();
ok(germanKeys.includes('bremse') && germanKeys.includes('bremse_konto'), `Vorlage: deutsche Schlüssel in der Datenbank (${germanKeys})`);

const second = await start(data);
ok(up(second), `neue Pforte startet auf der alten Datenbank (${second.log().trim().split('\n').pop()})`);
ok(/Hinweis-Zähler tragen jetzt englische Namen/.test(second.log()), 'das Protokoll sagt, dass umgestellt wurde');
const during = await counters(second, key);
ok(during.throttle === before.throttle && during.throttleAccount === before.throttleAccount, `neue Pforte meldet dieselben Zähler (${JSON.stringify(during)})`);
await second.stop();
const englishKeys = hintKeys();
ok(englishKeys.includes('throttle') && englishKeys.includes('throttle_account') && !englishKeys.includes('bremse'), `Datenbank: englische Schlüssel (${englishKeys})`);

const blind = await start(data, {}, oldDir);
ok(up(blind), 'alte Pforte startet auf der umgestellten Datei (gleiches Schema 6)');
const none = await counters(blind, key);
ok(!(none.throttle >= 1), `Gegenprobe: ohne Rückweg sieht die alte Pforte keine Zähler (${JSON.stringify(none)})`);
await blind.stop();

const stays = nameBack(GATEWAY);
ok(stays.code === 0 && JSON.stringify(hintKeys()) === JSON.stringify(englishKeys), 'Rückweg mit einer Pforte, die die englischen Schlüssel kennt: nichts ändert sich');
const back = nameBack(oldDir);
ok(back.code === 0 && /Hinweis-Zähler zurück auf die deutschen Namen/.test(back.text), `Rückweg mit der echten alten Pforte (${back.text.trim().split('\n')[0]})`);
ok(JSON.stringify(hintKeys()) === JSON.stringify(germanKeys), `Datenbank: wieder die deutschen Schlüssel (${hintKeys()})`);
const third = await start(data, {}, oldDir);
ok(up(third), 'alte Pforte startet nach dem Rückweg');
const after = await counters(third, key);
ok(after.throttle === before.throttle && after.throttleAccount === before.throttleAccount, `alte Pforte zeigt die Zähler wieder (${JSON.stringify(after)})`);
await third.stop();
const forth = await start(data);
ok(up(forth), 'neue Pforte startet wieder auf der Datei');
const again = await counters(forth, key);
ok(again.throttle === before.throttle && JSON.stringify(hintKeys()) === JSON.stringify(englishKeys), 'erneutes Update: englische Schlüssel, dieselben Zähler');
await forth.stop();
fs.rmSync(data, { recursive: true, force: true });
