// Fault injection for tests of failed writes: `--import=<this file>` with WRITE_FAULT_FILE=<control file>. While the control file holds
// "<CODE> <substring>" (ENOSPC, EACCES, EIO …), writing to a path that contains the substring fails like on a full or faulty disk: a little content
// reaches the file first, then the error. "SQL <substring>" instead of a path makes that statement fail like a full database. Without the control
// file everything writes normally, so a test can "free the space" again.
import fs from 'node:fs';
import { Writable } from 'node:stream';
import { DatabaseSync } from 'node:sqlite';

const read = fs.readFileSync, write = fs.writeFileSync, stream = fs.createWriteStream, copy = fs.copyFileSync;

/**
 * The error code if writing this target shall fail now.
 * @param {unknown} target path or SQL text
 * @returns {string} '' = write normally
 */
function fault(target) {
  const control = process.env.WRITE_FAULT_FILE || '';
  if (!control || String(target) === control) return '';
  if (!fs.existsSync(control)) return '';
  const text = String(read(control, 'utf8'));
  const [code, part] = [text.slice(0, text.indexOf(' ')), text.slice(text.indexOf(' ') + 1).trim()];
  return part && String(target).replace(/\\/g, '/').includes(part) ? code : '';
}
/** @param {string} code @returns {Error} the error as node:fs throws it */
const failure = (code) => Object.assign(new Error(`${code}: injected write error`), { code });
/**
 * A full disk leaves the beginning of the file behind.
 * @param {any} target
 * @param {string} code
 * @returns {never}
 */
function half(target, code) {
  write(target, 'half');
  throw failure(code);
}

fs.writeFileSync = /** @type {any} */ ((target, ...rest) => { const code = fault(target); return code ? half(target, code) : write(target, ...rest); });
fs.copyFileSync = /** @type {any} */ ((from, to, ...rest) => { const code = fault(to); return code ? half(to, code) : copy(from, to, ...rest); });
for (const name of /** @type {const} */ (['writeFile', 'copyFile', 'cp'])) {
  const original = /** @type {any} */ (fs.promises[name]);
  /** @type {any} */ (fs.promises)[name] = async (/** @type {any} */ a, /** @type {any} */ b, /** @type {any[]} */ ...rest) => {
    const to = name === 'writeFile' ? a : b, code = fault(to);
    if (!code) return original(a, b, ...rest);
    if (name === 'cp') fs.mkdirSync(to, { recursive: true });
    return half(name === 'cp' ? `${to}/half` : to, code);
  };
}
fs.createWriteStream = /** @type {any} */ ((target, options) => {
  const code = fault(target);
  if (!code) return stream(target, options);
  write(target, 'half');
  return new Writable({ write: (_chunk, _encoding, done) => done(failure(code)) });
});
// the package reader writes through file descriptors: remember which path each one has
const open = fs.openSync, toDescriptor = fs.write, paths = new Map();
fs.openSync = /** @type {any} */ ((target, ...rest) => { const fd = open(target, ...rest); paths.set(fd, target); return fd; });
fs.write = /** @type {any} */ ((fd, ...rest) => {
  const code = fault(paths.get(fd) ?? '');
  if (!code) return toDescriptor(fd, ...rest);
  return process.nextTick(rest[rest.length - 1], failure(code));
});
const exec = DatabaseSync.prototype.exec;
/**
 * exec that fails like a full database when the control file names the statement.
 * @this {DatabaseSync}
 * @param {string} sql
 * @returns {void}
 */
function faultedExec(sql) {
  if (fault(`SQL ${sql}`)) throw Object.assign(new Error('database or disk is full'), { code: 'ERR_SQLITE_ERROR', errcode: 13 });
  return exec.call(this, sql);
}
DatabaseSync.prototype.exec = faultedExec;
