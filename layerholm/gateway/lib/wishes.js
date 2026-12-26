// Wishes of the guests (M3): options and advice, list, single view, create, change, withdraw. Only on own wishes.
// Entry: createWishes({ db, nowSec }). Every write runs in a transaction together with an event for the app (wish_new, wish_changed,
// wish_withdrawn). Rate limits: per account at most 10 new wishes per 24 hours, 30 open ones and 30 changes per 24 hours.
import { functionOn, inTransaction, multicolorOn, wishesOn } from './helpers.js';
import { catalogPublic, CatalogError, chooseMaterial } from './material-choice.js';
import { RequestError } from './sync.js';
import { detailVisibility, guestVisibility, getOwn, readOffer, readCatalog, WITH_COUNTERS, newRef, wishEvent } from './wish-data.js';
import { LIMITS, wishFields } from './wish-input.js';
import { DONE, FINISHED, GUEST_CHANGEABLE } from './wish-states.js';
import { DAY_SEC } from './time.js';

/**
 * Without a file service (tests, old callers): no file, files off.
 * @type {{ view: (ref: string) => object|null, attach: (accountId: string, ref: string, id: unknown, now: number) => void, cleanOrphans: () => void,
 *   options: () => object }}
 */
const WITHOUT_FILES = { view: () => null, attach: () => {}, cleanOrphans: () => {}, options: () => ({ enabled: false }) };

/** Without an image service (tests, old callers): no images, function off. */
const WITHOUT_IMAGES = { options: () => ({ on: false }), attach: () => 0 };

const NEW_PER_DAY = 10;
const OPEN_MAX = 30;
const CHANGE_PER_DAY = 30;
const LIST_MAX = 100;
/** how long a form identifier counts as "already submitted" (a11b-5) */
const REQUEST_DEADLINE_SEC = 600;
const REF_ATTEMPTS = 5;

/**
 * Advice on answers to the question catalog: suggestion from the materials the workshop has. Unknown questions or answers are an error.
 * @param {import('node:sqlite').DatabaseSync} db
 * @param {unknown} answers { question_id: answer_id }
 * @returns {{ follow_up: boolean, suggestion: string|null, alternatives: string[], justification: string, catalog_version: number }}
 * @throws {RequestError} 400
 */
export function advise(db, answers) {
  try {
    const catalog = readCatalog(db);
    const e = chooseMaterial(catalog, answers, readOffer(db).materials);
    return { follow_up: e.follow_up, suggestion: e.suggestion, alternatives: e.alternatives, justification: e.justification, catalog_version: catalog.version };
  } catch (e) {
    if (e instanceof CatalogError) throw new RequestError(400, 'Die Antworten passen nicht zu den Fragen. Lade die Seite neu.');
    throw e;
  }
}

/**
 * Catalog fields to store: answers (only if there are any), suggestion with version.
 * @param {import('node:sqlite').DatabaseSync} db
 * If the answers are the same as when saving, suggestion and version stay: if the workshop changes the catalog, an old wish can still be changed.
 * @param {unknown} answers
 * @param {Record<string, any>} [so] Row of the wish on a change
 * @returns {{ catalog_answers: string|null, suggestion: string|null, catalog_version: number|null }}
 * @throws {RequestError} 400
 */
function catalogFields(db, answers, so) {
  if (answers === undefined || answers === null || (typeof answers === 'object' && !Array.isArray(answers) && !Object.keys(answers).length)) {
    return { catalog_answers: null, suggestion: null, catalog_version: null };
  }
  if (so && so.catalog_answers && so.catalog_answers === JSON.stringify(answers)) {
    return { catalog_answers: so.catalog_answers, suggestion: so.proposal, catalog_version: so.catalog_version };
  }
  const { catalog_version: version, ...advice } = advise(db, answers);
  return { catalog_answers: JSON.stringify(answers), suggestion: JSON.stringify(advice), catalog_version: version };
}

/**
 * Does the change form say exactly what is already stored, with no new file or photo?
 * @param {import('node:sqlite').DatabaseSync} db
 * @param {Record<string, any>} f the checked input of the change form
 * @param {Record<string, any>} w the stored wish
 * @returns {boolean}
 */
function sameAsStored(db, f, w) {
  if (f.file_id || f.images.length) return false;
  const k = catalogFields(db, f.answers, w);
  const said = [f.title, f.link, JSON.stringify(f.colors), f.material, f.quantity, f.note, f.purpose, f.wanted_by, k.catalog_answers];
  const kept = [w.title, w.link, w.colors, w.material, w.quantity, w.note, w.purpose, w.wish_until, w.catalog_answers];
  return said.every((v, i) => String(v ?? '') === String(kept[i] ?? ''));
}

/**
 * Rate limit on create: too many new or too many open wishes gives 429 with a clear sentence.
 * @param {import('node:sqlite').DatabaseSync} db
 * @param {string} accountId
 * @param {number} now seconds
 * @returns {void}
 * @throws {RequestError} 429
 */
function checkQuantity(db, accountId, now) {
  const fresh = db.prepare('SELECT COUNT(*) AS n FROM wishes WHERE account_id = ? AND created_at > ?').get(accountId, now - DAY_SEC);
  if (Number(fresh?.n) >= NEW_PER_DAY) throw new RequestError(429, `Du hast heute schon ${NEW_PER_DAY} Wünsche gestellt. Versuche es morgen wieder.`);
  const place = FINISHED.map(() => '?').join(', ');
  const openCount = db.prepare(`SELECT COUNT(*) AS n FROM wishes WHERE account_id = ? AND state NOT IN (${place})`).get(accountId, ...FINISHED);
  if (Number(openCount?.n) >= OPEN_MAX) throw new RequestError(429, `Du hast schon ${OPEN_MAX} offene Wünsche. Warte, bis einige erledigt sind, oder ziehe welche zurück.`);
}

/**
 * Was this form already submitted (same identifier, within ten minutes)? Then the first wish counts (a11b-5).
 * @param {import('node:sqlite').DatabaseSync} db
 * @param {string} accountId
 * @param {string|null} requestId
 * @param {number} now seconds
 * @returns {string|null} number of the wish already created
 */
function knownRequest(db, accountId, requestId, now) {
  if (!requestId) return null;
  db.prepare('DELETE FROM wish_requests WHERE created_at < ?').run(now - DAY_SEC);
  const z = db.prepare('SELECT ref FROM wish_requests WHERE account_id = ? AND request_id = ? AND created_at > ?').get(accountId, requestId, now - REQUEST_DEADLINE_SEC);
  return z ? String(z.ref) : null;
}

/**
 * Remember the identifier of a created wish.
 * @param {import('node:sqlite').DatabaseSync} db
 * @param {string} accountId
 * @param {string|null} requestId
 * @param {string} ref
 * @param {number} now seconds
 * @returns {void}
 */
function requestRemember(db, accountId, requestId, ref, now) {
  if (requestId) db.prepare('INSERT OR REPLACE INTO wish_requests (account_id, request_id, ref, created_at) VALUES (?, ?, ?, ?)').run(accountId, requestId, ref, now);
}

/** How many colors a wish may have now. @param {import('node:sqlite').DatabaseSync} db @returns {number} */
const colorsMax = (db) => (multicolorOn(db) ? LIMITS.colors : 1);

/**
 * Read and check the fields of a wish, with the colors the workshop allows now. A wish that already has more colors keeps them.
 * @param {import('node:sqlite').DatabaseSync} db
 * @param {unknown} body
 * @param {number} now seconds
 * @param {number} [had] colors the wish has now (0 for a new wish)
 * @returns {ReturnType<typeof wishFields>}
 */
function wishRead(db, body, now, had = 0) {
  const f = wishFields(body, now);
  if (f.colors.length > Math.max(colorsMax(db), had)) throw new RequestError(400, 'Die Werkstatt druckt gerade nur einfarbig. Wähle eine Farbe.');
  return f;
}

/**
 * Insert a wish; on a (very unlikely) duplicate number, try again with a new number.
 * @param {import('node:sqlite').DatabaseSync} db
 * @param {string} accountId
 * @param {ReturnType<typeof wishFields>} f
 * @param {Record<string, any>} catalog fields from catalogFields
 * @param {number} now seconds
 * @returns {string} the new number
 */
function addIn(db, accountId, f, catalog, now) {
  for (let i = 0; i < REF_ATTEMPTS; i++) {
    const ref = newRef();
    const r = db.prepare(`INSERT OR IGNORE INTO wishes (ref, account_id, title, link, colors, material, quantity, note, purpose, catalog_answers, proposal, catalog_version,
      wish_until, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`).run(ref, accountId, f.title, f.link,
      JSON.stringify(f.colors), f.material, f.quantity, f.note, f.purpose, catalog.catalog_answers, catalog.suggestion, catalog.catalog_version, f.wanted_by, now, now);
    if (Number(r.changes)) return ref;
  }
  throw new RequestError(503, 'Gerade nicht möglich. Versuche es später noch einmal.');
}

/**
 * Wishes of the guests.
 * @param {{ db: import('node:sqlite').DatabaseSync, nowSec: () => number, images?: { options: () => object, attach: (accountId: string, ref: string, ids: string[],
 *   messageId: number|null) => number }, files?: { view: (ref: string) => object|null,
 *   attach: (accountId: string, ref: string, id: unknown, now: number) => void, cleanOrphans: () => void, options: () => object } }} ctx
 *   files: files of the guests (lib/files.js)
 * @returns {{ options: () => object, advise: (answers: unknown) => object, list: (account: any) => object, fetchOne: (account: any, ref: unknown) => object,
 *   createWish: (account: any, body: unknown) => { ref: string }, createWithin: (account: any, body: unknown) => { ref: string },
 *   update: (account: any, ref: unknown, body: unknown) => { ref: string },
 *   withdraw: (account: any, ref: unknown) => { ref: string } }}
 */
export function createWishes({ db, nowSec, files = WITHOUT_FILES, images = WITHOUT_IMAGES }) {
  /** Change or withdraw a wish: check the state rule, set fields, raise rev, write the event. */
  /** Clean up replaced files only after the commit of the wish transaction (even if it fails: then the row and the file stay). */
  const withCleanup = (/** @type {() => any} */ f) => { try { return f(); } finally { files.cleanOrphans(); } };

  const write = (/** @type {any} */ account, /** @type {unknown} */ ref, /** @type {string} */ kind, /** @type {(w: any, now: number) => void} */ check,
    /** @type {(w: any, now: number) => void} */ set) => withCleanup(() => inTransaction(db, () => {
    const w = getOwn(db, account.kid, ref);
    const now = nowSec();
    check(w, now);
    set(w, now);
    wishEvent(db, kind, account.kid, w.ref, { rev: Number(w.rev) + 1 }, now);
    return { ref: String(w.ref) };
  }));

  /** Create a wish inside a running transaction (guest form and command from the app share the path). */
  const createWithin = (/** @type {any} */ account, /** @type {unknown} */ body) => {
    if (!wishesOn(db)) throw new RequestError(503, 'Die Werkstatt nimmt gerade keine Druckwünsche an.');
    const now = nowSec();
    const f = wishRead(db, body, now);
    const seenBefore = knownRequest(db, account.kid, f.request_id, now);
    if (seenBefore) return { ref: seenBefore };
    checkQuantity(db, account.kid, now);
    const ref = addIn(db, account.kid, f, catalogFields(db, f.answers), now);
    requestRemember(db, account.kid, f.request_id, ref, now);
    wishEvent(db, 'wish_new', account.kid, ref, { rev: 1 }, now);
    if (f.file_id) files.attach(account.kid, ref, f.file_id, now);
    images.attach(account.kid, ref, f.images, null);
    return { ref };
  };

  return {
    /** Choices for the form: materials and colors of the workshop, question catalog without points, limits of the fields. */
    options() {
      const a = readOffer(db);
      return { materials: a.materials, colors: a.colors, catalog: catalogPublic(readCatalog(db)),
        limits: { title: LIMITS.title, note: LIMITS.note, link: LIMITS.link, colors: colorsMax(db), quantity: LIMITS.quantity, message: LIMITS.message,
          color_name: LIMITS.color_name, material: LIMITS.material }, files: files.options(), images: images.options(), wishes_on: wishesOn(db),
        ...(functionOn(db, 'dates') ? { dates_on: true } : {}) };
    },

    /** Suggestion for the answers to the question catalog (at least one answer). */
    advise(answers) {
      const empty = !answers || typeof answers !== 'object' || Array.isArray(answers) || !Object.keys(answers).length;
      if (empty) throw new RequestError(400, 'Beantworte mindestens eine Frage.');
      return advise(db, answers);
    },

    /** Own wishes, newest first. */
    list(account) {
      const now = nowSec();
      const lines = db.prepare(`${WITH_COUNTERS} WHERE w.account_id = ? ORDER BY w.created_at DESC, w.ref LIMIT ?`).all(account.kid, LIST_MAX);
      return { wishes: lines.map((z) => ({ ...guestVisibility(z, now, functionOn(db, 'pickup')), file: files.view(String(z.ref)) })) };
    },

    /** One own wish with messages (foreign number: 404). */
    fetchOne(account, ref) {
      const z = getOwn(db, account.kid, ref);
      return { ...detailVisibility(db, z, nowSec()), file: files.view(String(z.ref)) };
    },

    /** Create a new wish (event wish_new). */
    createWish(account, body) {
      return withCleanup(() => inTransaction(db, () => createWithin(account, body)));
    },

    /**
     * Like createWish, but without its own transaction: the caller already has one (the command wish_for_guest runs in the transaction of the command runner).
     * The same checks and limits as for the guest: feature on, form identifier, at most 10 new and 30 open wishes, photos only own and loose.
     */
    createWithin,

    /** Change an own wish (only received or query; rev+1, event wish_changed). */
    update(account, ref, body) {
      const had = JSON.parse(String(getOwn(db, account.kid, ref).colors || '[]')).length;
      const f = wishRead(db, body, nowSec(), had);
      const old = getOwn(db, account.kid, ref);
      checkChangeable(db, account.kid, old, nowSec());
      // saved without a change: nothing to tell the workshop (no new revision, no event)
      if (sameAsStored(db, f, old)) return { ref: String(old.ref) };
      return write(account, ref, 'wish_changed', (w, now) => checkChangeable(db, account.kid, w, now), (w, now) => {
        const k = catalogFields(db, f.answers, w);
        db.prepare(`UPDATE wishes SET title = ?, link = ?, colors = ?, material = ?, quantity = ?, note = ?, purpose = ?, catalog_answers = ?, proposal = ?,
          catalog_version = ?, wish_until = ?, rev = rev + 1, updated_at = ? WHERE ref = ?`).run(f.title, f.link, JSON.stringify(f.colors), f.material, f.quantity, f.note,
          f.purpose, k.catalog_answers, k.suggestion, k.catalog_version, f.wanted_by, now, w.ref);
        if (f.file_id) files.attach(account.kid, String(w.ref), f.file_id, now);
        images.attach(account.kid, String(w.ref), f.images, null);
      });
    },

    /** Withdraw an own wish (not any more once printed, collected, rejected or already withdrawn; event wish_withdrawn). */
    withdraw(account, ref) {
      return write(account, ref, 'wish_withdrawn', (w) => {
        if (FINISHED.includes(w.state)) throw new RequestError(409, 'Dieser Wunsch ist schon abgeschlossen.');
        // the page of a finished print offers no withdrawal (l12d2-13); a page from before the print was done must not either
        if (DONE.includes(w.state)) throw new RequestError(409, 'Dein Druck ist schon fertig, Zurückziehen geht nicht mehr. Schreib der Werkstatt, wenn du ihn nicht willst.');
      }, (w, now) => { db.prepare("UPDATE wishes SET state = 'withdrawn', rev = rev + 1, updated_at = ? WHERE ref = ?").run(now, w.ref); });
    },
  };
}

/**
 * May the guest change this wish now? Only in the state "received" or "query" (otherwise 409) and at most 30 changes per account and 24 hours (429).
 * The number of changes is already in the event queue; so no counter of its own in memory is needed.
 * @param {import('node:sqlite').DatabaseSync} db
 * @param {string} accountId
 * @param {Record<string, any>} w
 * @param {number} now seconds
 * @returns {void}
 * @throws {RequestError} 409/429
 */
function checkChangeable(db, accountId, w, now) {
  if (!GUEST_CHANGEABLE.includes(w.state)) throw new RequestError(409, 'Der Wunsch ist schon in Arbeit und lässt sich nicht mehr ändern. Schreib der Werkstatt eine Nachricht.');
  const n = db.prepare("SELECT COUNT(*) AS n FROM events WHERE kind = 'wish_changed' AND account_id = ? AND created_at > ?").get(accountId, now - DAY_SEC);
  if (Number(n?.n) >= CHANGE_PER_DAY) throw new RequestError(429, 'Du hast heute schon sehr oft geändert. Versuche es morgen wieder.');
}
