// Wishes and messages of the guest gateway in the app (M3, from protocol 2); the app is authoritative. fetch: events from the gateway create the guest user's wish
//   or update it (GET /sync/wish).
// dispatch: after every pickup, state, parts and new messages go to the gateway (POST /sync/state, changes only), plus the offer. reconcile: after rebuild or
//   start (GET /sync/reconcile), the app wins.
// Columns on wishes: gateway_ref, gateway_rev, gateway_sent, gateway_msg_until, gateway_guest_msg_until. Deleted wishes are in gateway_deleted ("deleted stays deleted",
//   deletion is retried).
// Entry: createGatewayWishes({ db, gateway, notify, reconcileState, log }) → { event, dispatch, reconcile, sendOffer, onDeleted, afterPass }.
import { refReserve } from './gateway-rebuild-data.js';
import { createWishImport } from './gateway-wish-import.js';
import { DELETED_TABLE, createWishDelete } from './gateway-wish-delete.js';
import { createWishSend } from './gateway-wish-send.js';
import { isOn } from '../core/features.js';
import { PICKUP_COLUMNS, createPhotoStorage } from './gateway-pickup.js';
import { createFeaturesSend } from './gateway-features.js';
import { createSettingsSend } from './gateway-settings.js';
import { createPhotoSend } from './gateway-photo-send.js';
import { createGatewayImages } from './gateway-images.js';
import { catalogForGateway } from './gateway-catalog.js';
import { REF_FORM, WishInvalid, offerOutStock, checkSyncLine, checkWish } from './gateway-wish-form.js';
import { sentText } from './gateway-sent.js';
import { counted, plural } from '../util/util.js';

/** @param {number} n */
const stays = (n) => plural(n, 'er bleibt', 'sie bleiben');

export const WISH_GATEWAY_COLUMNS = [['gateway_ref', 'TEXT'], ['gateway_rev', 'INTEGER NOT NULL DEFAULT 0'],
  ['gateway_sent', 'TEXT'], ['gateway_msg_until', 'INTEGER NOT NULL DEFAULT 0'],
  ['gateway_guest_msg_until', 'INTEGER NOT NULL DEFAULT 0'], ...PICKUP_COLUMNS];
const PAGES_MAX = 100;

/**
  * Index on the wish number in the gateway: unique (f11-x1, Q7). An older index without UNIQUE is replaced; if duplicates already exist, the old one stays.
 * @param {import('../core/types.js').Db} db
 * @returns {void}
 */
function refIndexCreate(db) {
  const old = db.prepare("SELECT sql FROM sqlite_master WHERE type = 'index' AND name = 'wishes_gateway_ref'").get();
  if (old && /UNIQUE/i.test(String(old.sql))) return;
  try { db.exec('DROP INDEX IF EXISTS wishes_gateway_ref; CREATE UNIQUE INDEX wishes_gateway_ref ON wishes(gateway_ref)'); }
  catch { db.exec('CREATE INDEX IF NOT EXISTS wishes_gateway_ref ON wishes(gateway_ref)'); /* duplicates exist: stays as before, the check before creating is enough */ }
}

/**
  * Create the gateway columns on the wishes table (once; if the table does not exist yet, nothing happens).
 * @param {import('../core/types.js').Db} db
  * @returns {boolean} true if the columns are there
 */
function columnsCreate(db) {
  const present = db.prepare('PRAGMA table_info(wishes)').all().map((c) => c.name);
  if (!present.length) return false;
  for (const [name, type] of WISH_GATEWAY_COLUMNS) if (!present.includes(name)) db.exec(`ALTER TABLE wishes ADD COLUMN ${name} ${type}`);
  refIndexCreate(db);
  db.exec(DELETED_TABLE);
  return true;
}

/**
  * Wishes and messages of the gateway.
 * @param {object} deps
 * @param {import('../core/types.js').Db} deps.db
 * @param {() => ({ connection: { client: ReturnType<typeof import('./gateway-client.js').createGatewayClient> } }|null)} deps.gateway the running connection (null: none)
 * @param {(kind: 'new'|'answer'|'message'|'changed'|'withdrawn'|'withdrawn_new'|'appointment'|'appointment_conflict', wishId: number) => void} deps.notify
 * message to the owner (without names and content)
 * @param {() => void} [deps.reconcileState] catches up the "printed" state from the queue (lib/guests/wish-state.js)
 * @param {(m: string) => void} [deps.log]
 * @param {(m: string) => void} [deps.info] a sent state (level info, without names; default: log)
 * @param {() => boolean} [deps.pickupOn] function "guest_gateway_pickup" (M8: ready for pickup, appointment, photo of the finished print)
 * @param {() => boolean} [deps.catalogOn] function "guest_gateway_catalog" (M8: question catalog of the workshop to the gateway)
 * @param {() => boolean} [deps.imagesOn] function "guest_gateway_photos": fetch guest photos and tell the gateway it may accept some
 * @param {() => boolean} [deps.datesOn] function "wish_dates": only then does the guest form of the gateway offer a wish date
 * @param {() => boolean} [deps.multicolorOn] function "wish_multicolor": only then may a guest choose more than one color
 * @param {() => boolean} [deps.wishesOn] function "print wishes": only then does the gateway accept new wishes (l12d2-1)
 * @param {string} [deps.dataDir] data folder (photos of the finished print)
 * @param {() => Record<string, any>} [deps.getSettings] settings for the deletion periods (lib/gateway/gateway-settings.js; without: send nothing)
 * @returns {{ event: (e: { kind: string, ref: string, extId: number|null, rev: number|null, messageId: number|null }) => Promise<void>, dispatch: () => Promise<number>,
 *   reconcile: () => Promise<void>, sendOffer: () => Promise<boolean>, sendCatalog: () => Promise<boolean>, onDeleted: (wishId: number) => void,
 *   afterPass: () => Promise<void>, settings: ReturnType<typeof createSettingsSend>, rejected: () => string[] }}
 */
export function createGatewayWishes({ db, gateway, notify, reconcileState: stateSync = () => {}, log = () => {}, info = log, pickupOn: pickupAn = () => false,
  catalogOn: catalogAn = () => false, wishesOn: wishesAn = () => true, imagesOn: imagesAn, datesOn, multicolorOn, dataDir = '',
  getSettings }) {
  let ready = false;
  /** Last sent offer (JSON); null = send next time (also after a reconciliation: a new gateway does not know it). @type {string|null} */
  let offerState = null;
  /** Last sent question catalog (JSON); null = send next time. @type {string|null} */
  let catalogState = null;
  const features = createFeaturesSend({ db, client: () => client(), pickupOn: pickupAn, catalogOn: catalogAn, wishesOn: wishesAn, imagesOn: imagesAn, datesOn, multicolorOn, log });
  const settings = createSettingsSend({ client: () => client(), getSettings: getSettings || (() => ({})), log });
  /** Report deletion periods if the settings are given (otherwise the app stays silent as before M7). */
  const deadlinesSend = async () => { if (getSettings) await settings.dispatch(); };
  /** Ensure the app columns and tables for the gateway (once). @returns {boolean} false if the wishes table does not exist yet */
  const schema = () => { ready = ready || columnsCreate(db); return ready; };
  /** Ensure the columns, get the gateway client (throws if no gateway is running). */
  const client = () => {
    schema();
    const p = gateway();
    if (!p || !ready) throw new Error('Gast-Zugang nicht eingerichtet');
    return p.connection.client;
  };
  const images = createGatewayImages({ db, gateway, imagesOn: imagesAn || (() => false), log });
  const importer = createWishImport({ db, notify, log, pickupOn: pickupAn, clockOffset: () => client().clockOffset?.() ?? 0 });
  const wishFor = importer.wishByRef;
  /** Fetch the wish from the gateway, validate it and take it over into the app. @param {string} ref @returns {Promise<void>} */
  const fetchWish = async (ref) => {
    const w = checkWish(await client().wish(ref), ref);
    importer.adopt(w);
    const mine = importer.wishByRef(ref);
    if (mine && w.images.length) images.register(Number(mine.id), w.images);
  };
  /**
    * An event from the gateway. An unusable shape or an unknown wish is reported and skipped (does not stop the queue);
    * a network error throws, then the event comes again.
   * @param {{ kind: string, ref: string, extId: number|null }} e
   * @returns {Promise<void>}
   */
  async function onEvent(e) {
    if (!REF_FORM.test(e.ref)) { log(`Gast-Zugang: Ereignis ${e.kind} ohne gültige Wunschnummer übersprungen`); return; }
    if (deleted(e.ref)) return;
    try { await fetchWish(e.ref); } catch (err) {
      const status = /** @type {any} */ (err).status;
      if (!(err instanceof WishInvalid) && status !== 404) throw err;
      log(`Gast-Zugang: Ereignis ${e.kind} zu Wunsch ${e.ref} übersprungen (${err instanceof Error ? err.message : 'unknown'})`);
    }
  }
  const photo = createPhotoSend({ db, storage: createPhotoStorage({ db, dataDir }), client, log });
  const sender = createWishSend({ db, client, retrieve: fetchWish, log, info, pickupOn: pickupAn, foto: photo });
  const shouldSend = sender.shouldSend;
  /** Send all wishes (first catch up the "printed" state from the queue). @returns {Promise<number>} */
  const send = async () => { client(); stateSync(); return sender.dispatch(); };
  const remove = createWishDelete({ db, client, log });
  /** Was the wish with this number deleted in the app? @param {string} ref @returns {boolean} */
  const deleted = (ref) => schema() && remove.deleted(ref);
  /**
    * Send the offer (material and colors from stock) to the gateway if it has changed.
   * @returns {Promise<boolean>} true if it was sent
   */
  async function offerSend() {
    const c = client();
    const offer = offerOutStock(db, isOn(getSettings ? getSettings() : {}, 'lent'));
    const text = JSON.stringify(offer);
    if (text === offerState) return false;
    try { await c.runCommand('offer_set', offer); } catch (err) {
      if (/** @type {any} */ (err).status !== 400) throw err;
      log(`Gast-Zugang: Angebot abgelehnt (${/** @type {Error} */ (err).message}). Es wird erst nach einer Änderung neu gesendet`);
    }
    offerState = text;
    return true;
  }
  /**
    * Send the workshop question catalog to the gateway if it has changed (function "guest_gateway_catalog"; the gateway checks it once more).
   * @returns {Promise<boolean>} true if it was sent
   */
  async function catalogSend() {
    if (!catalogAn()) return false;
    const c = client();
    const catalog = catalogForGateway(db);
    const text = JSON.stringify(catalog);
    if (text === catalogState) return false;
    try { await c.runCommand('catalog_set', { catalog }); } catch (err) {
      if (/** @type {any} */ (err).status !== 400) throw err;
      log(`Gast-Zugang: Katalog abgelehnt (${/** @type {Error} */ (err).message}). Er wird erst nach einer Änderung neu gesendet`);
    }
    catalogState = text;
    return true;
  }
  /**
    * One row of the reconciliation: fetch what is missing or newer from the gateway, reserve for sending what differs in the gateway.
   * @param {ReturnType<typeof checkSyncLine>} z
   * @returns {Promise<void>}
   */
  async function lineSync(z) {
    if (deleted(z.ref)) return;
    const w = wishFor(z.ref);
    if (!w) { await onEvent({ kind: 'reconcile', ref: z.ref, extId: z.extId }); return; }
    const newer = (z.rev > z.appRev && z.rev > Number(w.gateway_rev)) || z.guestMessages > Number(w.gateway_guest_msg_until);
    if (newer) await onEvent({ kind: 'reconcile', ref: z.ref, extId: z.extId });
    if (z.enteredByWorkshop && !Number(w.entered_by_workshop)) db.prepare('UPDATE wishes SET entered_by_workshop = 1 WHERE id = ?').run(w.id);
    const target = shouldSend(w);
    const same = z.state === target.state && z.partsDone === target.parts_done && z.partsTotal === target.parts_total;
    // D12: a higher rev that comes from the app (z.rev <= z.appRev, e.g. after restoring the app) is taken over without a detour via 409; the app applies
    const rev = z.rev <= z.appRev ? Math.max(Number(w.gateway_rev), z.rev) : Number(w.gateway_rev);
    db.prepare('UPDATE wishes SET gateway_sent = ?, gateway_rev = ?, gateway_msg_until = MIN(gateway_msg_until, ?) WHERE id = ?')
      .run(same ? sentText(target) : null, rev, z.appMessages, w.id);
  }
  /**
    * Compare all wishes with the gateway (pages of 500, numbers and states only): unknown ones come into the app, the app state wins. Wishes the
    * gateway no longer knows lose their link (the app keeps the wish). After that, state and offer go out.
   * @returns {Promise<void>}
   */
  async function sync() {
    const c = client();
    stateSync();
    offerState = null;
    catalogState = null;
    features.forget();
    settings.forget();
    const known = new Set();
    let since = '';
    for (let i = 0; i < PAGES_MAX; i += 1) {
      const a = await c.wishReconcile(since);
      if (!a || !Array.isArray(a.wishes)) throw new Error('Antwort des Gast-Zugangs ungültig (Abgleich der Wünsche)');
      for (const raw of a.wishes) { const z = checkSyncLine(raw); known.add(z.ref); since = z.ref; await lineSync(z); }
      if (!a.more) { orphanedSolve(known); remove.cleanUp(known); await remove.retry();
      await features.dispatch(); await deadlinesSend(); await send(); await offerSend(); await catalogSend(); return; }
    }
    log('Gast-Zugang: mehr Wünsche als der Abgleich je Durchgang schafft. Der Rest folgt beim nächsten Abgleich');
  }
  /** Release wishes the gateway no longer knows from it. @param {Set<string>} known */
  function orphanedSolve(known) {
    const way = db.prepare('SELECT id, gateway_ref FROM wishes WHERE gateway_ref IS NOT NULL').all().filter((w) => !known.has(String(w.gateway_ref)));
    // The number stays reserved (M7): "rebuild gateway" sends the wish back under the same number
    for (const w of way) {
      refReserve(db, Number(w.id), String(w.gateway_ref));
      db.prepare('UPDATE wishes SET gateway_ref = NULL WHERE id = ?').run(w.id);
    }
    if (way.length) log(`Gast-Zugang: Er kennt ${counted(way.length, 'Wunsch', 'Wünsche')} nicht mehr (neu aufgebaut?) – ${stays(way.length)} in der App; `
      + '„Gast-Zugang neu aufbauen“ schickt sie zurück');
  }
  /** After every successful pickup: state, parts, messages and offer to the gateway. */
  const toPass = async () => {
    client();
    await remove.retry(); await features.dispatch(); await deadlinesSend();
    await send(); await offerSend(); await catalogSend();
    await images.pull();
  };
  return { event: onEvent, dispatch: send, reconcile: sync, sendOffer: offerSend, sendCatalog: catalogSend, onDeleted: remove.onDeleted, afterPass: toPass,
    settings: settings, rejected: sender.rejected };
}
