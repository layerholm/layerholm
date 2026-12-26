// Write many new files at once to a share (receipt archive, first run with thousands of receipts) – part of
// lib/backup/network-target.js. One package per smbclient call instead of several calls per file: each call costs sign-in and
// connection setup (~0.5 s on real shares). Just as careful as one by one: never overwrite an existing file.
import fs from 'node:fs';
import { errorText } from '../util/util.js';
import path from 'node:path';
import crypto from 'node:crypto';
import { SMB_SHORT_TIMEOUT_MS, quote, parseLs, partName, existsError } from './network-target-smb.js';

// At most this many files or characters per command line (Linux: one argument ≤ 128 KiB; Windows command line ≤ 32 KiB)
export const BATCH_FILES = 40;
const BATCH_CMD_MAX_CHARS = 16000;
const BATCH_ITEM_OVERHEAD = 80; // command words, quotes, separators, temporary-name suffix and random part per file
// length of the random part (bytes) in the name of a temporary file in the container
const TEMP_ID_BYTES = 6;

/**
 * Packages for a share.
 * @param {object} ctx
 * @param {string} ctx.DATA_DIR data folder (temporary files in the container)
 * @param {(a: import('../core/types.js').NetworkAccess, cmds: string, timeout?: number) => Promise<string>} ctx.smb
 * @param {(a: import('../core/types.js').NetworkAccess, sub?: string[]) => Promise<import('./network-target.js').NetworkEntry[] | null>} ctx.list
 * @param {(a: import('../core/types.js').NetworkAccess, sub: string[]) => string} ctx.cdTo "cd …; " for the subfolder
 * @returns {{ writeBatches: (a: import('../core/types.js').NetworkAccess, sub: string[], items: import('./network-target.js').NewFile[])
 *   => Promise<import('./network-target.js').FileResult[]> }}
 */
export function createSmbPackages({ DATA_DIR, smb, list, cdTo }) {
  /**
   * Write all files in packages; one result per file in the order of items.
   * @param {import('../core/types.js').NetworkAccess} a
   * @param {string[]} sub
   * @param {import('./network-target.js').NewFile[]} items
   * @returns {Promise<import('./network-target.js').FileResult[]>}
   */
  async function writeBatches(a, sub, items) {
    const out = [];
    for (const chunk of batches(a, sub, items)) out.push(...(await withTemps(chunk, (staged) => putBatchSmb(a, sub, staged))));
    return out;
  }
  /**
   * Split files into packages – by count and by estimated length of the command line (put + rename per file).
   * @param {import('../core/types.js').NetworkAccess} a
   * @param {string[]} sub
   * @param {import('./network-target.js').NewFile[]} items
   * @returns {import('./network-target.js').NewFile[][]}
   */
  function batches(a, sub, items) {
    const out = [], base = cdTo(a, sub).length;
    let cur = [], len = base;
    for (const it of items) {
      // put "<data folder>/.net-….tmp" ".<name>.<id>.part"; or rename ".<name>.<id>.part" "<name>";
      const cost = DATA_DIR.length + 2 * it.name.length + BATCH_ITEM_OVERHEAD;
      if (cur.length && (cur.length >= BATCH_FILES || len + cost > BATCH_CMD_MAX_CHARS)) { out.push(cur); cur = []; len = base; }
      cur.push(it); len += cost;
    }
    if (cur.length) out.push(cur);
    return out;
  }
  /**
   * Provide the contents of a package as temporary files in the container (each file with its own temporary name for the target)
   * and delete them afterwards.
   * @template T
   * @param {import('./network-target.js').NewFile[]} items
   * @param {(staged: import('./network-target.js').PackageFile[]) => Promise<T>} fn
   * @returns {Promise<T>}
   */
  async function withTemps(items, fn) {
    const staged = items.map((it) => ({ name: it.name, part: partName(it.name),
      tmp: path.join(DATA_DIR, `.net-${crypto.randomBytes(TEMP_ID_BYTES).toString('hex')}.tmp`) }));
    try {
      items.forEach((it, i) => fs.writeFileSync(staged[i].tmp, it.content));
      return await fn(staged);
    } finally { for (const s of staged) fs.rmSync(s.tmp, { force: true }); }
  }
  /**
   * One package to the share – just as careful as writing a single file, only bundled:
   * 1. upload everything under temporary names and list right afterwards (same call),
   * 2. rename only those whose temporary file arrived and whose final name does not exist yet, list again,
   * 3. delete remaining temporary files (only if any are left).
   * If the upload fails, the whole package counts as not stored (it is retried on the next run).
   * @param {import('../core/types.js').NetworkAccess} a
   * @param {string[]} sub
   * @param {import('./network-target.js').PackageFile[]} staged
   * @returns {Promise<import('./network-target.js').FileResult[]>}
   */
  async function putBatchSmb(a, sub, staged) {
    const up = await runAndList(a, sub, staged.map((s) => `put ${quote(s.tmp)} ${quote(s.part)}`));
    if (up.error) { await dropParts(a, sub, staged, up.names); return staged.map((s) => ({ name: s.name, error: up.error })); }
    const result = new Map(staged.map((s) => [s.name, beforeRename(s, /** @type {Set<string>} */ (up.names))]));
    const todo = staged.filter((s) => result.get(s.name) === null);
    const done = todo.length ? await runAndList(a, sub, todo.map((s) => `rename ${quote(s.part)} ${quote(s.name)}`)) : up;
    for (const s of todo) result.set(s.name, afterRename(s, done));
    await dropParts(a, sub, staged, done.names);
    return staged.map((s) => ({ name: s.name, error: result.get(s.name) || null }));
  }
  /**
   * Run commands and list the folder in the same call; if the call fails, list separately to
   * see what worked anyway.
   * @param {import('../core/types.js').NetworkAccess} a
   * @param {string[]} sub
   * @param {string[]} cmds
   * @returns {Promise<import('./network-target.js').NamedListing>}
   */
  async function runAndList(a, sub, cmds) {
    try {
      const out = await smb(a, `${cdTo(a, sub)}${[...cmds, 'ls'].join('; ')}`);
      return { names: new Set(parseLs(out).map((e) => e.name)), error: null };
    } catch (e) {
      const entries = await list(a, sub).catch(() => null); // listing fails too: names is null, e is what gets reported
      return { names: entries ? new Set(entries.map((x) => x.name)) : null, error: e };
    }
  }
  /**
   * Is the file ready for renaming?
   * @param {import('./network-target.js').PackageFile} s
   * @param {Set<string>} names after the upload
   * @returns {Error|null} null = rename
   */
  function beforeRename(s, names) {
    if (!names.has(s.part)) return new Error('nicht hochgeladen, kommt beim nächsten Lauf wieder dran');
    return names.has(s.name) ? existsError(s.name) : null; // meanwhile created elsewhere – never overwrite
  }
  /**
   * Did the rename succeed?
   * @param {import('./network-target.js').PackageFile} s
   * @param {import('./network-target.js').NamedListing} done after the rename
   * @returns {Error|null} null = stored
   */
  function afterRename(s, done) {
    if (!done.names) return done.error || new Error('Ergebnis nicht prüfbar');
    if (done.names.has(s.name) && !done.names.has(s.part)) return null;
    // temporary file still there: the final name appeared in between (collision) or the rename failed
    // (do not append the call's error text: without NT_STATUS it is the whole command line with all file names)
    const why = done.error && done.error.code ? ` (${done.error.message})` : '';
    return done.names.has(s.name) ? existsError(s.name) : new Error(`nicht umbenannt${why}, kommt beim nächsten Lauf wieder dran`);
  }
  /**
   * Delete leftover temporary files of a package in one call.
   * @param {import('../core/types.js').NetworkAccess} a
   * @param {string[]} sub
   * @param {import('./network-target.js').PackageFile[]} staged
   * @param {Set<string>|null} names last listing (null = unknown → try all)
   * @returns {Promise<void>}
   */
  async function dropParts(a, sub, staged, names) {
    const left = staged.filter((s) => !names || names.has(s.part));
    if (!left.length) return;
    // only log errors here: a leftover .part file does no harm (the next run uses new names)
    await smb(a, `${cdTo(a, sub)}${left.map((s) => `del ${quote(s.part)}`).join('; ')}`, SMB_SHORT_TIMEOUT_MS)
      .catch((e) => console.error('Zwischendateien nicht gelöscht:', errorText(e)));
  }
  return { writeBatches };
}
