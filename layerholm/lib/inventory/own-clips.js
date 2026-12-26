// Own clips for slot labels: anyone with a holder of their own uploads it as STL/3MF/OBJ; Layerholm looks for flat
// faces a QR code fits on and later puts code and text on it when printing (lib/inventory/own-clip.js).
// Storage: <DATA_DIR>/clips/<id>.bin (triangles, Float32) + <id>.json (name, faces, chosen face).
// Routes: GET labels/clips → { clips, needs } · POST labels/clips?name=… (file as raw data) · DELETE labels/clips/:id
//         PUT labels/clips/:id { face, name } · GET labels/clips/:id/face.svg?face=n&code=C-1
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { analyze as analyzeClip, faceSvg as clipFaceSvg, needs as clipNeeds } from './own-clip.js';
import { readMesh } from '../library/mesh-job.js';
import { readRawLimited, MB } from '../http/routes-helper.js';
import { LABEL_CODE_RE } from '../labels/compartment-label-inputs.js';
import { qrLink } from '../util/qr-link.js';
import { cutText } from '../../shared/cut-text.js';

const MAX_STORED_CLIPS = 50;
const MAX_CLIP_UPLOAD_BYTES = 40 * MB;
const MAX_CLIP_FILE_NAME = 120;
const MAX_CLIP_NAME = 60;
/** Clip number: 6 random bytes as hex */
const CLIP_ID_BYTES = 6;
const CLIP_ID_RE = /^[a-f0-9]{12}$/;
const CLIP_NAME_STRIP_RE = /[^\p{L}\p{N} ._-]/gu;
/** Slot codes are at most 8 characters long */
const MAX_CODE_LENGTH = 8;

/** Clean the name of an own clip (only letters, digits, spaces, . _ -) and shorten it. @param {unknown} value @returns {string} */
const cleanClipName = (value) => cutText(String(value).replace(CLIP_NAME_STRIP_RE, '').trim(), MAX_CLIP_NAME);

/**
 * Own clips: storage, checks, routes.
 * @param {import('../labels/labels-routes.js').LabelContext} ctx
 * @returns {{ requireCustomClips: () => void, clipIdOf: (value: unknown) => string, clipMeta: (id: string) => any,
 *   clipTriangles: (id: string) => Float32Array, clipFace: (meta: any, url: URL) => any,
 *   clipRoutes: (route: import('../labels/labels-routes.js').Route) => Promise<boolean> }}
 */
export function createOwnClips({ HttpError, send, readBody, DATA_DIR, featOn, qrBase, sendSvg }) {
  const CLIP_DIR = path.join(DATA_DIR, 'clips');
  /** Own clips must be switched on. @returns {void} */
  function requireCustomClips() {
    if (!featOn('custom_clip')) throw new HttpError(403, 'Eigene Clips sind unter Einstellungen › Funktionen ausgeschaltet');
  }
  /** Check the clip number (it ends up in file names). @param {unknown} value @returns {string} */
  function clipIdOf(value) {
    const id = String(value || '');
    if (!CLIP_ID_RE.test(id)) throw new HttpError(400, 'Unbekannter Clip');
    return id;
  }
  /** Details of a clip (404 if it does not exist). @param {string} id @returns {any} */
  function clipMeta(id) {
    try { return JSON.parse(fs.readFileSync(path.join(CLIP_DIR, `${id}.json`), 'utf8')); } catch { throw new HttpError(404, 'Clip nicht gefunden'); }
  }
  /** Triangles of a clip. @param {string} id @returns {Float32Array} */
  function clipTriangles(id) {
    const buf = fs.readFileSync(path.join(CLIP_DIR, `${id}.bin`));
    return new Float32Array(buf.buffer, buf.byteOffset, Math.floor(buf.length / 4));
  }
  /** Face for the code: ?face=… or the stored one. @param {any} meta @param {URL} url @returns {any} */
  function clipFace(meta, url) {
    const wanted = String(url.searchParams.get('face') ?? meta.face ?? 0);
    const face = meta.faces.find((x) => String(x.id) === wanted);
    if (!face) throw new HttpError(400, 'Diese Fläche gibt es nicht');
    return face;
  }

  /** All stored clips, newest first (broken files are skipped). @returns {any[]} */
  function readStoredClips() {
    let list = [];
    try {
      list = fs.readdirSync(CLIP_DIR).filter((f) => /^[a-f0-9]{12}\.json$/.test(f))
        .map((f) => { try { return JSON.parse(fs.readFileSync(path.join(CLIP_DIR, f), 'utf8')); } catch { return null; } }) // skip broken file
        .filter(Boolean);
    } catch { /* folder does not exist yet: no clips yet */ }
    return list.sort((x, y) => String(y.created).localeCompare(String(x.created)));
  }
  /** Throws if too many clips are already stored. @returns {void} */
  function ensureClipRoom() {
    try {
      if (fs.readdirSync(CLIP_DIR).filter((f) => f.endsWith('.json')).length >= MAX_STORED_CLIPS) {
        throw new HttpError(400, `Höchstens ${MAX_STORED_CLIPS} eigene Clips. Lösche erst alte`);
      }
    } catch (e) { if (e instanceof HttpError) throw e; /* folder missing: there is room */ }
  }
  /**
   * Read the uploaded file and search it for flat faces for the code.
   * @param {Buffer} buf
   * @param {string} ext stl | 3mf | obj
   * @returns {Promise<any>} result of eigenclip.analyze
   */
  async function analyzeUpload(buf, ext) {
    let triangles;
    try { triangles = (await readMesh(buf, ext, { full: true })).triangles || new Float32Array(0); } catch (e) {
      throw new HttpError(400, e.tooLarge ? e.message : `Datei nicht lesbar: ${e.message}`);
    }
    let analysis;
    try { analysis = analyzeClip(triangles); } catch (e) { throw new HttpError(e.status || 400, e.message); }
    if (!analysis.faces.length) throw new HttpError(400, 'Keine ebene Fläche gefunden, auf die ein Code passt. Der Clip braucht eine flache Seite');
    return analysis;
  }
  /**
   * Upload, check and store a clip.
   * @param {import('../labels/labels-routes.js').Route} route
   * @returns {Promise<any>} details of the new clip
   */
  async function uploadClip({ req, url }) {
    const fileName = cutText(String(url.searchParams.get('name') || 'clip.stl'), MAX_CLIP_FILE_NAME);
    const ext = (fileName.toLowerCase().match(/\.(stl|3mf|obj)$/) || [])[1];
    if (!ext) throw new HttpError(400, 'Nur STL-, 3MF- oder OBJ-Dateien');
    ensureClipRoom();
    const buf = await readRawLimited(req, MAX_CLIP_UPLOAD_BYTES, 'Datei zu groß (höchstens 40 MB)', HttpError);
    const analysis = await analyzeUpload(buf, ext);
    const id = crypto.randomBytes(CLIP_ID_BYTES).toString('hex');
    const meta = { id, name: cleanClipName(fileName.replace(/\.(stl|3mf|obj)$/i, '')) || 'Clip', file: fileName, created: new Date().toISOString(),
      size: analysis.size, tris: analysis.tris.length / 9, faces: analysis.faces, face: analysis.faces[0].id };
    fs.mkdirSync(CLIP_DIR, { recursive: true });
    fs.writeFileSync(path.join(CLIP_DIR, `${id}.bin`), Buffer.from(analysis.tris.buffer, analysis.tris.byteOffset, analysis.tris.byteLength));
    fs.writeFileSync(path.join(CLIP_DIR, `${id}.json`), JSON.stringify(meta));
    return meta;
  }
  /** Change the chosen face and/or name. @param {any} req @param {string} id @returns {Promise<any>} */
  async function updateClip(req, id) {
    const body = await readBody(req), meta = clipMeta(id);
    if (body.face != null) {
      if (!meta.faces.some((f) => String(f.id) === String(body.face))) throw new HttpError(400, 'Diese Fläche gibt es nicht');
      meta.face = Number(body.face);
    }
    if (body.name != null) {
      const name = cleanClipName(body.name);
      if (!name) throw new HttpError(400, 'Name fehlt');
      meta.name = name;
    }
    fs.writeFileSync(path.join(CLIP_DIR, `${id}.json`), JSON.stringify(meta));
    return meta;
  }
  /** Preview of a face with code as SVG. @param {import('../labels/labels-routes.js').Route} route @param {string} id @returns {boolean} */
  function clipFacePreview({ req, res, url }, id) {
    const meta = clipMeta(id), face = clipFace(meta, url);
    const code = String(url.searchParams.get('code') || 'E-1').trim().toUpperCase().slice(0, MAX_CODE_LENGTH);
    const qr = LABEL_CODE_RE.test(code) ? { url: qrLink(qrBase(req), 'F', code), text: code } : {};
    return sendSvg(res, clipFaceSvg(clipTriangles(id), face, qr));
  }
  /** Delete a clip (404 if it does not exist). @param {string} id @returns {void} */
  function deleteClip(id) {
    clipMeta(id);
    for (const ext of ['bin', 'json']) fs.rmSync(path.join(CLIP_DIR, `${id}.${ext}`), { force: true });
  }
  /** Routes labels/clips/… @param {import('../labels/labels-routes.js').Route} route @returns {Promise<boolean>} */
  async function clipRoutes(route) {
    const { req, res, method, sub, parts } = route;
    requireCustomClips();
    const id = sub ? clipIdOf(sub) : null;
    if (!id && method === 'GET') return send(res, 200, { clips: readStoredClips(), needs: clipNeeds(`${qrBase(req)}/F/E-12`, 'E-12') }), true;
    if (!id && method === 'POST') return send(res, 201, await uploadClip(route)), true;
    if (!id) return false;
    const detail = parts[3];
    if (!detail && method === 'PUT') return send(res, 200, await updateClip(req, id)), true;
    if (!detail && method === 'DELETE') return deleteClip(id), send(res, 200, { ok: true }), true;
    if (detail === 'face.svg' && method === 'GET') return clipFacePreview(route, id);
    return false;
  }

  return { requireCustomClips, clipIdOf, clipMeta, clipTriangles, clipFace, clipRoutes };
}
