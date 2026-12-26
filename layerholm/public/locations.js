'use strict';
/* Layerholm – storage locations: edit dialog (parent place, maximum count, QR slot labels) and "Where is room
   left?" with fill bars.
   Provides: locationsEdit, locationsShowSpace, locationsCapBar, locationsSplitCodes, locationsFreeClass.
   Depends on: basics.js, pages.js (PAGES_NO_BREAK_SPACE already at load time); at runtime settings.js
   (renderSettings).
   Classic script: all top-level names are global (other scripts use them) – do not rename. */
// Prefix: locations (storage locations) – global names of this file are called locations… or LOCATIONS_… (tools/global-names.mjs checks this)

/* ================= Storage locations: editing, capacity ================= */
const LOCATIONS_CAP_NEAR_FULL_SHARE = 0.85; // from 85 % occupied: yellow
/**
 * Sample drawers within the place counted separately ("Samples 3/20"); empty without such sub-places.
 * @param {{ samples?: Array<{ name: string, used: number, cap: number|null }> }} u occupancy from locUsage
 * @returns {string}
 */
const locationsSamplesText = (u) => (u.samples || []).map((p) => `Proben ${p.name !== 'Proben' ? `(${p.name}) ` : ''}${p.used}${p.cap ? `/${p.cap}` : ''}`).join(' · ');
/**
 * Fill bar of a storage place with a maximum count (otherwise empty).
 * @param {{cap: number|null, used: number}} u
 * @returns {string} HTML
 */
function locationsCapBar(u) {
  if (u.cap === null) return '';
  const pct = Math.min(100, Math.round((u.used / u.cap) * 100));
  const cls = u.used >= u.cap ? 'low' : u.used >= u.cap * LOCATIONS_CAP_NEAR_FULL_SHARE ? 'mid' : 'ok';
  return `<span class="rest cap" title="${u.used} von ${u.cap} belegt"><i class="${cls}" data-css="width:${pct}%"></i></span>`;
}

// Holder of the QR labels (slot holder model) as plain text
const LOCATIONS_MOUNT_LABELS = { strut: 'Regal', handle: 'Panda', rod: 'Stange', flat: 'Kallax', clip: 'Klemm-Clip' };
const LOCATIONS_PARENT_OPTION_INDENT = PAGES_NO_BREAK_SPACE.repeat(3);
/** Label codes from free text (separated by space, comma, semicolon), upper-cased. @param {string|null|undefined} text @returns {string[]} */
const locationsSplitCodes = (text) => String(text || '').split(/[\s,;]+/).map((c) => c.trim().toUpperCase()).filter(Boolean);
/**
 * Create/edit a storage place: name, located in, spots, maximum count, dry, QR labels.
 * @param {Partial<StorageLocation>} l without id = new
 * @param {() => void} [onDone] call after saving instead of redrawing the settings
 * @returns {Promise<void>}
 */
async function locationsEdit(l, onDone) {
  const isNew = !l.id;
  // as "located in" only places that are not this one itself or one of its sub-places
  const own = l.id ? locDescendants(l.name) : new Set();
  const parents = locTree(true).filter(({ l: x }) => !own.has(x.name));
  // QR labels: which belong to this place, which exist at all
  let codes = [], unread = false;
  try { codes = await api('GET', 'labels/codes'); } catch { unread = true; /* without labels */ }
  const mine = codes.filter((c) => !isNew && c.location === l.name).map((c) => c.code);
  formOpenModal({
    title: isNew ? 'Neuer Lagerort' : l.name,
    body: locationsFormHtml(l, isNew, parents, codes, mine),
    onSubmit: (d, form) => locationsSave(l, isNew, mine, d, onDone, form),
  });
  locationsWireCodeChips();
  // labels that could not be read must not be replaced by what is typed now
  if (unread) formFieldUnread(inputEl('#modal [name="qr_codes"]'));
  const parentSelect = selectionField('#loc-parent');
  locationsKindWire(parentSelect);
}
/**
 * Kind of storage place (filament or accessories and spare parts): show/hide filament fields, spots only with a parent place;
 * a filament place cannot be located in an accessories place.
 * @param {HTMLSelectElement} parentSelect selection „Liegt in“
 * @returns {void}
 */
function locationsKindWire(parentSelect) {
  const kind = inputEl('#loc-kind');
  const syncSlots = () => { $('#loc-slots-f').style.display = parentSelect.value && kind.value !== '1' ? '' : 'none'; };
  /** Kind changed: adjust fields and parent selection. */
  const syncKind = () => {
    const accessoriesOnly = kind.value === '1';
    $('#modal .form-grid').classList.toggle('loc-accessories', accessoriesOnly);
    $$('#loc-parent option[data-acc="1"]').forEach((o) => { /** @type {HTMLOptionElement} */ (o).disabled = !accessoriesOnly; });
    if (!accessoriesOnly && parentSelect.selectedOptions[0] && parentSelect.selectedOptions[0].dataset.acc === '1') parentSelect.value = '';
    syncSlots();
  };
  parentSelect.addEventListener('change', syncSlots); kind.addEventListener('change', syncKind); syncKind();
}
/** Box "dry" of the dialog: untouched it keeps what was stored. @param {Partial<StorageLocation>} l @param {Object<string, string>} d form values @returns {number} */
const locationsDryFromForm = (l, d) => {
  const checked = d.is_dry === 'on';
  return checked === locationIsDry(l) ? Number(l.is_dry || 0) : locationDryValue(checked, d.parent_id ? Number(d.parent_id) : null);
};
/** The window's values as the server takes them. @param {Partial<StorageLocation>} l @param {Object<string, string>} d @returns {Object<string, any>} */
function locationsBody(l, d) {
  const body = { name: String(d.name || '').trim(), parent_id: d.parent_id ? Number(d.parent_id) : null,
    parent_slots: d.parent_slots, capacity: d.capacity, is_dry: locationsDryFromForm(l, d), only_accessories: d.only_accessories === '1' };
  if (body.only_accessories) Object.assign(body, { capacity: '', is_dry: 0, parent_slots: 1 });
  else if (feat('storage_rules')) Object.assign(body, locationsRuleFromForm(d));
  return body;
}
/**
 * Save a storage location and reassign its QR labels.
 * @param {Partial<StorageLocation>} l
 * @param {boolean} isNew
 * @param {string[]} mine  labels assigned so far
 * @param {Object<string, string>} d  Formularwerte
 * @param {(() => void)|undefined} onDone
 * @param {HTMLFormElement} form
 * @returns {Promise<false|void>}
 */
async function locationsSave(l, isNew, mine, d, onDone, form) {
  const body = locationsBody(l, d);
  if (!body.name) throw new Error('Name fehlt');
  if (isNew) await api('POST', 'locations', body);
  else {
    const edit = await formChangesCheck(form, { build: (x) => locationsBody(l, x), seen: l, load: () => api('GET', `locations/${l.id}`) });
    if (!edit) return false;
    if (Object.keys(edit.body).length) await api('PUT', `locations/${l.id}`, edit.body);
  }
  const qr = locationsSplitCodes(d.qr_codes);
  if (String(qr) !== String(mine)) await api('PUT', 'labels/assign', { location: body.name, codes: qr });
  toast('Gespeichert');
  await loadSuggest();
  if (typeof onDone === 'function') onDone(); else renderSettings();
}
/**
 * Tiles of all QR labels to select/deselect (foreign ones marked).
 * @param {LabelCode[]} codes
 * @param {string[]} mine codes of this place
 * @param {Partial<StorageLocation>} l
 * @returns {string} HTML (empty without labels)
 */
function locationsCodeChipsHtml(codes, mine, l) {
  if (!codes.length) return '';
  const elsewhere = (c) => c.location && c.location !== l.name;
  return `<div class="full chips wrap" id="loc-codes">${codes.map((c) => `<button type="button" class="chip${mine.includes(c.code) ? ' on' : ''}" data-lcode="${esc(c.code)}"
          title="${esc((LOCATIONS_MOUNT_LABELS[legacyValue('labelMount', c.mount)] || '') + (elsewhere(c) ? ` (jetzt bei ${c.location})` : ''))}">${esc(c.code)}${elsewhere(c)
            ? ' <small class="muted">•</small>' : ''}</button>`).join('')}</div>
        <div class="full muted small">• = gehört zu einem anderen Ort, die App verschiebt ihn hierher.</div>`;
}
/**
 * Form of the storage location dialog.
 * @param {Partial<StorageLocation>} l
 * @param {boolean} isNew new place
 * @param {{ l: StorageLocation, depth: number }[]} parents possible parent places
 * @param {LabelCode[]} codes
 * @param {string[]} mine codes of this place
 * @returns {string} HTML
 */
function locationsFormHtml(l, isNew, parents, codes, mine) {
  return `<div class="form-grid">
      <label class="field full">Name<input type="text" name="name" value="${esc(l.name || '')}" required autocomplete="off"></label>
      <label class="field full">Art<select name="only_accessories" id="loc-kind"><option value="0">Filament-Lager (Regal, Fach, Trockenbox …)</option>
        <option value="1"${l.only_accessories ? ' selected' : ''}>Zubehör und Ersatzteile (kein Filament)</option></select>
        <small class="muted">„Zubehör und Ersatzteile“ nimmt kein Filament auf, z. B. die Schublade der Panda-Station.
          Der Ort erscheint in keiner Rollen-Auswahl, nur bei Düsen und Kleinteilen.</small></label>
      <label class="field full">Liegt in<select name="parent_id" id="loc-parent"><option value="">eigener Ort</option>
        ${parents.map(({ l: x, depth }) => `<option value="${x.id}" data-acc="${x.only_accessories ? 1 : 0}"${x.id === l.parent_id ? ' selected' : ''}>
          ${LOCATIONS_PARENT_OPTION_INDENT.repeat(depth)}${depth ? '› ' : ''}${esc(
          x.name)}</option>`).join('')}${formKeptOption(l.parent_id, parents.map(({ l: x }) => x.id), 'gelöschter Lagerort')}</select></label>
      <label class="field" id="loc-slots-f">Belegt dort … Plätze<input type="text" inputmode="numeric" name="parent_slots" value="${esc(l.parent_slots ?? 1)}"></label>
      <label class="field loc-nurfil">Max. Rollen <small class="muted">leer = keine Grenze</small><input type="text" inputmode="numeric" name="capacity" value="${esc(l.capacity
        ?? '')}" placeholder="z. B. 21"></label>
      <label class="check full loc-nurfil"><input type="checkbox" name="is_dry"${locationIsDry(l) ? ' checked' : ''}> trocken (Trockenschrank, gilt auch für Unterorte)</label>
      <div class="loc-nurfil loc-rules">${locationsRuleFormHtml(l)}</div>
      <label class="field full">QR-Etiketten <small class="muted">Scannen öffnet diesen Ort. Antippen oder eintippen, z. B. K-2</small>
        <input type="text" name="qr_codes" value="${esc(mine.join(', '))}" placeholder="z. B. K-2" autocomplete="off" spellcheck="false"></label>
      ${locationsCodeChipsHtml(codes, mine, l)}
    </div>
    <p class="muted small" data-css="margin-bottom:0">Beispiel: „Trockenfach“ liegt in „Filamentregal“, belegt dort 1 Platz und hat keine Höchstzahl.
      Ein Unterort nur für Proben belegt keinen Platz.
      Mit Art „Zubehör und Ersatzteile“ legst du z. B. „Schublade Panda-Station“ an: Sie liegt in „Panda-Station“ und belegt dort keinen Platz.</p>`;
}
/** Label tiles ↔ text field @returns {void} */
function locationsWireCodeChips() {
  const qrIn = inputEl('#modal input[name=qr_codes]');
  /** Switch the QR code buttons on/off to match the text field. */
  const syncChips = () => {
    const s = new Set(locationsSplitCodes(qrIn.value));
    $$('#modal [data-lcode]').forEach((b) => b.classList.toggle('on', s.has(b.dataset.lcode)));
  };
  $$('#modal [data-lcode]').forEach((b) => b.addEventListener('click', () => {
    const list = locationsSplitCodes(qrIn.value), i = list.indexOf(b.dataset.lcode);
    if (i >= 0) list.splice(i, 1); else list.push(b.dataset.lcode);
    qrIn.value = list.join(', ');
    syncChips();
  }));
  qrIn.addEventListener('input', syncChips);
}

// few free spots: yellow
const LOCATIONS_SPACE_FEW_FREE = 2;
/**
 * CSS class for the number of free spots (full, few free, enough).
 * @param {number} free free spots
 * @param {boolean} fewFree mark „wenig frei“ in yellow
 * @returns {string}
 */
const locationsFreeClass = (free, fewFree) => (free <= 0 ? 'bad-txt' : fewFree && free <= LOCATIONS_SPACE_FEW_FREE ? 'warn-txt' : 'ok-txt');
/** Materials that are always available in the rule form (plus all that occur in stock) */
const LOCATIONS_STANDARD_MATERIALS = ['PLA', 'PETG', 'ABS', 'ASA', 'TPU', 'PA', 'PC'];
/** Display of the status rule */
const LOCATIONS_STATUS_RULE = { '': 'alle Rollen', new: 'nur neue Rollen', opened: 'nur angebrochene Rollen', refill_new: 'nur neue Refills', sample: 'nur Proben' };
/** valid status rules (without "all") */
const LOCATIONS_STATUS_VALUES = ['new', 'opened', 'refill_new', 'sample'];
/**
 * Does the state of a spool match the status rule? "new refills only" requires new and refill; without a rule or state everything matches.
 * @param {string} rule '' | 'new' | 'opened' | 'refill_new' | 'sample'
 * @param {string} status state of the spool ('new' | 'opened')
 * @param {boolean} refill spool is a refill (without its own spool)
 * @param {boolean} [sample] spool is a sample; "samples only" accepts only samples, all other rules also accept samples
 * @returns {boolean}
 */
function locationsStatusFits(rule, status, refill, sample = false) {
  if (rule === 'sample') return !!sample;
  if (!rule || !status) return true;
  return rule === 'refill_new' ? status === 'new' && !!refill : rule === status;
}
/** Points in the place suggestion: material rule matches; sample in the sample slot (beats everything else) */
const LOCATIONS_POINTS_MATERIAL = 4, LOCATIONS_POINTS_SAMPLE = 10;
/** how many places the suggestion names at most */
const LOCATIONS_SUGGESTION_COUNT = 3;
/** Read the rules of a storage location. @param {Partial<StorageLocation>|null|undefined} l @returns {{ status: string, mats: string[] }} */
function locationsRules(l) {
  const status = l && LOCATIONS_STATUS_VALUES.includes(String(l.only_status)) ? String(l.only_status) : '';
  const mats = String((l && l.materials) || '').split(',').map((m) => m.trim()).filter(Boolean);
  return { status, mats };
}
/**
 * Does the material match a rule? Equal (case-insensitive) or same base material ("PLA Matte" → PLA).
 * @param {string} material material of the spool
 * @param {string} rule material of the rule
 * @returns {boolean}
 */
function locationsMaterialFits(material, rule) {
  const m = String(material || '').trim().toUpperCase(), r = rule.trim().toUpperCase();
  // "PLA Matte", "PLA_Silk", "PLA+" and "PLA-CF" belong to the rule "PLA"; "PET-G" stays PETG and does not match "PET" (only -CF, -GF … separate)
  return !!m && (m === r || m.split(/[\s_+]+|-(?=CF|GF|GC|HF|FR|ESD)/)[0] === r);
}
/**
 * May a spool with this material and status go to this place according to the rules?
 * @param {Partial<StorageLocation>} l
 * @param {string} material
 * @param {string} status 'new' | 'opened'
 * @param {boolean} [refill] spool is a refill
 * @param {boolean} [sample] spool is a sample
 * @returns {boolean}
 */
function locationsAllowed(l, material, status, refill = false, sample = false) {
  const r = locationsRules(l);
  if (!locationsStatusFits(r.status, status, refill, sample)) return false;
  return !r.mats.length || r.mats.some((x) => locationsMaterialFits(material, x));
}
/** Short text of the rules for lists, empty without rules. @param {Partial<StorageLocation>} l @returns {string} */
function locationsRuleText(l) {
  const r = locationsRules(l);
  return [r.status ? LOCATIONS_STATUS_RULE[r.status] : '', r.mats.length ? `nur ${r.mats.join(', ')}` : ''].filter(Boolean).join(' · ');
}
/**
 * Rule fields in the storage-place dialog (feature "storage_rules"): status rule and material checkboxes.
 * @param {Partial<StorageLocation>} l
 * @returns {string} HTML
 */
function locationsRuleFormHtml(l) {
  if (!feat('storage_rules')) return '';
  const r = locationsRules(l);
  const fromStock = (state.spools || []).map((s) => String(s.material || '').trim()).filter(Boolean);
  const all = [...new Set([...LOCATIONS_STANDARD_MATERIALS, ...r.mats, ...fromStock].map((m) => m.toUpperCase()))].sort(sortAZ);
  const check = all.map((m, i) => `<label class="check small"><input type="checkbox" name="rulemat_${i}" value="${esc(m)}"${
    r.mats.some((x) => x.toUpperCase() === m) ? ' checked' : ''}> ${esc(m)}</label>`).join('');
  return `<label class="field full">Nur für<select name="only_status">${Object.entries(LOCATIONS_STATUS_RULE).map(([k, t]) => `<option value="${k}"${
    k === r.status ? ' selected' : ''}>${t}</option>`).join('')}</select></label>
      <div class="field full">Nur diese Materialien <small class="muted">nichts angehakt = alle</small><div class="chips wrap">${check}</div></div>`;
}
/**
 * Rule values from the form.
 * @param {Object<string, string>} d Formularwerte
 * @returns {{ only_status: string, materials: string }}
 */
function locationsRuleFromForm(d) {
  const mats = Object.keys(d).filter((k) => k.startsWith('rulemat_')).map((k) => String(d[k]).trim()).filter(Boolean);
  const status = LOCATIONS_STATUS_VALUES.includes(String(d.only_status)) ? String(d.only_status) : '';
  return { only_status: status, materials: mats.join(', ') };
}
/**
 * Score of an allowed place: material rule matches, status rule matches ("new refills only" before "new spools only"),
 * the same material is already there.
 * @param {StorageLocation} l
 * @param {string} material
 * @param {string} status
 * @param {boolean} refill
 * @param {boolean} [sample] spool is a sample
 * @returns {number}
 */
function locationsSuggestionPoints(l, material, status, refill, sample = false) {
  const r = locationsRules(l);
  if (sample && r.status === 'sample') return LOCATIONS_POINTS_SAMPLE + (r.mats.length ? LOCATIONS_POINTS_MATERIAL : 0); // samples belong in their slot
  const same = (state.spools || []).some((s) => s.status !== 'empty' && !s.ams_unit_id && s.location === l.name && locationsMaterialFits(s.material, material));
  const statusDots = !r.status || !status || !locationsStatusFits(r.status, status, refill) ? 0 : r.status === 'refill_new' ? 3 : 2;
  return (r.mats.length ? LOCATIONS_POINTS_MATERIAL : 0) + statusDots + (same ? 1 : 0);
}
/**
 * Matching places for a spool (or several identical ones): allowed by the rules, not full; best first (fits the whole
 * quantity, rules, same material, more room). Spools already assigned in the same goods receipt count via opts.occupied.
 * @param {string} material
 * @param {string} status 'new' | 'opened'
 * @param {boolean} [refill] spool is a refill
 * @param {{ probe?: boolean, quantity?: number, occupied?: Object<string, number>, all?: boolean }} [opts] probe: Probe;
 *   quantity: how many spools (default 1); occupied: name → spools already going there in the draft; all: do not cut to 3
 * @returns {Array<{ name: string, free: number|null, fits: boolean }>} empty if the feature is off
 */
function locationsSuggestions(material, status, refill = false, opts = {}) {
  if (!feat('storage_rules') || !(state.locations || []).length) return [];
  const sample = !!opts.probe, quantity = Math.max(1, Math.round(opts.quantity || 1)), occupied = opts.occupied || {};
  const items = locTree().map(({ l }) => ({ l, u: locUsage(l.name) }))
    .filter(({ l }) => locationsAllowed(l, material, status, refill, sample))
    .map(({ l, u }) => ({ name: l.name, free: u.free === null ? null : u.free - (occupied[l.name] || 0), points: locationsSuggestionPoints(l, material, status, refill, sample) }))
    .filter((v) => v.free === null || v.free > 0)
    .map((v) => ({ ...v, fits: v.free === null || v.free >= quantity }))
    .sort((a, b) => Number(b.fits) - Number(a.fits) || b.points - a.points || (b.free ?? -1) - (a.free ?? -1));
  return (opts.all ? items : items.slice(0, LOCATIONS_SUGGESTION_COUNT)).map(({ name, free: isFree, fits }) => ({ name, free: isFree, fits }));
}
/**
 * Distribute a quantity over several places: fill the places in order (best first). Whatever has no room anywhere comes back
 * as a remainder without a storage place (name ''); nothing is silently put on a full place.
 * @param {string} material
 * @param {string} status 'new' | 'opened'
 * @param {boolean} refill
 * @param {{ probe?: boolean, quantity: number, occupied?: Object<string, number> }} opts
 * @returns {Array<{ name: string, n: number }>}
 */
function locationsDistribute(material, status, refill, opts) {
  let rest = Math.max(1, Math.round(opts.quantity || 1));
  const parts = [];
  for (const v of locationsSuggestions(material, status, refill, { ...opts, all: true })) {
    if (rest <= 0) break;
    const n = v.free === null ? rest : Math.min(v.free, rest);
    parts.push({ name: v.name, n }); rest -= n;
  }
  if (rest > 0) parts.push({ name: '', n: rest });
  return parts;
}
/**
 * Preselection "back to stock": the previous place as long as it matches the rules and is not full – otherwise the best suggestion.
 * @param {Array<{ name: string }>} items from locationsSuggestions (empty = feature off or nothing fits)
 * @param {string} soFar previous storage location
 * @returns {string}
 */
const locationsPreselect = (items, soFar) => (!items.length || items.some((v) => v.name === soFar) ? soFar : items[0].name);
/**
 * "Suggestion: …" tiles below a storage-place selection; tapping selects the place.
 * @param {Array<{ name: string, free: number|null }>} items from locationsSuggestions
 * @param {string} target identifier of the associated selection (target data attribute)
 * @param {string} chosen currently chosen place (tile highlighted)
 * @returns {string} HTML, empty without suggestion
 */
function locationsSuggestionHtml(items, target, chosen) {
  if (!items.length) return '';
  return `<div class="full chips wrap small" data-place-suggest="${esc(target)}"><span class="muted">Passender Platz:</span>${items.map((v) =>
    `<button type="button" class="chip${v.name === chosen ? ' on' : ''}" data-place-choice="${esc(v.name)}">${esc(v.name)}${
      v.free !== null ? ` <small class="muted">${v.free} frei</small>` : ''}</button>`).join('')}</div>`;
}
/** Wire up the suggestion tiles: tapping sets the selection named by the target data attribute and reports the change. @param {ParentNode} box @returns {void} */
function locationsWireSuggestion(box) {
  $$('[data-place-suggest]', box).forEach((row) => row.addEventListener('click', (e) => {
    const b = /** @type {HTMLElement} */ (e.target).closest('[data-place-choice]');
    const sel = /** @type {HTMLSelectElement|null} */ (box.querySelector(`select[data-place-target="${row.getAttribute('data-place-suggest')}"]`));
    if (!b || !sel) return;
    sel.value = b.getAttribute('data-place-choice');
    sel.dispatchEvent(new Event('change', { bubbles: true }));
    $$('[data-place-choice]', row).forEach((x) => x.classList.toggle('on', x === b));
  }));
}
/** Overview: where is room left? @returns {void} */
function locationsShowSpace() {
  const rows = locTree().map(({ l, depth }) => {
    const u = locUsage(l.name);
    const right = u.cap !== null ? `<b class="${locationsFreeClass(u.free, true)}">${u.free <= 0 ? 'voll' : `${u.free} frei`}</b>` : '<span class="muted small">ohne Grenze</span>';
    return `<div class="item"${depth ? ` data-css="padding-left:${12 + depth * PAGES_INDENT_PX_PER_LEVEL}px"` : ''}>
      <span class="grow"><b>${depth ? '› ' : ''}${esc(l.name)}</b>
        <div class="line2">${u.cap !== null ? `${u.used} von ${u.cap} belegt` : `${u.direct} ${u.direct === 1 ? 'Rolle' : 'Rollen'}`}${u.kids
          ? ` (davon ${u.kids} für Unterorte)` : ''}${locationsSamplesText(u) ? ` · ${locationsSamplesText(u)}` : ''}</div>${locationsCapBar(u)}</span>${right}</div>`;
  });
  const ams = state.amsUnits.map((a) => {
    const n = state.spools.filter((s) => s.ams_unit_id === a.id && s.status !== 'empty').length;
    const u = { used: n, cap: a.slots, free: a.slots - n };
    return `<div class="item"><span class="grow"><b>${esc(a.name)}</b><div class="line2">${n} von ${a.slots} ${plural(a.slots, 'Fach', 'Fächern')}</div>${locationsCapBar(u)}</span>
      <b class="${locationsFreeClass(u.free, false)}">${u.free <= 0 ? 'voll' : `${u.free} frei`}</b></div>`;
  });
  formOpenModal({
    title: 'Wo ist noch Platz?',
    body: `<div class="card">${rows.join('') || '<div class="empty">Keine Lagerorte</div>'}</div>
      ${ams.length ? `<div class="section-title"><span>${terms('Mehrfarb-Einheiten')}</span></div><div class="card">${ams.join('')}</div>` : ''}
      <p class="muted small">Höchstzahl und „liegt in“ ${byRole('stellst du', 'stellt ein Admin')} unter
        <a href="#settings?g=stock&amp;f=loc-list">Einstellungen › Lager › Lagerorte</a> ein.</p>`,
    submitLabel: 'Schließen', cancelLabel: '', onSubmit() {},
  });
}

// ---------- "+ New storage place …" in every storage-place selection (audit run 6, Lb6-4 / decision 9: shortcut printer → spool → storage place) ----------
/**
 * Show an input field for the new place below the selection; the selection keeps its previous value meanwhile.
 * @param {HTMLSelectElement} sel
 * @returns {void}
 */
function locationsNewInSelection(sel) {
  sel.value = sel.dataset.previousLocation || '';
  const added = sel.nextElementSibling;
  if (added && added.classList.contains('location-new')) { /** @type {HTMLInputElement} */ (added.querySelector('input')).focus(); return; }
  const row = document.createElement('span');
  row.className = 'location-new';
  row.innerHTML = `<input type="text" maxlength="60" placeholder="z. B. Regal Keller" aria-label="Name des neuen Lagerorts">
    <button type="button" class="btn sm primary" data-place-new="yes">Anlegen</button><button type="button" class="btn sm" data-place-new="no">Abbrechen</button>
    <small class="location-new-error" role="alert"></small>`;
  sel.after(row);
  const inp = /** @type {HTMLInputElement} */ (row.querySelector('input'));
  row.addEventListener('click', (e) => {
    const buttonEl = /** @type {HTMLElement} */ (e.target).closest('[data-place-new]');
    if (buttonEl) { if (buttonEl.getAttribute('data-place-new') === 'yes') locationsNewCreate(sel, row, inp); else locationsNewClose(sel, row); }
  });
  inp.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') { e.preventDefault(); locationsNewCreate(sel, row, inp); }
    if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); locationsNewClose(sel, row); }
  });
  inp.focus();
}
/** Close the input row, back to the selection. @param {HTMLSelectElement} sel @param {HTMLElement} row @returns {void} */
function locationsNewClose(sel, row) { row.replaceWith(); sel.focus(); }
/**
 * Create a new storage place, refresh all storage-place selections, select this one (reports "change" like a real choice).
 * @param {HTMLSelectElement} sel
 * @param {HTMLElement} row input row
 * @param {HTMLInputElement} inp
 * @returns {Promise<void>}
 */
async function locationsNewCreate(sel, row, inp) {
  const name = inp.value.trim(), error = /** @type {HTMLElement} */ (row.querySelector('.location-new-error'));
  if (!name) { error.textContent = 'Name fehlt'; inp.focus(); return; }
  try {
    await api('POST', 'locations', { name });
    locationsSet(await api('GET', 'locations'));
  } catch (e) { error.textContent = /** @type {Error} */ (e).message; inp.focus(); return; }
  $$(`select option[value="${LOCATION_NEW_VALUE}"]`).forEach((o) => {
    const s = /** @type {HTMLSelectElement} */ (o.parentElement), value = s === sel ? name : s.value;
    s.innerHTML = locationOptions(value); s.value = value; s.dataset.previousLocation = value;
  });
  row.replaceWith();
  sel.dispatchEvent(new Event('change', { bubbles: true }));
  toast(`Lagerort „${name}“ angelegt`);
}
// Remember the selection (for "back") and intercept "+ New storage place …" before other handlers save the placeholder
document.addEventListener('focusin', (e) => { if (e.target instanceof HTMLSelectElement) e.target.dataset.previousLocation = e.target.value; });
document.addEventListener('change', (e) => {
  if (!(e.target instanceof HTMLSelectElement)) return;
  if (e.target.value !== LOCATION_NEW_VALUE) { e.target.dataset.previousLocation = e.target.value; return; }
  e.stopPropagation();
  locationsNewInSelection(e.target);
}, true);
