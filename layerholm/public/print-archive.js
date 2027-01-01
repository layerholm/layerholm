'use strict';
/* Layerholm – print archive (archive page): all printed models with count, latest prints and re-queue. */
// Prefix: archive – global names of this file are called archive… or ARCHIVE_… (tools/global-names.mjs checks this)

/* ================= Print archive ================= */
// Every printed model once, with preview, how often printed, success rate, average filament/cost/time.
const archiveUi = { q: '', sort: 'last' };
/** “Print archive” page (route archive) with search and sorting. @returns {Promise<void>} */
async function renderArchive() {
  routerSetTitle('Druckarchiv');
  view.innerHTML = `
    <div class="row" data-css="gap:8px;margin-bottom:10px;flex-wrap:wrap">
      <input type="search" id="arch-q" aria-label="Archiv durchsuchen" placeholder="Suchen (Name, Projekt)" value="${esc(archiveUi.q)}" data-css="flex:1;min-width:160px">
      <select id="arch-sort" aria-label="Sortieren nach">
        <option value="last">zuletzt gedruckt</option><option value="count">am häufigsten</option><option value="name">Name</option></select>
    </div>
    ${ARCHIVE_NOTE()}<div id="arch-list"><div class="empty">lädt …</div></div>
    <button type="button" class="btn block" id="arch-more" hidden></button>
    <p class="small muted" data-css="margin:10px 2px 0">Gedruckte Dateien bleiben im Archiv bis zur Höchstgröße (ab Werk 2000 MB), dann gehen die ältesten.
      Ist der Speicher fast voll, archiviert die App nichts mehr. „In den Druckordner“ legt sie in den Ordner
      ${termsPrintFolderHtml('Drucke')}. Von dort öffnest du sie in Bambu Studio und druckst.</p>`;
  selectionField('#arch-sort').value = archiveUi.sort;
  // The server does search and sorting; only the models of the page come along (after years there are thousands)
  const list = pagesPagedList({ path: 'archive', params: () => ({ q: archiveUi.q, sort: archiveUi.sort }), box: $('#arch-list'), more: buttonEl('#arch-more'),
    row: archiveCardHtml, wire: archiveWireList, emptyHtml: archiveEmptyHtml, noMatch: archiveNoMatch,
    noun: 'Modelle', onTotal: (n) => routerSetTopinfo(`${n} ${plural(n, 'Modell', 'Modelle')}`) });
  pagesWireSearch(inputEl('#arch-q'), (v) => { archiveUi.q = v; }, list);
  $('#arch-sort').addEventListener('change', (e) => {
    archiveUi.sort = /** @type {HTMLInputElement} */ (e.target).value;
    list.reload().catch(fail);
  });
  try { await list.reload(); } catch (e) { const box = $('#arch-list'); if (box) box.innerHTML = `<div class="empty">${esc(e.message)}</div>`; }
}
/** A search without a hit: the way back. */
const archiveNoMatch = { text: 'Nichts gefunden.', active: (query) => query.q,
  /** Clear the search. */
  reset: () => { archiveUi.q = inputEl('#arch-q').value = ''; } };
/** Empty archive, or a search without a hit. @param {Record<string, string>} query @returns {string} HTML */
const archiveEmptyHtml = (query) => (query.q ? pagesStartHtml(true, '') : illustrationsEmptyHtml(`Hier liegen die Druckdateien zum Nachdrucken.
  Sie kommen beim Erfassen eines Drucks mit Datei dazu.<br><a class="btn primary" href="#printer?t=record">Druck erfassen</a>`, true));
/**
 * Card of an archive model with key figures and buttons.
 * @param {WsArchGroup} g
 * @returns {string} HTML
 */
function archiveCardHtml(g) {
  return `
      <div class="card arch-card">
        ${g.thumb_id ? `<img class="arch-thumb" src="/api/prints/${g.thumb_id}/thumb" alt="" loading="lazy">` : '<div class="arch-thumb arch-none">' + iconHtml('library') +
          '</div>'}
        <div class="arch-body">
          <b>${esc(g.name)}</b>
          <div class="small muted">${g.count}× gedruckt${g.count > 1 && g.count > (g.unrated || 0) + (g.marked || 0)
            ? ` · ${Math.round((g.ok / (g.count - (g.unrated || 0) - (g.marked || 0))) * 100)} % gut`
            : g.ok || g.unrated || g.marked ? '' : ' · Fehldruck'}${g.unrated
            ? ` · ${g.unrated} noch nicht bewertet` : ''} · zuletzt ${fmtDate(
            g.last)}</div>
          <div class="small">${g.avg_g != null ? `Ø ${fmtNum(g.avg_g, 1)} g` : ''}${g.avg_cost != null ? ` · ${fmtEur(g.avg_cost)}` : ''}${g.avg_s ? ` · ${pagesFmtDur(
            g.avg_s)}` : ''}</div>
          ${g.projects.length ? `<div class="small muted">${iconHtml('projects')} ${g.projects.map(esc).join(', ')}</div>` : ''}
          <div class="btn-row" data-css="margin-top:6px;flex-wrap:wrap">
            ${g.sliced && feat('queue') ? `<button type="button" class="btn sm primary" data-aplan="${esc(g.file)}">${iconHtml('queue')} In die Warteschlange</button>` : ''}
            ${g.sliced && queueAnySendOn() ? `<button type="button" class="btn sm" data-aplan="${esc(g.file)}" data-go="send">${iconHtml('upload')} Direkt drucken …</button>` : ''}
            ${g.sliced ? layersButton('archive', g.last_id, g.file) : ''}
            ${archiveFileHtml(g)}
          </div>
        </div>
      </div>`;
}
/** The line above the list; style.css shows it while a card carries the sign. @returns {string} */
const ARCHIVE_NOTE = () => `<p class="small muted arch-note">${iconHtml('file-off')} Bei Modellen mit diesem Zeichen ist die Datei nicht archiviert (vor dem Archiv gedruckt).</p>`;
/**
 * Buttons “to the release queue” and “download”, or a hint why the file is missing or not printable.
 * “Download” is a link to the server route (archive ID = print ID, never a file name); the file loads directly in the browser.
 * @param {WsArchGroup} g
 * @returns {string} HTML
 */
function archiveFileHtml(g) {
  const why = 'Datei nicht archiviert (vor dem Archiv gedruckt)'; // the line above the list says it in full, once
  if (!g.file) return `<span class="arch-nofile" role="img" aria-label="${why}" title="${why}">${iconHtml('file-off')}</span>`;
  // Sometimes only a slimmed-down copy without motion commands comes from the printer – it cannot be printed
  const previewOnly = g.sliced ? '' : '<span class="small muted" title="Vom Drucker kam nur eine verschlankte Kopie (ohne Fahrbefehle). Drucke die geslicte ' +
    'Datei über die Warteschlange, dann landet sie vollständig hier.">nur Vorschau-Kopie, nicht druckbar</span>';
  const title = g.sliced ? 'Die archivierte Datei herunterladen' : 'Nur Vorschau-Kopie, nicht druckbar. Sie lässt sich trotzdem herunterladen';
  return `<button type="button" class="btn sm" data-arest="${esc(g.file)}">${iconHtml('upload')} In den Druckordner</button>
    <a class="btn sm" href="/api/archive/download?id=${encodeURIComponent(g.last_id)}" download title="${title}">${iconHtml('download')} Herunterladen</a>${previewOnly}`;
}
/**
 * Wires up “to the release queue” and “to the queue”/“print directly” of the archive cards (only newly loaded ones).
 * @param {HTMLElement} root list of the cards
 * @returns {void}
 */
function archiveWireList(root) {
  pagesWireOnce(root, '[data-arest]', (b) => b.addEventListener('click', lockedClick(async () => {
    try { const r = await api('POST', 'archive/restore', { file: b.dataset.arest }); toast(`${formShareText(r)}. In Bambu Studio öffnen und drucken`);
      } catch (e) { fail(e); }
  })));
  pagesWireOnce(root, '[data-aplan]', (b) => b.addEventListener('click', lockedClick(async () => {
    try {
      const r = await api('POST', 'planned/from-archive', { file: b.dataset.aplan, qty: 1 });
      toast(`In der Warteschlange${r.plates > 1 ? ` (${r.plates} Platten)` : ''}`);
      location.hash = b.dataset.go === 'send' && r.ids && r.ids.length ? `#printer?t=queue&send=${r.ids[0]}` : '#printer?t=queue';
    } catch (e) { fail(e); }
  })));
}
ROUTES['archive'] = renderArchive;
