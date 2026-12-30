// Feature "reprint_missing": parts lost by a failed or partly good print go back into the queue only on a yes, never twice; the entry keeps project,
// wish and price; a failed job leaves the entry open (nothing to add); the reprint arrives in the product stock. Fake Moonraker printer, made-up data.
// Run: node tests/reprint-test.mjs
import crypto from 'node:crypto';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { ok, client, setFeatures, waitUntil } from './helpers.mjs';
import { startTwoPrinterApp, statePolls } from './fake-moonraker.mjs';

const PW = crypto.randomBytes(9).toString('hex');
const { A, B, s, call, pA } = await startTwoPrinterApp(PW);
const db = new DatabaseSync(path.join(s.data, 'layerholm.db'));
/** Run SQL on the server's database. @param {string} text @param {...any} values @returns {any[]} */
const sql = (text, ...values) => db.prepare(text).all(...values);
const today = new Date().toISOString().slice(0, 10);
/** Open questions and notes. @returns {Promise<any>} */
const asked = async () => (await call('GET', 'reprints')).body;
/** Entries of the queue with this name. @param {string} name @returns {any[]} */
const entries = (name) => sql('SELECT * FROM planned_prints WHERE name = ?', name);
/** Answer the question of a print. @param {number} id @param {boolean} again */
const answer = (id, again) => call('POST', `reprints/${id}`, { again });

/** The printer prints Holder.gcode and ends in this state. @param {'complete'|'cancelled'} state @returns {Promise<number>} id of the ended job */
async function printOnce(state) {
  const seen = sql('SELECT COALESCE(MAX(id), 0) AS id FROM printer_jobs')[0].id;
  A.state = ''; A.progress = 0.4;
  ok(await waitUntil(() => sql("SELECT 1 FROM printer_jobs WHERE id > ? AND state = 'RUNNING'", seen).length > 0, 30000, 200), 'Drucker druckt');
  await statePolls(A);
  A.progress = null; A.state = state;
  const want = state === 'complete' ? 'FINISH' : 'FAILED';
  ok(await waitUntil(() => sql('SELECT 1 FROM printer_jobs WHERE id > ? AND state = ?', seen, want).length > 0, 30000, 200), `Auftrag ${want}`);
  return sql('SELECT MAX(id) AS id FROM printer_jobs')[0].id;
}

/** Record a print. @param {Record<string, any>} over @returns {Promise<number>} */
async function record(over) {
  const r = await call('POST', 'prints', { name: 'Holder', date: today, items: [], ...over });
  ok(r.status === 200 || r.status === 201, `Druck erfasst (${r.status} ${r.text.slice(0, 200)})`);
  return r.body.id;
}

/** Finished job, then rated "partly": the ticked entry gets its copy back. */
async function ticked() {
  const [entry] = entries('Holder');
  const job = await printOnce('complete');
  ok(await waitUntil(() => entries('Holder')[0].done === 1, 10000, 200), 'fertiger Druck hakt den Eintrag ab (wie bisher)');
  const lost = await record({ job_id: job, file_name: 'Holder.gcode', result: 'partial', parts_ok: 7, parts_total: 10 });
  const [q] = (await asked()).questions;
  ok(q?.print_id === lost && q.missing === 3 && q.total === 10, `Frage mit Zahl der fehlenden Teile (${JSON.stringify(q)})`);
  ok((await call('GET', 'waiting')).body.items.some((i) => i.source === 'reprint' && i.link === `#printer?t=queue&reprint=${lost}`), 'steht in „Wartet auf dich“');
  ok(entries('Holder')[0].done === 1, 'ohne Antwort ändert sich nichts');
  const viewer = client(s.H);
  await viewer('POST', 'auth/login', { name: 'viewer', password: PW });
  ok((await viewer('POST', `reprints/${lost}`, { again: true })).status === 403, '„Nur ansehen“ entscheidet nicht');
  const done = await answer(lost, true);
  ok(done.status === 200 && done.body.entry_id === entry.id && !done.body.file_missing, `derselbe Eintrag, mit Datei (${done.text})`);
  const after = entries('Holder');
  ok(after.length === 1 && after[0].done === 0 && after[0].project_id === entry.project_id, 'kein zweiter Eintrag, Projekt bleibt');
  const note = (await asked()).notes[entry.id];
  ok(note?.missing === 3 && note.total === 10, `Hinweis am Eintrag (${JSON.stringify(note)})`);
  ok((await answer(lost, true)).status === 409 && entries('Holder')[0].qty === 1, 'ein zweites Ja legt nichts dazu');
  ok((await asked()).questions.length === 0, 'Frage ist weg');
  ok(!(await call('GET', 'waiting')).body.items.some((i) => i.source === 'reprint'), 'auch aus „Wartet auf dich“');
}

/** A failed job does not tick: nothing to add, only the note on the entry. */
async function failedStaysOpen() {
  const [entry] = entries('Holder');
  const job = await printOnce('cancelled');
  await record({ name: 'Holder', job_id: job, file_name: 'Holder.gcode', result: 'failed', date: today, duration_s: 61 });
  const d = await asked();
  ok(d.questions.length === 0 && entries('Holder').length === 1 && entries('Holder')[0].done === 0, 'Fehldruck: der Eintrag ist noch offen, keine Frage');
  ok(!!d.notes[entry.id], 'am Eintrag steht der Hinweis');
  const good = await printOnce('complete');
  ok(await waitUntil(() => entries('Holder')[0].done === 1, 15000, 200), 'der Nachdruck hakt den Eintrag ab');
  await record({ job_id: good, file_name: 'Holder.gcode', result: 'good', duration_s: 62 });
  ok(Object.keys((await asked()).notes).length === 0, 'gut gedruckt: Hinweis weg');
}

/** No queue entry: a reminder without a file; "no" adds nothing. */
async function withoutEntry() {
  const lost = await record({ name: 'Frei', result: 'partial', parts_ok: 1, parts_total: 4 });
  const made = await answer(lost, true);
  ok(made.body.file_missing === false && entries('Frei').length === 1 && !entries('Frei')[0].file, 'von Hand erfasst: Eintrag, kein Hinweis auf eine Datei');
  const gone = await record({ name: 'Weg', file_name: 'Weg.gcode', result: 'failed' });
  ok((await answer(gone, true)).body.file_missing === true, 'Datei gehörte dazu und fehlt: Hinweis');
  ok((await call('DELETE', `prints/${gone}`)).status === 200, 'Probedruck wieder weg');
  ok((await asked()).notes[made.body.entry_id]?.missing === 3, 'mit Zahl');
  const other = await record({ name: 'Nein', result: 'failed' });
  ok((await answer(other, false)).status === 200 && entries('Nein').length === 0 && (await asked()).questions.length === 0, '„Nicht nachdrucken“: nichts, keine zweite Frage');
  const late = await record({ name: 'Alt', result: 'failed', date: '2026-01-01' });
  ok((await asked()).questions.every((q) => q.print_id !== late), 'alte Drucke werden nicht mehr gefragt');
}

/** A printed wish is open again while its parts are printed once more. */
async function wishStays() {
  await call('POST', 'wishes', { title: 'Vase' });
  const wish = sql("SELECT id FROM wishes WHERE title = 'Vase'")[0].id;
  const lost = await record({ name: 'Vase', result: 'partial', parts_ok: 1, parts_total: 2 });
  sql("INSERT INTO planned_prints (name, filaments, qty, done, created_at, wish_id) VALUES ('Vase', '[]', 1, 1, 'x', ?)", wish);
  sql("UPDATE wishes SET status = 'printed' WHERE id = ?", wish);
  const made = await answer(lost, true);
  ok(made.status === 200 && entries('Vase').length === 1 && entries('Vase')[0].wish_id === wish, 'Eintrag behält den Wunsch');
  ok(entries('Vase')[0].done === 0 && entries('Vase')[0].qty === 1, 'der erledigte Eintrag ist wieder offen, Menge bleibt');
  await call('GET', 'wishes');
  ok(sql('SELECT status FROM wishes WHERE id = ?', wish)[0].status === 'accepted', 'Wunsch ist wieder „angenommen“');
}

/** "No" keeps the wish where it is, but it reads what really exists: 7 of 10. A person can still close it. */
async function wishGivenUp() {
  await call('POST', 'wishes', { title: 'Hook', qty: 10 });
  const wish = sql("SELECT id FROM wishes WHERE title = 'Hook'")[0].id;
  await call('POST', `wishes/${wish}/plan`);
  const entry = sql('SELECT id FROM planned_prints WHERE wish_id = ?', wish)[0].id;
  sql("UPDATE planned_prints SET name = 'Hook' WHERE id = ?", entry);
  ok((await call('PUT', `planned/${entry}`, { done: true })).status === 200, 'alle 10 gedruckt');
  /** The wish as the workshop reads it. */
  const read = async () => (await call('GET', 'wishes')).body.items.find((w) => w.id === wish);
  ok((await read()).status === 'printed', 'Wunsch gedruckt');
  const lost = await record({ name: 'Hook', result: 'partial', parts_ok: 7, parts_total: 10 });
  ok((await answer(lost, false)).status === 200, '„Nicht nachdrucken“');
  const w = await read();
  ok(w.status === 'printed' && w.parts[0].done_qty === 7 && w.parts[0].given_up === 3, `7 von 10, weiter gedruckt (${w.status} ${JSON.stringify(w.parts)})`);
  await read();
  ok((await read()).parts[0].done_qty === 7, 'bleibt 7 nach erneutem Lesen');
  ok((await call('PUT', `wishes/${wish}`, { status: 'collected' })).status === 200, 'abholen geht');
  ok((await read()).parts[0].done_qty === 7, 'auch abgeholt: 7 von 10');
}

/** A reprint deleted from the queue leaves the pieces missing: the question comes back. */
async function deletedReprint() {
  const lost = await record({ name: 'Weg', result: 'partial', parts_ok: 2, parts_total: 5 });
  const made = await answer(lost, true);
  ok((await call('DELETE', `planned/${made.body.entry_id}`)).status === 200, 'Nachdruck aus der Warteschlange gelöscht');
  ok((await asked()).questions.some((q) => q.print_id === lost && q.missing === 3), 'die Frage kommt wieder');
  ok((await call('GET', 'waiting')).body.items.some((i) => i.source === 'reprint'), 'auch in „Wartet auf dich“');
  ok((await answer(lost, false)).status === 200 && (await asked()).questions.every((q) => q.print_id !== lost), '„Nicht nachdrucken“ beendet sie');
}

/** The reprint counts in the product stock, the lost pieces never do. */
async function stock() {
  await setFeatures(call, { product_stock: true });
  await call('POST', 'products', { name: 'Clip', auto_file: true });
  const product = sql("SELECT id FROM products WHERE name = 'Clip'")[0].id;
  await call('PUT', `products/${product}`, { name: 'Clip', auto_file: true });
  const variant = sql('SELECT id FROM product_variants WHERE product_id = ?', product)[0].id;
  const first = await record({ name: 'Clip 1', file_name: 'clip.3mf', result: 'partial', parts_ok: 7, parts_total: 10 });
  await call('PUT', `products/print/${first}`, { rows: [{ variant_id: variant, qty: 10 }] });
  /** Printed pieces on the stock. */
  const printed = async () => (await call('GET', 'products')).body.products[0].variants[0].printed;
  ok(await printed() === 7, `7 gute von 10 (${await printed()})`);
  await answer(first, true);
  await record({ name: 'Clip 2', file_name: 'clip.3mf', result: 'good' });
  ok(await waitUntil(async () => await printed() === 17, 5000, 200), `Nachdruck der ganzen Platte: 17 (${await printed()})`);
}

/** Off: no questions, no answers, nothing in the list. */
async function switchedOff() {
  const lost = await record({ name: 'Aus', result: 'failed' });
  await setFeatures(call, { reprint_missing: false });
  ok((await call('GET', 'reprints')).status === 404 && (await answer(lost, true)).status === 404 && entries('Aus').length === 0, 'aus: gesperrt');
  ok(!(await call('GET', 'waiting')).body.items.some((i) => i.source === 'reprint'), 'und nicht in „Wartet auf dich“');
}

try {
  ok((await call('GET', 'reprints')).status === 404, 'ab Werk aus');
  await setFeatures(call, { queue: true, reprint_missing: true, waiting_list: true, printing: true, wishes: true, projects: true });
  await call('POST', 'users', { name: 'viewer', password: PW, role: 'view' });
  const { testGcode } = await import('./fake-moonraker.mjs');
  await call('POST', 'planned/upload?name=Holder.gcode', testGcode(0.4), 'a', 'application/octet-stream');
  const project = await call('POST', 'projects', { name: 'Regal' });
  sql('UPDATE planned_prints SET project_id = ?', project.body.id);
  ok(!!pA.id, 'Drucker angelegt');
  await ticked();
  await failedStaysOpen();
  await withoutEntry();
  await wishStays();
  await wishGivenUp();
  await deletedReprint();
  await stock();
  await switchedOff();
} finally {
  db.close();
  await s.stop();
  for (const x of [A, B]) x.srv.close();
}
