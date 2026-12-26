// Run 19 (N1 to N3, H1/N2 server side):
//  - a move or night package of 28.11. (marker with `art`) names what it does not contain, every package says that trash and change log stay,
//  - an unencrypted package with encryption on needs the explicit confirmation, on upload and from the NAS folder,
//  - the print export carries the note, export → import → export stays the same, a file without the column still gets the import mark.
// Call: node tests/move-old-notes-legacy-test.mjs
// german-all: allow legacy names (package markers of earlier versions and the German import mark)
import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { writePackage } from '../layerholm/lib/core/package-info.js';
import { ok, startServer, client, tempDir, waitUntil } from './helpers.mjs';
import { freshInstall } from './fresh-install.mjs';

const servers = [];
const PASSWORD = 'Passwort fuer die Sicherung 1', ACCOUNT = 'Konto-Passwort-fuer-Test-9';
const s = await startServer({});
servers.push(s);
const call = client(s.H);
await call('POST', 'auth/setup', { name: 'chef', password: ACCOUNT });
const work = tempDir('lh-move-old-');

/** A package of an old version: copy of the database, marker with `art`, no files. @param {string} art @returns {Promise<Buffer>} */
async function oldPackage(art) {
  const copy = path.join(work, `${art}.db`), target = path.join(work, `${art}.tar`);
  fs.rmSync(copy, { force: true });
  const db = new DatabaseSync(path.join(s.data, 'layerholm.db'));
  try { db.exec(`VACUUM INTO '${copy.replace(/'/g, "''")}'`); } finally { db.close(); }
  const out = fs.createWriteStream(target);
  await writePackage(out, { dbFile: copy, files: [], info: { art } });
  await new Promise((resolve) => out.end(resolve));
  return fs.readFileSync(target);
}
/** Upload a package into an app. @param {any} who client @param {string} base address @param {Buffer} data @param {Record<string, string>} [head] */
const upload = async (who, base, data, head = {}) => {
  const r = await fetch(`${base}/api/migration/import`, { method: 'POST', body: data, headers: { cookie: who.jar.a, origin: base, ...head } });
  return { status: r.status, body: await r.json() };
};
/** A new session after a restore. @returns {Promise<any>} */
const login = async () => { const c = client(s.H); await c('POST', 'auth/login', { name: 'chef', password: ACCOUNT }); return c; };

/** N1: old markers. */
async function oldMarkers() {
  const expected = { umzug: /enthielt nur die Datenbank/, nacht: /Nicht im Paket: Modell-Bibliothek/, komplett: /Nicht im Paket: die Dateien im Druckordner/ };
  for (const [art, note] of Object.entries(expected)) {
    const who = await login();
    const r = await upload(who, s.H, await oldPackage(art));
    ok(r.status === 200 && note.test(r.body.package_note || ''), `old ${art} package: says what is missing (${r.body.package_note || r.body.error})`);
    ok(/Papierkorb und Änderungsprotokoll übernimmt Layerholm aus dem Paket nicht\./.test(r.body.package_note || ''), `old ${art} package: trash and change log named`);
  }
}

/** N2: unencrypted package with encryption on, upload and NAS folder. */
async function plainWithEncryption() {
  let who = await login();
  await who('POST', 'backups', {});
  const made = fs.readdirSync(path.join(s.data, 'backups')).find((n) => /^layerholm-\d{4}-\d{2}-\d{2}\.tar$/.test(n));
  const plainName = 'layerholm-2026-01-01.tar'; // switching encryption on writes today's package anew
  fs.copyFileSync(path.join(s.data, 'backups', made), path.join(s.data, 'backups', plainName));
  const data = await oldPackage('umzug');
  await who('POST', 'backup-plan/encryption-setup', { password: PASSWORD, confirmed: true });
  const refused = await upload(who, s.H, data);
  ok(refused.status === 409 && /NICHT verschlüsselt/.test(refused.body.error), `upload without confirmation refused (${refused.status})`);
  ok((await upload(who, s.H, data, { 'x-plaintext-confirmed': '1' })).status === 200, 'upload with confirmation restored');
  await fromFolder(await login(), plainName);
}

/** The same package from the backup folder, like from the NAS: refused, then confirmed. @param {any} who client @param {string} name */
async function fromFolder(who, name) {
  /** Restore and wait for the end. @param {object} more */
  const nas = async (more) => {
    const started = await who('POST', 'migration/nas/restore', { local: true, name, kind: 'night', ...more });
    const token = started.body?.token ?? started.token;
    let state = {};
    await waitUntil(async () => {
      const r = await fetch(`${s.B}migration/nas/state?token=${token}`, { headers: { cookie: who.jar.a } });
      state = await r.json();
      return state.phase === 'done' || state.phase === 'error' || r.status !== 200;
    }, 30000, 100);
    return state;
  };
  const no = await nas({});
  ok(no.phase === 'error' && /NICHT verschlüsselt/.test(no.error), `NAS folder without confirmation refused (${no.phase} ${no.error})`);
  const yes = await nas({ 'plaintext_confirmed': true });
  ok(yes.phase === 'done', `NAS folder with confirmation restored (${yes.phase} ${yes.error})`);
}

/** N3: the note of a print survives export and import. */
async function notes() {
  const from = await freshInstall(servers), to = await freshInstall(servers), third = await freshInstall(servers);
  const texts = ['- Rand abschneiden\nzweite "Zeile"; mit Semikolon', '=1+1', 'importiert', null];
  texts.forEach((note, i) => from.db('INSERT INTO prints (name, date, duration_s, grams, notes) VALUES (?, ?, 3600, 5, ?)', `Teil ${i}`, `2026-03-0${i + 1}`, note));
  /** Import a print file into an app. @param {any} app @param {string} text */
  const load = async (app, text) => {
    const p = (await app.call('POST', 'import/file?name=drucke.csv&kind=prints', Buffer.from(text), 'a', 'application/octet-stream'));
    const preview = p.body ?? p;
    await app.call('POST', 'import/run', { token: preview.token, mapping: preview.mapping });
  };
  /** The print export of an app. @param {any} app @returns {Promise<string>} */
  const csv = async (app) => (await app.call.plain('GET', 'export/prints.csv')).text;
  const first = await csv(from);
  ok(first.split('\r\n')[0].endsWith(';Notiz'), 'the print export has the column "Notiz"');
  await load(to, first);
  const stored = to.db('SELECT notes FROM prints ORDER BY date').map((r) => r.notes);
  ok(JSON.stringify(stored) === JSON.stringify(texts), `notes come back exactly (${JSON.stringify(stored)})`);
  const again = await csv(to);
  ok(again === first, `export → import → export is the same\n${JSON.stringify(first)}\n${JSON.stringify(again)}`);
  await load(third, 'Datum;Name;Dauer h;Filamente\r\n2026-03-01;Alt;1;');
  ok(third.db('SELECT notes FROM prints')[0]?.notes === 'importiert', 'an older file without the column: the import mark');
}

try {
  await oldMarkers();
  await plainWithEncryption();
  await notes();
} finally {
  for (const server of servers) await server.stop();
}
