// Shared helpers for targets outside the container: a Windows/NAS share (SMB via smbclient) or a folder
// (e.g. mounted via Proxmox). Used by the NAS copy of the data backup (lib/backup/offsite.js) and by the receipt archive
// (lib/billing/receipt-archive.js) – both should behave the same (same error texts, same validation of inputs).
// This also covers lib/backup/network-target-smb.js (calling smbclient, credentials never on the command line) and
// lib/backup/network-target-package.js (many files bundled onto one share).
import fs from 'node:fs';
import path from 'node:path';
import { closeStream } from '../core/write-failure.js';
import crypto from 'node:crypto';
import { createSmbClient, parseUnc, partName, asideName, existsError, quote, parseLs, NOT_FOUND, UNSAFE_PATH_RE, SMB_SHORT_TIMEOUT_MS,
  SMB_LONG_TIMEOUT_MS } from './network-target-smb.js';
import { createSmbPackages, BATCH_FILES } from './network-target-package.js';
import { shareLogin } from './windows-share.js';
import { writeProtectError } from '../http/http-error.js';
import { writeCause } from '../core/write-failure.js';
import { brokenAddress } from '../util/util.js';

const WORDS = JSON.parse(fs.readFileSync(new URL('./legacy/words.json', import.meta.url), 'utf8'));
export { parseUnc, BATCH_FILES };

// Uploading a file: base time plus 1 s per MB (assumes at least ~1 MB/s) – a fixed limit would be too tight for a
// large nightly package and needlessly long for a small file
const PUT_BASE_MS = 60000;
const PUT_MS_PER_MB = 1000;
// only remove leftover credential/temporary files from this age on – a running call (at most
// SMB_TIMEOUT_MS) still needs its file
const STALE_FILE_MS = 10 * 60 * 1000;
// (also the temporary files of versions before the English names, so their leftovers are removed)
const STALE_FILE_RE = new RegExp(`^\\.smb-auth-[0-9a-f]+$|^\\.(?:net|${WORDS.tempPrefixBefore})-[0-9a-f]+\\.tmp$`);
// length of the random part (bytes) in the name of a temporary file in the container or of the test file on the target
const TEMP_ID_BYTES = 6;
const PROBE_ID_BYTES = 3;

/**
 * @typedef {object} NetworkEntry entry in a target folder
 * @property {string} name
 * @property {boolean} dir folder
 * @property {number} size size in bytes (folder: 0)
 */
/** @typedef {import('./network-target-smb.js').UncPath} UncPath */

/**
 * Go through smbclient? On Windows, Node can write to shares (\\nas\…) directly – treat them like a folder there,
 * unless a smbclient is explicitly configured (tests with a stand-in).
 * @param {string} target
 * @returns {boolean}
 */
export function usesSmb(target) {
  return !!parseUnc(target) && (process.platform !== 'win32' || !!process.env.SMBCLIENT);
}

/**
 * Kind of target.
 * @param {string} target
 * @returns {'smb'|'dir'|null} null = neither a share nor an absolute folder
 */
export function targetKind(target) {
  if (usesSmb(target)) return 'smb';
  return path.isAbsolute(String(target || '').trim()) ? 'dir' : null;
}

/**
 * Validate target, user and domain from a form (missing fields: previous value).
 * @param {import('../core/types.js').JsonBody} body
 * @param {{ target: string, user: string, domain: string }} current previous values
 * @param {import('../core/types.js').HttpErrorClass} HttpError
 * @returns {{ target: string, user: string, domain: string }}
 */
export function checkAccessInput(body, current, HttpError) {
  const target = String(body.target ?? current.target).trim();
  if (UNSAFE_PATH_RE.test(target)) throw new HttpError(400, 'Ziel: die Zeichen ; und " sowie Zeilenumbrüche sind nicht erlaubt');
  if (target && !targetKind(target)) throw new HttpError(400, 'Ziel: Freigabe wie \\\\nas\\backup\\layerholm oder Ordner wie /mnt/backup');
  if (brokenAddress(target, current.target)) throw new HttpError(400, 'Ziel: Adresse ungültig (Beispiel: \\\\192.168.1.50\\backup)');
  const user = String(body.user ?? current.user).trim();
  if (user && !/^[\w.@\\ -]{1,64}$/.test(user)) throw new HttpError(400, 'Benutzername ungültig');
  const domain = String(body.domain ?? current.domain).trim();
  if (domain && !/^[\w.-]{1,64}$/.test(domain)) throw new HttpError(400, 'Domäne/Arbeitsgruppe ungültig');
  return { target, user, domain };
}

/**
 * Target in readable form for messages (the "\\nas\backup\folder" share path or the folder).
 * @param {string} target
 * @param {string[]} [sub] subfolders
 * @returns {string}
 */
export function targetLabel(target, sub = []) {
  const u = parseUnc(target);
  if (!u) return path.join(target, ...sub);
  return `\\\\${[u.server, u.share, ...u.dir, ...sub].join('\\')}`;
}

/**
 * Delete leftover credential files (plaintext password!) and temporary files from a crash.
 * @param {string} dataDir data folder
 * @param {number} [now]
 * @returns {number} deleted files
 */
export function cleanStaleFiles(dataDir, now = Date.now()) {
  let names = [];
  try { names = fs.readdirSync(dataDir).filter((x) => STALE_FILE_RE.test(x)); } catch { return 0; /* data folder does not exist yet */ }
  /**
   * Is the temporary file old enough to delete?
   * @param {string} file
   * @returns {boolean} old enough to delete
   */
  const stale = (file) => { try { return now - fs.statSync(file).mtimeMs >= STALE_FILE_MS; } catch { return false; /* already gone */ } };
  const old = names.map((name) => path.join(dataDir, name)).filter(stale);
  for (const file of old) fs.rmSync(file, { force: true });
  return old.length;
}

/** how often (ms) fetching from the NAS checks the size of the target file */
const FETCH_CHECK_MS = 1000;
/** Size of a file, 0 if it does not exist (yet). @param {string} file @returns {number} */
function size(file) {
  try { return fs.statSync(file).size; } catch { return 0; } // smbclient has not created it yet
}
/**
 * Error: the target delivers more than it announced – a spoofed target could otherwise fill the disk (audit run 9, A9b-06).
 * @param {string} name
 * @returns {Error}
 */
const tooLarge = (name) => Object.assign(new Error(`${name} ist größer als vom Ziel gemeldet, Holen abgebrochen`), { code: 'EFBIG' });

/**
 * Basic access to a target: create and list folders, upload, read, fetch and delete files.
 * createNetworkAccess builds safe writing on top of this (temporary name, then rename).
 * @param {{ DATA_DIR: string, smb: SmbCall }} deps data folder (temporary files) and smbclient call
 * @returns Functions for folders and files plus the path helpers cdTo and localDir
 */
function createNetworkAccess({ DATA_DIR, smb }) {
  /**
   * Returns the folder path below the share.
   * @param {import('../core/types.js').NetworkAccess} a
   * @param {string[]} sub
   * @returns {string[]} folder path below the share
   */
  const remoteDir = (a, sub) => [.../** @type {UncPath} */ (parseUnc(a.target)).dir, ...sub];
  /**
   * Returns "cd …; " or empty.
   * @param {import('../core/types.js').NetworkAccess} a
   * @param {string[]} sub
   * @returns {string} "cd …; " or empty
   */
  const cdTo = (a, sub) => { const d = remoteDir(a, sub); return d.length ? `cd ${quote(d.join('/'))}; ` : ''; };
  /**
   * Returns the folder on disk; on Windows, signs in to the share first (stored credentials, audit run 8 BT8-04).
   * @param {import('../core/types.js').NetworkAccess} a
   * @param {string[]} sub
   * @returns {string} folder on disk
   */
  const localDir = (a, sub) => { shareLogin(a); return path.join(a.target, ...sub); };

  /**
   * Create the folder chain (level by level; existing ones are fine).
   * @param {import('../core/types.js').NetworkAccess} a
   * @param {string[]} [sub] subfolder below the target
   * @returns {Promise<void>}
   */
  async function ensureDir(a, sub = []) {
    if (!usesSmb(a.target)) { targetFolderExists(localDir(a, [])); await fs.promises.mkdir(localDir(a, sub), { recursive: true }); return; }
    const d = remoteDir(a, sub);
    for (let i = 1; i <= d.length; i++) await smb(a, `mkdir ${quote(d.slice(0, i).join('/'))}`, SMB_SHORT_TIMEOUT_MS);
  }
  /**
   * Contents of a target folder.
   * @param {import('../core/types.js').NetworkAccess} a
   * @param {string[]} [sub]
   * @returns {Promise<NetworkEntry[] | null>} null = the folder does not exist
   */
  async function list(a, sub = []) {
    if (!usesSmb(a.target)) return listLocal(localDir(a, sub));
    try { return parseLs(await smb(a, `${cdTo(a, sub)}ls`, SMB_SHORT_TIMEOUT_MS)); } catch (e) {
      if (NOT_FOUND.includes(e.code)) return null;
      throw e;
    }
  }
  /**
   * Contents of a folder (mounted network drive) – asynchronous, a slow drive does not block the server.
   * @param {string} d
   * @returns {Promise<NetworkEntry[] | null>} null = the folder does not exist
   */
  async function listLocal(d) {
    let entries;
    try { entries = await fs.promises.readdir(d, { withFileTypes: true }); } catch (e) {
      if (e.code === 'ENOENT' || e.code === 'ENOTDIR') return null; // missing folder = "does not exist"
      throw e;
    }
    const listed = await Promise.all(entries.map((/** @type {fs.Dirent} */ e) => listEntry(d, e)));
    return /** @type {NetworkEntry[]} */ (listed.filter((x) => x !== null));
  }
  /**
   * Time limit for uploading a file, based on its size.
   * @param {string} file file in the container
   * @returns {number} ms
   */
  const putTimeout = (file) => {
    let size = 0;
    try { size = fs.statSync(file).size; } catch { /* file missing – smbclient reports the error itself */ }
    return PUT_BASE_MS + Math.ceil(size / (1024 * 1024)) * PUT_MS_PER_MB;
  };
  /**
   * Upload an existing file from the container directly under name (meant for temporary names only; use put() for final names).
   * @param {import('../core/types.js').NetworkAccess} a
   * @param {string[]} sub
   * @param {string} file file in the container
   * @param {string} name name on the target
   * @returns {Promise<void>}
   */
  async function putLocal(a, sub, file, name) {
    await smb(a, `${cdTo(a, sub)}put ${quote(file)} ${quote(name)}`, putTimeout(file));
  }
  /**
   * Provide content in a temporary file in the container and delete it afterwards.
   * @template T
   * @param {Buffer|null} content null = create an empty file (for downloading)
   * @param {(tmp: string) => Promise<T>} fn
   * @returns {Promise<T>}
   */
  async function withTemp(content, fn) {
    const tmp = path.join(DATA_DIR, `.net-${crypto.randomBytes(TEMP_ID_BYTES).toString('hex')}.tmp`);
    fs.writeFileSync(tmp, content || '');
    try { return await fn(tmp); } finally { fs.rmSync(tmp, { force: true }); }
  }
  /** Read a file from the target. @param {import('../core/types.js').NetworkAccess} a @param {string[]} sub @param {string} name @returns {Promise<Buffer>} */
  async function read(a, sub, name) {
    if (!usesSmb(a.target)) return fs.promises.readFile(path.join(localDir(a, sub), name));
    return withTemp(null, async (tmp) => { await smb(a, `${cdTo(a, sub)}get ${quote(name)} ${quote(tmp)}`); return fs.readFileSync(tmp); });
  }
  /**
   * Fetch a file from the target directly into a file in the container (large backups – never entirely in memory).
   * @param {import('../core/types.js').NetworkAccess} a
   * @param {string[]} sub
   * @param {string} name
   * @param {string} file target file in the container
   * @param {number} [maxBytes] at most this large (the size reported by the target): larger → abort, remove file (A9b-06)
   * @returns {Promise<void>}
   */
  async function fetchFile(a, sub, name, file, maxBytes = Infinity) {
    if (!usesSmb(a.target)) {
      const source = path.join(localDir(a, sub), name);
      if (fs.statSync(source).size > maxBytes) throw tooLarge(name);
      await fs.promises.copyFile(source, file);
      return;
    }
    const abort = new AbortController();
    const watchdog = setInterval(() => { if (size(file) > maxBytes) abort.abort(); }, FETCH_CHECK_MS);
    try {
      await smb(a, `${cdTo(a, sub)}get ${quote(name)} ${quote(file)}`, SMB_LONG_TIMEOUT_MS, abort.signal);
    } catch (e) {
      if (abort.signal.aborted) throw tooLarge(name);
      throw e;
    } finally { clearInterval(watchdog); }
    if (size(file) > maxBytes) throw tooLarge(name);
  }
  /** Delete a file on the target. @param {import('../core/types.js').NetworkAccess} a @param {string[]} sub @param {string} name @returns {Promise<void>} */
  async function remove(a, sub, name) {
    if (!usesSmb(a.target)) { await fs.promises.unlink(path.join(localDir(a, sub), name)); return; }
    await smb(a, `${cdTo(a, sub)}del ${quote(name)}`, SMB_SHORT_TIMEOUT_MS);
  }
  /**
   * Delete an empty folder on the target (not empty → error, nothing removed).
   * @param {import('../core/types.js').NetworkAccess} a
   * @param {string[]} sub parent folder
   * @param {string} name
   * @returns {Promise<void>}
   */
  async function removeDir(a, sub, name) {
    if (!usesSmb(a.target)) { await fs.promises.rmdir(path.join(localDir(a, sub), name)); return; }
    await smb(a, `${cdTo(a, sub)}rmdir ${quote(name)}`, SMB_SHORT_TIMEOUT_MS);
  }
  return { cdTo, localDir, ensureDir, list, putLocal, withTemp, read, fetchFile, remove, removeDir };
}

/**
 * Write to a file and wait until everything is on disk.
 * @param {string} file
 * @param {(out: import('node:stream').Writable) => Promise<void>} produce
 * @returns {Promise<void>}
 */
async function fileFromStream(file, produce) {
  const ws = fs.createWriteStream(file, { flags: 'wx' });
  /** @type {Error|null} */ let failed = null;
  ws.once('error', (e) => { failed = e; });
  const finished = new Promise((resolve, reject) => { ws.once('finish', () => resolve(null)); ws.once('error', reject); });
  finished.catch(() => {}); // the error is kept in `failed`
  // the error of the file names the cause, that of the writer only "target closed"
  try { await produce(ws); } catch (e) { await closeStream(ws); throw failed ?? e; }
  ws.end();
  await finished;
}
/**
 * bk3-C: every EROFS error (the service's write protection) becomes a hint about ReadWritePaths, without the path – also in the individual results of writeNewMany.
 * @param {NetworkTargetApi} api
 * @returns {NetworkTargetApi}
 */
function writeProtectWrapper(api) {
  /** A folder target fails with the system's English message ("ENOSPC: no space left …"): name the cause in German. */
  const targetError = (/** @type {any} */ e) => {
    const known = writeProtectError(e);
    if (known !== e || !['ENOSPC', 'EDQUOT', 'EACCES', 'EPERM', 'EIO'].includes(e?.code)) return known;
    return Object.assign(new Error(`Ziel nicht beschreibbar: ${writeCause(e)}`), { code: e.code, german: true });
  };
  return /** @type {NetworkTargetApi} */ (Object.fromEntries(Object.entries(api).map(([name, f]) => [name, async (/** @type {any[]} */ ...args) => {
    try {
      const erg = await /** @type {(...a: any[]) => any} */ (f)(...args);
      return name === 'writeNewMany' && Array.isArray(erg) ? erg.map((r) => ({ ...r, error: r.error ? targetError(r.error) : null })) : erg;
    } catch (e) { throw targetError(e); }
  }])));
}

/**
 * Write a file of a folder target; a half written one (disk full) is removed again.
 * @param {string} file
 * @param {string|Buffer} content
 * @returns {void}
 */
function writeWhole(file, content) {
  try { fs.writeFileSync(file, content); } catch (e) { fs.rmSync(file, { force: true }); throw e; }
}

/**
 * Upload a new file and put it in the place of the old one on a share. The old one is set aside first, not deleted: if the rename fails
 * (share gone, connection broken) it goes back. If it cannot be deleted at the end, the replacement counts as failed: the old content may be
 * exactly what had to disappear (deleted customer), so the caller has to come back for it.
 * @param {[() => Promise<unknown>, (from: string, to: string) => Promise<unknown>, () => Promise<unknown>,
 *   (file: string) => Promise<unknown>]} share upload stores the new file as part, move renames, publish gives it its final name, drop deletes
 * @param {string} part temporary name of the new file
 * @param {string} name final name
 * @returns {Promise<void>}
 */
async function swapIn([upload, move, publish, drop], part, name) {
  try { await upload(); } catch (e) {
    await drop(part).catch(() => { /* was never there */ });
    throw e;
  }
  const aside = asideName(name);
  let kept = true;
  try { await move(name, aside); } catch (e) {
    if (!NOT_FOUND.includes(/** @type {any} */ (e).code)) throw e;
    kept = false; // nothing there to replace
  }
  try { await publish(); } catch (e) {
    if (kept) await move(aside, name).catch(() => { /* still there under the other name */ });
    await drop(part).catch(() => { /* share gone: the caller removes it on the next attempt */ });
    throw e;
  }
  if (kept) await drop(aside);
}

/**
 * Access to shares and folders.
 * @param {{ DATA_DIR: string }} deps data folder (for the short-lived credentials file and temporary files)
 * @returns {NetworkTargetApi}
 */
export function createNetworkTarget({ DATA_DIR }) {
  const { smb, smbFromStdin } = createSmbClient({ DATA_DIR });
  // after a crash in the middle of a call, the credentials file with the plaintext password would otherwise stay behind
  cleanStaleFiles(DATA_DIR);

  const { cdTo, localDir, ensureDir, list, putLocal, withTemp, read, fetchFile, remove, removeDir } = createNetworkAccess({ DATA_DIR, smb });
  const packages = createSmbPackages({ DATA_DIR, smb, list, cdTo });

  /**
   * Copy a file from the container to the target, replacing an own file of the same name (NAS copy of the
   * nightly backup). First under a temporary name (.part), then rename: an abort never leaves a
   * half-written file under the final name. Folder: copy asynchronously so the server keeps responding meanwhile.
   * @param {import('../core/types.js').NetworkAccess} a
   * @param {string[]} sub
   * @param {string} file file in the container
   * @param {string} name Endname
   * @returns {Promise<void>}
   */
  async function put(a, sub, file, name) {
    const part = partName(name);
    try {
      if (!usesSmb(a.target)) { targetFolderExists(localDir(a, [])); await copyToLocalDir(localDir(a, sub), file, part, name); return; }
      await putLocal(a, sub, file, part);
      if (((await list(a, sub)) || []).some((e) => e.name === name)) await remove(a, sub, name); // own old version
      await smb(a, `${cdTo(a, sub)}rename ${quote(part)} ${quote(name)}`, SMB_SHORT_TIMEOUT_MS);
    } catch (e) {
      await remove(a, sub, part).catch(() => { /* was never there or is already gone */ });
      throw e;
    }
  }
  /**
   * Copy into a folder: temporary file, then rename in one step (replaces an old version).
   * @param {string} dir target folder
   * @param {string} file source
   * @param {string} part temporary name
   * @param {string} name Endname
   * @returns {Promise<void>}
   */
  async function copyToLocalDir(dir, file, part, name) {
    await fs.promises.mkdir(dir, { recursive: true });
    await fs.promises.copyFile(file, path.join(dir, part));
    await fs.promises.rename(path.join(dir, part), path.join(dir, name));
  }
  /**
   * Write a new file – never overwrite an existing one (folder: "wx"; share: the caller listed beforehand).
   * @param {import('../core/types.js').NetworkAccess} a
   * @param {string[]} sub
   * @param {string} name
   * @param {Buffer} content
   * @returns {Promise<void>}
   */
  async function writeNew(a, sub, name, content) {
    if (usesSmb(a.target)) return withTemp(content, (tmp) => putNewSmb(a, sub, tmp, name));
    const file = path.join(localDir(a, sub), name);
    try { fs.writeFileSync(file, content, { flag: 'wx' }); } catch (e) {
      // remove a half-written own file; one that already exists (EEXIST) is left untouched
      if (e.code !== 'EEXIST') fs.rmSync(file, { force: true });
      throw e;
    }
  }
  /**
   * Upload to the share first under a temporary name, then rename: an aborted upload therefore leaves
   * no broken file under the final name. Before renaming, check again whether the final name exists by now
   * (never overwrite); on any error delete the temporary file again.
   * @param {import('../core/types.js').NetworkAccess} a
   * @param {string[]} sub
   * @param {string} file file in the container
   * @param {string} name Endname
   * @returns {Promise<void>}
   */
  async function putNewSmb(a, sub, file, name) {
    const part = partName(name);
    try {
      await putLocal(a, sub, file, part);
      if (((await list(a, sub)) || []).some((e) => e.name === name)) throw existsError(name);
      // smbclient reports the collision on rename only in its output (smbError lets it pass because of mkdir)
      const out = await smb(a, `${cdTo(a, sub)}rename ${quote(part)} ${quote(name)}`, SMB_SHORT_TIMEOUT_MS);
      if (/NT_STATUS_OBJECT_NAME_COLLISION/.test(out)) throw existsError(name);
    } catch (e) {
      await remove(a, sub, part).catch(() => { /* was never there or is already gone */ });
      throw e;
    }
  }
  /**
   * Write several new files – never overwrite an existing one. Share: in packages of a few
   * smbclient calls instead of three per file (lib/backup/network-target-package.js); folder: one by one (fast locally anyway).
   * @param {import('../core/types.js').NetworkAccess} a
   * @param {string[]} sub target folder (must exist)
   * @param {NewFile[]} items
   * @returns {Promise<FileResult[]>} in the order of items; error.code 'EEXIST' = the name already existed
   */
  async function writeNewMany(a, sub, items) {
    if (usesSmb(a.target)) return packages.writeBatches(a, sub, items);
    const out = [];
    for (const it of items) out.push(await writeNew(a, sub, it.name, it.content).then(() => ({ name: it.name, error: null }), (e) => ({ name: it.name, error: e })));
    return out;
  }
  /**
   * Replace an own file with new content – only for files we wrote ourselves (customer data state
   * after anonymizing). First store the new content completely, then swap.
   * @param {import('../core/types.js').NetworkAccess} a
   * @param {string[]} sub
   * @param {string} name
   * @param {Buffer} content
   * @returns {Promise<void>}
   */
  async function replace(a, sub, name, content) {
    const part = partName(name);
    if (!usesSmb(a.target)) {
      writeWhole(path.join(localDir(a, sub), part), content);
      fs.renameSync(path.join(localDir(a, sub), part), path.join(localDir(a, sub), name)); // replaces in one step
      return;
    }
    await swapIn([() => withTemp(content, (tmp) => putLocal(a, sub, tmp, part)),
      (/** @type {string} */ from, /** @type {string} */ to) => smb(a, `${cdTo(a, sub)}rename ${quote(from)} ${quote(to)}`, SMB_SHORT_TIMEOUT_MS),
      () => renameNew(a, sub, part, name), (/** @type {string} */ file) => remove(a, sub, file)], part, name);
  }
  /**
   * Store a large file without a temporary file in the container: produce writes into the stream (share: smbclient reads
   * via "put -" from standard input). First under a temporary name, then rename – an abort never leaves
   * a half-written file under the final name; the temporary name is deleted on errors.
   * @param {import('../core/types.js').NetworkAccess} a
   * @param {string[]} sub
   * @param {string} name final name (must not exist yet)
   * @param {(out: import('node:stream').Writable) => Promise<void>} produce
   * @returns {Promise<void>}
   */
  async function putStream(a, sub, name, produce) {
    const part = partName(name);
    try {
      if (usesSmb(a.target)) await smbFromStdin(a, `${cdTo(a, sub)}put - ${quote(part)}`, produce);
      else await fileFromStream(path.join(localDir(a, sub), part), produce);
      await renameNew(a, sub, part, name);
    } catch (e) {
      await remove(a, sub, part).catch(() => { /* was never there or is already gone */ });
      throw e;
    }
  }
  /**
   * Rename the temporary file to the final name – but never over an existing file (e.g. two full backups
   * in the same minute): then error, and the caller removes the temporary file.
   * @param {import('../core/types.js').NetworkAccess} a
   * @param {string[]} sub
   * @param {string} part temporary name
   * @param {string} name Endname
   * @returns {Promise<void>}
   */
  async function renameNew(a, sub, part, name) {
    if (usesSmb(a.target)) {
      // smbclient reports the collision only in its output (smbError lets it pass because of mkdir)
      const out = await smb(a, `${cdTo(a, sub)}rename ${quote(part)} ${quote(name)}`, SMB_SHORT_TIMEOUT_MS);
      if (/NT_STATUS_OBJECT_NAME_COLLISION/.test(out)) throw existsError(name);
      return;
    }
    if (fs.existsSync(path.join(localDir(a, sub), name))) throw existsError(name);
    fs.renameSync(path.join(localDir(a, sub), part), path.join(localDir(a, sub), name));
  }
  /**
   * Write test: create a folder, write a small test file and delete it again.
   * @param {import('../core/types.js').NetworkAccess} a
   * @param {string[]} [sub]
   * @returns {Promise<void>}
   */
  async function probe(a, sub = []) {
    const name = `layerholm-test-${crypto.randomBytes(PROBE_ID_BYTES).toString('hex')}.txt`;
    await ensureDir(a, sub);
    await writeNew(a, sub, name, Buffer.from(`Layerholm: Testdatei ${new Date().toISOString()}\n`));
    await remove(a, sub, name);
  }
  return writeProtectWrapper({ ensureDir, list, putLocal, put, writeNew, writeNewMany, replace, read, fetchFile, putStream, remove, removeDir, probe });
}
/**
 * Call smbclient with commands (createSmbClient … smb)
 * @typedef {(a: import('../core/types.js').NetworkAccess, cmds: string, timeout?: number, signal?: AbortSignal) => Promise<string>} SmbCall
 */
/**
 * @typedef {{ name: string, content: Buffer }} NewFile
 * @typedef {{ name: string, error: (Error & { code?: string }) | null }} FileResult
 * @typedef {{ name: string, part: string, tmp: string }} PackageFile final name, temporary name on the target, file in the container
 * @typedef {{ names: Set<string> | null, error: (Error & { code?: string }) | null }} NamedListing names null = not readable
 */
/**
 * @typedef {object} NetworkTargetApi
 * @property {(a: import('../core/types.js').NetworkAccess, sub?: string[]) => Promise<void>} ensureDir
 * @property {(a: import('../core/types.js').NetworkAccess, sub?: string[]) => Promise<NetworkEntry[] | null>} list
 * @property {(a: import('../core/types.js').NetworkAccess, sub: string[], file: string, name: string) => Promise<void>} putLocal
 * @property {(a: import('../core/types.js').NetworkAccess, sub: string[], file: string, name: string) => Promise<void>} put
 * @property {(a: import('../core/types.js').NetworkAccess, sub: string[], name: string, content: Buffer) => Promise<void>} writeNew
 * @property {(a: import('../core/types.js').NetworkAccess, sub: string[], items: NewFile[]) => Promise<FileResult[]>} writeNewMany
 * @property {(a: import('../core/types.js').NetworkAccess, sub: string[], name: string, content: Buffer) => Promise<void>} replace
 * @property {(a: import('../core/types.js').NetworkAccess, sub: string[], name: string) => Promise<Buffer>} read
 * @property {(a: import('../core/types.js').NetworkAccess, sub: string[], name: string, file: string, maxBytes?: number) => Promise<void>} fetchFile
 * @property {(a: import('../core/types.js').NetworkAccess, sub: string[], name: string,
 *   produce: (out: import('node:stream').Writable) => Promise<void>) => Promise<void>} putStream
 * @property {(a: import('../core/types.js').NetworkAccess, sub: string[], name: string) => Promise<void>} remove
 * @property {(a: import('../core/types.js').NetworkAccess, sub: string[], name: string) => Promise<void>} removeDir
 * @property {(a: import('../core/types.js').NetworkAccess, sub?: string[]) => Promise<void>} probe
 */
/**
 * Local target folder (mounted NAS, network drive on Windows) must already exist – only subfolders inside it are created.
 * Otherwise the "copy off-site" would silently end up on the own disk if the NAS is missing (audit run 8, BT8-03).
 * @param {string} target
 * @returns {void} throws if the folder does not exist
 */
export function targetFolderExists(target) {
  let st = null;
  try { st = fs.statSync(target); } catch { /* missing – see below */ }
  if (st && st.isDirectory()) return;
  // Windows share without credentials: the service (LocalService) signs in anonymously and then cannot see the share at all –
  // "not mounted" would be the wrong lead (Windows test machine, 02.12.)
  const share = /^\\\\[^\\]+\\[^\\]+/.test(target) ? ' Bei einer Freigabe Benutzer und Passwort eintragen, sonst meldet sich Windows anonym an.' : '';
  throw new Error(`Zielordner „${target}“ nicht gefunden. Ist das NAS oder Netzlaufwerk eingehängt? Layerholm legt den Ordner nicht selbst an.${share}`);
}
/** A folder as the system knows it, links resolved; of a path that does not exist yet, the existing part. @param {string} folder @returns {string} */
function realFolder(folder) {
  let at = path.resolve(folder);
  while (!fs.existsSync(at) && path.dirname(at) !== at) at = path.dirname(at);
  return fs.existsSync(at) ? fs.realpathSync.native(at) : at;
}
/** Device and file number of a folder, null if there is none. @param {string} folder @returns {string|null} */
function folderId(folder) {
  // existsSync first: a share that cannot be reached makes statSync throw
  const found = fs.existsSync(folder) ? fs.statSync(folder, { bigint: true }) : null;
  return found ? `${found.dev}:${found.ino}` : null;
}
/**
 * Is a local target the folder itself or inside it, whatever the spelling or link? Compared by the folders of the disk, not by text.
 * @param {string} target
 * @param {string} folder
 * @returns {boolean}
 */
export function isWithin(target, folder) {
  const own = folderId(folder);
  if (!own) return false;
  let at = realFolder(target);
  while (folderId(at) !== own && path.dirname(at) !== at) at = path.dirname(at);
  return folderId(at) === own;
}

/**
 * Is a local target folder on the same disk as the data (then the copy would be lost along with it on a disk failure)?
 * @param {string} target
 * @param {string} dataDir
 * @returns {boolean}
 */
export function sameDisk(target, dataDir) {
  try { return fs.statSync(target).dev === fs.statSync(dataDir).dev; } catch { return false; }
}

/**
 * Entry of a folder with size (folders count 0). A file that vanishes between listing and querying (a running backup renames its
 * .tmp file, a restore removes its temporary file) or a dead link is missing from the list instead of failing it with an error
 * (Linux run of the setup-code test, tests/unit/network-targets.test.mjs).
 * @param {string} dir folder
 * @param {fs.Dirent} e entry
 * @returns {Promise<NetworkEntry|null>} null = the entry is gone by now
 */
async function listEntry(dir, e) {
  if (e.isDirectory()) return { name: e.name, dir: true, size: 0 };
  try { return { name: e.name, dir: false, size: (await fs.promises.stat(path.join(dir, e.name))).size }; } catch (err) {
    if (/** @type {NodeJS.ErrnoException} */ (err).code === 'ENOENT') return null;
    throw err;
  }
}
