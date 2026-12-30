// Loads files for the update helper: only the allowed protocol (also after a redirect), a size limit and a time limit.
import fs from 'node:fs';
import { Readable } from 'node:stream';

const REDIRECTS_MAX = 5;
const TIMEOUT_MS = 15 * 60 * 1000;
const REDIRECT_CODES = new Set([301, 302, 303, 307, 308]);

/** The answer after following redirects by hand. @param {string} url @param {string} protocol @param {AbortSignal} signal @returns {Promise<Response>} */
async function opened(url, protocol, signal) {
  let address = new URL(url);
  for (let i = 0; i <= REDIRECTS_MAX; i++) {
    if (address.protocol !== protocol) throw new Error('Protocol not allowed');
    const answer = await fetch(address, { redirect: 'manual', signal, headers: { 'User-Agent': 'Layerholm-Update-Helper' } });
    if (answer.ok && answer.body) return answer;
    await answer.body?.cancel();
    const next = answer.headers.get('location');
    if (!REDIRECT_CODES.has(answer.status) || !next) throw new Error(`Answer ${answer.status}`);
    address = new URL(next, address);
  }
  throw new Error('Too many redirects');
}

/**
 * Load an address into a new file.
 * @param {string} url
 * @param {string} file must not exist yet
 * @param {number} max largest size in bytes
 * @param {string} protocol 'https:'
 * @returns {Promise<void>}
 * @throws {Error} for any answer but a complete one within the limits
 */
export async function download(url, file, max, protocol) {
  const answer = await opened(url, protocol, AbortSignal.timeout(TIMEOUT_MS));
  const out = fs.openSync(file, 'wx');
  let size = 0;
  try {
    for await (const part of Readable.fromWeb(/** @type {any} */ (answer.body))) {
      size += part.length;
      if (size > max) throw new Error('Larger than allowed');
      fs.writeSync(out, part);
    }
  } finally { fs.closeSync(out); }
}
