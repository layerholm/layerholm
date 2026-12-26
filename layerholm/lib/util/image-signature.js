// Check the image signature: what goes to the browser (or into a message) as an image must really be an image at the file head.
// Background (audit run 4, M2): a tampered printer can report any camera address (internal pages too). The
// adapters (lib/printers/adapters/) fetch the response; here, outside the adapters, only something with a real
// JPEG/PNG/WebP/GIF signature and at most 10 MB is delivered. The signature decides the content type, not the remote side.

/** Largest camera image that is passed on */
export const MAX_CAMERA_IMAGE_BYTES = 10 * 1024 * 1024;
/** Neutral message – says nothing about what the remote side delivered instead */
export const NO_IMAGE_TEXT = 'Die Kamera hat kein gültiges Bild geliefert';
const PNG_SIGNATURE = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
const MIN_HEAD_BYTES = 12;

/** Image type at the file head (magic bytes). @param {Buffer|Uint8Array|null|undefined} buf @returns {'image/jpeg'|'image/png'|'image/webp'|'image/gif'|null} */
export function imageKind(buf) {
  if (!buf || buf.length < MIN_HEAD_BYTES) return null;
  const b = Buffer.from(buf.buffer, buf.byteOffset, buf.byteLength);
  if (b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return 'image/jpeg';
  if (b.subarray(0, PNG_SIGNATURE.length).equals(PNG_SIGNATURE)) return 'image/png';
  if (b.toString('latin1', 0, 4) === 'RIFF' && b.toString('latin1', 8, 12) === 'WEBP') return 'image/webp';
  if (/^GIF8[79]a$/.test(b.toString('latin1', 0, 6))) return 'image/gif';
  return null;
}

/** Error "not a valid image" (neutral, with a marker for the route: 502). @returns {Error & { notImage: true }} */
const noImage = () => Object.assign(new Error(NO_IMAGE_TEXT), { notImage: /** @type {true} */ (true) });

/**
 * Check a camera image: real image signature and at most MAX_CAMERA_IMAGE_BYTES.
 * @param {unknown} buf response of the adapter
 * @returns {{ image: Buffer, typ: string }}
 * @throws {Error} neutral message (notImage = true) if it is not an image or too large
 */
export function cameraImageCheck(buf) {
  if (!Buffer.isBuffer(buf) || buf.length > MAX_CAMERA_IMAGE_BYTES) throw noImage();
  const type = imageKind(buf);
  if (!type) throw noImage();
  return { image: buf, typ: type };
}
