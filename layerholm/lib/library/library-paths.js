// Folders on disk for the model library: search recursively for files, check paths before a folder is
// linked, taken over or chosen as the new storage location, with hints depending on where Layerholm runs.
import fs from 'node:fs';
import path from 'node:path';

/** Folders that are never searched: hidden ones, recycle bins and system folders of NAS and Windows */
const SKIP_DIR = /^(\.|#recycle$|@eaDir$|\$RECYCLE\.BIN$|System Volume Information$)/i;
/** go at most this deep into subfolders (protects against endless links) */
const MAX_WALK_DEPTH = 20;
const DEFAULT_MAX_FILES = 200000;

/** @typedef {{ full: string, name: string, rel: string }} FoundFile full = path, rel = subfolder relative to the root ('' = root) */

/** Where does the app run? For hints: it can open network drives itself only on Windows. @returns {'windows'|'ha'|'docker'|'linux'} */
export function detectPlatform() {
  if (process.platform === 'win32') return 'windows';
  if (process.env.SUPERVISOR_TOKEN || fs.existsSync('/data/options.json')) return 'ha';
  return fs.existsSync('/.dockerenv') || fs.existsSync('/run/.containerenv') ? 'docker' : 'linux';
}

/**
 * All files under root (recursively), without hidden and system folders.
 * @param {string} root
 * @param {((name: string) => boolean)|null} [skipTop] top-level folders that are skipped
 * @param {number} [max] at most this many files
 * @returns {Promise<FoundFile[]>}
 */
export async function walkModels(root, skipTop = null, max = DEFAULT_MAX_FILES) {
  const out = [];
  /**
   * Read one folder and descend into subfolders.
   * @param {string} dir
   * @param {string} rel path relative to the root
   * @param {number} depth
   * @returns {Promise<void>}
   */
  const walk = async (dir, rel, depth) => {
    if (depth > MAX_WALK_DEPTH || out.length >= max) return;
    let list = [];
    try { list = await fs.promises.readdir(dir, { withFileTypes: true }); } catch { return; } // not readable: skip the folder
    for (const d of list) {
      if (SKIP_DIR.test(d.name)) continue;
      if (d.isFile()) out.push({ full: path.join(dir, d.name), name: d.name, rel });
      if (!d.isDirectory() || (depth === 0 && skipTop && skipTop(d.name))) continue;
      await walk(path.join(dir, d.name), rel ? `${rel}/${d.name}` : d.name, depth + 1);
    }
  };
  await walk(root, '', 0);
  return out;
}

/** Is path a inside b (or equal to b)? @param {string} a @param {string} b @returns {boolean} */
export const isInside = (a, b) => {
  const r = path.relative(b, a);
  return r === '' || (!r.startsWith('..') && !path.isAbsolute(r));
};

/** How to make a network-drive folder reachable for Layerholm, depending on the platform */
const NETWORK_SHARE_HINTS = {
  docker: 'Den Ordner in der docker-compose.yml als Volume einhängen und den Pfad im Container angeben (z. B. /modelle).',
  ha: 'In Home Assistant unter Einstellungen › System › Speicher das Netzlaufwerk einbinden („Share“) und dann /share/… angeben.',
  linux: 'Den Ordner in Proxmox als Einhängepunkt an den Container geben (Anleitung, Kapitel „Modell-Bibliothek“) und den Pfad im Container angeben, '
    + 'z. B. /mnt/modelle.',
};
const PLATFORM_NAMES = { docker: 'im Docker-Container', ha: 'als Home-Assistant-Add-on', linux: 'im Linux-Container' };

/** Message: network-drive path (\\server\share) outside Windows. @param {string} platform @returns {string} */
const networkShareMessage = (platform) => `Netzlaufwerke (\\\\server\\freigabe) kann Layerholm ${PLATFORM_NAMES[platform] || PLATFORM_NAMES.linux} nicht selbst öffnen. `
  + `${NETWORK_SHARE_HINTS[platform] || NETWORK_SHARE_HINTS.linux}`;

/**
 * Check whether Layerholm can write into the folder (creates it if needed).
 * @param {string} dir
 * @param {import('../core/types.js').HttpErrorClass} HttpError
 * @returns {void}
 */
function checkWritable(dir, HttpError) {
  try {
    fs.mkdirSync(dir, { recursive: true });
    const testFile = path.join(dir, `.layerholm-test-${Date.now()}`);
    fs.writeFileSync(testFile, 'x');
    fs.unlinkSync(testFile);
  } catch (e) { throw new HttpError(400, `In ${dir} kann Layerholm nicht schreiben: ${e.message}`); }
}

/**
 * Check a path before a folder is linked, taken over or chosen as storage.
 * @param {unknown} input path as entered
 * @param {{ write?: boolean }} options write = the folder must be writable (it may still be missing then)
 * @param {{ HttpError: import('../core/types.js').HttpErrorClass, platform: string }} env
 * @returns {string} absolute path
 */
export function checkFolderPath(input, { write = false }, { HttpError, platform }) {
  const v = String(input || '').trim().replace(/(?<![/\\])[/\\]+$/, '') || String(input || '').trim();
  if (!v) throw new HttpError(400, 'Ordner fehlt');
  const unc = /^\\\\[^\\]+\\[^\\]+/.test(v);
  if (unc && platform !== 'windows') throw new HttpError(400, networkShareMessage(platform));
  if (!path.isAbsolute(v)) {
    throw new HttpError(400, platform === 'windows' ? 'Gib den vollen Pfad an, z. B. D:\\Modelle oder \\\\nas\\3d' : 'Gib den vollen Pfad an, z. B. /mnt/modelle');
  }
  let st;
  try { st = fs.statSync(v); } catch { if (!write) throw new HttpError(400, `Ordner nicht gefunden oder kein Zugriff: ${v}`); }
  if (st && !st.isDirectory()) throw new HttpError(400, `Das ist kein Ordner: ${v}`);
  if (write) checkWritable(v, HttpError);
  else {
    try { fs.readdirSync(v); } catch (e) { throw new HttpError(400, `Ordner nicht lesbar: ${e.message}`); }
  }
  return path.resolve(v);
}
