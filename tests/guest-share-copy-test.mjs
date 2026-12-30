// Deleting a guest also removes the copy of their file that the app put into the share of the print files, through the app's own
// wiring: "put in share" by the real route, deletion by the start of the app (old app guests are removed with everything). A copy stays
// if its content differs, if a record that stays needs it, or if it is a link.
import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { shareCopyNote } from '../layerholm/lib/guests/share-copy.js';
import { ok, skip, startServer, client, setFeatures } from './helpers.mjs';

const app = await startServer({ keepData: true });
const share = path.join(app.data, 'printfiles', 'Drucke');
const queue = path.join(app.data, 'queue');
/** Content of a test file. */
const content = (/** @type {string} */ name) => Buffer.from(`solid ${name}\n`);
let restarted = null;

/** Upload a model and put it into the share by the app's routes. @returns {Promise<number>} model */
async function shared(call, file, data = content(file)) {
  const id = Number((await call('POST', `library/upload?name=${file}`, data, 'a', 'application/octet-stream')).body.id);
  await call('POST', `library/${id}/share`);
  return id;
}

/** A guest with one wish whose model is the given library model. @returns {number} wish */
function guestWith(db, no, model, extra = {}) {
  const user = Number(db.prepare("INSERT INTO users (name, pass, role, created_at) VALUES (?, 'x', 'guest', 'x')").run(`Gast ${no}`).lastInsertRowid);
  const wish = { user_id: user, user_name: `Guest ${no}`, title: `Wish ${no}`, status: 'new', model_id: model, model_from_wish: 1, ...extra };
  const cols = Object.keys(wish);
  const sql = `INSERT INTO wishes (${cols.join(', ')}, created_at, updated_at) VALUES (${cols.map(() => '?').join(', ')}, 'x', 'x')`;
  return Number(db.prepare(sql).run(...Object.values(wish)).lastInsertRowid);
}

/** Printed wish: queue entry and file, project, and the copy the app fetched back from the printer under a second name. */
function printedWish(db, model) {
  const project = Number(db.prepare("INSERT INTO projects (name, created_at) VALUES ('Wish 6', 'x')").run().lastInsertRowid);
  const wish = guestWith(db, 6, model, { project_id: project, status: 'accepted' });
  fs.mkdirSync(queue, { recursive: true });
  fs.writeFileSync(path.join(queue, 'abc123-f.gcode.3mf'), 'G1 X1 guest');
  fs.writeFileSync(path.join(share, 'f (1).gcode.3mf'), 'G1 X1 guest');
  shareCopyNote(db, share, { file: 'f (1).gcode.3mf', present: false }); // as the app notes it when it fetches the file
  db.prepare("INSERT INTO planned_prints (name, file, wish_id, done, created_at) VALUES ('f', 'abc123-f.gcode.3mf', ?, 1, 'x')").run(wish);
  db.prepare("INSERT INTO prints (name, date, file_name, project_id) VALUES ('f', '2026-12-01', 'f (1).gcode.3mf', ?)").run(project);
}

/** A link in the share that points at a file with the guest's content; false where links cannot be created. */
function linkInShare(file) {
  const target = path.join(app.data, 'elsewhere.stl');
  fs.writeFileSync(target, content(file));
  fs.rmSync(path.join(share, file));
  try { fs.symlinkSync(target, path.join(share, file)); return true; } catch { fs.writeFileSync(path.join(share, file), content(file)); return false; }
}

try {
  const call = client(app.H);
  await call('POST', 'auth/setup', { name: 'chef', password: 'Test-Passwort-1' });
  await setFeatures(call, { library: true, wishes: true });
  const early = new DatabaseSync(path.join(app.data, 'layerholm.db'));
  ok(!!early.prepare("SELECT 1 FROM settings WHERE key = 'share_copies'").get(), 'the notes about copies start with the app, before the first copy');
  early.close();
  const same = await shared(call, 'a.stl'), changed = await shared(call, 'b.stl');
  const twin = await shared(call, 'c.stl'), own = await call('POST', 'library/upload?name=c.stl', content('c.stl'), 'a', 'application/octet-stream');
  const printed = await shared(call, 'd.stl'), linked = await shared(call, 'e.stl'), fetched = await shared(call, 'f.stl', content('other'));
  ok(['a', 'b', 'c', 'd', 'e'].every((n) => fs.existsSync(path.join(share, `${n}.stl`))) && own.body.id > 0, 'the app put the copies into the share');
  await app.stop();

  const db = new DatabaseSync(path.join(app.data, 'layerholm.db'));
  [same, changed, twin, printed, linked].forEach((model, i) => guestWith(db, i + 1, model));
  fs.writeFileSync(path.join(share, 'b.stl'), 'solid B.stl\n'); // same size, changed content
  db.prepare("INSERT INTO prints (name, date, file_name) VALUES ('own print', '2026-12-01', 'd.stl')").run();
  const links = linkInShare('e.stl');
  printedWish(db, fetched);
  fs.writeFileSync(path.join(share, 'own.gcode.3mf'), 'G1 X1 guest'); // the owner's own copy of the same file, put there by hand
  db.prepare("INSERT INTO prints (name, date, file_name, project_id) VALUES ('x', '2026-12-01', 'own.gcode.3mf', (SELECT id FROM projects WHERE name = 'Wish 6'))").run();
  db.close();

  restarted = await app.restartServer();
  /** Is the file still in the share? */
  const there = (/** @type {string} */ f) => fs.existsSync(path.join(share, f));
  ok(!there('a.stl'), 'unchanged copy of the guest file is gone');
  ok(there('b.stl') && String(fs.readFileSync(path.join(share, 'b.stl'))) === 'solid B.stl\n', 'a changed file of the same name and size stays');
  ok(there('c.stl'), 'the copy stays while a model of the workshop with the same file needs it');
  ok(there('d.stl'), 'the copy stays while a print of the workshop names it');
  if (links) ok(fs.lstatSync(path.join(share, 'e.stl'), { throwIfNoEntry: false })?.isSymbolicLink() && fs.existsSync(path.join(app.data, 'elsewhere.stl')),
    'a link is not followed or removed');
  else skip('links cannot be created here');
  ok(!there('f (1).gcode.3mf'), 'the fetched copy of the printed guest file is gone');
  ok(there('own.gcode.3mf'), 'a file the owner put there by hand stays');
} catch (e) {
  ok(false, `stopped: ${e.stack}`);
} finally {
  await (restarted ?? app).stop();
  fs.rmSync(app.data, { recursive: true, force: true });
}
