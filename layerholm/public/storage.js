// Prefix: storage – global names in this file are called storage… or STORAGE_… (checked by tools/global-names.mjs)
/* ================= Settings › Storage space ================= */
// Shows how full the data directory is and what takes how much space; set limits, clean up.
const STORAGE_PARTS = [
  ['database', 'Datenbank', '#2bb3a5'],
  ['backups', 'Sicherungen', '#5b8def'],
  ['archive', 'Druckarchiv', '#e8a33d'],
  ['library', 'Modell-Bibliothek', '#3d8be8'],
  ['queue', 'Warteschlange (geslicte Dateien)', '#4cc38a'],
  ['printfiles', 'Druckordner (Druckdateien)', '#c46bd6'],
  ['photos', 'Fotos und Vorschaubilder', '#e5675f'],
  ['purchase_receipts', 'Kaufbelege (Drucker, Mehrfarb-Einheiten)', '#9a8c6c'],
  ['timelapse', 'Zeitraffer-Videos', '#7a6ff0'],
  ['clips', 'Clips', '#d98fb5'],
];
const STORAGE_MIN_BAR_PERCENT = 0.5; // even tiny parts stay visible in the bar

// Guide "more space permanently" – depending on where the app runs (server reports platform: lxc, pi, ha, docker, windows, linux)
const STORAGE_MORE_SPACE_HELP = {
  lxc: ['Festplatte des Proxmox-Containers vergrößern', `<ol data-css="padding-left:1.2em;margin:6px 0">
        <li>Vorher prüfen, ob der Proxmox-Speicher (meist <i>local-lvm</i> › Übersicht) genug frei hat, und ein Backup des Containers machen.</li>
        <li>Container anklicken › <i>Ressourcen</i> › Zeile <b>Root-Disk</b> markieren › <i>Volume-Aktion › Größe ändern</i> (ältere Versionen: <i>Disk-Aktion</i>).</li>
        <li>Bei „Größenzuwachs (GiB)“ eintragen, wie viel <b>dazukommen</b> soll, z. B. <code>4</code> › <i>Größe ändern</i>. Geht im laufenden Betrieb, ohne Neustart.</li>
        <li>Oder in der Proxmox-Shell: <code>pct resize &lt;CT-ID&gt; rootfs +4G</code>. Prüfen im Container mit <code>df -h /</code>.</li>
      </ol><span class="muted">Nur vergrößern, nicht verkleinern. Danach diese Seite neu laden.</span>`],
  pi: ['Raspberry Pi: größere Karte oder SSD', `<ol data-css="padding-left:1.2em;margin:6px 0">
        <li>Unter <i>Einstellungen › Datensicherung &amp; Export</i> eine Sicherung bzw. <i>Umzug</i> herunterladen.</li>
        <li>Eine größere SD-Karte oder eine USB-SSD (schneller und haltbarer) mit Raspberry Pi OS einrichten und Layerholm neu installieren.</li>
        <li>Den Umzug dort wieder einspielen. Alles ist danach wie vorher, nur mit mehr Platz.</li>
      </ol>`],
  ha: ['Home Assistant: Speicher des Systems',
    `<p data-css="margin:6px 0">Der Platz gehört Home Assistant selbst. Unter <i>Einstellungen › System › Speicher</i> siehst du, was ihn belegt (oft alte
      Sicherungen von Home Assistant). Auf einem Rechner/VM lässt sich die Festplatte von Home Assistant OS vergrößern; auf einem Pi hilft eine größere SSD.</p>`],
  docker: ['Docker: Platz auf dem Rechner',
    `<p data-css="margin:6px 0">Die Daten liegen im Volume des Containers auf dem Rechner (Host). Dort Platz schaffen oder das Volume auf eine größere Platte legen
      (Pfad im <code>docker run -v …</code> bzw. in der compose-Datei ändern, vorher Container stoppen und den Ordner kopieren).</p>`],
  windows: ['Windows: Laufwerk freiräumen oder Ordner verschieben',
    `<p data-css="margin:6px 0">Auf dem Laufwerk mit dem Datenordner Platz schaffen (Datenträgerbereinigung) oder den Datenordner auf ein größeres Laufwerk legen:
      Dienst „Layerholm“ beenden, Ordner kopieren, neuen Pfad im Installationsprogramm wählen, Dienst starten.</p>`],
  linux: ['Linux: Platz auf dem System',
    `<p data-css="margin:6px 0">Mit <code>df -h</code> nachsehen, welche Platte voll ist. Platz schaffen oder das Datenverzeichnis
      (<code>/var/lib/layerholm</code>) auf eine größere Platte legen, vorher Dienst stoppen und Ordner kopieren.</p>`],
};
/**
 * Collapsible guide for permanently more space, matching the platform.
 * @param {string} platform Platform as reported by the server (lxc, pi, ha, docker, windows, linux)
 * @returns {string} HTML
 */
function storageMoreSpaceHelp(platform) {
  const [title, body] = STORAGE_MORE_SPACE_HELP[platform] || STORAGE_MORE_SPACE_HELP.linux;
  return `<details class="small" data-css="margin-top:6px"><summary><b>Dauerhaft mehr Platz: ${title}</b></summary>${body}</details>`;
}
const STORAGE_LEVELS = { ok: ['ok-txt', 'genug frei'], low: ['warn-txt', 'wird knapp'], full: ['bad-txt', 'fast voll: große Dateien werden nicht mehr gespeichert'] };

/**
 * Response of GET storage
 * @typedef {object} StorageInfo
 * @property {number} total Size of the disk in bytes (0 = unknown)
 * @property {number|null} free free space in bytes
 * @property {Object<string, number>} parts Bytes per area (key from STORAGE_PARTS)
 * @property {string} level ok | tight | full
 * @property {string} platform where the app runs: lxc, pi, ha, docker, windows, linux
 * @property {string} [data_folder_warning] Docker: data folder is not mounted from the host (text, empty = all fine)
 * @property {number} warn_free_mb Warn below … MB free
 * @property {number} min_free_mb MB to keep free at minimum
 * @property {number} archive_max_mb Maximum size of the print archive in MB (0 = no limit)
 */
/**
 * What else is on the disk (system, programs): total − free − all areas of the app
 * @param {StorageInfo} s
 * @returns {number} Bytes (0 if size or free space is unknown)
 */
function storageOtherBytes(s) {
  const total = s.total || 0, free = s.free ?? null;
  if (!total || free == null) return 0;
  const appBytes = STORAGE_PARTS.reduce((sum, [key]) => sum + (s.parts[key] || 0), 0);
  return Math.max(0, total - free - appBytes);
}
/**
 * Free space, bar per area and fill level.
 * @param {StorageInfo} s
 * @param {number} usedOther Bytes outside the app (system, programs)
 * @returns {string} HTML: free/total, bar, level
 */
function storageBarHtml(s, usedOther) {
  const total = s.total || 0;
  const percent = (bytes) => (total ? Math.max(STORAGE_MIN_BAR_PERCENT, (bytes / total) * 100) : 0);
  const level = STORAGE_LEVELS[legacyValue('storageLevel', s.level)] || ['', ''];
  return `<div data-css="display:flex;justify-content:space-between;gap:8px;align-items:baseline"><b>${fmtBytes(s.free)} frei</b><span class="muted small">von ${
    fmtBytes(
    total)}</span></div>
      <div class="stor-bar" title="belegt">${STORAGE_PARTS.map(([key, , color]) => `<i data-css="width:${percent(s.parts[key] || 0)}%;background:${cssCol(color)}"></i>`).join(
        '')}<i data-css="width:${percent(usedOther)}%;background:var(--muted);opacity:.45"></i></div>
      <div class="small ${level[0]}" data-css="margin-top:4px">Stufe: ${level[1]}</div>`;
}
/**
 * Card with the disk usage (bar only if the free space is known).
 * @param {StorageInfo} s
 * @returns {string} HTML card with bar and legend
 */
function storageUsageHtml(s) {
  const usedOther = storageOtherBytes(s);
  const warn = s.data_folder_warning ? `<div class="card card-pad warn-txt" role="alert"><b>⚠ Daten nicht sicher.</b> ${esc(s.data_folder_warning)}</div>` : '';
  const bar = (s.free ?? null) != null ? storageBarHtml(s, usedOther) : '<div class="muted small">Freier Platz lässt sich auf diesem System nicht abfragen.</div>';
  return `${warn}
    <div class="card card-pad">
      ${bar}
      <div class="stor-legend small">${STORAGE_PARTS.map(([key, label, color]) => `<span><i data-css="background:${cssCol(color)}"></i>${terms(label)}: <b>${fmtBytes(s.parts[key]
        || 0)}</b></span>`).join('')}
        ${s.total || 0 ? `<span><i data-css="background:var(--muted);opacity:.45"></i>System und Programme: <b>${fmtBytes(usedOther)}</b></span>` : ''}</div>
    </div>`;
}
/**
 * Explanation, limits form and platform help; buttons only for admins.
 * @param {StorageInfo} s
 * @param {boolean} admin Admin may save and clean up
 * @returns {string} HTML
 */
function storageFormHtml(s, admin) {
  return `
    <p class="muted small">Druckdateien im Druckordner löscht die App 30 Tage, nachdem sie ins Archiv kopiert wurden. Sie prüft stündlich den freien Platz. Wird er
      knapp, kommt eine Meldung und sie räumt selbst auf: das Archiv über der Höchstgröße (älteste zuerst). Die App zählt die Ordnergrößen höchstens alle 10 Minuten neu.
      Ist die Platte <b>fast voll</b>, speichert sie keine neuen Druckdateien, Kamerafotos und Archivkopien mehr (Drucke bucht sie weiter) und löscht
      notfalls Kamerafotos älter als 180 Tage und ältere Sicherungen (die drei neuesten bleiben). Die Datenbank löscht die App nie.</p>
    <form id="stor-form" class="form-grid">
      <label class="field">Warnen ab weniger als (MB frei)<input type="number" inputmode="numeric" min="200" name="storage_warn_free_mb" value="${esc(s.warn_free_mb)}"></label>
      <label class="field">Mindestens frei halten (MB)<input type="number" inputmode="numeric" min="100" name="storage_min_free_mb" value="${esc(s.min_free_mb)}"></label>
      <label class="field">Druckarchiv höchstens (MB, 0 = ohne Grenze)<input type="number" inputmode="numeric" min="0" name="storage_archive_max_mb" value="${esc(
        s.archive_max_mb)}"></label>
      <div class="field" data-css="justify-content:end"><div class="btn-row">${admin
        ? '<button class="btn primary" type="submit">Speichern</button><button class="btn" type="button" id="stor-clean">' + iconHtml('broom') + ' Jetzt aufräumen</button>' :
          ''}</div></div>
    </form>
    ${storageMoreSpaceHelp(s.platform)}`;
}
/**
 * Attaches save and "clean up now" to the form; afterwards the section is reloaded.
 * @param {HTMLElement} box Section with #stor-form
 * @returns {void}
 */
function storageWire(box) {
  const form = formEl('#stor-form', box), seen = { ...state.settings };
  form.addEventListener('submit', lockedSubmit(async (e) => {
    e.preventDefault();
    try {
      if (!(await formChangesSettings(form, (d) => d, seen))) return;
      toast('Gespeichert');
      storageSettingsSection(box);
    } catch (err) { fail(err); }
  }));
  const cleanButton = buttonEl('#stor-clean', box);
  cleanButton?.addEventListener('click', () => withBusy(cleanButton, async () => {
    const r = await api('POST', 'storage/cleanup');
    toast(r.freed_mb ? `${r.freed_mb} MB aufgeräumt` : 'Nichts aufzuräumen');
    storageSettingsSection(box);
  }, '…', { staysBlocked: true }));
}
// ---------- Cleanup with selection (item G, server: lib/core/cleanup.js) ----------
// One list per kind with checkboxes; deleting only for admins after a confirmation with count and size. What is linked to a print, project or
// an open queue entry is named in the confirmation and in the entry; the server deletes it only after this confirmation.
const STORAGE_KINDS = [
  ['timelapse', 'Zeitraffer-Videos', 'timelapse'], ['photos', 'Fotos und Vorschaubilder', 'photos'], ['archive', 'Druckarchiv', 'archive'],
  ['printfiles', 'Druckdateien (Druckordner)', 'printfiles'],
  ['queue', 'Warteschlange (geslicte Dateien)', 'queue'], ['backups', 'Sicherungen (die neuesten bleiben)', 'backups'],
];
const STORAGE_DAY_MS = 86400000;
const STORAGE_CONFIRM_ROWS = 6; // this many links the confirmation names individually, the rest as "and n more"
/**
 * "Cleanup with selection" section (collapsed; the list loads on expanding).
 * @param {StorageInfo} s
 * @returns {string} HTML
 */
function storageTidyHtml(s) {
  /** One collapsible kind. @param {string[]} a Kind (value of kind), name and key of the size in parts @returns {string} HTML */
  const type = ([key, label, part]) => `<details class="card card-pad stor-kind" data-kind="${key}"><summary><b>${label}</b>
      <span class="muted small">${fmtBytes(s.parts[part] || 0)}</span></summary><div class="stor-list" data-load="1"></div></details>`;
  return `<h4 data-css="margin:18px 0 4px">Aufräumen mit Auswahl</h4>
    <p class="muted small">Hier löschst du einzelne Dateien. Ohne Rückfrage passiert nichts. Was an einem Druck, Projekt oder der Warteschlange hängt,
      kennzeichnet die App und nennt es in der Rückfrage. Die Datenbank löscht die App dabei nie.</p>
    ${STORAGE_KINDS.map(type).join('')}`;
}
/**
 * Address for viewing (time-lapse video, photo, preview) – only if the file is linked to a print.
 * @param {string} type Kind
 * @param {any} e entry of the API
 * @returns {string} HTML link or empty
 */
function storageViewHtml(type, e) {
  if (!e.print_id) return '';
  const was = type === 'timelapse' ? 'timelapse' : (legacyValue('thumbPrefix', String(e.id).split('-')[0]) === 'preview' ? 'thumb' : 'photo');
  return `<a href="/api/prints/${e.print_id}/${was}" target="_blank" rel="noopener">ansehen</a>`;
}
/**
 * One row of the list: checkbox, name, size, age, link.
 * @param {string} type Kind
 * @param {any} e entry of the API (id, size, mtime, attached_to, protected, print_id)
 * @returns {string} HTML
 */
function storageRowHtml(type, e) {
  const note = e.protected ? `<div class="small muted">${iconHtml('lock')} ${esc(e.protected)}</div>`
    : e.attached_to.map((t) => `<div class="small warn-txt">⚠ ${esc(t)}</div>`).join('');
  return `<label class="stor-row" data-days="${Math.floor((Date.now() - e.mtime) / STORAGE_DAY_MS)}" data-size="${e.size}">
    <input type="checkbox" value="${esc(e.id)}"${e.protected ? ' disabled' : ''}>
    <span class="stor-name"><span>${esc(e.id)}</span>${note}</span>
    <span class="stor-meta small muted">${fmtBytes(e.size)} · ${fmtDateTime(e.mtime)} ${storageViewHtml(type, e)}</span></label>`;
}
/**
 * Text of the confirmation before deleting: count, size and – if present – what something is linked to.
 * @param {string} label Name of the kind
 * @param {{ n: number, bytes: number, linked: { id: string, texts: string[] }[] }} w selection
 * @returns {string}
 */
function storageConfirm(label, w) {
  const rows = w.linked.slice(0, STORAGE_CONFIRM_ROWS).map((v) => `• ${v.id}: ${v.texts.join('; ')}`);
  const more = w.linked.length > rows.length ? `\n• … und ${w.linked.length - rows.length} weitere` : '';
  const warning = `\n\nAchtung, ${w.linked.length} davon hängen an etwas (Druck, Projekt, Warteschlange) bzw. sind die einzige Kopie:`;
  const hangs = w.linked.length ? `${warning}\n${rows.join('\n')}${more}` : '';
  return `${w.n} Datei(en) aus „${label}“ löschen (${fmtBytes(w.bytes)})?${hangs}\n\nDas geht nicht rückgängig.`;
}
/**
 * Rows of the list and the state of their checkboxes.
 * @param {HTMLElement} list Container of the kind
 * @returns {{ all: () => HTMLElement[], check: (z: HTMLElement) => HTMLInputElement, chosen: () => HTMLElement[], bytes: (z: HTMLElement[]) => number }}
 */
function storageSelection(list) {
  /** All rows of the list. @returns {HTMLElement[]} */
  const all = () => /** @type {HTMLElement[]} */ ([...list.querySelectorAll('.stor-row')]);
  /** Checkbox of a row. @param {HTMLElement} z @returns {HTMLInputElement} */
  const check = (z) => /** @type {HTMLInputElement} */ (z.querySelector('input'));
  /** Chosen, visible rows. @returns {HTMLElement[]} */
  const chosen = () => all().filter((z) => !z.hidden && check(z).checked);
  /** Sum of the sizes. @param {HTMLElement[]} z @returns {number} Bytes */
  const bytes = (z) => z.reduce((a, x) => a + Number(x.dataset.size), 0);
  return { all, check, chosen, bytes };
}
/**
 * Attaches the "older than" filter, selection and deletion to the loaded list.
 * @param {HTMLElement} list Container of the kind
 * @param {string} type Art
 * @param {string} label Name of the kind
 * @param {any[]} entries Entries from the API
 * @param {() => void} after run afterwards (refresh list and usage)
 * @returns {void}
 */
function storageListWire(list, type, label, entries, after) {
  const { all, check, chosen, bytes } = storageSelection(list);
  const info = /** @type {HTMLElement} */ (list.querySelector('.stor-total')), remove = buttonEl('.stor-delete', list);
  const age = /** @type {HTMLInputElement} */ (list.querySelector('.stor-age'));
  const pick = buttonEl('.stor-alle', list), drop = buttonEl('.stor-none', list);
  /** Update total row and button. @returns {void} */
  const sumValue = () => {
    const g = chosen(), visible = all().filter((z) => !z.hidden);
    info.textContent = `Gewählt: ${g.length} von ${visible.length} · ${fmtBytes(bytes(g))} (alle angezeigten: ${fmtBytes(bytes(visible))})`;
    remove.disabled = !g.length;
    drop.disabled = !g.length; // a button without anything to do is greyed out, e.g. when only kept backups are left
    pick.disabled = !visible.some((z) => !check(z).disabled && !check(z).checked);
  };
  age.addEventListener('input', () => {
    for (const z of all()) { z.hidden = age.value !== '' && Number(z.dataset.days) < Number(age.value); if (z.hidden) check(z).checked = false; }
    sumValue();
  });
  list.addEventListener('change', sumValue);
  pick.addEventListener('click', () => { for (const z of all()) if (!z.hidden && !check(z).disabled) check(z).checked = true; sumValue(); });
  drop.addEventListener('click', () => { for (const z of all()) check(z).checked = false; sumValue(); });
  remove.addEventListener('click', () => withBusy(remove, () => storageDelete({ type, label, entries, chosen: chosen(), bytes }, check, after), '…'));
  sumValue();
}
/**
 * Ask for confirmation and delete the chosen files.
 * @param {{ type: string, label: string, entries: any[], chosen: HTMLElement[], bytes: (z: HTMLElement[]) => number }} was Selection
 * @param {(z: HTMLElement) => HTMLInputElement} check Checkbox of a row
 * @param {() => void} after run afterwards
 * @returns {Promise<void>}
 */
async function storageDelete({ type, label, entries, chosen, bytes }, check, after) {
  const ids = chosen.map((z) => check(z).value);
  const linked = ids.map((id) => ({ id, texts: entries.find((e) => e.id === id)?.attached_to || [] })).filter((v) => v.texts.length);
  if (!confirm(storageConfirm(label, { n: ids.length, bytes: bytes(chosen), linked }))) return;
  try {
    const r = await api('POST', 'storage/files', { kind: type, ids, with_linked: linked.length > 0 });
    toast(`${r.deleted} Datei(en) gelöscht (${fmtBytes(r.bytes)})${r.skipped.length ? `, ${r.skipped.length} übersprungen` : ''}`);
  } catch (err) { fail(err); }
  after();
}
/**
 * Loads the list of a kind and draws it.
 * @param {HTMLElement} list Container of the kind
 * @param {string} type Art
 * @param {string} label Name of the kind
 * @param {() => void} after run afterwards
 * @returns {Promise<void>}
 */
async function storageListLoad(list, type, label, after) {
  list.innerHTML = '<div class="muted small">Lädt …</div>';
  let d;
  try { d = await api('GET', `storage/files?kind=${encodeURIComponent(type)}`); } catch (e) { list.innerHTML = `<div class="muted small">${esc(e.message)}</div>`; return; }
  if (!d.entries.length) { list.innerHTML = '<div class="muted small">Nichts da.</div>'; return; }
  list.innerHTML = `<div class="stor-bar"><label class="small">Älter als
      <input type="number" class="stor-age" min="0" inputmode="numeric" placeholder="Tage" data-css="width:6em"> Tage</label>
      <button class="btn small stor-alle" type="button">Angezeigte wählen</button><button class="btn small stor-none" type="button">Keine</button></div>
    <div class="stor-rows">${d.entries.map((e) => storageRowHtml(type, e)).join('')}</div>
    <div class="stor-fuss"><span class="small stor-total"></span><button class="btn danger stor-delete" type="button" disabled>${
      iconHtml('trash')} Ausgewählte löschen</button></div>`;
  storageListWire(list, type, label, d.entries, after);
}
/**
 * Expands a kind: load the list on first opening. After deleting, the list is reloaded and the usage above refreshed.
 * @param {HTMLElement} box Storage space section
 * @returns {void}
 */
function storageTidyWire(box) {
  for (const det of /** @type {HTMLDetailsElement[]} */ ([...box.querySelectorAll('.stor-kind')])) {
    det.addEventListener('toggle', () => {
      const list = /** @type {HTMLElement} */ (det.querySelector('.stor-list'));
      if (!det.open || !list.dataset.load) return;
      delete list.dataset.load;
      const type = det.dataset.kind || '', label = STORAGE_KINDS.find(([k]) => k === type)?.[1] || type;
      /** Reload the list and refresh the usage at the top. @returns {void} */
      const fresh = () => { storageListLoad(list, type, label, fresh); storageOccupancyNew(box); };
      storageListLoad(list, type, label, fresh);
    });
  }
}
/**
 * Redraw the usage card at the top (after deleting).
 * @param {HTMLElement} box Storage space section
 * @returns {Promise<void>}
 */
async function storageOccupancyNew(box) {
  try {
    const s = await api('GET', 'storage');
    const card = box.querySelector('#stor-occupancy');
    if (card) card.innerHTML = storageUsageHtml(s);
  } catch { /* display at the top stays at the old state – the list itself is correct */ }
}
/**
 * Loads GET storage and draws the section; on error the message is shown in the section.
 * @param {HTMLElement} box Target container
 * @returns {Promise<void>}
 */
async function storageSettingsSection(box) {
  let s;
  try { s = await api('GET', 'storage'); } catch (e) {
    box.innerHTML = `<div class="muted small">${esc(e.message)}</div>`;
    return;
  }
  const admin = isAdmin();
  box.innerHTML = `<div id="stor-occupancy">${storageUsageHtml(s)}</div>` + storageFormHtml(s, admin) + (admin && feat('data_cleanup') ? storageTidyHtml(s) : '');
  storageWire(box);
  if (admin && feat('data_cleanup')) storageTidyWire(box);
}
