// Layerholm – small server without external dependencies (Node 24, node:sqlite)
import './lib/core/env-start.js'; // first: carry old environment variables over to the new names (R32)
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { databaseSet, databaseOpen, databaseRights, schemaFailText } from './lib/db/database-start.js';
import { HA_RESTORED } from './lib/backup/ha-backup.js';
import { deviceId, deviceMirror } from './lib/util/device-id.js';
import { setupSchema, ensureIndexes } from './lib/db/schema.js';
import { namesMigrationNeeded } from './lib/db/names-migration.js';
import { legacyStoredNote } from './lib/core/legacy-use.js';
import { dataFoldersMigrate, dataFoldersBack } from './lib/core/data-names.js';
import { startHintSet } from './lib/core/start-hints.js';
import { startFolder } from './lib/core/start-folders.js';
import { emptyMountHint } from './lib/backup/docker-data.js';
import { lockOrExit, writableOrExit } from './shared/data-guard.js';
import { varietiesDuplicate, varietiesMergeBlock } from './lib/inventory/varieties-merge.js';
import { beforeSave, beforeEncrypt, keyForWritingDatabase, beforeUpdateTryEncrypted, beforeUpdateFinish, LAST_VERSION } from './lib/core/package-info.js';
import { versionOf } from './lib/core/version.js';
import { createCore } from './lib/core/core.js';
import { createAi } from './lib/ai/ai.js';
import { createWalEmpty } from './lib/db/wal-clear.js';
import { inboxFolderMode } from './lib/printing/queue.js';
import { createDeleteList } from './lib/db/delete-list.js';
import { certificateFolderSet, certificateReporterSet } from './lib/printers/printer-certificate.js';
import { createTrash } from './lib/db/trash.js';
import { backupMonths } from './lib/core/retention.js';
import { createAuth, brakeAddressOf } from './lib/auth/auth.js';
import { announceAfterReset, createSetupCode } from './lib/auth/setup-code.js';
import { ENCRYPTION_OFF_FLAG, ENCRYPTION_OFF_HELP, encryptionOffRun, startAbortKeyText } from './lib/auth/encryption-off.js';
import { KeyUnusableError } from './lib/auth/encryption.js';
import { createMigration } from './lib/backup/migration.js';
import { createDemo } from './lib/core/demo.js';
import { createMcp } from './lib/ai/mcp.js';
import { round2, today, errorText, quietReport, TZ, setTimeZone, plural } from './lib/util/util.js';
import { zoneStart } from './lib/core/time-zone.js';
import { isOn } from './lib/core/features.js';
import { createGatewayGuestDeleter } from './lib/gateway/gateway-guest-delete.js';
import { startGuestGateway } from './lib/gateway/gateway-start.js';
import { startOutageAlarm } from './lib/gateway/gateway-outage.js';
import { alertStorage, createSecurityReporter } from './lib/gateway/gateway-security.js';
import { GATEWAY_SETTINGS } from './lib/gateway/gateway-settings.js';
import { createGatewayGuests } from './lib/gateway/gateway-guests.js';
import { createGatewayDeletionFlow } from './lib/gateway/gateway-deletion-flow.js';
import { appGuestsRemove, migrationLeftoversRemove } from './lib/guests/app-guests-remove.js';
import { createGatewayRebuild } from './lib/gateway/gateway-rebuild.js';
import { checkEvery, createStateCheck, createTurns } from './lib/gateway/gateway-state-check.js';
import { createGatewayInfo } from './lib/gateway/gateway-info.js';
import { createReportThrottle, addendumText, virusText } from './lib/gateway/gateway-report-throttle.js';
import { createGatewayWishes } from './lib/gateway/gateway-wishes.js';
import { createGatewayPickup } from './lib/gateway/gateway-pickup-routes.js';
import { createGatewayCatalog } from './lib/gateway/gateway-catalog.js';
import { createGatewayFiles } from './lib/gateway/gateway-files.js';
import { createWishState } from './lib/guests/wish-state.js';
import { wishGuestMessage } from './lib/guests/wish-guest.js';
import { HttpError } from './lib/http/http-error.js';
import { createTablesAccess } from './lib/db/tables.js';
import { createTablesChecks, createTablesCreate, createTablesChange } from './lib/db/tables-rules.js';
import { createStorageLocationKind } from './lib/inventory/storage-location-kind.js';
import { createTablesRoutes } from './lib/db/tables-routes.js';
import { createReceiptBooking, createGoodsReceiptList, createGoodsReceiptBack, createGoodsReceiptRoutes } from './lib/inventory/goods-receipt.js';
import { createInflow } from './lib/inventory/inflow.js';
import { createInfoRoutes } from './lib/core/info-routes.js';
import { settingSet } from './lib/core/setting-save.js';
import { bindPlan, bindStored, bindRunning, bindResetApply } from './lib/http/listen-scope.js';
import { send, readBody } from './lib/http/http-answer.js';
import { createStatic } from './lib/http/static.js';
import { createPublicPages } from './lib/http/public-pages.js';
import { createRequestSecurity, apiParts } from './lib/http/request-security.js';
import { createApiChain, createRequestHandler } from './lib/http/request-chain.js';
import { createHttpServer, attachUpgrade, installProcessGuards, openPort, startHttps } from './lib/http/server-start.js';
import { createInternalApi } from './lib/http/internal-api.js';
import { environment } from './lib/core/environment.js';
import { databasePath } from './lib/db/database-name.js';
import { multicolorSource } from './lib/core/terms.js';
import { printerType } from './lib/printers/printer-types.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
// Time zone: setting in the app, otherwise TZ_DISPLAY, otherwise Europe/Berlin (lib/core/time-zone.js). Containers often run on UTC and Windows follows
// the system zone, otherwise e.g. `Heute` (today) in the bot or the month for the costs would be wrong between 0 and 2 o'clock. Until the database is open,
// the zone from the environment applies; afterwards zoneStart (below) with the setting from the database.
setTimeZone(TZ);
/** Start of all API addresses; what follows are the parts (area/action/ID) */
const API_PREFIX = '/api/';
// Project page for `Fehler melden` (report a bug) (GitHub): from package.json `repository`, overridable with LAYERHOLM_REPO
const REPO_URL = (() => {
  const env = environment('REPO');
  if (env && /^https:\/\/github\.com\/[\w.-]+\/[\w.-]+\/?$/.test(env)) return env;
  try {
    const r = JSON.parse(fs.readFileSync(path.join(__dirname, 'package.json'), 'utf8')).repository;
    const u = String((r && r.url) || r || '').replace(/^git\+/, '').replace(/\.git$/, '');
    return /^https:\/\/github\.com\/[\w.-]+\/[\w.-]+$/.test(u) ? u : null;
  } catch { return null; }
})();
// Kind of installation (only rough, for error reports): Windows, Docker, Home Assistant or Linux
const PLATFORM = process.platform === 'win32' ? 'Windows' : fs.existsSync('/.dockerenv') ? (process.env.SUPERVISOR_TOKEN ? 'Home Assistant' : 'Docker') : 'Linux';
// Version: VERSION file, else Git, else the content of the program (lib/core/version.js)
const VERSION = versionOf(__dirname);
if (process.argv.includes(ENCRYPTION_OFF_FLAG) && process.argv.includes('--help')) { console.log(ENCRYPTION_OFF_HELP); process.exit(0); }
const PORT = Number(process.env.PORT || 3000);
const DATA_DIR = process.env.DATA_DIR || path.join(__dirname, 'data');
/** Old German switches (lib/auth/legacy/cli-flags.json): old -> new */
const CLI_FLAGS = /** @type {Record<string, string>} */ (JSON.parse(fs.readFileSync(new URL('./lib/auth/legacy/cli-flags.json', import.meta.url), 'utf8')).flags);
/** Is the switch on the command line? The old German name (lib/auth/legacy/cli-flags.json) counts too. @param {string} flag new name @returns {boolean} */
function cliFlag(flag) {
  const old = Object.entries(CLI_FLAGS).find(([, now]) => now === flag)?.[0];
  return process.argv.includes(flag) || (!!old && process.argv.includes(old));
}
startFolder(DATA_DIR);
// Only one server per data folder, taken before anything is renamed, converted or cleared away. The maintenance commands stay usable next to
// the running app (Docker: `docker exec ... --reset-password`); they end before the clean-up steps of the modules.
if (!['--reset-2fa', '--reset-password', ENCRYPTION_OFF_FLAG].some(cliFlag)) lockOrExit(DATA_DIR, { name: 'Layerholm' });
const renamedNow = dataFoldersMigrate(DATA_DIR); // rename old German folder and file names in the data folder (lib/core/data-names.js, R32)
/** The start ends here: what it has just renamed goes back, otherwise the previous version would not find its folders. @returns {void} */
const renamedBack = () => { dataFoldersBack(DATA_DIR, { only: Object.keys(renamedNow).filter((name) => /moved|linked/.test(renamedNow[name])) }); };
{ // check before creating the database; the setup page shows the hint (lib/auth/auth.js), the log gets it too
  const emptyHint = emptyMountHint({ dataDir: DATA_DIR });
  startHintSet('data-folder-empty', emptyHint);
  if (emptyHint) console.log(`Hinweis: ${emptyHint.replace(/\n/g, ' ')}`);
}
certificateFolderSet(DATA_DIR); // remembered printer certificates (lib/printers/printer-certificate.js)
// Network share `druckdateien`: only folders at the top: prints (files from the printer, to be captured, `In den Druckordner`),
// queue and library (inbox folders)
const SHARE_DIR = process.env.PRINTFILES_DIR || path.join(DATA_DIR, 'printfiles');
const PRINTFILES_DIR = path.join(SHARE_DIR, 'Drucke');
const PASSWORD = process.env.APP_PASSWORD || '';
const PUBLIC_DIR = path.join(__dirname, 'public');

startFolder(path.join(DATA_DIR, 'backups'), { undo: renamedBack });
const PRINT_FILE_RE = /\.(3mf|gcode|bgcode|stl|obj|step|stp)$/i;
// Share folder writable for everyone (default): other users also write into it via the network share; with druckordner_privat only for the app and group (bk3-F)
const SHARE_MODE = inboxFolderMode(process.env);
startFolder(PRINTFILES_DIR, { mode: SHARE_MODE, undo: renamedBack });

/** Move loose print files from earlier (directly in the share) once into `Drucke`. @returns {void} */
function moveLoosePrintFiles() {
  fs.mkdirSync(PRINTFILES_DIR, { recursive: true, mode: SHARE_MODE });
  try { fs.chmodSync(PRINTFILES_DIR, SHARE_MODE); } catch { /* permissions do not matter – e.g. does not work on Windows shares */ }
  let moved = 0;
  for (const entry of fs.readdirSync(SHARE_DIR, { withFileTypes: true })) {
    if (!entry.isFile() || entry.name.startsWith('.') || !PRINT_FILE_RE.test(entry.name)) continue;
    const target = path.join(PRINTFILES_DIR, entry.name);
    if (fs.existsSync(target)) continue;
    fs.renameSync(path.join(SHARE_DIR, entry.name), target);
    moved++;
  }
  if (moved) console.log(`Druckordner: ${moved} Druckdatei(en) in den Ordner „Drucke“ verschoben`);
}
try { moveLoosePrintFiles(); } catch (e) { console.log('Druckordner aufräumen:', e.message); }
const DB_FILE = databasePath(DATA_DIR);
writableOrExit(DB_FILE, { name: 'Layerholm', undo: renamedBack }); // before the first write: a sentence instead of a stack
// damaged file: set it aside and start empty instead of a restart loop (lib/db/database-start.js)
const { db: opened, aside: dbAside, outHaCopy } = databaseOpen(DB_FILE);
/** @type {import('./lib/core/types.js').Db} */
const db = opened;
// Connection settings (WAL, busy_timeout, synchronous, secure_delete): lib/db/database-start.js
databaseSet(db);
zoneStart(db); // time zone from the database (before anything that calculates a date) and SQL function local_offset
databaseRights(DB_FILE); // set the database permissions tight right away, instead of warning only in 'Mehr › Status'

// Emergency (K1c): deliberately switch off backup encryption when its key is unusable – before any step that needs a backup state,
// because exactly then the app does not start and the button in the UI is not reachable (lib/auth/encryption-off.js)
if (process.argv.includes(ENCRYPTION_OFF_FLAG)) {
  const code = encryptionOffRun(db);
  if (namesMigrationNeeded(db)) dataFoldersBack(DATA_DIR); // the start already renamed the folders, the database still has the old names
  db.close();
  process.exit(code);
}
// Duplicate varieties (differing only in upper/lower case) are merged by the start right away – back up the state first (lib/inventory/varieties-merge.js)
// – if the backup fails (disk full), the app starts anyway instead of a crash loop (BT9e-05)
try {
  if (varietiesDuplicate(db)) {
    const key = keyForWritingDatabase(db); // unusable key: abort before the backup state, never a plaintext state (K1b)
    await beforeEncrypt(beforeSave(db, path.join(DATA_DIR, 'backups'), today), key, 'Der Stand vor dem Zusammenführen der Sorten');
  }
} catch (e) {
  // K1c: without an encrypted state the start does not merge the varieties (the database stays as it is; the next start tries again)
  varietiesMergeBlock();
  console.error('Stand vorher nicht gesichert, die Sorten werden diesmal nicht zusammengeführt –', errorText(e));
}
// new version: back up the state before the start extends the database – way back to the previous version (lib/core/package-info.js, BT9-09);
// failed → LAST_VERSION stays, the next start tries again (BT9e-06). If the start also converts the old German names
// (lib/db/names-migration.js), it is the same single copy (with a marker file for the way back); if it is not created (disk full), the app does
// not start and leaves the database untouched (bt12-8): the previous version keeps running, install.sh restores it itself on an update
const namesNeeded = namesMigrationNeeded(db);
/** @type {unknown} */ let saveError = null;
/**
 * Remember the error during the backup for the abort message.
 * @param {unknown} e error
 * @returns {void}
 */
const saveFailed = (e) => { saveError = e; };
const updateSaved = await beforeUpdateTryEncrypted(db, path.join(DATA_DIR, 'backups'), today, VERSION, { names: namesNeeded, onError: saveFailed });
if (namesNeeded && !updateSaved) {
  console.error(saveError instanceof KeyUnusableError
    ? startAbortKeyText({ platform: PLATFORM, nodePath: process.execPath, appDir: __dirname, dataDir: DATA_DIR })
    : `FEHLER: Der Stand vor dem Umstieg auf die englischen Namen konnte nicht gesichert werden (${saveError instanceof HttpError ? saveError.message : errorText(saveError)}). `
    + 'Die App startet so nicht und ändert nichts an der Datenbank. Behebe die Ursache (meist zu wenig Platz: Sicherungen aufräumen) und starte neu.');
  // The database keeps the old names, so the folders renamed at startup go back too (the previous version would not find them; f12d3-1)
  dataFoldersBack(DATA_DIR);
  process.exit(1);
}
// Create tables and bring older databases up to date (lib/db/schema.js); what the start converted of old names is shown under 'Mehr › Status › Alte Namen'
try { legacyStoredNote(setupSchema(db)); } catch (e) { // rolled back; the folders renamed at startup go back with the old names
  if (namesMigrationNeeded(db)) dataFoldersBack(DATA_DIR);
  console.error(schemaFailText(e));
  process.exit(1);
}
if (VERSION !== 'Entwicklung' && updateSaved) { settingSet(db, LAST_VERSION, VERSION); beforeUpdateFinish(path.join(DATA_DIR, 'backups')); }
// the setup page shows that the database was damaged and how to continue (lib/auth/auth.js authState)
if (dbAside) {
  settingSet(db, 'database_aside', dbAside);
}
// restored from the HA backup: no automatic NAS copy for now (lib/backup/ha-backup.js, BT9c-02)
if (outHaCopy) settingSet(db, HA_RESTORED, today());
// Mirror the device ID (file in the data folder, does not travel along) into the settings – every backup then knows which machine
// it comes from; restoring a foreign one switches the NAS copy off (lib/util/device-id.js, BT9b-01)
const DEVICE = deviceId(DATA_DIR);
deviceMirror(db, DEVICE);

// ---------- Tables (lib/db/tables.js): fields per table (TABLES), check input, insert, getRow, transaction ----------
const {
  germanDecimal, germanDate, parseNumber, parseMoney, cleanValue, clearOtherDefaultPlates, cleanRecord, applyStatusRules, insert, getRow, transaction,
} = createTablesAccess({ db });

/**
 * Only the setting `ui` (including the feature switches) – small, without loading the other settings (including the logo).
 * @returns {{ ui: Record<string, any>|null }|null} null if the row is unreadable (then the default applies everywhere)
 */
function uiSetting() {
  try {
    const row = db.prepare("SELECT value FROM settings WHERE key = 'ui'").get();
    return { ui: row ? JSON.parse(row.value) : null };
  } catch {
    return null; // setting `ui` unreadable: then the default applies
  }
}

/**
 * Is a feature ('Einstellungen › Funktionen') switched on? Saved choice, otherwise the default from lib/core/features.js.
 * @param {string} featureKey key of the feature, e.g. 'farbtabellen'
 * @returns {boolean}
 */
const featOn = (featureKey) => isOn(uiSetting(), featureKey);

// ---------- Tables: create/change with business rules (lib/db/tables-rules.js) ----------
// The core is created only further down; the rules need it only for requests (core.hexFromDb, core.logUsage …),
// so they get it as the function getCore.
// Checks and defaults that creating and changing both need (storage location, shop, plate, AMS, color code, customer)
const {
  checkLocationParent, fixShopFields, requirePlatePrinter, REFILL_RE, PRINTER_DEFAULTS, DEFAULT_AMS_TYPE, clampAmsSlots, nextSort, inheritHex,
  nextCustomerNo, checkCustomer,
} = createTablesChecks({ db, fetchCore: () => core, featOn });
// Create a record (prepareCreate, createRecord) including the shopping list reconciliation after a booking (tickShopping)
const { createRecord: createRecordRaw, itemQuantity, tickShopping } = createTablesCreate({
  db, checkLocationParent, nextSort, getRow, PRINTER_DEFAULTS, DEFAULT_AMS_TYPE, clampAmsSlots, REFILL_RE, requirePlatePrinter, cleanRecord,
  fixShopFields, applyStatusRules, inheritHex, checkCustomer, transaction, insert, nextCustomerNo, clearOtherDefaultPlates, parseNumber,
});
// Change a record (prepareUpdate, updateRecord): invoice lock, spool follow-up, AMS slots, renaming a storage location
const { stripProjectForViewer, updateRecord: updateRecordRaw } = createTablesChange({
  clampAmsSlots, db, clearOtherDefaultPlates, fetchCore: () => core, requirePlatePrinter, checkCustomer, fixShopFields, applyStatusRules,
  checkLocationParent, getRow, cleanRecord, transaction, featOn,
});
// Storage location kind for accessories and spare parts: no filament there (lib/inventory/storage-location-kind.js)
const storageLocationKind = createStorageLocationKind({ db });
const createRecord = storageLocationKind.forCreate(createRecordRaw);
const updateRecord = storageLocationKind.forChange(updateRecordRaw);

// Trash + restore a backup
const trash = createTrash({ db, HttpError, transaction, deviceId: DEVICE });
// Setup code before the first account (lib/auth/setup-code.js); `auth` is built only later, access to it is deferred
const setupCode = createSetupCode({ dataDir: DATA_DIR, userCount: () => auth.userCount(), HttpError, addressOf: brakeAddressOf });
// Sign-in (users, roles, sessions)
const auth = createAuth({ db, HttpError, send, readBody, setupCode });
// Moving: download everything / restore it in a new installation
// After restoring, create a night package with the new data right away: a fresh installation has already created today's
// package with an empty database at start, and the night backup skips the day (there already is one)
/** After restoring a migration package: into the log (K6-8) and a fresh backup right away. @returns {void} */
const afterMigration = () => {
  core.logEvent('warn', 'Umzug', 'Umzugspaket eingespielt, alle Daten ersetzt');
  core.runBackup(true).catch((e) => console.error('Sicherung nach dem Einspielen:', errorText(e)));
};
const migration = createMigration({ db, DATA_DIR, HttpError, send, trash, userCount: () => auth.userCount(), version: VERSION, today, onRestored: afterMigration,
  encryption: () => core.encryption, setupCode });
// Emergency: password forgotten → `node server.js --reset-password` (in the container) deletes all accounts
// Emergency: phone with the authenticator app gone → `node server.js --reset-2fa` switches two-factor sign-in off for everyone
if (cliFlag('--reset-2fa')) {
  auth.reset2fa();
  console.log('Zwei-Faktor-Anmeldung für alle Konten abgeschaltet, Zugriff von außen ausgeschaltet.');
  process.exit(0);
}
if (cliFlag('--reset-password')) {
  auth.reset();
  console.log('Alle Benutzerkonten gelöscht. Beim nächsten Aufruf der App neues Admin-Konto anlegen.');
  announceAfterReset(setupCode);
  process.exit(0);
}
// Deletions that survive restoring a backup (lib/db/delete-list.js, audit run 5 BT-2/K5-1); core is needed only
// when applying, by then it exists
// protocol: the deletion log is created further down (gatewayDelete), so it is read only at call time
const deleteList = createDeleteList({ db, DATA_DIR, HttpError, transaction, deleteGuestData: (id) => core.guestData.deleteGuestData(id),
  protocol: (e) => gatewayDelete.logEntry(e) });
// Extensions (AMS, prints, prices, notices, backups …)
const core = createCore({
  db, HttpError, today, round2, parseNumber, cleanValue, transaction, getRow, send, readBody, trash, deleteList,
  // Wishes of the guest gateway: the deletion path of the wishes calls onDeleted (the wishes are created only below, the call comes later)
  gatewayWishes: { onDeleted: (wishId) => gatewayWishes.onDeleted(wishId), refresh: gatewayRefresh, connected: gatewayConnected },
  // Gateway part of the information response (M7; the gateway information is created below, the call comes later)
  gatewayInfo: { retrieve: gatewayInfoFetch },
  updateRecord: (/** @type {Parameters<typeof updateRecord>} */ ...a) => updateRecord(...a), DATA_DIR, PRINTFILES_DIR, SHARE_DIR,
  // Evaluate an order mail from the Telegram bot (ai is created only below, the call comes later)
  mailJob: (text) => ai.createJob({ text }),
});
// Empty the database journal after guest deletions and every six hours (bk3-B, lib/db/wal-clear.js)
const walEmpty = createWalEmpty({ db, log: (m) => console.log(m) });
// (onRestore accepts only one function: the marker `Pforte neu aufbauen` (rebuild gateway) hangs on the same one; gatewayRebuild is created further down)
trash.onRestore((customers) => { deleteList.applyList(customers); appGuestsWay(); walEmpty.later(); gatewayRebuild.reserve('restored'); });
// Guest accounts of the guest gateway (invite, block,
// delete in the app; lib/gateway/gateway-guests.js). The connection itself starts further down and is read here only at call time
/** @type {ReturnType<typeof startGuestGateway>} */
let gatewayRun = null;
/** Remove a guest account of the app together with the guest data: deletion list, data of the wishes, sessions, user. */
const guestAccountRemove = (/** @type {number} */ id, /** @type {string} */ name) => {
  deleteList.rememberGuest(id, name);
  core.guestData.deleteGuestData(id);
  db.prepare('DELETE FROM sessions WHERE user_id = ?').run(id);
  db.prepare('DELETE FROM users WHERE id = ?').run(id);
  walEmpty.later();
};
/** Message to the console and the event log. */
const gatewayLog = (/** @type {string} */ m) => { console.log(m); try { core.logEvent('warn', 'Gast-Pforte', m); } catch { /* log itself broken */ } };
// Deletion flow (M7, lib/gateway/gateway-deletion-flow.js): first gateway, then app, then deletion list; if the gateway fails, the command stays in the queue
const gatewayDelete = createGatewayDeletionFlow({ db, gateway: () => gatewayRun, featOn, getSettings: gatewaySettings, guestRemove: guestAccountRemove,
  rememberList: (/** @type {number} */ id, /** @type {string} */ name) => deleteList.rememberGuest(id, name), log: gatewayLog });
// Changes of guests and the comparison of the gateway with the app take turns (lib/gateway/gateway-state-check.js)
const guestTurn = createTurns();
const gatewayGuests = createGatewayGuests({ db, HttpError, send, readBody, featOn, getSettings: gatewaySettings, gateway: () => gatewayRun, turn: guestTurn,
  guestRemove: guestAccountRemove, remove: gatewayDelete, log: gatewayLog, stateRejected: () => gatewayWishes.rejected(), settings: () => gatewayWishes.settings,
  wishFetch: (ref, extId) => gatewayWishes['event']({ 'kind': 'wish_new', ref, extId, rev: null, 'messageId': null }) });
// M9: guests exist only via the gateway – every start (and every restore) removes old app guests, lib/guests/app-guests-remove.js
/**
 * One-time notice to the admin that old app guests were removed.
 * @param {string} text message text
 * @returns {void}
 */
function appGuestsReport(text) {
  gatewayLog(`Gast-Pforte: ${text}`);
  quietReport(core.notify, 'guest_deleted', 'app-guests-removed', { title: '👥 Alte App-Gäste entfernt', formerly: 'wish', hash: '#guests', text });
}

/**
 * Remove old app guests (deletion list, data of the wishes, log, one-time notice to the admin) and clean up wishes of guests deleted earlier
 * (until 10.12. accepted wishes without names stayed; now everything of the guest is gone).
 * @returns {number} removed accounts
 */
function appGuestsWay() {
  migrationLeftoversRemove(db);
  const oldWishes = core.guestData.deleteOldRemnants();
  if (oldWishes) {
    gatewayDelete.logEntry({ kind: 'old_wishes', accountNo: 0, notice: `${oldWishes} ${plural(oldWishes, 'Wunsch', 'Wünsche')} früher gelöschter Gäste samt Daten entfernt` });
    walEmpty.later();
  }
  return appGuestsRemove({ db, rememberGuest: (id, name) => deleteList.rememberGuest(id, name), deleteData: (id) => core.guestData.deleteGuestData(id),
    protocol: (e) => gatewayDelete.logEntry(e), log: gatewayLog,
    report: appGuestsReport });
}
appGuestsWay();
// Wishes and messages of the guest gateway (M3, lib/gateway/gateway-wishes.js): fetch, send, reconcile
const gatewayWishes = createGatewayWishes({ db, gateway: () => gatewayRun, dataDir: DATA_DIR, getSettings: gatewaySettings,
  reconcileState: () => createWishState({ db, HttpError, transaction }).reconcile(),
  pickupOn: () => featOn('guest_gateway_pickup'), catalogOn: () => featOn('guest_gateway_catalog'), wishesOn: () => featOn('wishes'),
  imagesOn: () => featOn('guest_gateway_photos'), datesOn: () => featOn('wish_dates'), multicolorOn: () => featOn('wish_multicolor'),
  /** Notice to the owner without names and content, via the channels of the wishes. */
  notify: (kind, id) => gatewayReport(kind, (addendum) => { const fresh = kind === 'new', m = fresh
    ? { title: '🙋 Neuer Druckwunsch', hash: '#wishes', text: 'Neuer Druckwunsch über die Gast-Pforte. Einzelheiten in der App' }
    : { ...wishGuestMessage(kind), hash: '#wishes' };
  quietReport(core.notify, 'wish', fresh ? `wish:${id}` : null, { ...m, text: `${m.text}${addendumText(addendum)}` }); }),
  /** Message to the console and the event log. */
  log: (m) => { console.log(m); try { core.logEvent('warn', 'Gast-Pforte', m); } catch { /* log itself broken */ } },
  /** A sent state, without names: level info (j11-2). */
  info: (m) => { console.log(m); try { core.logEvent('info', 'Gast-Pforte', m); } catch { /* log itself broken */ } } });
const gatewayInfo = createGatewayInfo({ db, gateway: () => gatewayRun, featOn, log: gatewayLog, months: () => Number(gatewaySettings().backup_months) });
// The gateway never allows more than the app: compare its live state with the app's list (first pickup, new database, after an outage, every five minutes)
const gatewayCheck = createStateCheck({ db, gateway: () => gatewayRun, featOn, getSettings: gatewaySettings, deleteList, remove: gatewayDelete, turn: guestTurn,
  log: gatewayLog, everyMs: checkEvery(process.env) });
// Rebuild the gateway (M7, lib/gateway/gateway-rebuild.js): after restoring a backup and when the gateway is lost
const gatewayRebuild = createGatewayRebuild({ db, dataDir: DATA_DIR, featOn, getSettings: gatewaySettings, gateway: () => gatewayRun, turn: guestTurn, check: gatewayCheck,
  wishes: gatewayWishes, deleteList, remove: gatewayDelete, HttpError, send, readBody, log: gatewayLog });
// Pickup (ready for pickup, appointment, photo of the finished print) and catalog editor of the guest gateway (M8;
// lib/gateway/gateway-pickup-routes.js, lib/gateway/gateway-catalog.js)
const gatewayPickup = createGatewayPickup({ db, HttpError, send, readBody, featOn, today, dataDir: DATA_DIR,
  connected: gatewayConnected, refresh: gatewayRefresh });
const gatewayCatalog = createGatewayCatalog({ db, HttpError, send, readBody, featOn });
/**
 * Message from the guest gateway to the owner, throttled (a11b-1): at most ten per kind per hour, the rest is discarded and added later as a number at the next time.
 * @param {string} kind
 * @param {(followUp: number) => void} report
 * @param {string} [log] line for the event log (text of the gateway belongs only there)
 * @returns {void}
 */
function gatewayReport(kind, report, log) {
  const r = reportThrottle(kind);
  if (log) gatewayLog(`Gast-Pforte: ${log}`);
  if (r.firstDropped) gatewayLog(`Gast-Pforte: Meldungen der Art „${kind}“ kommen zu schnell. Weitere werden zusammengefasst`);
  if (r.permitted) report(r.followUp);
}
// Files of the guest gateway (M4, feature `guest_gateway_files`, lib/gateway/gateway-files.js): fetch, check, scan, report the result
const reportThrottle = createReportThrottle();
const gatewayFiles = createGatewayFiles({ db, gateway: () => gatewayRun, filesOn: () => featOn('guest_gateway_files'),
  fetchWish: (ref) => gatewayWishes.event({ kind: 'file_ready', ref, extId: null, rev: null, messageId: null }),
  storeFile: (id, content, name) => core.stockWorkshop.fileFromGateway(id, content, name),
  /** Finding in the instant scan of the gateway: notice without names, the file never enters the app. */
  reportVirus: (signature) => gatewayReport('virus', (addendum) => quietReport(core.notify, 'gateway_security', null,
    { title: '⚠ Virus in einem Gast-Upload', formerly: 'wish', hash: '#wishes', urgent: true,
      text: virusText(addendum) }), `Virus in einem Gast-Upload: ${signature || 'ohne Namen'}`),
  /** Message to the console and the event log. */
  log: (m) => { console.log(m); try { core.logEvent('warn', 'Gast-Pforte', m); } catch { /* log itself broken */ } } });
// Printer certificate differs or list damaged: event log and notice (lib/printers/printer-certificate.js)
certificateReporterSet((text) => {
  core.logEvent('warn', 'Sicherheit', text);
  core.notify('certificate', null, { title: '⚠ Drucker-Zertifikat', hash: '#settings?g=printer', text, urgent: true });
});
// Evaluate order emails (shop parser + local AI)
const ai = createAi({ db, HttpError, send, round2 });
// Import / remove sample data, reset everything (admin only)
const demo = createDemo({ db, HttpError, send, readBody, transaction, call: (...a) => internalApi(...a), checkPassword: auth.checkPassword,
  makeBackup: async () => core.backupBefore(), afterReset: () => core.syncPrinters() });
// AI assistant interface (MCP, feature `mcp`): tools call the own interface with the rights of the API key
const mcp = createMcp({ featOn: (k) => core.featOn(k), apiUser: (req) => core.apiEntry.apiUser(req), call: (...a) => internalApi(...a),
  allowed: (u, m, p) => auth.allowed(u, m, p), version: VERSION });
// ---------- Goods receipt and inflow (lib/inventory/goods-receipt.js, lib/inventory/inflow.js) ----------
// Inflow (ordered, not there yet): list, save, delete and the route /api/incoming
const { listIncoming, saveIncoming, handleIncoming, openDelivery, settleDelivery } = createInflow({
  parseMoney, itemQuantity, db, cleanValue, getRow, trash, germanDate, send, readBody,
});
// Book a goods receipt (document): read the header, form the pieces, distribute shipping, write
const { bookReceipt } = createReceiptBooking({ db, cleanValue, cleanRecord, applyStatusRules, itemQuantity, parseMoney, insert, inheritHex, tickShopping, transaction });
// Import of consumption and data, list of goods receipts, delete a goods receipt
const { importData, listPurchases, deletePurchase } = createGoodsReceiptList({
  db, transaction, bookReceipt, insert, cleanRecord, cleanValue, itemQuantity, getRow, trash, germanDate, reelGiveBack: (s) => core.reelGiveBack(s),
});
// Items of a goods receipt and `back into the inflow` (only unused ones)
const { purchaseItems, purchaseToIncoming } = createGoodsReceiptBack({
  db, getRow, germanDecimal, germanDate, listIncoming, saveIncoming, transaction, reelGiveBack: (s) => core.reelGiveBack(s),
});
// Routes /api/receipt, /api/import and /api/purchases
const { handlePurchaseRoutes } = createGoodsReceiptRoutes({
  db,
  readBody, bookReceipt, ki: ai, send, importData, listPurchases, deletePurchase, purchaseItems, purchaseToIncoming,
  openDelivery, settleDelivery, transaction,
});
// ---------- More routes ----------
// Suggestions, version, news, evaluation and backup download (/api/suggest|version|changelog|stats|backup; lib/core/info-routes.js)
const { handleInfoRoutes } = createInfoRoutes({ db, core, APP_DIR: __dirname, send, VERSION, PLATFORM, REPO_URL, SHARE_DIR });
// Routes of the generic CRUD, the trash, the bulk change and the shop groups (lib/db/tables-routes.js)
const { handleTrash, handleSpoolBulk, handleSpoolUndo, rejectBlockedDeletes, handleShopGroup, handleTable } = createTablesRoutes({
  trash, send, readBody, transaction, updateRecord, db, getRow, stripProjectForViewer, createRecord, fetchCore: () => core,
});

// Indexes for the frequent queries – only now, because some tables are created only in the modules
ensureIndexes(db);

// ---------- HTTP: delivery and internal calls ----------
// Send replies and read bodies: lib/http/http-answer.js (send, readBody, sendSimplePage, sendRequestError)
// Files of the app from public/ and the generated scripts /gen/… (lib/http/static.js)
const { serveStatic } = createStatic({ PUBLIC_DIR,
  /** Stored default style for new devices; static.js accepts letters only. @returns {string} */
  defaultStyle: () => {
  const row = db.prepare("SELECT value FROM settings WHERE key = 'style_default'").get();
  return row ? String(row.value).replace(/"/g, '') : '';
} });
// Order status, invitation, license texts without sign-in (lib/http/public-pages.js)
const { sendPublicPages, sendLegalText } = createPublicPages({ core, serveStatic, APP_DIR: __dirname });
// Checks at the entry (headers, external access, host name, APP_PASSWORD) and the API chain (lib/http/request-security.js,
// lib/http/request-chain.js): sample data and MCP call the own interface in the same process (lib/http/internal-api.js) –
// with the checks of the chain (internalReject, distributeToRights)
const security = createRequestSecurity({ auth, db, password: PASSWORD });
const { handleApiRequest, internalReject, distributeToRights } = createApiChain({ core, auth, ai, migration, demo, gatewayRebuild, gatewayGuests,
  gatewayPickup, gatewayCatalog, uiSetting, handleTrash, handleSpoolBulk, handleSpoolUndo, rejectBlockedDeletes, handleShopGroup, handleTable, handlePurchaseRoutes,
  handleIncoming, handleInfoRoutes });
const { internalApi } = createInternalApi({ apiParts, reject: internalReject, forward: distributeToRights });
const { handleRequest } = createRequestHandler({ core, mcp, security, handleApiRequest, sendPublicPages, sendLegalText, serveStatic });

// Create the server, Spoolman WebSocket, shutdown and safety net (lib/http/server-start.js)
const server = createHttpServer(handleRequest);
attachUpgrade({ server, core, hostAllowed: security.hostAllowed });
installProcessGuards(core);

/**
 * Fetch the gateway part of the guest information (the gateway information is created only further down).
 * @param {number} userId account number in the app
 * @returns {Promise<any>}
 */
function gatewayInfoFetch(userId) { return gatewayInfo.retrieve(userId); }
/** Does the gateway answer at the moment? @returns {boolean} */
function gatewayConnected() { return Boolean(gatewayRun?.status().connected); }
/**
 * Fetch one wish anew before a decision on it, so the guest's newest state counts; without a gateway the app's state stays.
 * @param {string} ref
 * @returns {Promise<void>}
 */
async function gatewayRefresh(ref) {
  if (!gatewayConnected()) return;
  try { await gatewayWishes.event({ kind: 'refresh', ref, extId: null, rev: null, messageId: null }); } catch (e) {
    gatewayLog(`Gast-Pforte: Wunsch ${ref} vor einer Entscheidung nicht neu geholt (${e instanceof Error ? e.message : e})`);
  }
}
/** Deleter for self-deletions from the gateway (set when the guest gateway starts) */
/** @type {ReturnType<typeof createGatewayGuestDeleter>|null} */
let gatewayGuestDelete = null;
/**
 * After every successful fetch: waiting deletions, pending rebuild, open information requests.
 * @returns {Promise<void>}
 */
async function gatewayToPass() {
  if (gatewayGuestDelete) gatewayGuestDelete.catchUp();
  await gatewayGuests.catchUpBlocks();
  await gatewayGuests.catchUpEmergency();
  await gatewayDelete.catchUp();
  await gatewayCheck.tick();
  await gatewayRebuild.checkReserved();
  await gatewayInfo.catchUp();
}

/**
 * The settings the guest gateway needs, directly from the table (the core does not expose getSettings, a3bd3-1).
 * @returns {Record<string, any>} guest address, deletion behavior, deletion periods, switches of the queue and the rebuild, workshop name, data protection contact
 */
function gatewaySettings() {
  /** @type {Record<string, unknown>} */
  const out = {};
  for (const key of ['gateway_guest_delete', 'gateway_guest_address', ...GATEWAY_SETTINGS, 'gateway_external', 'gateway_protection', 'biz_name', 'guest_privacy_contact',
    'guest_customers', 'guest_imprint', 'guest_privacy_policy', 'backup_levels', 'backup_keep_days', 'offsite']) {
    const z = db.prepare('SELECT value FROM settings WHERE key = ?').get(key);
    if (!z) continue;
    try { out[key] = JSON.parse(z.value); } catch { out[key] = z.value; }
  }
  out.backup_months = backupMonths(out);
  return out;
}

// Name of the multicolor unit (AMS, CFS or neutral) for server messages: from the set-up printers and the setting multicolor_name
multicolorSource(() => {
  const models = db.prepare('SELECT model, iface FROM printers WHERE active = 1').all().map((p) => String(p.model || printerType(p.iface)?.defaultModel || 'H2C'));
  const z = db.prepare('SELECT value FROM settings WHERE key = ?').get('multicolor_name');
  let choice = z ? z.value : 'auto';
  try { choice = JSON.parse(String(choice)); } catch { /* Rohtext */ }
  return { models, choice };
});

// Guest gateway (feature `guest_gateway`, default off; without GATEWAY_URL and GATEWAY_KEY_FILE nothing happens)
// The app cleans up self-deleted guests only carefully (lib/gateway/gateway-guest-delete.js; setting gateway_guest_delete)
// and reports connection faults with their cause and the recovery in the event log (j2d2-3)
try {
  // Self-deletion or account expiry reported by the gateway (l11 E1, E4): the app really deletes its part, with deletion list, event log and deletion log;
  // the protection (only known guest accounts, at most 3 per hour, expiry by its own data) is in lib/gateway/gateway-guest-delete.js
  const guestDelete = createGatewayGuestDeleter({ db, getSettings: gatewaySettings, transaction, guestRemove: guestAccountRemove,
    rememberList: (/** @type {number} */ id, /** @type {string} */ name) => deleteList.rememberGuest(id, name),
    protocol: (e) => gatewayDelete.logEntry(e),
    /** Message about the deletion to the console and the event log. */
    log: gatewayLog,
    /** Notification of the workshop about a self-deletion. */
    announce: (text) => quietReport(core.notify, 'guest_deleted', null, { title: '👤 Gast hat sein Konto gelöscht', hash: '#guests', text }) });
  gatewayGuestDelete = guestDelete;
  gatewayRun = startGuestGateway({ env: process.env, dataDir: DATA_DIR, featOn: () => featOn('guest_gateway'), guestDelete, accountEvent:
    gatewayGuests.accountEvent,
    wishes: { event: gatewayWishes.event, reconcile: gatewayWishes.reconcile, afterPass: gatewayWishes.afterPass },
    files: { event: gatewayFiles.event, afterPass: gatewayFiles.afterPass },
    afterPass: gatewayToPass,
    /** A new or restored database of the gateway: compare it at once, and rebuild if the switch is on. */
    newDatabase: (info) => { gatewayCheck.due(); gatewayRebuild.newDatabase(info); },
    // Security notices (data breach): counter, self-test, check value of the program files; notice kind `pforte_sicherheit`
    security: createSecurityReporter({ notify: core.notify, storage: alertStorage(db),
      /** Message to the event log (a broken log does not stop the connection). */
      event: (level, text) => { try { core.logEvent(level, 'Gast-Pforte', text); } catch { /* log itself broken */ } } }),
    /** Message to the event log (a broken log does not stop the connection). */
    event: (/** @type {'info'|'warn'} */ level, /** @type {string} */ text) => { try { core.logEvent(level, 'Gast-Pforte', text); } catch { /* log itself broken */ } } });
} catch (e) {
  console.error('Gast-Pforte nicht gestartet:', e.message);
  try { core.logEvent('warn', 'Gast-Pforte', `Nicht gestartet: ${e.message}`); } catch { /* log itself broken */ }
}

// Alarm if the gateway does not answer for more than 10 minutes (bt11-4, Q21); notice kind `pforte`, can be switched off in the notifications
startOutageAlarm({ status: () => (gatewayRun ? gatewayRun.status() : null), featOn: () => featOn('guest_gateway'), notify: core.notify,
  /** Message to the event log (a broken log does not stop the alarm). */
  event: (level, text) => { try { core.logEvent(level, 'Gast-Pforte', text); } catch { /* log itself broken */ } } });

// Create the setup code and name it in the log (only as long as there is no account), before the port opens
setupCode.announce();
// Open the port (lib/http/server-start.js) and, if set up, its own HTTPS
// Who may call the app (lib/http/listen-scope.js): in the home network or only this machine; applies from this start
bindResetApply(db, DATA_DIR); // the setup chose the scope on purpose: its choice replaces the one stored in the app
const BIND = bindPlan({ stored: bindStored(db) });
bindRunning(BIND);
openPort({ server, core, port: PORT, hosts: BIND.hosts, version: VERSION, dbFile: DB_FILE, dataDir: DATA_DIR });
startHttps({ server, host: BIND.hosts[0] });
