// german-all: allow legacy names (the old cookie and request header of a guest page from before the English names)
// Guest pages keep working across the update: the old cookie pforte_sitzung stays valid (answered with gateway_session) and the old header of the
// background poll is still understood. Old names in the data folder are refused now (gateway-pre-beta-real-old-legacy-test.mjs).
// Usage: node tests/gateway-old-names-legacy-test.mjs
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { ok, tempDir } from './helpers.mjs';
import { run, start, sync, guestRequest, accountPerCommand } from './gateway-helpers.mjs';

const data = tempDir('lh-gw-oldnames-');
run(data, {}, '--create-key');
const key = Buffer.from(JSON.parse(fs.readFileSync(path.join(data, 'sync-key.json'), 'utf8')).key, 'hex');
const s = await start(data);
const guest = guestRequest(s.G);
/** Sync command to the gateway. @param {string} kind @param {object} fields @returns {Promise<any>} */
const command = async (kind, fields) => JSON.parse((await sync(s.I, key, '/sync/command', {
  httpMethod: 'POST', payload: JSON.stringify({ command_id: `b${crypto.randomBytes(8).toString('hex')}`, kind: kind, ...fields }) })).text);
const cookie = await accountPerCommand(guest, command, 'Alt Gast', 4711);
const token = /gateway_session=([a-f0-9]{64})/.exec(cookie)?.[1] || '';
ok(!!token, 'Vorlage: ein Gast ist angemeldet');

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
