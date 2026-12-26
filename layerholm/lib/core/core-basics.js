// Core: basics and small helpers that all other core parts use (see lib/core/core.js).
import fs from 'node:fs';
import path from 'node:path';
import { createStorage } from '../db/storage.js';
import { createOffsite } from '../backup/offsite.js';
import { createLog } from '../util/log.js';
import { DEFAULT_SPOOL_G, spoolLabel } from '../util/util.js';
import { settingSet } from './setting-save.js';
import { addDays } from '../util/time-units.js';

/**
 * What createBasics adds to the core (areas see core in lib/core/core.js).
 * @typedef {object} CoreBasics
 * @property {ReturnType<typeof import('../util/log.js').createLog>} appLog
 * @property {(level: string, area: string, text: string, user?: string | null) => void} logEvent
 * @property {string} BACKUP_DIR
 * @property {StorageApi} storage
 * @property {ReturnType<typeof import('../backup/offsite.js').createOffsite>} offsite
 */
/** @typedef {import('./types.js').DbRow} DbRow */
/** @typedef {import('./types.js').AppResponse} AppResponse */
/** @typedef {import('./core.js').Core} Core */
/** @typedef {import('./core.js').StorageApi} StorageApi */

/**
 * Basics that all other parts need: log ('Mehr › Status › Protokoll'), folders for backups and
 * print files, storage guard and offsite copy of the backup.
 * @param {Core} core shared store of all core parts (see lib/core/core.js)
 * @returns {void}
 */
export function createBasics(core) {
  const { db, DATA_DIR, PRINTFILES_DIR, today, HttpError } = core;
  const { getSettings, notify } = core.late; // parts that are created later: looked up at call time

  // Log ('Mehr › Status › Protokoll'): program messages and changes made by users
  const appLog = createLog({ db });
  if (!process.env.NO_LOG_HOOK) appLog.hookConsole();
  const logEvent = /** @type {(level: string, area: string, text: string, user?: string|null) => void} */ (appLog.event);
  const BACKUP_DIR = path.join(DATA_DIR, 'backups');
  fs.mkdirSync(BACKUP_DIR, { recursive: true });
  fs.mkdirSync(PRINTFILES_DIR, { recursive: true });
  // Storage guard (disk full → stop writing large files, clean up old ones)
  const storage = /** @type {StorageApi} */ (createStorage({ db, DATA_DIR, PRINTFILES_DIR, getSettings: () => getSettings(), notify: (...a) => notify(...a), today, logEvent }));
  // Copy of the nightly backup to a network drive / a folder outside ('Einstellungen › Datensicherung')
  const offsite = createOffsite({ db, DATA_DIR, getSettings: () => getSettings(), notify: (...a) => notify(...a), HttpError, today });

  Object.assign(core, /** @satisfies {CoreBasics} */ ({ appLog, logEvent, BACKUP_DIR, storage, offsite }));
}

/**
 * What createHelpers adds to the core (areas see core in lib/core/core.js).
 * @typedef {object} CoreHelpers
 * @property {(s: any) => string} norm Text for comparisons: lower case, umlauts spelled out, letters and digits only.
 * @property {(s: DbRow) => number | null} effRemaining Remaining amount of a spool in g (empty = 0, new without a value = nominal weight, otherwise null = unknown).
 * @property {(s: DbRow) => string} spoolLabel Display name of a spool: manufacturer, material, color.
 * @property {(d: string, n: number) => string} addDays Shift a date by n days.
 * @property {(s: number) => string} fmtDur Duration in readable form, e.g. „2 h 05 min“.
 * @property {(res: AppResponse, status: number, body: any) => true} reply
 * @property {(key: string, value: any) => import("node:sqlite").StatementResultingChanges} setSettingValue Save a setting as JSON.
 * @property {(url: URL) => number} queryId Number from ?id= of the address.
 */
/**
 * Small helpers for all parts: compare text, remaining amount and name of a spool, date and duration, JSON response.
 * @param {Core} core shared store of all core parts (see lib/core/core.js)
 * @returns {void}
 */
export function createHelpers(core) {
  const { send, db } = core;

  // ---------- Helpers ----------
  /** Text for comparisons: lower case, umlauts spelled out, letters and digits only. @param {any} s @returns {string} */
  const norm = (s) => String(s || '').toLowerCase().replace(/ä/g, 'ae').replace(/ö/g, 'oe').replace(/ü/g, 'ue').replace(/ß/g, 'ss').replace(/[^a-z0-9]/g, '');
  /**
   * Remaining amount of a spool in g (empty = 0, new without a value = nominal weight, otherwise null = unknown).
   * @param {DbRow} s spool
   * @returns {number|null}
   */
  const effRemaining = (s) => (s.status === 'empty' ? 0 : s.remaining_g ?? (s.status === 'new' ? s.weight_g || DEFAULT_SPOOL_G : null));
  /**
   * Duration in readable form, e.g. "2 h 05 min".
   * @param {number} s seconds
   * @returns {string}
   */
  const fmtDur = (s) => { const m = Math.round(s / 60); return m >= 60 ? `${Math.floor(m / 60)} h ${String(m % 60).padStart(2, '0')} min` : `${m} min`; };
  // Send a response and report „erledigt“ (route handlers return true)
  /**
   * Send a JSON response and return true (for route handlers).
   * @param {AppResponse} res
   * @param {number} status HTTP status
   * @param {any} body JSON response
   * @returns {true}
   */
  const reply = (res, status, body) => (send(res, status, body), true);
  /**
   * Save a setting as JSON.
   * @param {string} key
   * @param {any} value any JSON value (depending on the key)
   * @returns {import('node:sqlite').StatementResultingChanges}
   */
  const setSettingValue = (key, value) => settingSet(db, key, value);
  /**
   * Number from ?id= of the address.
   * @param {URL} url
   * @returns {number} NaN/0 if missing
   */
  const queryId = (url) => Number(url.searchParams.get('id'));

  Object.assign(core, /** @satisfies {CoreHelpers} */ ({ norm, effRemaining, spoolLabel, addDays, fmtDur, reply, setSettingValue, queryId }));
}
