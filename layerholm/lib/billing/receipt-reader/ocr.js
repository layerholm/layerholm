// Text recognition (OCR) for photos and scanned receipts with Tesseract – only if it is installed on the machine
// (install.sh: tesseract-ocr + German language data, Docker: tesseract-ocr + tesseract-ocr-data-deu). On Windows
// it is usually missing; then status() reports it as unavailable and the receipt reader skips this stage.
// Call: tesseract <image> - -l deu+eng (text to stdout), via execFile with a time limit and bounded output.
// Lookup via lib/core/programs.js: on Windows only fixed locations and absolute PATH folders, never the working folder (audit run 7, A2-710).
// Own path: environment variable LAYERHOLM_TESSERACT (e.g. C:\Program Files\Tesseract-OCR\tesseract.exe);
// if it ends in .js/.mjs, it runs with Node (wrapper scripts, tests).
import { monoMs } from '../../util/clock.js';
import { execFile } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { programCandidates, TESSERACT } from '../../core/programs.js';
import { imageSize, OCR_MAX_PIXEL } from './image-size.js';

/** @typedef {{ available: boolean, version: string|null, langs: string[], cmd: string|null }} OcrStatus */

/** Recognising one image takes up to a minute on weak hardware (Raspberry Pi) */
const OCR_TIMEOUT_MS = 90000;
const PROBE_TIMEOUT_MS = 8000;
/** how long the result of the Tesseract lookup is valid (then look again – e.g. freshly installed) */
const STATUS_TTL_MS = 10 * 60 * 1000;
const MAX_OUTPUT_BYTES = 2 * 1024 * 1024;
const MAX_IMAGE_BYTES = 20 * 1024 * 1024;
const WANTED_LANGS = ['deu', 'eng'];
const IMAGE_EXT = /^(jpg|png|webp|pnm|tif)$/;
/** at most this many jobs in the queue (the running one counts); every waiting job holds its image in memory */
const OCR_QUEUE_MAX = 5;
const MEGA = 1_000_000;

let cached = /** @type {{ at: number, status: OcrStatus }|null} */ (null);
/** only one recognition at a time – Tesseract uses all cores, two runs noticeably slow down the server */
let queue = Promise.resolve();
/** Jobs that are running or waiting */
let running = 0;

/**
 * Run a program (text output, time limit, bounded output).
 * @param {string} cmd
 * @param {string[]} args
 * @param {number} timeoutMs
 * @returns {Promise<{ stdout: string, stderr: string }>}
 */
function run(cmd, args, timeoutMs) {
  const viaNode = /\.(m?js)$/i.test(cmd);
  const file = viaNode ? process.execPath : cmd;
  const argv = viaNode ? [cmd, ...args] : args;
  return new Promise((resolve, reject) => {
    execFile(file, argv, { timeout: timeoutMs, maxBuffer: MAX_OUTPUT_BYTES, windowsHide: true, encoding: 'utf8' }, (err, stdout, stderr) => {
      if (err) reject(err); else resolve({ stdout: String(stdout), stderr: String(stderr) });
    });
  });
}

/**
 * Returns candidates for the program, in this order.
 * @returns {string[]} candidates for the program, in this order
 */
function candidates() {
  return programCandidates(TESSERACT);
}

/** Languages from "tesseract --list-langs" (the first line is a heading). @param {string} text @returns {string[]} */
const parseLangs = (text) => text.split(/\r?\n/).slice(1).map((l) => l.trim()).filter((l) => /^[\w_+-]{2,30}$/.test(l));

/** Check one program: version and languages. @param {string} cmd @returns {Promise<OcrStatus|null>} */
async function probe(cmd) {
  try {
    const versionOut = await run(cmd, ['--version'], PROBE_TIMEOUT_MS);
    const m = /tesseract\s+v?([\d.]+\S*)/i.exec(`${versionOut.stdout}\n${versionOut.stderr}`);
    const langsOut = await run(cmd, ['--list-langs'], PROBE_TIMEOUT_MS);
    return { available: !!m, version: m ? m[1] : null, langs: parseLangs(`${langsOut.stdout}\n${langsOut.stderr}`.trim()), cmd };
  } catch { return null; }
}

/**
 * Is Tesseract there? (The result is remembered for a few minutes.)
 * @param {boolean} [fresh=false] search again
 * @returns {Promise<OcrStatus>}
 */
export async function ocrStatus(fresh = false) {
  if (!fresh && cached && monoMs() - cached.at < STATUS_TTL_MS) return cached.status;
  let status = { available: false, version: null, langs: [], cmd: null };
  for (const cmd of candidates()) {
    const s = await probe(cmd);
    if (s && s.available) { status = s; break; }
  }
  cached = { at: monoMs(), status };
  return status;
}

/**
 * Returns "deu+eng" – whichever of them is installed, otherwise the first available language.
 * @param {OcrStatus} status
 * @returns {string} "deu+eng" – whichever of them is installed, otherwise the first available language
 */
function longArg(status) {
  const have = WANTED_LANGS.filter((l) => status.langs.includes(l));
  return (have.length ? have : status.langs.filter((l) => l !== 'osd').slice(0, 1)).join('+') || 'eng';
}

/**
 * Have an image recognised. The image briefly lands in its own temp folder (Tesseract reads files) and is deleted afterwards.
 * @param {Buffer} image
 * @param {string} ext jpg | png | webp | pnm
 * @param {{ timeoutMs?: number }} [opts]
 * @returns {Promise<string>} recognized text
 * @throws {Error} if Tesseract is missing, takes too long or fails
 */
export async function recognize(image, ext, { timeoutMs = OCR_TIMEOUT_MS } = {}) {
  const status = await ocrStatus();
  if (!status.available) throw new Error('Texterkennung nicht installiert');
  if (image.length > MAX_IMAGE_BYTES || !IMAGE_EXT.test(ext)) throw new Error('Bild für die Texterkennung zu groß oder unbekannt');
  sizeCheck(image, ext);
  if (running >= OCR_QUEUE_MAX) throw new Error('Texterkennung ausgelastet. Gleich noch einmal versuchen');
  running++;
  const job = queue.then(() => runOnce(status, image, ext, timeoutMs));
  queue = job.catch(() => undefined).then(() => { running--; }); // the caller gets the error via job – the queue keeps running
  return job;
}

/**
 * Reject an image with huge dimensions (dimensions from the header; if the header is not readable, Tesseract decides).
 * @param {Buffer} image
 * @param {string} ext
 * @returns {void}
 * @throws {Error} if the image has more than OCR_MAX_PIXEL pixels
 */
function sizeCheck(image, ext) {
  const mass = imageSize(image, ext);
  if (mass && mass.w * mass.h > OCR_MAX_PIXEL) throw new Error(`Bild für die Texterkennung zu groß (${mass.w} × ${mass.h}, höchstens ${OCR_MAX_PIXEL / MEGA} Megapixel)`);
}

/** One run of Tesseract. @param {OcrStatus} status @param {Buffer} image @param {string} ext @param {number} timeoutMs @returns {Promise<string>} */
async function runOnce(status, image, ext, timeoutMs) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'layerholm-ocr-'));
  try {
    const file = path.join(dir, `beleg.${ext}`);
    fs.writeFileSync(file, image);
    const out = await run(status.cmd, [file, '-', '-l', longArg(status)], timeoutMs);
    return out.stdout;
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
}
