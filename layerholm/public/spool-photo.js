'use strict';
/* Layerholm – photo per spool (function spool_photo): take or choose, replace, delete in the spool card.
   The browser shrinks the photo and sends it as JPEG; the server removes all extra data (place, device) and stores it in the database. */
// Prefix: sphoto – global names of this file start with sphoto… or SPHOTO_… (tools/global-names.mjs checks that)

/** Longest side of the photo in pixels, then (if still too big) a smaller step */
const SPHOTO_SIDES = [1024, 800, 600];
/** Size of the data URL from which the next smaller step is chosen (characters; the server allows a 400 KB image) */
const SPHOTO_MAX_DATA_URL = 380_000;

/**
 * Shrink a photo until it fits the limit of the server.
 * @param {Blob} file photo from the camera or the gallery
 * @returns {Promise<string>} data:image/jpeg
 * @throws {Error} if it stays too big even in the smallest step
 */
async function sphotoShrink(file) {
  for (const side of SPHOTO_SIDES) {
    const url = await labelPhotoToDataUrl(file, side);
    if (url.length <= SPHOTO_MAX_DATA_URL) return url;
  }
  throw new Error('Das Foto bleibt zu groß');
}

/**
 * Save or replace the photo of a spool.
 * @param {Spool} s spool
 * @param {Blob} file photo
 * @returns {Promise<void>}
 */
async function sphotoSave(s, file) {
  await api('PUT', `spoolphoto/save?id=${s.id}`, { image: await sphotoShrink(file) });
  toast('Foto gespeichert');
}

/**
 * Wire the buttons below the photo.
 * @param {Spool} s spool
 * @param {Element} box photo section of this card
 * @returns {void}
 */
function sphotoWire(s, box) {
  const add = buttonEl('[data-sphoto="add"]', box);
  if (add) {
    add.addEventListener('click', async () => {
      const file = await scanPickPhoto();
      if (!file) return;
      await withBusy(add, () => sphotoSave(s, file), 'Foto wird gespeichert …');
      sphotoLoad(s);
    });
  }
  const del = buttonEl('[data-sphoto="del"]', box);
  if (del) {
    del.addEventListener('click', lockedClick(async () => {
      if (!confirm('Foto dieser Rolle löschen? Das geht nicht rückgängig.')) return;
      await api('DELETE', `spoolphoto/remove?id=${s.id}`);
      toast('Foto gelöscht');
      sphotoLoad(s);
    }));
  }
}

/**
 * Content of the photo section of the spool card.
 * @param {Spool} s spool
 * @param {boolean} has whether a photo exists already
 * @returns {string} HTML
 */
function sphotoHtml(s, has) {
  const image = has ? `<img src="/api/spoolphoto/image?id=${s.id}&t=${Date.now()}" alt="Foto der Rolle"
    data-css="display:block;width:100%;height:240px;object-fit:contain;object-position:left;border-radius:8px;margin-bottom:6px">` : '';
  const buttons = viewerOnly() ? '' : `<div class="btn-row"><button type="button" class="btn sm" data-sphoto="add">${iconHtml('camera')} ${has ? 'Foto ersetzen' :
    'Foto hinzufügen'}</button>${
    has ? '<button type="button" class="btn sm" data-sphoto="del">' + iconHtml('trash') + ' Foto löschen</button>' : ''}</div>`;
  return `${image}${buttons}`;
}

/**
 * Photo section of a spool as it is now (only with the function spool_photo).
 * @param {Spool} s spool
 * @returns {Promise<string>} HTML, empty without the function
 */
async function sphotoAsk(s) {
  if (!feat('spool_photo')) return '';
  return sphotoHtml(s, (await api('GET', 'spoolphoto/ids')).ids.includes(s.id));
}

/**
 * Draw the photo section of the open spool card again. If the answer is missing, the section stays as it was.
 * @param {Spool} s spool
 * @returns {Promise<void>}
 */
async function sphotoLoad(s) {
  const box = document.getElementById('card-photo');
  if (!box || !feat('spool_photo')) return;
  try {
    box.innerHTML = await sphotoAsk(s);
    sphotoWire(s, box);
  } catch { /* the photo is optional: without an answer the section stays as it is */ }
}
