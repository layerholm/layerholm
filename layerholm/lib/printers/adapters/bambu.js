// Bambu Lab on the LAN: MQTT over TLS (port 8883) for the state, FTPS (port 990) for the print file, camera over port 6000/322.
// Thin wrapper around ../bambu.js so that Bambu has the same interface as the other connections.
import fs from 'node:fs';
import path from 'node:path';
import { createBambu, snapshot } from '../bambu.js';
import { ftpsSession } from '../ftps.js';

/**
 * Entry of an FTPS directory listing.
 * @typedef {{ name: string, dir?: boolean, date?: Date|number|null, size?: number }} FtpEntry
 */

/** Comparison name: lower case, without .3mf extension, letters and digits only (of every alphabet). @param {string} name @returns {string} */
const fname = (name) => String(name).toLowerCase().replace(/\.gcode\.3mf$|\.3mf$/i, '').replace(/[^\p{L}\p{N}]+/gu, '');
const SEARCH_DIRS = ['/cache', '/', '/model']; // order of the folders on the SD card

/** Sort order: newest file first. @param {FtpEntry} x @param {FtpEntry} y @returns {number} */
const newest = (x, y) => Number(y.date || 0) - Number(x.date || 0);

/**
 * .3mf files of a folder with the full path.
 * @param {{ list: (dir: string) => Promise<FtpEntry[]> }} ses
 * @param {string} dir
 * @returns {Promise<Array<FtpEntry & { path: string }>>}
 */
async function list3mfIn(ses, dir) {
  const files = await ses.list(dir);
  return files.filter((f) => !f.dir && /\.3mf$/i.test(f.name)).map((f) => ({ ...f, path: `${dir === '/' ? '' : dir}/${f.name}` }));
}

/**
 * All .3mf files in the search folders (one after another, one FTPS session).
 * @param {{ list: (dir: string) => Promise<FtpEntry[]> }} ses
 * @returns {Promise<Array<FtpEntry & { path: string }>>}
 */
async function list3mfFiles(ses) {
  const cands = [];
  for (const d of SEARCH_DIRS) cands.push(...await list3mfIn(ses, d));
  return cands;
}

/**
 * Newest file with exactly the job name, otherwise the newest whose name begins with it (or vice versa).
 * @param {Array<FtpEntry & { path: string }>} cands
 * @param {string} want comparison name of the job
 * @returns {(FtpEntry & { path: string })|undefined}
 */
function pickFile(cands, want) {
  if (!want) return undefined;
  return cands.filter((f) => fname(f.name) === want).sort(newest)[0]
    || cands.filter((f) => fname(f.name) && (fname(f.name).startsWith(want) || want.startsWith(fname(f.name)))).sort(newest)[0];
}

/**
 * Free local file name: "part.gcode.3mf", "part (1).gcode.3mf" …
 * @param {string} dir
 * @param {string} name
 * @returns {string} full path
 */
function freeLocalPath(dir, name) {
  const clean = path.basename(name).replace(/[\\/:*?"<>|]/g, '_');
  let local = path.join(dir, clean);
  for (let i = 1; fs.existsSync(local); i++) local = path.join(dir, clean.replace(/(\.gcode)?\.3mf$/i, ` (${i})$&`));
  return local;
}

/**
 * Bambu connection with the same interface as the other printers (state, camera, print file via FTPS).
 * @param {{ getConfig: () => object, onReport?: (raw: any) => void, log?: Console }} deps
 * @returns {object} connection (start, stop, restart, live, raw, fetchFile, snapshot)
 */
export function createBambuAdapter({ getConfig, onReport, log = console }) {
  const b = createBambu({ getConfig, onReport, log });
  return {
    ...b,
    live: () => ({ ...b.live(), iface: 'bambu' }),
    snapshot: () => snapshot(getConfig()),
    /**
     * Finds the matching .3mf on the SD card (/cache, /, /model) and downloads it into dir.
     * @param {{ name: string }} job job (name as reported by the printer)
     * @param {string} dir target folder
     * @returns {Promise<string>} file name in the target folder
     */
    async fetchFile(job, dir) {
      const cfg = getConfig();
      let ses = null;
      try {
        ses = await ftpsSession({ host: cfg.ip, pass: cfg.code });
        const want = fname(job.name);
        const cands = await list3mfFiles(ses);
        const pick = pickFile(cands, want);
        if (!pick) throw new Error(`Keine passende Datei für „${job.name}“ auf dem Drucker gefunden (${cands.length} .3mf-Dateien gesehen)`);
        const local = freeLocalPath(dir, pick.name);
        const size = await ses.download(pick.path, local);
        if (size < Number(pick.size)) { // the printer closed early and still said "done": a cut file must not be booked
          fs.rmSync(local, { force: true });
          throw new Error(`Die Datei kam nur zum Teil an (${size} von ${pick.size} Byte). Die App holt sie noch einmal`);
        }
        log.log(`Drucker: Datei ${pick.path} geholt → ${path.basename(local)}`);
        return path.basename(local);
      } finally {
        if (ses) await ses.close();
      }
    },
  };
}
/**
 * Returns true if IP, serial number and access code are entered.
 * @param {{ ip?: string, serial?: string, code?: string }} c printer settings
 * @returns {boolean} true if IP, serial number and access code are entered
 */
export const isConfigured = (c) => !!(c.ip && c.serial && c.code);
