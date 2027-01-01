// Parts of a print wish that got lost: "do not print again" can be taken back (the print deleted or rated again), a deleted reprint leaves the pieces
// open and asks again (at any age), one piece needs all plates, the queue counts quantity minus printed minus given up, a deleted failed print
// takes its waiting reprint along, a wish with nothing printed is not printed, and a way back to an older version is repaired at start.
// Run: node tests/wish-given-test.mjs
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { ok, startServer, client, setFeatures, guestCreate, APP_URL } from './helpers.mjs';

let S = await startServer();
const api = client(S.H);
const PW = crypto.randomBytes(9).toString('hex');
/** Run SQL on the server's database. @param {string} text @param {...any} values @returns {any[]} */
function sql(text, ...values) {
  const db = new DatabaseSync(path.join(S.data, 'layerholm.db'));
  try { return db.prepare(text).all(...values); } finally { db.close(); }
}
const today = new Date().toISOString().slice(0, 10);
/** The wish as the workshop sees it. @param {number} id @returns {Promise<any>} */
const wish = async (id) => (await api('GET', 'wishes')).body.items.find((x) => x.id === id);
/** State in short: status, done, given up. @param {number} id */
const state = async (id) => { const w = await wish(id); return `${w.status} ${w.parts[0].done_qty} ${w.parts[0].given_up}`; };
/** Open entries of a wish. @param {number} id */
const open = (id) => sql('SELECT * FROM planned_prints WHERE wish_id = ? AND done = 0 ORDER BY id', id);
/** Every entry of a wish. @param {number} id */
const every = (id) => sql('SELECT * FROM planned_prints WHERE wish_id = ? ORDER BY id', id);
/** Quantities of the open entries, joined. @param {number} id */
const openQty = (id) => String(open(id).map((e) => e.qty));
/** Open reprint questions. */
const asked = async () => (await api('GET', 'reprints')).body.questions;
/** An accepted wish. @param {string} title @param {number} qty */
async function accepted(title, qty) {
  await api('POST', 'wishes', { title, qty });
  const id = sql('SELECT id FROM wishes WHERE title = ?', title)[0].id;
  ok((await api('POST', `wishes/${id}/plan`)).status === 200, `${title}: angenommen`);
  return id;
}
/** All entries of the wish are printed. @param {number} id */
async function allDone(id) {
  for (const e of open(id)) await api('PUT', `planned/${e.id}`, { done: true });
}
/** Two plates of one sliced file instead of the reminder. @param {number} id @param {number} qty @param {boolean} linked with the row or without */
function twoPlates(id, qty, linked) {
  const part = linked ? sql('SELECT id FROM wish_parts WHERE wish_id = ?', id)[0].id : null;
  sql('DELETE FROM planned_prints WHERE wish_id = ?', id);
  fs.mkdirSync(path.join(S.data, 'queue'), { recursive: true });
  for (const plate of [1, 2]) {
    const file = `${id}-${plate}-Set${id}.gcode.3mf`;
    fs.writeFileSync(path.join(S.data, 'queue', file), 'x');
    sql(`INSERT INTO planned_prints (name, filaments, qty, done, created_at, wish_id, wish_part_id, file, plate) VALUES (?, '[]', ?, 0, ?, ?, ?, ?, ?)`,
      `Set${id} · Platte ${plate}`, qty, '2026-12-01T00:00:00.000Z', id, part, file, plate);
  }
}
/** A lost print, rated partly. @param {string} name @param {number} good @param {number} total @param {string} [file] @returns {Promise<number>} */
async function lost(name, good, total, file) {
  const r = await api('POST', 'prints', { name, date: today, items: [], result: 'partial',
    parts_ok: good, parts_total: total, file_name: file ?? (/^Set\d+ · /.test(name) ? `${name.split(' ')[0]}.gcode.3mf` : undefined) });
  return r.body.id;
}
/** Answer the question of a print. @param {number} id @param {boolean} again */
const answer = async (id, again) => ok((await api('POST', `reprints/${id}`, { again })).status === 200, again ? 'Ja' : 'Nein');

/** A deleted reprint keeps the pieces open and asks again. @param {boolean|null} linked null: one entry, else two plates */
async function deletedReprint(linked) {
  const tag = `Nachdruck weg (${linked === null ? 'ein Eintrag' : linked ? 'Platten an der Zeile' : 'Platten lose'})`;
  const title = `Weg${String(linked)}`;
  const id = await accepted(title, 10);
  if (linked !== null) twoPlates(id, 10, linked);
  await allDone(id);
  ok((await state(id)) === 'printed 10 0', `${tag}: gedruckt (${await state(id)})`);
  const name = linked === null ? title : `Set${id} · Platte 1`;
  const first = await lost(name, 7, 10);
  await answer(first, true);
  ok((await api('DELETE', `planned/${open(id)[0].id}`)).status === 200, `${tag}: gelöscht`);
  ok((await state(id)) === 'accepted 7 0', `${tag}: bleibt 7 von 10 (${await state(id)})`);
  const q = await asked();
  ok(q.length === 1 && q[0].print_id === first && q[0].missing === 3, `${tag}: fragt noch einmal (${JSON.stringify(q)})`);
  await answer(first, true);
  ok((await state(id)) === 'accepted 7 0' && open(id).length === 1 && open(id)[0].qty === 3, `${tag}: Ja, 3 offen (${await state(id)} ${JSON.stringify(open(id))})`);
  await allDone(id);
  ok((await state(id)) === 'printed 10 0', `${tag}: Nachdruck fertig (${await state(id)})`);
  await reprintLostAgain(tag, id, name);
}

/** The second lost print is one of the reprinted pieces: asked again as well, then "No". @param {string} tag @param {number} id @param {string} name */
async function reprintLostAgain(tag, id, name) {
  const second = await lost(name, 2, 3);
  await answer(second, true);
  await api('DELETE', `planned/${open(id)[0].id}`);
  const again = await asked();
  ok((await state(id)) === 'accepted 9 0' && again.length === 1 && again[0].print_id === second, `${tag}: zweiter Fehldruck (${await state(id)})`);
  await answer(second, false);
  ok((await state(id)) === 'printed 9 1' && !(await asked()).length, `${tag}: dann Nein (${await state(id)})`);
}

/** One piece needs all plates: three lost on each plate are three missing pieces. */
async function platesGivenUp() {
  const id = await accepted('Platten', 10);
  twoPlates(id, 10, true);
  await allDone(id);
  await state(id);
  const a = await lost(`Set${id} · Platte 1`, 7, 10), b = await lost(`Set${id} · Platte 2`, 7, 10);
  await answer(a, false);
  await answer(b, false);
  ok((await state(id)) === 'printed 7 3', `zwei Platten je 3 verloren: 3 fehlen (${await state(id)})`);
  await api('DELETE', `prints/${a}`);
  ok((await state(id)) === 'printed 7 3', `ein Fehldruck gelöscht: die andere Platte fehlt noch (${await state(id)})`);
  await api('DELETE', `prints/${b}`);
  ok((await state(id)) === 'printed 10 0', `beide gelöscht: nichts fehlt (${await state(id)})`);
}

/** "Do not print again", then the print is deleted, restored or rated again. */
async function takenBack() {
  const id = await accepted('Zurueck', 10);
  await allDone(id);
  await state(id);
  const print = await lost('Zurueck', 7, 10);
  await answer(print, false);
  ok((await state(id)) === 'printed 7 3', `Nein: 7 von 10 (${await state(id)})`);
  const gone = await api('DELETE', `prints/${print}`);
  ok((await state(id)) === 'printed 10 0', `Druck gelöscht: 10 von 10 (${await state(id)})`);
  ok((await api('POST', `trash/${gone.body.trash_id}/restore`)).status === 200 && (await state(id)) === 'printed 7 3', `Rückgängig: 7 von 10 (${await state(id)})`);
  await api('PUT', `prints/${print}`, { result: 'good' });
  ok((await state(id)) === 'printed 10 0', `auf „gut“: 10 von 10 (${await state(id)})`);
  await api('PUT', `prints/${print}`, { result: 'partial', parts_ok: 8, parts_total: 10 });
  ok((await state(id)) === 'printed 8 2', `wieder teilweise, 8 gut: 8 von 10 (${await state(id)})`);
}

/** Nothing printed at all: the wish stays accepted and can be planned again. */
async function nothingPrinted() {
  const id = await accepted('Einzeln', 1);
  const project = (await api('POST', `wishes/${id}/project`)).body.project_id;
  /** The stage of the project. */
  const stage = () => sql('SELECT stage FROM projects WHERE id = ?', project)[0].stage;
  await allDone(id);
  ok((await state(id)) === 'printed 1 0' && stage() === 'finished', 'Einzelstück gedruckt, Projekt fertig');
  const print = await lost('Einzeln', 0, 1);
  await answer(print, false);
  ok((await state(id)) === 'accepted 0 1' && stage() !== 'finished', `0 von 1: angenommen, Projekt nicht fertig (${await state(id)} ${stage()})`);
  const gone = await api('DELETE', `prints/${print}`);
  ok((await state(id)) === 'printed 1 0', `Druck gelöscht: gedruckt (${await state(id)})`);
  await api('POST', `trash/${gone.body.trash_id}/restore`);
  ok((await state(id)) === 'accepted 0 1', `Rückgängig: wieder 0 von 1 (${await state(id)})`);
  ok((await api('POST', `wishes/${id}/plan`, { from: 'accepted' })).status === 200, 'neu einplanen');
  ok((await state(id)) === 'accepted 0 0' && open(id).length === 1 && open(id)[0].qty === 1, `wieder offen (${await state(id)} ${JSON.stringify(open(id))})`);
  await allDone(id);
  ok((await state(id)) === 'printed 1 0', `danach gedruckt (${await state(id)})`);
  await byHandAndRefused();
}

/** The other ways out: „Gedruckt“ by hand, and „Ablehnen“. */
async function byHandAndRefused() {
  const hand = await accepted('Hand', 1);
  await allDone(hand);
  await state(hand);
  await answer(await lost('Hand', 0, 1), false);
  await api('PUT', `wishes/${hand}`, { status: 'printed' });
  ok((await state(hand)) === 'printed 1 0', `„Gedruckt“ von Hand: 1 von 1 (${await state(hand)})`);
  const no = await accepted('Nein', 1);
  await allDone(no);
  await state(no);
  await answer(await lost('Nein', 0, 1), false);
  ok(!/\(\d/.test((await wish(no)).status_label), `ohne gedrucktes Teil keine Zahl am Stand (${(await wish(no)).status_label})`);
  ok((await api('PUT', `wishes/${no}`, { status: 'rejected' })).status === 200 && (await wish(no)).status === 'rejected', 'ablehnen geht');
}

/** An older version does not know "given up" and counts all pieces as printed: the next start puts it right, also for the information to the guest. */
async function wayBack() {
  const id = await accepted('Alt', 4);
  await allDone(id);
  await state(id);
  await answer(await lost('Alt', 2, 4), false);
  sql('UPDATE wish_parts SET done_qty = qty WHERE wish_id = ?', id);
  const guest = guestCreate(S.data, 'visitor').userId;
  sql('UPDATE wishes SET user_id = ? WHERE id = ?', guest, id);
  S = await S.restartServer();
  const { guestInfo } = await import(`${APP_URL}/lib/guests/guest-info.js`);
  const db = new DatabaseSync(path.join(S.data, 'layerholm.db'));
  try {
    const stored = db.prepare('SELECT done_qty, given_up FROM wish_parts WHERE wish_id = ?').get(id);
    ok(stored.done_qty === 2 && stored.given_up === 2, `nach dem Start: ${JSON.stringify(stored)}`);
    const part = guestInfo(db, guest, '').wishes.find((w) => w.title === 'Alt').parts[0];
    ok(part.printed === 2, `Auskunft nennt 2 gedruckte (${JSON.stringify(part)})`);
  } finally { db.close(); }
}

/** 14 days only count for prints nobody has answered. */
async function oldPrints() {
  const id = await accepted('Alter', 10);
  await allDone(id);
  const print = await lost('Alter', 7, 10), never = await lost('Nie beantwortet', 1, 2);
  await answer(print, true);
  await api('DELETE', `planned/${every(id).find((e) => !e.done).id}`);
  sql("UPDATE prints SET date = '2026-01-01' WHERE id IN (?, ?)", print, never);
  const now = (await asked()).map((q) => q.print_id);
  ok(now.includes(print) && !now.includes(never), `alt: gelöschter Nachdruck wird weiter gefragt, nie beantwortet nicht (${now})`);
  await answer(print, true);
  ok((await state(id)) === 'accepted 7 0' && openQty(id) === '3', `alt: danach wieder in der Warteschlange (${await state(id)} ${openQty(id)})`);
}

/** The parts list changes after "no": the queue asks for quantity minus printed minus given up. */
async function partsChanged() {
  const id = await accepted('Liste', 10);
  await allDone(id);
  await answer(await lost('Liste', 7, 10), false);
  const part = (await wish(id)).parts[0].id;
  await api('POST', `wishes/${id}/parts`, { parts: [{ id: part, qty: 14 }] });
  ok((await state(id)) === 'accepted 7 3' && openQty(id) === '4', `Liste auf 14: 4 offen (${await state(id)} / ${openQty(id)})`);
  const entry = every(id).find((e) => !e.done);
  ok((await api('PUT', `planned/${entry.id}`, { tick: 1 })).status === 200, 'abgehakt');
  ok((await state(id)) === 'accepted 8 3' && openQty(id) === '3', `einer abgehakt: 8 gedruckt, 3 offen (${await state(id)} / ${openQty(id)})`);
}

/** "No" on plate 1 while plate 2 is still open waits for plate 2. */
async function plateLater() {
  const id = await accepted('Zwei', 10);
  const part = sql('SELECT id FROM wish_parts WHERE wish_id = ?', id)[0].id;
  sql('DELETE FROM planned_prints WHERE wish_id = ?', id);
  fs.mkdirSync(path.join(S.data, 'queue'), { recursive: true });
  for (const plate of [1, 2]) {
    fs.writeFileSync(path.join(S.data, 'queue', `${plate}-Zwei.gcode.3mf`), 'x');
    sql(`INSERT INTO planned_prints (name, filaments, qty, done, created_at, wish_id, wish_part_id, file, plate) VALUES (?, '[]', 10, ?, ?, ?, ?, ?, ?)`,
      `Zwei · Platte ${plate}`, plate === 1 ? 1 : 0, '2026-12-01T00:00:00.000Z', id, part, `${plate}-Zwei.gcode.3mf`, plate);
  }
  const print = await lost('Zwei · Platte 1', 7, 10, 'Zwei.gcode.3mf');
  // the printer finished plate 1 and ticked it off, as after a real job
  const first = every(id)[0];
  const job = sql(`INSERT INTO printer_jobs (task_key, name, plate, state, started_at, print_id) VALUES ('zwei', 'Zwei', 1, 'FINISH', ?, ?) RETURNING id`,
    new Date().toISOString(), print)[0].id;
  sql('INSERT INTO queue_ticks (job_id, planned_id, planned_created, at) VALUES (?, ?, ?, ?)', job, first.id, first.created_at, new Date().toISOString());
  await answer(print, false);
  ok((await state(id)) === 'accepted 0 0', `Platte 2 offen: noch nichts aufgegeben (${await state(id)})`);
  await allDone(id);
  ok((await state(id)) === 'printed 7 3', `Platte 2 erfasst: 3 fehlen (${await state(id)})`);
  await api('DELETE', `prints/${print}`);
  ok((await state(id)) === 'printed 10 0', `Fehldruck gelöscht: nichts fehlt (${await state(id)})`);
}

/** A failed print answered "yes" is deleted: a reprint that has not started goes too, restoring brings it back. */
async function deletedAfterYes() {
  const id = await accepted('Weg', 10);
  await allDone(id);
  const print = await lost('Weg', 7, 10);
  await answer(print, true);
  const before = JSON.stringify(every(id).map((e) => [e.done, e.qty, e.ticked_qty]));
  const gone = await api('DELETE', `prints/${print}`);
  ok((await state(id)) === 'printed 10 0' && !openQty(id), `gelöscht: Nachdruck weg, 10 von 10 (${await state(id)} / ${openQty(id)})`);
  await api('POST', `trash/${gone.body.trash_id}/restore`);
  const after = JSON.stringify(every(id).map((e) => [e.done, e.qty, e.ticked_qty]));
  ok((await state(id)) === 'accepted 7 0' && after === before, `zurückgeholt: Eintrag wieder da (${await state(id)} ${after} statt ${before})`);
  ok(!(await asked()).some((q) => q.print_id === print), 'und keine neue Frage');
  sql('UPDATE planned_prints SET fetched_at = ? WHERE wish_id = ? AND done = 0', new Date().toISOString(), id);
  await api('DELETE', `prints/${print}`);
  ok((await state(id)) === 'accepted 7 0' && openQty(id) === '3', `schon abgeholt: Eintrag bleibt (${await state(id)} / ${openQty(id)})`);
}

/** Reprint deleted first, then the print: nothing is missing any more; restored, the question is back. */
async function deletedTwice() {
  const id = await accepted('Doppelt', 10);
  await allDone(id);
  const print = await lost('Doppelt', 7, 10);
  await answer(print, true);
  await api('DELETE', `planned/${every(id).find((e) => !e.done).id}`);
  const gone = await api('DELETE', `prints/${print}`);
  ok((await state(id)) === 'printed 10 0', `erst Eintrag, dann Druck gelöscht: 10 von 10 (${await state(id)})`);
  await api('POST', `trash/${gone.body.trash_id}/restore`);
  ok((await state(id)) === 'accepted 7 0' && (await asked()).some((q) => q.print_id === print), `zurückgeholt: 7 und die Frage (${await state(id)})`);
}

/** The same without a wish: the reminder the answer made goes and comes back. */
async function deletedWithoutWish() {
  const print = await lost('Loose clip', 1, 2);
  await answer(print, true);
  /** Entries of that name. */
  const there = () => sql("SELECT done, qty FROM planned_prints WHERE name = 'Loose clip'").map((e) => `${e.done}x${e.qty}`).join();
  const gone = await api('DELETE', `prints/${print}`);
  ok(there() === '', `ohne Wunsch: Eintrag weg (${there()})`);
  await api('POST', `trash/${gone.body.trash_id}/restore`);
  ok(there() === '0x1' && !(await asked()).some((q) => q.print_id === print), `ohne Wunsch: Eintrag wieder da (${there()})`);
}

/** An accepted wish of 10, printed, 3 lost and queued again. @param {string} title @returns {Promise<{ id: number, print: number }>} */
async function queuedAgain(title) {
  const id = await accepted(title, 10);
  await allDone(id);
  const print = await lost(title, 7, 10);
  await answer(print, true);
  return { id, print };
}
/** Change the rating of a print. @param {number} print @param {object} body */
const rate = async (print, body) => ok((await api('PUT', `prints/${print}`, body)).status === 200, 'bewertet');

/** Rated good after "yes": the waiting reprint goes; rated failed again it is asked anew, at any age. */
async function ratedGood() {
  const { id, print } = await queuedAgain('Gelungen');
  await rate(print, { result: 'good' });
  ok((await state(id)) === 'printed 10 0' && !openQty(id), `auf gut: Nachdruck weg (${await state(id)} / ${openQty(id)})`);
  sql("UPDATE prints SET date = '2026-01-01' WHERE id = ?", print);
  await rate(print, { result: 'partial', parts_ok: 6, parts_total: 10 });
  ok((await asked()).some((q) => q.print_id === print), 'wieder Fehldruck: die App fragt erneut');
  await answer(print, true);
  ok((await state(id)) === 'accepted 6 0' && openQty(id) === '4', `wieder ja: 4 offen (${await state(id)} / ${openQty(id)})`);
  sql('UPDATE planned_prints SET fetched_at = ? WHERE wish_id = ? AND done = 0', new Date().toISOString(), id);
  await rate(print, { result: 'good' });
  ok((await state(id)) === 'accepted 6 0' && openQty(id) === '4', `begonnen: bleibt (${await state(id)} / ${openQty(id)})`);
}

/** Other counts: a waiting reprint follows them. */
async function otherCounts() {
  const { id, print } = await queuedAgain('Zahlen');
  await rate(print, { result: 'partial', parts_ok: 5, parts_total: 10 });
  ok((await state(id)) === 'accepted 5 0' && openQty(id) === '5', `5 fehlen (${await state(id)} / ${openQty(id)})`);
  await rate(print, { result: 'partial', parts_ok: 9, parts_total: 10 });
  ok((await state(id)) === 'accepted 9 0' && openQty(id) === '1', `1 fehlt (${await state(id)} / ${openQty(id)})`);
  await api('DELETE', `prints/${print}`);
  ok((await state(id)) === 'printed 10 0', `gelöscht: 10 von 10 (${await state(id)})`);
}

/** A running printer job and a ticked-off copy count as begun. */
async function begunByPrinter() {
  const running = await queuedAgain('Laeuft'), ticked = await queuedAgain('Gezaehlt');
  const [entry] = open(running.id), [other] = open(ticked.id);
  const job = "INSERT INTO printer_jobs (task_key, name, state, started_at) VALUES (?, ?, ?, ?) RETURNING id";
  sql(job, 'run', entry.name, 'RUNNING', new Date().toISOString());
  const done = sql(job, 'ticked', other.name, 'FINISH', new Date().toISOString())[0].id;
  sql('INSERT INTO queue_ticks (job_id, planned_id, planned_created, at) VALUES (?, ?, ?, ?)', done, other.id, other.created_at, new Date(Date.now() + 1000).toISOString());
  for (const w of [running, ticked]) await api('DELETE', `prints/${w.print}`);
  ok(openQty(running.id) === '3', `laufender Job: Eintrag bleibt (${openQty(running.id)})`);
  ok(openQty(ticked.id) === '3', `abgehakt: Eintrag bleibt (${openQty(ticked.id)})`);
  sql("UPDATE printer_jobs SET state = 'FINISH' WHERE task_key = 'run'");
}

/** Undo of an import takes the failed print and its waiting reprint. */
async function importUndone() {
  const { id, print } = await queuedAgain('Eingelesen');
  sql('INSERT OR REPLACE INTO settings (key, value) VALUES (?, ?)', 'last_import', JSON.stringify({ ids: [print], kind: 'prints', at: new Date().toISOString() }));
  await api('POST', 'shopping', { kind: 'filament', material: 'PLA' }); // the server keeps the settings in memory until its next own write
  ok((await api('POST', 'import/undo')).body.removed === 1, 'Import zurückgenommen');
  ok((await state(id)) === 'printed 10 0' && !openQty(id), `Nachdruck weg (${await state(id)} / ${openQty(id)})`);
}

try {
  await api('POST', 'auth/setup', { name: 'chef', password: PW });
  await setFeatures(api, { queue: true, reprint_missing: true, wishes: true, projects: true, printing: true });
  await deletedReprint(null);
  await deletedReprint(true);
  await deletedReprint(false);
  await platesGivenUp();
  await takenBack();
  await nothingPrinted();
  await wayBack();
  await oldPrints();
  await partsChanged();
  await plateLater();
  await deletedAfterYes();
  await deletedTwice();
  await deletedWithoutWish();
  await ratedGood();
  await otherCounts();
  await begunByPrinter();
  await importUndone();
} finally {
  await S.stop();
}
