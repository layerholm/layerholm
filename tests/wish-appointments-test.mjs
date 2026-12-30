// Appointments, progress and board (owner wishes of 03.12.; lib/guests/wish-appointment.js, lib/core/project-board.js, lib/core/features.js):
// 1. Calendar needs the board; 2. "Fertig bis" (done by) on the wish (project, calendar); 3. wish date with a check on accepting (guests enter it in the gate, the workshop here);
// 4. "In Bearbeitung" (in progress) (n prints); 5. board only for selected projects (default, checkbox, usage type, function off, database switch).
// Each function can be switched off; the data is kept.
import crypto from 'node:crypto';
import { DatabaseSync } from 'node:sqlite';
import { ok, startServer, client, APP_URL } from './helpers.mjs';
import { localDay } from './local-day.mjs';
import { OLD_WISH_DONE_BY, OLD_WISH_CHECK_FIELD } from './legacy/german-data-slice2.mjs';

const { FEATURES } = await import(`${APP_URL}/lib/core/features.js`);
const { boardColumnCreate, onBoard } = await import(`${APP_URL}/lib/core/project-board.js`);
const { appointmentRead, editingText } = await import(`${APP_URL}/lib/guests/wish-appointment.js`);

// ---- pure parts (fixed "today") ----
/** Error with status, as the app throws it for feedback (HttpError). */
const error = class extends Error {
  /** @param {number} status @param {string} text */
  constructor(status, text) { super(text); this.status = status; }
};
const TODAY = '2026-12-07';
ok(FEATURES.find((f) => f.key === 'calendar').needs?.includes('board'), 'Kalender braucht die Tafel (braucht: board)');
ok(['board_selection', 'wish_dates', 'wish_progress'].every((k) => FEATURES.some((f) => f.key === k &&
  f.defaultOn !== false)), 'die drei neuen Schalter gibt es, standardmäßig an');
/** Status with which appointmentRead rejects a value (null = accepted). @param {unknown} value @returns {number|null} */
function throws(value) {
  try { appointmentRead(value, TODAY, error, 'Wunschtermin'); return null; } catch (e) { return e.status; /* the status is the result of the test */ }
}
ok(appointmentRead('', TODAY, error) === null && appointmentRead(null, TODAY, error) === null &&
  appointmentRead('2026-12-07', TODAY, error) === '2026-12-07', 'Termin: leer = keiner, heute geht');
ok(throws('2026-12-06') === 400 && throws('2026-02-30') === 400 && throws('tomorrow') === 400 && throws(20261231) === 400 && throws('2027-12-09') === 400 &&
  appointmentRead('2027-12-08', TODAY, error) === '2027-12-08',
  'Termin: Vergangenheit, unechtes Datum, Text, Zahl und mehr als ein Jahr voraus abgelehnt');
ok(editingText([{ qty: 1, done_qty: 0 }]) === 'In Bearbeitung' && editingText([{ qty: 10, done_qty: 5 }, { qty: 2, done_qty: 0 }]) === 'In Bearbeitung (5 von 12 Teilen fertig)',
  'Text „In Bearbeitung“ nennt fertige Teile, nicht Drucke');
ok(onBoard(1, {}) === true && onBoard(0, {}) === false && onBoard(null, {}) === false && onBoard(null, { usage_type: 'selling' }) === true &&
  onBoard(0, { usage_type: 'selling' }) === false,
  'Tafel-Haken: gesetzt/nicht gesetzt gelten, unentschieden folgt der Nutzungsart');
{
  // switch of an older database: wish projects on, all others undecided; second run changes nothing
  const db = new DatabaseSync(':memory:');
  db.exec('CREATE TABLE projects (id INTEGER PRIMARY KEY, name TEXT); CREATE TABLE wishes (id INTEGER PRIMARY KEY, project_id INTEGER);');
  db.exec("INSERT INTO projects (id, name) VALUES (1, 'Wish'), (2, 'Calibration'), (3, 'KG-Rohre'); INSERT INTO wishes (id, project_id) VALUES (1, 1), (2, NULL);");
  boardColumnCreate(db);
  /** State of the column show_board as text. @returns {string} */
  const read = () => JSON.stringify(db.prepare('SELECT id, show_board FROM projects ORDER BY id').all().map((r) => [r.id, r.show_board]));
  ok(read() === '[[1,1],[2,null],[3,null]]', `Umstellung: Wunsch-Projekt an, andere unentschieden (${read()})`);
  db.exec('UPDATE projects SET show_board = 1 WHERE id = 2'); boardColumnCreate(db);
  ok(read() === '[[1,1],[2,1],[3,null]]', 'zweiter Start ändert nichts mehr');
  boardColumnCreate(new DatabaseSync(':memory:')); // without tables: no error
  ok(true, 'ohne Tabelle projects passiert nichts');
}

// ---- with the app running ----
const s = await startServer();
const call = client(s.H);
const PW = crypto.randomBytes(9).toString('hex');
/** Day in n days as YYYY-MM-DD. @param {number} n @returns {string} */
const tag = (n) => localDay(n);
/** Names of the projects on the board. @returns {Promise<string[]>} */
const board = async () => (await call('GET', 'sales/board')).body.projects.map((p) => p.name);
/** Set the feature switches. @param {Record<string, boolean>} features @returns {Promise<void>} */
const toggle = async (features) => {
  const st = (await call('GET', 'settings')).body;
  await call('PUT', 'settings', { ui: { ...(st.ui || {}), features: { ...((st.ui || {}).features || {}), ...features } } });
};
/** Wish from the point of view of the workshop ('a') or a guest. @param {number} id @param {string} [who] @returns {Promise<any>} */
const wish = async (id, who = 'a') => (await call('GET', 'wishes', undefined, who)).body.items.find((w) => w.id === id);

try {
  await call('POST', 'auth/setup', { name: 'chef', password: PW });
  await toggle({ wishes: true, queue: true, delivery_date: true });

  // ---- 5. Board only for selected projects ----
  const calib = (await call('POST', 'projects', { name: 'Kalibrierung' })).body;
  ok(calib.show_board === null || calib.show_board === undefined, 'selbst angelegtes Projekt: Haken nicht entschieden');
  ok(!(await board()).includes('Kalibrierung'), 'selbst angelegtes Projekt steht nicht auf der Tafel');
  await call('PUT', `projects/${calib.id}`, { name: 'Kalibrierung', show_board: true });
  ok((await board()).includes('Kalibrierung'), 'Haken „Auf der Tafel zeigen“ → Projekt steht auf der Tafel');
  await call('PUT', `projects/${calib.id}`, { name: 'Kalibrierung', show_board: false });
  ok(!(await board()).includes('Kalibrierung'), 'Haken weg → wieder runter');
  const w0 = (await call('POST', 'wishes', { title: 'Wunsch-Projekt' })).body;
  await call('POST', `wishes/${w0.id}/project`);
  ok((await board()).includes('Wunsch-Projekt'), 'Projekt aus einem Wunsch steht automatisch auf der Tafel');
  await toggle({ board_selection: false });
  ok((await board()).includes('Kalibrierung'), 'Funktion aus: alle Projekte stehen auf der Tafel (wie früher)');
  await toggle({ board_selection: true });
  ok(!(await board()).includes('Kalibrierung'), 'Funktion wieder an: Auswahl gilt wieder');
  await call('PUT', 'settings', { usage_type: 'selling' });
  const sale = (await call('POST', 'projects', { name: 'Vereinsschilder' })).body;
  ok((await board()).includes('Vereinsschilder') &&
    !(await board()).includes('Kalibrierung'), 'Ich verkaufe: neue Projekte standardmäßig auf der Tafel, ausdrücklich abgewählte nicht');
  await call('PUT', 'settings', { usage_type: 'personal' });
  ok(!(await board()).includes('Vereinsschilder') && sale.id > 0, 'zurück auf „Nur für mich“: unentschiedene Projekte wieder runter');
  await toggle({ wishes: true, queue: true, delivery_date: true, board: true, calendar: true,
    wish_dates: true, wish_progress: true, board_selection: true }); // switching the usage type sets the defaults

  // ---- 3. desired date of the guest ----
  const gut = (await call('POST', 'wishes', { title: 'Geschenk', wanted_by: tag(12) })).body;
  ok(gut.wanted_by === tag(12), `Wunschtermin angegeben (${gut.wanted_by})`);
  for (const [value, what] of [[tag(-1), 'Vergangenheit'], ['2026-02-30', 'unechtes Datum'], ['bald', 'Text'], [tag(400), 'über ein Jahr']]) {
    ok((await call('POST', 'wishes', { title: 'x', wanted_by: value })).status === 400, `Wunschtermin abgelehnt: ${what}`);
  }
  ok((await call('POST', 'wishes', { title: 'without' })).body.wanted_by === null, 'ohne Wunschtermin bleibt er leer');
  await toggle({ wish_dates: false });
  ok((await call('POST', 'wishes', { title: 'off', wanted_by: tag(10) })).body.wanted_by === null, 'Funktion aus: Wunschtermin wird nicht angenommen');
  ok((await call('POST', `wishes/${gut.id}/appointment`, { done_by: tag(15) })).status === 404, 'Funktion aus: „Fertig bis“ gesperrt');
  await toggle({ wish_dates: true });

  // ---- Accepting checks the load up to the wish date ----
  await call('PUT', 'settings', { cal_max_orders: 1 });
  const full = (await call('POST', 'projects', { name: 'Schon voll', due_date: tag(12), stage: 'printing' })).body;
  const plan = (await call('POST', `wishes/${gut.id}/plan`)).body;
  ok(plan.appointment_check && plan.appointment_check.too_much === true && plan.appointment_check.next_free > tag(12) && plan.appointment_check.date === tag(12),
    `Annehmen: Wunschtermin ist knapp, nächster freier Tag ${plan.appointment_check && plan.appointment_check.next_free}`);
  ok(plan.appointment_check.items.some((i) => i.name === 'Schon voll'), 'Prüfung nennt, was an dem Tag schon ansteht');
  const free = (await call('POST', 'wishes', { title: 'Locker', wanted_by: tag(40) })).body;
  const planFree = (await call('POST', `wishes/${free.id}/plan`)).body;
  ok(planFree.appointment_check && planFree.appointment_check.too_much === false, 'Annehmen: an einem freien Tag kein Hinweis');
  const without = (await call('POST', 'wishes', { title: 'Ohne Termin' })).body;
  ok(!('appointment_check' in (await call('POST', `wishes/${without.id}/plan`)).body), 'ohne Wunschtermin keine Prüfung');
  ok((await call('GET', `wishes/${gut.id}/appointment?date=${tag(12)}`)).body.too_much === true, 'GET wishes/<id>/termin?date= prüft einen beliebigen Tag');
  ok((await call('GET', `wishes/${gut.id}/appointment?date=${tag(50)}`)).body.too_much === false, '… und meldet einen freien Tag als frei');
  ok((await call('GET', `wishes/${gut.id}/appointment?date=tomorrow`)).status === 400, '… Text statt Datum → 400');

  // ---- 2. "Fertig bis" (done by) on the wish ----
  const stillNot = (await call('POST', 'wishes', { title: 'Noch offen' })).body;
  ok((await call('POST', `wishes/${stillNot.id}/appointment`, { done_by: tag(15) })).status === 400, '„Fertig bis“ erst nach der Annahme');
  ok((await call('POST', `wishes/${gut.id}/appointment`, { done_by: tag(-2) })).status === 400 &&
    (await call('POST', `wishes/${gut.id}/appointment`, { done_by: 'bald' })).status === 400,
    '„Fertig bis“ in der Vergangenheit oder als Text abgelehnt');
  ok((await call('POST', `wishes/${gut.id}/appointment`, {})).status === 400, 'ohne Feld done_by → 400');
  ok((await wish(gut.id)).project_id === null, 'vor dem Setzen hat der über die Warteschlange angenommene Wunsch kein Projekt');
  const set = (await call('POST', `wishes/${gut.id}/appointment`, { done_by: tag(14) })).body;
  ok(set.done_by === tag(14) && set.project_id > 0 && set.state.due_date === tag(14), `Fertig bis gesetzt: Projekt ${set.project_id} entstand mit dem Termin`);
  ok((await board()).includes('Geschenk'), 'das dabei entstandene Wunsch-Projekt steht auf der Tafel');
  const calendar = (await call('GET', `sales/calendar?from=${tag(0)}&to=${tag(30)}`)).body;
  ok(calendar.items.some((i) => i.id === set.project_id && i.date === tag(14)), 'der Termin erscheint im Kalender');
  const guest = await wish(gut.id);
  ok(guest.done_by === tag(14) && guest.state.due_date === tag(14) && guest.wanted_by === tag(12), 'Werkstatt sieht „Fertig bis“ und den Wunschtermin des Gasts');
  const nextOne = (await call('POST', `wishes/${gut.id}/appointment`, { done_by: tag(20) })).body;
  ok(nextOne.project_id === set.project_id && nextOne.done_by === tag(20), 'noch einmal setzen ändert den Termin im selben Projekt');
  // old field name of a browser from before the update: still read, answer carries the new name only
  const OLD_FIELD = OLD_WISH_DONE_BY;
  const oldName = (await call('POST', `wishes/${gut.id}/appointment`, { [OLD_FIELD]: tag(21) })).body;
  ok(oldName.done_by === tag(21) && !(OLD_FIELD in oldName) && !(OLD_WISH_CHECK_FIELD in oldName), 'alter Feldname fertig_bis wird angenommen, Antwort nur mit done_by');
  ok((await call('POST', `wishes/${gut.id}/appointment`, { done_by: null })).body.done_by === null, 'Termin löschen: „Fertig bis“ leer, Projekt bleibt');
  ok((await call('POST', `wishes/${without.id}/appointment`, { done_by: null })).body.project_id === null, 'Löschen ohne Projekt legt keins an');
  await toggle({ wish_dates: false });
  ok((await wish(gut.id)).done_by === null, 'Funktion aus: „Fertig bis“ erscheint nicht am Wunsch (Projekt bleibt unberührt)');
  await toggle({ wish_dates: true });

  // ---- 4. in progress ----
  const bear = (await call('POST', 'wishes', { title: 'Halter' })).body;
  const pj = (await call('POST', `wishes/${bear.id}/project`)).body.project_id;
  ok((await wish(bear.id)).in_progress === null && (await wish(bear.id)).status_label === 'Angenommen', 'angenommen ohne Druck: „Angenommen“');
  const d1 = await call('POST', 'prints', { name: 'Halter 1', date: tag(0), duration_s: 600, project_id: pj, items: [] });
  ok(d1.status === 201 || d1.status === 200, `Druck im Projekt angelegt (${d1.status} ${JSON.stringify(d1.body).slice(0, 100)})`);
  const g1 = await wish(bear.id);
  ok(g1.in_progress === 1 && g1.status_label === 'In Bearbeitung' &&
    g1.status === 'accepted', `mit einem Druck: ${g1.status_label} (Stand in der Datenbank bleibt angenommen)`);
  await call('POST', 'prints', { name: 'Halter 2', date: tag(0), duration_s: 600, project_id: pj, items: [] });
  ok((await wish(bear.id)).status_label === 'In Bearbeitung' &&
    (await wish(bear.id)).in_progress === 2, 'zwei Drucke, ein Teil gewünscht: „In Bearbeitung“ ohne Zahl, auch für die Werkstatt');
  await call('PUT', `wishes/${bear.id}`, { status: 'printed' });
  ok((await wish(bear.id)).status_label === 'Gedruckt' &&
    (await wish(bear.id)).in_progress === null, 'danach gilt „Gedruckt“, nicht mehr „In Bearbeitung“');
  // "Gedruckt" (printed) has set the project to "Fertig" (done) (l12d3-6); the wish follows the project, so first reset the project
  await call('PUT', `projects/${pj}`, { name: 'Halter', stage: 'printing' });
  await call('PUT', `wishes/${bear.id}`, { status: 'accepted' });
  await toggle({ wish_progress: false });
  const out = await wish(bear.id);
  ok(out.status_label === 'Angenommen' && (await wish(bear.id)).in_progress === null, 'Funktion aus: wieder nur „Angenommen“');
  await toggle({ wish_progress: true });
  // way via the queue: marker item done = one print, not all of them yet
  const q = (await call('POST', 'wishes', { title: 'Doppelt' })).body;
  await call('POST', `wishes/${q.id}/plan`);
  ok((await wish(q.id)).status_label === 'Angenommen', 'Warteschlange: noch kein erledigter Eintrag → „Angenommen“');
} finally {
  await s.stop();
}
