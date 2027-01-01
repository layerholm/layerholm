'use strict';
/* Layerholm – model library: own STL/3MF/OBJ/STEP files with preview image and 3D view – page, folders,
   tags, upload and model window. The 3D view itself lives in library-3d.js (loads before), the
   settings section "model library" in library-settings.js (loads after); both with the same prefix library. */
// Prefix: library – global names in this file are called library… or LIBRARY_… (tools/global-names.mjs checks this)
/**
 * Types of the model library (responses of GET library …).
 * @typedef {{ yaw: number, pitch: number, zoom: number }} LibraryCamera  viewing direction and zoom of the 3D view
 * @typedef {{ count: number, ok: number, unrated?: number, marked?: number, last: string, avg_g?: number|null, avg_cost?: number|null, avg_s?: number }} LibraryModelStats
 *   evaluation from the print archive for a model
 * @typedef {{ id: number, name: string, file: string, kind: string, kind_label: string, size: number, created_at: string,
 *   tags: string[], folder?: string|null, is_new?: boolean, linked?: boolean, thumb?: boolean, bbox?: number[]|null,
 *   tris?: number, sliced?: boolean, notes?: string, designer?: string, license?: string, profile?: string,
 *   mw_profile_id?: string|number|null, source_url?: string, ext_path?: string, stats?: LibraryModelStats|null }} LibraryModel
 *   model from GET library or library/<id>
 * @typedef {{ name: string, total: number }} LibraryFolder  folder (name = path „Werkstatt/Halter“, total = models including subfolders)
 * @typedef {{ t: string, n: number }} LibraryTag  tag with count
 * @typedef {{ running: boolean, label: string, done: number, total?: number, error?: string, errors?: string[],
 *   finished_at?: string }} LibraryJob  running or last import or last move
 * @typedef {{ count: number, bytes: number, new: number, items: LibraryModel[], folders: LibraryFolder[], tags: LibraryTag[],
 *   job?: LibraryJob|null, lib_path?: string, inbox?: string, inbox_path?: string }} LibraryData  response of GET library
 * @typedef {{ id: number, path: string, files: number, folder?: string, last_scan?: string, last_error?: string }} LibrarySource
 *   mounted folder from library/settings
 */

// 3D view (libraryMeshView, libraryMesh, thumbnails libraryMakeThumb …): library-3d.js

/* ---------- Page ---------- */
// Remember the view: folder ('' = all, '__new', '__none' or path such as "Workshop/Project X"), sorting
const libraryUi = { q: '', tag: '', folder: legacyValue('libraryFolder', store.get('libFolder', '')),
  sort: legacyValue('librarySort', store.get('libSort', 'newest')), select: false, sel: new Set(), limit: 0 };
const LIBRARY_PAGE_SIZE = 100; // cards drawn at once; “load more” adds as many again (search and filters look at all models)
libraryUi.limit = LIBRARY_PAGE_SIZE;
const LIBRARY_SORT = { newest: 'Neueste zuerst', name: 'Name A–Z', size: 'Größte zuerst', oldest: 'Älteste zuerst' };
const LIBRARY_SORTERS = {
  newest: (a, b) => String(b.created_at).localeCompare(String(a.created_at)) || b.id - a.id,
  oldest: (a, b) => String(a.created_at).localeCompare(String(b.created_at)) || a.id - b.id,
  name: (a, b) => a.name.localeCompare(b.name, 'de', { numeric: true }),
  size: (a, b) => (b.size || 0) - (a.size || 0),
};
const LIBRARY_LOW_DISK_BYTES = 3 * 1073741824; // less than 3 GB free: show note
const LIBRARY_JOB_REFRESH_MS = 4000;
const LIBRARY_UPLOAD_ACCEPT = '.stl,.3mf,.obj,.step,.stp,.scad,.f3d';
const LIBRARY_THUMB_KINDS = ['stl', 'obj', '3mf']; // the browser can render a preview image from these
/** Parent folder path ('' = top level). @param {string} p @returns {string} */
const libraryParent = (p) => (p.includes('/') ? p.slice(0, p.lastIndexOf('/')) : '');
/** Last part of a folder path. @param {string} p @returns {string} */
const libraryLeaf = (p) => p.slice(p.lastIndexOf('/') + 1);
/** Open a folder, remember it and redraw the page. @param {string} f @returns {void} */
const libraryGo = (f) => {
  libraryUi.folder = f;
  libraryUi.sel.clear();
  libraryUi.limit = LIBRARY_PAGE_SIZE;
  store.set('libFolder', f);
  renderLibrary();
};
/** real folder path (not "All", "New" or "No folder") @param {string} f @returns {boolean} */
const libraryIsPath = (f) => f && !['__new', '__none'].includes(f);
/** Folder path readable with „›“. @param {string} path @returns {string} */
const libraryFolderLabel = (path) => path.split('/').join(' › ');
/** „1 Modell“ or „n Modelle“. @param {number} n @returns {string} */
const libraryModelCount = (n) => `${n} ${n === 1 ? 'Modell' : 'Modelle'}`;
/**
 * Choose a folder (move, model dialog): selection of all paths + "new folder"
 * @param {LibraryFolder[]} folders
 * @param {string} cur chosen folder
 * @returns {string} HTML-<option>s
 */
const libraryFolderOptions = (folders, cur) => `<option value="">ohne Ordner</option>${folders.map((fo) => `<option value="${esc(fo.name)}"${cur === fo.name
  ? ' selected' : ''}>${esc(fo.name.split('/').join(' › '))}</option>`).join('')}${formKeptOption(cur, folders.map((fo) => fo.name), String(cur).split('/').join(
  ' › '))}<option value="__new">＋ Neuer Ordner …</option>`;

/**
 * State of a drawn library page
 * @typedef {object} LibraryPage
 * @property {LibraryData} data response of GET library
 * @property {string} cur current folder (libraryUi.folder)
 * @property {LibraryFolder[]} subs subfolders of the current level
 * @property {LibraryModel[]} shown currently visible models
 * @property {function(): void} [draw] redraw grid
 */
/** Load and draw page „Modell-Bibliothek“ (#library). @returns {Promise<void>} */
async function renderLibrary() {
  routerSetTitle('Modell-Bibliothek');
  let data, storage = null;
  try { [data, storage] = await Promise.all([api('GET', 'library'), api('GET', 'storage').catch(() => /* no storage info: only the space note is missing */ null)]); } catch (e) {
    view.innerHTML = `<div class="empty">${esc(e.message)}</div>`; return; }
  routerSetTopinfo(`${libraryModelCount(data.count)} · ${fmtBytes(data.bytes)}`);
  const badge = $('#lib-badge');
  if (badge) { badge.textContent = data.new; badge.hidden = !data.new; }
  if (libraryIsPath(libraryUi.folder) && !data.folders.some((fo) => fo.name === libraryUi.folder)) libraryUi.folder = '';
  const cur = libraryUi.folder;
  // Subfolders of the current level (with "All": top level)
  const subs = cur === '' || libraryIsPath(cur) ? data.folders.filter((fo) => libraryParent(fo.name) === (libraryIsPath(cur) ? cur : '')) : [];
  /** @type {LibraryPage} */
  const page = { data, cur, subs, shown: [] };
  page.draw = () => libraryDrawGrid(page);
  view.innerHTML = libraryPageHtml(page, storage);
  page.draw();
  libraryWirePage(page);
  libraryWireFolders(cur);
  libraryWireUpload(cur);
  // an import/move is running: refresh the page every few seconds
  if (data.job && data.job.running) setTimeout(() => { if (location.hash.startsWith('#library')) renderLibrary(); }, LIBRARY_JOB_REFRESH_MS);
}
/**
 * Note on a running background job of the library (empty if none is running).
 * @param {{ running?: boolean, label?: string, done?: number, total?: number }|null|undefined} job
 * @returns {string} HTML
 */
function libraryJobNoticeHtml(job) {
  return job && job.running ? `<div class="notice" data-css="margin-top:10px">${iconHtml('waiting')} ${esc(job.label)}: ${job.done} von ${job.total
    || '?'} … ${byRole('<a href="#settings?g=libset">Einstellungen › Modell-Bibliothek</a>', '')}</div>` : '';
}
/**
 * Warning when disk space is low (empty if enough is free).
 * @param {{ free?: number|null }|null} storage response of GET storage
 * @returns {string} HTML
 */
function libraryLowDiskNoticeHtml(storage) {
  const lowDisk = storage && storage.free != null && storage.free < LIBRARY_LOW_DISK_BYTES;
  const way = byRole(`Für eine größere Bibliothek brauchst du mehr Platz (<a href="#settings?g=storage">Einstellungen › Speicherplatz</a>, oder den Ablageort unter
      <a href="#settings?g=libset">Einstellungen › Modell-Bibliothek</a> ändern).`, 'Sag einem Admin Bescheid.');
  return lowDisk ? `<div class="notice warn" data-css="margin-top:10px">⚠ Nur noch ${fmtBytes(storage.free)} frei. ${way}</div>` : '';
}
/**
 * Skeleton of the library page: drop area, notes, folders, search, tags, grid.
 * @param {LibraryPage} page
 * @param {{ free?: number|null }|null} storage response of GET storage
 * @returns {string} HTML
 */
function libraryPageHtml(page, storage) {
  const { data, cur } = page;
  // Windows path: the library folder is directly reachable (no network drive entry needed)
  const onWindows = /^[A-Za-z]:\\/.test(data.lib_path || '');
  // Leading blank lines stay so the markup remains unchanged
  return `\n    \n    ${libraryDropHtml(data, cur, onWindows)}
    ${libraryJobNoticeHtml(data.job)}
    ${libraryLowDiskNoticeHtml(storage)}
    ${libraryFolderChipsHtml(data, cur)}
    ${libraryIsPath(cur) ? libraryCrumbsHtml(cur) : ''}
    <div class="row" data-css="gap:8px;margin:6px 0 8px;flex-wrap:wrap">` +
      `<input type="search" id="lib-q" aria-label="Modelle suchen" placeholder="Suchen (Name, Schlagwort, Notiz)" value="${esc(libraryUi.q)}" data-css="flex:1;min-width:160px">
      <select id="lib-sort" aria-label="Sortierung">${Object.entries(LIBRARY_SORT).map(([k, l]) => `<option value="${k}"${libraryUi.sort === k ? ' selected' :
        ''}>${l}</option>`).join(
        '')}</select>
      <button type="button" class="btn${libraryUi.select ? ' primary' : ''}" id="lib-selmode">${iconHtml('checkbox')} ${libraryUi.select ? 'Auswahl beenden' :
        'Auswählen'}</button></div>
    ${data.tags.length ? libraryTagChipsHtml(data.tags) : ''}
    ${page.subs.length && !libraryUi.q ? `<div class="lib-grid" data-css="margin-bottom:10px">${page.subs.map(librarySubfolderHtml).join('')}</div>` : ''}
    <div class="lib-grid" id="lib-grid"></div>
    <div class="btn-row" data-css="margin-top:8px"><button type="button" class="btn sm" id="lib-loadmore" hidden></button></div>
    <div id="lib-selbar"></div>
    ${libraryFootHtml(data, onWindows)}`;
}
/**
 * Below the models: what the backup leaves out stays in sight, where the files lie is folded.
 * @param {LibraryData} data
 * @param {boolean} onWindows library is on Windows
 * @returns {string} HTML
 */
function libraryFootHtml(data, onWindows) {
  const own = onWindows || (data.lib_path && !/[\\/]bibliothek$/.test(data.lib_path));
  return `<p class="small muted" data-css="margin:12px 2px 0">`
    + `Die nächtliche Datenbank-Sicherung enthält die Modelle nicht, das Umzugspaket schon.</p>`
    + foldHowtoHtml(`Die Dateien liegen ${own
      ? `in <code>${esc(data.lib_path)}</code>` : 'im Datenordner unter <code>bibliothek</code>'} (${iconHtml('link')} = aus einem verknüpften
      Ordner, die Datei bleibt dort).${byRole(' Ablageort und verknüpfte Ordner: <a href="#settings?g=libset">Einstellungen › Modell-Bibliothek</a>.', '')}`);
}
/**
 * Drop area for uploading, with collapsed details.
 * @param {LibraryData} data
 * @param {string} cur current folder
 * @param {boolean} onWindows library is on Windows
 * @returns {string} HTML
 */
function libraryDropHtml(data, cur, onWindows) {
  return `<div class="lib-drop card" id="lib-drop">
      <b>${iconHtml('upload')} Dateien hierher ziehen</b> oder <label class="btn sm primary" data-css="margin-left:6px">` +
        `Dateien wählen<input type="file" id="lib-file" multiple accept="${LIBRARY_UPLOAD_ACCEPT}" hidden></label>${libraryIsPath(cur)
          ? ` <span class="small muted">Ziel: <b>${iconHtml('projects')} ${esc(libraryFolderLabel(cur))}</b></span>` : ''}
      <div id="lib-prog" class="small" data-css="margin-top:6px"></div>
      <!-- Einzelheiten zusammengeklappt, solange schon Modelle da sind – die Bibliothek selbst steht im Vordergrund -->
      <details class="small muted lib-more"${data.count ? '' : ' open'}><summary>Dateiarten, Schlagworte, Druckordner</summary>
        <div data-css="margin-top:6px">` +
          `STL, 3MF, OBJ (mit 3D-Ansicht), STEP, SCAD, F3D (nur aufbewahren). Schlagworte für alle: <input type="text" id="lib-tags" aria-label="Schlagworte"
        placeholder="z. B. halter, werkstatt" ` +
            `data-css="max-width:220px"></div>
        ${data.inbox ? libraryInboxHtml(data, onWindows) : ''}
      </details>
    </div>`;
}
/**
 * Note on the inbox folder (Windows path or network drive).
 * @param {LibraryData} data
 * @param {boolean} onWindows
 * @returns {string} HTML
 */
function libraryInboxHtml(data, onWindows) {
  if (onWindows) return `<div data-css="margin-top:6px">${iconHtml('upload')} Oder kopiere Dateien in diesen Ordner: ${foldPathHtml(data.lib_path)}
    oder in diesen: ${foldPathHtml(data.inbox_path)} Die App holt sie innerhalb einer Minute.
    Unterordner erscheinen hier als Ordner; die Nummern-Ordner 1, 2, 3 … verwaltet die App selbst.</div>`;
  return `<div data-css="margin-top:6px">${iconHtml('upload')} Oder in den Ordner ${termsPrintFolderHtml(data.inbox)} legen (Unterordner erscheinen hier
    als Ordner). Die App holt sie innerhalb einer Minute.</div>`;
}
/**
 * Selection chips All / New / No folder and "create folder".
 * @param {LibraryData} data
 * @param {string} cur
 * @returns {string} HTML
 */
function libraryFolderChipsHtml(data, cur) {
  return `<div class="chips wrap" data-css="margin:12px 0 4px">
      <button type="button" class="chip${cur === '' ? ' on' : ''}" data-lfold="">Alle <small>${data.count}</small></button>
      ${data.new ? `<button type="button" class="chip${cur === '__new' ? ' on' : ''}" data-lfold="__new">Neu <small>${data.new}</small></button>` : ''}
      ${data.folders.length ? `<button type="button" class="chip${cur === '__none' ? ' on' : ''}" data-lfold="__none">Ohne Ordner</button>` : ''}
      <button type="button" class="chip" id="lib-newfolder">＋ ${libraryIsPath(cur) ? 'Unterordner' : 'Ordner'}</button>
    </div>`;
}
/**
 * Breadcrumbs "📁 All › Workshop › Holder" – the last part is the current folder
 * @param {string} cur current folder path
 * @returns {string} HTML
 */
function libraryCrumbsHtml(cur) {
  const crumbs = cur.split('/').map((seg, i, a) => ({ name: seg, path: a.slice(0, i + 1).join('/') }));
  const crumbHtml = (c, i) => ` › ${i === crumbs.length - 1 ? `<b>${esc(c.name)}</b>` : `<a data-lfold="${esc(c.path)}">${esc(c.name)}</a>`}`;
  return `<div class="lib-crumbs"><a data-lfold="">${iconHtml('projects')} Alle</a>${crumbs.map(crumbHtml).join('')}
      <span class="grow"></span><button type="button" class="btn sm" id="lib-renfolder">✎ Umbenennen</button><button type="button" class="btn sm" id="lib-delfolder">` +
        `Ordner löschen</button></div>`;
}
/**
 * Tag filter as chips.
 * @param {LibraryTag[]} tags
 * @returns {string} HTML
 */
function libraryTagChipsHtml(tags) {
  return `<div class="chips wrap" data-css="margin-bottom:10px"><button type="button" class="chip${libraryUi.tag ? '' : ' on'}" data-ltag="">${iconHtml('labels')} Alle</button>${
    tags.map((t) =>
    `<button type="button" class="chip${libraryUi.tag === t.t ? ' on' : ''}" data-ltag="${esc(t.t)}">${esc(t.t)} <small>${t.n}</small></button>`).join('')}</div>`;
}
/**
 * Tile of a subfolder.
 * @param {LibraryFolder} fo
 * @returns {string} HTML
 */
const librarySubfolderHtml = (fo) => `<div class="card lib-folder" data-lfold="${esc(fo.name)}"><span class="ic">${iconHtml('projects')}</span><span data-css="min-width:0"><b>${
  esc(libraryLeaf(
  fo.name))}</b><span class="small muted">${libraryModelCount(fo.total)}</span></span></div>`;

/**
 * "All" shows everything; a folder shows only its own models (subfolders appear as tiles above);
 * the search covers the folder including subfolders
 * @param {LibraryModel} m
 * @param {string} cur current folder
 * @param {boolean} searching search active
 * @returns {boolean}
 */
function libraryInFolder(m, cur, searching) {
  if (cur === '') return true;
  if (cur === '__new') return !!m.is_new;
  if (cur === '__none') return !m.folder;
  if (searching) return m.folder === cur || String(m.folder || '').startsWith(`${cur}/`);
  return m.folder === cur;
}
/** Visible models by folder, tag and search, sorted. @param {LibraryPage} page @returns {LibraryModel[]} */
function libraryFilterItems(page) {
  const query = libraryUi.q.toLowerCase();
  const matchesQuery = (m) => !query || `${m.name} ${m.file} ${m.tags.join(' ')} ${m.notes || ''} ${m.designer || ''} ${m.folder || ''}`.toLowerCase().includes(query);
  const sorter = LIBRARY_SORTERS[libraryUi.sort] || (() => 0);
  return page.data.items.filter((m) => libraryInFolder(m, page.cur, !!query) && (!libraryUi.tag || m.tags.includes(libraryUi.tag)) && matchesQuery(m)).sort(sorter);
}
/** Draw the grid of model cards and wire up clicks (open or select). @param {LibraryPage} page @returns {void} */
function libraryDrawGrid(page) {
  const grid = $('#lib-grid');
  page.shown = libraryFilterItems(page);
  const drawn = page.shown.slice(0, libraryUi.limit);
  grid.innerHTML = drawn.length ? drawn.map((m) => libraryCardHtml(m, page.cur)).join('')
    : page.data.items.length ? `<div class="empty">${libraryEmptyText(page)}</div>` : illustrationsEmptyHtml(libraryEmptyText(page), true);
  libraryDrawMoreButton(page, drawn.length);
  $$('[data-lib]', grid).forEach((c) => c.addEventListener('click', () => {
    const id = Number(c.dataset.lib);
    if (!libraryUi.select) { libraryShowModel(id); return; }
    if (libraryUi.sel.has(id)) libraryUi.sel.delete(id); else libraryUi.sel.add(id);
    page.draw();
  }));
  libraryDrawSelBar(page);
}
/** “Load more” below the grid, hidden once every card is drawn. @param {LibraryPage} page @param {number} drawn @returns {void} */
function libraryDrawMoreButton(page, drawn) {
  const more = /** @type {HTMLButtonElement} */ ($('#lib-loadmore'));
  more.hidden = drawn >= page.shown.length;
  more.textContent = `Weitere Modelle laden (${drawn} von ${page.shown.length})`;
}
/** The next cards. @param {LibraryPage} page @returns {void} */
function libraryDrawMore(page) {
  libraryUi.limit += LIBRARY_PAGE_SIZE;
  page.draw();
}
/** Draw the grid from its first cards again (new search, filter or sorting). @param {LibraryPage} page @returns {void} */
function libraryDrawFromStart(page) {
  libraryUi.limit = LIBRARY_PAGE_SIZE;
  page.draw();
}
/** Matching text when the grid is empty. @param {LibraryPage} page @returns {string} */
function libraryEmptyText(page) {
  if (!page.data.items.length) return 'Noch keine Modelle. Ziehe Dateien oben hinein.';
  if (!libraryIsPath(page.cur)) return 'Nichts gefunden.';
  return page.subs.length
    ? 'Direkt in diesem Ordner liegt nichts. Die Unterordner stehen oben.' : 'Hier liegt noch nichts. Ziehe Dateien hinein, während der Ordner offen ist, oder wähle Modelle ' +
      'aus und verschiebe sie hierher.';
}
/**
 * Card of a model in the grid.
 * @param {LibraryModel} m
 * @param {string} cur current folder
 * @returns {string} HTML
 */
function libraryCardHtml(m, cur) {
  return `<div class="card lib-card${libraryUi.sel.has(m.id) ? ' sel' : ''}" data-lib="${m.id}">
      <div class="lib-thumb">${m.is_new ? '<span class="lib-new">NEU</span>' : ''}${m.linked
        ? '<span class="lib-link" title="aus einem verknüpften Ordner" role="img" aria-label="aus einem verknüpften Ordner">' + iconHtml('link') + '</span>' : ''}${
          libraryCardThumbHtml(m)}</div>
      <div class="lib-body"><b title="${esc(m.name)}">${esc(m.name)}</b><div class="small muted">${esc(m.kind_label)} · ${fmtBytes(m.size)}${m.bbox ? ` · ${m.bbox.map((x) =>
        fmtNum(x, 0)).join('×')} mm` : ''}</div>
        ${m.designer ? `<div class="small muted">von ${esc(m.designer)}</div>` : ''}${m.folder && cur !== m.folder ? `<div class="small muted">${iconHtml('projects')} ${
          esc(libraryFolderLabel(
          m.folder))}</div>` : ''}${m.tags.length ? `<div class="small muted">${m.tags.map(esc).join(', ')}</div>` : ''}</div>
      ${libraryUi.select ? `<span class="lib-check">${libraryUi.sel.has(m.id) ? '✓' : ''}</span>` : ''}</div>`;
}
/**
 * Thumbnail or placeholder icon of a card.
 * @param {LibraryModel} m
 * @returns {string} HTML
 */
function libraryCardThumbHtml(m) {
  if (m.thumb) return `<img src="/api/library/${m.id}/thumb?v=${encodeURIComponent(m.created_at)}" alt="" loading="lazy">`;
  return iconHtml(m.kind === 'step' || m.kind === 'stp' ? 'scaling' : 'library');
}
/** Bar of the multi-selection @param {LibraryPage} page @returns {void} */
function libraryDrawSelBar(page) {
  const bar = $('#lib-selbar');
  if (!libraryUi.select) { bar.innerHTML = ''; return; }
  const n = libraryUi.sel.size;
  const disabled = n ? '' : ' disabled';
  const allSelected = page.shown.length && page.shown.every((m) => libraryUi.sel.has(m.id));
  bar.innerHTML = `<div class="lib-selbar"><b>${n} ausgewählt</b><button type="button" class="btn sm" data-sa="all">${allSelected ? 'Keine' : 'Alle'}</button>
      <span class="grow"></span><button type="button" class="btn sm" data-sa="move"${disabled}>${iconHtml('projects')} Verschieben</button>` +
        `<button type="button" class="btn sm" data-sa="tag"${disabled}>${iconHtml('labels')} Schlagwort</button>
      <button type="button" class="btn sm" data-sa="seen"${disabled}>✓ Gesehen</button>` +
        `<button type="button" class="btn sm danger" data-sa="delete"${disabled}>${iconHtml('trash')} Löschen</button></div>`;
  $$('[data-sa]', bar).forEach((b) => b.addEventListener('click', lockedClick(() => librarySelAction(page, b.dataset.sa))));
}
/**
 * Run the action for all selected models, then clear the selection and redraw.
 * @param {{ action: string, tag?: string, folder?: string }} body
 * @param {string} msg message on success
 * @returns {Promise<void>}
 */
async function libraryRunBatch(body, msg) {
  try {
    const r = await api('POST', 'library/batch', { ids: [...libraryUi.sel], ...body });
    toast(`${msg} (${r.n})`);
    libraryUi.sel.clear();
    renderLibrary();
    libraryUpdateBadge();
  } catch (e) { fail(e); }
}
/**
 * Run a button of the selection bar.
 * @param {LibraryPage} page
 * @param {string} action all, seen, delete, tag or move
 * @returns {Promise<void>|void}
 */
function librarySelAction(page, action) {
  if (action === 'all') { libraryToggleAll(page); return; }
  if (action === 'seen') return libraryRunBatch({ action: 'seen' }, 'Als gesehen markiert');
  if (action === 'delete') { if (libraryConfirmDelete(page.data.items)) return libraryRunBatch({ action: 'delete' }, 'Gelöscht'); return; }
  if (action === 'tag') { libraryTagDialog(page.data.tags); return; }
  if (action === 'move') libraryMoveDialog(page);
}
/** Select or deselect all visible models. @param {LibraryPage} page @returns {void} */
function libraryToggleAll(page) {
  const allOn = page.shown.every((m) => libraryUi.sel.has(m.id));
  page.shown.forEach((m) => (allOn ? libraryUi.sel.delete(m.id) : libraryUi.sel.add(m.id)));
  page.draw();
}
/**
 * Linked folders: the file there is deleted too – so point this out explicitly
 * @param {LibraryModel[]} items
 * @returns {boolean} confirmed?
 */
function libraryConfirmDelete(items) {
  const selected = items.filter((m) => libraryUi.sel.has(m.id)), linked = selected.filter((m) => m.linked).length;
  const linkedNote = linked ? `\n\nAchtung: ${linked} davon ${linked === 1 ? 'liegt' : 'liegen'} in einem verknüpften Ordner. Die Datei${linked === 1
    ? '' : 'en'} dort löscht Layerholm ebenfalls.` : '';
  return confirm(`${libraryModelCount(selected.length)} mit Datei löschen?${linkedNote}\n\nDas geht nicht rückgängig.`);
}
/** Window: set or remove a tag for the selection. @param {LibraryTag[]} tags @returns {void} */
function libraryTagDialog(tags) {
  formOpenModal({ title: `Schlagwort für ${libraryModelCount(libraryUi.sel.size)}`, submitLabel: 'Übernehmen',
    body: `<div class="form-grid"><label class="field full">Schlagwort(e) <small class="muted">(mit Komma)</small>` +
      `<input name="tag" placeholder="z. B. werkstatt, halter" autofocus list="lib-taglist"><datalist id="lib-taglist">${tags.map((t) => `<option value="${esc(t.t)}">`).join(
        '')}</datalist></label>
          <label class="field full">Aktion<select name="action"><option value="tag">hinzufügen</option><option value="untag">entfernen</option></select></label></div>`,
    /**
     * Set or remove the tag for all selected models.
     * @returns {Promise<false|void>} false = window stays open
     */
    async onSubmit(f) {
      if (!String(f.tag || '').trim()) {
        toast('Schlagwort eingeben');
        return false;
      }
      await libraryRunBatch({ action: f.action, tag: f.tag }, f.action === 'tag' ? 'Schlagwort gesetzt' : 'Schlagwort entfernt');
    } });
}
/** Window: move the selection into a (possibly new) folder. @param {LibraryPage} page @returns {void} */
function libraryMoveDialog(page) {
  formOpenModal({ title: `${libraryModelCount(libraryUi.sel.size)} verschieben`, submitLabel: 'Verschieben',
    body: `<div class="form-grid"><label class="field full">Nach<select name="folder" id="lib-mvsel">${libraryFolderOptions(page.data.folders, libraryIsPath(page.cur)
      ? page.cur : '')}</select></label>
          <label class="field full" id="lib-mvnew-wrap" hidden>Neuer Ordner <small class="muted">(Unterordner mit „/“, z. B.
            Werkstatt/Halter)</small><input id="lib-mvnew"></label></div>`,
    /**
     * Move the selected models into the chosen (or newly named) folder.
     * @returns {Promise<false|void>} false = window stays open
     */
    async onSubmit(f) {
      if (f.folder === '__new') {
        f.folder = (inputValue('#lib-mvnew') || '').trim();
        if (!f.folder) { toast('Namen eingeben'); return false; }
      }
      await libraryRunBatch({ action: 'move', folder: f.folder }, f.folder ? `Nach „${f.folder}“ verschoben` : 'Aus dem Ordner genommen');
    } });
  libraryWireNewFolderSelect(selectionField('#lib-mvsel'), $('#lib-mvnew-wrap'), () => inputEl('#lib-mvnew'));
}
/**
 * Choosing "＋ New folder …" shows the name field
 * @param {HTMLSelectElement} select
 * @param {HTMLElement} wrap wrapper of the name field
 * @param {function(): HTMLInputElement} input name field
 * @returns {void}
 */
function libraryWireNewFolderSelect(select, wrap, input) {
  select.addEventListener('change', (e) => {
    const isNew = /** @type {HTMLInputElement} */ (e.target).value === '__new';
    wrap.hidden = !isNew;
    if (isNew) input().focus();
  });
}
/** Wire up search, sorting, selection mode, folder and tag chips. @param {LibraryPage} page @returns {void} */
function libraryWirePage(page) {
  $('#lib-q').addEventListener('input', (e) => {
    libraryUi.q = /** @type {HTMLInputElement} */ (e.target).value;
    libraryDrawFromStart(page);
  });
  $('#lib-sort').addEventListener('change', (e) => {
    libraryUi.sort = /** @type {HTMLInputElement} */ (e.target).value;
    store.set('libSort', libraryUi.sort);
    libraryDrawFromStart(page);
  });
  $('#lib-loadmore').addEventListener('click', () => libraryDrawMore(page));
  $('#lib-selmode').addEventListener('click', () => {
    libraryUi.select = !libraryUi.select;
    libraryUi.sel.clear();
    renderLibrary();
  });
  $$('[data-lfold]').forEach((b) => b.addEventListener('click', () => libraryGo(b.classList.contains('on') ? '' : b.dataset.lfold)));
  $$('[data-ltag]').forEach((b) => b.addEventListener('click', () => {
    libraryUi.tag = libraryUi.tag === b.dataset.ltag ? '' : b.dataset.ltag;
    libraryUi.limit = LIBRARY_PAGE_SIZE;
    renderLibrary();
  }));
}
/**
 * Create, rename or delete a folder; errors are reported.
 * @param {{ action: string, name?: string, parent?: string, from?: string }} body
 * @param {string} [msg] message on success
 * @returns {Promise<{ folder?: string }|null>} null = failed
 */
async function libraryFolderRequest(body, msg) {
  try {
    const r = await api('POST', 'library/folders', body);
    if (msg) toast(msg);
    return r;
  } catch (e) { fail(e); return null; }
}
/**
 * Wire up the buttons create / rename / delete folder.
 * @param {string} cur current folder
 * @returns {void}
 */
function libraryWireFolders(cur) {
  $('#lib-newfolder').addEventListener('click', lockedClick(async () => {
    const name = (prompt(libraryIsPath(cur) ? `Name des Unterordners in „${libraryLeaf(cur)}“:` : 'Name des neuen Ordners:') || '').trim();
    if (!name) return;
    const r = await libraryFolderRequest({ action: 'create', name, parent: libraryIsPath(cur) ? cur : '' }, 'Ordner angelegt');
    if (r) libraryGo(r.folder);
  }));
  $('#lib-renfolder')?.addEventListener('click', lockedClick(async () => {
    const name = (prompt('Neuer Name:', libraryLeaf(cur)) || '').trim();
    if (!name || name === libraryLeaf(cur)) return;
    const r = await libraryFolderRequest({ action: 'rename', from: cur, name });
    if (r) libraryGo(r.folder);
  }));
  $('#lib-delfolder')?.addEventListener('click', lockedClick(async () => {
    if (!confirm(`Ordner „${libraryLeaf(cur)}“ löschen?\n\nLayerholm löscht nur den Ordner. Die Modelle darin (auch aus Unterordnern) wandern ${libraryParent(cur) ?
      `nach „${libraryLeaf(
      libraryParent(cur))}“` : 'zu „Ohne Ordner“'}.`)) return;
    const r = await libraryFolderRequest({ action: 'delete', from: cur }, 'Ordner gelöscht');
    if (r) libraryGo(r.folder || '');
  }));
}
/**
 * Wire up file selection and drag and drop for uploading.
 * @param {string} cur target folder
 * @returns {void}
 */
function libraryWireUpload(cur) {
  const upload = (files) => libraryUploadAll(files, cur);
  $('#lib-file').addEventListener('change', (e) => { if (/** @type {HTMLInputElement} */ (e.target).files.length) upload(/** @type {HTMLInputElement} */ (e.target).files); });
  const drop = $('#lib-drop');
  ['dragenter', 'dragover'].forEach((t) => drop.addEventListener(t, (e) => {
    e.preventDefault();
    drop.classList.add('on');
  }));
  ['dragleave', 'drop'].forEach((t) => drop.addEventListener(t, (e) => {
    e.preventDefault();
    drop.classList.remove('on');
  }));
  drop.addEventListener('drop', (e) => { if (e.dataTransfer.files.length) upload(e.dataTransfer.files); });
}
/**
 * Upload (several files, with progress); a faulty file is reported, the others continue
 * @param {FileList|File[]} files
 * @param {string} cur target folder
 * @returns {Promise<void>}
 */
async function libraryUploadAll(files, cur) {
  const progress = $('#lib-prog'), tags = inputValue('#lib-tags');
  let uploaded = 0;
  const rejected = /** @type {string[]} */ ([]);
  for (const [i, file] of [...files].entries()) {
    if (await libraryUploadOne(file, `${i + 1}/${files.length}`, { cur, tags, rejected }, progress)) uploaded++;
  }
  progress.textContent = '';
  if (uploaded) toast(`${uploaded} ${uploaded === 1 ? 'Datei' : 'Dateien'} in der Bibliothek`);
  renderLibrary();
  formShowRejected(rejected);
}
/**
 * Upload one file (and create the preview image if needed); errors are collected, not thrown.
 * @param {File} file
 * @param {string} position  e.g. "2/5" for the progress display
 * @param {{ cur: string, tags: string, rejected: string[] }} target  current folder, tags, list of refused files
 * @param {HTMLElement} progress
 * @returns {Promise<boolean>} uploaded?
 */
async function libraryUploadOne(file, position, { cur, tags, rejected }, progress) {
  const showPercent = (pct) => { progress.textContent = `${position}: ${file.name}, ${pct} %`; };
  try {
    const res = await libraryUploadFile(file, `/api/library/upload?name=${encodeURIComponent(file.name)}&tags=${encodeURIComponent(tags)}${libraryIsPath(cur)
      ? `&folder=${encodeURIComponent(cur)}` : ''}`, showPercent);
    // libraryTryMakeThumb never throws – an error here can only come from the upload itself
    if (!res.thumb && LIBRARY_THUMB_KINDS.includes(res.kind)) await libraryTryMakeThumb(res.id, file.name, progress);
    return true;
  } catch (e) { rejected.push(`${file.name}: ${e.message}`); return false; }
}
/**
 * Create a preview image, silently ignore errors.
 * @param {number} id
 * @param {string} fileName file name for display
 * @param {HTMLElement} progress progress line
 * @returns {Promise<void>}
 */
async function libraryTryMakeThumb(id, fileName, progress) {
  progress.textContent = `${fileName}: Vorschaubild …`;
  try { await libraryMakeThumb(id); } catch { /* without an image – the model is in the library anyway */ }
}
/**
 * XMLHttpRequest instead of fetch, because that is the only way to see the upload progress
 * @param {File} file
 * @param {string} url upload address
 * @param {function(number): void} onPercent progress in %
 * @returns {Promise<{ id: number, kind: string, thumb?: boolean, error?: string }>}
 */
function libraryUploadFile(file, url, onPercent) {
  return new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open('POST', url);
    xhr.setRequestHeader('Content-Type', 'application/octet-stream');
    xhr.upload.onprogress = (e) => { if (e.lengthComputable) onPercent(Math.round((e.loaded / e.total) * 100)); };
    /** Evaluate the upload response: success with a JSON answer, otherwise the server's error message. @returns {void} */
    xhr.onload = () => {
      /** @type {any} JSON response of the server – shape see @returns, on errors only error */
      let json = {};
      try { json = JSON.parse(xhr.responseText); } catch { /* empty or no JSON response – status decides */ }
      if (xhr.status < 300) resolve(json); else reject(new Error(json.error || `HTTP ${xhr.status}`));
    };
    xhr.onerror = () => reject(new Error(API_NO_CONNECTION));
    xhr.send(file);
  });
}
ROUTES['library'] = renderLibrary;
/** Number on the "Models" tab: new, not yet sorted models (like the shopping cart) @returns {Promise<void>} */
async function libraryUpdateBadge() {
  const b = $('#lib-badge'); if (!b) return;
  if (!feat('library')) { b.hidden = true; return; }
  try {
    const r = await api('GET', 'library/new');
    b.textContent = r.new;
    b.hidden = !r.new;
  } catch { /* number on the tab is only a convenience – again next time */ }
}

// File types from which the server delivers a triangle mesh
const LIBRARY_MESH_KINDS = ['stl', 'obj', '3mf', 'gcode.3mf'];
const LIBRARY_VIEW_MAX_DPR = 2; // sharper brings nothing visible but costs time
const LIBRARY_VIEW_FALLBACK_PX = 600;
/** Dialog for a model: preview/3D view, details, folder, tags, actions. @param {number} id @returns {Promise<void>} */
async function libraryShowModel(id) {
  let model, library;
  try { [model, library] = await Promise.all([api('GET', `library/${id}`), api('GET', 'library').catch(() =>
    /* without a folder list: choice only "no folder"/"new", the dialog still works */ ({ folders: [] }))]); } catch (e) { fail(e); return; }
  const meshable = LIBRARY_MESH_KINDS.includes(model.kind);
  formOpenModal({
    title: model.name,
    body: libraryModelBodyHtml(model, library.folders || [], meshable),
    submitLabel: 'Speichern',
    onDelete: () => libraryDeleteModel(model),
    onSubmit: (f, form) => librarySaveModel(model, f, form),
  });
  const dialog = /** @type {HTMLDialogElement} */ ($('#modal'));
  libraryWireModel(model, dialog);
  if (meshable) await libraryModelShow3d(model, dialog);
}
/**
 * Delete a model with its file after confirmation (also in a linked folder).
 * @param {LibraryModel} model
 * @returns {Promise<boolean>} true = deleted, close the window
 */
async function libraryDeleteModel(model) {
  const linkedNote = model.linked ? '\n\nAchtung: Die Datei liegt in einem verknüpften Ordner, Layerholm löscht sie dort ebenfalls.' : '';
  if (!confirm(`„${model.name}“ mit Datei löschen?${linkedNote}\n\nDas geht nicht rückgängig.`)) return false;
  await api('DELETE', `library/${model.id}`);
  toast('Gelöscht');
  renderLibrary();
  return true;
}
/**
 * Save the details from the model window; "new folder" needs a name.
 * @param {LibraryModel} model
 * @param {Object<string, string>} f Formularwerte
 * @param {HTMLFormElement} form
 * @returns {Promise<false|void>} false = window stays open
 */
async function librarySaveModel(model, f, form) {
  if (f.folder === '__new') {
    f.folder = (inputValue('#lib-fnew') || '').trim();
    if (!f.folder) { toast('Namen für den neuen Ordner eingeben'); return false; }
  }
  /** A new folder stands for its name. @param {Object<string, any>} x @returns {Object<string, any>} */
  const build = (x) => (x.folder === '__new' ? { ...x, folder: f.folder } : x);
  const edit = await formChangesCheck(form, { build, seen: model, load: () => api('GET', `library/${model.id}`) });
  if (!edit) return false;
  if (Object.keys(edit.body).length || model.is_new) await api('PUT', `library/${model.id}`, edit.body); // saving a new model ends "new"
  toast('Gespeichert');
  renderLibrary();
}
/**
 * Content of the model window.
 * @param {LibraryModel} m
 * @param {LibraryFolder[]} folders
 * @param {boolean} meshable 3D view possible
 * @returns {string} HTML
 */
function libraryModelBodyHtml(m, folders, meshable) {
  return `${libraryModelPreviewHtml(m, meshable)}
      ${m.linked ? `<div class="info-box small" data-css="display:block;margin:6px 0">${iconHtml('link')} Aus einem verknüpften Ordner, die Datei bleibt dort:
        <code data-css="word-break:break-all">${esc(
        m.ext_path)}</code></div>` : ''}
      <div class="small" data-css="margin:6px 0">${esc(m.kind_label)} · ${fmtBytes(m.size)}${m.bbox ? ` · <b>${m.bbox.map((x) => fmtNum(x, 1)).join(' × ')} mm</b>` : ''}${
        m.tris
        ? ` · ${fmtNum(m.tris, 0)} ${plural(m.tris, 'Dreieck', 'Dreiecke')}` : ''} · hinzugefügt ${fmtDate(String(m.created_at).slice(0, 10))}</div>
      ${m.designer || m.license || m.profile ? libraryModelOriginHtml(m) : ''}
      ${m.stats ? libraryModelStatsHtml(m.stats) : ''}
      ${libraryModelFormHtml(m, folders)}
      ${libraryModelButtonsHtml(m, meshable)}
      <div id="lib-bom"></div>`;
}
/**
 * Canvas for the 3D view, otherwise preview image or note.
 * @param {LibraryModel} m
 * @param {boolean} meshable
 * @returns {string} HTML
 */
function libraryModelPreviewHtml(m, meshable) {
  if (meshable) return '<canvas class="lib-view" id="lib-cv" width="900" height="900"></canvas><div class="small muted" id="lib-cvinfo" ' +
    'data-css="text-align:center;margin:4px 0">3D-Ansicht lädt … · ziehen = drehen, Rad/zwei Finger = zoomen</div>';
  return m.thumb ? `<img src="/api/library/${m.id}/thumb" alt="" data-css="max-width:100%;border-radius:10px">` : `<div class="empty">Für diese Dateiart gibt es keine
    Vorschau.</div>`;
}
/**
 * Origin: MakerWorld/creator, license, profile.
 * @param {LibraryModel} m
 * @returns {string} HTML
 */
function libraryModelOriginHtml(m) {
  return `<div class="info-box small" data-css="display:block;margin-bottom:6px">${m.mw_profile_id ? iconHtml('globe') + ' MakerWorld' : iconHtml('customers') + ' Herkunft'}${
    m.designer ? ` · von <b>${esc(
    m.designer)}</b>` : ''}${m.license ? ` · Lizenz: ${esc(m.license)}` : ''}${m.profile ? `<br>Profil: ${esc(m.profile)}` : ''}</div>`;
}
/**
 * Summary from the print archive.
 * @param {LibraryModelStats} st
 * @returns {string} HTML
 */
function libraryModelStatsHtml(st) {
  return `<div class="info-box small" data-css="display:block">${iconHtml('drawers')} Im Druckarchiv: ${st.count}× gedruckt${
    st.count > 1 && st.count > (st.unrated || 0) + (st.marked || 0) ? ` (${
      Math.round((st.ok / (st.count - (st.unrated || 0) - (st.marked || 0))) * 100)} % gut)` : ''}${st.unrated ? ` · ${st.unrated} noch nicht bewertet` : ''},
      zuletzt ${fmtDate(st.last)}${st.avg_g != null ? ` · Ø ${fmtNum(st.avg_g, 1)} g` : ''}${st.avg_cost != null ? ` · ${fmtEur(
      st.avg_cost)}` : ''}${st.avg_s ? ` · ${pagesFmtDur(st.avg_s)}` : ''}</div>`;
}
/**
 * Form fields name, folder, tags, source, note.
 * @param {LibraryModel} m
 * @param {LibraryFolder[]} folders
 * @returns {string} HTML
 */
function libraryModelFormHtml(m, folders) {
  return `<div class="form-grid">
        ${m.is_new ? '<div class="info-box small" data-css="display:block;grid-column:1/-1"><b>Neu</b>: Vergib Schlagworte und Ordner, dann <b>Speichern</b>. Danach ' +
          'gilt das Modell nicht mehr als neu.</div>' : ''}
        <label class="field full">Name<input name="name" value="${esc(m.name)}"></label>
        <label class="field full">Ordner<select name="folder" id="lib-fsel">${libraryFolderOptions(folders, m.folder || '')}</select></label>
        <label class="field full" id="lib-fnew-wrap" hidden>Neuer Ordner <small class="muted">(Unterordner mit „/“, z. B. Werkstatt/Halter)</small>` +
          `<input id="lib-fnew" placeholder="z. B. Werkstatt/Projekt X"></label>
        <label class="field full">Schlagworte <small class="muted">(mit Komma)</small><input name="tags" value="${esc(m.tags.join(', '))}"></label>
        <label class="field full">Quelle <small class="muted">(z. B. MakerWorld-Link)</small><input name="source_url" value="${esc(m.source_url
          || '')}" placeholder="https://…"></label>
        <label class="field full">Notiz<textarea name="notes" rows="2" placeholder="z. B. 0,2 mm, 4 Wände, PETG">${esc(m.notes || '')}</textarea></label>
      </div>`;
}
/**
 * Button bar in the model window (depending on features and file type).
 * @param {LibraryModel} m
 * @param {boolean} meshable
 * @returns {string} HTML
 */
function libraryModelButtonsHtml(m, meshable) {
  return `<div class="btn-row" data-css="flex-wrap:wrap;margin-top:6px">
        <a class="btn sm" href="/api/library/${m.id}/file">${iconHtml('download')} Herunterladen</a>
        ${m.sliced && feat('queue') ? '<button type="button" class="btn sm primary" id="lib-queue">' + iconHtml('queue') + ' In die Warteschlange</button>' : ''}
        ${m.sliced && queueAnySendOn() ? '<button type="button" class="btn sm" id="lib-send">' + iconHtml('upload') + ' Direkt drucken …</button>' : ''}
        <button type="button" class="btn sm" id="lib-share">${iconHtml('upload')} In den Druckordner</button>
        ${m.sliced ? layersButton('library', m.id, m.file) : ''}
        ${libraryModelSourceHtml(m)}
        ${meshable ? '<button type="button" class="btn sm" id="lib-reset">↺ Ansicht</button><button type="button" class="btn sm" id="lib-thumb">' + iconHtml('image') +
          ' Als Vorschaubild</button>' : ''}
        ${feat('wishes') ? '<button type="button" class="btn sm" id="lib-wish">' + iconHtml('wishes') + ' Wunsch</button>' : ''}
      </div>`;
}
/**
 * Link to the source; MakerWorld files without a link: search by title
 * @param {LibraryModel} m
 * @returns {string} HTML
 */
function libraryModelSourceHtml(m) {
  if (m.source_url) return `<a class="btn sm" href="${esc(m.source_url)}" target="_blank" rel="noopener">${iconHtml('link')} Quelle</a>`;
  if (!m.mw_profile_id) return '';
  return `<a class="btn sm" href="https://makerworld.com/de/search/models?keyword=${encodeURIComponent(
    m.name)}" target="_blank" rel="noopener" title="Die Datei enthält keinen Link zur Modellseite. Suche nach dem Titel">${iconHtml('search')} Auf MakerWorld suchen</a>`;
}
/** Wire up buttons and fields in the model window. @param {LibraryModel} m @param {HTMLDialogElement} dialog @returns {void} */
function libraryWireModel(m, dialog) {
  if (feat('small_parts')) partsLibBomSection($('#lib-bom', dialog), m);
  $('#lib-wish', dialog)?.addEventListener('click', () => {
    dialog.close();
    wishDialog(m);
  });
  libraryWireNewFolderSelect(selectionField('#lib-fsel', dialog), $('#lib-fnew-wrap', dialog), () => inputEl('#lib-fnew', dialog));
  $('#lib-share', dialog).addEventListener('click', lockedClick(async () => { try {
    const r = await api('POST', `library/${m.id}/share`);
    toast(formShareText(r));
  } catch (
    e) { fail(e); } }));
  $('#lib-queue', dialog)?.addEventListener('click', lockedClick(() => libraryModelToQueue(m, false)));
  $('#lib-send', dialog)?.addEventListener('click', lockedClick(() => libraryModelToQueue(m, true)));
}
/**
 * To the queue; "Print directly" opens the send dialog right there
 * @param {LibraryModel} m
 * @param {boolean} send send right away?
 * @returns {Promise<void>}
 */
async function libraryModelToQueue(m, send) {
  const close = formOwnWindow();
  try {
    const r = await api('POST', 'planned/from-library', { id: m.id, qty: 1 });
    toast(`In der Warteschlange${r.plates > 1 ? ` (${r.plates} Platten)` : ''}`);
    if (close()) location.hash = send && r.ids && r.ids.length ? `#printer?t=queue&send=${r.ids[0]}` : '#printer?t=queue';
  } catch (e) { fail(e); }
}
/** Load the mesh and show it in the canvas as a rotatable 3D view. @param {LibraryModel} m @param {HTMLDialogElement} dialog @returns {Promise<void>} */
async function libraryModelShow3d(m, dialog) {
  const canvas = /** @type {HTMLCanvasElement} */ ($('#lib-cv', dialog)), info = $('#lib-cvinfo', dialog);
  const dpr = Math.min(LIBRARY_VIEW_MAX_DPR, window.devicePixelRatio || 1);
  const size = Math.round(canvas.clientWidth * dpr) || LIBRARY_VIEW_FALLBACK_PX;
  canvas.width = size; canvas.height = size;
  try {
    const tris = await libraryMesh(m.id);
    if (!tris.length) throw new Error('keine Dreiecke in der Datei');
    const meshView = libraryMeshView(canvas, tris);
    const shownTris = tris.length / 9;
    info.textContent = `ziehen = drehen · Rad/zwei Finger = zoomen${m.tris && m.tris > shownTris ? ` · Ansicht ausgedünnt (${fmtNum(shownTris, 0)} von ${fmtNum(m.tris,
      0)} Dreiecken)` : ''}`;
    $('#lib-reset', dialog).addEventListener('click', () => meshView.reset());
    $('#lib-thumb', dialog).addEventListener('click', lockedClick(() => librarySaveViewAsThumb(m.id, tris, meshView.view)));
  } catch (e) {
    libraryModel3dFailed(m, dialog, canvas, info, e);
  }
}
/** Save the current rotation/zoom as thumbnail @param {number} id @param {Float32Array} tris @param {LibraryCamera} camera @returns {Promise<void>} */
async function librarySaveViewAsThumb(id, tris, camera) {
  const blob = await libraryRenderThumbBlob(tris, camera);
  try {
    await libraryPutThumb(id, blob);
    toast('Vorschaubild gespeichert');
  } catch (e) { fail(e); }
}
/**
 * No 3D shape (e.g. a sliced file): show the preview image instead of the canvas
 * @param {LibraryModel} m
 * @param {HTMLDialogElement} dialog
 * @param {HTMLCanvasElement} canvas
 * @param {HTMLElement} info info line
 * @param {Error} error
 * @returns {void}
 */
function libraryModel3dFailed(m, dialog, canvas, info, error) {
  canvas.hidden = true;
  $('#lib-reset', dialog)?.remove(); $('#lib-thumb', dialog)?.remove();
  if (m.thumb) {
    const img = document.createElement('img');
    img.src = `/api/library/${m.id}/thumb`;
    img.alt = '';
    img.style.cssText = 'max-width:100%;border-radius:10px;display:block;margin:0 auto';
    canvas.before(img);
  }
  info.textContent = m.sliced ? 'Geslicte Druckdatei: enthält nur den Druckpfad, keine 3D-Form. Vorschau aus dem Slicer.' : error.message;
}
// Settings › model library (librarySettingsSection): library-settings.js
