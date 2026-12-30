// Wishes the workshop accepts or enters for a guest

import fs from 'node:fs';
import vm from 'node:vm';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import assert from 'node:assert/strict';
import { createWishForGuest } from '../../layerholm/lib/gateway/gateway-wish-for-guest.js';
import { COMMAND_TABLE, PATH_TABLE, KEY_TABLE } from '../../layerholm/shared/sync-names.js';
import { DatabaseSync } from 'node:sqlite';
import { wishesTransfer } from '../../layerholm/lib/gateway/gateway-rebuild-wishes.js';
import { createStockWorkshopTables } from '../../layerholm/lib/inventory/stock-workshop-tables.js';
import path from 'node:path';
import { Writable } from 'node:stream';
import { createWishFiles, neutralFileName } from '../../layerholm/lib/guests/wish-files.js';
import { tempDir } from '../../tools/temp-run.mjs';
import { HttpError as StubHttpError } from './http-fakes.mjs';

// ---------- wish appointment project ----------
// Unit tests: "accept as project" takes over the guest's wish date as a suggestion for the delivery date (public/projects.js, projectOpen).
// The browser script runs in a vm with stand-ins for api, feat and toast; projectEdit is replaced by a recorder.

const PROJECTS_JS = fileURLToPath(new URL('../../layerholm/public/projects.js', import.meta.url));
/** Escape HTML special characters (like esc()). @param {unknown} s @returns {string} */
const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);

/** Stand-in for toast: does nothing. @returns {void} */
function noToast() { /* placeholder only */ }
/**
 * Load the projects script with placeholders.
 * @param {{ deliveryDate: boolean, project: Record<string, any> }} o delivery-date feature on/off and the project from the server
 * @returns {{ ctx: any, seenList: any[] }} environment and the projects passed to projectEdit
 */
function lade(o) {
  const seen = /** @type {any[]} */ ([]);
  const ctx = vm.createContext({
    esc, toast: noToast, state: { settings: {} }, viewerOnly: () => false, featSlim: () => false, projectBoardCheckHtml: () => '', dateAttrs: () => '',
    /** Nothing to wait for in the sales part. @returns {Promise<string>} */
    salesProjectHtml: async () => '', waitShort: (/** @type {Promise<any>[]} */ asked) => Promise.allSettled(asked),
    /** Feature switch: only "delivery_date" is selectable. @param {string} k @returns {boolean} */
    feat(k) { return k === 'delivery_date' ? o.deliveryDate : false; },
    /** Server response: just the project. @param {string} m @param {string} p @returns {Promise<any[]>} */
    async api(m, p) { return p.startsWith('projectsummary') ? [o.project] : []; },
  });
  vm.runInContext(fs.readFileSync(PROJECTS_JS, 'utf8'), ctx);
  /** Replacement for projectEdit: remembers the project. @param {any} p */
  ctx.projectEdit = function record(p) { seen.push(p); };
  return { ctx, seenList: seen };
}

test('Wunschtermin wird Vorschlag im Projektfenster, wenn das Projekt noch keinen Termin hat', async () => {
  const { ctx, seenList: seen } = lade({ deliveryDate: true, project: { id: 7, name: 'Schild', due_date: null } });
  await ctx.projectOpen(7, () => {}, '2026-12-20');
  assert.equal(seen[0].due_date, '2026-12-20');
  assert.equal(seen[0].wish_suggestion, true);
  assert.match(ctx.projectFormHtml(seen[0], [], true), /Wunschtermin des Gasts, änderbar/);
});

test('Gegenprobe: ohne Vorschlag, mit eigenem Termin oder bei ausgeschaltetem Liefertermin bleibt alles wie vorher', async () => {
  const without = lade({ deliveryDate: true, project: { id: 7, due_date: null } });
  await without.ctx.projectOpen(7, () => {});
  assert.equal(without.seenList[0].due_date, null);
  assert.ok(!without.seenList[0].wish_suggestion);
  const own = lade({ deliveryDate: true, project: { id: 7, due_date: '2026-12-30' } });
  await own.ctx.projectOpen(7, () => {}, '2026-12-20');
  assert.equal(own.seenList[0].due_date, '2026-12-30');
  const out = lade({ deliveryDate: false, project: { id: 7, due_date: null } });
  await out.ctx.projectOpen(7, () => {}, '2026-12-20');
  assert.equal(out.seenList[0].due_date, null);
  assert.doesNotMatch(out.ctx.projectFormHtml(out.seenList[0], [], true), /Wunschtermin des Gasts/);
});

// ---------- wish for guest ----------
// Wish for a guest (lib/gateway/gateway-wish-for-guest.js) without a gateway: switch, selection, checks and message for an older gateway.
// Usage: node --test tests/unit/wish-workshop.test.mjs

/**
 * Error with status as in the app (callable with new).
 * @param {number} status
 * @param {string} message
 * @returns {Error}
 */
function HttpError(status, message) {
  return Object.assign(new Error(message), { status });
}
const GUESTS = [{ user_id: 2, name: 'Zora', state: 'active' }, { user_id: 3, name: 'Anna', state: 'active' }, { user_id: 4, name: 'Bob', state: 'blocked' },
  { user_id: 5, name: 'Neu', state: 'invited' }, { user_id: 6, name: 'Alt', state: 'expired' }];

/** Stub: the gateway accepts the wish and returns the number. */
async function accepted() {
  return { 'result': { ref: 'abcdefghijkl' } };
}
/** Stub: the gateway accepts the image. */
async function imageSaved() {
  return { image: { id: 'img1' } };
}

/** Stub that does nothing. */
function none() {
  return undefined;
}
/** Stub: a query without rows. */
function noRows() {
  return { get: none, run: none };
}
/** Stub: database without rows. */
const NO_DB = { prepare: noRows };
/** Stub: switches; only the named ones are on. @param {string[]} on @returns {(k: string) => boolean} */
function switches(on) {
  return (k) => on.includes(k);
}
/** Stub: the gateway. @param {object} gateway @returns {() => object} */
function gatewayOf(gateway) {
  return () => gateway;
}
/** Stub: the list of guests. @returns {object[]} */
function listGuests() {
  return GUESTS;
}

/** Stub: the gateway answers with an error. @param {string} message @param {number} status @returns {() => Promise<never>} */
function failing(message, status) {
  return async () => { throw Object.assign(new Error(message), { status }); };
}

/** Kit with stubs; send replaces the command to the gateway. */
function build({ on = ['guest_gateway', 'guest_gateway_wish_for', 'wishes'], send = accepted, fetched = [] } = {}) {
  const sent = [];
  /** Stub: the command to the gateway. */
  async function wishForGuest(o) {
    sent.push(o);
    return send(o);
  }
  /** Stub: fetch the wish from the gateway. */
  async function fetchWish(ref) {
    fetched.push(ref);
  }
  const gateway = { 'connection': { 'commands': { wishForGuest }, client: { wishImage: imageSaved } } };
  const wishes = createWishForGuest({ db: NO_DB, HttpError, log: none, featOn: switches(on), list: listGuests, emergency: { 'assertOpen': none },
    needGateway: gatewayOf(gateway), fetchWish });
  return { wishes, sent, fetched };
}

test('Auswahl: nur aktive Gäste, nach Namen sortiert; mit ausgeschaltetem Schalter gibt es sie nicht', () => {
  assert.deepEqual(build().wishes.guests().map((g) => g.name), ['Anna', 'Zora']);
  assert.throws(() => build({ on: ['guest_gateway', 'wishes'] }).wishes.guests(), { status: 404 });
  assert.throws(() => build({ on: ['guest_gateway_wish_for', 'wishes'] }).wishes.guests(), { status: 404 });
});

test('Eintragen: Angaben gehen an die Pforte, danach wird der Wunsch geholt', async () => {
  const b = build();
  const r = await b.wishes.create(3, { title: 'Vase', qty: 2, color: 'Blau', request_id: 'abcdef0123456789' }, 'chef');
  assert.equal(r.ref, 'abcdefghijkl');
  assert.equal(b.sent[0].extId, 3);
  assert.equal(b.sent[0].createdBy, 'chef');
  assert.equal(b.sent[0].requestId, 'abcdef0123456789');
  assert.equal(b.sent[0].quantity, 2);
  assert.deepEqual(b.fetched, ['abcdefghijkl']);
});

test('Gegenprobe: gesperrt, ohne Konto, abgelaufen, unbekannt, ohne Titel, falsche Kennung: nichts geht an die Pforte', async () => {
  const b = build();
  for (const [id, body, status] of [[4, { title: 'X' }, 409], [5, { title: 'X' }, 409], [6, { title: 'X' }, 409], [99, { title: 'X' }, 404], [3, {}, 400],
    [3, { title: 'X', request_id: 'zu kurz' }, 400]]) {
    await assert.rejects(b.wishes.create(id, body, 'chef'), { status });
  }
  assert.equal(b.sent.length, 0);
  await assert.rejects(build({ on: ['guest_gateway', 'wishes'] }).wishes.create(3, { title: 'X' }, 'chef'), { status: 404 });
});

test('Ältere Pforte: klare Meldung statt halber Arbeit', async () => {
  for (const message of ['Pforte antwortet mit 400: Unbekannter Befehl', 'Pforte antwortet mit 404: nicht gefunden']) {
    const b = build({ send: failing(message, message.includes('404') ? 404 : 400) });
    await assert.rejects(b.wishes.create(3, { title: 'X' }, 'chef'), { status: 409, message: 'Der Gast-Zugang ist zu alt für diese Funktion, bitte aktualisieren.' });
    assert.equal(b.fetched.length, 0);
  }
  const other = build({ send: failing('Pforte antwortet mit 500: kaputt', 500) });
  await assert.rejects(other.wishes.create(3, { title: 'X' }, 'chef'), { status: 502 });
});

// source guard: contract of the data table. The old path is taken from the table file, the translation is run
test('Namen der Schnittstelle stehen in der gemeinsamen Tabelle (innen englisch, Pfad in beiden Mundarten)', () => {
  assert.equal(COMMAND_TABLE.toEnglish.get('wish_for_guest'), 'wish_for_guest');
  const row = fs.readFileSync(new URL('../../layerholm/shared/legacy/wire9.tsv', import.meta.url), 'utf8').split('\n').find((l) => l.endsWith('\t/sync/wish-image'));
  assert.equal(PATH_TABLE.toEnglish.get(String(row?.split('\t')[1])), '/sync/wish-image');
  assert.equal(KEY_TABLE.toEnglish.get('image_ids'), 'image_ids');
  assert.equal(COMMAND_TABLE.toEnglish.get('wish_for_nobody'), undefined);
});

// ---------- wish mark rebuild ----------
// Rebuild of the gateway: wishes the workshop entered for a guest get their mark back (command wish_mark_workshop, lib/gateway/gateway-rebuild-wishes.js).
// An older gateway does not know the command: nothing happens, no error in the report. Other errors stand in the report, the wishes stay transferred.

const ALPHABET = 'abcdefghijklmnopqrstuvwxyz234567';
const REFS = Array.from({ length: 45 }, (_, i) => `aaaaaaaaaa${ALPHABET[Math.floor(i / 32)]}${ALPHABET[i % 32]}`);

/** Database with 45 wishes, every second one entered by the workshop, and a gateway that records the commands. */
function setup(markCommand) {
  const db = new DatabaseSync(':memory:');
  db.exec(`CREATE TABLE wishes (id INTEGER PRIMARY KEY, gateway_ref TEXT, gateway_rev INTEGER, gateway_sent TEXT, gateway_msg_until INTEGER,
    gateway_guest_msg_until INTEGER, entered_by_workshop INTEGER NOT NULL DEFAULT 0)`);
  for (let i = 1; i <= REFS.length; i += 1) db.prepare('INSERT INTO wishes (id, entered_by_workshop) VALUES (?, ?)').run(i, i % 2);
  const calls = [];
  const connection = { client: { rebuildWishes: async (list) => ({ created: list.length, 'existing': 0, 'rejected': [],
    result: list.map((w) => ({ app_id: w.app_id, ref: REFS[w.app_id - 1], rev: 1, guest_messages_until: 0 })) }) },
  commands: { /** Record the command, then answer like the gateway (or fail). */
    async wishMarkWorkshop(refs) { calls.push(refs); return markCommand(refs); } } };
  const list = REFS.map((_, i) => ({ 'payload': { app_id: i + 1, state: 'received', parts_done: 0, parts_total: 1, 'messages': [] }, msgUntil: 0 }));
  const context = { db, 'gateway': () => ({ connection }) };
  /** Transfer all wishes; b is the report. */
  const run = (b) => wishesTransfer(context, { 'list': list, 'skipped': 0 }, b);
  return { db, calls, run };
}

test('marked wishes go to the gateway in commands of at most 20 references', async () => {
  const s = setup(async () => ({ ok: true }));
  const b = { 'deviations': [] };
  await s.run(b);
  const sent = s.calls.flat();
  assert.deepEqual(sent, REFS.filter((_, i) => (i + 1) % 2 === 1), 'only the wishes with the mark, in order');
  assert.ok(s.calls.every((c) => c.length <= 20) && s.calls.length === 2, `chunks: ${s.calls.map((c) => c.length)}`);
  assert.deepEqual(b['deviations'], []);
});

test('an older gateway does not know the command: no error, no report entry, the wishes are transferred', async () => {
  const s = setup(async () => { throw new Error('Pforte antwortet mit 400: Unbekannter Befehl.'); });
  const b = { 'deviations': [] };
  const r = await s.run(b);
  assert.equal(r.transferred.length, REFS.length);
  assert.equal(s.calls.length, 1, 'it stops after the first answer');
  assert.deepEqual(b['deviations'], []);
});

test('another error of the command stands in the report and does not undo the transfer', async () => {
  const s = setup(async () => { throw new Error('Pforte nicht erreichbar'); });
  const b = { 'deviations': [] };
  const r = await s.run(b);
  assert.equal(r.transferred.length, REFS.length);
  assert.equal(b['deviations'].length, 1);
  assert.match(b['deviations'][0], /Vermerk .* nicht gesetzt: Pforte nicht erreichbar/);
});

test('without a marked wish no command is sent', async () => {
  const s = setup(async () => ({ ok: true }));
  s.db.exec('UPDATE wishes SET entered_by_workshop = 0');
  await s.run({ 'deviations': [] });
  assert.equal(s.calls.length, 0);
});

// ---------- wish workshop mark column ----------
// Column wishes.entered_by_workshop (mark "entered by the workshop"): added at start for an older database, existing wishes get 0, a second start changes nothing,
// and a version without the column can still insert wishes (DEFAULT 0), so the way back to the previous version does not break.

const OLD_WISHES = `CREATE TABLE wishes (id INTEGER PRIMARY KEY AUTOINCREMENT, user_id INTEGER, user_name TEXT, model_id INTEGER, link TEXT,
  title TEXT NOT NULL, color TEXT, material TEXT, qty INTEGER NOT NULL DEFAULT 1, note TEXT, status TEXT NOT NULL DEFAULT 'new', answer TEXT,
  planned_id INTEGER, created_at TEXT NOT NULL, updated_at TEXT NOT NULL)`;
/** Columns of the table wishes. */
const columns = (db) => db.prepare('PRAGMA table_info(wishes)').all();

test('an older database gets the column, existing wishes get 0, a second start changes nothing', () => {
  const db = new DatabaseSync(':memory:');
  db.exec(OLD_WISHES);
  db.exec("INSERT INTO wishes (title, created_at, updated_at) VALUES ('alt', 'x', 'x')");
  createStockWorkshopTables(db);
  const c = columns(db).find((x) => x.name === 'entered_by_workshop');
  assert.ok(c, 'column exists');
  assert.equal(c.notnull, 1);
  assert.equal(db.prepare("SELECT entered_by_workshop AS m FROM wishes WHERE title = 'alt'").get().m, 0);
  db.exec("UPDATE wishes SET entered_by_workshop = 1 WHERE title = 'alt'");
  createStockWorkshopTables(db);
  assert.equal(db.prepare("SELECT entered_by_workshop AS m FROM wishes WHERE title = 'alt'").get().m, 1, 'the second start keeps the value');
});

test('a version that does not know the column can insert and read wishes (way back)', () => {
  const db = new DatabaseSync(':memory:');
  createStockWorkshopTables(db);
  db.prepare("INSERT INTO wishes (title, created_at, updated_at) VALUES ('without column', 'x', 'x')").run();
  assert.equal(db.prepare("SELECT entered_by_workshop AS m FROM wishes WHERE title = 'without column'").get().m, 0);
});

// ---------- wish download name ----------
// Download of a wish's file (decision 01.12., from audit run 7 J7-2): "Nur ansehen" and API read keys get a
// neutral file name ("Wunsch-<number>.<extension>") - the guest's original name may contain a name; admin and workshop
// keep the original name.

const WISH = { id: 7, user_id: 3, file_name: 'Vase für Erika Muster.STL', file_state: 'clean' };

/**
 * Wish files with a checked file in a fresh data folder.
 * @returns {ReturnType<typeof createWishFiles>}
 */
function environment() {
  const dir = tempDir('wish-name-');
  fs.mkdirSync(path.join(dir, 'quarantine', '7'), { recursive: true });
  fs.writeFileSync(path.join(dir, 'quarantine', '7', WISH.file_name), 'solid x\nendsolid x\n');
  const ctx = { db: null, HttpError: StubHttpError, library: null, virusScan: null, DATA_DIR: dir, safeName: (s) => s, notifyQuietly: () => undefined };
  return createWishFiles(ctx, { wishById: (id) => (id === 7 ? WISH : undefined), wishPublic: (w) => w });
}

/**
 * Run a download for an account and return the Content-Disposition header.
 * @param {Record<string, any>} me Account
 * @returns {Promise<string>}
 */
async function headFor(me) {
  let head = '';
  const res = new Writable({ write: (_part, _kind, done) => done() }); // stub response: content is discarded
  /** Remember the response header. @type {(status: number, h: Record<string, string>) => void} */
  res.writeHead = (_status, h) => { head = h['Content-Disposition']; };
  await environment().sendFile(res, me, 7, 'file');
  return decodeURIComponent(head);
}

test('neutraler Name: Nummer und Endung (klein), ohne Endung nur die Nummer', () => {
  assert.equal(neutralFileName(WISH), 'Wunsch-7.stl');
  assert.equal(neutralFileName({ id: 8, file_name: 'Erika' }), 'Wunsch-8');
});

test('„Nur ansehen“ und Leseschlüssel bekommen den neutralen Namen, Admin und Werkstatt den Originalnamen', async () => {
  assert.match(await headFor({ role: 'view' }), /filename\*=UTF-8''Wunsch-7\.stl$/);
  assert.match(await headFor({ role: 'view', api: true }), /Wunsch-7\.stl$/);
  assert.ok(!/Erika/.test(await headFor({ role: 'view' })));
  assert.match(await headFor({ role: 'admin' }), /Vase für Erika Muster\.STL$/);
  assert.match(await headFor({ role: 'workshop' }), /Erika/);
});
