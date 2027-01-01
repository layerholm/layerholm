'use strict';
/* Layerholm – print requests (page #wishes): collect requests from other people, rate them and schedule them. Also the red number in the menu
   (new requests, or ones the guest answered or changed; admin and workshop only) and "open link" (also in the queue). */
// Prefix: wish (print requests) – global names in this file are called wish… or WISH_… (tools/global-names.mjs checks this)

/* ================= Print requests ================= */
const WISH_MAX_FILE_BYTES = 100 * 1024 * 1024;
// option „anderes …“ in the material field
const WISH_OTHER_MATERIAL = '__other';
// While a virus scan is still running, check back this often
const WISH_SCAN_POLL_MS = 4000;
/** Note on the request card: new open parts, the project is already set to done and stays there until you reset it */
const WISH_REPRINT_HINT = '<div class="notice small">Neue Teile sind noch offen, das Projekt steht aber schon auf „Fertig“. '
  + 'Es springt nicht von selbst zurück. Stell es bei Bedarf selbst auf „In Druck“.</div>';
// Not yet accepted: accept, reject, follow-up question possible (changed = the guest has replied or changed it)
const WISH_OPEN = ['new', 'changed', 'query'];
/** After accepting, while the guest can still reply: the question-or-info choice is offered here too */
const WISH_QUESTION_AFTER = ['accepted', 'printed'];
/** The guest withdrew or changed too late, and nobody has seen it yet. @param {WbWish} w @returns {boolean} */
const wishHintNew = (w) => !w.seen && (w.guest_hint === 'withdrawn' || w.guest_hint === 'late');
/** The guest proposed a pickup date that nobody has answered. @param {WbWish} w @returns {boolean} */
const wishProposed = (w) => w.status === 'printed' && w.appointment_by === 'guest' && w.appointment_state === 'proposed' && feat('guest_gateway_pickup');
/** Counts in the red number (same rule as lib/guests/wish-attention.js): a proposal only for the admin, who alone confirms it. */
const wishCounts = (/** @type {WbWish} */ w) => w.status === 'new' || (w.status === 'changed' && !w.seen) || wishHintNew(w)
  || (me?.role === 'admin' && wishProposed(w)) || (w.unread_messages || 0) > 0;
/** Role "Nur ansehen": reads the list, writes nothing and gets no names. @returns {boolean} */
const wishViewer = () => (typeof viewerOnly === 'function' && viewerOnly()) || (typeof areaOff === 'function' && areaOff('wishes'));
/** in the history only the last this many messages at first (plus all new ones), the rest behind "show older" */
const WISH_HISTORY_SHORT = 3;
/** Key in device storage: expanded/collapsed request cards */
const WISH_STORAGE_OPEN = 'wishOpen';
/** @type {Record<string, boolean>|null} chosen expanded (true) or collapsed (false); null = not yet read from the device */
let wishOpenChoice = null;
/** @type {Record<string, boolean>} Cards with "show older" */
const wishOlder = {};
/** @type {Record<string, number>} up to which message the read state has already been reported */
const wishReported = {};
/** Remembered expanded/collapsed choice (read from the device on first use). @returns {Record<string, boolean>} */
const wishChoice = () => (wishOpenChoice = wishOpenChoice || store.get(WISH_STORAGE_OPEN, {}) || {});
/**
 * Is the card expanded? A withdrawal nobody has seen stays closed until someone opens it. Otherwise always when something is new (an unread guest
 * message), then the remembered choice, and with no choice when the request counts in the red number.
 * @param {WbWish} w
 * @returns {boolean}
 */
const wishIsOpen = (w) => !(w.guest_hint === 'withdrawn' && !w.seen) && ((w.unread_messages || 0) > 0 || (wishChoice()[w.id] ?? wishCounts(w)));

/* ---------- Red number in the menu ---------- */
/** Requests waiting for the workshop (status "new" or "changed" – the guest has replied or changed it) */
let wishOpen = 0;
/** Number only for admin and workshop (not view-only, not guests) and only with print requests switched on. @returns {boolean} */
const wishBadgeAllowed = () => feat('wishes') && !!me && (me.role === 'admin' || me.role === 'workshop');
/** Write the number into all badges: tab of the bar (#wish-badge) and entry in the menu on the left (data-wish-badge, device.js). @returns {void} */
function wishBadgesShow() {
  $$('#wish-badge, [data-wish-badge]').forEach((b) => { b.textContent = wishOpen ? String(wishOpen) : ''; b.hidden = !wishOpen; });
}
/** Fetch the number from the server and show it. @returns {Promise<void>} */
async function wishUpdateBadge() {
  if (!wishBadgeAllowed()) { wishOpen = 0; wishBadgesShow(); return; }
  try { wishOpen = Number((await api('GET', 'wishes/count')).open) || 0; } catch { return; /* the number is only a hint – again next time */ }
  wishBadgesShow();
}
/** May the link be opened? Only http(s) – no javascript:, data: or similar. @param {unknown} link @returns {boolean} */
const wishLinkOk = (link) => /^https?:\/\//i.test(String(link || ''));
/**
 * "Open link" button (new tab, without a reference to the app); empty for a missing or unsafe link.
 * @param {unknown} link
 * @returns {string} HTML
 */
const wishLinkHtml = (link) => (wishLinkOk(link)
  ? `<a class="btn sm" href="${esc(String(link))}" target="_blank" rel="noopener noreferrer">${iconHtml('link')} Link öffnen</a>` : '');

/**
 * Upload a file to a request (lands in quarantine and gets scanned).
 * XMLHttpRequest instead of fetch, because that is the only way to see the upload progress.
 * @param {number} id wish
 * @param {File} file
 * @param {HTMLElement|null} prog element for the progress display
 * @returns {Promise<object>} server response
 */
function wishFileUpload(id, file, prog) {
  return new Promise((resolve, reject) => {
    const request = new XMLHttpRequest();
    request.open('POST', `/api/wishes/${id}/file?name=${encodeURIComponent(file.name)}`);
    request.upload.onprogress = (e) => { if (e.lengthComputable && prog) prog.textContent = `Lädt hoch … ${Math.round((e.loaded / e.total) * 100)} %`; };
    /** Evaluate the file upload response: success with a JSON answer, otherwise the server's error message. @returns {void} */
    request.onload = () => {
      let answer = {};
      try { answer = JSON.parse(request.responseText); } catch { /* response without JSON – then only the status counts */ }
      if (request.status < 300) resolve(answer); else reject(new Error(answer.error || `Fehler ${request.status}`));
    };
    request.onerror = () => reject(new Error(API_NO_CONNECTION));
    request.send(file);
  });
}

/**
 * Header of the request dialog with the chosen library model.
 * @param {WbLibModel|null} model
 * @returns {string} HTML
 */
function wishModelInfoHtml(model) {
  if (!model) return '';
  const thumb = model.thumb
    ? `<img src="/api/library/${model.id}/thumb" alt="" data-css="width:56px;height:56px;object-fit:contain;float:left;margin-right:8px;border-radius:6px">` : '';
  return `<div class="info-box small" data-css="display:block;margin-bottom:8px">${thumb}<b>${esc(
    model.name)}</b><br><span class="muted">aus der Modell-Bibliothek</span><div data-css="clear:both"></div></div>`;
}

// Without a model from the library: describe, link or own file
const WISH_FREE_FIELDS = `<label class="field full">Was soll gedruckt werden?<input name="title" placeholder="z. B. Handyhalter, Ersatzteil für …"></label>
        <label class="field full">Link <small class="muted">(z. B. MakerWorld, Printables; optional)</small><input name="link" placeholder="https://…"></label>
        <label class="field full">… oder eigene Datei <small class="muted">(STL, 3MF, OBJ, STEP · höchstens 100 MB,
          die App prüft sie vor dem Drucken auf Viren)</small><input type="file" id="wish-file" accept=".stl,.3mf,.obj,.step,.stp"></label>`;

/**
 * Form of the wish dialog.
 * @param {WbLibModel|null} model
 * @param {WbWishOptions} options
 * @returns {string} HTML
 */
function wishBodyHtml(model, options) {
  const purposes = (options.purposes || []).map((z) => `<option value="${esc(z.key)}">${esc(z.text)}</option>`).join('');
  return `${wishModelInfoHtml(model)}
      <div class="form-grid">
        ${wishGuestHtml(options)}
        ${model ? '' : WISH_FREE_FIELDS}
        <label class="field full">Wofür ist es?<select name="purpose" id="wish-purpose"><option value="">Zweck wählen</option>${purposes}</select></label>
        <label class="field full">Material<select name="material" id="wish-mat">${wishMaterialOptionsHtml(options, wishMaterialChoice(options, '', false), '')}</select>
          <small class="muted" id="wish-mat-help"></small><small class="muted" id="wish-no" hidden>Dafür liegt nichts Passendes im Lager. Lass dich beraten
          oder wähle selbst.</small><button type="button" class="linkbtn small" id="wish-others" hidden></button></label>
        <label class="field">Farbe<select name="color" id="wish-col"><option value="">egal</option></select></label>
        <label class="field full" id="wish-other" hidden>Welches Material, welche Farbe?<input id="wish-other-in" placeholder="z. B. TPU rot"></label>
        <label class="field">Anzahl<input name="qty" inputmode="numeric" value="1"></label>
        ${feat('wish_dates') ? `<label class="field">Wunschtermin <small class="muted">(optional)</small><input type="date"
          name="wanted_by"${dateAttrs(daysFromToday(DATE_APPOINTMENT_DAYS), today())}></label>` : ''}
        <label class="field full">Bemerkung<textarea name="note" rows="2" placeholder="z. B. bis Freitag, für draußen, möglichst stabil"></textarea></label>
        <label class="field full">Foto <small class="muted">(optional; die App verkleinert es und entfernt Standort- und Kameradaten)</small><input type="file" id="wish-photo"
          accept="image/*"></label></div>
      <p class="small muted" data-css="margin:4px 0 0">Material und Farbe richten sich nach dem Lager. „Wofür ist es?“ schlägt ein passendes Material vor.</p>
      <div class="small" id="wish-prog"></div>`;
}

/** Longest image edge of the photo after shrinking; JPEG quality */
const WISH_PHOTO_EDGE = 1600;
const WISH_PHOTO_QUALITY = 0.82;
/**
 * Shrink the photo and save it again as JPEG – this drops EXIF data (location, camera); the server removes it once more to be safe.
 * @param {File} fileItem
 * @returns {Promise<string>} data URL
 */
async function wishPhotoDataUrl(fileItem) {
  const picture = await createImageBitmap(fileItem).catch(() => { throw new Error('Dieses Bild lässt sich nicht lesen. Wähle ein anderes Foto (JPEG oder PNG).'); });
  const factor = Math.min(1, WISH_PHOTO_EDGE / Math.max(picture.width, picture.height));
  const canvas = document.createElement('canvas');
  canvas.width = Math.round(picture.width * factor);
  canvas.height = Math.round(picture.height * factor);
  canvas.getContext('2d').drawImage(picture, 0, 0, canvas.width, canvas.height);
  return canvas.toDataURL('image/jpeg', WISH_PHOTO_QUALITY);
}

/**
 * Set the title of a free request (without model) from the file name or the link if necessary.
 * @param {{ title?: string, link?: string }} d  form values, title is added
 * @param {File|undefined} file
 * @returns {boolean} false = neither title nor file nor link (a note was shown)
 */
function wishFillTitle(d, file) {
  if (!d.title && file) d.title = file.name.replace(/\.[^.]+$/, '');
  if (!d.title && !d.link) { toast('Beschreibe, was gedruckt werden soll'); return false; }
  if (!d.title) d.title = d.link;
  return true;
}
/**
 * Upload the file for the saved wish.
 * @param {number} wishId
 * @param {File} file
 * @returns {Promise<boolean>} false = request is saved but the file is not (a note was shown)
 */
async function wishUploadFile(wishId, file) {
  try {
    await wishFileUpload(wishId, file, $('#wish-prog'));
    return true;
  } catch (e) {
    toast(`Wunsch gespeichert, die Datei aber nicht: ${e.message}`);
    return false;
  }
}
/**
 * Submit the request; false keeps the dialog open.
 * @param {{ for_guest?: string, title?: string, link?: string, material: string, color: string, qty: string, note: string, wanted_by?: string }} d
 * @param {WbLibModel|null} model
 * @param {(() => void)|null} after
 * @returns {Promise<false|void>}
 */
async function wishSubmit(d, model, after) {
  if (d.material === WISH_OTHER_MATERIAL) { d.material = inputValue('#wish-other-in').trim(); d.color = ''; }
  const file = $('#wish-file') && inputEl('#wish-file').files[0];
  if (file && file.size > WISH_MAX_FILE_BYTES) { toast('Die Datei ist größer als 100 MB'); return false; }
  if (!model && !wishFillTitle(d, file)) return false;
  const picture = $('#wish-photo') && inputEl('#wish-photo').files[0];
  let photo = '';
  try { photo = picture ? await wishPhotoDataUrl(picture) : ''; } catch { toast('Foto nicht lesbar'); return false; }
  if (d.for_guest) return wishForGuestSend(d, photo, after);
  const wish = await api('POST', 'wishes', { ...d, photo, model_id: model ? model.id : undefined });
  if (file && !(await wishUploadFile(wish.id, file))) {
    if (after) after();
    return;
  }
  toast(file ? 'Wunsch abgeschickt. Die App prüft die Datei.' : 'Wunsch abgeschickt');
  if (after) after();
}

/**
 * Materials for the purpose, as the server groups them (materialSelection in lib/inventory/material-help.js, same grouping as on the guest page):
 * matching ones on top, the first recommended; the rest only with "show other materials". With no purpose, "please advise" or nothing suitable: all.
 * @param {WbWishOptions} options
 * @param {string} purpose key
 * @param {boolean} all "show other materials" chosen
 * @returns {{ primary: string[], secondary: string[], hiddenCount: number, recommended: string, none: boolean }}
 */
function wishMaterialChoice(options, purpose, all) {
  const z = (options.purposes || []).find((x) => x.key === purpose);
  if (!z || !z.fitting || !z.fitting.length) {
    return { primary: options.materials.map((m) => m.material), secondary: [], hiddenCount: 0, recommended: '', none: !!(z && z.none_fitting) };
  }
  const other = z.others || [];
  return { primary: z.fitting, secondary: all ? other : [], hiddenCount: all ? 0 : other.length, recommended: z.recommended || '', none: false };
}
/**
 * Options of the material choice: "please advise", matching ones (recommended marked), the rest as a group if needed, "other …".
 * @param {WbWishOptions} options
 * @param {{ primary: string[], secondary: string[], recommended: string }} pick
 * @param {string} chosen preselected material
 * @returns {string} HTML
 */
function wishMaterialOptionsHtml(options, pick, chosen) {
  /** One option with help text. @type {(name: string) => string} */
  const option = (name) => {
    const m = options.materials.find((x) => x.material === name);
    return `<option value="${esc(name)}"${name === chosen ? ' selected' : ''}>${esc(name)}${name === pick.recommended ? ' (empfohlen)' : ''}${m && m.help
      ? `: ${esc(m.help)}` : ''}</option>`;
  };
  const secondary = pick.secondary.length ? `<optgroup label="andere Materialien">${pick.secondary.map(option).join('')}</optgroup>` : '';
  return `<option value="">weiß ich nicht, bitte beraten</option>${pick.primary.map(option).join('')}${secondary}
    <option value="${WISH_OTHER_MATERIAL}"${chosen === WISH_OTHER_MATERIAL ? ' selected' : ''}>anderes …</option>`;
}
/** Colors of the chosen material, help line, free field for "other …". @param {WbWishOptions} options @returns {void} */
function wishMaterialChosen(options) {
  const materialSelect = selectionField('#wish-mat'), colorSelect = selectionField('#wish-col');
  const material = options.materials.find((x) => x.material === materialSelect.value);
  const colors = material ? material.colors.filter((c) => c.color).map((c) => `<option>${esc(c.color)}</option>`).join('') : '';
  colorSelect.innerHTML = '<option value="">egal</option>' + colors;
  colorSelect.disabled = materialSelect.value === WISH_OTHER_MATERIAL;
  $('#wish-other').hidden = materialSelect.value !== WISH_OTHER_MATERIAL;
  $('#wish-mat-help').textContent = material && material.help ? material.help : '';
}
/**
 * Refill the material choice (by purpose or "show others"), set button and note accordingly.
 * @param {WbWishOptions} options
 * @param {boolean} all
 * @param {string|null} chosen null = preselect the purpose's recommendation
 * @returns {void}
 */
function wishMaterialFill(options, all, chosen) {
  const pick = wishMaterialChoice(options, selectionField('#wish-purpose').value, all), other = $('#wish-others');
  selectionField('#wish-mat').innerHTML = wishMaterialOptionsHtml(options, pick, chosen === null ? pick.recommended : chosen);
  other.hidden = !pick.hiddenCount;
  other.textContent = `andere Materialien zeigen (${pick.hiddenCount})`;
  $('#wish-no').hidden = !pick.none;
  wishMaterialChosen(options);
}
/**
 * Purpose shortens the material list (recommendation preselected), "show other materials" fetches the rest; colors matching the material.
 * @param {WbWishOptions} options
 * @returns {void}
 */
function wishWireMaterial(options) {
  selectionField('#wish-mat').addEventListener('change', () => wishMaterialChosen(options));
  selectionField('#wish-purpose').addEventListener('change', () => wishMaterialFill(options, false, null));
  $('#wish-others').addEventListener('click', () => wishMaterialFill(options, true, inputValue('#wish-mat')));
}

/**
 * Enter a print request – for a library model or free.
 * @param {WbLibModel|null} [model]
 * @param {(() => void)|null} [after]
 * @returns {Promise<void>}
 */
async function wishDialog(model = null, after = null) {
  /** @type {WbWishOptions} */
  let options = { materials: [], purposes: [] };
  try { options = await api('GET', 'wishes/options'); } catch { /* then without the material choice from stock */ }
  await wishForGuestPrepare(options, model);
  formOpenModal({ title: 'Druckwunsch', submitLabel: 'Wunsch eintragen', body: wishBodyHtml(model, options), onSubmit: (d) => wishSubmit(d, model, after) });
  wishWireMaterial(options);
  wishWireGuest();
}

/** Colors of the request pills: white text on these backgrounds has at least 4.5:1 (the chart colors in calibration.js do not carry white text) */
const WISH_PILLE = { info: '#1971c2', warn: '#a8480a', good: '#15803d', bad: '#c92a2a' };
/** Colors of the file line (text on the card, readable light and dark: the theme colors) */
const WISH_FILE_STATE = { checking: ['⏳', 'wird geprüft', 'var(--accent)'], clean: ['✓', 'geprüft, sauber', 'var(--ok)'], found:
  ['⚠', 'Virus gefunden, gelöscht', 'var(--danger)'],
  error: ['!', 'Prüfung fehlgeschlagen', 'var(--warn)'], unchecked: ['?', 'nicht geprüft', 'var(--warn)'] };

/**
 * Admin buttons for the file: view, download, library, rescan.
 * @param {WbWish} w
 * @returns {string} HTML
 */
function wishFileButtonsHtml(w) {
  const toLibrary = w.model_id ? '' : `<button type="button" class="btn sm" data-wlib="${w.id}">${iconHtml('library')} In die Bibliothek</button>`;
  if (w.file_state !== 'clean') {
    // not scanned successfully: rescan first; view/download only explicitly (confirmation, gets logged)
    return `<div class="btn-row" data-css="margin-top:4px"><button type="button" class="btn sm" data-wscan="${w.id}">↻ Neu prüfen</button>` +
      `${isAdmin() ? `<button type="button" class="btn sm" data-wanyway="${w.id}">${iconHtml('alert')} Trotzdem öffnen …</button>${toLibrary}` : ''}</div>`;
  }
  return `<div class="btn-row" data-css="margin-top:4px"><button type="button" class="btn sm" data-wview="${w.id}">Ansehen</button>` +
    `<a class="btn sm" href="/api/wishes/${w.id}/file">${iconHtml('download')} Datei</a>${toLibrary}</div>`;
}

/**
 * Row for the attached file with scan status; for admins with buttons once the file is released.
 * @param {WbWish} w
 * @param {boolean} admin
 * @returns {string} HTML
 */
const wishFileLine = (w, admin) => {
  if (!w.file_name) return '';
  const [icon, text, color] = WISH_FILE_STATE[w.file_state] || ['?', w.file_state, 'var(--muted)'];
  const usable = !['checking', 'found'].includes(w.file_state);
  const note = w.file_note && admin ? `<br><span class="muted">${esc(w.file_note)}</span>` : '';
  return `<div class="line2">${iconHtml('clip')} ${esc(w.file_name)} · ${fmtBytes(w.file_size || 0)} · <b data-css="color:${cssCol(color)}">${icon} ${text}</b>${note}</div>
    ${admin && usable ? wishFileButtonsHtml(w) : ''}`;
};

/**
 * Preview of the request file: 3D view, otherwise the thumbnail.
 * @param {WbWish} w
 * @param {boolean} [anyway] explicitly open a file that was not scanned successfully (after confirmation, server logs it)
 * @returns {Promise<void>}
 */
async function wishPreview(w, anyway = false) {
  const q = anyway ? '?anyway=1' : '';
  formOpenModal({ title: w.file_name, submitLabel: 'Schließen',
    body: (anyway ? `<p class="small warn-txt">Nicht erfolgreich auf Viren geprüft. <a href="/api/wishes/${w.id}/file?anyway=1">${
      iconHtml('download')} Datei trotzdem laden</a></p>` : '') +
      '<img id="wp-img" alt="" data-css="max-width:100%;display:none;border-radius:8px"><canvas class="lib-view" id="wp-cv" width="800" height="800" ' +
      'data-css="width:100%;aspect-ratio:1;background:var(--card2,#8881);border-radius:10px"></canvas><div class="small muted" id="wp-info" ' +
        'data-css="text-align:center">3D-Ansicht lädt …</div>', onSubmit() {} });
  const info = $('#wp-info'), canvas = /** @type {HTMLCanvasElement} */ ($('#wp-cv'));
  try {
    const response = await fetch(`/api/wishes/${w.id}/mesh${q}`);
    // error response without JSON: then the HTTP status is enough as a message
    if (!response.ok) throw new Error((await response.json().catch(() => ({}))).error || `HTTP ${response.status}`);
    const triangles = new Float32Array(await response.arrayBuffer());
    libraryMeshView(canvas, triangles);
    const boundingBox = JSON.parse(response.headers.get('X-Bbox') || 'null');
    info.textContent = `${boundingBox ? `${boundingBox.map((x) => fmtNum(x, 1)).join(' × ')} mm · ` : ''}ziehen = drehen, Rad/zwei Finger = zoomen`;
  } catch (e) {
    canvas.style.display = 'none';
    const image = /** @type {HTMLImageElement} */ ($('#wp-img'));
    image.src = `/api/wishes/${w.id}/thumb${q}`;
    image.onload = () => { image.style.display = 'block'; };
    info.textContent = e.message;
  }
}

const WISH_COLORS = { new: WISH_PILLE.info, changed: WISH_PILLE.info, query: WISH_PILLE.warn, accepted: WISH_PILLE.warn, printed: WISH_PILLE.good,
  collected: '#5d6b67',
  rejected: WISH_PILLE.bad, withdrawn: '#5d6b67' };

/**
 * Thumbnail of the model, otherwise 🙋.
 * @param {WbWish} w
 * @returns {string} HTML
 */
function wishThumbHtml(w) {
  const photo = invitePhotoHtml(w); // photo for the wish (invitations.js)
  if (photo) return photo;
  return w.model && w.model.thumb
    ? `<img src="/api/library/${w.model.id}/thumb" alt="" data-css="width:52px;height:52px;object-fit:contain;border-radius:6px">`
    : '<span class="wish-emoji" aria-hidden="true" data-css="font-size:1.8rem">' + iconHtml('wishes') + '</span>';
}

/**
 * Admin buttons by status: accept/reject (with "Changed" also "Seen") → printed → picked up.
 * @param {WbWish} w
 * @returns {string} HTML
 */
function wishAdminButtonsHtml(w) {
  let statusButtons = '';
  const at = `data-from="${w.status}" data-mark="${w.seen_mark}"`; // what this card shows: the server refuses a decision when it is another by now
  if (WISH_OPEN.includes(w.status)) statusButtons = `<button type="button" class="btn sm primary" data-wplan="${w.id}" ${at}>✓ Annehmen</button>` +
    `<button type="button" class="btn sm" ${at} data-wst="${w.id}" data-s="rejected">Ablehnen</button>`;
  // "Seen": no longer counts in the red number, the request stays open and "Changed"
  const markAt = `data-wseen="${w.id}" data-mark="${w.seen_mark}"`;
  if (!w.seen && (w.status === 'changed' || w.guest_hint === 'late')) statusButtons += `<button type="button" class="btn sm" ${markAt}>✓ Gesehen</button>`;
  if (wmNothingPrinted(w)) statusButtons += `<button type="button" class="btn sm primary" data-wplan="${w.id}" ${at}>Neu einplanen</button>` +
    `<button type="button" class="btn sm" ${at} data-wst="${w.id}" data-s="rejected">Ablehnen</button>`;
  if (w.status === 'accepted') statusButtons += `<button type="button" class="btn sm primary" ${at} data-wst="${w.id}" data-s="printed">Gedruckt</button>`;
  if (w.status === 'printed') statusButtons += `<button type="button" class="btn sm" ${at} data-wst="${w.id}" data-s="collected">Abgeholt</button>`;
  const notes = `${wishLeftoverHtml(w)}${pickupHtml(w)}`;
  return `${notes}<div class="btn-row wish-buttons" data-css="margin-top:6px">${statusButtons}${wmButtonHtml(w)}${inviteWishButtonsHtml(w)}` +
    `<button type="button" class="icon-btn" data-wdel="${w.id}" ${at} aria-label="Löschen">${ICON.trash}</button></div>`;
}

/**
 * Whoever made the request can still withdraw a new request.
 * @param {WbWish} w
 * @returns {string} HTML
 */
function wishGuestButtonsHtml(w) {
  return w.status === 'new'
    ? `<div class="btn-row" data-css="margin-top:6px">`
      + `<button type="button" class="btn sm" data-wst="${w.id}" data-s="withdrawn" data-from="${w.status}" data-mark="${w.seen_mark}">Zurückziehen</button></div>` : '';
}

/** Short time of a message (date and time). @param {string} iso @returns {string} */
const wishTime = (iso) => { const d = new Date(iso); return Number.isNaN(d.getTime()) ? '' : d.toLocaleString('de-DE', { dateStyle: 'short', timeStyle: 'short' }); };
/**
 * One message in the history; a change of material or color (art) carries a class and a lead-in.
 * @param {WbWishMessage} m message
 * @param {WbWish} w wish (its photos)
 * @returns {string} HTML
 */
function wishMessageHtml(m, w) {
  const change = m.kind === 'change', question = m.kind === 'question';
  const cls = `wish-message${m.sender === 'guest' ? ' gast' : ''}${m.unread ? ' neu' : ''}${change ? ' aenderung' : ''}`;
  const kind = `${change ? 'Geändert · ' : ''}${question ? 'Frage · ' : ''}`;
  const head = `${m.unread ? '<span class="wish-new">neu</span> ' : ''}${kind}<b>${esc(m.name)}</b> · ${esc(wishTime(m.created_at))}`;
  return `<div class="${cls}"><span class="small muted">${head}</span><div>${esc(m.text)}</div>${wishImagesHtml(w, m.id)}</div>`;
}
/**
 * Photos the guest sent with the request (messageId null) or with a message: preview, click opens the photo large;
 * what is not there yet or was rejected appears as a sentence.
 * @param {WbWish} w
 * @param {number|null|undefined} messageId number of the message in the app or null for the photos on the request
 * @returns {string} HTML
 */
function wishImagesHtml(w, messageId) {
  const list = (w.images || []).filter((b) => (b.message_id ?? null) === (messageId ?? null));
  if (!list.length) return '';
  /** One photo as a preview or as a sentence about its state. @param {NonNullable<WbWish['images']>[number]} b @param {number} i @returns {string} */
  const one = (b, i) => {
    if (b.status === 'ok') {
      const src = `/api/wishes/${w.id}/image?n=${b.id}`;
      const img = `<img src="${src}" alt="Foto ${i + 1} vom Gast" loading="lazy">`;
      return `<a href="${src}" target="_blank" rel="noopener noreferrer" class="wish-image" title="Foto groß öffnen">${img}</a>`;
    }
    return `<span class="small muted">Foto ${i + 1}: ${b.status === 'pending' ? 'wird geholt …' : `abgelehnt (${esc(b.reason || 'unbekannt')})`}</span>`;
  };
  return `<div class="wish-images">${list.map(one).join(' ')}</div>`;
}
/**
 * Message on the request and the message history (who, when, what – all escaped; the workshop appears under its workshop name).
 * @param {WbWish} w
 * @returns {string} HTML
 */
function wishTextsHtml(w) {
  const note = w.note ? `<div class="line2">„${esc(w.note)}“</div>` : '';
  const { shown: show, hiddenCount } = wishHistoryVisible(w);
  const older = hiddenCount ? `<button type="button" class="linkbtn small" data-older="${w.id}">ältere anzeigen (${hiddenCount})</button>` : '';
  const history = show.map((m) => wishMessageHtml(m, w)).join('');
  return note + wishImagesHtml(w, null) + (history ? `<div class="wish-history">${older}${history}</div>` : '');
}
/**
 * Which messages the card shows: all after "show older" or when there are few; otherwise the last WISH_HISTORY_SHORT and all new ones.
 * @param {WbWish} w
 * @returns {{ shown: WbWishMessage[], hiddenCount: number }}
 */
function wishHistoryVisible(w) {
  const entries = w.messages || [];
  if (wishOlder[w.id] || entries.length <= WISH_HISTORY_SHORT) return { shown: entries, hiddenCount: 0 };
  const firstNew = entries.findIndex((m) => m.unread);
  const from = Math.min(entries.length - WISH_HISTORY_SHORT, firstNew < 0 ? entries.length : firstNew);
  return { shown: entries.slice(from), hiddenCount: from };
}
/** Name under which a deleted guest stays in requests (like the deleted-guest name in lib/gateway/gateway-guest-delete.js) */
const WISH_DELETED_NAME = 'gelöschter Gast';
/** Note on the request card of a deleted guest (instead of the message field) */
const WISH_GUEST_REMOVE_TEXT = 'Der Gast ist gelöscht. Zu diesem Wunsch kannst du nichts mehr schreiben, und es geht nichts mehr an den Gast-Zugang.';
/**
 * Does the request belong to a deleted guest? Then no account is attached any more: messages and changes reach nobody, the gateway gets nothing.
 * @param {WbWish} w
 * @returns {boolean}
 */
const wishGuestRemove = (w) => w.user_id == null && w.user_name === WISH_DELETED_NAME;
/**
 * Note for the workshop with the guest's name: they have replied since the last edit, changed the request, or both.
 * @param {WbWish} w
 * @returns {string} HTML
 */
const wishGuestHintHtml = (w) => {
  if (!w.guest_hint || wishGuestRemove(w)) return ''; // a deleted guest no longer replies
  const name = esc(w.user_name || 'Gast');
  if (w.guest_hint === 'late') return ` <span class="pill">${iconHtml('clock')} ${name} wollte etwas ändern: zu spät, es gilt deine Fassung</span>`;
  if (w.guest_hint === 'withdrawn') return ` <span class="pill">✖ ${name} hat zurückgezogen</span>`;
  const parts = [w.guest_hint !== 'changed' ? `${name} hat geantwortet` : '', w.guest_hint !== 'answer' ? `von ${name} geändert` : ''];
  return ` <span class="pill">${parts.filter(Boolean).join(' · ')}</span>`;
};

/**
 * Text of the badge for unread guest messages. If the status itself already says "New", the badge says "Message", so "New" does not appear twice (l12d3-14).
 * @param {WbWish} w
 * @returns {string}
 */
function wishNewMark(w) {
  const n = w.unread_messages || 0;
  if (w.status_label === 'Neu') return n > 1 ? `${n} Nachrichten` : 'Nachricht';
  return n > 1 ? `${n} neu` : 'Neu';
}
/** The guest's proposal; other roles than the admin read who confirms it. @param {WbWish} w @returns {string} HTML */
const wishProposalHtml = (w) => ` <span class="pill">${iconHtml('calendar')} ${esc(w.user_name || 'Gast')} schlägt einen Termin vor${
  me?.role === 'admin' ? '' : ' · ein Admin bestätigt ihn'}</span>`;
/**
 * Header of a request card for expanding and collapsing: title, status, "New", message count and – collapsed – the latest one on a line.
 * @param {WbWish} w
 * @param {boolean} isOpen
 * @param {boolean} admin
 * @returns {string} HTML
 */
function wishHeadHtml(w, isOpen, admin) {
  const entries = w.messages || [], last = entries[entries.length - 1];
  const fresh = w.unread_messages ? ` <span class="wish-new">${wishNewMark(w)}</span>` : '';
  const number = entries.length ? ` <span class="small muted">${iconHtml('chat')} ${entries.length}</span>` : '';
  const short = !isOpen && last ? `<span class="wish-last small muted">${esc(last.name)}: ${esc(last.text)}</span>` : '';
  const hints = admin ? wishGuestHintHtml(w) + (wishProposed(w) ? wishProposalHtml(w) : '') : '';
  return `<button type="button" class="wish-head" data-wexpand="${w.id}" aria-expanded="${isOpen}"><span class="wish-arrow" aria-hidden="true">${isOpen ? '▾' : '▸'
    }</span><span class="wish-head-text"><b>${esc(w.title)}</b>${w.qty > 1 ? ` × ${w.qty}` : ''} <span class="pill" data-css="background:${cssCol(WISH_COLORS[
    w.status])};color:#fff">${esc(w.status_label)}</span>${admin && w.seen && w.status === 'changed' ? ' <span class="small muted">gesehen</span>' : ''}${
    hints}${fresh}${number}${short}</span></button>`;
}
/**
 * Card of a request (frame with fixed id so it can redraw on its own); admin shows sender and admin buttons.
 * @param {WbWish} w
 * @param {boolean} admin
 * @returns {string} HTML
 */
const wishCard = (w, admin) => `<div class="item wish-card" id="wish-card-${w.id}" data-css="align-items:flex-start">${wishCardInnerHtml(w, admin)}</div>`;
/**
 * Workshop: requested color not in stock → the nearest varieties (brand, name, color code) from the filament database.
 * @param {WbWish} w
 * @returns {string} HTML
 */
function wishColorSuggestionHtml(w) {
  const v = w.color_suggestion;
  if (!v || v.in_stock) return '';
  const entries = v.suggestions.map((x) => `${dot('', 'sm', x.hex)} ${esc(x.maker)} ${esc(x.material)} „${esc(x.name)}“ <span class="muted">${esc(x.hex)}</span>`).join(' · ');
  return `<div class="line2">${iconHtml('colors')} Diese Farbe ist nicht im Lager${entries ? `. Am nächsten dran: ${entries}` :
    ' (die Farbliste der Hersteller ist noch nicht geladen)'}</div>`;
}
/**
 * More colors of a multicolor print (guest wish, lib/guests/wish-guest.js furtherColors): „ + Rot ● + #3366ff ●“.
 * @param {WbWish} w
 * @returns {string} HTML
 */
const wishMoreColorsHtml = (w) => (w.more_colors || []).map((m) => ` + ${m.color ? esc(m.color) : ''}${
  m.hex ? ` ${dot('', 'sm', m.hex)} <span class="muted small">${esc(m.hex)}</span>` : ''}`).join('');
/**
 * Workshop: what the request has cost so far (all prints in the request's project, including failed prints) – even if the guest pays nothing.
 * @param {WbWish} w
 * @returns {string} HTML (empty without prints)
 */
const wishCostsHtml = (w) => (w.costs && w.costs.prints ? `<div class="line2">${iconHtml('costs')} Bisher gekostet: <b>${fmtEur(w.costs.amount)}</b>
  <span class="muted small">(${w.costs.prints} ${w.costs.prints === 1 ? 'Druck' : 'Drucke'} im Projekt)</span></div>` : '');
/**
 * Content of a request card: collapsed only the header, expanded everything.
 * @param {WbWish} w
 * @param {boolean} admin
 * @returns {string} HTML
 */
const wishCardInnerHtml = (w, admin) => {
  if (!wishIsOpen(w)) return `<span class="grow" data-css="min-width:0">${wishHeadHtml(w, false, admin)}</span>`;
  const named = !(typeof viewerOnly === 'function' && viewerOnly()) && (w.user_name || !me?.areas);
  const author = admin && named ? `von <b>${esc(w.user_name || '?')}</b>${w.link_id ? ' (alter Wunsch-Link)' : ''} · ` : '';
  const details = `${w.purpose_text ? ` · Wofür: ${esc(w.purpose_text)}` : ''}${wishMaterialHtml(w)}`;
  const due = w.state?.due_date ? ` · Fertig bis ${fmtDate(w.state.due_date)}` : '';
  const state = w.state ? `<div class="line2">${iconHtml('projects')} Stand: <b>${esc(w.state.text)}</b>${due}</div>${w.state.reprint_open ? WISH_REPRINT_HINT : ''}` : '';
  const link = w.link ? `<div class="line2">${wishLinkOk(w.link) ? `<a href="${esc(w.link)}" target="_blank" rel="noopener noreferrer">${iconHtml('link')} Link öffnen</a>`
    : esc(w.link)}</div>` : '';
  return `${wishThumbHtml(w)}<span class="grow" data-css="min-width:0">${wishHeadHtml(w, true, admin)}
    <div class="line2">${author}${fmtDate(w.created_at.slice(0, 10))}${details}</div>
    ${wmListHtml(w, admin)}${link}${admin ? wishColorSuggestionHtml(w) : ''}${wishFileLine(w, admin)}${wishTextsHtml(w)}${state}${wishAppointmentHtml(w, admin)}${
    admin ? wishCostsHtml(w) : ''}
    ${admin ? wishWriteHtml(w) + wishAdminButtonsHtml(w) : wishGuestButtonsHtml(w)}</span>`;
};

/**
 * @typedef {{ date: string, count: number, hours: number, too_much: boolean, next_free: string|null, limits: { max: number, hours: number },
 *   items: Array<{ name: string, hours: number }> }} WishTag load on one day (GET wishes/<id>/appointment)
 */
/**
 * Dates on the request (feature "dates on the print request"): the guest's desired date and "Done by" with a button to set it. Also afterwards for
 * accepted requests; without a desired date and without a button the row is omitted.
 * @param {WbWish & { wanted_by?: string|null, done_by?: string|null }} w
 * @param {boolean} admin
 * @returns {string} HTML
 */
function wishAppointmentHtml(w, admin) {
  if (!feat('wish_dates') || (!w.wanted_by && !w.done_by && !(admin && w.status === 'accepted'))) return '';
  const confirmed = w.wanted_by && w.done_by ? (w.done_by === w.wanted_by ? ' (übernommen)' : ` (geplant: ${fmtDate(w.done_by)})`) : '';
  const wishRow = w.wanted_by ? `<div class="line2">${iconHtml('calendar')} Wunschtermin: <b>${fmtDate(w.wanted_by)}</b>${confirmed}</div>` : '';
  const buttonEl = admin && w.status === 'accepted'
    ? `<div class="line2">Fertig bis: <b>${w.done_by ? fmtDate(w.done_by) : 'noch offen'}</b> <button type="button" class="btn sm" data-wdate="${w.id}">${
      w.done_by ? 'Ändern' : 'Termin eintragen'}</button></div>` : '';
  return wishRow + buttonEl;
}
/**
 * Content of the "Done by" window: note on the desired date, date field, place for the load, "delete date" if needed.
 * @param {WbWish & { wanted_by?: string|null, done_by?: string|null }} w
 * @param {string} start preset day
 * @returns {string} HTML
 */
function wishAppointmentFormHtml(w, start) {
  const guest = esc(w.user_name || 'Der Gast');
  const wishRow = w.wanted_by ? `<p data-css="margin-top:0"><b>${guest}</b> hätte es gern bis <b>${fmtDate(w.wanted_by)}</b>. Übernehmen oder einen anderen Tag wählen.</p>` : '';
  const remove = w.done_by ? '<p class="small"><label class="check"><input type="checkbox" name="clear"> Termin wieder löschen</label></p>' : '';
  const creates = w.state ? '' : '<p class="small muted">„Fertig bis“ braucht ein Projekt. Gibt es noch keins, legt Layerholm es dafür an.</p>';
  return `${wishRow}${creates}<label class="field">Fertig bis<input type="date" name="done_by" value="${esc(start)}"${dateAttrs(daysFromToday(DATE_APPOINTMENT_DAYS))}></label>
    <div id="wish-tag" class="small" data-css="margin-top:8px"></div>${remove}`;
}
/**
 * "Done by" for a request: choose a day, the load shows right below (just a note – the day can always be set).
 * After accepting with a desired date, the dialog comes with the check of the desired date; otherwise from the button on the card.
 * @param {WbWish & { wanted_by?: string|null, done_by?: string|null }} w
 * @param {WishTag|null} check check of the desired date (after accepting), otherwise null
 * @param {() => void} again
 * @returns {void}
 */
function wishAppointmentDialog(w, check, again) {
  const start = check && check.too_much && check.next_free ? check.next_free : w.done_by || w.wanted_by || '';
  formOpenModal({
    title: check ? 'Fertig bis: Wunschtermin prüfen' : 'Fertig bis', submitLabel: 'Fertig bis setzen', cancelLabel: check ? 'Später' : 'Abbrechen',
    body: wishAppointmentFormHtml(w, start),
    /**
     * Set or delete the date on the request.
     * @param {Object<string, any>} f Formularwerte
     * @returns {Promise<boolean|void>}
     */
    async onSubmit(f) {
      if (!f.done_by && !f.clear) { toast('Wähle einen Tag'); return false; }
      if (!await wishDateStill(w, f.clear ? '' : f.done_by)) return false;
      await api('POST', `wishes/${w.id}/appointment`, { done_by: f.clear ? null : f.done_by });
      toast(f.clear ? 'Termin gelöscht' : `Fertig bis ${fmtDate(f.done_by)}`);
      again();
    },
  });
  const fieldName = /** @type {HTMLInputElement|null} */ ($('#modal [name="done_by"]')), hint = $('#wish-tag');
  if (check && start === check.date && hint) { // already checked: show the response to accepting
    hint.innerHTML = wishTagHintHtml(check);
    $('#wish-day-free', hint)?.addEventListener('click', () => { fieldName.value = String(check.next_free); wishTagCheck(w.id, fieldName, hint); });
  } else wishTagCheck(w.id, fieldName, hint);
  fieldName?.addEventListener('change', () => wishTagCheck(w.id, fieldName, hint));
}

/** Ask before a date set elsewhere since the window opened is overwritten. @param {{ id: number, done_by?: string|null }} w @param {string} typed @returns {Promise<boolean>} */
const wishDateStill = (w, typed) => formChangesOne('Fertig bis', { typed, seen: w.done_by || '', shown: (v) => (v ? fmtDate(v) : '–'),
  load: async () => (await api('GET', 'wishes')).items.find((x) => x.id === w.id)?.done_by || '' });
/** Accept a wish (puts it into the queue). @param {number|string} id @param {() => void} again @returns {Promise<void>} */
async function wishPlan(id, again, from, mark) {
  try {
    const reply = await api('POST', `wishes/${id}/plan`, { from, seen_mark: mark });
    toast('Angenommen, der Wunsch steht in der Warteschlange. Für die Tafel: „Projekt anlegen“ an der Karte');
    again();
    if (reply.appointment_check) wishAppointmentDialog(reply, reply.appointment_check, again);
  } catch (e) { wishFailed(e, again); }
}

/** Show the error; 409 means the page is old (another state meanwhile), so it loads anew. @param {any} e @param {() => void} again @returns {void} */
function wishFailed(e, again) {
  fail(e);
  if (e.status === 409) again();
}

/**
 * Text in the message field of a request card (empty if there is no field).
 * @param {number|string} id wish
 * @returns {string}
 */
const wishFieldText = (id) => { const fieldEl = $(`#wish-text-${id}`); return fieldEl ? /** @type {HTMLTextAreaElement} */ (fieldEl).value.trim() : ''; };
/** Longest reason for the guest (server: REJECT_REASON_MAX in lib/printing/print-wishes.js) */
const WISH_REASON_MAX = 500;
const wishReasons = /** @type {Record<string, string>} */ ({}); // typed into a refused rejection: offered again
/**
 * Confirmation before rejecting: title, buttons "Reject" and "Cancel", below an optional reason for the guest. Cancel changes nothing.
 * Text the workshop already typed in the card's message field appears as a suggestion in the field.
 * @param {number|string} id wish
 * @param {() => void} again
 * @returns {void}
 */
function wishRejectDialog(id, again, from, mark) {
  const draft = textCut(wishReasons[id] ?? wishFieldText(id), WISH_REASON_MAX);
  /** Send the rejection with the reason from the window. @param {Record<string, any>} d form values @returns {Promise<void>} */
  async function reject(d) {
    const reason = textCut(String(d.reason || '').trim(), WISH_REASON_MAX);
    try {
      await api('PUT', `wishes/${id}`, { status: 'rejected', reason, from, seen_mark: mark });
      delete wishReasons[id];
    } catch (e) { if (e.status !== 409) throw e; wishReasons[id] = reason; fail(e); } // an old page: show why, close the window and load anew
    again();
  }
  formOpenModal({ title: 'Wunsch ablehnen?', submitLabel: 'Ablehnen', cancelLabel: 'Abbrechen',
    body: `<label class="field full">Grund für den Gast (freiwillig)<textarea name="reason" rows="3" maxlength="${WISH_REASON_MAX}"
      placeholder="z. B. passt nicht zu meinen Druckern">${esc(draft)}</textarea></label>
      <p class="small muted" data-css="margin:6px 0 0">Der Gast sieht, dass du den Wunsch abgelehnt hast, und liest den Grund auf seiner Seite.</p>`,
    onSubmit: reject });
}
/**
 * Set the status per data-s; "Reject" asks first (and accepts an optional reason for the guest) – no browser dialog.
 * @param {HTMLButtonElement} button
 * @param {() => void} again
 * @returns {Promise<void>}
 */
async function wishSetStatus(button, again) {
  const { from, mark } = button.dataset;
  if (button.dataset.s === 'rejected') { wishRejectDialog(button.dataset.wst, again, from, mark); return; }
  try {
    await api('PUT', `wishes/${button.dataset.wst}`, { status: button.dataset.s, from, seen_mark: mark });
    again();
  } catch (e) { wishFailed(e, again); }
}

/**
 * "Message" field on the request card below the history (instead of a browser dialog).
 * @param {WbWish} w
 * @returns {string} HTML
 */
function wishWriteHtml(w) {
  if ((typeof viewerOnly === 'function' && viewerOnly()) || (typeof areaOff === 'function' && areaOff('wishes'))) return '';
  // own request (workshop enters for itself): a message to oneself makes no sense (l2d2-12)
  if (me && w.user_id != null && w.user_id === me.id) return '';
  if (wishGuestRemove(w)) return `<p class="small muted">${WISH_GUEST_REMOVE_TEXT}</p>`;
  // Question (default) sets "follow-up" before acceptance, afterwards the status stays; the guest sees "Reply expected". Info always leaves the status.
  // Closed requests (picked up, rejected, withdrawn): the guest can no longer reply, so no choice.
  const choice = WISH_OPEN.includes(w.status) || WISH_QUESTION_AFTER.includes(w.status);
  const type = choice ? `<select id="wish-kind-${w.id}" aria-label="Art der Nachricht"><option value="question">Frage (Gast soll antworten)</option>
    <option value="info">Info (keine Antwort nötig)</option></select>` : '';
  return `<form class="wish-write" data-wform="${w.id}" data-mark="${w.seen_mark}" novalidate><textarea id="wish-text-${w.id}" name="text" rows="2" maxlength="1000"
    placeholder="Nachricht an ${esc(w.user_name || 'den Wünschenden')}" aria-label="Nachricht zum Wunsch"></textarea>
    ${type}<button type="submit" class="btn sm">Senden</button></form>`;
}
/**
 * Message from the workshop into the history. As "question" it may move the request to "follow-up" and rests on the card's mark, as "info" not.
 * @param {number|string} id
 * @param {() => any} again
 * @param {string} [mark]
 * @returns {Promise<void>}
 */
async function wishAnswer(id, again, mark) {
  const text = wishFieldText(id);
  if (!text) { toast('Schreibe zuerst eine Nachricht'); return; }
  const kindEl = $(`#wish-kind-${id}`);
  const kind = kindEl ? /** @type {HTMLSelectElement} */ (kindEl).value : 'question';
  try {
    toast(wmSentText(await api('POST', `wishes/${id}/question`, { text, kind, seen_mark: kind === 'question' ? mark : undefined })));
    again();
  } catch (e) {
    fail(e);
    if (e.status === 409) await wmKeepText(again, id, text);
  }
}

/** Delete a request after a follow-up question. @param {number|string} id @param {() => void} again @param {string} [mark] @returns {Promise<void>} */
async function wishDelete(id, again, mark) {
  if (!confirm('Wunsch löschen? Er ist dann endgültig weg, es gibt dafür keinen Papierkorb.')) return;
  try {
    await api('DELETE', `wishes/${id}?seen_mark=${mark}`);
    again();
  } catch (e) { wishFailed(e, again); }
}

/**
 * Have the file scanned for viruses again; afterwards redraw in any case.
 * @param {HTMLButtonElement} button
 * @param {() => void} again
 * @returns {Promise<void>}
 */
async function wishRescan(button, again) {
  await withBusy(button, async () => {
    try { await api('POST', `wishes/${button.dataset.wscan}/scan`); } catch (e) { fail(e); }
    again(); // redraw in every case – until then the button stays locked
  }, 'prüft …', { staysBlocked: true });
}

/**
 * Request file into the library; if it is not scanned clean, the server asks back ("anyway").
 * @param {WbWish} wish
 * @param {() => void} again
 * @returns {Promise<void>}
 */
async function wishToLibrary(wish, again) {
  /** Copy the request file into the library (anyway = even if it already exists there). */
  const copy = async (anyway) => {
    await api('POST', `wishes/${wish.id}/library`, { folder: 'Wünsche', anyway });
    toast('In der Bibliothek (Ordner „Wünsche“)');
    again();
  };
  let error = null;
  try { await copy(false); } catch (e) { error = e; }
  if (!error) return;
  if (error.reason !== 'file_unchecked') { fail(error); return; }
  if (!confirm(`${error.message}\n\nNur übernehmen, wenn du dem Absender vertraust.`)) return;
  try { await copy(true); } catch (e) { fail(e); }
}

/**
 * Wire up the buttons of the request cards (admin and guest view).
 * @param {HTMLElement} root
 * @param {WbWish[]} list requests
 * @param {() => void} again redraw
 * @returns {void}
 */
function wishWireButtons(root, list, again, poll = true) {
  $$('[data-wplan]', root).forEach((b) => b.addEventListener('click', lockedClick(() => wishPlan(b.dataset.wplan, again, b.dataset.from, b.dataset.mark))));
  $$('[data-wdate]', root).forEach((b) => b.addEventListener('click', () => wishAppointmentDialog(calibFindById(list, b.dataset.wdate), null, again)));
  /** @type {HTMLButtonElement[]} */ ($$('[data-wst]', root)).forEach((b) => b.addEventListener('click', lockedClick(() => wishSetStatus(b, again))));
  $$('[data-wform]', root).forEach((form) => form.addEventListener('submit', lockedSubmit(() => wishAnswer(form.dataset.wform, again, form.dataset.mark))));
  $$('[data-wseen]', root).forEach((b) => b.addEventListener('click', lockedClick(async () => {
    try { await api('PUT', `wishes/${b.dataset.wseen}`, { seen: true, seen_mark: b.dataset.mark }); again(); } catch (e) { wishFailed(e, again); }
  })));
  $$('[data-wdel]', root).forEach((b) => b.addEventListener('click', lockedClick(() => wishDelete(b.dataset.wdel, again, b.dataset.mark))));
  $$('[data-wview]', root).forEach((b) => b.addEventListener('click', () => wishPreview(calibFindById(list, b.dataset.wview))));
  $$('[data-wanyway]', root).forEach((b) => b.addEventListener('click', () => {
    if (!confirm('Diese Datei wurde nicht erfolgreich auf Viren geprüft. Nur öffnen, wenn du dem Absender vertraust. Die App protokolliert das.')) return;
    wishPreview(calibFindById(list, b.dataset.wanyway), true);
  }));
  /** @type {HTMLButtonElement[]} */ ($$('[data-wscan]', root)).forEach((b) => b.addEventListener('click', () => wishRescan(b, again)));
  $$('[data-wlib]', root).forEach((b) => b.addEventListener('click', lockedClick(() => wishToLibrary(calibFindById(list, b.dataset.wlib), again))));
  wmWire(root, list, again);
  inviteWireWishButtons(root, list, again);
  pickupWire(root, again);
  $$('[data-wexpand],[data-older]', root).forEach((b) => b.addEventListener('click', () => wishCardClick(b, list, again)));
  // a scan is still running, check again right away
  if (poll) wishPollScan(root, list, again);
}
/** While a file of one of the requests is still being scanned, redraw soon. @param {HTMLElement} root @param {WbWish[]} list @param {() => void} again @returns {void} */
function wishPollScan(root, list, again) {
  if (list.some((w) => w.file_state === 'checking')) setTimeout(() => { if (root.isConnected) again(); }, WISH_SCAN_POLL_MS);
}

/**
 * Expand/collapse the card (choice remembered on the device) or show older messages; only this card is redrawn – text in other
 * message fields stays. Collapsing after viewing: the new items count as seen.
 * @param {HTMLElement} buttonEl
 * @param {WbWish[]} list
 * @param {() => void} again
 * @returns {void}
 */
function wishCardClick(buttonEl, list, again) {
  const w = calibFindById(list, buttonEl.dataset.wexpand || buttonEl.dataset.older), card = w && $(`#wish-card-${w.id}`);
  if (!w || !card) return;
  if (buttonEl.dataset.older) wishOlder[w.id] = true;
  else {
    const isOpen = !wishIsOpen(w);
    if (isOpen && w.guest_hint === 'withdrawn' && !w.seen) wishWithdrawalSeen(w);
    if (!isOpen) w.unread_messages = 0;
    wishChoice()[w.id] = isOpen;
    store.set(WISH_STORAGE_OPEN, wishChoice());
  }
  card.innerHTML = wishCardInnerHtml(w, true);
  wishWireButtons(card, [w], again);
  wishReadReport([w]);
}
/** A withdrawn card was opened: it no longer counts. @param {WbWish} w @returns {void} */
function wishWithdrawalSeen(w) {
  w.seen = 1;
  api('PUT', `wishes/${w.id}`, { seen: true }).then(wishUpdateBadge).catch(() => { w.seen = 0; }); // tried again at the next opening
}
/**
 * Cards shown open with something new (messages of the guest) count as read: PUT wishes/<id> { read_until }. It changes neither the state
 * nor "seen". The card stays open until it is closed.
 * @param {WbWish[]} list
 * @returns {void}
 */
function wishReadReport(list) {
  for (const w of list) {
    const until = Math.max(0, ...(w.messages || []).map((m) => m.id || 0));
    if (!w.unread_messages || !wishIsOpen(w) || (wishReported[w.id] || 0) >= until) continue;
    wishReported[w.id] = until;
    if (wishChoice()[w.id] === undefined) { wishChoice()[w.id] = true; store.set(WISH_STORAGE_OPEN, wishChoice()); }
    api('PUT', `wishes/${w.id}`, { read_until: until }).then(wishUpdateBadge).catch(() => { wishReported[w.id] = 0; }); // only a marker, tried again on the next view
  }
}

/** The cards on the page count as read, open and finished ones alike: a finished one with a new message counts in the red number too. */
const wishShownReport = (/** @type {WbWish[]} */ items) => wishReadReport(items.filter((w) => $(`#wish-card-${w.id}`)));
/** What the two ways of accepting do: once above the cards, only while a card offers both. @param {WbWish[]} open @returns {string} HTML */
function wishAcceptHelpHtml(open) {
  if (wishViewer() || !feat('projects') || !open.some((w) => WISH_OPEN.includes(w.status) && !w.project_id)) return '';
  return '<div class="small muted" data-css="margin:0 2px 8px"><b>Annehmen</b> setzt den Wunsch in die Warteschlange, noch ohne Druckdatei. '
    + 'Die Datei verknüpfst du später. '
    + '<b>Als Projekt annehmen</b> legt ein Projekt mit Fortschritt und Tafel an. Die Warteschlange bleibt dabei leer.</div>';
}
/**
 * Admin page: open requests, below them collapsed the finished ones.
 * @param {WbWish[]} open
 * @param {WbWish[]} done
 * @returns {string} HTML
 */
function wishWishesPageHtml(open, done) {
  const openCards = open.length ? '<template data-rows="open"></template>' : '<div class="empty small">Keine offenen Wünsche.</div>';
  const doneCards = done.length
    ? `<details data-css="margin-top:10px"${done.some(wishCounts) ? ' open' : ''}><summary class="small">Erledigt / abgelehnt (${done.length})</summary>
      <div class="card" data-css="margin-top:6px">
      <template data-rows="done"></template></div></details>` : '';
  // one short line below the button; the detailed explanation is in the help (help-data.js "How can others wish for prints?")
  const invites = () => (feat('guest_gateway') ? '. Gäste lädst du auf der Seite <a href="#guests">Gäste</a> ein' : ', sichtbar unter <a href="#guests">Gäste</a>');
  const where = me?.role === 'admin' ? invites() : '';
  const enter = wishViewer() ? '' : '<button type="button" class="btn primary" id="w-new">＋ Wunsch eintragen</button>';
  return '<div data-css="margin-bottom:10px">' + enter + `
    <div class="small muted" data-css="margin-top:4px">Gäste schicken Wünsche über den Gast-Zugang${where}.
      ${wishViewer() ? '' : 'Du kannst auch selbst welche eintragen.'} <a href="#help?q=druckwünsche">Mehr in der Hilfe</a></div></div>
    <div class="section-title"><span>Offen</span><span>${open.length}</span></div>${wishAcceptHelpHtml(open)}<div class="card" id="w-open">${openCards}</div>
    ${doneCards}`;
}

/* ---------- Reloading the request page (every 30 s, only visible, does not count as use on the server) ---------- */
/** Reload while the page is open and visible; on errors wait twice as long, at most the maximum interval */
const WISH_RELOAD_MS = 30000;
const WISH_RELOAD_MAX_MS = 5 * 60000;
/** a note without a button stays this long */
const WISH_HINT_MS = 8000;
/** States shown at the top under "Open" */
const WISH_OPEN_LIST = ['new', 'changed', 'query', 'accepted', 'printed'];
/**
 * State of the open request page: requests shown, reloaded and not yet shown (someone is typing), markers for reloading.
 * @type {{ items: WbWish[], pending: WbWish[]|null, readPending: boolean, timer: any, hint: any, errors: number, running: boolean, listening: boolean }}
 */
const wishPage = { items: [], pending: null, readPending: false, timer: 0, hint: 0, errors: 0, running: false, listening: false };
/** Is the request page currently open? @type {() => boolean} */
const wishPageOpen = () => /^#wishes(\?|$)/.test(location.hash) && !!$('#w-list');

/** Red number and header line from the list. @param {WbWish[]} items @returns {void} */
function wishNumbersSet(items) {
  wishOpen = wishBadgeAllowed() ? items.filter(wishCounts).length : 0;
  wishBadgesShow();
  routerSetTopinfo(wishOpen ? `${wishOpen} neu` : ''); // short so the header does not wrap at 375 px (D6-7)
}
/** Draw the request list (open, done) and wire it up – the invitations above stay. @param {WbWish[]} items @returns {void} */
function wishListDraw(items, deep = pagesKeepScroll()) {
  const open = items.filter((w) => WISH_OPEN_LIST.includes(w.status)), done = items.filter((w) => !open.includes(w));
  Object.assign(wishPage, { items, pending: null });
  wishNumbersSet(items);
  const entries = $('#w-list');
  entries.innerHTML = wishWishesPageHtml(open, done);
  pagesDrawRows({ box: entries, lists: new Map([['open', open], ['done', done]]), row: (w) => wishCard(w, true),
    wire: (scope) => wishWireButtons(scope, items, renderWishes, false) }, deep);
  wishPollScan(entries, items, renderWishes);
  $('#w-new')?.addEventListener('click', () => wishDialog(null, renderWishes));
}
/**
 * Note at the top of the page: without a button it disappears by itself, with a button ("tap") it stays until tapped.
 * @param {string} text
 * @param {boolean} tapped
 * @returns {void}
 */
function wishHintShow(text, tapped) {
  const el = $('#w-hint');
  if (!el) return;
  el.innerHTML = tapped ? `<button type="button" class="btn sm primary" id="w-hint-button">${esc(text)}: antippen zum Aktualisieren</button>` : esc(text);
  el.hidden = false;
  clearTimeout(wishPage.hint);
  if (!tapped) wishPage.hint = setTimeout(() => { el.hidden = true; }, WISH_HINT_MS);
}
/**
 * What is new since the shown state? Guest messages, new requests, changed states – as text for the note (empty = nothing).
 * @param {WbWish[]} alt
 * @param {WbWish[]} fresh
 * @returns {string}
 */
function wishNewsText(alt, fresh) {
  const known = new Set(alt.flatMap((w) => (w.messages || []).map((m) => m.id)));
  const state = new Map(alt.map((w) => [w.id, w.status]));
  const message = fresh.flatMap((w) => (w.messages || []).filter((m) => m.sender === 'guest' && !known.has(m.id)))[0];
  if (message) return `Neue Nachricht von ${message.name || 'Gast'}`;
  const newWish = fresh.find((w) => !state.has(w.id));
  if (newWish) return `Neuer Druckwunsch von ${newWish.user_name || 'Gast'}`;
  return fresh.some((w) => state.has(w.id) && state.get(w.id) !== w.status) ? 'Ein Wunsch hat einen neuen Stand' : '';
}
/** Is someone typing on the page right now (focus in a list field, text in a message field)? Then do not redraw. @returns {boolean} */
function wishBusy() {
  const entries = $('#w-list'), active = /** @type {HTMLElement|null} */ (document.activeElement);
  if (entries && active && entries.contains(active) && /^(INPUT|TEXTAREA|SELECT)$/.test(active.tagName)) return true;
  return /** @type {HTMLTextAreaElement[]} */ ($$('[id^="wish-text-"]')).some((f) => f.value.trim() !== '');
}
/**
 * Redraw only the changed cards (expanded/collapsed state stays); if requests were added, dropped or moved between "Open" and
 * „Erledigt“, the whole list.
 * @param {WbWish[]} alt
 * @param {WbWish[]} fresh
 * @returns {void}
 */
function wishCardsUpdate(alt, fresh) {
  const group = (/** @type {WbWish[]} */ l) => l.map((w) => `${w.id}:${WISH_OPEN_LIST.includes(w.status)}`).join(',');
  if (group(alt) !== group(fresh)) { wishListDraw(fresh); return; }
  const soFar = new Map(alt.map((w) => [w.id, JSON.stringify(w)]));
  for (const w of fresh) {
    const card = $(`#wish-card-${w.id}`);
    if (soFar.get(w.id) === JSON.stringify(w)) continue;
    if (!card) { wishListDraw(fresh); return; } // not drawn yet (long list): draw anew with the new state
    card.innerHTML = wishCardInnerHtml(w, true);
    wishWireButtons(card, [w], renderWishes);
  }
  Object.assign(wishPage, { items: fresh, pending: null });
  wishNumbersSet(fresh);
}
/**
 * Adopt reloaded requests: red number always; draw when nobody is typing (read only on the next interaction), otherwise remember
 * and show "tap to refresh".
 * @param {WbWish[]} fresh
 * @returns {void}
 */
function wishReloaded(fresh) {
  const base = wishPage.pending || wishPage.items;
  if (JSON.stringify(fresh) === JSON.stringify(base)) return;
  const text = wishNewsText(base, fresh);
  if (wishBusy()) {
    wishPage.pending = fresh;
    wishNumbersSet(fresh);
    if (text) wishHintShow(text, true);
    return;
  }
  wishCardsUpdate(wishPage.items, fresh);
  wishPage.readPending = true;
  if (text) wishHintShow(text, false);
}
/** Show remembered requests (note tapped) – redraw the whole list, what was shown counts as read. @returns {void} */
function wishWaitingShow() {
  const el = $('#w-hint');
  if (el) el.hidden = true;
  if (!wishPage.pending) return;
  wishListDraw(wishPage.pending);
  wishShownReport(wishPage.items);
}
/** Plan the next reload – only while the request page is open and visible. @param {number} [ms] @returns {void} */
function wishScheduleReload(ms = WISH_RELOAD_MS) {
  clearTimeout(wishPage.timer);
  if (!wishPageOpen() || document.visibilityState === 'hidden') return;
  wishPage.timer = setTimeout(wishReload, ms);
}
/**
 * Fetch requests in the background; back off on errors, 401 → sign-in.
 * @returns {Promise<void>}
 */
async function wishReload() {
  if (wishPage.running || !wishPageOpen()) return;
  wishPage.running = true;
  try {
    const r = await fetch('/api/wishes', { credentials: 'same-origin' });
    if (r.status === 401) { apiSessionExpired(await r.json().catch(() => ({}))); return; }
    if (!r.ok) throw new Error(`HTTP ${r.status}`);
    const payload = await r.json();
    if (wishPageOpen()) wishReloaded(payload.items || []);
    wishPage.errors = 0;
    wishScheduleReload();
  } catch {
    wishPage.errors++; // server briefly gone: ask less often
    wishScheduleReload(Math.min(WISH_RELOAD_MS * 2 ** wishPage.errors, WISH_RELOAD_MAX_MS));
  } finally { wishPage.running = false; }
}
/**
 * Page listeners (once): visible → reload at once, hidden → pause; leave the page → stop polling; interaction → what was shown counts as read.
 * @returns {void}
 */
function wishListenerOnce() {
  if (wishPage.listening) return;
  wishPage.listening = true;
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'hidden') clearTimeout(wishPage.timer); else if (wishPageOpen()) wishReload();
  });
  window.addEventListener('hashchange', () => { if (!/^#wishes(\?|$)/.test(location.hash)) clearTimeout(wishPage.timer); });
  /** Interaction with the page: after reloading, what was shown now counts as read. */
  const used = () => {
    if (!wishPage.readPending || !wishPageOpen()) return;
    wishPage.readPending = false;
    wishShownReport(wishPage.items);
  };
  document.addEventListener('pointerdown', used, true);
  document.addEventListener('keydown', used, true);
}

/** Print requests page (admin): invitations, note, list; then reloads silently every 30 s. @returns {Promise<void>} */
async function renderWishes() {
  routerSetTitle('Druckwünsche');
  const data = await calibLoadPage(() => api('GET', 'wishes'));
  if (!data) return;
  const deep = pagesKeepScroll();
  view.innerHTML = '<div id="w-hint" class="wish-hint" role="status" aria-live="polite" hidden></div><div data-uncollected-box></div><div id="w-list"></div>';
  void uncollectedMount($('[data-uncollected-box]', view));
  wishListDraw(data.items, deep);
  wishPage.readPending = false;
  wishShownReport(data.items);
  $('#w-hint').addEventListener('click', wishWaitingShow);
  wishListenerOnce();
  wishPage.errors = 0;
  wishScheduleReload();
}
ROUTES.wishes = renderWishes;
