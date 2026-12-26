// Shared stubs of the app tests for the guest gateway (tests/unit/pforte-connection*.test.mjs): account and event in the gateway's shape, client stubs,
// app tables for deletion. Not a test by itself.
import fs from 'node:fs';
import path from 'node:path';
import { tempDir } from '../../tools/temp-run.mjs';

/**
 * Own temporary folder.
 * @returns {string}
 */
export function folder() {
  return tempDir('lh-gateway-anb-');
}

/**
 * Account in the shape the gateway delivers it.
 * @param {Record<string, unknown>} [extra] overrides fields
 * @returns {Record<string, any>}
 */
export function account(extra = {}) {
  return { account_id: '0123456789abcdef', ext_id: 5, name: 'Zoe', pass_hash: `scrypt$${'a'.repeat(32)}$${'b'.repeat(64)}`, password_strong: 1, totp_secret: null,
    totp_last: null, recovery_hashes: '[]', status: 'active', expires_at: null, permanent: 0, ...extra };
}

/**
 * Event of the gateway (checked shape).
 * @param {number} seq
 * @param {string} kind
 * @param {string|null} [accountId]
 * @param {Record<string, unknown>} [payload]
 * @returns {{ seq: number, kind: string, account_id: string|null, payload: Record<string, unknown> }}
 */
export function eventRow(seq, kind, accountId = '0123456789abcdef', payload = {}) {
  return { seq, kind, account_id: accountId, payload };
}

/**
 * Client stub that only delivers capsules.
 * @param {Array<Record<string, any>>} accounts
 * @returns {{ capsule: () => Promise<any[]> }}
 */
export function clientWithCapsules(accounts) {
  return { capsule: async () => accounts };
}

/**
 * Answer of the gateway for one pass.
 * @param {Array<ReturnType<typeof eventRow>>} events
 * @param {Record<string, unknown>} [extra]
 * @returns {Record<string, any>}
 */
export function page(events, extra = {}) {
  const until = events.length ? events[events.length - 1].seq : 0;
  return { events: events, invalid: [], until_seq: until, open: events.length, db_id: null, ...extra };
}

/**
 * Client stub for the collector: answers in order (the last one stays), numbers asked for and receipts are remembered.
 * @param {Array<Record<string, any>>} answers
 * @returns {{ requestedCount: number[], acknowledged: number[], client: { events: (since: number) => Promise<any>, receipt: (until: number) => Promise<void> } }}
 */
export function stub(answers) {
  /** @type {number[]} */
  const requested = [];
  /** @type {number[]} */
  const acknowledged = [];
  return { requestedCount: requested, acknowledged: acknowledged, client: {
    /** Answer in order, remember the number asked for. */
    events: async (since) => { requested.push(since); return answers[Math.min(requested.length - 1, answers.length - 1)]; },
    /** Remember the acknowledgement. */
    receipt: async (until) => { acknowledged.push(until); } } };
}

/** App tables that the deletion of a guest touches (users, sessions, projects, wishes). */
export const APP_TABLES = `CREATE TABLE users (id INTEGER PRIMARY KEY, name TEXT, role TEXT); CREATE TABLE sessions (token TEXT, user_id INTEGER);
  CREATE TABLE projects (id INTEGER PRIMARY KEY, name TEXT, notes TEXT, person TEXT);
  CREATE TABLE wishes (id INTEGER PRIMARY KEY, user_id INTEGER, user_name TEXT, note TEXT, link TEXT, project_id INTEGER);`;

/**
 * Stub for "remove the app account together with the guest data" (the real deletion is lib/guests/app-guests-remove.js appGuestsRemove, tested in
 * gateway-deletion.test.mjs): wishes lose account and name, sessions and users go. For tests of the protection around the deletion.
 * @param {import('node:sqlite').DatabaseSync} db Database with APP_TABLES
 * @param {(db: any, id: number, name: string) => void} namesRemove guestNamesRemove
 * @returns {(id: number, name: string) => void}
 */
export const separateStub = (db, namesRemove) => (id, name) => {
  namesRemove(db, id, name);
  db.prepare('UPDATE wishes SET user_id = NULL WHERE user_id = ?').run(id);
  db.prepare('DELETE FROM sessions WHERE user_id = ?').run(id);
  db.prepare('DELETE FROM users WHERE id = ?').run(id);
};
