// Prefix: prof (filament profiles) – global names in this file start with prof… or PROF_… (tools/global-names.mjs checks this)
/* ================= Filament profiles: what differs from the comparison profile? ================= */
// Own profiles from the slicer (Bambu Studio, OrcaSlicer, PrusaSlicer/SuperSlicer, Cura) compared with the generic profile
// from Bambu Studio ("Generic PLA/PETG/… @BBL H2C" for the same nozzle) or – selectable in the dialog – with another own profile.
// "My profiles" view: per profile only the changed values, structured like Bambu Studio (tab › group).
// "Comparison" view: all profiles of one material side by side, with range – helps when creating a new profile.
/**
 * Types of the filament profile page (list, comparison, differences, overview, sorting).
 * @typedef {{ name: string, family: string, nozzle: string, changes: number|null, color?: string, source_label?: string, type?: string }} ProfItem
 *   Imported profile from GET profiles/overview (changes = number of deviations, null = older version)
 * @typedef {{ kind: string, key: string, unit?: string }} ProfValueRow Kind of value (bool|text|num), key, unit
 * @typedef {{ variant?: string, mine: string, std?: string|null }} ProfVariantValue Value per extruder variant (std null = no comparison value)
 * @typedef {ProfValueRow & { tab: string, group: string, label: string, vals: ProfVariantValue[], extra?: boolean }} ProfDiffRow
 *   Changed value from GET profiles/diff
 * @typedef {ProfValueRow & { tab: string, group: string, label: string, std: string, cells: Array<ProfVariantValue[]|null> }} ProfCompareRow
 *   Row from GET profiles/compare (one cell per profile column, null = same as generic profile)
 * @typedef {{ name: string, short: string, color?: string }} ProfCompareCol Profile column from GET profiles/compare
 * @typedef {{ family: string, cols: ProfCompareCol[], rows: ProfCompareRow[] }} ProfCompare Response of GET profiles/compare
 * @typedef {{ kind: string, name?: string|null, source_label?: string }} ProfCompared Comparison profile (kind generic = Bambu Studio, profile = own)
 * @typedef {{ name: string, base?: string, exact?: boolean, tabs: string[], rows: ProfDiffRow[], changes?: number, source_label?: string,
 *   compared?: ProfCompared }} ProfDiff
 *   Response of GET profiles/diff (rows with extra = values without comparison value, do not count as a change)
 * @typedef {{ label: string, val: string, std?: string, changed?: boolean }} ProfSheetRow Row of the "values from the profile" box
 * @typedef {{ nozzle: string, base?: string, fill: Object<string,string>, rows: ProfSheetRow[], source_label?: string }} ProfSheetNozzle
 *   Profile values of one nozzle from GET profiles/sheet
 * @typedef {{ nozzles: string[], atNozzle: ProfItem[], families: string[], countOf: function(string): number }} ProfSelection
 *   Valid filter selection of the filament profiles page
 * @typedef {{ manufacturer: string, material: string, color?: string, studio_profile?: string }} ProfSort Variety (only the fields used)
 * @typedef {{ nozzles: string[], bases: Object<string, string[]> }} ProfileCoverage Answer of the profiles/coverage (installed nozzles; profile → nozzles)
 * @typedef {object} ProfSortCtx State of the profile field in the variety datasheet
 * @property {Spool} sort  Spool of the variety (from varietyEdit/varietyWireProfile)
 * @property {HTMLInputElement} input
 * @property {ProfItem[]} items Imported profiles
 * @property {string|null} shownBase Profile whose values are currently shown
 * @property {number} timer Delay before the profile values are loaded
 * @property {function(): void} [update]
 * @property {function(): Promise<void>} [reload]
 */

const PROF_NOZZLES = ['0.2', '0.4', '0.6', '0.8'];
const PROF_DEFAULT_NOZZLE = '0.4'; // most common nozzle – preselected if it exists
// Bambu Studio / OrcaSlicer, PrusaSlicer / SuperSlicer, Cura – the server detects the format from the content
const PROF_FILE_ACCEPT = '.json,.zip,.bbsflmt,.bbscfg,.orca_filament,.ini,.xml,.fdm_material';
const PROF_BAMBU = 'Bambu Studio';
// Short guide: how to export the filament profiles from each slicer
const PROF_EXPORT_HELP = [
  ['Bambu Studio / OrcaSlicer', 'Datei › Exportieren › Preset-Paket exportieren (Filament-Presets), oder die .json aus dem Benutzerordner.'],
  ['PrusaSlicer / SuperSlicer', 'Datei › Export › Config-Bundle exportieren, oder die .ini aus dem Benutzerordner (Hilfe › Konfigurationsordner anzeigen › filament).'],
  ['Cura', 'Einstellungen › Konfigurieren › Materialien › Material wählen › Exportieren (.xml.fdm_material).'],
];
const PROF_MODES = [['list', 'Meine Profile'], ['compare', 'Vergleich']];
const PROF_MAX_DECIMALS = 4;
const PROF_SHEET_DELAY_MS = 250; // load the profile values only after a typing pause
const PROF_SUGGEST_MIN_SCORE = 3; // this many matching words before a profile is suggested
const PROF_SUGGEST_COLOR_BONUS = 2; // a colour in the profile name is a strong hint
// Manufacturer names cut off at the front in the comparison table (keeps the columns narrow)
const PROF_BRAND_PREFIX = /^(SUNLU|Filament Unger|Polymaker|Bambu Lab|eSun|Elegoo)\s+/i;
// chosen comparison profile per variety, remembered in this device's browser: { variety name (lowercase): variety name of the comparison profile }
const PROF_VS_STORE = 'profileCompare';
const PROF_GENERIC_LABEL = 'Generic-Profil (Bambu Studio)';

const profState = { nozzle: PROF_DEFAULT_NOZZLE, family: '', mode: 'list' };

/**
 * Make a value readable: on/off, "nil" = value from the process, unit
 * @param {string|number|null} v Raw value from the profile
 * @param {ProfValueRow} r Kind and unit of the value
 * @returns {string} HTML
 */
function profVal(v, r) {
  const text = String(v ?? '').trim();
  if (text === 'nil') return '<span class="muted">wie Prozess</span>';
  if (r.kind === 'bool') return profBoolText(text);
  if (r.kind === 'text') return profTextHtml(text, r.key);
  return `${profNumberHtml(text)}${profUnitHtml(text, r.unit)}`;
}
/** Switch value "1"/"0" as on/off, anything else unchanged (escaped). @param {string} text @returns {string} */
function profBoolText(text) {
  if (text === '1') return 'An';
  if (text === '0') return 'Aus';
  return esc(text);
}
/**
 * Text value; G-code as a code block, empty values as "empty".
 * @param {string} text
 * @param {string} key Profile key
 * @returns {string} HTML
 */
function profTextHtml(text, key) {
  if (/gcode/.test(key)) return `<code class="prof-code">${esc(text.replace(/\n+$/, '')) || '<i>leer</i>'}</code>`;
  return esc(text) || '<i class="muted">leer</i>';
}
/**
 * Number with as many decimal places as the profile has (at most PROF_MAX_DECIMALS)
 * @param {string} text Number as text from the profile
 * @returns {string}
 */
function profNumberHtml(text) {
  const number = Number(text);
  if (text === '' || !Number.isFinite(number)) return esc(text);
  const decimals = text.includes('.') ? Math.min(PROF_MAX_DECIMALS, text.split('.')[1].length) : 0;
  return fmtNum(number, decimals);
}
/**
 * Unit after the value (omitted for an empty value or a percentage).
 * @param {string} text
 * @param {string|undefined} unit
 * @returns {string} HTML
 */
function profUnitHtml(text, unit) {
  if (!unit || text === '' || /%$/.test(text)) return '';
  return ` <span class="muted">${esc(unit)}</span>`;
}
// Profile name without the "@printer …" suffix: profileBaseName comes from the server (/gen/rules.js from lib/profiles/profile-name.js)
/** Material name without a leading "Generic ". @param {string|null|undefined} f @returns {string} */
const profFamShort = (f) => String(f || '').replace(/^Generic /, '');
/** Nozzle size with a German decimal comma. @param {string|number} nozzle @returns {string} */
const profNozzleLabel = (nozzle) => String(nozzle).replace('.', ',');
/** "1 profile" / "n profiles". @param {number} count @returns {string} */
const profCountText = (count) => `${count} ${count === 1 ? 'Profil' : 'Profile'}`;

/**
 * Filament profiles page.
 * @param {URLSearchParams} [qs] n = nozzle, f = material, v = view (list|compare)
 * @returns {Promise<void>}
 */
async function renderProfile(qs) {
  routerSetTitle('Filamentprofile');
  routerSetTopinfo('');
  profApplyQuery(qs);
  view.innerHTML = '<div class="empty">Lade …</div>';
  let overview;
  try { overview = await api('GET', 'profiles/overview'); } catch (e) {
    view.innerHTML = `<div class="empty">${esc(e.message)}</div>`;
    return;
  }
  const items = overview.items.filter((p) => p.family);
  // changes === null: profile comes from an older version without a stored profile file
  const oldCount = overview.items.filter((p) => p.changes === null).length;
  if (!items.length) {
    view.innerHTML = profEmptyHtml(oldCount);
    profWireUpload();
    return;
  }
  const selection = profSelectFilters(items);
  view.innerHTML = profPageHtml(selection, oldCount, overview.ref);
  profWireFilters();
  profWireUpload();
  await profRenderBody($('#pr-body'), selection.atNozzle);
}
/** Takes nozzle, material and view from the address into profState. @param {URLSearchParams|undefined} qs @returns {void} */
function profApplyQuery(qs) {
  if (!qs || !qs.get) return;
  if (qs.get('n')) profState.nozzle = qs.get('n');
  if (qs.get('f')) profState.family = qs.get('f');
  if (qs.get('v')) profState.mode = qs.get('v');
}
/**
 * Button for uploading a slicer export.
 * @returns {string} HTML
 */
function profUploadButtonHtml() {
  return `<label class="btn block" data-css="cursor:pointer;margin-top:10px">${iconHtml('upload')} Export aus dem Slicer hochladen
    <input type="file" id="pr-file" accept="${PROF_FILE_ACCEPT}" multiple hidden></label>${feat('profile_mapping')
    ? '<button type="button" class="btn block" id="pr-assign" data-css="margin-top:6px">' + iconHtml('link') + ' Profile den Sorten im Lager zuordnen</button>' : ''}${
      profExportHelpHtml()}`;
}
/**
 * Collapsible short guide: export per slicer.
 * @returns {string} HTML
 */
function profExportHelpHtml() {
  return `<details class="small" data-css="margin-top:6px"><summary>So exportierst du die Filamentprofile</summary>
    ${PROF_EXPORT_HELP.map(([slicer, text]) => `<p class="muted" data-css="margin:4px 0"><b>${esc(slicer)}:</b> ${esc(text)}</p>`).join('')}</details>`;
}
/**
 * Source of a profile as a short suffix ("from PrusaSlicer"); empty for Bambu Studio.
 * @param {string|undefined} label Display name of the source
 * @returns {string} Text (not escaped)
 */
const profSourceText = (label) => (label && label !== PROF_BAMBU ? `aus ${label}` : '');
/**
 * Notice with instructions while there are no comparable profiles yet.
 * @param {number} oldCount Profiles from an older version without a profile file
 * @returns {string} HTML
 */
function profEmptyHtml(oldCount) {
  return `<div class="card card-pad"><p data-css="margin-top:0"><b>Noch keine Profile zum Vergleichen.</b></p>
      <p class="muted small">Filamentprofile aus Bambu Studio, OrcaSlicer, PrusaSlicer, SuperSlicer oder Cura: Exportiere sie und lade sie hier hoch. Die App
        zeigt dann je Profil nur, was gegenüber dem Vergleichsprofil anders ist. Vorgabe ist das Generic-Profil aus Bambu Studio
        (z. B. „Generic PLA @BBL H2C 0.4 nozzle“), du kannst auch eines deiner eigenen Profile wählen.</p>
      ${oldCount ? `<p class="small warn-txt">${oldCount} ${plural(oldCount, 'Profil stammt', 'Profile stammen')} aus einer älteren Version. Lade den Export noch einmal ` +
        `hoch.</p>` : ''}${profUploadButtonHtml()}</div>`;
}
/**
 * Check nozzle and material against the existing profiles and set them to a valid value if needed
 * @param {ProfItem[]} items Profiles with material
 * @returns {ProfSelection}
 */
function profSelectFilters(items) {
  const nozzles = PROF_NOZZLES.filter((n) => items.some((p) => p.nozzle === n));
  if (!nozzles.includes(profState.nozzle)) profState.nozzle = nozzles.includes(PROF_DEFAULT_NOZZLE) ? PROF_DEFAULT_NOZZLE : nozzles[0];
  const atNozzle = items.filter((p) => p.nozzle === profState.nozzle);
  const countOf = (family) => atNozzle.filter((p) => p.family === family).length;
  const families = [...new Set(atNozzle.map((p) => p.family))].sort((a, b) => profFamShort(a).localeCompare(profFamShort(b)));
  if (profState.family && !families.includes(profState.family)) profState.family = '';
  // The comparison needs a material: the one with the most profiles.
  // sort() deliberately reorders the material chips by count too, so the most frequent come first.
  if (profState.mode === 'compare' && !profState.family) profState.family = families.sort((a, b) => countOf(b) - countOf(a))[0];
  return { nozzles, atNozzle, families, countOf };
}
/**
 * Page skeleton: view, nozzle, material chips, space for the content.
 * @param {ProfSelection} options
 * @param {number} oldCount Profiles without a profile file
 * @param {{ created?: string }} ref Bambu Studio version of the generic profiles
 * @returns {string} HTML
 */
function profPageHtml({ nozzles, atNozzle, families, countOf }, oldCount, ref) {
  return `
    <div class="seg block-seg" data-css="margin-bottom:10px">${PROF_MODES.map(([k, l]) => `<button type="button" data-pm="${k}" class="${profState.mode === k
      ? 'on' : ''}">${l}</button>`).join('')}</div>
    <div class="row" data-css="gap:8px;align-items:center;margin-bottom:6px"><span class="small muted">Düse</span>
      <span class="seg">${nozzles.map((n) => `<button type="button" data-nozzle="${n}" class="${profState.nozzle === n ? 'on' : ''}">${profNozzleLabel(n)} mm</button>`).join(
        '')}</span></div>
    <div class="chips">${profFamilyChipsHtml(atNozzle, families, countOf)}</div>
    <div id="pr-body"><div class="empty">Lade …</div></div>
    ${oldCount ? `<p class="small warn-txt">${oldCount} ${plural(oldCount, 'älteres Profil', 'ältere Profile')} ohne Profildatei. Lade den Export noch einmal hoch.</p>` : ''}
    <p class="small muted" data-css="margin:10px 2px 0">Die Zahlen gelten im Vergleich zum Generic-Profil des Materials aus Bambu Studio für die gleiche
      Düse (Stand ${esc(ref.created || '')}). Im Profil wählst du stattdessen eines deiner eigenen Profile als Vergleich. Generic-Werte von
      OrcaSlicer, PrusaSlicer oder Cura sind nicht hinterlegt. Mehrfachwerte stehen je Extruder-Variante: <b>Standard</b> = normale Düse,
      <b>High Flow</b> = HF-Düse. Werte, die es im Vergleichsprofil nicht gibt, stehen ohne Vergleichswert da und zählen nicht als Änderung.</p>
    ${profUploadButtonHtml()}`;
}
/**
 * Material chips with the number of profiles.
 * @param {ProfItem[]} atNozzle
 * @param {string[]} families
 * @param {function(string): number} countOf
 * @returns {string} HTML
 */
function profFamilyChipsHtml(atNozzle, families, countOf) {
  // "All" exists only in the list – the comparison always shows exactly one material
  const allChip = profState.mode === 'list' ? `<button type="button" class="chip${!profState.family ? ' on' : ''}" data-pf="">Alle<small>${atNozzle.length}</small></button>` : '';
  return allChip + families.map((f) => `<button type="button" class="chip${profState.family === f ? ' on' : ''}" data-pf="${esc(f)}">${esc(profFamShort(f))}<small>${countOf(
    f)}</small></button>`).join('');
}
/** Switch view, nozzle and material (redraws the page). @returns {void} */
function profWireFilters() {
  $$('[data-pm]').forEach((b) => b.addEventListener('click', () => {
    profState.mode = b.dataset.pm;
    renderProfile();
  }));
  $$('[data-nozzle]').forEach((b) => b.addEventListener('click', () => {
    profState.nozzle = b.dataset.nozzle;
    renderProfile();
  }));
  $$('[data-pf]').forEach((b) => b.addEventListener('click', () => {
    profState.family = profState.mode === 'list' && profState.family === b.dataset.pf ? '' : b.dataset.pf;
    renderProfile();
  }));
}
/** Draws the list or the comparison depending on the view. @param {HTMLElement} body @param {ProfItem[]} atNozzle @returns {Promise<void>} */
async function profRenderBody(body, atNozzle) {
  if (profState.mode === 'list') {
    profRenderList(body, atNozzle);
    return;
  }
  try { profCompareHtml(body, await api('GET', `profiles/compare?family=${encodeURIComponent(profState.family)}&nozzle=${profState.nozzle}`)); }
  catch (e) { body.innerHTML = `<div class="empty">${esc(e.message)}</div>`; }
}
/** "My profiles" list, grouped by material. @param {HTMLElement} body @param {ProfItem[]} atNozzle @returns {void} */
function profRenderList(body, atNozzle) {
  const list = atNozzle.filter((p) => !profState.family || p.family === profState.family);
  const byFamily = {};
  for (const p of list) (byFamily[p.family] ||= []).push(p);
  body.innerHTML = Object.entries(byFamily).map(([family, profiles]) => profFamilyGroupHtml(family, profiles)).join('');
  $$('[data-pdiff]', body).forEach((b) => b.addEventListener('click', () => profDiffDialog(b.dataset.pdiff)));
}
/**
 * One material with its profiles.
 * @param {string} family
 * @param {ProfItem[]} profiles
 * @returns {string} HTML
 */
function profFamilyGroupHtml(family, profiles) {
  return `<div class="section-title"><span>${esc(profFamShort(family))}</span><span class="muted small">Vergleich: ${esc(family)} (Bambu Studio) · Düse ${profNozzleLabel(
    profState.nozzle)}</span></div>
      <div class="card">${profiles.map(profListItemHtml).join('')}</div>`;
}
/**
 * One profile in the list with its number of changes.
 * @param {ProfItem} p
 * @returns {string} HTML
 */
function profListItemHtml(p) {
  const changesText = [p.changes ? `${p.changes} ${p.changes === 1 ? 'Änderung' : 'Änderungen'} zum Generic-Profil` : 'wie Generic-Profil',
    profSourceText(p.source_label)].filter(Boolean).map(esc).join(' · ');
  return `<button type="button" class="item pick" data-pdiff="${esc(p.name)}">${p.color ? dot('', 'sm', p.color) : ''}
        <span class="grow"><b>${esc(profileBaseName(p.name))}</b><div class="line2">${changesText}</div></span><span class="muted">›</span></button>`;
}
/** Upload of exports on the filament profiles page. @returns {void} */
function profWireUpload() {
  const input = $('#pr-file');
  if (!input) return;
  input.addEventListener('change', async (ev) => {
    const results = await profImportFiles(/** @type {HTMLInputElement} */ (ev.target).files);
    /** @type {HTMLInputElement} */ (ev.target).value = '';
    const imported = results.reduce((sum, r) => sum + r.imported, 0);
    if (imported) { toast(`${profCountText(imported)} übernommen`); renderProfile(); await profToImport(); }
  });
  $('#pr-assign')?.addEventListener('click', () => profAssign(false).catch(fail));
}
/**
 * Uploads slicer exports one after another. Faulty files are listed at the end,
 * the others are still accepted.
 * @param {FileList} files
 * @returns {Promise<Array<{imported:number, names:string[]}>>} Responses of the successful uploads
 */
async function profImportFiles(files) {
  const results = [], rejected = [];
  for (const file of files) {
    try { results.push(await profImportFile(file)); } catch (e) { rejected.push(`${file.name}: ${e.message}`); }
  }
  formShowRejected(rejected);
  return results;
}
/**
 * Uploads one export file (file name in the header line, for single PrusaSlicer .ini files); throws on server error.
 * @param {File} file
 * @returns {Promise<{imported: number, names: string[]}>}
 */
async function profImportFile(file) {
  const headers = { 'Content-Type': 'application/octet-stream', 'X-File-Name': encodeURIComponent(file.name || '') };
  const res = await fetch('/api/profiles/import', { method: 'POST', body: file, headers });
  const json = await res.json();
  if (!res.ok) throw new Error(json.error || `HTTP ${res.status}`);
  return json;
}

// ---------- Profile in the variety datasheet (stock › variety › datasheet, or spool › datasheet & profile) ----------
/**
 * Profile field in the variety datasheet (stock › variety › datasheet, or spool › datasheet & profile).
 * @param {ProfSort} so
 * @returns {string} HTML
 */
function profSortHtml(so) {
  return `<div class="field full">Profil im Slicer
      <input name="studio_profile" id="ps-name" list="ps-list" value="${esc(so.studio_profile || '')}" placeholder="z. B. SUNLU PETG Grün" autocomplete="off">
      <datalist id="ps-list"></datalist>
      <span class="small muted" id="ps-info"></span>
      <span class="btn-row" data-css="flex-wrap:wrap;margin-top:6px">
        <label class="btn sm" data-css="cursor:pointer">${iconHtml('upload')} Profil-Datei einspielen<input type="file" id="ps-file" accept="${
          PROF_FILE_ACCEPT}" multiple hidden></label>
        <button type="button" class="btn sm" id="ps-diff" data-leave hidden>${iconHtml('sliders')} Änderungen zum Vergleichsprofil</button>
        <button type="button" class="btn sm" id="ps-sugg" hidden></button>
      </span>
      <div id="ps-sheet"></div></div>`;
}
// Print values from the imported profile directly in the datasheet; empty fields show them as a suggestion
const PROF_PS_FILL = { nozzle_temp: 'Düsentemperatur', bed_temp: 'Bett', plate: 'Druckplatte', flow_ratio: 'Flow-Ratio', k_value: 'K-Wert' };
let profPsNozzle = PROF_DEFAULT_NOZZLE;
/** Form field by name, if the form exists. @param {HTMLFormElement|null} form @param {string} key @returns {HTMLInputElement|undefined} */
const profFormField = (form, key) => form && form.elements[key];

/**
 * Shows the values of profile `base` in the datasheet and suggests them for empty fields.
 * @param {string} base Profile name without the suffix from "@" (empty = show nothing)
 * @returns {Promise<void>}
 */
async function profLoadSheet(base) {
  const box = $('#ps-sheet');
  if (!box) return;
  const form = box.closest('form');
  profResetPlaceholders(form);
  if (!base) { box.innerHTML = ''; return; }
  let sheet;
  // Without profile values the datasheet simply stays without suggestions – no error for the user
  try { sheet = await api('GET', `profiles/sheet?base=${encodeURIComponent(base)}`); } catch { box.innerHTML = ''; return; }
  if ($('#ps-name') && profileBaseName(inputValue('#ps-name').trim()).toLowerCase() !== base.toLowerCase()) return; // name has changed in the meantime
  const nozzles = sheet.nozzles;
  if (!nozzles.length) { box.innerHTML = ''; return; }
  const current = nozzles.find((x) => x.nozzle === profPsNozzle) || nozzles.find((x) => x.nozzle === PROF_DEFAULT_NOZZLE) || nozzles[0];
  const emptyKeys = Object.keys(PROF_PS_FILL).filter((k) => profFormField(form, k) && !form.elements[k].value.trim() && current.fill[k]);
  profShowPlaceholders(form, current);
  box.innerHTML = profSheetHtml(nozzles, current, emptyKeys);
  $$('[data-psn]', box).forEach((b) => b.addEventListener('click', () => { profPsNozzle = b.dataset.psn; profLoadSheet(base); }));
  $('#ps-fill', box)?.addEventListener('click', () => {
    for (const k of emptyKeys) form.elements[k].value = current.fill[k];
    toast('Übernommen. Speichern nicht vergessen');
    profLoadSheet(base);
  });
}
/** Remove suggestions from a previous profile (original placeholder is in data-ph0) @param {HTMLFormElement|null} form @returns {void} */
function profResetPlaceholders(form) {
  for (const k of Object.keys(PROF_PS_FILL)) {
    const el = profFormField(form, k);
    if (el && el.dataset.ph0 != null) el.placeholder = el.dataset.ph0;
  }
}
/**
 * Write profile values as placeholders into the datasheet fields (old placeholder → data-ph0).
 * @param {HTMLFormElement|null} form
 * @param {ProfSheetNozzle} current
 * @returns {void}
 */
function profShowPlaceholders(form, current) {
  for (const k of Object.keys(PROF_PS_FILL)) {
    const el = profFormField(form, k);
    if (!el || !current.fill[k]) continue;
    if (el.dataset.ph0 == null) el.dataset.ph0 = el.placeholder;
    el.placeholder = `Profil: ${current.fill[k]}`;
  }
}
/**
 * Box "values from the profile" with nozzle switch and apply button.
 * @param {ProfSheetNozzle[]} nozzles
 * @param {ProfSheetNozzle} current Nozzle shown
 * @param {string[]} emptyKeys Empty fields that can be applied
 * @returns {string} HTML
 */
function profSheetHtml(nozzles, current, emptyKeys) {
  const nozzleSwitch = nozzles.length > 1
    ? `<span class="seg">${nozzles.map((x) => `<button type="button" data-psn="${x.nozzle}" class="${x === current ? 'on' : ''}">${profNozzleLabel(x.nozzle)}</button>`).join(
      '')}</span>`
    : `<span class="small muted">Düse ${profNozzleLabel(current.nozzle)} mm</span>`;
  return `<div class="card ps-sheet">
    <div class="row" data-css="gap:8px;align-items:center;justify-content:space-between;flex-wrap:wrap"><b class="small">Werte aus dem Profil</b>
      ${nozzleSwitch}</div>
    ${current.rows.map(profSheetRowHtml).join('')}
    <div class="small muted" data-css="margin-top:4px">${profSheetNoteHtml(current)}</div>
    ${emptyKeys.length ? `<button type="button" class="btn sm block" id="ps-fill" data-css="margin-top:6px">↧ Leere Felder übernehmen (${emptyKeys.map((k) => PROF_PS_FILL[k]).join(
      ', ')})</button>` : ''}
  </div>`;
}
/**
 * Note below the profile values: comparison with the generic profile from Bambu Studio or just the values from the other slicer.
 * @param {ProfSheetNozzle} current
 * @returns {string} HTML
 */
function profSheetNoteHtml(current) {
  if (!current.base && current.source_label && current.source_label !== PROF_BAMBU) return `Werte aus ${esc(current.source_label)}.`;
  return `Fett = von dir geändert, durchgestrichen = ${PROF_GENERIC_LABEL}${current.base ? `: ${esc(profileBaseName(current.base))}` : ''}.`;
}
/**
 * One row in the box; changed values in bold with the struck-through value from the generic profile.
 * @param {ProfSheetRow} r
 * @returns {string} HTML
 */
function profSheetRowHtml(r) {
  const value = r.changed ? `<b>${esc(r.val)}</b>${r.std ? ` <s class="muted small" title="${PROF_GENERIC_LABEL}">${esc(r.std)}</s>` : ''}` : esc(r.val);
  return `<div class="ps-row"><span class="muted">${esc(r.label)}</span><span>${value}</span></div>`;
}

/**
 * Wires up the profile field in the datasheet: list of imported profiles, import, suggestion, diff dialog.
 * @param {Spool} s Spool of the variety (manufacturer, material, color …)
 * @param {() => Promise<boolean|void>} save Saves the datasheet before the diff dialog replaces it
 * @returns {Promise<void>}
 */
async function profWireSort(s, save) {
  const input = inputEl('#ps-name');
  if (!input) return;
  /** @type {ProfSortCtx} */
  const ctx = { sort: s, input, items: [], shownBase: null, timer: 0 };
  ctx.update = () => profSortUpdate(ctx);
  ctx.reload = () => profSortLoadItems(ctx);
  input.addEventListener('input', ctx.update);
  $('#ps-file').addEventListener('change', (ev) => profSortImport(ev, ctx));
  $('#ps-diff').addEventListener('click', lockedClick(() => profSortShowDiff(ctx, save)));
  ctx.reload();
}
/** Names of the imported profiles without the suffix from "@", without duplicates. @param {ProfItem[]} items @returns {string[]} */
const profSortBases = (items) => [...new Set(items.filter((p) => p.family).map((p) => profileBaseName(p.name)))];
/** Loads the imported profiles and fills the suggestion list. @param {ProfSortCtx} ctx @returns {Promise<void>} */
async function profSortLoadItems(ctx) {
  // Without a profile list the field keeps working as a free text field
  try { ctx.items = (await api('GET', 'profiles/overview')).items; } catch { ctx.items = []; }
  $('#ps-list').innerHTML = profSortBases(ctx.items).map((n) => `<option value="${esc(n)}">`).join('');
  ctx.update();
}
/** Reacts to input in the profile field: info, diff button, profile values (delayed), suggestion. @param {ProfSortCtx} ctx @returns {void} */
function profSortUpdate(ctx) {
  const base = profileBaseName(ctx.input.value.trim());
  const siblings = ctx.items.filter((p) => profileBaseName(p.name).toLowerCase() === base.toLowerCase());
  const hasProfile = siblings.some((p) => p.family);
  $('#ps-diff').hidden = !hasProfile;
  $('#ps-info').textContent = profSortInfoText(base, siblings);
  const sheetBase = hasProfile ? profileBaseName(siblings[0].name) : '';
  if (sheetBase !== ctx.shownBase) {
    ctx.shownBase = sheetBase;
    clearTimeout(ctx.timer);
    ctx.timer = setTimeout(() => profLoadSheet(sheetBase), PROF_SHEET_DELAY_MS);
  }
  profSortShowSuggestion(ctx, base);
}
/**
 * Short info below the profile field: imported (which nozzles) or not.
 * @param {string} base
 * @param {ProfItem[]} siblings Profiles of the same name
 * @returns {string}
 */
function profSortInfoText(base, siblings) {
  if (!base) return '';
  if (!siblings.length) return 'noch nicht eingespielt. Lade den Export aus dem Slicer hier hoch';
  return `✓ eingespielt · Düse ${siblings.map((p) => p.nozzle).filter(Boolean).sort().map(profNozzleLabel).join(' / ')}`;
}
/**
 * Suggestion from the own profiles if none has been entered yet
 * @param {ProfSortCtx} ctx
 * @param {string} base Entered profile name
 * @returns {void}
 */
function profSortShowSuggestion(ctx, base) {
  const button = $('#ps-sugg');
  button.hidden = true;
  if (base) return;
  const best = profSortBestMatch(ctx.sort, profSortBases(ctx.items));
  if (!best || best.score < PROF_SUGGEST_MIN_SCORE) return;
  button.hidden = false;
  button.textContent = `Vorschlag: ${best.name}`;
  /** Accept the suggested profile name. @returns {void} */
  button.onclick = () => {
    ctx.input.value = best.name;
    ctx.update();
  };
}
/**
 * Scoring: one point per word from manufacturer/material/color that appears in the profile name; color gives a bonus
 * @param {ProfSort} sort
 * @param {string[]} bases
 * @returns {{ name: string, score: number }|undefined}
 */
function profSortBestMatch(sort, bases) {
  const words = `${sort.manufacturer} ${sort.material} ${sort.color || ''}`.toLowerCase().split(/[\s/+-]+/).filter((w) => w.length > 1);
  const color = sort.color ? String(sort.color).toLowerCase() : '';
  /** How well does a profile name match the variety (words and color)? */
  const scoreOf = (name) => {
    const lower = name.toLowerCase();
    return words.filter((w) => lower.includes(w)).length + (color && lower.includes(color) ? PROF_SUGGEST_COLOR_BONUS : 0);
  };
  return bases.map((name) => ({ name, score: scoreOf(name) })).sort((x, y) => y.score - x.score)[0];
}
/** Import profile files from the datasheet and enter the first profile. @param {Event} ev @param {ProfSortCtx} ctx @returns {Promise<void>} */
async function profSortImport(ev, ctx) {
  const results = await profImportFiles(/** @type {HTMLInputElement} */ (ev.target).files);
  /** @type {HTMLInputElement} */ (ev.target).value = '';
  const names = results.flatMap((r) => r.names);
  if (!names.length) return;
  const bases = [...new Set(names.map(profileBaseName))];
  ctx.input.value = bases[0];
  toast(`${profCountText(names.length)} eingespielt${bases.length > 1 ? ` (${bases.length} Filamente, erstes eingetragen)` : ''}. Speichern nicht vergessen`);
  await ctx.reload();
  await profCoverLoad();
}
/**
 * Saves the datasheet and opens the diff dialog (then back to the variety).
 * @param {ProfSortCtx} ctx
 * @param {function(): Promise<boolean|void>} save false = stay
 * @returns {Promise<void>}
 */
async function profSortShowDiff(ctx, save) {
  const base = profileBaseName(ctx.input.value.trim()).toLowerCase();
  const siblings = ctx.items.filter((p) => p.family && profileBaseName(p.name).toLowerCase() === base).sort((x, y) => String(x.nozzle).localeCompare(String(y.nozzle)));
  if (!siblings.length) return;
  try { if (await save() === false) return; } catch (e) {
    fail(e);
    return;
  }
  const start = siblings.find((p) => p.nozzle === PROF_DEFAULT_NOZZLE) || siblings[0];
  profDiffDialog(start.name, siblings.map((p) => ({ name: p.name, nozzle: p.nozzle })), () => varietyEdit(ctx.sort));
}

/**
 * Remembered comparison profile of a variety (variety name; empty = generic profile).
 * @param {string} name Profile name
 * @returns {string}
 */
const profVsGet = (name) => String((store.get(PROF_VS_STORE, {}) || {})[profileBaseName(name).toLowerCase()] || '');
/**
 * Remember the comparison profile of a variety (empty = generic profile again).
 * @param {string} name Profile name
 * @param {string} vsBase Variety name of the comparison profile
 * @returns {void}
 */
function profVsSet(name, vsBase) {
  const all = store.get(PROF_VS_STORE, {}) || {};
  if (vsBase) all[profileBaseName(name).toLowerCase()] = vsBase; else delete all[profileBaseName(name).toLowerCase()];
  store.set(PROF_VS_STORE, all);
}
/**
 * Profile of a variety for the comparison: same nozzle, otherwise 0.4 mm, otherwise the first.
 * @param {ProfItem[]} items Imported profiles
 * @param {string} vsBase Variety name of the comparison profile
 * @param {string|undefined} nozzle Nozzle of the own profile
 * @returns {string|null} full profile name, null = not (or no longer) there
 */
function profVsResolve(items, vsBase, nozzle) {
  const list = items.filter((p) => profileBaseName(p.name).toLowerCase() === vsBase.toLowerCase());
  const hit = list.find((p) => p.nozzle === nozzle) || list.find((p) => p.nozzle === PROF_DEFAULT_NOZZLE) || list[0];
  return hit ? hit.name : null;
}
/**
 * "Compare with" selection: generic profile, then own profiles – same material first.
 * @param {ProfItem[]} items Imported profiles
 * @param {string} name Own profile
 * @param {string} chosen Chosen variety name (empty = generic profile)
 * @returns {string} HTML
 */
function profVsSelectHtml(items, name, chosen) {
  const self = items.find((p) => p.name === name);
  const ownBase = profileBaseName(name).toLowerCase();
  const sameMaterial = (p) => !!self && ((!!p.family && p.family === self.family) || (!!p.type && p.type === self.type));
  // changes null = without a stored profile file, not suitable for comparison
  const others = [...new Map(items.filter((p) => p.changes !== null && profileBaseName(p.name).toLowerCase() !== ownBase).map((p) => [profileBaseName(p.name), p])).values()];
  /** One option per variety (source behind it if not Bambu Studio). @type {(p: ProfItem) => string} */
  const option = (p) => `<option value="${esc(profileBaseName(p.name))}"${profileBaseName(p.name) === chosen ? ' selected' : ''}>${esc([profileBaseName(p.name),
    profSourceText(p.source_label)].filter(Boolean).join(' · '))}</option>`;
  /** Group in the selection, empty without entries. @type {(label: string, list: ProfItem[]) => string} */
  const group = (label, list) => (list.length ? `<optgroup label="${esc(label)}">${list.map(option).join('')}</optgroup>` : '');
  return `<label class="field full" data-css="margin:0 0 8px">Vergleichen mit<select id="prof-vs"><option value="">${PROF_GENERIC_LABEL}</option>
    ${group('Eigene Profile · gleiches Material', others.filter(sameMaterial))}${group('Eigene Profile · anderes Material', others.filter((p) => !sameMaterial(p)))}
    </select></label>`;
}
/**
 * Load differences – against the variety's remembered comparison profile if it still exists, otherwise against the generic profile.
 * @param {string} name Profile name
 * @returns {Promise<{ diff: ProfDiff, items: ProfItem[], chosen: string }>}
 */
async function profDiffLoad(name) {
  // without a profile list there is only the comparison with the generic profile
  const items = await api('GET', 'profiles/overview').then((o) => o.items).catch(() => []);
  const self = items.find((p) => p.name === name);
  const remembered = profVsGet(name);
  const vsName = remembered ? profVsResolve(items, remembered, self?.nozzle) : null;
  const diff = await api('GET', `profiles/diff?name=${encodeURIComponent(name)}${vsName ? `&vs=${encodeURIComponent(vsName)}` : ''}`);
  return { diff, items, chosen: vsName ? remembered : '' };
}
/**
 * One profile: changes structured by the Bambu Studio tabs (also for profiles from other slicers).
 * @param {string} name Profile name
 * @param {Array<{name:string, nozzle:string}>|null} [siblings] Same variety for other nozzles (switch at the top)
 * @param {Function|null} [back] Go back there on close
 * @returns {Promise<void>}
 */
async function profDiffDialog(name, siblings = null, back = null) {
  let loaded;
  try { loaded = await profDiffLoad(name); } catch (e) { fail(e); return; }
  const { diff } = loaded;
  const tabs = diff.tabs.filter((t) => diff.rows.some((r) => r.tab === t));
  let activeTab = tabs[0];
  if (formModal.open) formModal.close(); // from the datasheet or on nozzle change: replace the open dialog
  /** Draw the chosen tab of the differences. */
  const drawTab = () => {
    $('#prof-tabbody').innerHTML = profDiffTabHtml(diff.rows.filter((r) => r.tab === activeTab));
    $$('#prof-tabs button').forEach((b) => b.classList.toggle('on', b.dataset.pt === activeTab));
  };
  formOpenModal({
    title: profileBaseName(diff.name),
    body: profVsSelectHtml(loaded.items, name, loaded.chosen) + profDiffBodyHtml(diff, name, siblings, tabs),
    submitLabel: back ? 'Zurück zum Steckbrief' : 'Fertig', cancelLabel: 'Schließen', onSubmit() { if (back) setTimeout(back, 0); },
  });
  $$('#prof-noz [data-pnz]').forEach((b) => b.addEventListener('click', () => profDiffDialog(b.dataset.pnz, siblings, back)));
  $('#prof-vs').addEventListener('change', (ev) => { profVsSet(name, /** @type {HTMLSelectElement} */ (ev.target).value); profDiffDialog(name, siblings, back); });
  $$('#prof-tabs button').forEach((b) => b.addEventListener('click', () => {
    activeTab = b.dataset.pt;
    drawTab();
  }));
  if (tabs.length) drawTab();
}
/**
 * Content of the diff dialog: nozzle switch, comparison base, tab bar.
 * @param {ProfDiff} diff
 * @param {string} name
 * @param {Array<{name: string, nozzle: string}>|null} siblings
 * @param {string[]} tabs Tabs with changes
 * @returns {string} HTML
 */
function profDiffBodyHtml(diff, name, siblings, tabs) {
  const nozzleSwitch = siblings && siblings.length > 1
    ? `<div class="row" data-css="gap:8px;align-items:center;margin-bottom:8px"><span class="small muted">Düse</span><span class="seg" id="prof-noz">${siblings.map((x) =>
      `<button type="button" data-pnz="${esc(x.name)}" class="${x.name === name ? 'on' : ''}">${profNozzleLabel(x.nozzle)} mm</button>`).join('')}</span></div>`
    : '';
  const baseText = profComparedText(diff);
  const changeCount = diff.changes ?? diff.rows.length;
  const extraCount = diff.rows.length - changeCount;
  const sourceText = profSourceText(diff.source_label);
  const tabBar = tabs.length
    ? `<div class="seg block-seg prof-tabs" id="prof-tabs" data-css="margin-bottom:8px">${tabs.map((t) => `<button type="button" data-pt="${esc(t)}">${esc(
      t)}<i class="seg-badge" data-css="background:var(--accent);color:var(--accent-text)">${diff.rows.filter((r) => r.tab === t).length}</i></button>`).join('')}</div>`
    : '';
  return `${nozzleSwitch}
      <p class="muted small" data-css="margin-top:0">${sourceText ? `Profil ${esc(sourceText)}. ` : ''}${baseText}
      ${changeCount ? `${changeCount} ${changeCount === 1 ? 'Wert' : 'Werte'} geändert.` : 'Keine Änderungen.'}
      ${extraCount ? `Dazu ${extraCount} ${extraCount === 1 ? 'Wert' : 'Werte'} ohne Vergleichswert.` : ''}</p>${profGenericHint(diff)}
      ${tabBar}
      <div id="prof-tabbody"></div>`;
}
/**
 * What is compared against: generic profile from Bambu Studio (with name) or own profile.
 * @param {ProfDiff} diff
 * @returns {string} HTML
 */
function profComparedText(diff) {
  if (diff.compared && legacyValue('compareKind', diff.compared.kind) === 'profile') {
    const source = profSourceText(diff.compared.source_label);
    return `Verglichen mit deinem Profil <b>${esc(diff.compared.name || diff.base || '')}</b>${source ? ` (${esc(source)})` : ''}.`;
  }
  if (!diff.base) return 'Für dieses Material gibt es kein Generic-Profil aus Bambu Studio. Wähle zum Vergleich ein eigenes Profil.';
  const nearest = diff.exact === false ? ' (kein Generic-Profil für diese Düse, nächste Düsengröße)' : '';
  return `Verglichen mit <b>${esc(diff.base)}</b> aus Bambu Studio${nearest}.`;
}
/**
 * Note for profiles from other slicers while comparing with the generic profile from Bambu Studio.
 * @param {ProfDiff} diff
 * @returns {string} HTML
 */
function profGenericHint(diff) {
  if ((diff.compared && legacyValue('compareKind', diff.compared.kind) === 'profile') || !diff.source_label || diff.source_label === PROF_BAMBU) return '';
  return `<p class="small warn-txt" data-css="margin-top:0">Generic-Werte von ${esc(diff.source_label)} sind nicht hinterlegt. Wähle zum Vergleich ein eigenes
    Profil.</p>`;
}
/**
 * Changes of one tab, grouped like in Bambu Studio.
 * @param {ProfDiffRow[]} rows
 * @returns {string} HTML
 */
function profDiffTabHtml(rows) {
  const groups = [...new Set(rows.map((r) => r.group))];
  return groups.map((g) => `<div class="section-title"><span>${esc(g)}</span></div><div class="card">${rows.filter((r) => r.group === g).map(profDiffRowHtml).join(
    '')}</div>`).join('')
    || '<div class="empty small">Keine Änderungen in diesem Reiter.</div>';
}
/**
 * One changed value per variant with comparison value (or "without comparison value").
 * @param {ProfDiffRow} r
 * @returns {string} HTML
 */
function profDiffRowHtml(r) {
  return `
      <div class="item prof-row"><span class="grow"><b>${esc(r.label)}</b>${r.vals.map((v) => `
        <div class="prof-val">${v.variant ? `<span class="pill">${esc(v.variant)}</span> ` : ''}<b class="prof-mine">${profVal(v.mine,
          r)}</b> <span class="muted small">${v.std == null ? 'ohne Vergleichswert' : `Vergleich: ${profVal(v.std, r)}`}</span></div>`).join('')}</span></div>`;
}

/**
 * All profiles of one material side by side – only values that deviate from the generic profile somewhere
 * @param {HTMLElement} box
 * @param {ProfCompare} c
 * @returns {void}
 */
function profCompareHtml(box, c) {
  if (!c.cols.length) { box.innerHTML = '<div class="empty">Keine Profile für dieses Material und diese Düse.</div>'; return; }
  const tabsOrder = [...new Set(c.rows.map((r) => r.tab))];
  const tabRowsHtml = (t) => `<tr class="prof-tabrow"><td colspan="${3 + c.cols.length}">${esc(t)}</td></tr>${c.rows.filter((r) => r.tab === t).map(profCompareRowHtml).join('')}`;
  box.innerHTML = `<p class="small muted" data-css="margin:6px 2px">Verglichen mit dem Generic-Profil aus Bambu Studio;
    nur Werte, die mindestens ein Profil geändert hat. <b>Fett</b> = geändert, · = wie Generic. Die
    Spalte <b>Spanne</b> zeigt den Bereich deiner Profile, ein guter Startpunkt für ein neues ${esc(profFamShort(c.family))}.</p>
    <div class="card prof-cmp-wrap"><table class="tbl prof-cmp"><thead><tr><th>Einstellung</th><th>Generic</th><th>Spanne</th>${c.cols.map((p) => profCompareHeadHtml(p,
      c.family)).join('')}</tr></thead>
    <tbody>${tabsOrder.map(tabRowsHtml).join('')}</tbody></table></div>`;
}
/** per cell the value of the standard variant (normal nozzle), otherwise the first @param {ProfVariantValue[]|null} vals @returns {ProfVariantValue|null} */
const profPickValue = (vals) => (vals ? (vals.find((v) => !v.variant || v.variant === 'Standard') || vals[0]) : null);
/** Escape special characters for new RegExp(). @param {string} text @returns {string} */
const profEscapeRegExp = (text) => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
/**
 * Column header without manufacturer and without material names, so the table stays narrow
 * @param {ProfCompareCol} p
 * @param {string} family Material
 * @returns {string} HTML
 */
function profCompareHeadHtml(p, family) {
  const materialPrefix = new RegExp(`^${profEscapeRegExp(profFamShort(family))}\\s*`, 'i');
  const label = p.short.replace(PROF_BRAND_PREFIX, '').replace(materialPrefix, '') || p.short;
  return `<th title="${esc(p.name)}">${p.color ? dot('', 'sm', p.color) : ''}${esc(label)}</th>`;
}
/**
 * One table row: setting, generic value, range, values per profile.
 * @param {ProfCompareRow} r
 * @returns {string} HTML
 */
function profCompareRowHtml(r) {
  return `<tr>
      <td><span class="small muted">${esc(r.group)}</span><br>${esc(r.label)}</td><td class="muted">${profVal(r.std, r)}</td><td>${profCompareSpan(r)}</td>
      ${r.cells.map((v) => profCompareCellHtml(v, r)).join('')}</tr>`;
}
/**
 * Range of the number values across all profiles (unchanged cells count with the generic value)
 * @param {ProfCompareRow} r
 * @returns {string} HTML
 */
function profCompareSpan(r) {
  const nums = r.cells.map((v) => (profPickValue(v) ? profPickValue(v).mine : r.std)).map(Number).filter(Number.isFinite);
  if (r.kind !== 'num' || !nums.length) return '';
  const lo = Math.min(...nums), hi = Math.max(...nums);
  return lo === hi ? profVal(String(lo), r) : `${profVal(String(lo), r)} – ${profVal(String(hi), r)}`;
}
/**
 * Cell of a profile; further variants small below.
 * @param {ProfVariantValue[]|null} vals
 * @param {ProfCompareRow} r
 * @returns {string} HTML
 */
function profCompareCellHtml(vals, r) {
  const main = profPickValue(vals);
  if (!main) return '<td><span class="muted">·</span></td>';
  const variants = vals.length > 1 ? `<div class="small muted">${vals.filter((x) => x !== main).map((x) => `${esc(x.variant)}: ${profVal(x.mine, r)}`).join('<br>')}</div>` : '';
  return `<td><b>${profVal(main.mine, r)}</b>${variants}</td>`;
}

/**
 * Imported filament profile from GET profiles.
 * @typedef {{ name: string, vendor?: string, type?: string, nozzle?: number|null, bed?: number|null, flow?: number|null, cost?: number|null, color?: string,
 *   source_label?: string }} FeatProfile
 *   Imported filament profile from GET profiles (source_label = slicer it comes from)
 */

/* ================= Own filament profiles from the slicer ================= */
/**
 * Section for uploading own filament profiles from the slicer.
 * @returns {string} HTML
 */
function profSettingsHtml() {
  return (`<div class="section-title"><span>Filamentprofile aus dem Slicer</span><span id="prof-n"></span></div>
    <div class="card card-pad"><p class="muted small" data-css="margin-top:0">Deine selbst angelegten Filamentprofile aus Bambu Studio, OrcaSlicer,
      PrusaSlicer, SuperSlicer oder Cura: Exportiere sie und lade die Datei hier hoch. Die App erkennt den Slicer selbst. Danach findest du sie beim
      Anlegen einer Rolle in der Suche „aus der Datenbank“, mit Temperaturen und Flussrate.</p>
      ${profExportHelpHtml()}
      <label class="btn block" data-css="cursor:pointer;margin-top:8px">${iconHtml('upload')} Profil-Datei wählen<input type="file" id="prof-file"
        accept="${PROF_FILE_ACCEPT}" multiple hidden></label>
      <a class="btn block" href="#profile" data-css="margin-top:8px">${iconHtml('sliders')} Änderungen zum Vergleichsprofil ansehen</a>
      <div id="prof-list" class="small" data-css="margin-top:8px"></div></div>`);
}
/**
 * One row per profile with values and delete button.
 * @param {FeatProfile} p
 * @returns {string} HTML
 */
function profSettingsItemHtml(p) {
  const details = [p.vendor, p.type, profSourceText(p.source_label), p.nozzle != null ? `Düse ${fmtNum(p.nozzle, 0)} °C` : '', p.bed != null ? `Bett ${fmtNum(p.bed, 0)} °C` : '',
    p.flow != null ? `Fluss ${fmtNum(p.flow, 3)}` : '', p.cost != null ? fmtEur(p.cost) + '/kg' : ''].filter(Boolean).join(' · ');
  return `<div class="item">${p.color ? dot('', 'sm', p.color) : ''}<span class="grow"><b>${esc(p.name)}</b>
      <div class="line2">${esc(details)}</div></span>
      <button class="icon-btn" data-profdel="${esc(p.name)}" aria-label="Löschen">${ICON.trash}</button></div>`;
}
/** Draws the profile list; deleting redraws with the server's response. @param {HTMLElement} box @param {FeatProfile[]} list @returns {void} */
function profSettingsDraw(box, list) {
  if (!box.isConnected) return; // #prof-n now belongs to another drawing of the page
  $('#prof-n').textContent = String(list.length || '');
  const newest = list.slice().sort((a, b) => settingsListTime(/** @type {any} */ (b).imported_at) - settingsListTime(/** @type {any} */ (a).imported_at));
  box.innerHTML = list.length ? `<div class="card" data-css="margin:0">${settingsListShortHtml('profile', newest, profSettingsItemHtml)}</div>` :
    '<span class="muted">Noch keine Profile übernommen.</span>';
  $$('[data-profdel]', box).forEach((b) => b.addEventListener('click', lockedClick(async () => {
    try { profSettingsDraw(box, await api('DELETE', `profiles/${encodeURIComponent(b.dataset.profdel)}`)); } catch (e) { fail(e); }
  })));
}
/** The list is display only – if loading fails it stays empty (uploading still works) @param {HTMLElement} box @returns {Promise<void>} */
const profSettingsReload = (box) => api('GET', 'profiles').then((list) => profSettingsDraw(box, list)).catch(() => {}); // display only, see above
/**
 * Upload files one after another; report errors per file, still try the others. Returns the number of accepted profiles
 * @param {FileList|File[]} files
 * @returns {Promise<number>}
 */
async function profSettingsImportFiles(files) {
  let imported = 0;
  const rejected = [];
  for (const file of files) {
    try {
      const reply = await profImportFile(file);
      imported += reply.imported;
    } catch (e) { rejected.push(`${file.name}: ${e.message}`); }
  }
  formShowRejected(rejected);
  return imported;
}
/** Loads the profiles and attaches the upload. @returns {void} */
function profWireSettings() {
  const box = $('#prof-list');
  if (!box) return;
  profSettingsReload(box);
  $('#prof-file').addEventListener('change', async (ev) => {
    const imported = await profSettingsImportFiles(/** @type {HTMLInputElement} */ (ev.target).files);
    /** @type {HTMLInputElement} */ (ev.target).value = '';
    if (imported) toast(`${imported} ${imported === 1 ? 'Profil' : 'Profile'} übernommen`);
    profSettingsReload(box);
    if (imported) await profToImport();
  });
}

// ---------- Profile gaps in stock and "assign profiles" (features "profile_gaps", "profile_mapping") ----------
/** Nozzle for display: "0.4 HF" → "0,4 HF". @param {string} d @returns {string} */
const profNozzleText = (d) => d.replace('.', ',');
/** Reload the nozzle coverage of the profiles (feature "profile_gaps"), otherwise clear it; errors just omit the note. @returns {Promise<void>} */
async function profCoverLoad() {
  state.profileCoverage = feat('profile_gaps') ? await api('GET', 'profiles/coverage').catch(() => null) : null; // without gap hints then
}
/**
 * Profile gap of a variety. null = everything there – or note off or no profile imported yet (then every variety would be flagged).
 * @param {AppSort|null} so Datasheet of the variety
 * @returns {{ none: boolean, missing: string[] }|null}
 */
function profGap(so) {
  const a = state.profileCoverage;
  if (!a || !Object.keys(a.bases).length) return null;
  const name = so && so.studio_profile ? profileBaseName(so.studio_profile).toLowerCase() : '';
  const has = name && Object.hasOwn(a.bases, name) ? a.bases[name] : null; // own entry, never "constructor" etc. from the prototype
  if (!has) return { none: true, missing: [] };
  const missing = a.nozzles.filter((d) => !has.includes(d));
  return missing.length ? { none: false, missing } : null;
}
/**
 * Note in the stock list: "no profile" or "profile missing for nozzle 0,2".
 * @param {AppSort|null} so
 * @returns {string} HTML (empty without a gap)
 */
function profGapHtml(so) {
  const l = profGap(so);
  if (!l) return '';
  const text = l.none ? 'kein Profil' : `Profil fehlt für Düse ${l.missing.map(profNozzleText).join(', ')}`;
  return ` <span class="warn-txt small" title="Slicer-Profil im Steckbrief der Sorte">⚠ ${esc(text)}</span>`;
}
/** After import: reload the coverage and – with feature "profile_mapping" – suggest matching varieties to assign. @returns {Promise<void>} */
async function profToImport() {
  await profCoverLoad();
  if (feat('profile_mapping')) await profAssign(true).catch(fail);
}
/** Varieties in stock without a profile in the datasheet (one spool per manufacturer + material + color as representative). @returns {Spool[]} */
function profVarietiesWithoutProfile() {
  const seen = new Set();
  return (state.spools || []).filter((s) => {
    const k = stockSortKeyOf(s);
    if (s.status === 'empty' || seen.has(k)) return false;
    seen.add(k);
    const so = stockSortInfo(s);
    return !(so && so.studio_profile);
  });
}
/**
 * "Assign profiles" window: for varieties without a profile the best-matching not yet assigned profile name, to tick.
 * @param {boolean} automatic After import (silent without a match), otherwise via button (with message)
 * @returns {Promise<void>}
 */
async function profAssign(automatic) {
  await ensureSpools();
  const items = (await api('GET', 'profiles/overview')).items;
  const used = new Set((state.sorts || []).map((x) => profileBaseName(x.studio_profile).toLowerCase()).filter(Boolean));
  const baseList = profSortBases(items).filter((b) => !used.has(b.toLowerCase())).sort(sortAZ);
  const pairs = profVarietiesWithoutProfile().map((s) => ({ s, best: profSortBestMatch(s, baseList) })).filter((p) => p.best && p.best.score >= PROF_SUGGEST_MIN_SCORE);
  if (!pairs.length) { if (!automatic) toast('Keine Sorte ohne Profil, zu der ein eingespieltes Profil passt'); return; }
  formOpenModal({ title: 'Profile zuordnen', body: profAssignHtml(pairs, baseList), submitLabel: 'Zuordnen', cancelLabel: 'Später',
    onSubmit: (d) => profAssignSave(pairs, d) });
}
/**
 * Content of the window: per variety checkbox, name and profile selection (suggestion preselected).
 * @param {Array<{ s: Spool, best: { name: string } }>} pairs
 * @param {string[]} baseList Profile names not yet assigned
 * @returns {string} HTML
 */
function profAssignHtml(pairs, baseList) {
  // two-tier: name on top, selection below (audit run 5, D5-1: side by side the name shrank to one letter per line)
  const lines = pairs.map(({ s, best }, i) => {
    const name = esc([s.manufacturer, s.material, s.color].filter(Boolean).join(' '));
    const options = baseList.map((b) => `<option${b === best.name ? ' selected' : ''}>${esc(b)}</option>`).join('');
    return `<div class="item" data-css="flex-wrap:wrap"><label class="check" data-css="flex:1 1 100%;min-width:0"><input type="checkbox" name="z_${i}" checked> ${
      dot(s.color, '', s.color_hex)} ${name}</label>
      <select name="p_${i}" aria-label="Profil für ${name}" data-css="flex:1 1 100%">${options}</select></div>`;
  });
  return `<p class="muted small" data-css="margin-top:0">Diese Sorten im Lager haben noch kein Slicer-Profil. Vorschlag nach Hersteller, Material und Farbe.
    Nimm den Haken weg oder wähle ein anderes Profil.</p><div class="card">${lines.join('')}</div>`;
}
/**
 * Write ticked assignments into the datasheets (other datasheet values stay).
 * @param {Array<{ s: Spool }>} pairs
 * @param {Object<string, string>} d Form values
 * @returns {Promise<boolean|void>}
 */
async function profAssignSave(pairs, d) {
  const now = await api('GET', 'sorts'); // offered were varieties without a profile: one may have got it elsewhere
  /** Same variety as the spool. */
  const same = (/** @type {any} */ a, /** @type {Spool} */ s) => stockSortKeyOf(a) === stockSortKeyOf({ ...s, color: s.color || '' });
  const taken = pairs.filter(({ s }, i) => d[`z_${i}`] === 'on' && d[`p_${i}`] && now.some((a) => same(a, s) && a.studio_profile && a.studio_profile !== d[`p_${i}`]));
  if (taken.length && !formChangesConfirm(taken.map(({ s }) => `• ${stockSpoolTitle(s)}: hat inzwischen ein Profil`))) return false;
  let n = 0;
  for (const [i, { s }] of pairs.entries()) {
    if (d[`z_${i}`] !== 'on' || !d[`p_${i}`]) continue;
    await api('PUT', 'sorts', { manufacturer: s.manufacturer, material: s.material, color: s.color || '', studio_profile: d[`p_${i}`] });
    n++;
  }
  state.sorts = await api('GET', 'sorts');
  toast(`${n} ${n === 1 ? 'Sorte' : 'Sorten'} zugeordnet`);
}
