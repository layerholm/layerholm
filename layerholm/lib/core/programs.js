// Find external programs (Python, Tesseract, ffmpeg) safely: audit run 7, A2-710, like windowsPowershell in util.js (A2-24);
// one rule for all (concept 01.12., B3: before, two modules with different order).
// On Windows, libuv looks for a name without a path first in the working folder, then in PATH: a
// `python3.exe` or `ffmpeg.exe` placed there would run with the rights of the service. That is why only full paths are used on Windows:
//   1. own path from the environment variable (LAYERHOLM_PYTHON, LAYERHOLM_TESSERACT, LAYERHOLM_FFMPEG; the earlier names still apply), only if complete and present
//   2. the known installation places (Program Files folder, user programs, py launcher, Chocolatey, WinGet), newest first
//   3. last the name, resolved via the absolute folders in PATH (never `.`, never relative entries, .exe only)
// On Linux: own path from the environment variable or the name without a path (python3, tesseract, ffmpeg), searched via PATH.
// Platform, environment and file access can be passed in, so the search order is testable on any system.
import fs from 'node:fs';
import path from 'node:path';
import { spawn } from 'node:child_process';

/**
 * @typedef {{ platformName?: string, env?: Record<string, string|undefined>, exists?: (p: string) => boolean,
 *   listFolder?: (p: string) => string[] }} RunEnvironment
 * @typedef {{ variable: string, name: string, windowsNames: string[], windowsPlaces: (env: Record<string, string|undefined>,
 *   listFolder: (p: string) => string[]) => string[] }} ProgramKind
 */

const WIN = path.win32;
/** Python folder like `Python312` or `Python311-32`; the number after `Python3` is the minor version */
const PYTHON_FOLDER = /^Python3(\d+)(?:-32)?$/i;
/** Standard program folders in case the environment variable is missing (service without profile) */
const PROGRAMS_STANDARD = 'C:\\Program Files';
const PROGRAM_DATA_STANDARD = 'C:\\ProgramData';
const WINDOWS_STANDARD = 'C:\\Windows';
/** full Windows path: drive with root (C:\…) or network path (\\server\…), not `.`, `bin`, `\bin` or `C:bin` */
const FULL_PATH = /^(?:[a-z]:[\\/]|\\\\)/i;

/**
 * Read the folder content; if the folder is missing, the list is empty.
 * @param {string} folder path
 * @returns {string[]} names of the entries
 */
function folderRead(folder) {
  try { return fs.readdirSync(folder); } catch { return []; /* folder missing, so there is nothing there */ }
}

/**
 * Program Files folders (64 and 32 bit), without duplicates.
 * @param {Record<string, string|undefined>} env environment
 * @returns {string[]} folders
 */
const programFolder = (env) => [...new Set([env.ProgramFiles || PROGRAMS_STANDARD, env.ProgramW6432, env['ProgramFiles(x86)']].flatMap((o) => (o ? [o] : [])))];

/**
 * Python installations under a folder, newest minor version first.
 * @param {string} base e.g. C:\Program Files
 * @param {(p: string) => string[]} folderContent read a folder
 * @returns {string[]} paths to python.exe
 */
function pythonUnder(base, folderContent) {
  const hit = folderContent(base).map((n) => ({ n, m: PYTHON_FOLDER.exec(n) })).filter((t) => t.m);
  hit.sort((a, b) => Number(b.m?.[1]) - Number(a.m?.[1]));
  return hit.map((t) => WIN.join(base, t.n, 'python.exe'));
}

/**
 * Known Python places on Windows: installation for all users, then for the user, then the py launcher.
 * @param {Record<string, string|undefined>} env environment
 * @param {(p: string) => string[]} folderContent read a folder
 * @returns {string[]} paths (not yet checked)
 */
function pythonPlaces(env, folderContent) {
  const user = env.LOCALAPPDATA ? WIN.join(env.LOCALAPPDATA, 'Programs', 'Python') : '';
  return [...programFolder(env).flatMap((o) => pythonUnder(o, folderContent)), ...(user ? pythonUnder(user, folderContent) : []),
    WIN.join(env.SystemRoot || WINDOWS_STANDARD, 'py.exe'), ...(user ? [WIN.join(user, 'Launcher', 'py.exe')] : [])];
}

/**
 * Known Tesseract places on Windows (installer of UB Mannheim: for all users or for the user only).
 * @param {Record<string, string|undefined>} env environment
 * @returns {string[]} paths (not yet checked)
 */
function tesseractPlaces(env) {
  const user = env.LOCALAPPDATA ? [WIN.join(env.LOCALAPPDATA, 'Programs', 'Tesseract-OCR', 'tesseract.exe')] : [];
  return [...programFolder(env).map((o) => WIN.join(o, 'Tesseract-OCR', 'tesseract.exe')), ...user];
}

/** Python for the mail evaluation (ai/bridge.py, needs 3.9+) */
export const PYTHON = /** @type {ProgramKind} */ ({ variable: 'LAYERHOLM_PYTHON', name: 'python3', windowsNames: ['python3', 'python', 'py'], windowsPlaces: pythonPlaces });
/** Tesseract for the text recognition of the receipts */
export const TESSERACT = /** @type {ProgramKind} */ ({
  variable: 'LAYERHOLM_TESSERACT', name: 'tesseract', windowsNames: ['tesseract'], windowsPlaces: tesseractPlaces });

/**
 * Resolve names via the absolute folders in PATH (Windows); relative entries and `.` do not count.
 * @param {string[]} names program names without extension
 * @param {Record<string, string|undefined>} env environment
 * @param {(p: string) => boolean} givesEs does the file exist?
 * @returns {string[]} existing paths
 */
function imPath(names, env, givesEs) {
  const folder = String(env.Path ?? env.PATH ?? '').split(';').map((o) => o.trim().replace(/^"(.*)"$/, '$1')).filter((o) => FULL_PATH.test(o));
  return names.flatMap((n) => folder.map((o) => WIN.join(o, `${n}.exe`))).filter(givesEs);
}

/**
 * Candidates for a program in search order. On Windows only existing, full paths (never the working folder);
 * the list can be empty. On Linux the name as before.
 * @param {ProgramKind} kind PYTHON or TESSERACT
 * @param {RunEnvironment} [u] platform, environment and file access (default: this machine)
 * @returns {string[]} candidates
 */
export function programCandidates(kind, u = {}) {
  const { platformName = process.platform, env = process.env, exists: givesEs = fs.existsSync, listFolder: folderContent = folderRead } = u;
  const own = String(env[kind.variable] || '').trim();
  if (platformName !== 'win32') return [own || kind.name];
  // Windows: the own path only if complete and present, a bare name would be searched in the working folder again
  const ownOk = FULL_PATH.test(own) && givesEs(own) ? [own] : [];
  const fixed = kind.windowsPlaces(env, folderContent).filter(givesEs);
  return [...new Set([...ownOk, ...fixed, ...imPath(kind.windowsNames, env, givesEs)])];
}

/**
 * Fixed installation places of ffmpeg on Windows (Program Files folder, Chocolatey, WinGet for all users).
 * @param {Record<string, string|undefined>} env environment
 * @returns {string[]} paths (not yet checked)
 */
function ffmpegPlaces(env) {
  const programs = programFolder(env), data = env.ProgramData || PROGRAM_DATA_STANDARD;
  return [...programs.map((o) => WIN.join(o, 'ffmpeg', 'bin', 'ffmpeg.exe')), WIN.join(data, 'chocolatey', 'bin', 'ffmpeg.exe'),
    ...programs.map((o) => WIN.join(o, 'WinGet', 'Links', 'ffmpeg.exe'))];
}
/** ffmpeg for the camera image (port 322) and time-lapse */
export const FFMPEG = /** @type {ProgramKind} */ ({
  variable: 'LAYERHOLM_FFMPEG', name: 'ffmpeg', windowsNames: ['ffmpeg'], windowsPlaces: ffmpegPlaces });
/** Environment variable for an own full path to ffmpeg */
export const FFMPEG_VARIABLE = FFMPEG.variable;

/**
 * Call for ffmpeg: the first candidate (on Windows an existing full path) or null if it is missing on Windows.
 * @param {RunEnvironment} [u] for tests
 * @returns {string|null}
 */
export const ffmpegProgram = (u = {}) => programCandidates(FFMPEG, u)[0] || null;

/** Error text if ffmpeg is missing */
export const FFMPEG_MISSING = 'ffmpeg fehlt. Im Container „apt install -y ffmpeg“ ausführen, unter Windows nach „C:\\Program Files\\ffmpeg\\bin“ '
  + `installieren (oder den vollständigen Pfad in ${FFMPEG_VARIABLE} setzen)`;

/**
 * Start ffmpeg; if it is missing, it throws like a missing program (code ENOENT, text FFMPEG_MISSING).
 * @param {string[]} args
 * @param {import('node:child_process').SpawnOptions} options
 * @returns {import('node:child_process').ChildProcessWithoutNullStreams} streams as the caller requests them in stdio
 */
export function ffmpegStart(args, options) {
  const program = ffmpegProgram();
  if (!program) throw Object.assign(new Error(FFMPEG_MISSING), { code: 'ENOENT' });
  return /** @type {import('node:child_process').ChildProcessWithoutNullStreams} */ (spawn(program, args, { windowsHide: true, ...options }));
}
