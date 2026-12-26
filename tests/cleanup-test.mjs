// Clean up data with selection (item G, lib/core/cleanup.js, routes storage/dateien): list per kind, delete only after selection and
// confirmation, admin only, only inside the data folders, log, function can be switched off. Run: node tests/cleanup-test.mjs
// Control checks are noted at each check ("Gegenprobe"): without the safeguard the test would be red.
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { ok, startServer, client, setFeatures, tempDir } from './helpers.mjs';
import { TIMELAPSE_PRINT1, TIMELAPSE_NONE, PRINT_SHARE_FOLDER, PHOTO_PRINT1, OLD_STORAGE_PARTS, OLD_STORAGE_KINDS, OLD_STORAGE_FIELDS, OLD_STORAGE_KIND_FIELD,
  OLD_STORAGE_DELETED_FIELD } from './legacy/german-data.mjs';

const PW = crypto.randomBytes(9).toString('hex');
const data = tempDir('lh-cleanup-');
const OLD = Date.now() - 40 * 86400000;
/**
 * Create a file, optionally with an old modification date.
 * @param {string} folder Subfolder in the data folder (or absolute path)
 * @param {string} name file name
 * @param {number} bytes Size
 * @param {number} [mtime] Modification time (ms)
 * @returns {string} path
 */
function file(folder, name, bytes, mtime = Date.now()) {
  const dir = path.isAbsolute(folder) ? folder : path.join(data, folder);
  fs.mkdirSync(dir, { recursive: true });
  const p = path.join(dir, name);
  fs.writeFileSync(p, Buffer.alloc(bytes, 7));
  fs.utimesSync(p, mtime / 1000, mtime / 1000);
  return p;
}
/** Does the file exist (path relative to the data folder, with /)? @param {string} rel @returns {boolean} */
const da = (rel) => fs.existsSync(path.join(data, ...rel.split('/')));
const foreign = tempDir('lh-cleanup-foreign-');
const foreignFile = file(foreign, 'secret.mp4', 100);
file('timelapse', TIMELAPSE_PRINT1, 2000, OLD);      // belongs to print 1
file('timelapse', TIMELAPSE_NONE, 3000, OLD);      // belongs to nothing
file('timelapse', 'tmp-1', 10);                      // image folder of a running recording: a file instead of a folder, does not match the kind
fs.mkdirSync(path.join(data, 'timelapse', 'subfolder.mp4'), { recursive: true }); // folder with a video name: never listable
file('photos', PHOTO_PRINT1, 1500, OLD);
file('archive', 'holder.3mf', 4000, OLD);
file(`printfiles/${PRINT_SHARE_FOLDER}`, 'holder.3mf', 4000);             // also in the archive (young: the storage guard does not clear it away in the middle of the test)
file(`printfiles/${PRINT_SHARE_FOLDER}`, 'only-here.3mf', 500, OLD);       // only copy
file('queue', 'abc-open.3mf', 800, OLD);
file('queue', 'abc-free.3mf', 900, OLD);
for (const tag of ['01', '02', '03', '04', '05']) file('backups', `layerholm-2026-11-${tag}.tar`, 100, Date.UTC(2026, 10, Number(tag)));
file('backups', 'notizen.txt', 5, OLD);               // not a backup: never listable

const s = await startServer({ data });
const call = client(s.H);
try {
  await call('POST', 'auth/setup', { name: 'chef', password: PW });
  await call('POST', 'users', { name: 'worker', password: PW, role: 'workshop' });
  await call('POST', 'users', { name: 'viewer', password: PW, role: 'view' });
  await call('POST', 'auth/login', { name: 'worker', password: PW }, 'w');
  await call('POST', 'auth/login', { name: 'viewer', password: PW }, 'v');
  const pj = (await call('POST', 'projects', { name: 'Geschenk' })).body;
  const printRes = (await call('POST', 'prints', { name: 'Holder', date: '2026-12-01', duration_s: 60, items: [], project_id: pj.id })).body;
  const db = new DatabaseSync(path.join(s.data, 'layerholm.db'));
  db.prepare('UPDATE prints SET timelapse = ?, photo = ?, file_name = ? WHERE id = ?').run(TIMELAPSE_PRINT1, PHOTO_PRINT1, 'holder.3mf', printRes.id);
  db.prepare("INSERT INTO planned_prints (name, qty, created_at, done, file) VALUES ('Open holder', 1, '2026-12-01', 0, 'abc-open.3mf')").run();
  ok(printRes.id === 1, `Testdruck hat die Nummer 1 (${printRes.id})`);

  // ---- list ----
  const zr = (await call('GET', 'storage/files?kind=timelapse')).body;
  ok(zr.count === 2 && zr.bytes === 5000, `Zeitraffer: 2 Videos, 5000 Byte (nicht der Ordner „subfolder.mp4“, nicht „tmp-1“): ${zr.count}/${zr.bytes}`);
  const v1 = zr.entries.find((e) => e.id === TIMELAPSE_PRINT1), v9 = zr.entries.find((e) => e.id === TIMELAPSE_NONE);
  ok(v1 && v1.attached_to.length === 1 && /Druck 1 „Holder“ \(Projekt „Geschenk“\)/.test(v1.attached_to[0]) && v1.print_id === 1,
    `Video nennt Druck und Projekt (${v1 && v1.attached_to})`);
  ok(v9 && v9.attached_to.length === 0, 'Video ohne Druck hängt an nichts');
  const dd = (await call('GET', 'storage/files?kind=printfiles')).body;
  const onlyHier = dd.entries.find((e) => e.id === 'only-here.3mf'), imArchive = dd.entries.find((e) => e.id === 'holder.3mf');
  ok(onlyHier && onlyHier.attached_to.some((t) => /keine Kopie im Druckarchiv/.test(t)), 'Freigabe: einzige Kopie ist gekennzeichnet');
  ok(imArchive && imArchive.attached_to.length === 1 && /Druckdatei von Druck 1/.test(imArchive.attached_to[0]), 'Freigabe: Datei mit Kopie im Archiv nennt nur den Druck');
  const ws = (await call('GET', 'storage/files?kind=queue')).body;
  ok(ws.entries.find((e) => e.id === 'abc-open.3mf').attached_to[0].includes('Open holder') && ws.entries.find((e) => e.id === 'abc-free.3mf').attached_to.length === 0,
    'Warteschlange: offener Eintrag genannt, freie Datei nicht');
  const bk = (await call('GET', 'storage/files?kind=backups')).body;
  ok(['01', '02', '03', '04', '05'].every((t) => bk.entries.some((e) => e.id === `layerholm-2026-11-${t}.tar`)) && !bk.entries.some((e) => e.id === 'notizen.txt'),
    'Sicherungen: nur Sicherungsdateien aufgelistet (nicht notizen.txt)');
  const night = bk.entries.filter((e) => /^layerholm-\d{4}-\d{2}-\d{2}\.tar$/.test(e.id)).sort((a, b) => b.mtime - a.mtime);
  ok(night.length >= 5 && night.slice(0, 3).every((e) => e.protected) && night.slice(3).every((e) => !e.protected),
    'Sicherungen: genau die drei neuesten Nachtsicherungen sind geschützt');
  const media = bk.entries.find((e) => /medien/.test(e.id));
  ok(!media || media.protected, 'Sicherungen: das einzige Medienpaket ist geschützt');
  ok((await call('GET', 'storage/files?kind=no-such')).status === 400, 'unbekannte Art → 400');

  // ---- Permissions: admin only (reading too) ----
  for (const [who, name] of [['w', 'Werkstatt'], ['v', 'Nur ansehen']]) {
    ok((await call('GET', 'storage/files?kind=timelapse', undefined, who)).status === 403, `${name}: Liste → 403`);
    const r = await call('POST', 'storage/files', { kind: 'timelapse', ids: [TIMELAPSE_NONE] }, who);
    ok(r.status === 403, `${name}: Löschen → 403 (${r.status})`);
  }
  ok(da(`timelapse/${TIMELAPSE_NONE}`), 'Gegenprobe: nach den 403 ist die Datei noch da');

  // ---- Path check: nothing outside the list ----
  const bos = [`../../${path.basename(foreign)}/secret.mp4`, foreignFile, '..\\..\\x.mp4', 'subfolder.mp4', 'tmp-1', '../layerholm.db', ''];
  const r0 = await call('POST', 'storage/files', { kind: 'timelapse', ids: bos });
  ok(r0.status === 200 && r0.body.deleted === 0 && r0.body.skipped.length >= 6,
    `Pfade außerhalb/ungültig: nichts gelöscht (${r0.status}, ${r0.body.deleted}, übersprungen ${(r0.body.skipped || []).length})`);
  ok(fs.existsSync(foreignFile) && da('layerholm.db') && da('timelapse/subfolder.mp4'), 'Datei außerhalb, Datenbank und Ordner unversehrt');
  ok((await call('POST', 'storage/files', { kind: '../archive', ids: ['holder.3mf'] })).status === 400, 'erfundene Art → 400');
  ok((await call('POST', 'storage/files', { kind: 'timelapse', ids: TIMELAPSE_NONE })).status === 400, 'ids kein Array → 400');
  ok((await call('POST', 'storage/files', { kind: 'timelapse', ids: [] })).status === 400, 'leere Auswahl → 400');

  // ---- Confirmation: linked items only after confirmation ----
  const r1 = await call('POST', 'storage/files', { kind: 'timelapse', ids: [TIMELAPSE_PRINT1, TIMELAPSE_NONE] });
  ok(r1.status === 409 && r1.body.confirm_needed && r1.body.linked.length === 1 && r1.body.linked[0].id === TIMELAPSE_PRINT1, `ohne Bestätigung: 409 mit Liste (${r1.status})`);
  ok(da(`timelapse/${TIMELAPSE_PRINT1}`) && da(`timelapse/${TIMELAPSE_NONE}`), 'Gegenprobe: bei 409 ist nichts gelöscht, auch nicht das freie Video');
  const r2 = await call('POST', 'storage/files', { kind: 'timelapse', ids: [TIMELAPSE_NONE] });
  ok(r2.status === 200 && r2.body.deleted === 1 && r2.body.bytes === 3000 && !da(`timelapse/${TIMELAPSE_NONE}`), 'freies Video ohne Rückfrage-Bestätigung gelöscht');
  const r3 = await call('POST', 'storage/files', { kind: 'timelapse', ids: [TIMELAPSE_PRINT1], with_linked: true });
  ok(r3.status === 200 && r3.body.deleted === 1 && !da(`timelapse/${TIMELAPSE_PRINT1}`), 'verknüpftes Video nach Bestätigung gelöscht');
  /** Row of the test print from the database. @returns {any} */
  const line = () => db.prepare('SELECT name, timelapse, photo FROM prints WHERE id = ?').get(printRes.id);
  ok(line().timelapse == null, 'Verweis am Druck geleert (kein totes Video)');
  ok(line().name === 'Holder', 'Druck selbst bleibt');
  ok(r3.body.status && r3.body.status.parts && r3.body.status.parts.timelapse <= 10, 'Antwort enthält frischen Speicherstand (Zeitraffer fast leer)');
  const partKeys = Object.keys(r3.body.status.parts);
  const newParts = ['database', 'archive', 'photos', 'purchase_receipts', 'printfiles', 'timelapse'];
  const oldParts = OLD_STORAGE_PARTS;
  ok(newParts.every((k) => partKeys.includes(k)) && oldParts.every((k) => !partKeys.includes(k)), 'Speicherstand: Bereiche nur mit englischen Schlüsseln');

  // ---- photos, queue, release ----
  const f = await call('POST', 'storage/files', { kind: 'photos', ids: [PHOTO_PRINT1], with_linked: true });
  ok(f.body.deleted === 1 && line().photo == null, 'Foto gelöscht, Verweis am Druck geleert');
  const dq = await call('POST', 'storage/files', { kind: 'printfiles', ids: ['only-here.3mf'] });
  ok(dq.status === 409 && da(`printfiles/${PRINT_SHARE_FOLDER}/only-here.3mf`), `einzige Kopie in der Freigabe: erst nach Bestätigung (${dq.status} ${JSON.stringify(dq.body)})`);
  const wq = await call('POST', 'storage/files', { kind: 'queue', ids: ['abc-open.3mf'] });
  ok(wq.status === 409, 'offener Warteschlangen-Eintrag: Rückfrage nötig');
  ok((await call('POST', 'storage/files', { kind: 'queue', ids: ['abc-free.3mf'] })).body.deleted === 1, 'freie Warteschlangen-Datei ohne Rückfrage');

  // ---- backups: the newest stay ----
  const b = await call('POST', 'storage/files', { kind: 'backups', ids: [night[0].id, night[1].id, 'layerholm-2026-11-01.tar'], with_linked: true });
  ok(b.body.deleted === 1 && b.body.skipped.length === 2 && fs.existsSync(path.join(data, 'backups', night[0].id)) && !da('backups/layerholm-2026-11-01.tar'),
    `Sicherungen: geschützte bleiben, ältere gehen (${b.body.deleted}/${b.body.skipped.length})`);

  // ---- log ----
  const log = JSON.stringify((await call('GET', 'log?limit=200')).body);
  ok(/Aufräumen/.test(log) && log.includes(TIMELAPSE_PRINT1) && /chef/.test(log) && /mit Verknüpfung/.test(log), 'Protokoll: Art, Dateiname, Konto, Hinweis auf Verknüpfung');
  ok(!new RegExp(`${TIMELAPSE_NONE}.*mit Verknüpfung`).test(log), 'Gegenprobe: freie Löschung ohne Hinweis auf Verknüpfung');

  // ---- Old request fields (F3): `art` still applies, the response knows only the new names ----
  const oldQuery = await call('GET', `storage/files?${OLD_STORAGE_KIND_FIELD}=${OLD_STORAGE_KINDS[0][0]}`);
  ok(oldQuery.status === 200 && oldQuery.body.kind === 'timelapse' && typeof oldQuery.body.count === 'number' && Array.isArray(oldQuery.body.entries),
    `alte Abfrage ?art= gilt weiter, Antwort mit kind, count, entries (${oldQuery.status})`);
  // Old kind values (until 17.12.2026): still accepted, answered with the new key. Counter-check: without LEGACY_KINDS in lib/core/cleanup.js these are 400.
  for (const [old, now] of OLD_STORAGE_KINDS) {
    const answer = await call('GET', `storage/files?kind=${old}`);
    ok(answer.status === 200 && answer.body.kind === now, `alter Wert kind=${old} gilt weiter, Antwort sagt ${now} (${answer.status})`);
  }
  const oldNames = OLD_STORAGE_FIELDS;
  ok(!oldNames.some((n) => n in oldQuery.body) && !oldQuery.body.entries.some((/** @type {any} */ e) => oldNames.some((n) => n in e)),
    'Antwort trägt keinen alten Namen');
  const oldBody = await call('POST', 'storage/files', { [OLD_STORAGE_KIND_FIELD]: OLD_STORAGE_KINDS[0][0], ids: ['does-not-exist.mp4'] });
  ok(oldBody.status === 200 && oldBody.body.deleted === 0 && oldBody.body.skipped.length === 1 && oldBody.body.skipped[0].reason && !(OLD_STORAGE_DELETED_FIELD in oldBody.body),
    `alter Körper { art } gilt weiter, Antwort mit deleted, skipped, reason (${oldBody.status})`);

  // ---- can be switched off ----
  await setFeatures(call, { data_cleanup: false });
  const out = await call('GET', 'storage/files?kind=archive');
  ok(out.status === 404 && /ausgeschaltet/.test(String(out.body.error)), `Funktion aus: Liste → 404 (${out.status})`);
  const outL = await call('POST', 'storage/files', { kind: 'archive', ids: ['holder.3mf'], with_linked: true });
  ok(outL.status === 404 && da('archive/holder.3mf'), 'Funktion aus: Löschen → 404, Datei bleibt');
  ok((await call('GET', 'storage')).status === 200 && (await call('POST', 'storage/cleanup')).status === 200,
    'Funktion aus: Speicherstand und „Jetzt aufräumen“ bleiben erreichbar');
  await setFeatures(call, { data_cleanup: true });
  ok((await call('GET', 'storage/files?kind=archive')).status === 200, 'Funktion wieder an: Liste geht');
  db.close();
} finally {
  await s.stop();
  fs.rmSync(foreign, { recursive: true, force: true });
}
