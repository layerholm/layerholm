// Prefix: xf (xf = extra fields) – global names of this file are called xf… or XF_… (tools/global-names.mjs checks this)
/* ================= Custom extra fields for spools and filament types (feature "custom_fields") ================= */
// Defined under Settings › Stock (admin). Fields appear in the spool form or in the type profile,
// on the spool card, in the stock list (short) and are also searched in the stock search.
/**
 * Defined extra field
 * @typedef {object} XfDef
 * @property {string} key key in the JSON "extra"
 * @property {string} label name in the interface
 * @property {'spool'|'sort'} on applies to spool or filament type
 * @property {'text'|'number'|'select'|'check'|'date'} type
 * @property {string[]} [options] choices for "selection"
 */
/**
 * Row in the settings editor (like XfDef, choices as text "a, b, c")
 * @typedef {object} XfEditRow
 * @property {string} [key] key (missing for newly created rows)
 * @property {string} label name in the interface
 * @property {'spool'|'sort'} on applies to spool or filament type
 * @property {'text'|'number'|'select'|'check'|'date'} type
 * @property {string} options choices, separated by commas
 */
/** @type {XfDef[]} */
let xfDefs = [];
let xfLoaded = null;
const XF_TYPES = { text: 'Text', number: 'Zahl', select: 'Auswahl', check: 'Ja/Nein', date: 'Datum' };
const XF_MAX_FIELDS = 20; // the server allows this many too
const XF_LOGIN_POLL_MS = 1000;
const XF_FIELD_PREFIX = 'xf__';
/** Whether the feature "custom_fields" is switched on (without feat() it counts as on). @returns {boolean} */
const xfExtraFieldsOn = () => feat('custom_fields');
/** Load the definitions once (force = fetch again); on error the old list stays @param {boolean} [force=false] @returns {Promise<XfDef[]>} */
function xfLoad(force = false) {
  if (!xfExtraFieldsOn()) { xfDefs = []; return Promise.resolve(xfDefs); }
  // server unreachable: keep using the previous definitions, forms stay usable
  if (!xfLoaded || force) xfLoaded = api('GET', 'extra-fields').then((d) => {
    xfDefs = Array.isArray(d) ? d : [];
    return xfDefs;
  }).catch(() => { xfLoaded = null; return xfDefs; }); // not remembered: the next call asks again
  return xfLoaded;
}
/**
 * "extra" arrives as an object or JSON text; broken JSON counts as empty
 * @param {object|string|null|undefined} v content of „extra“
 * @returns {Object<string, (string|boolean)>}
 */
const xfParse = (v) => {
  if (!v) return {};
  if (typeof v === 'object') return v;
  try { return JSON.parse(v) || {}; } catch { return {}; } // broken JSON: show without extra values instead of aborting
};
/** Defined fields for spool or filament type; empty if the feature is off. @param {'spool'|'sort'} on @returns {XfDef[]} */
const xfFor = (on) => (xfExtraFieldsOn() ? xfDefs.filter((d) => d.on === on) : []);
/**
 * A form field (name "xf__" plus the key)
 * @param {XfDef} d
 * @param {string|boolean|undefined} value stored value
 * @returns {string} HTML
 */
function xfFieldHtml(d, value) {
  const name = `${XF_FIELD_PREFIX}${d.key}`;
  if (d.type === 'check') return `<label class="check"><input type="checkbox" name="${name}"${value ? ' checked' : ''}> ${esc(d.label)}</label>`;
  if (d.type === 'select') return `<label class="field">${esc(d.label)}<select name="${name}"><option value="">–</option>${(d.options || []).map((o) => `<option${o === value
    ? ' selected' : ''}>${esc(o)}</option>`).join('')}${formKeptOption(value, d.options || [], `${value} (nicht mehr in der Liste)`)}</select></label>`;
  // number: text field with a numeric keypad so that the comma works too
  const inputType = d.type === 'number' ? 'text" inputmode="decimal' : d.type === 'date' ? 'date' : 'text';
  return `<label class="field">${esc(d.label)}<input type="${inputType}" name="${name}" value="${esc(value ?? '')}" autocomplete="off"></label>`;
}
/**
 * Form fields for spool or filament type
 * @param {'spool'|'sort'} on
 * @param {object|string|null|undefined} extra „extra“ of the record
 * @returns {string} HTML (empty without fields)
 */
function xfFormHtml(on, extra) {
  const defs = xfFor(on);
  if (!defs.length) return '';
  const values = xfParse(extra);
  return `<div class="field full section-title" data-css="margin:6px 0 0"><span>Eigene Felder</span></div>${defs.map((d) => xfFieldHtml(d, values[d.key])).join('')}`;
}
/**
 * Build the object for "extra" from the form data and remove the xf__ fields from d.
 * @returns {object|null} null = no fields defined
 * @param {Object<string, string>} d form data (xf__ fields are removed)
 * @param {'spool'|'sort'} on
 */
function xfCollect(d, on) {
  const defs = xfFor(on);
  const out = {};
  for (const fieldName of Object.keys(d)) {
    if (!fieldName.startsWith(XF_FIELD_PREFIX)) continue;
    const key = fieldName.slice(XF_FIELD_PREFIX.length);
    if (defs.some((x) => x.key === key)) out[key] = d[fieldName] === 'on' ? true : d[fieldName];
    delete d[fieldName];
  }
  return defs.length ? out : null;
}
/** Value readable for display (date, number, "yes"). @param {XfDef} d @param {string|boolean} value @returns {string} */
function xfDisplayValue(d, value) {
  if (d.type === 'check') return 'ja';
  // from here on no checkbox: value is text
  if (d.type === 'date') return fmtDate(/** @type {string} */ (value));
  if (d.type === 'number') return fmtNum(/** @type {string} */ (value), String(value).includes('.') ? 2 : 0);
  return String(value);
}
/**
 * Display [name, value] – only filled fields that are still defined
 * @param {'spool'|'sort'} on
 * @param {object|string|null|undefined} extra „extra“ of the record
 * @returns {Array<[string, string]>}
 */
function xfPairs(on, extra) {
  const values = xfParse(extra);
  return xfFor(on).filter((d) => values[d.key] !== undefined && values[d.key] !== '' && values[d.key] !== false)
    .map((d) => [d.label, xfDisplayValue(d, values[d.key])]);
}
/**
 * Filled extra fields as one line "Name: value · …" (card, stock search).
 * @param {'spool'|'sort'} on
 * @param {object|string|null|undefined} extra „extra“ of the record
 * @returns {string}
 */
const xfText = (on, extra) => xfPairs(on, extra).map(([l, w]) => `${l}: ${w}`).join(' · ');

// ---------- Settings ----------
/**
 * Card for defining the extra fields (Settings › Stock).
 * @returns {string} HTML
 */
function xfSettingsHtml() {
  return `<div class="card card-pad" id="xf-set"><p class="small muted" data-css="margin-top:0">` +
    `Eigene Felder für Rollen (z. B. „Bezugsquelle“, „Spulentyp“) oder Sorten (z. B. „Lieblingsdrucker“). Sie erscheinen im Formular und auf der Rollen-Karte, die Lager-Suche ` +
      `durchsucht sie mit. Höchstens 20.</p>
    <div id="xf-rows"></div>
    <div class="btn-row"><button type="button" class="btn sm" id="xf-add">+ Feld</button><button type="button" class="btn sm primary" id="xf-save">Speichern</button></div></div>`;
}
/** For editing, the choices are shown as "a, b, c" in a text field @param {XfDef[]} defs @returns {XfEditRow[]} */
const xfEditRows = (defs) => defs.map((d) => ({ ...d, options: (d.options || []).join(', ') }));
/**
 * One edit row: name, applies to, kind, choices, remove.
 * @param {XfEditRow} d
 * @param {number} i index in the row list
 * @returns {string} HTML
 */
function xfRowHtml(d, i) {
  return `<div class="form-grid" data-css="border-bottom:1px solid var(--line);padding-bottom:8px;margin-bottom:8px" data-xfi="${i}">
      <label class="field">Name<input type="text" data-xf="label" value="${esc(d.label || '')}" maxlength="40"></label>
      <label class="field">Für<select data-xf="on"><option value="spool"${d.on !== 'sort' ? ' selected' : ''}>Rolle</option><option value="sort"${d.on === 'sort'
        ? ' selected' : ''}>Sorte (Steckbrief)</option></select></label>
      <label class="field">Art<select data-xf="type">${Object.entries(XF_TYPES).map(([k, l]) => `<option value="${k}"${d.type === k ? ' selected' : ''}>${l}</option>`).join(
        '')}</select></label>
      <label class="field"${d.type === 'select' ? '' : ' hidden'}>Möglichkeiten <small class="muted">mit Komma trennen</small><input type="text" data-xf="options" value="${esc(
        d.options || '')}"></label>
      <div class="field"><button type="button" class="btn sm danger" data-xfdel="${i}">Entfernen</button></div></div>`;
}
/**
 * Take the inputs into the rows; kind changed → redraw (show/hide the "choices" field)
 * @param {HTMLElement} box
 * @param {XfEditRow[]} rows is changed directly
 * @param {function(): void} redraw redraws the rows
 * @returns {void}
 */
function xfWireRows(box, rows, redraw) {
  $$('[data-xfi]', box).forEach((row) => {
    const i = Number(row.dataset.xfi);
    /** @type {HTMLInputElement[]} */ ($$('[data-xf]', row)).forEach((el) => el.addEventListener('change', () => { rows[i][el.dataset.xf] = el.value; if (
      el.dataset.xf === 'type') redraw(); }));
    /** @type {HTMLInputElement[]} */ ($$('[data-xf]', row)).forEach((el) => el.addEventListener('input', () => { rows[i][el.dataset.xf] = el.value; }));
  });
  $$('[data-xfdel]', box).forEach((b) => b.addEventListener('click', () => {
    rows.splice(Number(b.dataset.xfdel), 1);
    redraw();
  }));
}
/** The rows that are saved: those with a name, as copies. @param {XfEditRow[]} rows @returns {XfEditRow[]} */
const xfFilled = (rows) => rows.filter((d) => String(d.label || '').trim()).map((d) => ({ ...d }));
/** Reloads the definitions and connects add, remove and save. @returns {Promise<void>} */
async function xfWireSettings() {
  const box = $('#xf-set');
  if (!box) return;
  let stored = await xfLoad(true), rows = xfEditRows(stored), page = xfFilled(rows);
  /** Draw and wire up the rows of the custom fields. */
  const draw = () => {
    $('#xf-rows', box).innerHTML = rows.map(xfRowHtml).join('') || '<p class="small muted">Noch keine eigenen Felder.</p>';
    xfWireRows(box, rows, draw);
  };
  draw();
  $('#xf-add', box).addEventListener('click', () => {
    if (rows.length >= XF_MAX_FIELDS) { toast('Höchstens 20 Felder'); return; }
    rows.push({ label: '', on: 'spool', type: 'text', options: '' });
    draw();
  });
  $('#xf-save', box).addEventListener('click', lockedClick(async () => {
    try {
      if (!await formChangesList(xfFilled(rows), { page, stored }, () => api('GET', 'extra-fields'))) return;
      const saved = await api('PUT', 'extra-fields', { fields: xfFilled(rows) });
      xfDefs = saved; xfLoaded = Promise.resolve(saved);
      stored = saved; rows = xfEditRows(saved); page = xfFilled(rows); draw();
      toast('Zusatzfelder gespeichert');
    } catch (e) { fail(e); }
  }));
}
// Load the definitions as soon as someone is logged in (before that the server returns nothing)
document.addEventListener('DOMContentLoaded', () => {
  const timer = setInterval(() => {
    if (!me) return;
    clearInterval(timer);
    xfLoad();
  }, XF_LOGIN_POLL_MS);
});
