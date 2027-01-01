// @ts-check
/* Layerholm – filament with two or three colors. The first color is color_hex and the only one the app calculates with; the further ones
   (spools.more_colors, "#aabbcc,#ddeeff") only change how a roll or variety looks: color dot, drawings, and the fields of the forms.
   Provides: moreColors, colorFill, spoolDot, spoolPaint, spoolSvgPaint, moreColorsHtml, moreColorsSet, moreColorsValid.
   Depends on: basics.js (esc, cssCol, normHex, dot, HEX_RE), stock-basics.js. */
'use strict';

const MORE_COLORS_LIMIT = 2;
const COLOR_RGB_CHARS = 7; // "#rrggbb" without the opacity
const COLOR_WHOLE_PERCENT = 100;

/** Further colors of a stored value as color codes. @param {string|null|undefined} more @returns {string[]} */
const moreColors = (more) => String(more || '').split(',').map(normHex).filter(Boolean).slice(0, MORE_COLORS_LIMIT);

/** Has one of the codes an opacity below full? @param {string[]} colors */
const colorsSeeThrough = (colors) => colors.some((c) => /^#[0-9a-f]{8}$/i.test(c));

/**
 * CSS background of a color area: the color itself, with further colors split into two or three equal fields.
 * @param {string} first CSS color of the first field
 * @param {string|null|undefined} more further colors as stored
 * @returns {string} value of the property "background"
 */
function colorFill(first, more) {
  const colors = [cssCol(first), ...moreColors(more)];
  if (colors.length === 1) return colors[0];
  const share = COLOR_WHOLE_PERCENT / colors.length;
  const split = `conic-gradient(${colors.map((c, i) => `${c} ${i * share}% ${(i + 1) * share}%`).join(', ')})`;
  return colorsSeeThrough(colors) ? `${split}, repeating-conic-gradient(#c8ccd1 0 25%, #ffffff 0 50%) 50% / 8px 8px` : split;
}

/** Color dot of a roll or of anything that carries its fields. @param {Record<string, any>} s @param {string} [cls] @returns {string} HTML */
const spoolDot = (s, cls = '') => dot(s.color, cls, s.color_hex, s.more_colors);

/** All colors of a drawn roll as one value for the drawing functions. @param {string} first @param {string|null|undefined} more */
const spoolPaint = (first, more) => [first, ...moreColors(more)].join(',');

/**
 * How a shape of a drawing is filled: one color by style, several as horizontal bands of a gradient.
 * @param {string} uid prefix of the drawing, so that the name of the gradient is unique per drawing
 * @param {string} paint one color, or several separated by commas (spoolPaint)
 * @returns {{ defs: string, attr: string }|null} null for one color (the drawing fills it itself), else the gradient and the attribute that uses it
 */
function spoolSvgPaint(uid, paint) {
  const colors = String(paint).split(',').map((c) => cssCol(c.slice(0, COLOR_RGB_CHARS)));
  if (colors.length === 1) return null;
  const id = `${uid}-sc-${colors.join('').replace(/[^0-9a-z]/gi, '')}`;
  const stops = colors.map((c, i) => `<stop offset="${i / colors.length}" stop-color="${c}"/><stop offset="${(i + 1) / colors.length}" stop-color="${c}"/>`);
  return { defs: `<linearGradient id="${id}" x1="0" y1="0" x2="0" y2="1">${stops.join('')}</linearGradient>`, attr: `fill="url(#${id})"` };
}

/* ---------- Fields of the further colors in the forms ---------- */

/** One further color: picker, code, remove. @param {string} value @returns {string} HTML */
const moreColorRowHtml = (value) => `<span class="hexrow more-row" data-morerow><input type="color" data-morepick aria-label="Weitere Farbe wählen" value="${
  esc(normHex(value).slice(0, COLOR_RGB_CHARS) || '#888888')}"><input type="text" data-moretext value="${esc(value)}" placeholder="#RRGGBB" maxlength="9" autocomplete="off"
  spellcheck="false" aria-label="Farbcode der weiteren Farbe"><button type="button" class="btn sm" data-moredel aria-label="Weitere Farbe entfernen">×</button></span>`;

/**
 * Fields for up to two further colors under the color code; without any only the button. The hidden field holds the value to save.
 * @param {string|null|undefined} value stored value
 * @param {string} attr attributes of the hidden field (name="…" or data-…)
 * @returns {string} HTML
 */
function moreColorsHtml(value, attr) {
  const list = String(value || '').split(',').filter(Boolean);
  return `<div class="more-colors"><input type="hidden" ${attr} data-morevalue value="${esc(value || '')}">${list.map(moreColorRowHtml).join('')}
    <button type="button" class="btn sm" data-moreadd${list.length >= MORE_COLORS_LIMIT ? ' hidden' : ''}>+ Weitere Farbe</button></div>`;
}

/** Take the rows over into the hidden field and show the button while there is room. @param {Element} box */
function moreColorsTake(box) {
  const hidden = /** @type {HTMLInputElement} */ (box.querySelector('[data-morevalue]'));
  const rows = [...box.querySelectorAll('[data-moretext]')];
  const value = rows.map((t) => /** @type {HTMLInputElement} */ (t).value.trim()).filter(Boolean).join(',');
  /** @type {HTMLElement} */ (box.querySelector('[data-moreadd]')).hidden = rows.length >= MORE_COLORS_LIMIT;
  if (hidden.value === value) return;
  hidden.value = value;
  hidden.dispatchEvent(new Event('input', { bubbles: true }));
}

/** Put a value into the fields, e.g. from the filament database. @param {ParentNode} root @param {string} value */
function moreColorsSet(root, value) {
  const box = root.querySelector('.more-colors');
  if (!box) return;
  box.querySelectorAll('[data-morerow]').forEach((row) => row.remove());
  const add = /** @type {HTMLElement} */ (box.querySelector('[data-moreadd]'));
  value.split(',').filter(Boolean).slice(0, MORE_COLORS_LIMIT).forEach((c) => add.insertAdjacentHTML('beforebegin', moreColorRowHtml(c)));
  moreColorsTake(box);
}

/** Are all further codes readable? @param {string|null|undefined} value */
const moreColorsValid = (value) => String(value || '').split(',').filter(Boolean).every((c) => HEX_RE.test(c.trim()));

/** Add or remove a row on a click. @param {Event} ev */
function moreColorsClick(ev) {
  const button = /** @type {Element} */ (ev.target).closest?.('[data-moreadd], [data-moredel]');
  const box = button?.closest('.more-colors');
  if (!button || !box) return;
  if (button.matches('[data-moredel]')) button.closest('[data-morerow]')?.remove();
  else {
    button.insertAdjacentHTML('beforebegin', moreColorRowHtml(''));
    /** @type {HTMLElement} */ (button.previousElementSibling?.querySelector('[data-moretext]')).focus();
  }
  moreColorsTake(box);
}

/** Picker and code of a row follow each other. @param {Event} ev */
function moreColorsTyped(ev) {
  const el = /** @type {HTMLInputElement} */ (ev.target);
  if (!el.matches?.('[data-morepick], [data-moretext]')) return;
  const row = /** @type {Element} */ (el.closest('[data-morerow]'));
  if (el.matches('[data-morepick]')) /** @type {HTMLInputElement} */ (row.querySelector('[data-moretext]')).value = el.value.toLowerCase();
  else if (normHex(el.value)) /** @type {HTMLInputElement} */ (row.querySelector('[data-morepick]')).value = normHex(el.value).slice(0, COLOR_RGB_CHARS);
  moreColorsTake(/** @type {Element} */ (el.closest('.more-colors')));
}

document.addEventListener('click', moreColorsClick);
document.addEventListener('input', moreColorsTyped);
document.addEventListener('change', moreColorsTyped);
