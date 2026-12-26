// Copies of a guest's file that the app itself put into the share of the print files: "put in share" of the library model
// and the file fetched back from the printer. Deleting the guest removes such a copy only if its content equals a file of the
// guest, it is a regular file (no link) and no record that stays still needs it. Entry: shareCopiesPlan(db, places, guest) →
// call the returned function after the records of the guest are gone. The guest files are read before, they disappear with them.
import fs from 'node:fs';
import path from 'node:path';
import { createHash } from 'node:crypto';
import { tableExists } from '../util/util.js';

const CHUNK_BYTES = 1 << 20;

/**
 * The guest's side of the comparison.
 * @typedef {object} GuestFiles
 * @property {number[]} wishes numbers of the wishes
 * @property {number[]} models library models made from guest files
 * @property {Array<{ file?: unknown }>} entries queue entries of the wishes
 * @property {Array<Record<string, any>>} prints prints of the wishes, trash included
 */

/** Size and hash of a regular file (no link); null if there is none or it cannot be read. @param {string} file @returns {string|null} */
function contentKey(file) {
  try {
    const st = fs.lstatSync(file);
    return st.isFile() ? `${st.size}:${hashOf(file)}` : null;
  } catch { return null; /* missing or unreadable: nothing to prove, nothing to delete */ }
}

/** SHA-256 of a file, read in pieces (print files can be large). @param {string} file @returns {string} */
function hashOf(file) {
  const hash = createHash('sha256'), buf = Buffer.alloc(CHUNK_BYTES), fd = fs.openSync(file, 'r');
  try {
    for (let n = fs.readSync(fd, buf); n > 0; n = fs.readSync(fd, buf)) hash.update(buf.subarray(0, n));
  } finally { fs.closeSync(fd); }
  return hash.digest('hex');
}

/** Regular files directly in a folder (none if it does not exist). @param {string} dir @returns {string[]} */
function filesIn(dir) {
  if (!fs.existsSync(dir)) return [];
  return fs.readdirSync(dir, { withFileTypes: true }).filter((e) => e.isFile()).map((e) => path.join(dir, e.name));
}

/**
 * The files of the guest as they exist now: quarantine of the wishes, their library models, their queue files.
 * @param {import('./guest-workshop.js').Places} places
 * @param {GuestFiles} guest
 * @returns {Array<{ name: string, full: string }>} name = the name a copy in the share would carry
 */
function guestFiles(places, guest) {
  const uploads = guest.wishes.flatMap((id) => filesIn(path.join(places.dataDir || '.', 'quarantine', String(Number(id)))));
  const models = guest.models.map((id) => places.modelOf?.(id)).filter((m) => m !== null && m !== undefined);
  const queued = places.queueDir ? guest.entries.filter((e) => e.file).map((e) => ({ file: String(e.file) })) : [];
  return [
    ...uploads.map((full) => ({ name: path.basename(full), full })),
    ...models.map((m) => ({ name: places.shareName ? places.shareName(m.file) : path.basename(m.file), full: m.full })),
    ...queued.map((e) => ({ name: path.basename(e.file).replace(/^[0-9a-z]+-/, ''), full: path.join(String(places.queueDir), path.basename(e.file)) })),
  ];
}

/**
 * Names under which the printer jobs and prints of the guest know their file (fetched copies can be called "name (1).3mf").
 * @param {import('../core/types.js').Db} db
 * @param {Array<Record<string, any>>} prints
 * @returns {string[]}
 */
function printedNames(db, prints) {
  const jobs = tableExists(db, 'printer_jobs') ? db.prepare('SELECT file_name FROM printer_jobs WHERE print_id = ?') : null;
  return prints.flatMap((p) => [p.file_name, ...(jobs ? jobs.all(Number(p.id)).map((j) => j.file_name) : [])]).filter(Boolean).map(String);
}

/** Does a row match? Table and condition are fixed text of this file. @param {import('../core/types.js').Db} db @param {string} table @param {string} where @param {string} name */
const rowHas = (db, table, where, name) => tableExists(db, table) && !!db.prepare(`SELECT 1 FROM ${table} WHERE ${where}`).get(name);

/** Does a print in the trash still point at the file? @param {import('../core/types.js').Db} db @param {string} name @returns {boolean} */
function trashNeeds(db, name) {
  if (!tableExists(db, 'trash')) return false;
  const needle = `"file_name":${JSON.stringify(name)}`;
  return db.prepare('SELECT data FROM trash').all().some((z) => String(z.data).includes(needle));
}

/**
 * Does a library model that stays have this very file under this name?
 * @param {import('../core/types.js').Db} db
 * @param {import('./guest-workshop.js').Places} places
 * @param {string} name name in the share
 * @param {string} key size and hash of the copy
 */
function modelNeeds(db, places, name, key) {
  if (!tableExists(db, 'models') || !places.modelOf) return false;
  const shareName = places.shareName ?? path.basename;
  return db.prepare('SELECT id FROM models').all().map((r) => places.modelOf?.(Number(r.id)))
    .some((m) => !!m && shareName(m.file).toLowerCase() === name.toLowerCase() && contentKey(m.full) === key);
}

/**
 * Does a record that stays need the file? Called after the guest's records are gone.
 * @param {import('../core/types.js').Db} db
 * @param {import('./guest-workshop.js').Places} places
 * @param {string} name name in the share
 * @param {string} key size and hash of the copy
 * @returns {boolean}
 */
function stillNeeded(db, places, name, key) {
  return rowHas(db, 'prints', 'namekey(file_name) = namekey(?)', name) || rowHas(db, 'printer_jobs', 'namekey(file_name) = namekey(?)', name)
    || rowHas(db, 'planned_prints', "namekey(substr(file, instr(file, '-') + 1)) = namekey(?)", name)
    || trashNeeds(db, name) || modelNeeds(db, places, name, key);
}

/**
 * Note the guest's files and the names their copies can have in the share.
 * @param {import('../core/types.js').Db} db
 * @param {import('./guest-workshop.js').Places} places
 * @param {GuestFiles} guest
 * @returns {() => void} removes the copies; call it after the guest's records are gone
 */
export function shareCopiesPlan(db, places, guest) {
  const dir = places.printfilesDir;
  if (!dir) return () => {};
  const files = guestFiles(places, guest);
  const keys = new Set(files.map((f) => contentKey(f.full)).filter(Boolean));
  const names = new Set([...files.map((f) => f.name), ...printedNames(db, guest.prints)].map((n) => path.basename(n)));
  return () => {
    for (const name of names) {
      const copy = path.join(dir, name), key = contentKey(copy);
      if (key && keys.has(key) && !stillNeeded(db, places, name, key)) fs.rmSync(copy, { force: true });
    }
  };
}
