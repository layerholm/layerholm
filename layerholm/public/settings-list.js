'use strict';
/* Layerholm – shorten long lists in the settings (audit run 11, residual fixes): the group shows only the newest
   entries and a "Show all (n)" button; it opens the full list page (?l=<list>) with the whole list, sortable and
   (from SETTINGS_LIST_SEARCH_FROM entries on) searchable, with a way back to the settings group.
   Lists: scale (latest measurements), profiles (filament profiles from the slicer), backups (backups and states before restore).
   Provides: settingsListShortHtml, settingsListSelection, SETTINGS_LIST_SOURCES, renderSettingsList
   Depends on: basics.js ($, $$, esc, api); at runtime scale.js, profile.js, settings.js, settings-events.js.
   Classic script: all top-level names are global – do not rename. */
// Prefix: settingsList – global names in this file are called settingsList… or SETTINGS_LIST_… (checked by tools/global-names.mjs)

const SETTINGS_LIST_SHORT = 5; // number of entries the group shows in the settings
const SETTINGS_LIST_SEARCH_FROM = 10; // from this many entries a search field is added

/**
 * @typedef {{ title: string, group: string, load: () => Promise<any[]>, row: (r: any) => string, text: (r: any) => string,
 *   sortings: Array<[string, string, (a: any, b: any) => number]>, wire: (box: HTMLElement, redraw: () => void) => void, back?: string,
 *   searchHint?: string, empty?: string }} ElistSource (searchHint = placeholder of the search field, matching the searched fields;
 *   empty = what belongs here, shown while the list has no entry)
 */

/**
 * Compare two values for sorting: numbers as numbers, times as times, otherwise as text.
 * @param {any} a
 * @param {any} b
 * @returns {number}
 */
function settingsListCompare(a, b) {
  if (typeof a === 'number' && typeof b === 'number') return a - b;
  return String(a ?? '').localeCompare(String(b ?? ''), 'de', { numeric: true, sensitivity: 'base' });
}

/**
 * Time value (number in ms or text) as a number, so times of the same kind are comparable; unreadable = 0.
 * @param {any} z
 * @returns {number}
 */
function settingsListTime(z) {
  const t = typeof z === 'number' ? z : new Date(String(z || '').replace(' ', 'T')).getTime();
  return Number.isFinite(t) ? t : 0;
}

/**
 * "Show all (n)" button; only if there are more entries than the group shows.
 * @param {string} list Key in SETTINGS_LIST_SOURCES
 * @param {number} n Number of all entries
 * @returns {string} HTML (empty if there was nothing to shorten)
 */
function settingsListButtonHtml(list, n) {
  if (n <= SETTINGS_LIST_SHORT) return '';
  return `<div class="list-all"><a class="btn sm" href="#settings-list?l=${encodeURIComponent(list)}" data-list-all="${esc(list)}">Alle anzeigen (${n})</a></div>`;
}

/**
 * The newest entries of a list (newest first) and whether any are missing.
 * @template T
 * @param {T[]} rows all entries, newest first
 * @returns {{ visible: T[], more: boolean }}
 */
function settingsListSelection(rows) {
  return { visible: rows.slice(0, SETTINGS_LIST_SHORT), more: rows.length > SETTINGS_LIST_SHORT };
}

/**
 * Short version of a list for the group: newest entries, below them the button to the full list.
 * @param {string} list Key in SETTINGS_LIST_SOURCES
 * @param {any[]} rows all entries, newest first
 * @param {(r: any) => string} row HTML of one entry
 * @returns {string} HTML of the entries and the button (without frame)
 */
function settingsListShortHtml(list, rows, row) {
  return settingsListSelection(rows).visible.map(row).join('') + settingsListButtonHtml(list, rows.length);
}

/**
 * Filter entries by search text and sort them.
 * @param {any[]} rows
 * @param {ElistSource} q
 * @param {string} search Search text (empty = all)
 * @param {string} sortKey Key from q.sortings
 * @returns {any[]}
 */
function settingsListFilter(rows, q, search, sortKey) {
  const s = search.trim().toLowerCase();
  const hit = s ? rows.filter((r) => q.text(r).toLowerCase().includes(s)) : rows.slice();
  const sorting = q.sortings.find(([k]) => k === sortKey) || q.sortings[0];
  return hit.sort(sorting[2]);
}

/**
 * Order of two entries with the same time: the sequence number (id) decides, the higher one is newer; without numbers the order stays.
 * @param {any} a
 * @param {any} b
 * @returns {number} negative if a is older than b
 */
function settingsListNumberCompare(a, b) {
  return typeof a?.id === 'number' && typeof b?.id === 'number' ? a.id - b.id : 0;
}

/**
 * Sortings with time: "newest first" and "oldest first". The time is compared as a time, not as text; with equal times
 * (e.g. several deletions in the same second) the sequence number decides.
 * @param {(r: any) => any} time returns the time of an entry
 * @returns {Array<[string, string, (a: any, b: any) => number]>}
 */
function settingsListTimeSortings(time) {
  return [['newest', 'Neueste zuerst', (a, b) => (settingsListTime(time(b)) - settingsListTime(time(a))) || settingsListNumberCompare(b, a)],
    ['oldest', 'Älteste zuerst', (a, b) => (settingsListTime(time(a)) - settingsListTime(time(b))) || settingsListNumberCompare(a, b)]];
}

/**
 * Sorting by a number (not as text): "name (high first)" or "(low first)".
 * @param {string} key
 * @param {string} name label
 * @param {(r: any) => any} value
 * @param {boolean} [highestFirst]
 * @returns {[string, string, (a: any, b: any) => number]}
 */
function settingsListNumberSorting(key, name, value, highestFirst = true) {
  return [key, name, (a, b) => (highestFirst ? Number(value(b)) - Number(value(a)) : Number(value(a)) - Number(value(b)))];
}

/**
 * Sorting by a text field A–Z.
 * @param {string} key
 * @param {string} name label
 * @param {(r: any) => any} value
 * @returns {[string, string, (a: any, b: any) => number]}
 */
function settingsListTextSorting(key, name, value) {
  return [key, name, (a, b) => settingsListCompare(value(a), value(b))];
}

/**
 * Name of the spool of a measurement („Hersteller Material Farbe“).
 * @param {any} r
 * @returns {string}
 */
const settingsListSpoolText = (r) => [r.manufacturer, r.material, r.color].filter(Boolean).join(' ');

/** Scale measurements: row from scale.js, "accept" books and reloads. @type {ElistSource} */
const SETTINGS_LIST_SCALE = {
  title: 'Messungen der Waage', group: 'scale',
  empty: 'Hier stehen die Messungen deiner Waage.',
  /** Last measurements from the server. @returns {Promise<any[]>} */
  load: () => api('GET', 'scale/log?limit=500'),
  row: (r) => scaleLogItemHtml(r),
  searchHint: 'Rolle, Notiz, Gewicht …',
  text: (r) => `${settingsListSpoolText(r)} ${r.note || ''} ${r.uid || ''} ${r.grams}`,
  sortings: [...settingsListTimeSortings((r) => r.ts),
    ['weight', 'Gewicht (schwer zuerst)', (a, b) => Number(b.grams) - Number(a.grams)],
    settingsListTextSorting('spool', 'Rolle A–Z', settingsListSpoolText)],
  wire: (box, fresh) => $$('[data-scbook]', box).forEach((b) => b.addEventListener('click', lockedClick(async () => {
    try { await api('POST', `scale/${b.dataset.scbook}/book`); toast('Rest übernommen'); fresh(); } catch (e) { fail(e); }
  }))),
};

/** Filament profiles from the slicer: row from profile.js, delete reloads. @type {ElistSource} */
const SETTINGS_LIST_PROFILE = {
  title: 'Filamentprofile aus dem Slicer', group: 'stock',
  empty: 'Hier stehen die Filamentprofile aus deinem Slicer. Importiere sie in den Einstellungen.',
  /** All imported profiles from the server. @returns {Promise<any[]>} */
  load: () => api('GET', 'profiles'),
  row: (p) => profSettingsItemHtml(p),
  searchHint: 'Name, Hersteller, Material …',
  text: (p) => [p.name, p.vendor, p.type, p.source_label].filter(Boolean).join(' '),
  sortings: [...settingsListTimeSortings((p) => p.imported_at),
    settingsListTextSorting('name', 'Name A–Z', (p) => p.name),
    settingsListTextSorting('maker', 'Hersteller A–Z', (p) => p.vendor),
    settingsListTextSorting('material', 'Material A–Z', (p) => p.type)],
  wire: (box, fresh) => $$('[data-profdel]', box).forEach((b) => b.addEventListener('click', lockedClick(async () => {
    try { await api('DELETE', `profiles/${encodeURIComponent(b.dataset.profdel)}`); fresh(); } catch (e) { fail(e); }
  }))),
};

/**
 * Load backups and states before restore together (the states before are marked with pre: true).
 * @returns {Promise<any[]>}
 */
async function settingsListBackupsLoad() {
  const [backups, pre] = await Promise.all([api('GET', 'backups'), api('GET', 'backups/pre')]);
  return [...pre.map((/** @type {BackupFile} */ b) => ({ ...b, pre: true })), ...backups];
}

/** Backups and states before restore: row from settings.js, restore as in the group. @type {ElistSource} */
const SETTINGS_LIST_BACKUP = {
  title: 'Sicherungen', group: 'backup',
  empty: 'Noch keine Sicherung. Die erste legst du in den Einstellungen an.',
  load: settingsListBackupsLoad,
  row: (b) => settingsBackupRowHtml(b),
  searchHint: 'Dateiname, „Stand vorher“, Medienpaket …',
  text: (b) => `${b.name} ${b.pre ? 'stand vorher' : ''} ${b.media ? 'medienpaket' : ''}`,
  sortings: [...settingsListTimeSortings((b) => b.mtime),
    settingsListTextSorting('name', 'Name A–Z', (b) => b.name),
    ['size', 'Größe (groß zuerst)', (a, b) => Number(b.size) - Number(a.size)]],
  wire: (box) => settingsEvWireBackupRows(box),
};

/** All lists with their own page; the key is in the address (?l=…). @type {Record<string, ElistSource>} */
const SETTINGS_LIST_SOURCES = { scale: SETTINGS_LIST_SCALE, profile: SETTINGS_LIST_PROFILE, backup: SETTINGS_LIST_BACKUP };

/**
 * Page header: way back, count, sorting and (with many entries) search field.
 * @param {ElistSource} q
 * @param {number} n Number of all entries
 * @returns {string} HTML
 */
function settingsListHeadHtml(q, n) {
  const sorting = `<label class="field">Sortieren nach<select id="el-sort">${q.sortings
    .map(([k, name]) => `<option value="${k}">${esc(name)}</option>`).join('')}</select></label>`;
  const search = n >= SETTINGS_LIST_SEARCH_FROM ? `<label class="field">Suchen<input type="search" id="el-q" placeholder="${
    esc(q.searchHint || 'Suchtext …')}" autocomplete="off"></label>` : '';
  return `<p><a class="btn sm" id="el-back" href="${q.back || jumpTarget(q.group)}">${q.back ? '‹ Zurück' : '‹ Einstellungen'}</a></p>
    <div class="section-title"><span>${esc(q.title)}</span><span class="muted small" id="el-n">${n}</span></div>
    <div class="form-grid">${sorting}${search}</div>`;
}

/**
 * Redraw the list (after input in search or sorting) and wire up the buttons of the entries.
 * @param {ElistSource} q
 * @param {any[]} rows all entries
 * @param {() => void} fresh reloads the data and redraws
 * @returns {void}
 */
function settingsListDraw(q, rows, fresh) {
  const box = $('#el-box');
  const hit = settingsListFilter(rows, q, inputEl('#el-q')?.value || '', inputEl('#el-sort').value);
  $('#el-n').textContent = hit.length === rows.length ? String(rows.length) : `${hit.length} von ${rows.length}`;
  box.innerHTML = hit.length ? hit.map(q.row).join('') : pagesStartHtml(rows.length > 0,
    `${q.empty || 'Noch keine Einträge.'}<br><a class="btn sm" href="${q.back || jumpTarget(q.group)}">${q.back ? 'Zurück' : 'Zu den Einstellungen'}</a>`);
  $('[data-resetfilter]', box)?.addEventListener('click', () => { inputEl('#el-q').value = ''; settingsListDraw(q, rows, fresh); });
  q.wire(box, fresh);
}

/**
 * "Show all" page of a settings list (list key in the l query parameter).
 * @param {URLSearchParams|null} qs ?l=<list>
 * @returns {Promise<void>}
 */
async function renderSettingsList(qs) {
  const q = SETTINGS_LIST_SOURCES[legacyValue('settingsList', String((qs && qs.get('l')) || ''))];
  routerSetTitle(q ? q.title : 'Einstellungen');
  routerSetTopinfo('');
  if (!q || !isAdmin()) {
    view.innerHTML = '<p><a class="btn sm" href="#settings">‹ Einstellungen</a></p><div class="empty">Diese Liste gibt es nicht oder du darfst sie nicht sehen.</div>';
    return;
  }
  /** Fetch data, build the page. */
  const load = async () => {
    const rows = await q.load();
    const alt = { sort: inputEl('#el-sort')?.value, search: inputEl('#el-q')?.value };
    view.innerHTML = `${settingsListHeadHtml(q, rows.length)}<div class="card" id="el-box"></div>`;
    if (alt.sort) inputEl('#el-sort').value = alt.sort;
    if (alt.search && inputEl('#el-q')) inputEl('#el-q').value = alt.search;
    /** Redraw the list after search and sorting. */
    const draw = () => settingsListDraw(q, rows, load);
    inputEl('#el-sort').addEventListener('change', draw);
    inputEl('#el-q')?.addEventListener('input', draw);
    draw();
  };
  await load();
}

Object.assign(ROUTES, { 'settings-list': renderSettingsList });
