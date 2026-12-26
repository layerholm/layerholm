// Guest files in the app (lib/gateway/gateway-files.js): the attempt is written down before the check, so a file that ends the app
// does not come back forever, while one restart in the middle of a good file costs nothing but that attempt.
// "The app ends" = the check never returns and a fresh instance starts on the same database.
// Counter-check: with the old gateway-files.js all tests here are red.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import { DatabaseSync } from 'node:sqlite';
import { createGatewayFiles } from '../../layerholm/lib/gateway/gateway-files.js';

const REF = 'abcdefabcdef';
const ID = '0123456789abcdef';
const CONTENT = Buffer.from('solid x\nendsolid x\n');
const SHA = crypto.createHash('sha256').update(CONTENT).digest('hex');

/** Stand-in for the gateway: the signed details and the bytes of one file; collects the reported results. */
function clientFor(reports) {
  return {
    /** The signed details of the file. */
    wish: async () => ({ files: [{ id: ID, sha256: SHA, size_bytes: CONTENT.length, name: 'a.stl', app_status: 'open' }] }),
    /** Its bytes. */
    file: async () => ({ buf: CONTENT, sha256: SHA }),
    /** Result reported to the gateway. */
    fileResult: async (id, body) => { reports.push(body); },
  };
}

/** One database with one wish and one queued file; start(store) is a fresh app on it. */
function queuedFile() {
  const db = new DatabaseSync(':memory:');
  db.exec('CREATE TABLE wishes (id INTEGER PRIMARY KEY, user_id INTEGER, gateway_ref TEXT)');
  db.prepare('INSERT INTO wishes VALUES (1, 1, ?)').run(REF);
  const reports = [];
  const client = clientFor(reports);
  /** Fresh instance with the given check. */
  const start = (store) => {
    /** The running connection. */
    const gateway = () => /** @type {any} */ ({ connection: { client } });
    /** Not needed here: the wish exists, nothing is reported as a virus. */
    const unused = async () => {};
    const files = createGatewayFiles({ db, gateway, fetchWish: unused, storeFile: store, reportVirus: unused });
    files.event({ kind: 'file_ready', payload: { ref: REF, file_id: ID } });
    return files;
  };
  /** Row of the file. */
  const row = () => db.prepare('SELECT attempts, result, reason FROM gateway_files WHERE file_id = ?').get(ID);
  return { start, row, reports };
}

/** Start an app whose check never comes back; resolves when the check has begun. */
async function endsDuringCheck(s) {
  const begun = Promise.withResolvers();
  const files = s.start(() => { begun.resolve(null); return new Promise(() => {}); });
  files.afterPass();
  await begun.promise;
}

/** A check that passes. */
const fine = async () => ({ state: 'clean', detail: null });

test('the attempt is counted before the check and taken back when it returns', async () => {
  const s = queuedFile();
  let during = -1;
  await s.start(async () => { during = Number(s.row().attempts); return fine(); }).afterPass();
  assert.equal(during, 1);
  assert.deepEqual({ ...s.row() }, { attempts: 0, result: 'checked', reason: null });
});

test('one restart during the check: the good file is checked on the next start', async () => {
  const s = queuedFile();
  await endsDuringCheck(s);
  assert.equal(s.row().attempts, 1);
  await s.start(fine).afterPass();
  assert.equal(s.row().result, 'checked');
});

test('a file that ends the app every time is rejected and reported, not checked again', async () => {
  const s = queuedFile();
  for (let i = 0; i < 6; i++) await endsDuringCheck(s);
  let calls = 0;
  await s.start(async () => { calls += 1; return fine(); }).afterPass();
  assert.equal(calls, 0);
  assert.equal(s.row().result, 'rejected');
  assert.equal(s.reports[0].app_status, 'rejected');
});

test('an error the app survives counts once, "storage full" not at all', async () => {
  const s = queuedFile();
  await s.start(async () => { throw new Error('broken'); }).afterPass();
  assert.equal(s.row().attempts, 1);
  await s.start(async () => { throw Object.assign(new Error('Speicher fast voll'), { status: 507 }); }).afterPass();
  assert.equal(s.row().attempts, 1);
});
