// Window before the first account (s12d3-3): the set-up screen needs the NAS and local backup routes (lib/backup/migration.js), so they
// stay open without a login, but only for a caller from the own network and with a cap per minute. Without the cap they would be an
// oracle for SMB targets chosen by the caller. Entry point: guardSetupWindow(req, accountCount).
import { HttpError } from '../http/http-error.js';

/** Calls are counted over this window ... */
const WINDOW_MS = 60000;
/** ... and refused above this many. The set-up screen needs a handful. */
const MAX_CALLS = 20;

/** @type {number[]} times of the calls made before the first account exists */
const calls = [];

/**
 * Let a NAS or backup call through the set-up window, or refuse it. Does nothing once an account exists.
 * @param {import('node:http').IncomingMessage & { isExternal?: boolean }} req the request (isExternal is set by the entry chain)
 * @param {number} accountCount number of accounts
 * @param {() => number} [now] clock for tests
 * @returns {void}
 * @throws {HttpError} 403 from outside, 429 when there are too many calls
 */
export function guardSetupWindow(req, accountCount, now = Date.now) {
  if (accountCount > 0) return;
  if (req.isExternal) throw new HttpError(403, 'Vor der Einrichtung geht das nur aus dem eigenen Netz.');
  const at = now();
  while (calls.length && at - calls[0] > WINDOW_MS) calls.shift();
  if (calls.length >= MAX_CALLS) throw new HttpError(429, 'Zu viele Versuche. Bitte warte eine Minute.');
  calls.push(at);
}
