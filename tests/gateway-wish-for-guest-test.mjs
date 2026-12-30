// Wish for a guest (gateway/lib/wish-for-guest.js, command wish_for_guest, path /sync/wish-image) with the gateway as a real process: wish of the guest account with note,
// idempotency via the ID, limits (ten per day), blocked, expired and unknown account, emergency lock, image (loose, attached, only the guest's own),
// log without content. The real old gateway de46a934 is checked in gateway-wish-for-guest-legacy-test.mjs.
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { ok, tempDir } from './helpers.mjs';
import { run, sync, sendCommand, start, guestRequest, accountPerCommand } from './gateway-helpers.mjs';
import { png } from './gateway-images.mjs';
import { fromWire, toWire, wrapGuest, WIRE } from './wire-names.mjs';

process.env.GATEWAY_IMAGE_SCAN = '0';
const data = tempDir('lh-gateway-wf-');
run(data, {}, '--create-key');
const KEY = Buffer.from(JSON.parse(fs.readFileSync(path.join(data, 'sync-key.json'), 'utf8'))[WIRE.key], 'hex');
const s = fromWire(await start(data));
/** Now in seconds. */
function NOW() { return Math.floor(Date.now() / 1000); }
let counter = 0;

/** Command of the app (signed) to the internal port; answer with English keys. */
async function command(kind, fields = {}, base = s.I) {
  const r = await sendCommand(base, KEY, ++counter, kind, fields);
  return fromWire(r);
}
const guest = wrapGuest(guestRequest(s.G));
/** Create an account via an invitation; returns the cookie. */
const account = (name, ext) => accountPerCommand(guestRequest(s.G), (kind, fields) => sendCommand(s.I, KEY, ++counter, kind, fields), name, ext);
/** Row from the gateway database. */
function db(sql, ...v) {
  const d = new DatabaseSync(`${data}/gateway.db`, { readOnly: true });
  try { return d.prepare(sql).get(...v); } finally { d.close(); }
}
/** New ID of a form. */
function rid() { return crypto.randomBytes(8).toString('hex'); }
const PNG = png(4, 3);
/** Upload an image of the workshop. */
const upload = (ext, buf = PNG) => sync(s.I, KEY, `/sync/wish-image?ext_id=${ext}`, toWire({ method: 'PUT', requestBody: buf }));
const WISH = { title: 'Vase', material: 'PLA', quantity: 2, note: 'Bitte blau', purpose: null, link: null, wanted_by: null, colors: [{ name: 'Blau', hex: null }] };

try {
  if (!s.running) throw new Error(`Pforte startet nicht: ${s.log()}`);
  await command('features_set', toWire({ pickup: true, catalog: true, wishes: true, images: true }));
  const anna = await account('Anna', 2);
  await account('Bob', 3);

  // ---- whole path: wish of the guest account with note ----
  const id1 = rid();
  const r1 = await command('wish_for_guest', { ext_id: 2, request_id: id1, created_by: 'chef', image_ids: [], ...WISH });
  const ref = r1.data.result?.ref;
  ok(r1.status === 200 && /^[a-z2-7]{12}$/.test(ref), `Befehl legt den Wunsch an und nennt die Nummer (${r1.status} ${JSON.stringify(r1.data)})`);
  const list = await guest('GET', '/api/wishes', undefined, anna);
  const mine = list.data.wishes.find((w) => w.ref === ref);
  ok(mine && mine.title === 'Vase' && mine.entered_by_workshop === true && mine.quantity === 2 && mine.wishState === 'received',
    'Der Gast sieht den Wunsch mit dem Vermerk der Werkstatt');
  ok(mine.changeable === true, 'Der Gast darf den Wunsch ändern wie seinen eigenen');
  const detail = (await guest('GET', `/api/wishes/${ref}`, undefined, anna)).data;
  ok(detail.entered_by_workshop === true && detail.colors[0].name === 'Blau', 'Auch die Einzelansicht trägt den Vermerk und die Farbe');
  const own = await guest('POST', '/api/wishes', { title: 'Eigener', quantity: 1 }, anna);
  ok(own.status === 200 && !(await guest('GET', `/api/wishes/${own.data.ref}`, undefined, anna)).data.entered_by_workshop,
    'Gegenprobe: ein eigener Wunsch des Gasts hat keinen Vermerk');
  ok((await guest('POST', `/api/wishes/${ref}/message`, { text: 'Danke!' }, anna)).status === 200, 'Der Gast schreibt zum Wunsch eine Nachricht');
  const wd = (await guest('POST', `/api/wishes/${ref}/withdraw`, {}, anna)).status;
  ok([200, 404].includes(wd), 'Zurückziehen ist wie bei eigenen Wünschen erreichbar');

  // ---- Idempotency: the same ID results in the same wish ----
  const again = await command('wish_for_guest', { ext_id: 2, request_id: id1, created_by: 'chef', image_ids: [], ...WISH });
  ok(again.status === 200 && again.data.result?.ref === ref && db('SELECT COUNT(*) AS n FROM wishes').n === 2, 'Dieselbe Kennung: derselbe Wunsch, kein Doppel');
  const other = await command('wish_for_guest', { ext_id: 2, request_id: rid(), created_by: 'chef', image_ids: [], ...WISH });
  ok(other.data.result?.ref !== ref && db('SELECT COUNT(*) AS n FROM wishes').n === 3, 'Gegenprobe: eine neue Kennung ergibt einen neuen Wunsch');

  // ---- Checks ----
  /** Command with an error: rejected, with the reason, and nothing created. */
  const bad = async (fields, re, label) => {
    const before = db('SELECT COUNT(*) AS n FROM wishes').n;
    const r = await command('wish_for_guest', { ext_id: 3, request_id: rid(), created_by: 'chef', image_ids: [], ...WISH, ...fields });
    ok(r.status >= 400 && re.test(r.data.error || '') && db('SELECT COUNT(*) AS n FROM wishes').n === before, `${label} (${r.status} ${r.data.error})`);
  };
  await bad({ ext_id: 99 }, /gibt es im Gast-Zugang nicht/, 'Unbekanntes Konto wird abgelehnt, nichts angelegt');
  await bad({ ext_id: 'x' }, /./, 'Ungültige Kontonummer wird abgelehnt');
  await bad({ title: '' }, /./, 'Ohne Titel wird abgelehnt');
  await bad({ request_id: 'zu kurz!' }, /./, 'Ungültige Kennung wird abgelehnt');
  await bad({ created_by: 'a\nb' }, /./, 'Name mit Steuerzeichen wird abgelehnt');
  await command('account_block', { ext_id: 3 });
  await bad({}, /gesperrt/, 'Gesperrtes Konto bekommt keinen Wunsch');
  await command('account_release', { ext_id: 3 });
  const free = await command('wish_for_guest', { ext_id: 3, request_id: rid(), created_by: 'chef', image_ids: [], ...WISH });
  ok(free.status === 200, 'Gegenprobe: nach dem Freigeben bekommt Bob den Wunsch');
  const w = new DatabaseSync(`${data}/gateway.db`);
  w.prepare('UPDATE accounts SET expires_at = ?, permanent = 0 WHERE name = ?').run(NOW() - 10, 'Bob');
  w.close();
  await bad({}, /abgelaufen|gesperrt/, 'Abgelaufenes Konto bekommt keinen Wunsch');
  await command('account_permanent', { ext_id: 3, permanent: true });

  // ---- Limit: ten new wishes per day, as for the guest ----
  let last = null;
  for (let i = 0; i < 12; i++) last = await command('wish_for_guest', { ext_id: 2, request_id: rid(), created_by: 'chef', image_ids: [], ...WISH, title: `Menge ${i}` });
  ok(last.status === 429 || last.status === 409 || last.status === 400, `Die Grenze der Pforte gilt auch hier (${last.status} ${last.data.error})`);

  // ---- Image: upload loose, attached to the wish, only the own guest's ----
  const up = await upload(2);
  const up1 = JSON.parse(up.text);
  ok(up.status === 200 && typeof up1.image?.id === 'string', `Bild wird als loses Bild des Gasts abgelegt (${up.status} ${up.text.slice(0, 120)})`);
  ok((await upload(2, Buffer.from('kein Bild'))).status === 400 && (await upload(99)).status >= 400 && (await upload(2, Buffer.alloc(0))).status === 400,
    'Kein Bild, unbekanntes Konto und leerer Körper werden abgelehnt');
  await command('account_block', { ext_id: 3 });
  ok((await upload(3)).status === 409, 'Für ein gesperrtes Konto gibt es keinen Bildupload');
  await command('account_release', { ext_id: 3 });
  const bobImg = JSON.parse((await upload(3)).text).image.id;
  const foreign = await command('wish_for_guest', { ext_id: 2, request_id: rid(), created_by: 'chef', image_ids: [bobImg], ...WISH, title: 'Fremdes Bild' });
  ok(db('SELECT wish_ref FROM guest_images WHERE id = ?', bobImg).wish_ref === null && foreign.status >= 400,
    `Ein Bild eines anderen Gasts hängt nicht an Annas Wunsch (${foreign.status})`);
  const withImg = await command('wish_for_guest', { ext_id: 3, request_id: rid(), created_by: 'chef', image_ids: [bobImg], ...WISH, title: 'Mit Bild' });
  ok(withImg.status === 200 && db('SELECT COUNT(*) AS n FROM guest_images WHERE wish_ref = ?', withImg.data.result.ref)?.n === 1, 'Das Bild hängt am Wunsch des Gasts');

  // ---- Set note again (command wish_mark_workshop, after a gateway rebuild) ----
  const unmarked = own.data.ref;
  /** A wish from /sync/wish (both dialects) and its row from /sync/reconcile. */
  const syncView = async (r) => {
    const w = fromWire(JSON.parse((await sync(s.I, KEY, `/sync/wish?ref=${r}`)).text));
    const lines = Object.values(fromWire(JSON.parse((await sync(s.I, KEY, '/sync/reconcile?limit=500')).text))).find(Array.isArray) || [];
    return { wish: w['wish'] || w.wish, line: lines.find((z) => z.ref === r) };
  };
  const before = await syncView(unmarked);
  ok(!before.wish.entered_by_workshop && !before.line.entered_by_workshop, 'Gegenprobe: ein eigener Wunsch des Gasts hat im Sync keinen Vermerk');
  const viaCommand = await syncView(ref);
  ok(viaCommand.wish.entered_by_workshop === true && viaCommand.line.entered_by_workshop === true, 'Der Sync zeigt den Vermerk am Wunsch und in der Zeile des Abgleichs');
  const mark = await command('wish_mark_workshop', { refs: [unmarked, 'aaaaaaaaaaaa', ref] });
  ok(mark.status === 200 && mark.data.result?.marked === 1,
    `Befehl setzt den Vermerk nur, wo er fehlt, und nur an vorhandenen Wünschen (${mark.status} ${JSON.stringify(mark.data)})`);
  ok((await guest('GET', `/api/wishes/${unmarked}`, undefined, anna)).data.entered_by_workshop === true, 'Der Gast sieht den gesetzten Vermerk');
  const markTwice = await command('wish_mark_workshop', { refs: [unmarked] });
  ok(markTwice.status === 200 && markTwice.data.result?.marked === 0, 'Derselbe Befehl noch einmal ändert nichts');
  for (const refs of [[], 'x', ['zu kurz'], [ref, 5], Array.from({ length: 21 }, () => ref)]) {
    const r = await command('wish_mark_workshop', { refs });
    ok(r.status === 400, `Ungültige Nummern werden abgelehnt (${JSON.stringify(refs).slice(0, 30)}: ${r.status})`);
  }
  ok((await command('wish_mark_workshop', {})).status === 400, 'Ohne Nummern abgelehnt');
  const strangerMark = await fetch(`${s.I}/sync/command`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ 'command_id': 'b999-aaaaaaaa',
    'kind': 'wish_mark_workshop', refs: [ref] }) });
  ok(strangerMark.status === 401 || strangerMark.status === 403, `Ohne Signatur: abgelehnt (${strangerMark.status})`);
  const orphan = db('SELECT COUNT(*) AS n FROM workshop_wishes WHERE wish_ref = ?', 'aaaaaaaaaaaa').n;
  ok(orphan === 0, 'Für eine unbekannte Nummer entsteht keine Vermerk-Zeile');

  // ---- Emergency lock ----
  await command('emergency_lock', { on: true });
  const locked = await command('wish_for_guest', { ext_id: 3, request_id: rid(), created_by: 'chef', image_ids: [], ...WISH, title: 'Gesperrt' });
  ok(locked.status === 409 || locked.status >= 400, `Mit Notfall-Sperre kein Wunsch (${locked.status} ${locked.data.error})`);
  await command('emergency_lock', { on: false });

  // ---- Log: for whom, without names and content ----
  const logText = s.log();
  ok(/wish_for_guest ext_id=2 ref=\w+/.test(logText) && !/created_by|chef/.test(logText) && !logText.includes('Bitte blau') && !logText.includes('Vase'),
    'Protokoll nennt das Konto als Nummer, keinen Kontonamen und keine Inhalte');

  // ---- Counter-check: without a signature it does not work ----
  const unsigned = await fetch(`${s.I}/sync/command`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(toWire({ commandId: 'x',
    kind: 'wish_for_guest', ext_id: 2 })) });
  ok(unsigned.status === 401 || unsigned.status === 403, `Ohne Signatur: abgelehnt (${unsigned.status})`);
  const unsignedImg = await fetch(`${s.I}/sync/wish-image?ext_id=2`, { method: 'PUT', body: PNG });
  ok(unsignedImg.status === 401 || unsignedImg.status === 403, `Bildupload ohne Signatur: abgelehnt (${unsignedImg.status})`);
} finally {
  await s.stop();
}
