// Guest routes for images: POST /api/images (upload of one loose image), GET /api/images (all loose), GET /api/images/<id> (an own image, for thumbnails and the large
// view), DELETE /api/images/<id> (remove an own image that is not sent yet). Entry: imageRoute(c, account, images, path, method) → true when the path belongs here.
// Called by guest-api.js after the session is checked. The body of an upload is the raw image (application/octet-stream); what the image is, the gateway reads from its bytes.
import { checkOrigin, checkUploadAccess, sendJson } from './http-helpers.js';

const IMAGE_PATH = /^\/api\/images(?:\/([0-9a-f]{16}))?$/;

/**
 * Image route.
 * @param {any} c context of the guest interface (req, res)
 * @param {any} account signed-in account (from the session)
 * @param {ReturnType<typeof import('./images.js').createImages>} images
 * @param {string} path
 * @param {string} method
 * @returns {Promise<boolean>} false when path or method do not occur here
 * @throws {import('./sync.js').RequestError} 400/403/404/409/411/413/415/422/429/503
 */
export async function imageRoute(c, account, images, path, method) {
  const m = IMAGE_PATH.exec(path);
  if (!m) return false;
  if (method === 'POST' && !m[1]) {
    checkUploadAccess(c.req);
    sendJson(c.res, 200, await images.upload(account, c.req));
    return true;
  }
  if (method === 'GET' && m[1]) { images.send(c.res, account, m[1]); return true; }
  if (method === 'GET') { sendJson(c.res, 200, { images: images.loose(account) }); return true; }
  if (method === 'DELETE' && m[1]) {
    checkOrigin(c.req);
    sendJson(c.res, 200, images.remove(account, m[1]));
    return true;
  }
  return false;
}
