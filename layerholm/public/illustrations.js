'use strict';
/* Layerholm – small illustrations for weighing and drying (hand-drawn SVG, purely decorative). */
// Prefix: illustrations – global names in this file are called illustrations… or ILLUSTRATIONS_… (tools/global-names.mjs checks this)

/* The drawings are fixed markup that uses only theme variables (see style.css, .il-*), so they fit light and dark mode.
   Motion exists only in CSS and only when the system does not ask for reduced motion. All drawings are decorative:
   aria-hidden, no text inside. */

/** Spool on a scale with a small display (side view). */
const ILLUSTRATIONS_WEIGH = `<svg class="il il-weigh" viewBox="0 0 240 120" aria-hidden="true" focusable="false">
  <rect class="il-fill il-soft il-edge" x="36" y="90" width="168" height="18" rx="7"/>
  <rect class="il-fill il-accent-soft il-edge" x="64" y="80" width="112" height="10" rx="4"/>
  <rect class="il-fill il-plain il-edge" x="146" y="95" width="46" height="8" rx="3"/>
  <rect class="il-bar" x="150" y="97.5" width="8" height="3" rx="1"/><rect class="il-bar il-b2" x="162" y="97.5" width="8" height="3" rx="1"/>
  <rect class="il-bar il-b3" x="174" y="97.5" width="12" height="3" rx="1"/>
  <g class="il-spool"><circle class="il-fill il-accent" cx="112" cy="48" r="32"/><circle class="il-fill il-plain" cx="112" cy="48" r="20"/>
    <circle class="il-fill il-soft" cx="112" cy="48" r="8"/></g></svg>`;

/** Drying box with a spool inside, rising warmth and moisture leaving. */
const ILLUSTRATIONS_DRY = `<svg class="il il-dry" viewBox="0 0 240 120" aria-hidden="true" focusable="false">
  <rect class="il-fill il-soft il-edge" x="50" y="36" width="140" height="68" rx="10"/>
  <rect class="il-fill il-accent-soft il-edge" x="44" y="28" width="152" height="14" rx="6"/>
  <g class="il-spool"><circle class="il-fill il-accent" cx="106" cy="74" r="24"/><circle class="il-fill il-plain" cx="106" cy="74" r="15"/>
    <circle class="il-fill il-soft" cx="106" cy="74" r="6"/></g>
  <rect class="il-fill il-plain il-edge" x="142" y="58" width="36" height="12" rx="3"/><rect class="il-bar il-b2" x="147" y="62" width="14" height="4" rx="1"/>
  <g transform="translate(84 26)"><path class="il-heat" d="M0 0q5-6 0-12t0-12"/></g>
  <g transform="translate(120 26)"><path class="il-heat il-h2" d="M0 0q5-6 0-12t0-12"/></g>
  <g transform="translate(156 26)"><path class="il-heat il-h3" d="M0 0q5-6 0-12t0-12"/></g>
  <g transform="translate(212 70)"><path class="il-drop" d="M0-6C3-1 5 1 5 3a5 5 0 0 1-10 0C-5 1-3-1 0-6z"/></g>
  <g transform="translate(222 86)"><path class="il-drop il-d2" d="M0-6C3-1 5 1 5 3a5 5 0 0 1-10 0C-5 1-3-1 0-6z"/></g></svg>`;

/** A stack of printed layers like the sign of the app, for lists with nothing in them. */
const ILLUSTRATIONS_STACK = `<svg class="il-stack" viewBox="0 0 64 64" aria-hidden="true" focusable="false"><path class="il-layer" d="M12 54H52M17 42H47"/>
  <path class="il-layer il-fresh" d="M24 30H40"/><path class="il-nozzle" d="M26 6h12v8l-4 6h-4l-4-6z"/></svg>`;

/**
 * An empty list: the drawing and a sentence (HTML). Not tied to the feature "illustrations", which is about weighing and drying.
 * page = a main page with nothing at all on it yet (the drawing is larger there); not for a filter without hits, a window or a small list.
 * @param {string} text HTML, buttons allowed
 * @param {boolean} [page]
 * @returns {string}
 */
const illustrationsEmptyHtml = (text, page = false) => `<div class="empty${page ? ' start-empty' : ''}">${ILLUSTRATIONS_STACK}<div>${text}</div></div>`;

/**
 * Small decorative drawing for a dialog; empty text when the function is switched off.
 * @param {'weigh'|'dry'} kind which drawing
 * @returns {string} HTML
 */
function illustrationsHtml(kind) {
  if (!feat('illustrations')) return '';
  return kind === 'weigh' ? ILLUSTRATIONS_WEIGH : kind === 'dry' ? ILLUSTRATIONS_DRY : '';
}
