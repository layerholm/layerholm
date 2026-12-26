// Shared sandbox of the draft checks of the guest page (ui-fixes-app.test.mjs and l11-integration-legacy.test.mjs).
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { webcrypto } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { cut } from './browser-source.mjs';

const GATEWAY = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..', 'layerholm', 'gateway', 'public');
/**
 * The text of a file of the gateway page folder.
 * @param {string} file
 * @returns {string}
 */
export const source = (file) => fs.readFileSync(path.join(GATEWAY, file), 'utf8');

/**
 * The draft functions of guest-new.js (and, on request, the old-draft file legacy/draft-old.js) in a small sandbox.
 * @param {boolean} [withOldDraft] also load legacy/draft-old.js
 * @returns {{ f: any, storage: Record<string, string> }}
 */
export function draftTools(withOldDraft = false) {
  const t = source('guest-new.js');
  const names = ['GUEST_REQUEST_BYTES', 'GUEST_HEX', 'GUEST_REQUEST_FORM', 'GUEST_DRAFT'];
  const consts = names.map((n) => t.match(new RegExp(`const ${n} = [^\\n]*\\n`))[0]).join('') + (withOldDraft ? source('legacy/draft-old.js') : '');
  const imagesOnSource = cut(source('guest-image.js'), 'function guestImagesOn');
  const functions = ['guestRequestId', 'guestEmptyDraft', 'guestDraftRead', 'guestLocalDay', 'guestBody'].map((n) => cut(t, `function ${n}`)).join('\n');
  const code = `${consts}let guestE = null, guestOpt = {};\n${imagesOnSource}\n${functions}\n`
    + '({ empty: guestEmptyDraft, read: guestDraftRead, payload: (e) => { guestE = e; return guestBody(); } })';
  /** @type {Record<string, string>} */
  const storage = {};
  const f = vm.runInNewContext(code, { crypto: webcrypto, sessionStorage: { getItem: (k) => storage[k] ?? null } });
  return { f, storage };
}
