// german-all: allow legacy names (this test uses old names as test data: aliases, old stored words and the way back)
// Old API field names (R32 package P0c): an old body or query field is rewritten to the new one before the handler reads it, for a signed-in
// caller with the right role. An alias never passes a check (anonymous, other site, role "view", read-only API key, feature lock). Each use
// is counted for 'Mehr > Status > Alte Namen' and logged once per field and hour. The real table has no renames yet, so this test brings
// probe lines through LAYERHOLM_FIELD_ALIASES_FILE (tests only).
// Counter-check: without that file (= without the table) the same requests are refused or ignored; with fieldAliasBody switched off in
// lib/http/http-answer.js the first block is red.
// Run: node tests/field-aliases-test.mjs
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { ok, startServer, client, tempDir, waitUntil } from './helpers.mjs';

const probe = path.join(tempDir('lh-fieldalias-'), 'probe.tsv');
fs.writeFileSync(probe, [
  'POST accessories\tdesc_old\tdescription\tbody\tdauerhaft',
  'PUT settings\tui_old\tui\tbody\tuebergang',
  'GET storage/files\tkind_old\tkind\tquery\tuebergang',
  'POST spools/bulk\tfilter_old\tfilter\tdeep\tuebergang',
].join('\n'));
const PW = crypto.randomBytes(9).toString('hex');
const ITEM = { category: 'Zubehör', price: 1, date: '2026-11-01' };

/**
 * Names of the accessories as the admin sees them.
 * @param {ReturnType<typeof client>} call client
 * @returns {Promise<string[]>}
 */
async function accessoryNames(call) { return (await call('GET', 'accessories')).body.items.map((/** @type {any} */ x) => x.description); }

/**
 * Count of one old field on the status page.
 * @param {ReturnType<typeof client>} call client
 * @param {string} old name on the status page
 * @returns {Promise<number>}
 */
async function counted(call, old) {
  return (await call('GET', 'status')).body.legacy_use.api_paths.find((/** @type {any} */ p) => p.old === old)?.count ?? 0;
}

const s = await startServer({ env: { LAYERHOLM_FIELD_ALIASES_FILE: probe } });
const call = client(s.H);
try {
  await call('POST', 'auth/setup', { name: 'chef', password: PW });
  await call('POST', 'users', { name: 'leser', password: PW, role: 'view' });
  await call('POST', 'auth/login', { name: 'leser', password: PW }, 'leser');
  const FIELD = 'Feld POST accessories: desc_old';

  // 1. Old body field: same effect as the new one; both given: the new one wins; the answer carries the new names only
  const viaOld = await call('POST', 'accessories', { ...ITEM, desc_old: 'Schraube alt' });
  ok(viaOld.status === 201 || viaOld.status === 200, `POST mit altem Feld wird angenommen (${viaOld.status} ${viaOld.text.slice(0, 80)})`);
  ok((await accessoryNames(call)).includes('Schraube alt'), 'das alte Feld wirkte wie das neue (description gesetzt)');
  ok(!('desc_old' in viaOld.body), 'die Antwort trägt keinen alten Feldnamen');
  await call('POST', 'accessories', { ...ITEM, desc_old: 'Nicht diese', description: 'Schraube neu' });
  const names = await accessoryNames(call);
  ok(names.includes('Schraube neu') && !names.includes('Nicht diese'), 'alt und neu zugleich: neu gilt');
  const direct = await call('POST', 'accessories', { ...ITEM, description: 'Mutter' });
  ok(direct.status < 300 && (await accessoryNames(call)).includes('Mutter'), 'Gegenprobe: das neue Feld allein geht wie vorher');

  // 2. Count and log: old counted (2 uses above), new not; one log line for many uses
  ok(await counted(call, FIELD) === 2, `Status › Alte Namen zählt den alten Namen (${await counted(call, FIELD)})`);
  for (let i = 0; i < 3; i++) await call('POST', 'accessories', { ...ITEM, desc_old: `Wiederholung ${i}` });
  await waitUntil(() => /Altes API-Feld desc_old/.test(s.log()));
  const lines = (s.log().match(/Altes API-Feld desc_old \(POST accessories\)/g) || []).length;
  ok(lines === 1, `5 Aufrufe mit dem alten Feld: genau eine Logzeile je Stunde (${lines})`);
  ok(/bitte description verwenden/.test(s.log()), 'die Logzeile nennt den neuen Namen');

  // 3. PUT /api/settings: an old settings field passes the same checks as the new one
  const put = await call('PUT', 'settings', { ui_old: { features: { wishes: true } } });
  ok(put.status === 200, `PUT settings mit altem Feld (${put.status} ${put.text.slice(0, 80)})`);
  ok((await call('GET', 'settings')).body.ui.features.wishes === true, 'die Einstellung wurde gespeichert');

  // 4. Query field

  const plain = await call('GET', 'storage/files'), archived = await call('GET', 'storage/files?kind=archive');
  const viaQuery = await call('GET', 'storage/files?kind_old=archive');
  const same = viaQuery.status === archived.status && viaQuery.text === archived.text;
  ok(plain.status !== archived.status && same, `altes Query-Feld wirkt wie kind (${viaQuery.status} gegen ${archived.status})`);
  ok(await counted(call, 'Feld GET storage/files: kind_old') === 1, 'altes Query-Feld wird gezählt');

  // 5. Deep rule: inside a list
  const bulk = await call('POST', 'spools/bulk', { filter_old: { ids: [] } });
  ok(bulk.status !== 500, `tiefe Regel an der Sammelroute stürzt nicht (${bulk.status})`);

  // 6. An alias never passes a check
  const before = (await accessoryNames(call)).length, useBefore = await counted(call, FIELD);
  const viewer = await call('POST', 'accessories', { ...ITEM, desc_old: 'Leser' }, 'leser');
  ok(viewer.status === 403, `Rolle „Nur ansehen“ mit altem Feld: 403 (${viewer.status})`);
  await call('PUT', 'settings', { ui: { features: { api_keys: true } } });
  const readKey = (await call('POST', 'interface/keys', { name: 'nurlesen', rights: 'read' })).body.key;
  ok(typeof readKey === 'string', 'API-Schlüssel nur Lesen angelegt');
  /** Request with the read-only key. @param {string} m method @param {string} p path behind /api/ @param {any} body body @returns {Promise<number>} */
  const withKey = async (m, p, body) => (await fetch(`${s.H}/api/${p}`, { method: m, headers: { authorization: `Bearer ${readKey}`, 'content-type': 'application/json' },
    body: JSON.stringify(body) })).status;
  ok(await withKey('POST', 'accessories', { ...ITEM, desc_old: 'Schlüssel' }) === 403, 'API-Schlüssel nur Lesen, schreibende Route, altes Feld: 403');
  ok(await withKey('PUT', 'settings', { ui_old: { features: { wishes: false } } }) === 403, 'API-Schlüssel nur Lesen: PUT settings mit altem Feld 403');
  const anon = await fetch(`${s.H}/api/accessories`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ ...ITEM, desc_old: 'Anonym' }) });
  ok(anon.status === 401, `ohne Anmeldung mit altem Feld: 401 (${anon.status})`);
  const foreign = await fetch(`${s.H}/api/accessories`, { method: 'POST', headers: { 'content-type': 'application/json', cookie: call.jar.a, origin: 'http://fremd.example',
    'sec-fetch-site': 'cross-site' }, body: JSON.stringify({ ...ITEM, desc_old: 'Fremd' }) });
  ok(foreign.status === 403, `fremde Seite mit altem Feld: 403 (${foreign.status})`);
  ok((await accessoryNames(call)).length === before, 'keine der abgewiesenen Anfragen hat etwas angelegt');
  ok((await call('GET', 'settings')).body.ui.features.wishes === true, 'die abgewiesene Einstellung blieb unverändert');
  ok(await counted(call, FIELD) === useBefore, 'abgewiesene Anfragen werden nicht gezählt');
  // feature lock: switched off area answers 404 with the old field as with the new one
  await call('PUT', 'settings', { ui: { features: { accessories: false } } });
  const locked = await call('POST', 'accessories', { ...ITEM, desc_old: 'Gesperrt' }), lockedNew = await call('POST', 'accessories', { ...ITEM, description: 'Gesperrt' });
  ok(locked.status === 404 && lockedNew.status === 404, `Funktion aus: altes wie neues Feld 404 (${locked.status}, ${lockedNew.status})`);
  await call('PUT', 'settings', { ui: { features: { accessories: true } } });
} finally {
  await s.stop();
}

// Counter-check: the same server without the table does not know the old field
const t = await startServer();
const plain = client(t.H);
try {
  await plain('POST', 'auth/setup', { name: 'chef', password: PW });
  const r = await plain('POST', 'accessories', { ...ITEM, desc_old: 'Ohne Tabelle' });
  ok(r.status === 400 || !(await accessoryNames(plain)).includes('Ohne Tabelle'), `ohne Tabelle wirkt das alte Feld nicht (${r.status})`);
} finally {
  await t.stop();
}
