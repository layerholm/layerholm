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
export const fname = (name) => String(name).toLowerCase().replace(/\.gcode\.3mf$|\.3mf$/i, '').replace(/[^\p{L}\p{N}]+/gu, '');
const SEARCH_DIRS = ['/cache', '/', '/model']; // order of the folders on the SD card

/** Sort order: newest file first. @param {FtpEntry} x @param {FtpEntry} y @returns {number} */
const newest = (x, y) => Number(y.date || 0) - Number(x.date || 0);

/** Folder names the diagnosis may show as they are; a folder a person named is only counted. */
const KNOWN_FOLDERS = ['cache', 'model', 'timelapse', 'ipcam', 'image', 'logger', 'recorder', 'corelogger', 'sdcard', 'usb', 'internal', 'udisk', 'verify_job'];

/**
 * What one search folder held, for the diagnosis: names of known folders and counts, no file names.
 * @param {string} dir
 * @param {FtpEntry[]} entries
 * @returns {{ folder: string, files: number, threemf: number, subfolders: string[], other_subfolders: number }}
 */
function folderSummary(dir, entries) {
  const files = entries.filter((f) => !f.dir), dirs = entries.filter((f) => f.dir).map((f) => f.name);
  const known = dirs.filter((n) => KNOWN_FOLDERS.includes(n.toLowerCase()));
  return { folder: dir, files: files.length, threemf: files.filter((f) => /\.3mf$/i.test(f.name)).length, subfolders: known, other_subfolders: dirs.length - known.length };
}

/**
 * All .3mf files in the search folders (one after another, one FTPS session), and what each folder held.
 * @param {{ list: (dir: string) => Promise<FtpEntry[]> }} ses
 * @returns {Promise<{ cands: Array<FtpEntry & { path: string }>, folders: ReturnType<typeof folderSummary>[] }>}
 */
async function list3mfFiles(ses) {
  const cands = [], folders = [];
  for (const dir of SEARCH_DIRS) {
    const entries = await ses.list(dir);
    folders.push(folderSummary(dir, entries));
    cands.push(...entries.filter((f) => !f.dir && /\.3mf$/i.test(f.name)).map((f) => ({ ...f, path: `${dir === '/' ? '' : dir}/${f.name}` })));
  }
  return { cands, folders };
}

/**
 * Why there is no print file and what the person can do. The advice comes first: the text is cut to a fixed length.
 * FTPS serves the SD card or USB stick only, not the internal storage (sources in the handbook note of this feature).
 * @param {string} name job name as the printer reports it
 * @param {number} seen number of .3mf files found
 * @returns {string}
 */
function notFoundText(name, seen) {
  const advice = 'Die App liest nur die SD-Karte oder den USB-Stick des Druckers, nicht den internen Speicher. ';
  if (!seen) return `${advice}Dort liegt keine .3mf-Datei. Stecke eine Karte oder einen Stick ein und wähle beim Senden im Slicer den externen Speicher.`;
  return `${advice}Keine passende Datei unter ${seen} .3mf-Dateien. Wähle beim Senden im Slicer den externen Speicher. Gesucht: „${name}“`;
}

/** Why there is no file although the name is there: every one of them belonged to another print (lib/printing/print-file-check.js). */
export const ONLY_OTHER_FILE = 'Auf dem Drucker liegt nur eine andere Datei mit diesem Namen. Trag das Gewicht ein oder wähl die Datei aus.';

/** A file on the printer, told apart from a later one of the same name. @param {FtpEntry & { path: string }} f @returns {string} */
const remoteId = (f) => `${f.path}|${f.size}|${Number(f.date || 0)}`;

/**
 * The file of the job that is not known to belong to another print.
 * @param {Array<FtpEntry & { path: string }>} cands
 * @param {{ name: string, skip?: string[] }} job
 * @returns {FtpEntry & { path: string }}
 */
function jobFile(cands, job) {
  const want = fname(job.name), skip = job.skip || [];
  const pick = pickFile(cands.filter((f) => !skip.includes(remoteId(f))), want);
  if (pick) return pick;
  throw new Error(pickFile(cands, want) ? ONLY_OTHER_FILE : notFoundText(job.name, cands.length));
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
  /** @type {{ time: string, folders: object[] }|null} folders of the last search for a print file (diagnosis) */
  let lastSearch = null;
  return {
    ...b,
    fileSearch: () => lastSearch,
    live: () => ({ ...b.live(), iface: 'bambu' }),
    snapshot: () => snapshot(getConfig()),
    /**
     * Finds the matching .3mf on the SD card (/cache, /, /model) and downloads it into dir.
     * @param {{ name: string, skip?: string[], picked?: string }} job job (name as reported by the printer); skip = files not to take,
     *   picked is set to the one taken
     * @param {string} dir target folder
     * @returns {Promise<string>} file name in the target folder
     */
    async fetchFile(job, dir) {
      const cfg = getConfig();
      let ses = null;
      try {
        ses = await ftpsSession({ host: cfg.ip, pass: cfg.code });
        const { cands, folders } = await list3mfFiles(ses);
        lastSearch = { time: new Date().toISOString(), folders };
        const pick = jobFile(cands, job);
        job.picked = remoteId(pick);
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
