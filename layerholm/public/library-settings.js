'use strict';
/* Layerholm – settings › model library: storage location (move), linked folders (NAS), import folders and
   state of the running import.
   Depends on: basics.js (api, esc, toast, fail, isAdmin, fmtDateTime, fmtBytes, inputValue, ICON, $, $$); at runtime settings-events.js
   calls librarySettingsSection; types LibraryJob, LibrarySource from library.js (JSDoc).
   Provides: librarySettingsSection. */
// Prefix: library – global names in this file are called library… or LIBRARY_… (tools/global-names.mjs checks this)

/* ================= Settings › model library: storage location, linked folders, import ================= */
const LIBRARY_SETTINGS_REFRESH_MS = 3000;
const LIBRARY_PATH_PLACEHOLDERS = { windows: 'z. B. D:\\Modelle oder \\\\nas\\3d', docker: 'z. B. /modelle (als Volume eingehängt)', ha: 'z. B. /share/modelle',
  linux: 'z. B. /mnt/modelle' };
// How a NAS folder becomes visible on each platform
const LIBRARY_PLATFORM_HINTS = {
  windows: 'Unter Windows geht jeder Ordner, auch ein anderes Laufwerk oder eine Netzwerkfreigabe (\\\\nas\\…), auf die dieser Windows-Benutzer Zugriff hat.',
  docker: `Im Docker-Container sieht Layerholm nur eingehängte Ordner. Ergänze in der docker-compose.yml unter
    <code>volumes</code> z. B. <code>- /pfad/auf/dem/nas:/modelle</code>, starte neu und gib hier <code>/modelle</code> an.`,
  ha: `Als Home-Assistant-Add-on sieht Layerholm <code>/share</code>. Ein NAS bindest du in Home Assistant unter <i>Einstellungen › System › Speicher ›
    Netzwerkspeicher hinzufügen</i> (Verwendung „Share“) ein. Er erscheint dann unter <code>/share/&lt;Name&gt;</code>.`,
  linux: `Im Container sieht Layerholm nur eigene oder eingehängte Ordner. Ein NAS-Ordner kommt per Proxmox-Einhängepunkt in den Container (Anleitung, Kapitel 20
    „Modell-Bibliothek“), z. B. als <code>/mnt/modelle</code>.`,
};
/**
 * Time in short German form, '–' if not given.
 * @param {string|null|undefined} iso ISO time
 * @returns {string}
 */
const libraryWhen = (iso) => fmtDateTime(iso, { replacement: '–' });

/** Einstellungsbereich „Modell-Bibliothek“. @param {HTMLElement} box @returns {Promise<void>} */
async function librarySettingsSection(box) {
  let settings;
  try { settings = await api('GET', 'library/settings'); } catch (e) { box.innerHTML = `<div class="muted small">${esc(e.message)}</div>`; return; }
  const admin = isAdmin();
  const placeholder = LIBRARY_PATH_PLACEHOLDERS[settings.platform];
  box.innerHTML = `
    <div class="card card-pad">
      <b>Ablageort</b>
      <div class="small" data-css="margin:4px 0">${settings.dir ? `<code data-css="word-break:break-all">${esc(settings.dir)}</code>`
        : '<span class="muted">Der Ort ist nur für Admins sichtbar.</span>'}${settings.free != null
        ? ` · ${fmtBytes(settings.free)} frei von ${fmtBytes(settings.total)}` : ''}</div>
      <p class="muted small">Hier speichert die Bibliothek ihre Dateien (je Modell ein Ordner 1, 2, 3 …). Beim Ändern kopiert Layerholm alles an den neuen Ort,
        prüft die Kopie und löscht danach die alten Modell-Ordner.</p>
      ${admin ? `<div class="row" data-css="gap:8px;flex-wrap:wrap"><input id="ls-dir" aria-label="Ordner der Bibliothek" placeholder="${esc(
        placeholder)}" data-css="flex:1;min-width:220px" spellcheck="false"><button type="button" class="btn" id="ls-move">Umziehen</button></div>` : ''}
    </div>
    ${settings.job ? libraryJobHtml(settings.job) : ''}
    <div class="section-title"><span>Vorhandene Ordner einbinden</span><span>${(settings.sources || []).length}</span></div>
    <div class="card">${(settings.sources || []).length ? settings.sources.map((q) => librarySourceHtml(q, admin)).join(
      '') : '<div class="empty small">Noch kein Ordner eingebunden.</div>'}</div>
    ${admin ? librarySourceFormHtml(placeholder) : ''}
    <p class="muted small" data-css="margin:8px 2px 0">${LIBRARY_PLATFORM_HINTS[settings.platform]}</p>`;
  if (!admin) return;
  libraryWireSettings(box, settings.job);
}
/**
 * Card for the running or last import or move.
 * @param {LibraryJob} job
 * @returns {string} HTML
 */
function libraryJobHtml(job) {
  const icon = job.running ? '⏳' : job.error ? '✕' : '✓';
  return `<div class="card card-pad" data-css="margin-top:8px"><b>${icon} ${esc(job.label)}</b>
      <div class="small">${libraryJobStateHtml(job)}${job.errors && job.errors.length ? `<br><span class="bad-txt">${job.errors.length} Fehler:</span> ${job.errors.slice(-5).map(
        esc).join(' · ')}` : ''}</div></div>`;
}
/**
 * State of a job: running, error or done.
 * @param {LibraryJob} job
 * @returns {string} HTML
 */
function libraryJobStateHtml(job) {
  if (job.running) return `${job.done} von ${job.total || '?'} …`;
  if (job.error) return `<span class="bad-txt">${esc(job.error)}</span>`;
  return `fertig: ${job.done} von ${job.total}${job.finished_at ? ` · ${libraryWhen(job.finished_at)}` : ''}`;
}
/**
 * Row of a mounted folder.
 * @param {LibrarySource} q
 * @param {boolean} admin admin (show buttons)
 * @returns {string} HTML
 */
function librarySourceHtml(q, admin) {
  return `<div class="item"><span class="grow" data-css="min-width:0"><b data-css="word-break:break-all">${iconHtml('link')} ${esc(q.path)}</b>
        <div class="line2">${q.files} ${plural(q.files,
            'Datei', 'Dateien')}${q.folder ? ` · in Ordner „${esc(q.folder)}“` : ''} · eingelesen ${libraryWhen(q.last_scan)}${q.last_error
          ? ` · <span class="bad-txt">${esc(q.last_error)}</span>` : ''}</div></span>
        ${admin ? `<button type="button" class="btn sm" data-lsscan="${q.id}">↻ Einlesen</button>` +
          `<button type="button" class="icon-btn" data-lsdel="${q.id}" aria-label="Entfernen">${ICON.trash}</button>` : ''}</div>`;
}
/**
 * Form „Ordner einbinden“.
 * @param {string} placeholder placeholder for the path
 * @returns {string} HTML
 */
function librarySourceFormHtml(placeholder) {
  return `<form class="card card-pad" id="ls-add" data-css="margin-top:8px">
      <div class="form-grid">
        <label class="field full">Ordner mit deinen Modellen<input name="path" placeholder="${esc(placeholder)}" spellcheck="false" required></label>
        <label class="field">In Bibliotheks-Ordner <small class="muted">(leer = oberste Ebene)</small><input name="folder" placeholder="z. B. NAS-Sammlung"></label>
        <label class="field full">Art<select name="mode"><option value="link">Verknüpfen (Dateien bleiben dort)</option>
          <option value="copy">Kopieren in die Bibliothek</option></select></label>
      </div>
      <p class="muted small" data-css="margin:6px 0">Die Unterordner erscheinen als Ordner in der Bibliothek. <b>Verknüpfen:</b> Layerholm kopiert nichts, neue Dateien dort
        erscheinen von selbst (alle 10 Minuten), gelöschte verschwinden. Verschieben in der App ändert nur die Einordnung hier.
        <b>Übernehmen:</b> einmalige Kopie, danach unabhängig vom Original.</p>
      <div class="btn-row"><button class="btn primary" type="submit">Einbinden</button></div>
    </form>`;
}
/**
 * Wire up the buttons in the settings section; while a job runs, reload regularly.
 * @param {HTMLElement} box
 * @param {LibraryJob|null|undefined} job
 * @returns {void}
 */
function libraryWireSettings(box, job) {
  const reload = () => librarySettingsSection(box);
  if (job && job.running) setTimeout(() => { if (box.isConnected) reload(); }, LIBRARY_SETTINGS_REFRESH_MS);
  $('#ls-move', box).addEventListener('click', lockedClick(() => libraryRelocate(box, reload)));
  $('#ls-add', box).addEventListener('submit', lockedSubmit((e) => libraryAddSource(e, reload)));
  /** @type {HTMLButtonElement[]} */ ($$('[data-lsscan]', box)).forEach((b) => b.addEventListener('click', () => withBusy(b, async () => {
    await api('POST', `library/sources/${b.dataset.lsscan}/scan`);
    toast('Eingelesen');
    reload();
  }, '…', { staysBlocked: true })));
  $$('[data-lsdel]', box).forEach((b) => b.addEventListener('click', lockedClick(async () => {
    if (!confirm('Verknüpfung entfernen?\n\nDie Modelle aus diesem Ordner verschwinden aus der Bibliothek. Die Dateien im Ordner bleiben unangetastet.')) return;
    try {
      await api('DELETE', `library/sources/${b.dataset.lsdel}`);
      toast('Verknüpfung entfernt');
      reload();
    } catch (e) { fail(e); }
  })));
}
/**
 * Move the library to a new storage location after confirmation.
 * @param {HTMLElement} box
 * @param {function(): Promise<void>} reload reload area
 * @returns {Promise<void>}
 */
async function libraryRelocate(box, reload) {
  const path = inputValue('#ls-dir', box).trim();
  if (!path) return toast('Neuen Ordner eingeben');
  if (!confirm(`Bibliothek nach „${path}“ umziehen?\n\nLayerholm kopiert alle Modell-Dateien dorthin und löscht danach die alten Modell-Ordner. Bei vielen ` +
    `Dateien dauert das.`)) return;
  try {
    await api('POST', 'library/relocate', { path });
    toast('Umzug läuft …');
    reload();
  } catch (e) { fail(e); }
}
/**
 * "Import" copies once, "link" reads the folder in regularly
 * @param {SubmitEvent} e
 * @param {function(): Promise<void>} reload reload area
 * @returns {Promise<void>}
 */
async function libraryAddSource(e, reload) {
  e.preventDefault();
  const form = Object.fromEntries(new FormData(/** @type {HTMLFormElement} */ (e.target)));
  try {
    if (form.mode === 'copy') { await api('POST', 'library/import', { path: form.path, folder: form.folder }); toast('Übernehmen läuft …'); }
    else { await api('POST', 'library/sources', { path: form.path, folder: form.folder }); toast('Ordner verknüpft, Layerholm liest ihn ein'); }
    reload();
  } catch (err) { fail(err); }
}
