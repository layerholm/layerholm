// The list „Wartet auf dich“ (lib/core/waiting.js, lib/core/waiting-sources.js): every source appears, leads to its place and vanishes by itself;
// rights per role, switched-off functions, a failing source, „Später erinnern“, order, large stock. MQTT stub instead of a printer, all data made up.
// Run: node tests/waiting-list-test.mjs
import crypto from 'node:crypto';
import { DatabaseSync } from 'node:sqlite';
import { ok, setFeatures, waitUntil } from './helpers.mjs';
import { waitingBench, slotCase, jobCase, ratingCase, maintenanceCase, wishCase, lentCase, humidityCase, reorderCase, dunningCase,
  backupCase } from './waiting-data.mjs';
import { createWaiting } from '../layerholm/lib/core/waiting.js';

const PW = crypto.randomBytes(9).toString('hex');
const bench = await waitingBench('01P00A000000779', PW);
const { state, api, db, sql, entries } = bench;

/** The list of one account. @param {string} [who] @returns {Promise<any>} */
const list = async (who) => (await api('GET', 'waiting', undefined, who)).body;
/** Entries of one source. @param {string} source @param {string} [who] */
const of = async (source, who) => (await list(who)).items.filter((x) => x.source === source);
/**
 * Appears with the link and vanishes after the real state changed.
 * @param {string} source
 * @param {string} link the whole address, or its beginning
 * @param {() => any} settle
 */
async function lifeCycle(source, link, settle) {
  const found = await of(source);
  ok(found.length === 1 && found[0].link.startsWith(link), `${source}: ein Punkt, führt nach ${found[0]?.link} („${found[0]?.text}“)`);
  await settle();
  ok(await waitUntil(async () => (await of(source)).length === 0, 8000), `${source}: erledigt, Punkt ist weg`);
}

/** Paused and finished printer. */
async function printerStates() {
  ok((await of('printers')).length === 0, 'Drucker im Leerlauf: nichts');
  state.gcode = 'RUNNING';
  ok(await waitUntil(async () => !!db.prepare("SELECT 1 FROM printer_jobs WHERE state = 'RUNNING'").get(), 8000), 'Drucker druckt');
  state.gcode = 'PAUSE';
  ok(await waitUntil(async () => (await of('printers')).length === 1, 8000), 'Drucker pausiert: Punkt da');
  const [pause] = await of('printers');
  ok(pause.since, `pausiert: sagt, seit wann (${pause.since})`);
  ok(pause.pressing && !pause.snooze && /^#printer\?p=\d+$/.test(pause.link), `pausiert: dringend, nicht verschiebbar, ${pause.link}`);
  const no = await api('POST', 'waiting/snooze', { key: pause.key });
  ok((await api('POST', 'waiting/cleared', { key: pause.key })).status === 400, 'a paused print cannot be ticked off');
  ok(no.status === 400, `pausierten Druck verschieben: 400 (${no.status})`);
  state.gcode = 'FINISH';
  ok(await waitUntil(async () => (await of('printers'))[0]?.snooze === true, 8000), 'fertig: verschiebbar');
  const [done] = await of('printers');
  ok((await api('POST', 'waiting/cleared', { key: pause.key })).status === 404, 'a point that is gone cannot be ticked off');
  ok((await api('POST', 'waiting/cleared', { key: done.key })).status === 200 && (await of('printers')).length === 0, 'plate cleared: the point is gone');
  state.gcode = 'IDLE';
  ok(await waitUntil(async () => (await of('printers')).length === 0, 8000), 'Drucker wieder frei: Punkt weg');
}

/** Sources fed by the printer and the workshop's own data. */
async function printerAndDataSources() {
  const slot = await slotCase(bench);
  ok(slot.entry?.since, 'Rückfrage zum Fach sagt, seit wann');
  await lifeCycle('slots', '#printer?t=live&ask=', slot.settle);
  ok((await of('jobs')).length === 1, 'der Druck der Attrappe wartet aufs Erfassen');
  const job = jobCase(bench);
  await lifeCycle('jobs', `#printer?t=record&job=${job.id}`, job.settle);
  const rating = ratingCase(bench);
  await lifeCycle('ratings', `#prints?id=${rating.id}`, rating.settle);
  const task = await maintenanceCase(bench);
  await lifeCycle('maintenance', `#maintenance?task=${task.id}`, task.settle);
  const wish = await wishCase(bench);
  await lifeCycle('wishes', `#wishes?id=${wish.id}`, wish.settle);
}

/** „Nicht mehr bestellen“: gone from the list and the suggestion, one step brings it back. @param {any} entry */
async function stoppedVariety(entry) {
  /** The suggestion of the server. @returns {Promise<any>} */
  const suggest = async () => (await api('GET', 'order/suggest')).body;
  ok(entry.stop, 'reorders: entry names its variety');
  ok((await api('POST', 'order/stopped', { key: entry.stop, stopped: true })).status < 300, 'stop: accepted');
  ok(!(await entries('#purchase?suggest=Extrudr')).length, 'stop: gone from the waiting list');
  const after = await suggest();
  ok(!after.items.some((i) => i.key === entry.stop) && after.stopped.some((i) => i.key === entry.stop && i.manufacturer === 'Extrudr'), 'stop: listed as stopped only');
  ok((await api('POST', 'order/stopped', { key: 'gibt es nicht', stopped: true })).status === 404, 'stop: unknown variety is refused');
  await api('POST', 'order/stopped', { key: entry.stop, stopped: false });
  ok((await entries('#purchase?suggest=Extrudr')).length === 1 && !(await suggest()).stopped.length, 'stop: taken back, the entry is there again');
}

/** Sources around the house and the money. */
async function houseSources() {
  const lent = await lentCase(bench);
  await lifeCycle('lent', `#spool?id=${lent.id}`, lent.settle);
  await lifeCycle('humidity', '#humidity?loc=Regal%201', humidityCase(bench).settle);
  const order = await reorderCase(bench);
  const [variety] = await entries('#purchase?suggest=Extrudr');
  ok(variety, `reorders: Sorte unter Mindestbestand (${variety?.text})`);
  await stoppedVariety(variety);
  await order.settle();
  ok(!(await entries('#purchase?suggest=Extrudr')).length, 'reorders: auf dem Einkaufszettel, Punkt ist weg');
  await lifeCycle('dunning', '#dunnings?no=', (await dunningCase(bench)).settle);
}

/** Two old prints and a failed backup copy: order, roles, keys. */
async function accountsAndOrder() {
  await api('POST', 'users', { name: 'work', password: PW, role: 'workshop' });
  await api('POST', 'users', { name: 'viewer', password: PW, role: 'view' });
  await api('POST', 'auth/login', { name: 'work', password: PW }, 'w');
  await api('POST', 'auth/login', { name: 'viewer', password: PW }, 'v');
  sql("INSERT INTO prints (name, date, review) VALUES ('Alt', '2026-02-01', 1), (?, '2026-03-01', 1)", 'Neu');
  await backupCase(bench);
  const admin = await list(), work = await list('w'), view = await list('v');
  ok(admin.items[0].source === 'backup' && admin.items[0].pressing, `Dringendes oben (${admin.items.map((x) => x.source)})`);
  ok(admin.items[1].text.includes('Alt') && admin.items[2].text.includes('Neu'), 'sonst das Älteste zuerst');
  ok(!work.items.some((x) => x.source === 'backup') && work.items.some((x) => x.source === 'ratings'), 'Werkstatt: keine Sicherung, aber Bewertungen');
  ok(view.items.length === 0 && !view.failed.length, '„Nur ansehen“: nichts');
  ok((await api('POST', 'waiting/snooze', { key: admin.items[0].key }, 'v')).status === 403, '„Nur ansehen“ verschiebt nichts: 403');
  const readKey = (await api('POST', 'interface/keys', { name: 'read', rights: 'read' })).body.key;
  const withKey = await fetch(`${bench.server.H}/api/waiting`, { headers: { authorization: `Bearer ${readKey}` } });
  ok(withKey.status !== 200 || (await withKey.json()).items.length === 0, `Schlüssel „nur lesen“: nichts (${withKey.status})`);
}

/** „Später erinnern“: per account, one day, taken back. */
async function postponing() {
  const key = (await list('w')).items.find((x) => x.text.includes('Alt')).key;
  const later = await api('POST', 'waiting/snooze', { key }, 'w');
  ok(later.status === 200 && !later.body.items.some((x) => x.key === key) && later.body.snoozed === 1, 'Später erinnern: bei mir weg, gezählt');
  ok((await list()).items.some((x) => x.key === key), 'bei anderen Konten bleibt der Punkt');
  ok((await api('GET', 'waiting/count', undefined, 'w')).body.count === later.body.count, 'die Zahl zählt den verschobenen Punkt nicht');
  const stored = JSON.parse(db.prepare("SELECT value FROM settings WHERE key = 'waiting_snooze'").get().value);
  const until = Object.values(stored)[0][key] - Date.now();
  ok(until > 23 * 3600e3 && until <= 24 * 3600e3, 'verschoben um einen Tag');
  ok((await api('POST', 'order/stopped', { key: 'x', stopped: true }, 'v')).status === 403, '„Nur ansehen“ stops no variety: 403');
  const forWork = (await api('GET', 'settings', undefined, 'w')).body;
  ok(!('order_stopped' in forWork), 'stopped varieties stay on the server');
  ok(!('waiting_snooze' in (await api('GET', 'settings', undefined, 'w')).body), 'die Verschiebungen gehen nicht mit den Einstellungen an den Browser');
  const back = await api('DELETE', 'waiting/snooze', undefined, 'w');
  ok(back.body.items.some((x) => x.key === key) && back.body.snoozed === 0, 'Jetzt zeigen: wieder da');
  ok((await api('POST', 'waiting/snooze', { key: 'rate:999999' }, 'w')).status === 404, 'erledigter Punkt: 404');
}

/** Switched-off functions and the tile. */
async function switchesAndTile() {
  await setFeatures(api, { printing: false });
  ok((await of('ratings')).length === 0 && (await of('backup')).length === 1, 'Drucken aus: dessen Punkte weg, der Rest bleibt');
  await setFeatures(api, { printing: true, waiting_list: false });
  ok((await api('GET', 'waiting')).status === 404, 'Funktion aus: 404');
  ok(!('waiting' in (await api('GET', 'glance')).body.tiles), 'Funktion aus: keine Kachel');
  await setFeatures(api, { waiting_list: true });
  const tile = (await api('GET', 'glance')).body.tiles.waiting;
  ok(tile.count === (await list()).count && tile.items.length <= 5, `Kachel zeigt die Zahl ${tile.count} und höchstens 5 Punkte`);
  ok(!('waiting' in (await api('GET', 'glance', undefined, 'v')).body.tiles), '„Nur ansehen“: keine Kachel');
}

/** Sources with made-up data: hotend questions, a failing source. */
function fakedSources() {
  const own = new DatabaseSync(':memory:');
  own.exec('CREATE TABLE settings (key TEXT PRIMARY KEY, value TEXT); CREATE TABLE printer_jobs (id INTEGER, printer_id INTEGER, ended_at TEXT)');
  let questions = [{ id: 1, printer_id: 7, name: '0,4 mm', missing: 'gone' }], asked = 0;
  const sources = { db: own,
    /** Every function on. */ featOn: () => true,
    /** A printer without connection. */ printers: () => [{ id: 7, name: 'Werkbank', connected: false, state: 'PAUSE' }],
    /** The open hotend questions. */ hotendQuestions: () => questions,
    /** A source that breaks. */
    amsOpen: () => { asked += 1; throw new Error('broken'); } };
  const faked = createWaiting(/** @type {any} */ ({ sources }));
  const quiet = console.error;
  /** The expected messages stay out of the test output. */
  console.error = () => {};
  const first = faked.data({ role: 'admin', id: 1 });
  questions = [];
  const second = faked.data({ role: 'admin', id: 1 });
  console.error = quiet;
  ok(first.items.length === 1 && first.items[0].link === '#printer?p=7', 'Hotend-Rückfrage steht in der Liste');
  ok(first.failed.includes('Fächer') && first.failed.length > 1 && asked === 2, `ausgefallene Quellen werden genannt: ${first.failed.join(', ')}`);
  ok(second.items.length === 0, 'beantwortet: Punkt weg; getrennter Drucker meldet nichts');
  own.close();
}

/** A project past its delivery day and a reported printer defect; finished or repaired they are gone, and neither shows twice. */
async function datesAndRepairSources() {
  await setFeatures(api, { delivery_date: true, projects: true, repairs: true });
  sql("INSERT INTO projects (name, due_date) VALUES ('Sign', '2026-01-05'), ('Next', '2999-01-01')");
  const id = db.prepare("SELECT id FROM projects WHERE name = 'Sign'").get().id;
  await lifeCycle('overdue', `#projects?id=${id}`, () => sql("UPDATE projects SET stage = 'finished' WHERE id = ?", id));
  sql("INSERT INTO repairs (device_kind, device_id, device_name, title, opened_at) VALUES ('printer', 1, 'Bench', 'Belt', '2026-01-06'),"
    + " ('ams', 1, 'AMS', 'Flap', '2026-01-06')");
  const repair = db.prepare("SELECT id FROM repairs WHERE title = 'Belt'").get().id;
  await lifeCycle('defects', `#repairs?case=${repair}`, () => sql("UPDATE repairs SET status = 'ok' WHERE id = ?", repair));
}

/** Many spools and prints: the list stays quick. */
async function largeStock() {
  db.exec('BEGIN');
  for (let i = 0; i < 3000; i++) sql("INSERT INTO prints (name, date, review) VALUES (?, '2025-05-05', 1)", `Menge ${i}`);
  const spool = "INSERT INTO spools (manufacturer, material, color, weight_g, status, created_at) VALUES ('M', 'PLA', ?, 1000, 'new', datetime('now'))";
  for (let i = 0; i < 3000; i++) sql(spool, `F${i % 50}`);
  db.exec('COMMIT');
  const start = performance.now();
  const big = await list();
  const ms = Math.round(performance.now() - start);
  ok(big.items.filter((x) => x.source === 'ratings').length === 100 && ms < 2000, `3000 Drucke, 3000 Rollen: ${ms} ms, höchstens 100 Bewertungen`);
}

try {
  await printerStates();
  await printerAndDataSources();
  await houseSources();
  await accountsAndOrder();
  await postponing();
  await switchesAndTile();
  fakedSources();
  await datesAndRepairSources();
  await largeStock();
} finally {
  db.close();
  await bench.server.stop();
  await bench.stub.stop();
}
