'use strict';
/* Layerholm – pictures for a problem report. They stay in the browser: each one is drawn anew (this drops location, device and all other metadata),
   previewed, and then saved, copied or shared by the person. Nothing is uploaded and nothing is attached by Layerholm.
   Used by report-window.js. Depends on: basics.js ($, esc).
   Classic script: all top-level names are global. */
// Prefix: shot – global names in this file are called shot… or SHOT_… (tools/global-names.mjs checks this)

const SHOT_MAX = 5;
const SHOT_MAX_MB = 20;
const SHOT_EDGE = 2560; // longest edge after redrawing; a screenshot of a 1440p screen stays as it is
const SHOT_JPEG_QUALITY = 0.85;
const SHOT_MB = 1024 * 1024;
const SHOT_PNG_MAX_BYTES = 4 * SHOT_MB; // a larger PNG becomes a JPEG, mailboxes refuse big attachments
const SHOT_FULL = `Höchstens ${SHOT_MAX} Bilder. Entferne eins, wenn du ein anderes nehmen willst.`;

/**
 * State of the pictures of one report window.
 * @typedef {{ blob: Blob, url: string, name: string }} ShotItem
 * @typedef {{ form: HTMLFormElement, items: ShotItem[], queue: Promise<void>, count: number, gone: boolean, title: string, text: () => string }} ShotState
 */

/** Block of the pictures in the report window; the list is filled by shotDraw. @returns {string} HTML */
function shotPartHtml() {
  return `<div class="shot-part">
      <button type="button" class="btn block" data-shot-add>${iconHtml('clip')} Bilder hinzufügen</button>
      <input type="file" id="shot-file" accept="image/*" multiple hidden>
      <p class="muted small">Bis zu ${SHOT_MAX} Bilder. Am PC kannst du sie auch einfügen (Strg+V) oder ins Fenster ziehen. Sie bleiben in deinem Browser.
        Ort, Gerät und andere versteckte Angaben entfernt Layerholm. Prüfe, ob Namen, Adressen oder Codes zu sehen sind. Bei GitHub ist alles öffentlich.</p>
      <div class="small warn-txt" id="shot-note" role="status"></div>
      <div class="shot-list" id="shot-list"></div>
      <div class="btn-row" id="shot-actions" hidden><button type="button" class="btn" data-shot-share hidden>Teilen</button>
        <button type="button" class="btn" data-shot-save>Bilder speichern</button></div>
    </div>`;
}

/** @param {string} type MIME type @param {HTMLCanvasElement} canvas @returns {Promise<Blob>} */
const shotBlob = (canvas, type) => new Promise((resolve, reject) => canvas.toBlob(
  (blob) => (blob ? resolve(blob) : reject(new Error('empty canvas'))), type, SHOT_JPEG_QUALITY));

/** Draw a picture anew. JPEG has no transparency: white behind it. @param {ImageBitmap} picture @param {string} type @returns {Promise<Blob>} */
function shotPaint(picture, type) {
  const scale = Math.min(1, SHOT_EDGE / Math.max(picture.width, picture.height));
  const canvas = document.createElement('canvas');
  canvas.width = Math.max(1, Math.round(picture.width * scale));
  canvas.height = Math.max(1, Math.round(picture.height * scale));
  const paint = canvas.getContext('2d');
  if (type === 'image/jpeg') { paint.fillStyle = '#fff'; paint.fillRect(0, 0, canvas.width, canvas.height); }
  paint.drawImage(picture, 0, 0, canvas.width, canvas.height);
  return shotBlob(canvas, type);
}

/** Read a file and draw it anew, so only the pixels remain. Screenshots (PNG) stay sharp. @param {Blob} file @returns {Promise<Blob>} */
async function shotRedraw(file) {
  const picture = await createImageBitmap(file);
  if (file.type === 'image/png') {
    const png = await shotPaint(picture, 'image/png');
    if (png.size <= SHOT_PNG_MAX_BYTES) return png;
  }
  return shotPaint(picture, 'image/jpeg');
}

/** Own file name: the old one can hold a name, place or time. @param {ShotState} state @param {Blob} blob @returns {void} */
function shotPush(state, blob) {
  const name = `layerholm-bild-${++state.count}.${blob.type === 'image/png' ? 'png' : 'jpg'}`;
  state.items.push({ blob, name, url: URL.createObjectURL(blob) });
}

/** Take one file. @param {ShotState} state @param {File} file @returns {Promise<string>} sentence why not, '' = taken */
async function shotTakeOne(state, file) {
  if (state.items.length >= SHOT_MAX) return SHOT_FULL;
  if (file.size > SHOT_MAX_MB * SHOT_MB) return `„${file.name}“ ist größer als ${SHOT_MAX_MB} MB. Mach das Bild kleiner oder nimm ein anderes.`;
  const blob = await shotRedraw(file).catch(() => null); // not a picture: the sentence below says so
  if (!blob) return `„${file.name}“ ist kein Bild, das dein Browser lesen kann.`;
  if (!state.gone) shotPush(state, blob);
  return '';
}

/** Take several files, one after the other, and say what was left out. @param {ShotState} state @param {File[]} files @returns {Promise<void>} */
async function shotTake(state, files) {
  const problems = [];
  for (const file of files) {
    const problem = await shotTakeOne(state, file);
    if (problem) problems.push(problem);
  }
  if (!state.gone) shotDraw(state, [...new Set(problems)].join(' '));
}

/** Add files; a second call waits for the first, so the limit holds. @param {ShotState} state @param {Iterable<File>} files @returns {void} */
function shotAdd(state, files) {
  const list = [...files];
  if (list.length) state.queue = state.queue.then(() => shotTake(state, list)).catch(fail);
}

/** Can the browser put a picture on the clipboard? Only over https. @returns {boolean} */
const shotCanCopy = () => typeof ClipboardItem === 'function' && !!navigator.clipboard?.write;
/** @param {ShotItem[]} items @returns {File[]} */
const shotFiles = (items) => items.map((i) => new File([i.blob], i.name, { type: i.blob.type }));
/** Can this device hand files to another app (share sheet; only over https)? @param {ShotItem[]} items @returns {boolean} */
const shotCanShare = (items) => !!items.length && !!navigator.canShare?.({ files: shotFiles(items) });

/** One preview with its buttons. @param {ShotItem} item @param {number} i @returns {string} HTML */
function shotItemHtml(item, i) {
  return `<figure class="shot"><img src="${item.url}" alt="Bild ${i + 1}">
      <button type="button" class="btn sm" data-shot-remove="${i}" aria-label="Bild ${i + 1} entfernen">Entfernen</button>${shotCanCopy()
    ? `<button type="button" class="btn sm shot-copy" data-shot-copy="${i}" aria-label="Bild ${i + 1} kopieren">Bild kopieren</button>` : ''}</figure>`;
}

/** Draw previews and buttons; pictures in the window count as input that closing would lose. @param {ShotState} state @param {string} note @returns {void} */
function shotDraw(state, note) {
  const { form, items } = state;
  $('#shot-list', form).innerHTML = items.map(shotItemHtml).join('');
  $('#shot-note', form).textContent = note;
  $('#shot-actions', form).hidden = !items.length;
  $('[data-shot-share]', form).hidden = !shotCanShare(items);
  form.classList.toggle('with-shots', !!items.length);
  if (items.length) form.dataset.dirty = 'other'; else delete form.dataset.dirty;
}

/** Remove one picture. @param {ShotState} state @param {number} i @returns {void} */
function shotRemove(state, i) {
  URL.revokeObjectURL(state.items[i].url);
  state.items.splice(i, 1);
  shotDraw(state, '');
}

/** The window is closed: the pictures are gone. @param {ShotState} state @returns {void} */
function shotClose(state) {
  state.gone = true;
  state.items.forEach((i) => URL.revokeObjectURL(i.url));
  state.items = [];
}

/** Download every picture. @param {ShotState} state @returns {void} */
function shotSave(state) {
  for (const item of state.items) {
    const link = document.createElement('a');
    link.href = item.url;
    link.download = item.name;
    state.form.append(link);
    link.click();
    link.remove();
  }
  $('#shot-note', state.form).textContent = 'Dein Browser speichert die Bilder. Hänge sie jetzt selbst an.';
}

/** Hand text and pictures to the share sheet. @param {ShotState} state @returns {Promise<void>} */
async function shotShare(state) {
  try {
    await navigator.share({ files: shotFiles(state.items), title: state.title, text: state.text() });
  } catch (e) {
    if (e.name !== 'AbortError') $('#shot-note', state.form).textContent = 'Teilen hat nicht geklappt. Speichere die Bilder und hänge sie selbst an.';
  }
}

/** The clipboard only takes PNG. @param {Blob} blob @returns {Promise<Blob>} */
const shotAsPng = async (blob) => (blob.type === 'image/png' ? blob : shotPaint(await createImageBitmap(blob), 'image/png'));

/** Put one picture on the clipboard. @param {ShotState} state @param {number} i @returns {Promise<void>} */
async function shotCopy(state, i) {
  let note = 'Bild kopiert. Füge es auf der GitHub-Seite ins Textfeld ein (Strg+V).';
  try {
    await navigator.clipboard.write([new ClipboardItem({ 'image/png': shotAsPng(state.items[i].blob) })]);
  } catch { note = 'Dein Browser konnte das Bild nicht kopieren. Speichere es und hänge es selbst an.'; }
  $('#shot-note', state.form).textContent = note;
}

/** Buttons of the picture block. @param {ShotState} state @param {Event} ev @returns {void} */
function shotClick(state, ev) {
  const button = /** @type {HTMLElement} */ (ev.target).closest('button');
  if (!button) return;
  if (button.hasAttribute('data-shot-add')) $('#shot-file', state.form).click();
  else if (button.hasAttribute('data-shot-save')) shotSave(state);
  else if (button.hasAttribute('data-shot-share')) void shotShare(state);
  else if (button.dataset.shotRemove) shotRemove(state, Number(button.dataset.shotRemove));
  else if (button.dataset.shotCopy) void shotCopy(state, Number(button.dataset.shotCopy));
}

/** Ctrl+V: pictures from the clipboard. Text that comes along with it is pasted as text into the text field. @param {ShotState} state @param {any} ev @returns {void} */
function shotPaste(state, ev) {
  const files = [...(ev.clipboardData?.files || [])];
  if (!files.length || (ev.target.matches?.('textarea') && ev.clipboardData.getData('text/plain'))) return;
  ev.preventDefault();
  shotAdd(state, files);
}

/** Files dragged onto the window. Without preventDefault the browser would open them and leave the app. @param {ShotState} state @param {any} ev @returns {void} */
function shotDrag(state, ev) {
  if (!state.form.isConnected || ![...(ev.dataTransfer?.types || [])].includes('Files')) return;
  ev.preventDefault();
  if (ev.type === 'drop') shotAdd(state, ev.dataTransfer.files);
}

/**
 * Connect the picture block of a report window.
 * @param {HTMLFormElement} form form of the window
 * @param {{ dialog: HTMLElement, signal: AbortSignal, title: string, text: () => string }} opt dialog = the dialog element (drag and drop)
 * @returns {ShotState}
 */
function shotWire(form, { dialog, signal, title, text }) {
  /** @type {ShotState} */
  const state = { form, items: [], queue: Promise.resolve(), count: 0, gone: false, title, text };
  form.addEventListener('click', (ev) => shotClick(state, ev));
  form.addEventListener('paste', (ev) => shotPaste(state, ev));
  const file = /** @type {HTMLInputElement} */ ($('#shot-file', form));
  file.addEventListener('change', () => { shotAdd(state, file.files); file.value = ''; });
  for (const type of ['dragover', 'drop']) dialog.addEventListener(type, (ev) => shotDrag(state, ev), { signal });
  return state;
}
