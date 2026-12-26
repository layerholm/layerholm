// Read model files: triangle meshes from STL, OBJ and 3MF (for the 3D view and dimensions), preview image and
// origin data (MakerWorld/Bambu Studio) from a 3MF. Result of the meshes: Float32Array with 9 values per triangle.
// Used by the model library, the print wishes and the own clips.
import { readZipEntries } from '../util/zip3mf.js';

/** the 3D view gets at most this many triangles */
const MAX_TRIS = 150000;
const STL_HEADER_BYTES = 84;
const STL_TRIANGLE_BYTES = 50;
const STL_COUNT_OFFSET = 80;
/** per triangle of a binary STL: first 12 bytes normal, then 9 floats of vertices */
const STL_NORMAL_BYTES = 12;
const PNG_SIGNATURE = 0x89504e47;

/** 3MF transform as 12 numbers "m00 m01 m02 m10 … m30 m31 m32" (3×3 matrix plus translation) @typedef {number[]} Transform */
/** @typedef {{ verts: number[]|null, tris: number[]|null, comps: { key: string, t: Transform }[] }} TmfObject */

/**
 * Read a binary STL, only if the file size matches the triangle count in the header exactly.
 * @param {Buffer} buf file content
 * @returns {Float32Array|null} null if it is not a (valid) binary STL
 */
function binaryStlTris(buf) {
  if (buf.length < STL_HEADER_BYTES) return null;
  const count = buf.readUInt32LE(STL_COUNT_OFFSET);
  if (STL_HEADER_BYTES + count * STL_TRIANGLE_BYTES !== buf.length) return null;
  const out = new Float32Array(count * 9);
  for (let i = 0, offset = STL_HEADER_BYTES; i < count; i++, offset += STL_TRIANGLE_BYTES) {
    for (let k = 0; k < 9; k++) out[i * 9 + k] = buf.readFloatLE(offset + STL_NORMAL_BYTES + k * 4);
  }
  return out;
}

/**
 * Convert an STL (binary or ASCII) into triangles.
 * @param {Buffer} buf file content
 * @returns {Float32Array} 9 values per triangle
 */
function stlTris(buf) {
  const binary = binaryStlTris(buf);
  if (binary) return binary;
  // ASCII STL: all "vertex x y z" into a bounded Float32 list (like OBJ: at most 1 million triangles; before, a JS list,
  // 50 MB file → over 600 MB memory, test run 8 A8b-02); a started triangle at the end is dropped
  const text = buf.toString('latin1');
  const v = float32List(OBJ_MAX_FLOATS);
  for (const m of text.matchAll(/vertex\s+([-+\d.eE]+)\s+([-+\d.eE]+)\s+([-+\d.eE]+)/g)) if (!v.push3(+m[1], +m[2], +m[3])) break;
  const all = v.done();
  return all.length % 9 ? all.slice(0, all.length - (all.length % 9)) : all;
}

// Limits for OBJ (test run 5, A2-02): a 27 MB OBJ with one line "f 1 1 1 …" needed 3.8 GB of memory.
/** the app reads at most this many values (9 per triangle) from an OBJ; 1 million triangles are enough for the view and dimensions */
const OBJ_MAX_FLOATS = 9 * 1_000_000;
/** at most this many vertices (test run 6, BT6-6: before, 4 million as JS arrays; a 56 MB OBJ needed 830 MB) */
const OBJ_MAX_POINTS = 2_000_000;
/** at most this many corners per face (real faces have 3 or 4) */
const OBJ_MAX_ECKEN = 64;
/** longer lines are read only up to here (64 corners fit well inside) */
const OBJ_LINE_MAX = 4096;
const CHARS = { v: 0x76, f: 0x66, space: 0x20, tab: 0x09, newline: 0x0a };

/**
 * Growing list of Float32 values (doubles, at most max values), instead of JS arrays with number objects.
 * @param {number} max multiple of 3
 * @returns {{ length: () => number, push3: (x: number, y: number, z: number) => boolean, value: (i: number) => number, done: () => Float32Array }}
 */
function float32List(max) {
  let a = new Float32Array(3072), n = 0;
  return {
    length: () => n,
    /**
     * Appends a point; memory grows to double when needed, but never beyond the limit.
     * @param {number} x X value
     * @param {number} y Y value
     * @param {number} z Z value
     * @returns {boolean} false when the limit is reached
     */
    push3(x, y, z) {
      if (n + 3 > max) return false;
      if (n + 3 > a.length) { const b = new Float32Array(Math.min(max, a.length * 2)); b.set(a); a = b; }
      a[n++] = x; a[n++] = y; a[n++] = z;
      return true;
    },
    value: (i) => a[i],
    done: () => a.slice(0, n),
  };
}

/**
 * Append an "f …" line of an OBJ as a fan of triangles (negative indices count from the end; unknown = 0 0 0).
 * @param {string} line face line
 * @param {ReturnType<typeof float32List>} points vertices read so far (3 values each)
 * @param {ReturnType<typeof float32List>} out target (x, y, z one after another)
 * @returns {void}
 */
function pushObjFace(line, points, out) {
  const count = points.length() / 3;
  const idx = line.trim().split(/\s+/, OBJ_MAX_ECKEN + 1).slice(1).map((x) => { const i = parseInt(x, 10); return i < 0 ? count + i : i - 1; });
  for (let k = 1; k + 1 < idx.length; k++) {
    if (![idx[0], idx[k], idx[k + 1]].every((j) => eckeAppend(points, j, out))) return;
  }
}

/**
 * Append vertex j (unknown = 0 0 0) to the target.
 * @param {ReturnType<typeof float32List>} points
 * @param {number} j index (0-based)
 * @param {ReturnType<typeof float32List>} out
 * @returns {boolean} false = target full
 */
function eckeAppend(points, j, out) {
  const valid = Number.isInteger(j) && j >= 0 && j < points.length() / 3;
  return out.push3(valid ? points.value(3 * j) : 0, valid ? points.value(3 * j + 1) : 0, valid ? points.value(3 * j + 2) : 0);
}

/**
 * Evaluate one line (only "v …" and "f …").
 * @param {Buffer} buf
 * @param {number} pos start of the line
 * @param {number} end end of the line (without \n)
 * @param {ReturnType<typeof float32List>} points
 * @param {ReturnType<typeof float32List>} out
 * @returns {void}
 */
function objLine(buf, pos, end, points, out) {
  const kind = buf[pos], separatorNext = buf[pos + 1] === CHARS.space || buf[pos + 1] === CHARS.tab;
  if (!separatorNext || (kind !== CHARS.v && kind !== CHARS.f)) return;
  const line = buf.toString('latin1', pos, Math.min(end, pos + OBJ_LINE_MAX));
  if (kind === CHARS.f) { pushObjFace(line, points, out); return; }
  const p = line.trim().split(/\s+/, 4);
  points.push3(+p[1], +p[2], +p[3]);
}

/**
 * Convert an OBJ into triangles, line by line directly from the buffer (no full text, no line list in memory).
 * @param {Buffer} buf file content
 * @returns {Float32Array} 9 values per triangle
 */
function objTris(buf) {
  const points = float32List(OBJ_MAX_POINTS * 3), out = float32List(OBJ_MAX_FLOATS);
  for (let pos = 0; pos < buf.length && out.length() < OBJ_MAX_FLOATS;) {
    let end = buf.indexOf(CHARS.newline, pos);
    if (end < 0) end = buf.length;
    objLine(buf, pos, end, points, out);
    pos = end + 1;
  }
  return out.done();
}

// ---------- 3MF: objects (mesh or components with offset) and build plate ----------
/** @type {Transform} */
const IDENTITY_TRANSFORM = [1, 0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 0];
/**
 * Read the transform attribute; invalid values yield the identity matrix.
 * @param {string|undefined} s attribute value
 * @returns {Transform}
 */
const parseTransform = (s) => {
  const a = String(s || '').trim().split(/\s+/).map(Number);
  return a.length === 12 && a.every(Number.isFinite) ? a : IDENTITY_TRANSFORM;
};
/** Chain two transforms: first a, then b. @param {Transform} a @param {Transform} b @returns {Transform} */
const multiplyTransforms = (a, b) => [
  a[0] * b[0] + a[1] * b[3] + a[2] * b[6], a[0] * b[1] + a[1] * b[4] + a[2] * b[7], a[0] * b[2] + a[1] * b[5] + a[2] * b[8],
  a[3] * b[0] + a[4] * b[3] + a[5] * b[6], a[3] * b[1] + a[4] * b[4] + a[5] * b[7], a[3] * b[2] + a[4] * b[5] + a[5] * b[8],
  a[6] * b[0] + a[7] * b[3] + a[8] * b[6], a[6] * b[1] + a[7] * b[4] + a[8] * b[7], a[6] * b[2] + a[7] * b[5] + a[8] * b[8],
  a[9] * b[0] + a[10] * b[3] + a[11] * b[6] + b[9], a[9] * b[1] + a[10] * b[4] + a[11] * b[7] + b[10], a[9] * b[2] + a[10] * b[5] + a[11] * b[8] + b[11]];
/**
 * First group of a regex match (for XML attributes).
 * @param {string} text
 * @param {RegExp} re expression with one group
 * @returns {string|undefined}
 */
const attributeValue = (text, re) => (re.exec(text) || [])[1];

/**
 * Mesh of a <mesh> block: vertices (x, y, z one after another) and triangles (indices).
 * @param {string} meshXml content between <mesh> and </mesh>
 * @returns {{ verts: number[], tris: number[] }}
 */
function parseTmfMesh(meshXml) {
  const verts = [];
  for (const vm of meshXml.matchAll(/<vertex\s+x="([^"]+)"\s+y="([^"]+)"\s+z="([^"]+)"/g)) verts.push(+vm[1], +vm[2], +vm[3]);
  const tris = [];
  for (const tm of meshXml.matchAll(/<triangle\s+v1="(\d+)"\s+v2="(\d+)"\s+v3="(\d+)"/g)) tris.push(+tm[1], +tm[2], +tm[3]);
  return { verts, tris };
}

/**
 * Read one <object …>…</object> piece.
 * @param {string} chunk text after "<object"
 * @param {string} modelPath path of the .model file ("/3D/3dmodel.model")
 * @returns {[string, TmfObject]|null} [key "path#id", object] or null if it is not a complete object
 */
function parseTmfObject(chunk, modelPath) {
  if (!/^[\s>]/.test(chunk)) return null; // <objects …> or similar
  const tagEnd = chunk.indexOf('>'), end = chunk.indexOf('</object>');
  if (tagEnd < 0 || end < tagEnd) return null;
  const id = attributeValue(chunk.slice(0, tagEnd), /\bid="([^"]+)"/);
  if (!id) return null;
  const body = chunk.slice(tagEnd + 1, end);
  const object = { verts: null, tris: null, comps: [] };
  // via indexOf instead of /<mesh>([\s\S]*?)<\/mesh>/: many <mesh> without end ran quadratically otherwise (test run 5, A2-02)
  const meshStart = body.indexOf('<mesh>'), meshEnd = meshStart < 0 ? -1 : body.indexOf('</mesh>', meshStart);
  if (meshEnd >= 0) Object.assign(object, parseTmfMesh(body.slice(meshStart + '<mesh>'.length, meshEnd)));
  for (const cm of body.matchAll(/<component\b([^>]*)\/?>/g)) {
    const objectId = attributeValue(cm[1], /objectid="([^"]+)"/);
    const componentPath = attributeValue(cm[1], /(?:p:)?path="([^"]+)"/);
    object.comps.push({ key: `${componentPath || modelPath}#${objectId}`, t: parseTransform(attributeValue(cm[1], /transform="([^"]+)"/)) });
  }
  return [`${modelPath}#${id}`, object];
}

/**
 * All objects of all .model files of a 3MF.
 * @param {Record<string, string|Buffer>} files path in the archive → content
 * @returns {Map<string, TmfObject>} "pfad#id" → object
 */
function parseTmfObjects(files) {
  const objects = new Map();
  for (const [file, xml] of Object.entries(files)) {
    // via split instead of a regex with [\s\S]*?: many <object without an end tag would otherwise take quadratically long
    const parsedObjects = String(xml).split('<object').slice(1).map((chunk) => parseTmfObject(chunk, `/${file}`));
    for (const parsed of parsedObjects.filter(Boolean)) objects.set(parsed[0], parsed[1]);
  }
  return objects;
}

// Upper limits: components pointing at components multiply otherwise (1000 × 1000 × … "component bomb")
const TMF_MAX_FLOATS = 9 * 4000000;
const TMF_MAX_DEPTH = 8;
const TMF_MAX_CALLS = 200000;

/**
 * Append the vertices of a mesh transformed (up to the upper limit).
 * @param {TmfObject} object object with verts/tris
 * @param {Transform} T
 * @param {number[]} out target
 * @returns {void}
 */
function pushTransformedMesh(object, T, out) {
  const v = object.verts;
  for (const i of object.tris) {
    if (out.length >= TMF_MAX_FLOATS) return;
    const x = v[i * 3], y = v[i * 3 + 1], z = v[i * 3 + 2];
    out.push(x * T[0] + y * T[3] + z * T[6] + T[9], x * T[1] + y * T[4] + z * T[7] + T[10], x * T[2] + y * T[5] + z * T[8] + T[11]);
  }
}

/**
 * Write the triangles of all objects (with their transformations) into a flat list x, y, z, …
 * @param {Map<string, TmfObject>} objects
 * @param {[string, Transform][]} rootKeys start objects with transform
 * @returns {number[]}
 */
function collectTriangles(objects, rootKeys) {
  const out = [];
  let calls = 0;
  /**
   * Output an object and follow its components (recursively, with upper limits against component bombs).
   * @param {string} key "pfad#id"
   * @param {Transform} transform transform so far
   * @param {number} depth nesting depth
   * @returns {void}
   */
  const emit = (key, transform, depth) => {
    const object = objects.get(key);
    if (!object || depth > TMF_MAX_DEPTH || ++calls > TMF_MAX_CALLS || out.length >= TMF_MAX_FLOATS) return;
    if (object.verts) pushTransformedMesh(object, transform, out);
    for (const c of object.comps) emit(c.key, multiplyTransforms(c.t, transform), depth + 1);
  };
  for (const [key, transform] of rootKeys) emit(key, transform, 0);
  return out;
}

/**
 * Roots: the <item>s of the build plate; without items all objects.
 * @param {Record<string, string|Buffer>} files
 * @param {Map<string, TmfObject>} objects
 * @returns {[string, Transform][]}
 */
function tmfRootKeys(files, objects) {
  const main = Object.keys(files).find((f) => /^3D\/3dmodel\.model$/i.test(f)) || Object.keys(files)[0];
  if (!main) return [];
  const items = [...String(files[main]).matchAll(/<item\b([^>]*)\/?>/g)];
  if (!items.length) return [...objects.keys()].map((k) => [k, IDENTITY_TRANSFORM]);
  return items.map((im) => [`/${main}#${attributeValue(im[1], /objectid="([^"]+)"/)}`, parseTransform(attributeValue(im[1], /transform="([^"]+)"/))]);
}

/** Entries of a 3MF that hold the mesh. @param {string} name @returns {boolean} */
export const meshEntry = (name) => /^3D\/.*\.model$/i.test(name);

/**
 * 3MF → triangles.
 * @param {Buffer} buf content of the 3MF
 * @returns {Float32Array} 9 numbers per triangle
 */
function tmfTris(buf) {
  const files = readZipEntries(buf, meshEntry);
  const objects = parseTmfObjects(files);
  return new Float32Array(collectTriangles(objects, tmfRootKeys(files, objects)));
}

/**
 * Preview image from the 3MF (Bambu/Orca: Metadata/plate_1.png, Prusa: Metadata/thumbnail.png).
 * @param {Buffer} buf content of the 3MF
 * @returns {Buffer|null} PNG or null (no image, no PNG or no readable archive)
 */
export function tmfThumb(buf) {
  try {
    // no 400 MB "image": an entry above the limit is not unpacked (A9e-03)
    const e = readZipEntries(buf, (n, usize) => usize <= MAX_PREVIEW_BYTES && /^Metadata\/.*\.png$/i.test(n), true);
    const order = ['Metadata/plate_1.png', 'Metadata/thumbnail.png', 'Metadata/top_1.png'];
    const k = order.find((x) => e[x]) || Object.keys(e).find((x) => !/pick|small|no_light/i.test(x)) || Object.keys(e)[0];
    // deliver real PNGs only (the file may come from a guest and is sent as image/png)
    return k && e[k].length > 8 && e[k].readUInt32BE(0) === PNG_SIGNATURE ? e[k] : null;
  } catch { return null; } // broken archive: then just without a preview image
}

/**
 * Triangles of a model file.
 * @param {Buffer} buf file content
 * @param {string} kind file kind ('stl', 'obj', '3mf', 'gcode.3mf' …)
 * @returns {Float32Array|null} null for kinds without a mesh (STEP, SCAD, F3D)
 */
export function meshOf(buf, kind) {
  if (kind === 'stl') return stlTris(buf);
  if (kind === 'obj') return objTris(buf);
  if (kind === '3mf' || kind === 'gcode.3mf') return tmfTris(buf);
  return null;
}

/**
 * Smallest/largest coordinate per axis worked into min/max (NaN values change nothing).
 * @param {Float32Array} f coordinates x, y, z, …
 * @param {number} i index of the x value
 * @param {number[]} min
 * @param {number[]} max
 * @returns {void}
 */
function extendBounds(f, i, min, max) {
  for (let k = 0; k < 3; k++) {
    const v = f[i + k];
    if (v < min[k]) min[k] = v;
    if (v > max[k]) max[k] = v;
  }
}

/**
 * Dimensions (width, depth, height in mm, rounded to 0.1).
 * @param {Float32Array|null} f coordinates x, y, z, …
 * @returns {number[]|null} [x, y, z] or null without data
 */
export function bboxOf(f) {
  if (!f || !f.length) return null;
  const min = [Infinity, Infinity, Infinity], max = [-Infinity, -Infinity, -Infinity];
  for (let i = 0; i < f.length; i += 3) extendBounds(f, i, min, max);
  return [max[0] - min[0], max[1] - min[1], max[2] - min[2]].map((x) => Math.round(x * 10) / 10);
}

/**
 * Thin very large meshes for the 3D view (every n-th triangle evenly).
 * @param {Float32Array} f 9 values per triangle
 * @returns {Float32Array} at most MAX_TRIS triangles
 */
export function thin(f) {
  const n = f.length / 9;
  if (n <= MAX_TRIS) return f;
  const step = n / MAX_TRIS, out = new Float32Array(MAX_TRIS * 9);
  for (let i = 0; i < MAX_TRIS; i++) out.set(f.subarray(Math.floor(i * step) * 9, Math.floor(i * step) * 9 + 9), i * 9);
  return out;
}

// ---------- Origin from the 3MF (MakerWorld/Bambu Studio write title, creator, license and profile into 3D/3dmodel.model) ----------
/** read this much from the start of the model; the data are mostly in front of <resources> */
const TMF_META_HEAD_CHARS = 200000;
/** and this much from the end (some data such as DesignProfileId Bambu Studio writes at the end) */
const TMF_META_TAIL_CHARS = 20000;
/** resolve multiply escaped entities ("&amp;amp;") at most this often */
const MAX_ENTITY_PASSES = 3;

/** Resolve XML entities, up to three times because some programs escape twice ("&amp;amp;"). @param {string} s @returns {string} */
const decodeEntities = (s) => {
  let t = String(s || '');
  for (let i = 0; i < MAX_ENTITY_PASSES && /&(amp|lt|gt|quot|#39|apos|nbsp);/.test(t); i++) {
    t = t.replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#39;|&apos;/g, "'").replace(/&nbsp;/g, ' ').replace(/&amp;/g, '&');
  }
  return t.trim();
};

/** Read the main model for the origin data only up to this unpacked size (synchronous; 400 MB stopped the server, A9e-03) */
const TMF_META_MAX_BYTES = 64 * 1024 * 1024;
/** preview images only up to this unpacked size (real ones are far below 1 MB) */
const MAX_PREVIEW_BYTES = 8 * 1024 * 1024;
/**
 * Main model of the 3MF as text.
 * @param {Buffer} buf
 * @param {number} [maxBytes] larger main models are skipped (empty text)
 * @returns {string}
 */
const tmfModelText = (buf, maxBytes = Infinity) =>
  String(readZipEntries(buf, (n, usize) => usize <= maxBytes && /^3D\/3dmodel\.model$/i.test(n))['3D/3dmodel.model'] || '');

/**
 * Take over <metadata name="…">…</metadata> entries; the first hit per name counts.
 * @param {string} text
 * @param {Record<string, string>} meta target
 * @returns {void}
 */
function collectTmfMetadata(text, meta) {
  for (const mm of text.matchAll(/<metadata\s+name="([^"]+)"[^>]*>([^<]*)<\/metadata>/g)) {
    if (!(mm[1] in meta)) meta[mm[1]] = decodeEntities(mm[2]);
  }
}

/**
 * Clean metadata text (tags out, whitespace collapsed, shortened).
 * @param {string|undefined} v
 * @param {number} [n] maximum length
 * @returns {string|null}
 */
const cleanMetaText = (v, n = 200) => {
  const t = String(v || '').replace(/<[^<>]*>/g, ' ').replace(/\s+/g, ' ').trim();
  return t && t !== '[]' ? t.slice(0, n) : null;
};

/** @typedef {{ title: string|null, designer: string|null, license: string|null, profile: string|null, profile_id: string|null, origin: string|null }} TmfMeta */
/**
 * Origin data from a 3MF.
 * @param {Buffer} buf content of the 3MF
 * @returns {Partial<TmfMeta>} empty object if the archive is not readable
 */
export function tmfMeta(buf) {
  let text = '';
  try { text = tmfModelText(buf, TMF_META_MAX_BYTES); } catch { return {}; } // not a readable archive: no data
  /** @type {Record<string, string>} */
  const m = {};
  collectTmfMetadata(text.slice(0, TMF_META_HEAD_CHARS), m);
  if (text.length > TMF_META_HEAD_CHARS) collectTmfMetadata(text.slice(-TMF_META_TAIL_CHARS), m); // unpacked once, start and end
  const clean = cleanMetaText;
  return { title: clean(m.Title, 120), designer: clean(m.Designer || m.ProfileUserName, 80), license: clean(m.License, 80), profile: clean(m.ProfileTitle, 160),
    profile_id: /^\d+$/.test(m.DesignProfileId || '') ? m.DesignProfileId : null, origin: clean(m.Origin, 30) };
}
