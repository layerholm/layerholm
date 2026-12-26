// Preload for an app server under test (tests/end-due-test.mjs): the process ends for real, without any clean-up, just before the first
// database statement that matches the expression in the file LH_KILL_AT (statement and its values). The file is used up.
import fs from 'node:fs';
import { DatabaseSync } from 'node:sqlite';

const FILE = String(process.env.LH_KILL_AT);
const probe = new DatabaseSync(':memory:');
const statement = Object.getPrototypeOf(probe.prepare('SELECT 1'));
probe.close();
const run = statement.run;
/** Run a statement, unless the process is to end here. @param {...any} values */
statement.run = function runOrDie(...values) {
  if (fs.existsSync(FILE) && new RegExp(fs.readFileSync(FILE, 'utf8')).test(`${this.sourceSQL} ${values.join(' ')}`)) {
    fs.rmSync(FILE);
    process.kill(process.pid, 'SIGKILL');
  }
  return run.apply(this, values);
};
