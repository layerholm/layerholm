// Deleted guest data still sits in the database journal (file `…-wal`) after deletion until SQLite empties it on its own, which can take long (bk3-B).
// This component empties the journal right after a guest deletion and then every six hours: PRAGMA wal_checkpoint(TRUNCATE) writes it into the main file
// and cuts the journal file to zero bytes. That removes the data from the file, not from free blocks of the disk (only an
// encrypted disk helps there). Entry point: createWalEmpty({ db, log, delayMs, periodic }) → { later, now, stop }.

const SEC_MS = 1000;
const HOUR_MS = 3600000;
/** Wait after a deletion: the emptying only runs once the deletion is committed (not in the middle of the transaction) */
export const DELAY_MS = 2 * SEC_MS;
/** Interval of the regular runs */
export const INTERVAL_MS = 6 * HOUR_MS;

/**
 * Empty the journal; if the database is in use right now, it is left for the next time.
 * @param {import('../core/types.js').Db} db
 * @returns {boolean} succeeded
 */
export function walClear(db) {
  try {
    const r = /** @type {Record<string, any>|undefined} */ (db.prepare('PRAGMA wal_checkpoint(TRUNCATE)').get());
    return r?.busy === 0;
  } catch { return false; } // database in use or closed: the next run tries again
}

/**
 * Emptier of the journal: a call to `spaeter` (after each guest deletion) triggers once after a short wait, even for many deletions in a row.
 * @param {{ db: import('../core/types.js').Db, delayMs?: number, periodic?: boolean, log?: (m: string) => void }} opt periodic: false switches off the regular run (tests)
 * @returns {{ later: () => void, now: () => boolean, stop: () => void }}
 */
export function createWalEmpty({ db, delayMs = DELAY_MS, periodic = true, log = () => {} }) {
  /** @type {ReturnType<typeof setTimeout>|null} */
  let timer = null;
  /** Empty the journal now; reports if it did not work. @returns {boolean} */
  const now = () => {
    const ok = walClear(db);
    if (!ok) log('Datenbank: Das Journal ließ sich nicht leeren (die Datenbank war in Benutzung). Der nächste Lauf versucht es wieder');
    return ok;
  };
  const regular = periodic ? setInterval(now, INTERVAL_MS) : null;
  regular?.unref();
  return {
    /** Schedule emptying in a short time (several calls result in one run). @returns {void} */
    later() {
      if (timer) return;
      timer = setTimeout(() => { timer = null; now(); }, delayMs);
      timer.unref();
    },
    now,
    /** Stop the timer. @returns {void} */
    stop() { if (timer) clearTimeout(timer); if (regular) clearInterval(regular); timer = null; },
  };
}
