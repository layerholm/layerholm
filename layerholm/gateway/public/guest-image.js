'use strict';
// Prefix: guest
// Guest page, photos for a wish or a message (extension "photo attachments"): pick with camera or gallery, preview, remove before sending.
// Each photo is uploaded individually (POST /api/images); the gateway cleans it up (metadata removed) and returns a number that is attached with images on submit
// to the wish or message. The preview loads the image from the gateway (GET /api/images/<no>), never from the device.
// The card only appears if the gateway allows photos (options.images.on). Needs guest.js (guestEl, guestSend), guest-file.js (guestFileSend) and guest-new.js (guestOpt).
const GUEST_IMAGE_TYPE = 'image/*';

/** Photos the gateway holds for this account that the open form does not send: uploaded, but not sent anywhere yet. @type {any[]} */
let guestWaiting = [];

/** May guests attach photos? @returns {boolean} */
function guestImagesOn() {
  return Boolean(guestOpt && guestOpt.images && guestOpt.images.on);
}

/**
 * Preview of a photo as an image inside the link to the large view.
 * @param {{ id: string }} b
 * @param {number} n running number
 * @returns {HTMLElement}
 */
function guestImageMini(b, n) {
  const a = /** @type {HTMLAnchorElement} */ (guestEl('a', '', 'image-thumb'));
  Object.assign(a, { href: `/api/images/${b.id}`, target: '_blank', rel: 'noopener noreferrer', title: 'Foto groß öffnen' });
  const img = /** @type {HTMLImageElement} */ (guestEl('img'));
  Object.assign(img, { src: `/api/images/${b.id}`, alt: `Foto ${n}`, loading: 'lazy' });
  a.append(img);
  return a;
}

/** Row of thumbnails for a list (photos already sent, without removal). @param {any[]} list @returns {HTMLElement|null} */
function guestImagesRow(list) {
  if (!Array.isArray(list) || !list.length) return null;
  const box = guestEl('div', '', 'images-row');
  list.forEach((b, i) => box.append(guestImageMini(b, i + 1)));
  return box;
}

/** Every photo of this account that was uploaded and not sent yet; null if the gateway cannot say. @returns {Promise<any[]|null>} */
async function guestImagesLoose() {
  const r = await guestSend('/api/images');
  return r.status === 200 && Array.isArray(r.data.images) ? r.data.images : null;
}

/**
 * Fit the draft to the photos the gateway holds: a new wish takes all that wait (the guest sees them again and can remove them), a change keeps its own.
 * What the draft does not send is listed as waiting.
 * @returns {Promise<void>}
 */
async function guestImagesAdopt() {
  guestWaiting = [];
  if (!guestImagesOn()) return;
  const loose = await guestImagesLoose();
  if (!loose) return;
  if (!guestE.ref) { guestE.images = loose; return; }
  const own = new Set(guestE.images.map((/** @type {{ id: string }} */ b) => b.id));
  guestE.images = loose.filter((b) => own.has(b.id));
  guestWaiting = loose.filter((b) => !own.has(b.id));
}

/**
 * State of a photo card: elements and lists that the sub-functions share.
 * @typedef {{ list: any[], sent: any[], waiting: any[], error: HTMLElement, bar: HTMLProgressElement, choice: HTMLInputElement, preview: HTMLElement, addButton: HTMLElement,
 *   changed: () => void }} GuestImageState
 */

/**
 * Upload one photo and put it into the list.
 * @param {File} file
 * @param {GuestImageState} st
 * @returns {Promise<void>}
 */
async function guestImageUpload(file, st) {
  st.error.textContent = '';
  const max = guestOpt.images.max_mb;
  if (file.size > max * GUEST_FILE_MB) { st.error.textContent = `Das Foto ist zu groß (höchstens ${max} MB).`; return; }
  st.choice.disabled = true;
  st.bar.hidden = false;
  st.bar.value = 0;
  const r = await guestFileSend('/api/images', file, (a) => { st.bar.value = a; });
  st.bar.hidden = true;
  st.choice.disabled = false;
  if (r.status === 401) { await guestExpired(); return; }
  if (r.status !== 200 || !r.data.image) { st.error.textContent = r.data.error || 'Das Foto ist nicht angekommen.'; return; }
  st.list.push(r.data.image);
  st.changed();
  guestImageRender(st);
}

/** Remove a photo before sending (gateway and its list). @param {any[]} list @param {number} i @param {GuestImageState} st @returns {Promise<void>} */
async function guestImageRemove(list, i, st) {
  st.error.textContent = '';
  const r = await guestSend(`/api/images/${list[i].id}`, undefined, { method: 'DELETE' });
  if (r.status === 401) { await guestExpired(); return; }
  if (r.status !== 200 && r.status !== 404) { st.error.textContent = r.data.error || 'Das hat nicht geklappt.'; return; }
  list.splice(i, 1);
  st.changed();
  guestImageRender(st);
}

/** Does one more photo fit: into the wish, and among those the gateway keeps unsent? @param {GuestImageState} st @returns {boolean} */
const guestImageRoom = (st) => Math.max(st.sent.length, st.waiting.length) + st.list.length < guestOpt.images.per_wish;

/** A photo that waits: send it along now. @param {number} i @param {GuestImageState} st @returns {void} */
function guestImageTake(i, st) {
  const max = guestOpt.images.per_wish;
  st.error.textContent = '';
  if (st.sent.length + st.list.length >= max) { st.error.textContent = `Mehr als ${max} ${guestPlural(max, 'Foto passt', 'Fotos passen')} nicht zu einem Wunsch.`; return; }
  st.list.push(...st.waiting.splice(i, 1));
  st.changed();
  guestImageRender(st);
}

/** One photo with its buttons. @param {any} b @param {number} n @param {Array<[string, string, () => unknown]>} actions text, spoken name, action @returns {HTMLElement} */
function guestImageEntry(b, n, actions) {
  const e = guestEl('div', '', 'image-entry');
  e.append(guestImageMini(b, n));
  for (const [text, spoken, action] of actions) {
    const button = guestEl('button', text, 'secondary');
    button.setAttribute('aria-label', spoken);
    button.addEventListener('click', () => guestWithLock(button, async () => { await action(); }));
    e.append(button);
  }
  return e;
}

/** The photos that were uploaded but are not part of this form: take them along or remove them. @param {GuestImageState} st @returns {HTMLElement[]} */
function guestImagesWaiting(st) {
  if (!st.waiting.length) return [];
  const row = guestEl('div', '', 'images-row');
  st.waiting.forEach((b, i) => row.append(guestImageEntry(b, i + 1, [
    ['Mitschicken', `Wartendes Foto ${i + 1} mitschicken`, () => guestImageTake(i, st)],
    ['Entfernen', `Wartendes Foto ${i + 1} entfernen`, () => guestImageRemove(st.waiting, i, st)]])));
  return [guestEl('p', 'Schon hochgeladen, aber noch nicht geschickt:', 'hint'), row];
}

/** Rebuild the preview: photos already sent, then the new ones with "Entfernen"; the pick button disappears at the maximum count. @param {GuestImageState} st @returns {void} */
function guestImageRender(st) {
  st.preview.replaceChildren();
  st.sent.forEach((b, i) => st.preview.append(guestImageMini(b, i + 1)));
  st.list.forEach((b, i) => {
    const n = st.sent.length + i + 1;
    st.preview.append(guestImageEntry(b, n, [['Entfernen', `Foto ${n} entfernen`, () => guestImageRemove(st.list, i, st)]]));
  });
  st.preview.append(...guestImagesWaiting(st));
  st.addButton.hidden = !guestImageRoom(st);
}

/** Upload the chosen files one after another until the maximum count or an error. @param {GuestImageState} st @returns {Promise<void>} */
async function guestImagePick(st) {
  const max = guestOpt.images.per_wish;
  for (const f of Array.from(st.choice.files || [])) {
    if (!guestImageRoom(st)) { st.error.textContent = `Mehr als ${max} ${guestPlural(max, 'Foto passt', 'Fotos passen')} nicht zu einem Wunsch.`; break; }
    await guestImageUpload(f, st);
    if (st.error.textContent) break;
  }
  st.choice.value = '';
}

/**
 * Card "Fotos mitschicken": pick, preview with removal. Empty if the gateway does not allow photos.
 * @param {{ id: string, list: any[], sent?: any[], waiting?: any[], changed?: () => void, title?: string }} p list = newly uploaded photos; sent = already sent ones
 *   (display only); waiting = uploaded earlier and not part of this form
 * @returns {HTMLElement|null}
 */
function guestImageCard({ id, list, sent = [], waiting = [], changed = () => {}, title = 'Fotos mitschicken (freiwillig)' }) {
  if (!guestImagesOn()) return null;
  const o = guestOpt.images;
  const root = guestEl('div', '', 'file-card image-card');
  const l = guestEl('label', title);
  l.setAttribute('for', id);
  const choice = /** @type {HTMLInputElement} */ (guestEl('input'));
  Object.assign(choice, { id, type: 'file', accept: GUEST_IMAGE_TYPE, multiple: true });
  const buttonEl = guestEl('label', 'Foto wählen', 'file-pick');
  buttonEl.setAttribute('for', id);
  const bar = /** @type {HTMLProgressElement} */ (guestEl('progress'));
  Object.assign(bar, { max: 1, hidden: true });
  const st = { list, sent, waiting, error: guestErrorField(), bar, choice, preview: guestEl('div', '', 'images-row'), addButton: buttonEl, changed };
  choice.addEventListener('change', () => guestImagePick(st));
  guestImageRender(st);
  const hint = guestEl('p', `JPEG, PNG oder WebP, höchstens ${o.max_mb} MB je Foto, bis zu ${o.per_wish} ${guestPlural(o.per_wish, 'Foto', 'Fotos')} je Wunsch. `
    + 'Vor dem Speichern entfernt diese Seite Ort, Uhrzeit und Kameradaten aus dem Foto. Die Werkstatt prüft jedes Foto.', 'hint');
  root.append(l, choice, buttonEl, hint, bar, st.preview, st.error);
  return root;
}
