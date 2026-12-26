// Files for the app (internal port, M4): GET /sync/files/<id> (stream bytes, checksum in the header), POST /sync/files/<id>/result (the app reports "checked" or
// "rejected", then the gateway deletes the bytes and keeps only state and reason) and the file list of a wish for GET /sync/wish.
// Entry point: createFileSync({ db, pathFrom, nowSec }). Everything from the app is checked strictly (known fields, lengths); an unknown file gives 404.
import fs from 'node:fs';
import { pipeline } from 'node:stream/promises';
import { fileIdForm, removeBytes } from './files.js';
import { HEADERS } from './http-helpers.js';
import { RequestError } from './sync.js';
import { cutText } from './cut-text.js';

const REASON_MAX = 200;
const RESULTS = ['checked', 'rejected'];
const RESULT_FIELDS = ['app_status', 'reason'];

/**
 * Check the app's result.
 * @param {unknown} b
 * @returns {{ status: string, reason: string|null }}
 * @throws {RequestError} 400
 */
function resultInput(b) {
  const o = /** @type {Record<string, unknown>} */ (b);
  if (!b || typeof b !== 'object' || Array.isArray(b) || Object.keys(o).some((k) => !RESULT_FIELDS.includes(k))) throw new RequestError(400, 'Ungültige Anfrage.');
  if (typeof o.app_status !== 'string' || !RESULTS.includes(o.app_status)) throw new RequestError(400, 'Feld app_status ungültig.');
  if (o.reason !== undefined && typeof o.reason !== 'string') throw new RequestError(400, 'Feld grund ungültig.');
  const reason = typeof o.reason === 'string' ? cutText(o.reason.normalize('NFC').replace(/[\p{Cc}\p{Cf}]+/gu, ' ').trim(), REASON_MAX) : '';
  return { status: o.app_status, reason: reason || null };
}

/**
 * Files for the app.
 * @param {{ db: import('node:sqlite').DatabaseSync, pathFrom: (id: string) => string, nowSec: () => number }} ctx
 * @returns {{ list: (ref: string) => object[], stream: (id: string, res: import('node:http').ServerResponse) => Promise<void>,
 *   result: (id: string, body: unknown) => { ok: boolean } }}
 */
export function createFileSync({ db, pathFrom, nowSec }) {
  /** Row of a file attached to a wish (the app does not know loose files). */
  const line = (/** @type {string} */ id) => {
    const z = fileIdForm(id) ? db.prepare('SELECT * FROM files WHERE id = ? AND wish_ref IS NOT NULL').get(id) : null;
    if (!z) throw new RequestError(404, 'Datei unbekannt.');
    return z;
  };
  return {
    /** Files of a wish: number, name, size, checksum and states (without paths). */
    list(ref) {
      return db.prepare('SELECT id, original_name, size, sha256, scan_status, app_status, app_reason FROM files WHERE wish_ref = ? ORDER BY created_at, id').all(ref)
        .map((z) => ({ id: z.id, name: z.original_name, size_bytes: Number(z.size), sha256: z.sha256,
          scan_status: z.scan_status, app_status: z.app_status, reason: z.app_reason }));
    },
    /** Send the file's bytes to the app; if they are already deleted (result reported), the answer is 404. */
    async stream(id, res) {
      const z = line(id);
      const path = pathFrom(String(z.id));
      if (!fs.existsSync(path)) throw new RequestError(404, 'Datei nicht mehr vorhanden.');
      res.writeHead(200, { ...HEADERS, 'Content-Type': 'application/octet-stream', 'Content-Length': Number(z.size), 'X-File-Sha256': String(z.sha256) });
      await pipeline(fs.createReadStream(path), res);
    },
    /** Record the app's check result and delete the bytes; the same result once more has no effect. */
    result(id, body) {
      const e = resultInput(body);
      const z = line(id);
      db.prepare('UPDATE files SET app_status = ?, app_reason = ?, collected_at = COALESCE(collected_at, ?) WHERE id = ?').run(e.status, e.reason, nowSec(), String(z.id));
      removeBytes(pathFrom(String(z.id)));
      return { ok: true };
    },
  };
}
