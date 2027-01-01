'use strict';
/* Layerholm – data import (settings › backup & export): adopt spools, prints, printers and costs from
   CSV files or from Spoolman, with a preview before adopting.
   Above: the data types (prefix Wkz… = tool pages) for data-import.js, drying.js, year-review.js and
   empty-spools.js. */
// Prefix: import – global names of this file are called import… or IMPORT_… (tools/global-names.mjs checks this)

/**
 * Response of GET import/last
 * @typedef {object} WkzImportLast
 * @property {number} [count] number of entries created by the last import
 * @property {string} [kind] import kind (key of IMPORT_KIND)
 * @property {string} [kind_label] readable kind, e.g. „Rollen“
 */
/**
 * Response of import/file, import/spoolman or import/run with dry
 * @typedef {object} WkzImportPreview
 * @property {string} [kind] import kind
 * @property {string} [kind_label] readable kind
 * @property {number} [spool_lines] cost rows for rolls of the stock in the file
 * @property {number} [left_out] of those, not created (answer of import/run)
 * @property {Array<{ line: number, label: string, value: string }>} [bad_dates] date cells that are no date
 * @property {string} [source] file name or source
 * @property {string} [token] identifier for import/run
 * @property {string[]} [header] column headers of the file
 * @property {Object<string, string>} [labels] target column → label
 * @property {string[]} [required] required target columns
 * @property {Object<string, (number|null)>} [mapping] target column → column index of the file
 * @property {number} [rows] rows in the file
 * @property {Array<{title: string, sub: string, color?: string, hex?: string}>} view preview rows
 * @property {number} count rows that would be created
 * @property {number} [duplicates] rows that already exist (are left out)
 * @property {number} skipped skipped rows
 * @property {Array<{line: number, why: string, always?: boolean}>} [skipped_lines] reasons for skipped rows
 * @property {number} [today_dates] rows without a date that get today
 * @property {string[]} [notes] what the import does not take over
 */
/**
 * Entry in the drying log
 * @typedef {object} WkzDryEntry
 * @property {number} id
 * @property {string} date
 * @property {number} [minutes]
 * @property {number} [temp] temperature in °C
 * @property {string} [place]
 * @property {number} [wh] energy in Wh
 * @property {string} [note]
 * @property {string} [source] origin: „ams“ = entered by the AMS
 */
/**
 * Response of GET review (year in review)
 * @typedef {object} WkzReview
 * @property {number} year
 * @property {number[]} years years with data
 * @property {number} prints
 * @property {number} ok successful prints
 * @property {number} [unrated] outcome still open
 * @property {number} [marked] test prints and aborted on purpose
 * @property {number} kg
 * @property {number} hours
 * @property {number} cost
 * @property {number} material
 * @property {number} power
 * @property {number} depreciation
 * @property {number} consumables
 * @property {number} parts
 * @property {number} markup
 * @property {number} [kwh]
 * @property {{n: number, kg: number, eur: number}} bought
 * @property {number} emptied
 * @property {{n: number, hours?: number}} dried
 * @property {{n: number, cost?: number}} maint
 * @property {number} [sold]
 * @property {Array<{m: number, g: number, n: number}>} months
 * @property {Array<{color: string, color_hex: string, g: number}>} colors
 * @property {Array<{material: string, g: number}>} materials
 * @property {Array<{name: string, n: number, thumb_id?: number}>} designs
 * @property {Array<{name: string, n: number, ok: number, unrated?: number, hours: number, kg: number}>} printers
 * @property {{name: string, duration_s: number, date: string}|null} [longest]
 * @property {{name: string, grams: number}|null} [heaviest]
 * @property {{date: string, n: number}|null} [busiest]
 * @property {Array<{r: string, n: number}>} fails
 * @property {Record<string, any>} [waste] flush and prime tower (feature "waste")
 */
/**
 * Empty spool variety
 * @typedef {object} WkzEmptySpool
 * @property {number} [id] missing when creating
 * @property {string} [manufacturer]
 * @property {string} [name]
 * @property {number} [size_g] spool size in g
 * @property {number|null} [tare_g] weight of one empty spool in g
 * @property {number} [count] free spools
 * @property {string} [location]
 * @property {number|boolean} [reusable] reusable (0/1 from the server)
 * @property {number|boolean} [auto_count] +1 when used up
 * @property {string} [notes]
 * @property {number} [refills_stock] refills in stock
 * @property {number} [refills_shopping] refills on the shopping list
 * @property {number} [refills_in_use] refills currently on a spool
 * @property {number} [refills_no_reel] opened refills without a free spool
 */
/**
 * Row in the empty spool history
 * @typedef {object} WkzEmptyLogEntry
 * @property {string} [manufacturer]
 * @property {string} [name]
 * @property {string} date
 * @property {string} [reason]
 * @property {number} [amount] revenue in €
 * @property {number} delta change in the count
 */
/**
 * Response of GET emptyspools
 * @typedef {object} WkzEmptySpoolsData
 * @property {WkzEmptySpool[]} items
 * @property {number} total spools in total
 * @property {{n: number, eur: number}} [sold]
 * @property {number} [disposed]
 * @property {WkzEmptyLogEntry[]} log
 */

/* ================= Import (Settings › Data backup & export) ================= */
// Import kinds with template (public/templates/import-<kind>.csv) and hint
const IMPORT_KIND = {
  spools: { t: 'Rollen',
    hint: 'Hersteller und Material sind Pflicht. Eine Zeile mit Anzahl 3 = drei Rollen; leere und verbrauchte Rollen überspringt Layerholm, außer im eigenen Lager-Export. ' +
      'Bleibt der Farbcode leer, nimmt Layerholm ihn von gleichen Rollen oder aus der Farbtabelle des Herstellers.' },
  costs: { t: 'Ausgaben',
    hint: 'Beschreibung ist Pflicht. Betrag = Preis der ganzen Zeile; „Drucker“ ordnet die Ausgabe einem vorhandenen Drucker zu (gleicher Name). Lege Drucker vorher ' +
      'an oder importiere sie.' },
  printers: { t: 'Drucker', hint: 'Name ist Pflicht. Die Verbindung (IP, Zugangscode bzw. API-Key) trägst du danach in den Einstellungen beim Drucker ein.' },
  prints: { t: 'Drucke (Historie)',
    hint: 'Name ist Pflicht. Dauer als 3:30 oder 3,5 (Stunden), Gelungen ja/nein (leer = ja). Layerholm legt Projekte bei Bedarf an, Drucker müssen schon da sein (gleicher ' +
      'Name). Layerholm bucht keine Rollen ab, der Import ist nur die Historie für Auswertungen.' },
};
const IMPORT_DEFAULT = 'spools';
// this many skipped rows or names are listed individually (the server sends at most 10 in the preview, 20 after the import)
const IMPORT_SKIPPED_SHOWN = 8;
const IMPORT_NO_TD_SHOWN = 6;
const IMPORT_UNMATCHED_SHOWN = 12;

/**
 * Last chosen import kind (unknown values → spools).
 * @returns {string} key of IMPORT_KIND
 */
function importCurrentKind() {
  const stored = legacyValue('importKind', store.get('importKind') || IMPORT_DEFAULT);
  return stored in IMPORT_KIND ? stored : IMPORT_DEFAULT;
}

/**
 * Send the file to the server and return the JSON response; server errors as Error.
 * @param {string} url
 * @param {File} file
 * @param {string} contentType
 * @returns {Promise<object>} JSON response of the server
 */
async function importPostFile(url, file, contentType) {
  const response = await fetch(url, { method: 'POST', body: file, headers: { 'Content-Type': contentType } });
  const answer = await response.json();
  if (!response.ok) throw new Error(answer.error || `HTTP ${response.status}`);
  return answer;
}

/**
 * File selection: clear the field again right away so that the same file can be chosen again.
 * @param {HTMLInputElement} input file field
 * @param {function(File): Promise<void>} handle processes the file; errors are reported
 * @returns {void}
 */
function importOnFilePicked(input, handle) {
  input.addEventListener('change', async (ev) => {
    const file = /** @type {HTMLInputElement} */ (ev.target).files[0];
    /** @type {HTMLInputElement} */ (ev.target).value = '';
    if (!file) return;
    try { await handle(file); } catch (e) { fail(e); }
  });
}

/**
 * "Import" card: choose kind, file, template, Spoolman, undo.
 * @param {string} kind Import-Art
 * @param {WkzImportLast} last
 * @returns {string} HTML
 */
function importCardHtml(kind, last) {
  const kindOptions = Object.entries(IMPORT_KIND).map(([key, entry]) => `<option value="${key}"${key === kind ? ' selected' : ''}>${entry.t}</option>`).join('');
 const undoButton = last.count ? `<button type="button" class="btn" id="imp-undo">↶ Letzten Import zurücknehmen (${last.count} ${esc(
    importCountWord(last.kind, last.count, last.kind_label))})</button>` : '';
  return `<div class="card card-pad">
    <p class="muted small" data-css="margin-top:0">Daten aus einer Tabelle übernehmen: Excel (.xlsx) oder CSV (Trennzeichen ; oder , oder Tabulator).
      Auch Exporte aus <b>Spoolman</b> (CSV oder JSON) und <b>Bambuddy</b> (CSV) funktionieren. Du siehst zuerst eine Vorschau und
      ordnest die Spalten zu. Die Vorschau zählt auch die Dubletten (Einträge, die du schon hast). Den letzten Import kannst du danach zurücknehmen.
      Tipp: <b>Vorlage herunterladen</b>, ausfüllen, wieder einlesen.</p>
    <label class="field full">Importart<select id="imp-kind">${kindOptions}</select></label>
    <p class="muted small" id="imp-hint">${esc(IMPORT_KIND[kind].hint)}</p>
    <div class="btn-row" data-css="flex-wrap:wrap">
      <label class="btn primary">${iconHtml('file')} Datei wählen<input type="file" id="imp-file" accept=".csv,.xlsx,.txt,.tsv,.json" hidden></label>
      <a class="btn" id="imp-tpl" href="/templates/import-${kind}.csv" download="layerholm-import-${kind}.csv">${iconHtml('download')} Vorlage herunterladen</a>
      <button type="button" class="btn" id="imp-sm"${kind === 'spools' ? '' : ' hidden'}>${iconHtml('stock')} Aus Spoolman …</button>
      ${undoButton}
    </div>
  </div>`;
}

const IMPORT_HUEFORGE_CARD = `<div class="card card-pad" data-css="margin-top:10px">
    <p class="small" data-css="margin-top:0"><b>${
      iconHtml('colors')} HueForge</b>: Exportiere deine Filamente mit Farbcode und TD-Wert als HueForge-Bibliothek oder übernimm in HueForge
      gemessene TD-Werte.</p>
    <p class="muted small" id="hf-info">Lädt …</p>
    <div class="btn-row" data-css="flex-wrap:wrap">
      <a class="btn" href="/api/hueforge/export.json" download>${iconHtml('download')} Für HueForge exportieren</a>
      <label class="btn">${iconHtml('upload')} TD-Werte aus HueForge<input type="file" id="hf-file" accept=".json" hidden></label>
    </div>
  </div>`;

/**
 * Short info on how many filament types would be exported and which of them lack a TD value or color code.
 * @param {{count: number, noTd: string[], noHex: string[]}} info response of hueforge/info
 * @returns {string} HTML
 */
function importHueforgeInfoText(info) {
  const missing = info.noTd;
  const more = missing.length > IMPORT_NO_TD_SHOWN ? ` und ${missing.length - IMPORT_NO_TD_SHOWN} weitere` : '';
  const noTd = missing.length ? ` Ohne TD-Wert (fehlt in der Datei): ${esc(missing.slice(0, IMPORT_NO_TD_SHOWN).join(', '))}${more}. Trage den TD-Wert im Steckbrief ein.` : '';
  const noHex = info.noHex.length ? ` Ohne Farbcode: ${info.noHex.length}.` : '';
  return `${info.count} ${info.count === 1 ? 'Sorte' : 'Sorten'} im Bestand mit Farbcode und TD-Wert.${noTd}${noHex}`;
}

/**
 * Result of the TD adoption from HueForge for the dialog.
 * @param {{updated: number, total: number, changed: string[], unmatched: string[], unmatched_count: number}} result response of hueforge/import
 * @returns {string} HTML
 */
function importHueforgeResultHtml(result) {
  const changed = result.changed.length ? `<div class="card card-pad small" data-css="max-height:22vh;overflow:auto">${result.changed.map(esc).join('<br>')}</div>` : '';
  const unmatched = result.unmatched_count ? `<p class="muted small">${result.unmatched_count} ohne passende Sorte im Lager (Hersteller, Material und Farbe müssen passen): ${esc(
    result.unmatched.slice(0, IMPORT_UNMATCHED_SHOWN).join(', '))}${result.unmatched_count > IMPORT_UNMATCHED_SHOWN ? ' …' : ''}</p>` : '';
  return `<p class="small" data-css="margin-top:0"><b>${result.updated}</b> ${result.updated === 1
    ? 'Sorte' : 'Sorten'} aktualisiert (von ${result.total} ${plural(result.total, 'Filament', 'Filamenten')} in der Datei).</p>
            ${changed}
            ${unmatched}`;
}

/**
 * Loads the HueForge short info and wires up the TD import.
 * @param {HTMLElement} box settings area
 * @returns {void}
 */
function importWireHueforge(box) {
  api('GET', 'hueforge/info').then((info) => {
    const el = $('#hf-info', box);
    if (el) el.innerHTML = importHueforgeInfoText(info);
  }).catch(() => { /* only extra info – without it the loading placeholder stays */ });
  importOnFilePicked(inputEl('#hf-file', box), async (file) => {
    const result = await importPostFile('/api/hueforge/import', file, 'application/json');
    formOpenModal({ title: 'TD-Werte aus HueForge', body: importHueforgeResultHtml(result), submitLabel: 'Fertig', cancelLabel: 'Schließen', onSubmit() {} });
    importSettingsSection(box);
  });
}

/**
 * Asks for the Spoolman address and then opens the import preview.
 * @param {HTMLElement} box Einstellungsbereich
 * @returns {void}
 */
function importSpoolmanDialog(box) {
  formOpenModal({
    title: 'Rollen aus Spoolman übernehmen',
    body: `<label class="field full">Adresse des Spoolman-Servers<input name="url" placeholder="http://192.168.178.60:7912" autocomplete="off" spellcheck="false" required></label>
      <p class="muted small">Layerholm liest alle Rollen, die nicht archiviert sind: Hersteller, Sorte, Farbe, Restgewicht, Ort und Preis. In Spoolman ändert sich nichts.
        Die Adresse muss in deinem Heimnetz liegen.</p>`,
    submitLabel: 'Rollen laden',
    async onSubmit(d) { const preview = await api('POST', 'import/spoolman', { url: d.url }); formNext(() => importDialog(preview, box)); },
  });
}

/** What remains after undoing – depending on the kind of the last import. @param {WkzImportLast} last @returns {string} */
function importUndoKeepText(last) {
  if (last.kind === 'printers') return 'Drucker mit Drucken, Kosten, ' + terms('Mehrfarb-Einheiten') + ' oder eingetragener Adresse bleiben.';
  if (last.kind === 'spools' || !last.kind) return 'Rollen, mit denen schon gedruckt wurde, bleiben.';
  return '';
}

/** What happens to the projects and storage locations of an import. @param {WkzImportLast} last @returns {string} */
function importUndoPlacesText(last) {
  const made = last.kind === 'prints' ? 'Projekte' : last.kind === 'spools' || !last.kind ? 'Lagerorte' : '';
  return made ? ` ${made}, die dieser Import angelegt hat, verschwinden mit, wenn nichts anderes daran hängt.` : '';
}

/** Name the projects and storage locations that stay after undoing. @param {{ kept_projects?: string[], kept_locations?: string[] }} result @returns {void} */
function importKeptPlaces(result) {
  const lines = [['Projekte', result.kept_projects], ['Lagerorte', result.kept_locations]].filter(([, names]) => names?.length)
    .map(([what, names]) => `<p class="small">${what}: ${esc(/** @type {string[]} */ (names).join(', '))}</p>`);
  if (!lines.length) return;
  formOpenModal({ title: 'Das bleibt stehen', body: `<p class="small" data-css="margin-top:0">Daran hängt noch etwas oder du hast es geändert.</p>${lines.join('')}`,
    submitLabel: 'Fertig', cancelLabel: 'Schließen',
    /** „Fertig“ only closes the window. */
    onSubmit() {} });
}

/** Singular and plural of the import kinds (server labels are plural). */
const IMPORT_COUNT_WORDS = { spools: ['Rolle', 'Rollen'], costs: ['Ausgabe', 'Ausgaben'], prints: ['Druck (Historie)', 'Drucke (Historie)'] };

/** Noun for a number of imported records. @param {string|undefined} kind @param {number} n @param {string} [label] plural label of the server @returns {string} */
const importCountWord = (kind, n, label) => {
  const words = IMPORT_COUNT_WORDS[kind || 'spools'];
  return words ? plural(n, words[0], words[1]) : label || 'Rollen';
};

/**
 * A line for the result of an import that created places named after a multi-color unit ('' = none).
 * @param {Set<number>} before numbers of the places that existed before the import
 * @returns {Promise<string>}
 */
async function importUnitPlaces(before) {
  locationsSet(await api('GET', 'locations'));
  const names = state.locations.filter((l) => !before.has(l.id) && locationsNamesUnit(l.name)).map((l) => l.name);
  return names.length ? `Lagerorte mit AMS oder CFS im Namen: ${names.join(', ')}. Die Fächer führt die App selbst` : '';
}

/**
 * Shows what an import or its undo changed without leaving the page: the stock page redraws itself; in the settings the printers section does,
 * for the other kinds only the master data and the badge of unrated prints are loaded again.
 * @param {string|undefined} kind import kind
 * @returns {Promise<void>}
 */
async function importRefresh(kind) {
  if (location.hash.startsWith('#stock')) return stockRefresh();
  if (kind === 'printers') {
    const y = window.scrollY;
    await renderSettings();
    window.scrollTo(0, y);
  } else {
    await loadSuggest();
    if (kind === 'prints') routerUpdatePrintBadge();
  }
}

/**
 * Undo the last import after confirmation and redraw the area.
 * @param {WkzImportLast} last
 * @param {HTMLElement} box Einstellungsbereich
 * @returns {Promise<void>}
 */
async function importUndo(last, box) {
  const what = plural(last.count, 'Den 1 Eintrag', `Die ${last.count} ${importCountWord(last.kind, last.count, last.kind_label)}`);
  if (!confirm(`${what} aus dem letzten Import wieder löschen? ${importUndoKeepText(last)}${importUndoPlacesText(last)}`)) return;
  try {
    const result = await api('POST', 'import/undo');
    toast(`${result.removed} entfernt${result.kept ? `, ${result.kept} behalten (inzwischen benutzt oder geändert)` : ''}`);
    importKeptPlaces(result);
    await importRefresh(result.kind);
    importSettingsSection(box);
  } catch (e) { fail(e); }
}

/**
 * Wires up kind selection, file, Spoolman and undo of the import card.
 * @param {HTMLElement} box Einstellungsbereich
 * @param {string} kind Import-Art
 * @param {WkzImportLast} last
 * @returns {void}
 */
function importWire(box, kind, last) {
  $('#imp-kind', box).addEventListener('change', (ev) => {
    store.set('importKind', /** @type {HTMLInputElement} */ (ev.target).value);
    importSettingsSection(box);
  });
  importOnFilePicked(inputEl('#imp-file', box), async (file) => {
    const preview = await importPostFile(`/api/import/file?name=${encodeURIComponent(file.name)}&kind=${kind}`, file, 'application/octet-stream');
    importDialog(preview, box);
  });
  $('#imp-sm', box).addEventListener('click', () => importSpoolmanDialog(box));
  $('#imp-undo', box)?.addEventListener('click', lockedClick(() => importUndo(last, box)));
}

/** "Import" and "HueForge" area in the settings. @param {HTMLElement} box @returns {Promise<void>} */
async function importSettingsSection(box) {
  // Settings › Functions › Import or HueForge off → hide parts
  const importOn = feat('import');
  const hueforgeOn = feat('hueforge');
  const anythingOn = importOn || hueforgeOn;
  box.hidden = !anythingOn;
  const title = /** @type {HTMLElement} */ (box.previousElementSibling);
  if (title && title.classList.contains('section-title')) title.hidden = !anythingOn;
  if (!anythingOn) return;
  let last = {};
  // without details on the last import only the undo button is missing
  if (importOn) { try { last = await api('GET', 'import/last'); } catch { /* never mind */ } }
  const kind = importCurrentKind();
  box.innerHTML = `${importOn ? importCardHtml(kind, last) : ''}
  ${hueforgeOn ? IMPORT_HUEFORGE_CARD : ''}`;
  if (hueforgeOn) importWireHueforge(box);
  if (importOn) importWire(box, kind, last);
}

/**
 * The skipped rows with their reason, the first ones; the rest only counted.
 * @param {number} skipped number of skipped rows
 * @param {Array<{line: number, why: string, always?: boolean}>} [lines] reasons the server sent
 * @returns {string} HTML, empty without reasons
 */
function importSkippedHtml(skipped, lines) {
  const shown = (lines || []).filter((x, i) => i < IMPORT_SKIPPED_SHOWN || x.always);
  if (!shown.length) return '';
  const rest = skipped - shown.length;
  return `<ul class="small imp-skipped">${shown.map((x) => `<li>Zeile ${x.line}: ${esc(x.why)}</li>`).join('')}${rest > 0 ? `<li>und ${rest} weitere</li>` : ''}</ul>`;
}

/**
 * After the import: which rows were left out and why. Stays open until the user closes it.
 * @param {WkzImportPreview} result answer of import/run
 * @returns {void}
 */
function importSkippedDialog(result) {
  const head = `${result.skipped} ${plural(result.skipped, 'Zeile', 'Zeilen')} übersprungen`;
  const body = `<p class="small" data-css="margin-top:0">Diese Zeilen fehlen. Berichtige sie in der Datei und lies sie noch einmal ein.
    Die übrigen erkennt die App dann als Dubletten.</p>${importSkippedHtml(result.skipped, result.skipped_lines)}`;
  formOpenModal({ title: head, body, submitLabel: 'Fertig', cancelLabel: 'Schließen',
    /** „Fertig“ only closes the window. */
    onSubmit() {} });
}

/**
 * Date cells that are no date: line and value; the field stays empty.
 * @param {Array<{line: number, label: string, value: string, ahead?: boolean}>} [list] from the server
 * @returns {string} HTML, empty without any
 */
function importBadDatesHtml(list) {
  if (!list || !list.length) return '';
  /** What is wrong with the date. */
  const what = (x) => (x.ahead ? 'liegt in der Zukunft' : 'ist kein Datum');
  const rows = list.slice(0, IMPORT_SKIPPED_SHOWN).map((x) => `<li>Zeile ${x.line}: ${esc(x.label)} „${esc(x.value)}“ ${what(x)}</li>`).join('');
  const rest = list.length - IMPORT_SKIPPED_SHOWN;
  return `<p class="small warn-txt" data-css="margin:6px 0 0">Diese Datumsfelder bleiben leer. Du kannst trotzdem importieren.</p>
    <ul class="small imp-skipped">${rows}${rest > 0 ? `<li>und ${rest} weitere</li>` : ''}</ul>`;
}

/** Rows whose date cell is empty get today. @param {number} [count] @returns {string} HTML, empty without any */
function importTodayHtml(count) {
  if (!count) return '';
  const words = plural(count, 'Zeile steht kein Datum, sie bekommt', 'Zeilen steht kein Datum, sie bekommen');
  return `<p class="small muted" data-css="margin:6px 0 0">In ${count} ${words} das heutige.</p>`;
}

/** What the import does not take over. @param {string[]} [notes] from the server @returns {string} HTML, empty without any */
function importNotesHtml(notes) {
  return (notes || []).map((n) => `<p class="small warn-txt" data-css="margin:6px 0 0">${esc(n)}</p>`).join('');
}

/**
 * Preview of the rows that would be created, with the reason for skipped rows.
 * @param {WkzImportPreview} p first response (kind, required fields)
 * @param {WkzImportPreview} preview current preview
 * @returns {string} HTML
 */
function importPreviewHtml(p, preview) {
  const what = p.kind_label || 'Rollen';
  const { view: rows, count, skipped } = preview;
  const skippedText = (skipped ? ` · ${skipped} ${plural(skipped, 'Zeile', 'Zeilen')} übersprungen` : '')
    + (preview.duplicates ? ` · ${preview.duplicates} ${plural(preview.duplicates, 'Dublette', 'Dubletten')} (gibt es schon)` : '');
  /** One recognized row of the preview. */
  const rowHtml = (s) => `<div class="item" data-css="padding:6px 10px">${p.kind === 'spools' ? dot(s.color, 'sm', s.hex, s.more) : ''}
  <span class="grow"><b>${esc(s.title || '')}</b>
      <div class="line2">${esc(s.sub || '')}</div></span></div>`;
  const nothing = `<div class="empty small">Noch nichts erkannt. Ordne ${esc((p.required || []).map((r) => p.labels[r]).join(' und '))} zu.</div>`;
  return `<div class="small" data-css="margin:6px 0">Layerholm legt <b>${count}</b> ${esc(importCountWord(p.kind, count, what))} an${skippedText}</div>
    ${importSkippedHtml(skipped, preview.skipped_lines)}${importBadDatesHtml(preview.bad_dates)}${importTodayHtml(preview.today_dates)}${importNotesHtml(preview.notes)}
    <div class="card" data-css="max-height:30vh;overflow:auto">${rows.map(rowHtml).join('') || nothing}</div>`;
}

/**
 * Selection of which file column belongs to a target column.
 * @param {WkzImportPreview} p
 * @param {Object<string, (number|null)>} mapping current mapping
 * @param {string} column target column
 * @returns {string} HTML
 */
function importColumnSelectHtml(p, mapping, column) {
  const options = p.header.map((h, i) => `<option value="${i}"${mapping[column] === i ? ' selected' : ''}>${esc(h || `Spalte ${i + 1}`)}</option>`).join('');
  return `<select data-impcol="${column}"><option value="">keine Spalte</option>${options}</select>`;
}

/**
 * Content of the import dialog: column mapping and first preview.
 * @param {WkzImportPreview} p
 * @param {Object<string, (number|null)>} mapping current mapping
 * @returns {string} HTML
 */
function importBodyHtml(p, mapping) {
  const fields = Object.entries(p.labels).map(([column, label]) => `<label class="field">${esc(label)}${(p.required || []).includes(column) ? ' *' : ''}${importColumnSelectHtml(p,
    mapping, column)}</label>`).join('');
  return `<p class="muted small" data-css="margin-top:0">${p.rows} ${plural(p.rows, 'Zeile', 'Zeilen')} gefunden. Prüfe, welche Spalte wohin gehört (* = Pflicht):</p>
      <div class="form-grid">${fields}</div>
      <label class="check small"><input type="checkbox" id="imp-dup" checked> Dubletten auslassen (gleiche Einträge, die du schon hast)</label>
      <label class="check small" id="imp-spool-lines-row"${p.spool_lines ? '' : ' hidden'}>
        <input type="checkbox" id="imp-spool-lines" checked> Rollen-Zeilen aus dem Lager auslassen</label>
      <div id="imp-prev">${importPreviewHtml(p, p)}</div>`;
}

/** Is "skip duplicates" set in the open dialog? @returns {boolean} */
function importSkipDuplicates() {
  const box = /** @type {HTMLInputElement|null} */ (document.getElementById('imp-dup'));
  return !box || box.checked;
}

/** Are the cost lines for rolls of the stock left out? @returns {boolean} */
function importSkipSpoolLines() {
  const box = /** @type {HTMLInputElement|null} */ (document.getElementById('imp-spool-lines'));
  return !box || box.checked;
}

/** What the open dialog sends with every request. @param {WkzImportPreview} p @param {Object<string, (number|null)>} mapping */
const importRequest = (p, mapping) => ({ token: p.token, mapping, skip_duplicates: importSkipDuplicates(), skip_spool_lines: importSkipSpoolLines() });

/**
 * Import preview with column mapping; every change recalculates the preview (dry run).
 * @param {WkzImportPreview} p response of import/file or import/spoolman
 * @param {HTMLElement} [box] settings area that is redrawn afterwards
 * @returns {void}
 */
function importDialog(p, box) {
  const mapping = { ...p.mapping };
  const what = p.kind_label || 'Rollen';
  formOpenModal({
    title: `Import ${what}: ${p.source}`,
    body: importBodyHtml(p, mapping),
    submitLabel: `${what} anlegen`,
    /** Run the import with the chosen column mapping and report the result. */
    async onSubmit() {
      const body = importRequest(p, mapping);
      const result = /** @type {WkzImportPreview & {created: number}} */ (await api('POST', 'import/run', body));
      const notes = [result.skipped && `${result.skipped} ${plural(result.skipped, 'Zeile', 'Zeilen')} übersprungen`,
        result.duplicates && `${result.duplicates} ${plural(result.duplicates, 'Dublette', 'Dubletten')} ausgelassen`,
        result.left_out && `${result.left_out} ${plural(result.left_out, 'Rollen-Zeile', 'Rollen-Zeilen')} ausgelassen`].filter(Boolean);
      const before = new Set(state.locations.map((l) => l.id));
      await importRefresh(p.kind);
      notes.push(await importUnitPlaces(before));
      toast([`${result.created} ${importCountWord(p.kind, result.created, what)} angelegt`, ...notes.filter(Boolean)].join(' · '));
      if (box) importSettingsSection(box);
      // the window closes first, then the list of the skipped rows opens
      if (result.skipped) formNext(() => importSkippedDialog(result));
    },
  });
  importWirePreview(p, mapping, $('#modal'));
}

/**
 * Attaches column choice and "skip duplicates": every change recalculates the preview (dry run).
 * @param {WkzImportPreview} p first response
 * @param {Object<string, (number|null)>} mapping current mapping (is changed)
 * @param {HTMLElement} dialog open dialog
 * @returns {void}
 */
function importWirePreview(p, mapping, dialog) {
  /** Recalculate the preview with the current mapping. */
  const refresh = async () => {
    try {
      const preview = /** @type {WkzImportPreview} */ (await api('POST', 'import/run', { ...importRequest(p, mapping), dry: true }));
      $('#imp-prev', dialog).innerHTML = importPreviewHtml(p, preview);
      $('#imp-spool-lines-row', dialog).hidden = !preview.spool_lines;
    } catch (e) { fail(e); }
  };
  /** @type {HTMLInputElement[]} */ ($$('[data-impcol]', dialog)).forEach((select) => select.addEventListener('change', () => {
    mapping[select.dataset.impcol] = select.value === '' ? null : Number(select.value);
    refresh();
  }));
  $('#imp-dup', dialog).addEventListener('change', refresh);
  $('#imp-spool-lines', dialog).addEventListener('change', refresh);
}
