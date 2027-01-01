/* Layerholm – “Leave out a failed part” (feature “skip_objects”): button on the printer page while a print runs, window with the plate seen
   from above (tap a part) and the list, a question before anything is sent. Server: lib/printers/skip-objects.js.
   Provides: skipOfferHtml.
   Depends on: basics.js (esc, api, $, $$, toast, fail), feature-switches.js (feat, viewerOnly), forms.js (formOpenModal).
   Classic script: all top-level names are global – do not rename. */
// Prefix: skip – global names in this file are called skip… or SKIP_… (tools/global-names.mjs checks this)

/** Interfaces that have a way to leave a single part out */
const SKIP_IFACES = ['bambu', 'moonraker'];
/** Numbers on the parts: this share of the longer side of the view; rounded corners: this share of that */
const SKIP_FONT_SHARE = 16, SKIP_CORNER_SHARE = 3;

/**
 * The offer on the printer page: only while a print runs.
 * @param {PrinterListItem|undefined} printer
 * @returns {string} HTML (empty when there is nothing to offer)
 */
function skipOfferHtml(printer) {
  const pr = /** @type {any} */ (printer);
  if (!pr || pr.sample || !feat('skip_objects') || viewerOnly() || !['RUNNING', 'PAUSE'].includes(pr.state)) return '';
  if (!SKIP_IFACES.includes(pr.iface)) return '<p class="muted small" data-css="margin-top:8px">Teil abwählen kann dein Drucker nicht.</p>';
  return `<div class="btn-row" data-css="margin-top:12px"><button type="button" class="btn sm" data-skipopen="${pr.id}">${
    iconHtml('scissors')} Misslungenes Teil abwählen …</button></div>`;
}

/** Shape of one part in the top view: its outline, else its box. @param {any} part @param {number} n number shown on it @param {number} size font size @returns {string} */
function skipShapeHtml(part, n, size) {
  const [x0, y0, x1, y1] = part.box;
  const shape = part.polygon ? `<polygon points="${part.polygon.map((p) => p.join(',')).join(' ')}"/>`
    : `<rect x="${x0}" y="${y0}" width="${x1 - x0}" height="${y1 - y0}" rx="${size / SKIP_CORNER_SHARE}"/>`;
  return `<g class="skip-part${part.done ? ' done' : ''}" data-skippart="${esc(part.key)}">${shape}<text x="${(x0 + x1) / 2}" y="${(y0 + y1) / 2}"
    font-size="${size}">${n}</text></g>`;
}

/** The plate seen from above. @param {{ parts: any[], view: number[] }} plate @returns {string} SVG */
function skipPlateHtml({ parts, view: box }) {
  const [, , width, height] = box, size = Math.max(width, height) / SKIP_FONT_SHARE;
  return `<svg class="skip-plate" viewBox="${box.join(' ')}" role="img" aria-label="Draufsicht der Platte">${parts.map((p, i) => skipShapeHtml(p, i + 1, size)).join('')}</svg>`;
}

/** The same parts as a list with boxes to tick. @param {any[]} parts @returns {string} HTML */
const skipListHtml = (parts) => `<div class="skip-list">${parts.map((p, i) => `<label class="skip-row${p.done ? ' muted' : ''}"><input type="checkbox" value="${esc(p.key)}"${
  p.done ? ' checked disabled' : ''}> <span>${i + 1}. ${esc(p.name)}${p.done ? ' <span class="small">(schon abgewählt)</span>' : ''}</span></label>`).join('')}</div>`;

/** Keys ticked now, without those already left out. @returns {string[]} */
const skipTicked = () => $$('#modal .skip-list input:checked:not(:disabled)').map((i) => /** @type {HTMLInputElement} */ (i).value);

/** A tap on a part in the picture ticks it in the list, and the other way round. @returns {void} */
function skipWireWindow() {
  /** Colour the ticked parts. */
  const paint = () => {
    const on = new Set(skipTicked());
    $$('#modal [data-skippart]').forEach((g) => g.classList.toggle('on', on.has(g.getAttribute('data-skippart') || '')));
  };
  $$('#modal .skip-list input').forEach((i) => i.addEventListener('change', paint));
  $$('#modal [data-skippart]').forEach((g) => g.addEventListener('click', () => {
    const box = /** @type {HTMLInputElement|undefined} */ ($$('#modal .skip-list input').find((i) => /** @type {HTMLInputElement} */ (i).value
      === g.getAttribute('data-skippart')));
    if (!box || box.disabled) return;
    box.checked = !box.checked;
    paint();
  }));
}

/**
 * Ask, send, say what the printer confirmed.
 * @param {number} id printer
 * @param {any} state answer of GET printer/skip
 * @returns {Promise<boolean|void>} false = the window stays open
 */
async function skipSend(id, state) {
  const parts = skipTicked();
  if (!parts.length) { toast('Wähle zuerst ein Teil.'); return false; }
  const names = state.parts.filter((p) => parts.includes(p.key)).map((p) => `„${p.name}“`).join(', ');
  if (!confirm(`${state.printer}: ${names} nicht weiterdrucken?\n\nDas lässt sich nicht rückgängig machen.`)) return false;
  const r = await api('POST', 'printer/skip', { id, job: state.job, parts, confirm: true });
  if (r.open.length) toast(`Nicht bestätigt: ${r.open.join(', ')}. Schau am Drucker nach.`);
  else toast(`Abgewählt: ${r.done.join(', ')}`);
}

/** "Ok" of the window that only says why there is nothing to do: close it. @returns {Promise<void>} */
const skipNothing = async () => {};

/** The window with the parts of the running print, or why there are none. @param {number} id printer @returns {Promise<void>} */
async function skipWindow(id) {
  const state = await api('GET', `printer/skip?id=${id}`);
  if (state.refusal) {
    formOpenModal({ title: 'Teil abwählen', body: `<p>${esc(state.refusal)}</p>`, submitLabel: 'Ok', onSubmit: skipNothing });
    return;
  }
  formOpenModal({ title: `Teil abwählen: ${state.printer}`, submitLabel: 'Abwählen', onSubmit: () => skipSend(id, state),
    body: `<p class="muted small" data-css="margin-top:0">Tipp auf das misslungene Teil. Der Rest druckt weiter.</p>${skipPlateHtml(state)}${skipListHtml(state.parts)}` });
  skipWireWindow();
}

document.addEventListener('click', (e) => {
  const button = /** @type {HTMLElement|null} */ (/** @type {Element} */ (e.target).closest?.('[data-skipopen]'));
  if (!button || button.dataset.busy) return;
  button.dataset.busy = '1';
  skipWindow(Number(button.dataset.skipopen)).catch(fail).finally(() => { delete button.dataset.busy; });
});
