// A print whose end nobody saw: the detail window preselects no result and saving asks for one; the row of its project group
// says how many prints are not rated yet.
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { client, ok, startServer } from './helpers.mjs';
import { APP_STARTED, edgeSession, requireEdge } from './edge-page.mjs';

requireEdge();
const app = await startServer({});
const call = client(app.H);
await call('POST', 'auth/setup', { name: 'chef', password: 'admin-password-1234' });

/** Run one statement on the server's database. @param {string} sql @returns {number} new row */
function add(sql, ...args) {
  const db = new DatabaseSync(path.join(app.data, 'layerholm.db'));
  try { return Number(db.prepare(sql).run(...args).lastInsertRowid); } finally { db.close(); }
}

const printer = add("INSERT INTO printers (name, model, active, created_at) VALUES ('P1', '', 1, '2026-12-01')");
const project = add("INSERT INTO projects (name, created_at) VALUES ('Crate', '2026-12-01')");
const open = add('INSERT INTO prints (printer_id, name, date, duration_s, success, review, project_id, grams) VALUES (?, \'Part\', \'2026-12-01\', 3600, 1, 1, ?, 10)',
  printer, project);
add("INSERT INTO printer_jobs (printer_id, task_key, name, started_at, ended_at, state, print_id) VALUES (?, 'k', 'Part', '2026-12-01', '2026-12-01', 'UNKNOWN', ?)",
  printer, open);

const SELECT = "document.querySelector('#modal[open] select[name=result]')";
const SAVE = "document.querySelector('#modal[open] button[type=submit]').click()";

await edgeSession('edge-unseen-', app, { jar: call.jar }, async (page) => {
  await page.open('#printer?t=history', `${APP_STARTED} && document.querySelector('[data-dv=project]')`);
  await page.inPage("document.querySelector('[data-dv=project]').click()");
  await page.waitFor("document.querySelector('[data-pjg]')");
  const row = await page.inPage("document.querySelector('[data-pjg] .sub').textContent");
  ok(row.includes('1 noch nicht bewertet'), `group row (${row})`);
  await page.inPage(`(async () => printsPrintDetail((await api('GET', 'prints'))[0], await api('GET', 'projects?fields=pick'), []))()`);
  await page.waitFor(SELECT);
  ok((await page.inPage(`${SELECT}.value`)) === '', 'detail window: no result preselected');
  await page.inPage("window.said = []; toast = (text) => window.said.push(text)");
  await page.inPage(SAVE);
  await page.settled();
  const said = await page.inPage('window.said.join()');
  ok(said === 'Wähle zuerst das Ergebnis.', `saving asks for the result (${said})`);
  ok((await call('GET', `prints?id=${open}`)).body[0].review === 1, 'the print is still to be rated');
  await page.inPage(`${SELECT}.value = 'failed'; ${SAVE}`);
  ok(await page.waitFor("!document.querySelector('#modal[open]')"), 'with a result the window saves and closes');
  const saved = (await call('GET', `prints?id=${open}`)).body[0];
  ok(saved.review === 0 && saved.success === 0, `the chosen result is stored (review ${saved.review}, success ${saved.success})`);
});
