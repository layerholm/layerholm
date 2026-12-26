// Guest routes for files (M4): POST /api/files (loose file, still without a wish), DELETE /api/files/<id>, POST and DELETE /api/wishes/<ref>/file.
// Entry: fileRoute(c, account, files, path, method) → true if the path belongs here and was answered. Called by guest-api.js after the session is checked.
// The body of an upload is the raw data of the file (application/octet-stream), the file name is in the query "name".
import { checkOrigin, checkUploadAccess, sendJson } from './http-helpers.js';

const LOOSE = /^\/api\/files(?:\/([0-9a-f]{16}))?$/;
const OF_WISH = /^\/api\/wishes\/([a-z0-9]{1,40})\/file$/;

/**
 * Handle a file route.
 * @param {any} c context of the guest interface (req, res)
 * @param {any} account signed-in account (from the session)
 * @param {ReturnType<typeof import('./files.js').createFiles>} files
 * @param {string} path
 * @param {string} method
 * @returns {Promise<boolean>} false if path or method do not occur here
 * @throws {import('./sync.js').RequestError} 400/403/404/409/411/413/415/422/429/503/507
 */
export async function fileRoute(c, account, files, path, method) {
  const loose = LOOSE.exec(path);
  const ofWish = OF_WISH.exec(path);
  if (!loose && !ofWish) return false;
  const ref = ofWish ? ofWish[1] : null;
  if (method === 'POST' && ((loose && !loose[1]) || ofWish)) {
    checkUploadAccess(c.req);
    const name = new URL(c.req.url || '/', 'http://pforte.invalid').searchParams.get('name');
    sendJson(c.res, 200, await files.upload(account, ref, c.req, name));
    return true;
  }
  if (method === 'DELETE' && ((loose && loose[1]) || ofWish)) {
    checkOrigin(c.req);
    sendJson(c.res, 200, files.remove(account, ref, loose ? loose[1] : null));
    return true;
  }
  return false;
}
