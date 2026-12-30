// Reads flush and prime tower shares from a print file (.gcode.3mf or .gcode), as a stream with a size and a time limit so that
// large files do not block the app. Binary G-code (.bgcode) has no readable moves: not known.
import fs from 'node:fs';
import { parse3mf, zipEntryStream, zipPlateGcodes } from '../util/zip3mf.js';
import { createSlimmer, parseGcode } from './gcode-meta.js';
import { createWasteScanner, sharesFromComment } from './waste-gcode.js';

/** Unpacked G-code read per plate at most (the same limit as for an entry of a 3MF) */
const MAX_GCODE_BYTES = 512 * 1024 * 1024;
/** Time per file at most */
const MAX_SCAN_MS = 60000;
/** A single line longer than this is not G-code */
const MAX_LINE = 1024 * 1024;
/** Print files the app reads */
const MAX_FILE_BYTES = 400 * 1024 * 1024;

/**
 * Limits of one read.
 * @typedef {{ maxBytes?: number, maxMs?: number, stopped?: () => boolean }} Limits
 */

/**
 * Feed a stream of G-code line by line.
 * @param {AsyncIterable<Buffer>} stream
 * @param {(line: string) => void} take
 * @param {Limits} limits
 * @returns {Promise<boolean>} false = stopped at a limit: the shares would be wrong, so they are not known
 */
export async function eachLine(stream, take, { maxBytes = MAX_GCODE_BYTES, maxMs = MAX_SCAN_MS, stopped } = {}) {
  const started = Date.now();
  let rest = '', size = 0;
  for await (const chunk of stream) {
    size += chunk.length;
    if (size > maxBytes || Date.now() - started > maxMs || stopped?.()) return false;
    const lines = (rest + chunk.toString('latin1')).split('\n');
    rest = /** @type {string} */ (lines.pop());
    if (rest.length > MAX_LINE) return false;
    lines.forEach(take);
    await new Promise((resolve) => setImmediate(resolve)); // requests in between get their turn
  }
  if (rest) take(rest);
  return true;
}

/**
 * Shares of the G-code stream: from the moves, or from the line a slim file carries.
 * @param {AsyncIterable<Buffer>} stream
 * @param {Limits} limits
 * @param {(line: string) => void} [also] sees every line
 * @returns {Promise<Record<string, { flush: number, tower: number }>|null>}
 */
async function sharesOfStream(stream, limits, also) {
  const scanner = createWasteScanner();
  let fromComment;
  const complete = await eachLine(stream, (line) => {
    if (line.startsWith(';')) fromComment = sharesFromComment(line) ?? fromComment;
    scanner.line(line);
    also?.(line);
  }, limits);
  if (!complete) return null;
  return fromComment ?? scanner.shares();
}

/** The plate to take: the asked one, else the only one. @param {number[]} plates @param {number|null} wanted @returns {number|null} */
const pickPlate = (plates, wanted) => (wanted && plates.includes(wanted) ? wanted : plates.length === 1 ? plates[0] : null);

/**
 * Filaments and shares of one plate of a 3MF.
 * @param {Buffer} buf
 * @param {string} name
 * @param {number|null} plate
 * @param {Limits} limits
 */
async function read3mf(buf, name, plate, limits) {
  const number = pickPlate(zipPlateGcodes(buf), plate);
  if (number === null) return null;
  const info = parse3mf(buf, name).plates.find((p) => p.index === number);
  const stream = zipEntryStream(buf, `Metadata/plate_${number}.gcode`);
  if (!info || !stream) return null;
  const shares = await sharesOfStream(stream, limits);
  return shares ? { filaments: info.filaments, shares } : null;
}

/**
 * Filaments and shares of a plain G-code file (the filaments from its slicer comments).
 * @param {string} full path
 * @param {string} name
 * @param {Limits} limits
 */
async function readGcode(full, name, limits) {
  const slim = createSlimmer();
  const shares = await sharesOfStream(fs.createReadStream(full), limits, (line) => slim.push(`${line}\n`));
  if (!shares) return null;
  return { filaments: parseGcode(slim.end(), name).plates[0].filaments, shares };
}

/**
 * Filaments of a print file and the shares of flush and prime tower per filament.
 * @param {string} full path of the file
 * @param {number|null} plate plate number (3MF); null = the only one
 * @param {Limits} [limits]
 * @returns {Promise<{ filaments: Record<string, any>[], shares: Record<string, { flush: number, tower: number }> }|null>} null = not known
 */
export async function readWaste(full, plate, limits = {}) {
  try {
    const { size } = await fs.promises.stat(full);
    if (size > MAX_FILE_BYTES) return null;
    if (/\.3mf$/i.test(full)) return await read3mf(await fs.promises.readFile(full), full.split(/[\\/]/).pop() || '', plate, limits);
    if (/\.gcode$/i.test(full)) return await readGcode(full, full.split(/[\\/]/).pop() || '', limits);
    return null;
  } catch { return null; } // unreadable or damaged file: not known
}
