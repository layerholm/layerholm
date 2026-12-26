// The process dies in the middle of "Richtig starten" and in the middle of a restore: after the restart everything is as before, never half.
import path from 'node:path';
import crypto from 'node:crypto';
import fs from 'node:fs';
import { pathToFileURL } from 'node:url';
import { DatabaseSync } from 'node:sqlite';
import { ok, startServer, client, tempDir, waitUntil } from './helpers.mjs';
import { ADDRESS, mustCall, setUpSeller } from './test-mode-setup.mjs';

const password = crypto.randomBytes(9).toString('hex');
// kills the server right after the test records are deleted, before the transaction is committed, once the flag file exists
const flag = path.join(tempDir('kill-flag-'), 'now');
const hook = path.join(tempDir('kill-hook-'), 'hook.mjs');
fs.writeFileSync(hook, `import fs from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
const exec = DatabaseSync.prototype.exec;
DatabaseSync.prototype.exec = function (sql) {
  const out = exec.call(this, sql);
  if (sql.includes('DELETE FROM customers WHERE is_test = 1') && fs.existsSync(${JSON.stringify(flag)})) process.kill(process.pid, 'SIGKILL');
  return out;
};`);

const s = await startServer({ keepData: true, args: ['--import', pathToFileURL(hook).href] });
const data = s.data;
const must = mustCall(client(s.H));
/** Everything the switch touches. */
function everything() {
  const db = new DatabaseSync(path.join(data, 'layerholm.db'));
  try {
    return JSON.stringify(['projects', 'customers', 'invoices', 'payments', 'test_project_state', "settings WHERE key = 'invoice_test' OR key GLOB 'test_*'"]
      .map((t) => db.prepare(`SELECT * FROM ${t}`).all()));
  } finally { db.close(); }
}
/** Start again without the flag and check that nothing changed. */
async function restartAndCompare(before, label) {
  fs.rmSync(flag);
  ok(await waitUntil(() => s.srv.exitCode !== null || s.srv.signalCode !== null), `${label}: the process died`);
  const next = await startServer({ data, keepData: true, args: ['--import', pathToFileURL(hook).href] });
  ok(everything() === before, `${label}: after the restart everything is as before`);
  return next;
}
let running = s;
try {
  await setUpSeller(must, password);
  const p = await must('POST', 'projects', { name: 'Halter' });
  await must('PUT', `projects/${p.id}`, { name: 'Halter', price_agreed: 10 });
  await must('POST', 'invoices/test-mode', { action: 'start' });
  const c = await must('POST', 'customers', { name: 'Probekunde', ...ADDRESS });
  await must('PUT', `projects/${p.id}`, { name: 'Halter', customer_id: c.id });
  const inv = await must('POST', `invoices/project/${p.id}`, {});
  await must('POST', `invoices/${inv.id}/payment`, { amount: 10 });
  const during = (await must('POST', 'backups', {}))[0].name;
  const before = everything();
  fs.writeFileSync(flag, '1');
  await must('POST', 'invoices/test-mode', { action: 'finish', confirm: true }).catch(() => {}); // expected: the server dies, the connection breaks
  running = await restartAndCompare(before, '"Richtig starten"');
  const call = client(running.H), again = mustCall(call);
  await again('POST', 'auth/login', { name: 'chef', password });
  ok((await again('POST', 'invoices/test-mode', { action: 'finish', confirm: true })).deleted.invoices === 1, 'the second try goes through');
  const live = everything();
  fs.writeFileSync(flag, '1');
  await again('POST', `backups/${during}/restore`, {}).catch(() => {}); // expected: the server dies
  s.srv = running.srv;
  running = await restartAndCompare(live, 'restore of a test backup');
} catch (e) {
  ok(false, `${e.stack || e}`);
  console.log(running.log().slice(-2000));
} finally {
  await running.stop();
  fs.rmSync(data, { recursive: true, force: true });
}
process.exit(process.exitCode || 0);
