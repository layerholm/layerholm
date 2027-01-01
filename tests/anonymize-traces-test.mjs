// Anonymizing a customer (Art. 17) also reaches what is no longer there: deleted projects and prints in the trash, prints of a deleted project,
// the address in the app log and in waiting messages (K13-2, f13a3). Every order, and a restore afterwards. And the route that deletes a wish
// remembers its links for a later deletion of the guest.
import path from 'node:path';
import crypto from 'node:crypto';
import { DatabaseSync } from 'node:sqlite';
import { ok, startServer, client } from './helpers.mjs';
import { ADDRESS, mustCall, setUpSeller } from './test-mode-setup.mjs';

const password = crypto.randomBytes(9).toString('hex');
const SECRET = /Beispielfrau|0170 555|erika@example\.org/i;

const s = await startServer({});
const call = client(s.H);
const must = mustCall(call);
/** Run SQL on the database of the server. */
function db(fn) {
  const d = new DatabaseSync(path.join(s.data, 'layerholm.db'));
  try { return fn(d); } finally { d.close(); }
}
const TABLES = ['customers', 'projects', 'prints', 'planned_prints', 'trash', 'app_log', 'notify_queue', 'alert_state', 'project_work_steps', 'slip_steps'];
/** Everything that could still carry the name. */
const everything = () => db((d) => TABLES.map((t) => `${t}: ${JSON.stringify(d.prepare(`SELECT * FROM ${t}`).all())}`));
/** Those that still carry it. @returns {string[]} */
const leaks = () => everything().filter((t) => SECRET.test(t)).map((t) => t.slice(0, 300));

try {
  await setUpSeller(must, password);
  const k = await must('POST', 'customers', { name: 'Erika Beispielfrau', phone: '0170 555', email: 'erika@example.org', ...ADDRESS });
  /** A project of the customer with a note. @param {string} name @returns {Promise<number>} */
  const project = async (name) => {
    const p = await must('POST', 'projects', { name });
    await must('PUT', `projects/${p.id}`, { name, customer_id: k.id, notes: 'Erika Beispielfrau Tel 0170 555', price_agreed: 10 });
    return p.id;
  };
  const gone = await project('Schild für Erika Beispielfrau');
  const kept = await project('Halter Beispielfrau');
  const invoiced = await project('Dose Beispielfrau');
  await must('POST', `invoices/project/${invoiced}`, {}); // the customer stays current when restoring
  db((d) => {
    for (const [pid, name] of [[gone, 'Schild Beispielfrau'], [kept, 'Halter Beispielfrau']]) {
      const add = "INSERT INTO prints (name, date, project_id, notes, person, file_name) VALUES (?, '2026-01-02', ?, ?, ?, ?)";
      d.prepare(add).run(name, pid, 'Anruf 0170 555', 'Erika Beispielfrau', 'beispielfrau.3mf');
    }
    d.prepare("INSERT INTO app_log (ts, level, area, text, user) VALUES ('2026-01-01T00:00:00Z', 'info', 'mail', 'Invoice to erika@example.org', 'chef')").run();
    d.prepare("INSERT INTO notify_queue (ts, type, msg) VALUES ('2026-01-01', 'due', ?)").run(JSON.stringify({ title: 'Liefertermin Erika Beispielfrau' }));
    d.prepare("INSERT OR REPLACE INTO alert_state (key, value) VALUES ('hook:1', ?)").run(JSON.stringify({ payload: { text: 'Erika Beispielfrau' } }));
  });
  db((d) => {
    const step = d.prepare('INSERT INTO project_work_steps (project_id, name, minutes) VALUES (?, ?, 5)');
    for (const pid of [gone, kept]) for (const name of ['Gravur Beispielfrau', 'Rückruf 0170 555', 'Schleifen']) step.run(pid, name);
  });
  // order 1: print, then project deleted, both lie in the trash
  const printId = db((d) => d.prepare('SELECT id FROM prints WHERE project_id = ?').get(gone).id);
  await must('DELETE', `prints/${printId}`);
  await must('DELETE', `projects/${gone}`);
  db((d) => d.prepare("INSERT INTO prints (name, date, project_id) VALUES ('Probedruck Beispielfrau', '2026-01-03', ?)").run(gone)); // a print the deleted project keeps
  ok(leaks().some((t) => t.startsWith('trash')), 'before: the trash carries the name');
  const before = (await must('POST', 'backups', {}))[0].name;
  await must('POST', `sales/gdpr/${k.id}`, { confirm: 'ANONYMISIEREN' });
  ok(leaks().length === 0, `after anonymizing nothing carries the name (${leaks().join(' | ')})`);
  const steps = db((d) => d.prepare('SELECT name FROM project_work_steps WHERE project_id = ? ORDER BY id').all(kept).map((r) => r.name));
  ok(steps.length === 3 && steps[2] === 'Schleifen', `the work steps stay, only the name goes (${steps.join(', ')})`);
  ok(db((d) => d.prepare('SELECT COUNT(*) AS n FROM trash').get().n) === 0, 'the trash entries of the deleted project and print are gone');
  ok(/\[Kunde\]/.test(everything().find((t) => t.startsWith('app_log'))), 'the log line stays, without the address');
  // order 2: deleted after anonymizing: the trash gets the cleaned rows
  await must('DELETE', `projects/${kept}`);
  ok(leaks().length === 0, 'a project deleted afterwards lies in the trash without the name');
  // restore the state before the deletion of the customer
  await must('POST', `backups/${before}/restore`, {});
  await must('POST', 'auth/login', { name: 'chef', password });
  const inDb = ['customers', 'projects', 'prints', 'trash'].flatMap((t) => everything().filter((x) => x.startsWith(t) && SECRET.test(x)));
  ok(inDb.length === 0, `restoring an older backup brings no name back (${inDb.join(' | ').slice(0, 300)})`);

  // the route that deletes a wish remembers where it led
  const wish = db((d) => {
    d.prepare("INSERT INTO users (name, pass, role) VALUES ('Greta', 'x', 'guest')").run();
    const user = d.prepare("SELECT id FROM users WHERE name = 'Greta'").get().id;
    const add = 'INSERT INTO wishes (user_id, user_name, title, project_id, note, status, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)';
    return Number(d.prepare(add).run(user, 'Greta', 'Schild', invoiced, 'Tel 1', 'new', '2026-01-01', '2026-01-01').lastInsertRowid);
  });
  const { ui } = await must('GET', 'settings');
  await must('PUT', 'settings', { ui: { ...ui, features: { ...ui.features, wishes: true } } });
  await must('DELETE', `wishes/${wish}`);
  ok(db((d) => d.prepare('SELECT COUNT(*) AS n FROM wish_traces WHERE wish_id = ?').get(wish).n) === 1, 'deleting a wish keeps its links for the guest deletion');
} catch (e) {
  ok(false, `${e.stack || e}`);
  console.log(s.log().slice(-2000));
} finally {
  await s.stop();
}
process.exit(process.exitCode || 0);
