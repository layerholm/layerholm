// Preloaded into a test server (node --import): every answer carries the number of database statements it ran (x-db-reads) and the CPU
// time of the process meanwhile (x-cpu-ms). Statements of timers and other requests are not counted to it.
import { AsyncLocalStorage } from 'node:async_hooks';
import http from 'node:http';
import { DatabaseSync } from 'node:sqlite';

/** @type {AsyncLocalStorage<{ reads: number, cpu: NodeJS.CpuUsage }>} */
const request = new AsyncLocalStorage();
/** One more statement of the running request. @returns {void} */
const count = () => { const r = request.getStore(); if (r) r.reads++; };

/** Count each run of a prepared statement. The change counter of the settings cache is left out: it reads no row of the database.
 * @param {any} statement
 * @param {string} sql
 * @returns {any} */
function counted(statement, sql) {
  if (sql.startsWith('SELECT total_changes()')) return statement;
  for (const name of ['all', 'get', 'run', 'iterate']) {
    const run = statement[name].bind(statement);
    /** Count, then run. @param {any[]} args @returns {any} */
    statement[name] = (...args) => { count(); return run(...args); };
  }
  return statement;
}

const prepare = DatabaseSync.prototype.prepare, exec = DatabaseSync.prototype.exec;
/** prepare, with its statements counted. */
DatabaseSync.prototype.prepare = function (/** @type {any[]} */ ...args) { return counted(prepare.apply(this, /** @type {any} */ (args)), String(args[0])); };
/** exec, counted. */
DatabaseSync.prototype.exec = function (sql) { count(); return exec.call(this, sql); };

const emit = http.Server.prototype.emit;
/** emit, each request with its own counters. */
http.Server.prototype.emit = function (/** @type {any} */ name, /** @type {any[]} */ ...args) {
  if (name !== 'request') return emit.call(this, name, ...args);
  return request.run({ reads: 0, cpu: process.cpuUsage() }, () => emit.call(this, name, ...args));
};
const writeHead = http.ServerResponse.prototype.writeHead;
http.ServerResponse.prototype.writeHead = /** @type {any} */ (function (/** @type {any} */ ...args) {
  const r = request.getStore();
  if (r) {
    const cpu = process.cpuUsage(r.cpu);
    this.setHeader('x-db-reads', String(r.reads));
    this.setHeader('x-cpu-ms', String(Math.round((cpu.user + cpu.system) / 1000)));
  }
  return writeHead.apply(this, /** @type {any} */ (args));
});
