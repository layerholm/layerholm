'use strict';
/* Layerholm – product photos in the quote (function quote_photos): store photos with a caption in the project window.
   The quote (PDF, print, e-mail) lists them as items without a price. The browser shrinks them (sphotoShrink), the server does the rest. */
// Prefix: qphoto – global names of this file start with qphoto… or QPHOTO_… (tools/global-names.mjs checks that)

/**
 * One row of the photo list: preview, caption, delete.
 * @param {{ id: number, caption: string }} photo
 * @returns {string} HTML
 */
function qphotoRowHtml(photo) {
  return `<div class="row" data-css="gap:8px;align-items:center;margin-bottom:8px;flex-wrap:nowrap" data-qphoto-row="${photo.id}">
    <img src="/api/quotephoto/image?id=${photo.id}" alt="Produktfoto" data-css="width:72px;height:54px;object-fit:cover;border-radius:6px">
    <input type="text" class="grow" aria-label="Beschriftung des Fotos" data-css="min-width:0" maxlength="120" value="${esc(photo.caption)}"
        placeholder="Beschriftung (z. B. Farbe Rot)"
      data-qphoto-caption="${photo.id}">
    <button type="button" class="btn sm" data-qphoto-del="${photo.id}" title="Foto löschen" aria-label="Foto löschen">${iconHtml('trash')}</button></div>`;
}

/**
 * Content of the window.
 * @param {{ max: number, photos: Array<{ id: number, caption: string }> }} list
 * @returns {string} HTML
 */
function qphotoBodyHtml(list) {
  const rows = list.photos.length ? list.photos.map(qphotoRowHtml).join('') : '<p class="muted small">Noch kein Foto.</p>';
  const add = list.photos.length < list.max ? '<button type="button" class="btn" id="qphoto-add">' + iconHtml('camera') + ' Foto hinzufügen</button>'
    : `<p class="muted small">Mehr als ${list.max} Fotos sind nicht möglich.</p>`;
  return `${rows}${add}<p class="muted small" data-css="margin-top:8px">Das Angebot führt die Fotos als Positionen ohne Preis auf.
    Ort und Gerät der Aufnahme entfernt die App. Nur JPEG, höchstens ${list.max} Fotos je Angebot.</p>`;
}

/**
 * Shrink a photo and save it to the project.
 * @param {number} projectId
 * @param {Blob} file photo from the camera or the gallery
 * @returns {Promise<void>}
 */
async function qphotoSave(projectId, file) {
  await api('POST', `quotephoto/save?project=${projectId}`, { image: await sphotoShrink(file), caption: '' });
}

/** The dialog has nothing to save: "done" only closes it. @returns {void} */
function qphotoDone() {
  formModal.close();
}

/** Save a typed caption; asks if it was changed elsewhere. @param {number} projectId @param {HTMLInputElement} field @returns {Promise<void>} */
async function qphotoSaveCaption(projectId, field) {
  const id = field.dataset.qphotoCaption, caption = field.value;
  /** The caption as the server holds it now. */
  const load = async () => (await api('GET', `quotephoto/list?project=${projectId}`)).photos.find((x) => String(x.id) === id)?.caption;
  try {
    if (!await formChangesOne('Beschriftung', { typed: caption, seen: field.defaultValue, load })) return;
    await api('PUT', `quotephoto/update?id=${id}`, { caption });
    field.defaultValue = caption;
  } catch (e) { toast(e.message); }
}
/**
 * Wire the buttons of the dialog.
 * @param {number} projectId
 * @param {function(): void} reload rebuild the window
 * @returns {void}
 */
function qphotoWire(projectId, reload) {
  $$('#modal [data-qphoto-del]').forEach((b) => b.addEventListener('click', lockedClick(async () => {
    if (!confirm('Dieses Foto löschen? Das geht nicht rückgängig.')) return;
    await api('DELETE', `quotephoto/remove?id=${b.dataset.qphotoDel}`);
    reload();
  })));
  $$('#modal [data-qphoto-caption]').forEach((i) => i.addEventListener('change', () => qphotoSaveCaption(projectId, /** @type {HTMLInputElement} */ (i))));
  const add = buttonEl('#qphoto-add');
  if (add) {
    add.addEventListener('click', async () => {
      const file = await scanPickPhoto();
      if (!file) return;
      await withBusy(add, () => qphotoSave(projectId, file), 'Foto wird gespeichert …');
      reload();
    });
  }
}

/**
 * Open the dialog for the product photos of a quote.
 * @param {{ id: number, name: string }} project
 * @returns {Promise<void>}
 */
async function qphotoOpen(project) {
  const list = await api('GET', `quotephoto/list?project=${project.id}`);
  formOpenModal({ title: `Produktfotos: ${project.name}`, body: qphotoBodyHtml(list), submitLabel: 'Fertig', cancelLabel: 'Schließen', onSubmit: qphotoDone });
  qphotoWire(project.id, () => { formModal.close(); qphotoOpen(project); });
}
