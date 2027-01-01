'use strict';
/*
 * Layerholm – edit a variety (manufacturer + material + color): minimum stock, calibration values per nozzle and
 * slicer profile.
 */
// Prefix: variety – global names in this file are called variety… or VARIETY_… (checked by tools/global-names.mjs)

// Profile sheet per variety (print values, profile, notes) and minimum stock
/** Number with a German decimal comma for the input field; null/undefined = ''. @param {number|string|null|undefined} v @returns {string} */
const varietyDecimalDe = (v) => (v != null ? String(v).replace('.', ',') : '');
/**
 * Flow ratio and K value: with the calibration feature as a list per nozzle (loaded later), otherwise two simple fields
 * @param {Spool} s
 * @param {AppSort|object} so data sheet (empty for a new variety)
 * @param {function(string, string, string=): string} textField text field builder from varietyFormHtml
 * @returns {string} HTML
 */
function varietyCalibHtml(s, so, textField) {
  if (!(s.id && feat('calibration'))) return `${textField('flow_ratio', 'Flow-Ratio', 'z. B. 0,98')}${textField('k_value', 'K-Wert (Pressure Advance)', 'z. B. 0,040')}`;
  return `<div class="field full"><span>${iconHtml('target')} Flow-Ratio und K-Wert <small class="muted">(je Düse)</small></span>
        <div class="card card-pad" data-css="display:flex;gap:10px;align-items:flex-start">
          <div class="grow" id="sort-calib" data-css="flex:1;min-width:0"><span class="small muted">` +
          `Lädt …</span></div>
        <button type="button" class="btn sm" id="sort-calib-btn" data-leave>${iconHtml('target')} Kalibrierung …</button></div></div>
        <input type="hidden" name="flow_ratio" value="${esc(so.flow_ratio ?? '')}"><input type="hidden" name="k_value" value="${esc(so.k_value ?? '')}">`;
}
/** The two calibration words in one sentence each, above their fields. */
const VARIETY_CALIB_WORDS = '<p class="small muted field full">Flow-Ratio regelt, wie viel Material gefördert wird. Der K-Wert gleicht den Druck in der Düse an Ecken aus.</p>';
/**
 * Form of the data sheet: minimum stock, print values, density/TD, calibration, profile, notes.
 * @param {Spool} s
 * @param {AppSort|object} so data sheet (empty for a new variety)
 * @returns {string} HTML
 */
function varietyFormHtml(s, so) {
  /** Input field of the data sheet. */
  const f = (k, l, ph = '', full = false, type = 'text') => `<label class="field${full ? ' full' : ''}">${l}<input type="${type}" name="${k}" value="${esc(so[k]
    ?? '')}" placeholder="${esc(ph)}" autocomplete="off"${type === 'number' ? ' inputmode="numeric" min="0"' : ''}></label>`;
  return `<div class="form-grid"><p class="small muted field full">Eine Sorte ist Hersteller, Material und Farbe. Was du hier einträgst, gilt für alle ihre Rollen.</p>
      ${f('min_stock', 'Mindestbestand (Rollen)', 'leer = keine Erinnerung', false, 'number')}
      <div class="field muted small" data-css="justify-content:end">Ab 1 erinnert die App ans Nachkaufen. 0 = Sondersorte.</div>
      ${f('lead_days', 'Lieferzeit (Tage)', 'leer = Händler oder Vorlauf', false, 'number')}
      <div class="field muted small" data-css="justify-content:end">für den Bestellvorschlag</div>
      ${f('nozzle_temp', 'Düsentemperatur', 'z. B. 240–250 °C')}
      ${f('bed_temp', 'Bett', 'z. B. 70 °C')}${f('plate', 'Druckplatte', 'z. B. Glacier, Kleber nötig')}
      ${feat('length_meters')
        ? `<label class="field">Dichte <small class="muted">(g/cm³)</small><input type="text" inputmode="decimal" name="density" value="${esc(varietyDecimalDe(
        so.density))}" placeholder="${String(stockDensityOf(s)).replace('.', ',')} (Standard)" autocomplete="off"></label>
        <div class="field muted small" data-css="justify-content:end">für die Restlänge in Metern</div>` : ''}
      ${feat('hueforge') ? `<label class="field">TD-Wert <small class="muted">(HueForge)</small><input type="text" inputmode="decimal" name="td" value="${esc(varietyDecimalDe(
        so.td))}" placeholder="z. B. 2,8" autocomplete="off"></label>
        <div class="field muted small" data-css="justify-content:end" id="sort-td-hint">Lichtdurchlässigkeit fürs Farbbild-Drucken</div>` : ''}
      ${VARIETY_CALIB_WORDS}${varietyCalibHtml(s, so, f)}${profSortHtml(so)}
      <label class="field full">Notizen<textarea name="notes" placeholder="z. B. klebt schlecht auf Cool Plate, langsamer drucken …">${esc(so.notes || '')}</textarea></label>
      ${xfFormHtml('sort', so.extra)}
      ${s.id ? '<button type="button" class="btn sm field full" id="sort-usage" data-leave>' +
        iconHtml('clock') + ' Verbrauch: Drucke mit dieser Farbe (je Rolle wählbar)</button>' : ''}
    </div>`;
}
/** TD value from the manufacturer table as a suggestion (applies as long as the field is empty) @param {Spool} s @returns {void} */
function varietyLoadTdHint(s) {
  if (!$('#sort-td-hint') || !feat('color_charts')) return;
  api('GET', `color-table?m=${encodeURIComponent(s.manufacturer || '')}&mat=${encodeURIComponent(s.material || '')}&color=${encodeURIComponent(s.color || '')}`).then((t) => {
    if (t.td == null) return;
    const v = String(t.td).replace('.', ',');
    const inp = inputEl('#modal input[name="td"]'), h = $('#sort-td-hint');
    if (inp) inp.placeholder = `${v} (laut Hersteller)`;
    if (h) h.textContent = `Leer = ${v} laut ${s.manufacturer}`;
  }).catch(() => { /* without a manufacturer table the general hint stays */ });
}
/** Load the calibration values per nozzle into the profile sheet later and wire the calibration dialog. @param {Spool} s @returns {void} */
function varietyWireCalib(s) {
  // Calibration values per nozzle: load the list later, 🎯 opens the calibration dialog and returns here afterwards
  if ($('#sort-calib')) calibSortHtml(s).then((h) => {
    const b = $('#sort-calib');
    if (b) b.innerHTML = h;
  });
  // reload the profile sheets afterwards – otherwise saving in the profile sheet would write the old K/flow values back
  $('#sort-calib-btn')?.addEventListener('click', () => {
    formModal.close();
    calibDialog(s, async () => {
      try { state.sorts = await api('GET', 'sorts'); } catch { /* old profile sheets stay – only the new K/flow values are then missing */ }
      setTimeout(() => varietyEdit(s), 50);
    }, { kind: 'variety' });
  });
}
/** Slicer profile: import a file, choose from your own, view changes against the comparison profile @param {Spool} s @returns {void} */
function varietyWireProfile(s, so) {
  profWireSort(s, async () => {
    if (!await varietySend(s, so, formEl('#modal form'))) return false;
    state.sorts = await api('GET', 'sorts'); // going back to the data sheet shows the values just entered
    return true;
  });
}
/** Send what was changed in the data sheet of a variety. @returns {Promise<boolean>} false = stay in the window */
async function varietySend(s, so, form) {
  /** The fields with the extra fields as one object. @param {Object<string, any>} x @returns {Object<string, any>} */
  const build = (x) => { const d = { ...x }, extra = xfCollect(d, 'sort'); return extra ? { ...d, extra } : d; };
  const key = { manufacturer: s.manufacturer, material: s.material, color: s.color || '' };
  /** The data sheet as the server holds it now. @returns {Promise<any>} */
  const load = async () => (await api('GET', 'sorts')).find((/** @type {AppSort} */ x) => stockSortKeyOf(x) === stockSortKeyOf(key)) || {};
  const edit = await formChangesCheck(form, { build, seen: so, load });
  if (edit && Object.keys(edit.body).length) await api('PUT', 'sorts', { ...edit.body, ...key });
  return !!edit;
}
/**
 * Edit the data sheet of a variety (manufacturer + material + color of the spool).
 * @param {Spool} s  any spool of the variety
 * @returns {void}
 */
function varietyEdit(s) {
  if (!s) return;
  /** @type {Partial<AppSort>} */
  const so = stockSortInfo(s) || {};
  formOpenModal({
    title: `Steckbrief: ${stockSpoolTitle(s)}`,
    body: varietyFormHtml(s, so),
    /** Save the data sheet of the variety including extra fields. @returns {Promise<false|void>} */
    async onSubmit(_d, form) {
      if (!(await varietySend(s, so, form))) return false;
      toast('Steckbrief gespeichert');
      await stockRefresh();
    },
  });
  const ub = $('#sort-usage');
  if (ub) ub.addEventListener('click', () => {
    formModal.close();
    cardShowSpoolUsage(s, true, () => varietyEdit(s));
  });
  varietyLoadTdHint(s);
  varietyWireCalib(s);
  varietyWireProfile(s, so);
}
