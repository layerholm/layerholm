// german-all: allow legacy names (the real previous gateway speaks the German names: protocol 9, German guest routes, German database)
// R32 E1b3: the English database of the gateway against the REAL previous gateway (git commit OLD_GATEWAY, extracted from the repository, not rebuilt by hand).
// 1. The previous gateway creates guests, a wish, messages and a file row. 2. The new gateway starts on that data folder and converts the database
// (copy before, English names, English values); the guest is still logged in and sees the wish. 3. The previous gateway on the converted file must refuse
// to start (schema too new) and must not change a byte. 4. `--names-back` converts it back; the previous gateway starts again and shows guests,
// wishes, messages and the file row. Counter-check: without `--names-back` the previous gateway stays locked out (step 3).
// Usage: node tests/gateway-names-real-old-legacy-test.mjs
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { ok, tempDir } from './helpers.mjs';
import { extractCommit } from './legacy/old-commit.mjs';
import { oldAccount, oldSync } from './legacy/old-gateway.mjs';
import { run, runIn, start, sync, guestRequest, GATEWAY } from './gateway-helpers.mjs';

/** The last commit whose gateway still has the German database (schema 5). */
const OLD_GATEWAY = '07d2fcbf';

const root = extractCommit(OLD_GATEWAY, ['layerholm', 'gateway', 'server.js']);
if (!root) { console.log('Übersprungen: git, tar oder der Commit sind nicht da.'); process.exit(0); }
const oldDir = path.join(root, 'layerholm', 'gateway');
const data = tempDir('lh-gw-realold-');
const dbFile = path.join(data, 'gateway.db');

/** @returns {string[]} sorted table names of the database file (read only) */
function tables() {
  const db = new DatabaseSync(dbFile, { readOnly: true });
  try { return db.prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%'").all().map((r) => String(r.name)).sort(); } finally { db.close(); }
}
/** @param {string} sql @returns {any[]} rows (read only) */
function rows(sql) {
  const db = new DatabaseSync(dbFile, { readOnly: true });
  try { return db.prepare(sql).all(); } finally { db.close(); }
}
/** @returns {string} logical content of the file: schema version, tables, every row of every table (the bytes may change when a database is only opened) */
function content() {
  const db = new DatabaseSync(dbFile, { readOnly: true });
  try {
    const names = db.prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%' ORDER BY name").all().map((r) => String(r.name));
    const all = names.map((n) => [n, db.prepare(`SELECT * FROM ${n}`).all()]);
    return crypto.createHash('sha256').update(JSON.stringify([db.prepare('PRAGMA user_version').get(), all], (k, v) => (typeof v === 'bigint' ? Number(v) : v))).digest('hex');
  } finally { db.close(); }
}

// 1. the previous gateway makes the data
const created = runIn(oldDir, data, {}, '--create-key');
ok(created.code === 0, `alte Pforte legt den Schlüssel an (${created.text.trim().slice(0, 80)})`);
const key = Buffer.from(JSON.parse(fs.readFileSync(path.join(data, 'sync-key.json'), 'utf8')).schluessel, 'hex');
const first = await start(data, {}, oldDir);
ok(first.running, `alte Pforte läuft (${first.log().trim().split('\n').pop()})`);
const guest = guestRequest(first.G, { legacy: true });
/** Command of the app to the old gateway (German names, protocol 9). */
const command = async (kind, fields) => JSON.parse((await oldSync(first.I, key, '/sync/befehl', {
  httpMethod: 'POST', payload: JSON.stringify({ befehl_id: `b${crypto.randomBytes(8).toString('hex')}`, art: kind, ...fields }) })).text);
const cookie = await oldAccount(guest, command, 'Real Alt', 4712);
const wish = await guest('POST', '/api/wishes', { titel: 'Vase fürs Fenster', material: 'PLA', anzahl: 2, notiz: 'bitte glatt' }, cookie);
const ref = wish.data.ref || wish.data.wunsch?.ref;
ok(wish.status === 200 && ref, `Gast legt in der alten Pforte einen Wunsch an (${wish.status} ${wish.text.slice(0, 80)})`);
const message = await guest('POST', `/api/wishes/${ref}/nachricht`, { text: 'Kann das bis Freitag fertig sein?' }, cookie);
ok(message.status === 200, 'Gast schreibt eine Nachricht');
const body = JSON.stringify({ ref, stand: 'rueckfrage', nachricht: { text: 'Welche Farbe?', app_msg_id: 1 } });
  const state = await oldSync(first.I, key, '/sync/stand', { httpMethod: 'POST', payload: body });
ok(state.status === 200, `App setzt den Stand rueckfrage mit Nachricht (${state.text.slice(0, 60)})`);
await first.stop();
const old = new DatabaseSync(dbFile);
old.prepare(`INSERT INTO dateien (id, konto_id, wunsch_ref, name_original, groesse, sha256, scan_status, pfad, app_status, erzeugt_am)
  SELECT 'd-real-1', konto_id, ref, 'halter.stl', 10, 'abc', 'uebersprungen', 'p', 'geprueft', 9 FROM wuensche WHERE ref = ?`).run(ref);
old.close();
ok(tables().includes('wuensche') && tables().includes('konten') && !tables().includes('wishes'), 'Vorlage: die echte alte Pforte hat deutsche Tabellen');
const oldDigest = content();

// 2. the new gateway converts at the start
const second = await start(data);
ok(second.running, `neue Pforte startet auf der alten Datenbank (${second.log().trim().split('\n').pop()})`);
ok(/auf englische Namen umgestellt/.test(second.log()), 'das Protokoll sagt, dass umgestellt wurde');
const wishes = rows('SELECT ref, title, state, quantity FROM wishes');
ok(wishes.length === 1 && wishes[0].title === 'Vase fürs Fenster' && wishes[0].state === 'query' && wishes[0].quantity === 2, 'Wunsch: englische Spalten und Wert query');
const messages = rows('SELECT sender, text FROM messages ORDER BY id');
ok(messages.length === 2 && messages[0].sender === 'guest' && messages[1].sender === 'workshop', 'Nachrichten: sender guest und workshop');
ok(rows("SELECT original_name, scan_status, app_status FROM files WHERE id = 'd-real-1'")[0]?.scan_status === 'skipped', 'Dateizeile: Werte skipped und checked');
ok(fs.existsSync(`${dbFile}.before-names`), 'Kopie vor der Umstellung liegt da');
const list = await guestRequest(second.G)('GET', '/api/wishes', undefined, cookie.replace('pforte_sitzung', 'gateway_session'));
ok(list.status === 200 && JSON.stringify(list.data).includes('Vase fürs Fenster'), 'der Gast ist noch angemeldet und sieht seinen Wunsch');
await second.stop();

// 3. the previous gateway on the converted file: refuses, changes nothing (counter-check: this is the red case without the way back)
const converted = content();
const refused = runIn(oldDir, data, { GATEWAY_ENABLED: '1' });
ok(refused.code !== 0 || /aktualisieren|neuer|zu neu/i.test(refused.text), `alte Pforte lehnt die umgestellte Datei ab (${refused.text.trim().split('\n').pop()})`);
ok(content() === converted && converted !== oldDigest, 'die abgelehnte Datei bleibt inhaltlich unverändert (Schema 6, alle Zeilen gleich)');

// 4. the way back: the installers call `--names-back-for <program folder of the previous gateway>` and the gateway decides by the schema that
// folder knows (rbfix). A previous gateway that reads schema 6 leaves the file alone; the real previous one (schema 5) gets it converted back.
const stays = run(data, {}, '--names-back-for', GATEWAY);
const untouched = stays.code === 0 && /kennt Schema 6/.test(stays.text) && content() === converted;
ok(untouched, `--names-back-for mit einer Pforte, die Schema 6 kennt, ändert nichts (${stays.text.trim().split('\n').pop()})`);
const back = run(data, {}, '--names-back-for', oldDir);
ok(back.code === 0 && /zurück auf die deutschen Namen/.test(back.text), `--names-back-for mit der echten alten Pforte (${back.text.trim().split('\n').pop()})`);
const names = fs.readdirSync(data);
ok(names.includes('pforte.db') || names.includes('gateway.db'), 'die Datei ist da');
const backDb = names.includes('pforte.db') ? path.join(data, 'pforte.db') : dbFile;
const check = new DatabaseSync(backDb, { readOnly: true });
ok(check.prepare('PRAGMA user_version').get().user_version === 5 && Number(check.prepare('SELECT COUNT(*) n FROM wuensche').get().n) === 1, 'Schema 5, deutsche Tabellen');
ok(check.prepare('SELECT stand FROM wuensche').get().stand === 'rueckfrage', 'Wert rueckfrage wieder deutsch');
check.close();
if (backDb !== dbFile) fs.renameSync(backDb, dbFile); // the previous gateway of this commit still opens gateway.db
const third = await start(data, {}, oldDir);
ok(third.running, `die alte Pforte startet wieder (${third.log().trim().split('\n').pop()})`);
const again = await guestRequest(third.G, { legacy: true })('GET', '/api/wishes', undefined, cookie);
ok(again.status === 200 && JSON.stringify(again.data).includes('Vase fürs Fenster'), 'Gast: angemeldet, Wunsch da');
const detail = await guestRequest(third.G, { legacy: true })('GET', `/api/wishes/${ref}`, undefined, cookie);
ok(detail.status === 200 && detail.data.stand === 'rueckfrage' && (detail.data.nachrichten || []).length === 2, 'Wunsch mit zwei Nachrichten und Stand rueckfrage');
const eventsAnswer = await oldSync(third.I, key, '/sync/ereignisse?seit=0');
ok(eventsAnswer.status === 200 && JSON.parse(eventsAnswer.text).ereignisse.some((e) => e.art === 'wunsch_neu'), 'Ereignisse tragen wieder die deutschen Arten');
await third.stop();
fs.rmSync(data, { recursive: true, force: true });
