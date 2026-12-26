// Print archive: archived file for download (GET archive/download?id=<print ID>, round 11 G7).
// Only the database decides the file (print ID -> model -> archived file, the same as on the card); a path never comes from the request.
import fs from 'node:fs';
import path from 'node:path';
import { sendFileStream } from '../http/routes-helper.js';
import { attachmentHeader } from '../util/util.js';
import { oldHeaderNames } from '../core/legacy-values.js';

/**
 * What the archive download needs from the print archive part.
 * @typedef {object} ArchiveDownloadParts
 * @property {import('../core/core.js').Core['db']} db database
 * @property {(n: any) => string} designKey comparison name of a model
 * @property {() => { key: string }[]} archiveGroups groups of the prints (cached)
 * @property {(g: any) => { file: string | null }} withFile group including archived file
 * @property {string} ARCHIVE_DIR folder of the print archive
 * @property {(n: any) => string} safeName File name without path (throws on invalid input)
 * @property {(full: string) => boolean} slicedPath Is the file printable?
 * @property {import('../core/core.js').Core['HttpError']} HttpError
 */

/**
 * Archived file for a print in the database: the same file the model card offers.
 * @param {number} id print ID (archive ID)
 * @param {ArchiveDownloadParts} t parts from createPrintArchive
 * @returns {{ full: string, name: string, size: number, sliced: boolean }}
 */
export function archiveFile(id, t) {
  const row = id > 0 ? t.db.prepare('SELECT name, file_name FROM prints WHERE id = ?').get(id) : null;
  if (!row) throw new t.HttpError(404, 'Archiv-Eintrag nicht gefunden');
  const key = t.designKey(row.file_name || row.name) || `#${id}`;
  const g = t.archiveGroups().find((x) => x.key === key);
  const file = g ? t.withFile(g).file : null;
  const full = file ? path.join(t.ARCHIVE_DIR, t.safeName(file)) : '';
  const st = file ? fs.lstatSync(full, { throwIfNoEntry: false }) : null; // lstat: a link (symlink) in the archive does not count
  if (!st || !st.isFile()) throw new t.HttpError(404, 'Datei nicht im Archiv');
  return { full, name: path.basename(full), size: st.size, sliced: t.slicedPath(full) };
}

/**
 * GET archive/download?id=<print ID>: archived file for download. Header X-Printable 1/0 (0 = preview copy only, without motion commands);
 * the old header name is sent too (legacy/aliases-p6.tsv).
 * @param {import('node:http').ServerResponse} res
 * @param {URL} url
 * @param {ArchiveDownloadParts} t parts from createPrintArchive
 * @returns {true}
 */
export function serveArchiveDownload(res, url, t) {
  const raw = url.searchParams.get('id') || '';
  const f = archiveFile(/^\d{1,12}$/.test(raw) ? Number(raw) : 0, t);
  const printable = f.sliced ? '1' : '0';
  /** @type {Record<string, string|number>} */
  const headers = { 'Content-Type': 'application/octet-stream', 'Content-Length': f.size, 'Content-Disposition': attachmentHeader(f.name),
    'X-Content-Type-Options': 'nosniff', 'Cache-Control': 'no-store', 'X-Printable': printable };
  for (const old of oldHeaderNames('X-Printable')) headers[old] = printable;
  return sendFileStream(res, headers, f.full);
}
