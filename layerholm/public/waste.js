'use strict';
/* Layerholm – flush and prime tower (feature "waste"): the values of a print, the fields to type them, the card of the overview and
   the reviews, and looking up older prints. Both are parts of the booked grams. Depends on: basics.js, pages.js, feature-switches.js.
   Classic script: all top-level names are global. */
// Prefix: waste – global names in this file are called waste… or WASTE_… (tools/global-names.mjs checks this)

/** How often the look-up of older prints asks for its state (ms). */
const WASTE_POLL_MS = 1000;

/** Grams and euros of the known positions of a print. @param {any[]} items */
function wasteSums(items) {
  const known = items.filter((i) => i.flush_g !== null && i.flush_g !== undefined);
  /** Sum over the known positions. */
  const add = (/** @type {(i: any) => number} */ f) => known.reduce((s, i) => s + f(i), 0);
  const flush = add((i) => i.flush_g), tower = add((i) => i.tower_g);
  return { known, flush, tower, grams: add((i) => i.grams), eur: add((i) => (i.grams > 0 ? (i.cost * (i.flush_g + i.tower_g)) / i.grams : 0)) };
}

/**
 * The line of a print: part, waste and what it cost, or "not known".
 * @param {any} p print with items
 * @returns {string} HTML
 */
function wastePrintHtml(p) {
  if (!feat('waste') || !p.items.length) return '';
  const s = wasteSums(p.items);
  if (!s.known.length) return '<p class="muted small" data-waste-line>Spülung und Wischturm: nicht bekannt</p>';
  const waste = s.flush + s.tower;
  const marks = [s.known.some((i) => i.waste_source === 'hand') ? 'von Hand' : '',
    s.known.some((i) => i.waste_source === 'estimate') || (!p.success && !p.unrated) ? 'geschätzt' : '', // an open outcome is no failure
    s.known.length < p.items.length ? 'bei einem Teil der Rollen nicht bekannt' : ''].filter(Boolean);
  return `<p class="small" data-waste-line>${fmtNum(s.grams - waste, 1)} g Teil, ${fmtNum(waste, 1)} g Abfall (Spülung ${fmtNum(s.flush, 1)} g, Wischturm ${
    fmtNum(s.tower, 1)} g), ${fmtEur(s.eur)}${marks.length ? ` <span class="muted">(${marks.join(', ')})</span>` : ''}</p>`;
}

/** A stored value as text of a field. @param {number|null|undefined} n */
const wasteText = (n) => (n === null || n === undefined ? '' : String(n).replace('.', ','));

/**
 * Two fields for flush and tower of a booked position (print window).
 * @param {any} i position
 * @returns {string} HTML
 */
function wasteFieldsHtml(i) {
  if (!feat('waste')) return '';
  /** One labelled field. */
  const field = (/** @type {string} */ kind, /** @type {string} */ label, /** @type {number|null} */ value) => `<label class="small">${label} <input type="text" inputmode="decimal"
    size="5" data-waste="${kind}" data-item="${i.id}" data-orig="${wasteText(value)}" value="${wasteText(value)}"> g</label>`;
  return `<span class="pi-g" data-css="flex-wrap:wrap;gap:8px">${field('flush_g', 'Spülung', i.flush_g)}${field('tower_g', 'Wischturm', i.tower_g)}</span>`;
}

/** The changed fields of the print window: one entry per position with both values. @returns {Array<Record<string, any>>} */
function wasteChanged() {
  /** @type {Map<string, { entry: Record<string, any>, changed: boolean }>} */
  const byItem = new Map();
  for (const input of /** @type {HTMLInputElement[]} */ ($$('#modal [data-waste]'))) {
    const id = String(input.dataset.item);
    const row = byItem.get(id) || { entry: { id: Number(id) }, changed: false };
    const text = input.value.trim();
    row.entry[String(input.dataset.waste)] = text ? typedNumber(text) ?? text : ''; // unreadable text goes to the server, which says so
    row.changed = row.changed || text !== input.dataset.orig;
    byItem.set(id, row);
  }
  return [...byItem.values()].filter((r) => r.changed).map((r) => r.entry);
}

/** Fields of a filament row of the form "Druck erfassen". @param {Record<string, any>} it @param {number} i @returns {string} HTML */
function wasteFormHtml(it, i) {
  if (!feat('waste')) return '';
  /** One labelled field. */
  const field = (/** @type {string} */ k, /** @type {string} */ label) => `<label class="field">${label} (g)<input type="text" inputmode="decimal" data-i="${i}" data-k="${k}"
    value="${esc(it[k] || '')}" placeholder="optional"></label>`;
  return `${field('flush_g', 'Spülung')}${field('tower_g', 'Wischturm')}`;
}

/** What a filament row sends: typed values and the filament number of the file. @param {Record<string, any>} it */
function wasteItemBody(it) {
  /** One typed field as part of the body. */
  const typed = (/** @type {'flush_g'|'tower_g'} */ k) => (String(it[k] || '').trim() ? { [k]: typedNumber(it[k]) ?? it[k] } : {});
  return { ...typed('flush_g'), ...typed('tower_g'), ...(it.f?.id ? { filament: it.f.id } : {}) };
}

/** A table of name, grams, euros and share. @param {string} title @param {any[]} rows @returns {string} HTML */
function wasteTableHtml(title, rows) {
  if (!rows.length) return '';
  return `<div class="small" data-css="margin-top:8px"><b>${title}</b></div><table class="tbl">${rows.map((r) => `<tr><td>${esc(r.name)}</td><td>${
    fmtNum(r.waste_g, 1)} g</td><td>${fmtEur(r.eur)}</td><td>${fmtPct(fmtNum(r.share_pct, 1))}</td></tr>`).join('')}</table>`;
}

/** Month YYYY-MM as MM.YYYY. @param {string} m */
const wasteMonth = (m) => m.split('-').reverse().join('.');

/**
 * Card of a period: total, months, printers, materials; "bei x von y Drucken bekannt".
 * @param {any} w report of the server (undefined = feature off)
 * @param {{ scan?: boolean }} [opts] scan = offer the look-up of older prints
 * @returns {string} HTML
 */
function wasteCardHtml(w, { scan = false } = {}) {
  if (!w || !feat('waste')) return '';
  const total = w.known_prints || w.waste_g
    ? `<div class="big">${fmtNum(w.waste_g, 1)} g · ${fmtEur(w.eur)}</div><div class="muted small">${fmtPct(fmtNum(w.share_pct, 1))} vom Verbrauch der bekannten Drucke · Spülung ${
      fmtNum(w.flush_g, 1)} g · Wischturm ${fmtNum(w.tower_g, 1)} g</div>` : '<div class="muted">nicht bekannt</div>';
  return `<div class="card card-pad" data-css="margin-bottom:10px" data-waste-card><b>Spülung und Wischturm</b>${total}
    <div class="muted small">Bekannt bei ${fmtNum(w.known_prints, 0)} von ${counted(w.prints, 'Druck', 'Drucken')}. Stützen gehören zum Teil. ⚠ Ungeprüft mit echten Druckern.</div>
    ${wasteTableHtml('Je Monat', w.months.map((/** @type {any} */ m) => ({ ...m, name: wasteMonth(m.name) })))}${wasteTableHtml('Je Drucker', w.printers)}${
  wasteTableHtml('Je Material', w.materials)}${scan && !viewerOnly() ? wasteScanHtml() : ''}</div>`;
}

/** Button and state of the look-up of older prints. @returns {string} HTML */
const wasteScanHtml = () => `<div class="btn-row" data-css="margin-top:8px"><button type="button" class="btn sm" id="waste-scan">Alte Drucke nachrechnen</button>
  <button type="button" class="btn sm" id="waste-stop" hidden>Abbrechen</button></div><div class="small muted" id="waste-state" role="status"></div>`;

/** Text of the state of a look-up. @param {any} s */
function wasteStateText(s) {
  if (s.running) return `${s.done} von ${s.total} Druckdateien gelesen`;
  if (!s.total) return 'Zu keinem offenen Druck liegt noch eine Druckdatei vor.';
  const end = s.cancelled ? 'Abgebrochen' : 'Fertig';
  return `${end}: ${s.found} von ${counted(s.done, 'Druck', 'Drucken')} ergänzt.${s.more ? ' Es gibt noch mehr, tippe noch einmal.' : ''}`;
}

/** Ask for the state until the look-up ends. @param {any} s @param {() => void} done */
async function wasteFollow(s, done) {
  const state = $('#waste-state'), stop = $('#waste-stop');
  if (!state || !stop) return; // page left
  state.textContent = wasteStateText(s);
  stop.hidden = !s.running;
  if (!s.running) { if (s.found) done(); return; }
  await new Promise((resolve) => { setTimeout(resolve, WASTE_POLL_MS); });
  try { await wasteFollow(await api('GET', 'waste/scan'), done); } catch (e) { fail(e); }
}

/** Wire the look-up buttons; done runs when prints were filled in (the page draws itself again). @param {() => void} done */
function wasteWireScan(done) {
  $('#waste-scan')?.addEventListener('click', (ev) => withBusy(/** @type {HTMLButtonElement} */ (ev.target),
    async () => { await wasteFollow(await api('POST', 'waste/scan', {}), done); }));
  $('#waste-stop')?.addEventListener('click', (ev) => withBusy(/** @type {HTMLButtonElement} */ (ev.target),
    async () => { await api('DELETE', 'waste/scan'); }));
}

/** Card of the month review (no names): grams as the big number. @param {any} w @returns {{ id: string, title: string, big: string, lines: string[] }|null} */
function wasteReviewCard(w) {
  if (!w || !w.known_prints) return null;
  return { id: 'waste', title: 'Spülung und Wischturm', big: fmtWeight(w.waste_g, 1), lines: [`Spülung ${fmtNum(w.flush_g, 1)} g`, `Wischturm ${fmtNum(w.tower_g, 1)} g`,
    `${fmtEur(w.eur)} · ${fmtNum(w.share_pct, 1)} % vom Verbrauch`, `bekannt bei ${w.known_prints} von ${counted(w.prints, 'Druck', 'Drucken')}`] };
}
