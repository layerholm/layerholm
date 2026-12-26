'use strict';
// Prefix: guest
// Guest page, upload a model (3MF or STL) for a wish (M4): selection in the step "Notiz und Zusammenfassung", progress bar, file status
// (received and being checked / checked / rejected with reason), removal. The card only appears if the gateway allows files (options.dateien.an).
// New wish: the file is uploaded loose (POST /api/files) and attached to the wish with datei_id on submit; existing wish: attached right away
// (POST /api/wishes/<no>/datei). Needs guest.js (guestEl, guestSend) and guest-new.js (guestE, guestOpt, guestDraftSave). All texts via textContent.
const GUEST_FILE_KB = 1024;
const GUEST_FILE_MB = GUEST_FILE_KB * GUEST_FILE_KB;
const GUEST_FILE_REMOVE_TEXT = 'Datei entfernt.';

/**
 * Send a file as raw data, with progress (fetch has no upload progress).
 * @param {string} path
 * @param {File} file
 * @param {(fraction: number) => void} progress fraction 0 to 1
 * @returns {Promise<{ status: number, data: any }>}
 */
function guestFileSend(path, file, progress) {
  return new Promise((done) => {
    const x = new XMLHttpRequest();
    x.open('POST', path);
    x.setRequestHeader('Content-Type', 'application/octet-stream');
    x.setRequestHeader('X-Guest-Dialect', GUEST_DIALECT_HEADERS['X-Guest-Dialect']);
    x.upload.addEventListener('progress', (e) => { if (e.lengthComputable) progress(e.loaded / e.total); });
    x.addEventListener('load', () => {
      let data = {};
      try { data = x.responseText.startsWith('{') ? JSON.parse(x.responseText) : {}; } catch { data = {}; }
      done({ status: x.status, data });
    });
    x.addEventListener('error', () => done({ status: 0, data: { error: GUEST_NETWORK_ERROR } }));
    x.addEventListener('abort', () => done({ status: 0, data: { error: 'Der Upload wurde abgebrochen.' } }));
    x.send(file);
  });
}

/** Upload path: to the wish if it already exists, otherwise loose. @param {string} name @returns {string} */
function guestFilePath(name) {
  return `${guestE.ref ? `/api/wishes/${guestE.ref}/file` : '/api/files'}?name=${encodeURIComponent(name)}`;
}

/** Line with name, size and status of the file. @param {any} d @returns {string} */
function guestFileRow(d) {
  const mb = d.size >= GUEST_FILE_MB ? `${(d.size / GUEST_FILE_MB).toFixed(1).replace('.', ',')} MB` : `${Math.max(1, Math.round(d.size / GUEST_FILE_KB))} KB`;
  return `${d.name} (${mb}): ${d.text}`;
}

/**
 * Check the file (extension, size) and upload it; shows progress and result.
 * @param {File} file
 * @param {{ error: HTMLElement, bar: HTMLProgressElement, state: HTMLElement, choice: HTMLInputElement, remove: HTMLElement }} ui
 * @returns {Promise<void>}
 */
async function guestFileChoose(file, ui) {
  ui.error.textContent = '';
  if (!/\.(3mf|stl)$/i.test(file.name)) { ui.error.textContent = 'Erlaubt sind nur 3MF- und STL-Dateien.'; ui.choice.value = ''; return; }
  if (file.size > guestOpt.files.max_mb * GUEST_FILE_MB) { ui.error.textContent = `Die Datei ist zu groß (höchstens ${guestOpt.files.max_mb} MB).`; ui.choice.value = ''; return; }
  ui.choice.disabled = true;
  ui.bar.hidden = false;
  ui.bar.value = 0;
  ui.state.textContent = 'Lädt hoch …';
  const r = await guestFileSend(guestFilePath(file.name), file, (a) => { ui.bar.value = a; });
  ui.bar.hidden = true;
  ui.choice.disabled = false;
  ui.choice.value = '';
  if (r.status === 401) { await guestExpired(); return; }
  if (r.status !== 200 || !r.data.file) {
    ui.state.textContent = guestE.file ? guestFileRow(guestE.file) : 'Keine Datei.';
    ui.error.textContent = r.data.error || 'Der Upload hat nicht geklappt.';
    return;
  }
  guestE.file = r.data.file;
  guestDraftSave();
  ui.state.textContent = guestFileRow(guestE.file);
  ui.remove.hidden = false;
}

/** Remove a file (loose or attached to the wish). @param {{ error: HTMLElement, state: HTMLElement, remove: HTMLElement }} ui @returns {Promise<void>} */
async function guestFileRemove(ui) {
  ui.error.textContent = '';
  const path = guestE.ref ? `/api/wishes/${guestE.ref}/file` : `/api/files/${guestE.file.id}`;
  const r = await guestSend(path, undefined, { method: 'DELETE' });
  if (r.status === 401) { await guestExpired(); return; }
  if (r.status !== 200 && r.status !== 404) { ui.error.textContent = r.data.error || 'Das hat nicht geklappt.'; return; }
  guestE.file = null;
  guestDraftSave();
  ui.state.textContent = GUEST_FILE_REMOVE_TEXT;
  ui.remove.hidden = true;
}

/**
 * Card "Modell (freiwillig)" for step 4; empty if the gateway does not allow files.
 * @returns {HTMLElement|null}
 */
function guestFileCard() {
  if (!guestOpt.files || !guestOpt.files.enabled) return null;
  const root = guestEl('div', '', 'file-card');
  const l = guestEl('label', 'Modell mitschicken (freiwillig)');
  l.setAttribute('for', 'guest-file');
  const choice = /** @type {HTMLInputElement} */ (guestEl('input'));
  Object.assign(choice, { id: 'guest-file', type: 'file', accept: '.3mf,.stl' });
  const noPhotos = guestImagesOn() ? '' : ' Fotos lassen sich noch nicht schicken; beschreibe das Teil dann in der Notiz.';
  const hint = guestEl('p', `3MF oder STL, höchstens ${guestOpt.files.max_mb} MB. Die Werkstatt prüft jede Datei, bevor sie sie öffnet.${noPhotos}`, 'hint');
  const bar = /** @type {HTMLProgressElement} */ (guestEl('progress'));
  bar.max = 1;
  bar.hidden = true;
  const state = guestEl('p', guestE.file ? guestFileRow(guestE.file) : '', 'file-state');
  const error = guestErrorField();
  const remove = guestEl('button', 'Datei entfernen', 'secondary');
  remove.hidden = !guestE.file;
  const ui = { error, bar, state, choice, remove };
  choice.addEventListener('change', () => { if (choice.files && choice.files[0]) guestFileChoose(choice.files[0], ui); });
  remove.addEventListener('click', () => guestWithLock(remove, () => guestFileRemove(ui)));
  const buttonEl = guestEl('label', 'Datei wählen', 'file-pick'); // custom button instead of the system input: name and status sit below it in the page font (ad11-6)
  buttonEl.setAttribute('for', 'guest-file');
  root.append(l, choice, buttonEl, hint, bar, state, error, remove);
  return root;
}
