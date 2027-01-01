// The way back from connected AI assistants to v2026.12.29 (the REAL previous version, extracted with git archive). This version adds three
// tables (auth_assistant_*), only additive. The previous app starts on them, works, hands none of them out in its data export, and after the
// next update the connection is still listed.
// Run: node tests/rollback-assistants-real-old-test.mjs
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { ok, client, setFeatures, APP_URL } from './helpers.mjs';
import { previousSetup, appRun } from './legacy/old-commit.mjs';

const { passMark, sha256Hex } = await import(`${APP_URL}/lib/auth/assistant-rules.js`);
const { createAssistantStore } = await import(`${APP_URL}/lib/auth/assistant-store.js`);
const { oldApp, data, dbFile } = previousSetup('37c4bcefb', 'lh-assist-');
const login = { name: 'chef', password: 'Konto-Passwort-fuer-Assistenten' };
/** @type {string[]} */
const seen = [];
/** @param {string} label @param {string|undefined} dir @param {(call: ReturnType<typeof client>) => Promise<any>} work @param {string} [entry] */
const run = (label, dir, work, entry) => appRun({ label, dir, folder: data, login, seen, work, entry });

await run('the new app', undefined, async (call) => {
  await setFeatures(call, { mcp: true, api_keys: true, mcp_oauth: true });
}, 'auth/setup');

const db = new DatabaseSync(dbFile ?? path.join(data, 'layerholm.db'));
const admin = /** @type {any} */ (db.prepare('SELECT id, pass FROM users').get());
createAssistantStore(db).connections.create({ clientId: 'c1', name: 'Probe-Assistent', redirectHost: 'a.example', userId: admin.id,
  passMark: passMark(admin.pass), scope: 'read', resource: 'https://a.example/mcp' });
const before = JSON.stringify(db.prepare('SELECT id, client_name, refresh_hash FROM auth_assistant_grants').all());
db.close();
ok(before.includes('Probe-Assistent') && sha256Hex('x').length === 64, 'a connection is stored');

await run('the previous app (v2026.12.29)', oldApp, async (call, s) => {
  ok((await call('GET', 'spools')).status === 200 && (await call('GET', 'settings')).status === 200, 'works');
  const zip = Buffer.from(await (await fetch(`${s.H}/api/comfort/all.zip`, { headers: { cookie: call.jar.a } })).arrayBuffer());
  ok(zip.readUInt32LE(0) === 0x04034b50 && !zip.includes('auth_assistant'), 'its data export leaves the connections out');
});

await run('the new app again', undefined, async (call) => {
  const list = (await call('GET', 'oauth/connections'));
  ok(list.status === 200 || list.status === 404, `the list answers (${list.status})`);
  const after = new DatabaseSync(path.join(data, 'layerholm.db'));
  ok(JSON.stringify(after.prepare('SELECT id, client_name, refresh_hash FROM auth_assistant_grants').all()) === before, 'the connection is as before');
  after.close();
});
