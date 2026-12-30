'use strict';
/* Layerholm – scale calculator (feature scaling_tool, page #scaling): from actual and target dimensions or a scale 1:x, the value in percent
   for the slicer, also per axis. Calculates in the browser only, nothing goes to the network or to any printer.
   Depends on: basics.js (esc, $, $$, view, fmtNum), router.js (routerSetTitle). */
// Prefix: scaling – global names in this file are called scaling… or SCALING_… (checked by tools/global-names.mjs)

/** Divisor for percent */
const SCALING_PERCENT = 100;
/** Axes of the dimension rows: key and label */
const SCALING_AXES = [['all', 'Gesamt (gleichmäßig)'], ['x', 'Breite (X)'], ['y', 'Tiefe (Y)'], ['z', 'Höhe (Z)']];

/**
 * Read a number from an input (comma or dot). Empty or invalid: null.
 * @param {unknown} text
 * @returns {number|null}
 */
function scalingParse(text) {
  const value = Number(String(text ?? '').trim().replace(',', '.'));
  return String(text ?? '').trim() !== '' && Number.isFinite(value) ? value : null;
}
/**
 * Scaling in percent so the actual dimension becomes the target dimension.
 * @param {number|null} actual actual dimension (mm), must be above 0
 * @param {number|null} target target dimension (mm), must be above 0
 * @returns {number|null} percent or null for missing and invalid values
 */
function scalingPercentOf(actual, target) {
  if (actual === null || target === null || !(actual > 0) || !(target > 0)) return null;
  return (target / actual) * SCALING_PERCENT;
}
/**
 * Scaling in percent for a scale of 1:x (x = 87 means the model is 87 times smaller than the original).
 * @param {number|null} ratio x
 * @returns {number|null}
 */
function scalingRatioPercent(ratio) {
  return ratio !== null && ratio > 0 ? SCALING_PERCENT / ratio : null;
}
/** Percent value for display, two decimal places without superfluous zeros. @param {number} pct @returns {string} */
const scalingShow = (pct) => `${fmtNum(Math.round(pct * SCALING_PERCENT) / SCALING_PERCENT, 2)} %`;

/**
 * Value of an input field in the form.
 * @param {ParentNode} root
 * @param {string} name
 * @returns {string}
 */
function scalingField(root, name) {
  return /** @type {HTMLInputElement} */ (root.querySelector(`[name="${name}"]`)).value;
}
/**
 * One row of actual, target and result for an axis.
 * @param {string[]} axis [key, label]
 * @returns {string} HTML
 */
const scalingAxisRowHtml = ([key, label]) => `<div class="form-grid" data-css="align-items:end;margin-bottom:6px">
    <label class="field">${esc(label)}: Ist-Maß (mm)<input type="text" inputmode="decimal" name="actual_${key}" placeholder="z. B. 48"></label>
    <label class="field">Soll-Maß (mm)<input type="text" inputmode="decimal" name="target_${key}" placeholder="z. B. 50"></label>
    <div id="scaling-out-${key}" aria-live="polite"><span class="muted small">Gib beide Maße ein.</span></div></div>`;
/**
 * Result of an axis: percent for the slicer.
 * @param {number} pct
 * @returns {string} HTML
 */
const scalingResultHtml = (pct) => `<b data-css="font-size:1.25em">${esc(scalingShow(pct))}</b>
  <span class="muted small">im Slicer eintragen</span>`;
/**
 * Recalculate and show the result for the dimensions.
 * @param {ParentNode} root
 * @returns {void}
 */
function scalingUpdateAxes(root) {
  SCALING_AXES.forEach(([key]) => {
    const pct = scalingPercentOf(scalingParse(scalingField(root, `actual_${key}`)), scalingParse(scalingField(root, `target_${key}`)));
    const out = /** @type {HTMLElement} */ (root.querySelector(`#scaling-out-${key}`));
    out.innerHTML = pct === null ? '<span class="muted small">Gib beide Maße ein (über 0).</span>' : scalingResultHtml(pct);
  });
}
/**
 * Recalculate and show the result for the scale 1:x (with the model dimension when the original dimension is given).
 * @param {ParentNode} root
 * @returns {void}
 */
function scalingUpdateRatio(root) {
  const ratio = scalingParse(scalingField(root, 'ratio')), real = scalingParse(scalingField(root, 'real_mm')), pct = scalingRatioPercent(ratio);
  const size = pct !== null && real !== null && real > 0 ? fmtNum((real * pct) / SCALING_PERCENT, 2) : '';
  const model = size ? `<div class="muted small">Ein Vorbild mit ${esc(fmtNum(real, 1))} mm wird ${esc(size)} mm groß.</div>` : '';
  const hint = '<span class="muted small">Gib den Maßstab ein, zum Beispiel 87 für 1:87.</span>';
  /** @type {HTMLElement} */ (root.querySelector('#scaling-out-ratio')).innerHTML = pct === null ? hint : scalingResultHtml(pct) + model;
}
/**
 * Scale page: compare dimensions or use a scale 1:x, result in percent for the slicer.
 * @returns {void}
 */
function renderScaling() {
  routerSetTitle('Maßstab');
  view.innerHTML = `
    <p class="muted small" data-css="margin:0 2px 10px">Du willst ein Modell auf ein bestimmtes Maß bringen. Trage das Maß ein, das es jetzt hat,
      und das Maß, das es haben soll. Die Seite nennt dir die Prozent für den Slicer.
      Für nur eine Achse löst du im Slicer die Verhältnis-Sperre und trägst den Wert dieser Achse ein.</p>
    <div class="section-title"><span>Aus gemessenen Werten</span></div>
    <form class="card card-pad" id="scaling-axes" autocomplete="off">${SCALING_AXES.map(scalingAxisRowHtml).join('')}</form>
    <div class="section-title"><span>Aus einem Verhältnis</span></div>
    <form class="card card-pad" id="scaling-ratio" autocomplete="off"><div class="form-grid" data-css="align-items:end">
      <label class="field">Maßstab 1 : x<input type="text" inputmode="decimal" name="ratio" placeholder="z. B. 87"></label>
      <label class="field">Maß am Vorbild (mm), optional<input type="text" inputmode="decimal" name="real_mm" placeholder="z. B. 12000"></label></div>
      <div id="scaling-out-ratio" aria-live="polite" data-css="margin-top:8px"></div></form>`;
  const axes = $('#scaling-axes'), ratio = $('#scaling-ratio');
  [axes, ratio].forEach((form) => form.addEventListener('submit', (ev) => ev.preventDefault()));
  axes.addEventListener('input', () => scalingUpdateAxes(axes));
  ratio.addEventListener('input', () => scalingUpdateRatio(ratio));
  scalingUpdateAxes(axes);
  scalingUpdateRatio(ratio);
}
Object.assign(ROUTES, { scaling: renderScaling });
