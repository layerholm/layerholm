// Build-it-yourself scale: fixed list of the files the app offers for download (build guide, printed parts, soldering plan, firmware).
// One source: the scale/ folder in the repository. During packaging tools/package-contents.mjs copies exactly these files to scale-kit/ in the package
// (Linux package, Home Assistant add-on, Windows setup, Docker). In the clone the app reads directly from ../scale. Never a path from the request:
// the request only names an id from KIT_ITEMS, the list determines the path. secrets.yaml and tests are not in the list.
import fs from 'node:fs';
import path from 'node:path';

/** Folder in the package the files are copied into (next to server.js) */
export const KIT_FOLDER = 'scale-kit';
/** File by which the app recognizes that the folder is complete enough */
const KIT_MARKER = 'BUILD.md';
const TYPE_3MF = 'application/vnd.ms-package.3dmanufacturing-3dmodel+xml';
const TYPE_TEXT = 'text/plain; charset=utf-8';

/**
 * @typedef {object} KitItem
 * @property {string} id id in the address (lowercase letters, digits, hyphen only)
 * @property {string} file path in the scale/ folder (with "/")
 * @property {string} name file name on download (letters, digits, dot, hyphen only)
 * @property {string} type Content-Type
 * @property {string} group docs | part | firmware | image
 * @property {boolean} [inline] may be shown in the browser (?view=1)
 */
/** @type {KitItem[]} */
export const KIT_ITEMS = [
  { id: 'readme', file: 'README.md', name: 'README.md', type: 'text/markdown; charset=utf-8', group: 'docs', inline: true },
  { id: 'build', file: 'BUILD.md', name: 'BUILD.md', type: 'text/markdown; charset=utf-8', group: 'docs', inline: true },
  { id: 'soldering-plan', file: 'soldering-plan.pdf', name: 'soldering-plan.pdf', type: 'application/pdf', group: 'docs', inline: true },
  { id: 'body-3mf', file: 'printed-parts/scale-h2-body.3mf', name: 'Waage-H2-Korpus.3mf', type: TYPE_3MF, group: 'part' },
  { id: 'bezel-3mf', file: 'printed-parts/scale-h2-bezel.3mf', name: 'Waage-H2-Blende.3mf', type: TYPE_3MF, group: 'part' },
  { id: 'plate-3mf', file: 'printed-parts/scale-h2-plate.3mf', name: 'Waage-H2-Teller.3mf', type: TYPE_3MF, group: 'part' },
  { id: 'ring-3mf', file: 'printed-parts/scale-h2-cover-ring.3mf', name: 'Waage-H2-Abdeckring.3mf', type: TYPE_3MF, group: 'part' },
  { id: 'body-stl', file: 'printed-parts/scale-h2-round-body.stl', name: 'Waage-H2-Korpus.stl', type: 'model/stl', group: 'part' },
  { id: 'bezel-stl', file: 'printed-parts/scale-h2-round-bezel.stl', name: 'Waage-H2-Blende.stl', type: 'model/stl', group: 'part' },
  { id: 'plate-stl', file: 'printed-parts/scale-h2-round-plate.stl', name: 'Waage-H2-Teller.stl', type: 'model/stl', group: 'part' },
  { id: 'ring-stl', file: 'printed-parts/scale-h2-round-cover-ring.stl', name: 'Waage-H2-Abdeckring.stl', type: 'model/stl', group: 'part' },
  { id: 'firmware', file: 'firmware/layerholm-scale.yaml', name: 'layerholm-scale.yaml', type: 'text/yaml; charset=utf-8', group: 'firmware' },
  { id: 'firmware-logic', file: 'firmware/scale_logic.h', name: 'scale_logic.h', type: TYPE_TEXT, group: 'firmware' },
  { id: 'secrets-template', file: 'firmware/secrets.example.yaml', name: 'secrets.example.yaml', type: 'text/yaml; charset=utf-8', group: 'firmware' },
  { id: 'image-all', file: 'images/h2-v3-1-overview.png', name: 'H2-v3-1-gesamt.png', type: 'image/png', group: 'image', inline: true },
  { id: 'image-ring', file: 'images/h2-v3-2-ring-columns.png', name: 'H2-v3-2-ring-saeulen.png', type: 'image/png', group: 'image', inline: true },
  { id: 'image-bottom', file: 'images/h2-v3-3-bottom.png', name: 'H2-v3-3-unten.png', type: 'image/png', group: 'image', inline: true },
];

/**
 * Folder with the scale files: in the package scale-kit/ next to server.js, in the clone ../scale. What matters is that BUILD.md is in it.
 * @param {string} appDir folder with server.js
 * @returns {string|null} folder or null if there is none (e.g. Docker build from the clone)
 */
export function kitDirectory(appDir) {
  const candidates = [path.join(appDir, KIT_FOLDER), path.join(appDir, '..', 'scale')];
  return candidates.find((d) => fs.existsSync(path.join(d, KIT_MARKER))) || null;
}

/**
 * Files of the list that are in the folder (size in bytes). Missing files are absent from the response, the page does not show them.
 * @param {string|null} dir folder with the files
 * @returns {Array<KitItem & { size: number }>}
 */
function presentItems(dir) {
  if (!dir) return [];
  return KIT_ITEMS.flatMap((item) => {
    try {
      const stat = fs.statSync(path.join(dir, ...item.file.split('/')));
      return stat.isFile() ? [{ ...item, size: stat.size }] : [];
    } catch { return []; /* file missing: do not offer it */ }
  });
}

/**
 * Version of the firmware as its YAML states it (first two numbers), so that the page never names another one.
 * @param {string|null} dir folder with the files
 * @returns {string} e.g. "2.8", empty if the file is missing
 */
function firmwareVersion(dir) {
  try {
    const yaml = fs.readFileSync(path.join(String(dir), 'firmware', 'layerholm-scale.yaml'), 'utf8');
    return /^\s*version:\s*"(\d+\.\d+)/m.exec(yaml)?.[1] || '';
  } catch { return ''; /* no firmware file: no version */ }
}

/**
 * Headers for a file: attachment with a safe name, or (only with ?view=1 and allowed kinds) for display in the browser.
 * @param {KitItem} item entry of the list
 * @param {boolean} view display instead of download
 * @returns {Record<string, string>}
 */
export function kitHeaders(item, view) {
  const show = view && item.inline === true;
  return { 'Content-Type': item.type, 'Content-Disposition': `${show ? 'inline' : 'attachment'}; filename="${item.name}"`, 'X-Content-Type-Options': 'nosniff',
    'Cache-Control': 'private, max-age=300' };
}

/** @typedef {{ available: boolean, items: Array<KitItem & { size: number }>, firmware_version?: string }} KitList files present */

/**
 * Scale files of a folder: list and access via the fixed id.
 * @param {() => string|null} directory returns the folder (null: not present)
 * @returns {{ list: () => KitList, find: (id: string) => { item: KitItem, file: string }|null }}
 */
export function createScaleKit(directory) {
  return {
    /** List of the files present. @returns {KitList} */
    list() {
      const items = presentItems(directory());
      const version = firmwareVersion(directory());
      return { available: items.some((i) => i.id === 'build'), items, ...(version ? { firmware_version: version } : {}) };
    },
    /** Entry and file path for an id of the list. @param {string} id id @returns {{ item: KitItem, file: string }|null} */
    find(id) {
      const dir = directory();
      const item = dir ? KIT_ITEMS.find((i) => i.id === id) : undefined; // comparison with the list, never a path from the request
      if (!dir || !item) return null;
      const file = path.join(dir, ...item.file.split('/'));
      return fs.existsSync(file) && fs.statSync(file).isFile() ? { item, file } : null;
    },
  };
}

/**
 * Route /api/scale-kit: GET without id = list, GET /api/scale-kit/<id>[?view=1] = file. Everything else (other method, unknown
 * id, path parts) answers 404 or 405 and never reads a file outside the list. Not tied to the "Scale" feature: it is built beforehand.
 * @param {{ reply: (res: any, status: number, body: any) => true, HttpError: any, appDir: string }} deps reply, error class, folder with server.js
 * @returns {(route: { res: any, method: string, action?: string, sub?: string, url: URL }) => boolean}
 */
export function createScaleKitRoute({ reply, HttpError, appDir }) {
  const kit = createScaleKit(() => kitDirectory(appDir));
  return ({ res, method, action, sub, url }) => {
    if (method !== 'GET') throw new HttpError(405, 'Nur lesen');
    if (sub) throw new HttpError(404, 'Datei nicht gefunden');
    if (!action) {
      const { items, ...rest } = kit.list();
      return reply(res, 200, { ...rest, items: items.map(({ id, name, group, inline, size }) => ({ id, name, group, inline: inline === true, size })) });
    }
    const found = kit.find(action);
    if (!found) throw new HttpError(404, 'Datei nicht gefunden');
    res.writeHead(200, kitHeaders(found.item, url.searchParams.get('view') === '1'));
    res.end(fs.readFileSync(found.file));
    return true;
  };
}
