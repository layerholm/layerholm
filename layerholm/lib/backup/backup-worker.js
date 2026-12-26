// Creates a backup (VACUUM INTO) in a separate thread with its own read-only connection.
// Thanks to WAL this connection sees a fixed state while the server keeps writing. With large databases this takes
// seconds – in the main thread the web UI and printer connections would stand still that long.
import { parentPort, workerData } from 'node:worker_threads';
import { DatabaseSync } from 'node:sqlite';

/** How long (ms) the connection waits if the database is currently locked, instead of giving up at once */
const BUSY_TIMEOUT_MS = 10000;

const { src, dst } = workerData;
try {
  const sourceDb = new DatabaseSync(src, { readOnly: true });
  try {
    sourceDb.exec(`PRAGMA busy_timeout = ${BUSY_TIMEOUT_MS}`);
    sourceDb.exec(`VACUUM INTO '${String(dst).replace(/'/g, "''")}'`);
  } finally { sourceDb.close(); }
  parentPort.postMessage({ ok: true });
} catch (e) { parentPort.postMessage({ ok: false, error: e.message }); }
