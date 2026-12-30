'use strict';
/* Layerholm – dashboard („Startübersicht“) (feature "overview", server: lib/core/glance.js), also selectable as start page.
   The tiles are listed in GLANCE_TITLES below and in GLANCE_TILES of the server.
   The server only delivers tiles whose feature is on and which the role may see. Order and selection apply per user. */
// Prefix: glance – global names in this file are called glance… or GLANCE_… (tools/global-names.mjs checks this)

/**
 * Response of GET glance.
 * @typedef {{ available: string[], layout: { order: string[], hidden: string[] }, tiles: Record<string, any> }} GlanceData
 */
/** Names of the tiles (keys as on the server) */
const GLANCE_TITLES = {
  waiting: 'Wartet auf dich',
  printers: 'Drucker', low_spools: 'Rollen fast leer', reorders: 'Nachbestellen', maintenance: 'Wartung', wishes: 'Druckwünsche',
  finished_low: 'Fertige Teile',
  appointments: 'Termine', queue: 'Warteschlange', stock_total: 'Lager', humidity: 'Trockenbox', scale: 'Waage', last_print: 'Letzter Druck',
  what_costs: 'Was kostet das?', next_print: 'Nächster Druck',
};
/** Drawing of each tile: the one of its page */
const GLANCE_ICONS = {
  waiting: 'waiting', printers: 'printer', low_spools: 'stock', reorders: 'purchase', maintenance: 'maintenance', wishes: 'wishes', finished_low: 'products',
  appointments: 'calendar', queue: 'queue', stock_total: 'stock', humidity: 'drop', scale: 'balance', last_print: 'printer', what_costs: 'calculator', next_print: 'next',
};
/** Target when tapping the title */
const GLANCE_LINKS = {
  waiting: '#waiting',
  printers: '#printer', low_spools: '#stock', reorders: '#purchase', maintenance: '#maintenance', wishes: '#wishes', appointments: '#calendar', queue: '#queue',
  finished_low: '#products',
  stock_total: '#stock', humidity: '#humidity', scale: '#stock', last_print: '#printer?t=history', what_costs: '',
  next_print: '#queue',
};
const GLANCE_DATE_CHARS = 10, GLANCE_MIN_PER_H = 60, GLANCE_GAP_PX = 10;
/** Own selection is being edited? */
let glanceEditing = false;

/**
 * Minutes as „1 h 20 min“.
 * @param {number|null} min
 * @returns {string}
 */
const glanceMinutes = (min) => (min === null || min === undefined ? '' : min >= GLANCE_MIN_PER_H ? `${Math.floor(min / GLANCE_MIN_PER_H)} h ${min % GLANCE_MIN_PER_H} min`
  : `${min} min`);
/**
 * Tile with title and content; the title leads to the matching page.
 * @param {string} id key of the tile
 * @param {string} content HTML
 * @returns {string} HTML
 */
function glanceTile(id, content) {
  const title = GLANCE_TITLES[id] || id, href = GLANCE_LINKS[id];
  return `<section class="card card-pad glance-tile" data-tile="${id}" aria-label="${esc(title)}"><div class="section-title" data-css="margin-top:0">
    <span>${iconHtml(GLANCE_ICONS[id] || '')} ${href && !routeOff(href.slice(1)) ? `<a href="${href}">${title}</a>` : title}</span></div>${content}</section>`;
}
/**
 * Row with name on the left and value on the right.
 * @param {string} left HTML
 * @param {string} right HTML
 * @param {string} [to]
 * @returns {string} HTML
 */
const glanceRow = (left, right, to = '') => {
  const href = to && !routeOff(to.slice(1).split('?')[0]) ? to : '';
  return `<${href ? `a href="${href}"` : 'div'} class="item${href ? ' pick' : ''}"><span class="grow">${left}</span>${right}</${href ? 'a' : 'div'}>`;
};
/** Notice „all good“ or „empty“. @param {string} text @param {boolean} [good] @returns {string} HTML */
const glanceNote = (text, good = false) => `<div class="small ${good ? 'good-txt' : 'muted'}">${good ? '✓ ' : ''}${text}</div>`;

/** Spools nobody entered a remainder for: the tile must not look complete without them. @param {number} n @param {string} effect @returns {string} HTML */
const glanceNoRest = (n, effect) => (n ? glanceNote(`${n} ${plural(n, 'Rolle', 'Rollen')} ohne eingetragenen Rest, ${effect}.`) : '');

/** Note slip and due maintenance (printer-notices.js), values from Home Assistant (printer-sensors.js). @param {any} p printer @returns {string} HTML */
const glanceNotices = (p) => [pnoteMemoText(p.memo), pnoteOverdueText(p.overdue)].filter(Boolean).map((t) => `<div class="line2">${esc(t)}</div>`).join('')
  + psenseBoxHtml(p.id);

/** @type {Record<string, (d: any) => string>} content per tile */
const GLANCE_BODY = {
  /** First entries of „Wartet auf dich“ and the way to the rest. @param {any} d */
  waiting: (d) => {
    const failed = d.failed?.length ? glanceNote(`Nicht geladen: ${d.failed.map(esc).join(', ')}`) : '';
    if (!d.items.length) return failed + glanceNote('Gerade wartet nichts auf dich.', !failed);
    return d.items.map(waitingRowHtml).join('') + (d.count > d.items.length ? `<a class="btn block" href="#waiting">Alle ${d.count} zeigen</a>` : '') + failed;
  },
  printers: (d) => (d.items.length ? d.items.map((p) => glanceRow(`<b>${esc(p.name)}</b><div class="line2">${esc(p.defect ? 'Defekt' : p.locked ? `Gesperrt: ${p.locked.reason}`
    : p.silent ? 'Keine Daten, Seriennummer prüfen'
      : p.state_label || (p.connected ? 'Bereit' : 'Nicht verbunden'))}${p.percent !== null && p.percent !== undefined ? ` · ${fmtNum(p.percent, 0)} %` : ''}${p.remaining_min
    ? ` · noch ${glanceMinutes(p.remaining_min)}` : ''}</div>${glanceNotices(p)}`, '', '#printer')).join('') : glanceNote('Kein Drucker eingerichtet.')),
  low_spools: (d) => (d.count ? d.items.map((r) => `<a class="item pick" href="#spool?id=${r.id}">${dot('', 'sm', r.color_hex || '')}<span class="grow">${esc(r.label)}</span>
    <b class="${r.rest <= 0 ? 'bad-txt' : 'warn-txt'}">${fmtNum(r.rest, 1)} g</b></a>`).join('') + (d.count > d.items.length ? glanceNote(`… und ${d.count -
      d.items.length} weitere`) : '')
    : glanceNote(`Keine Rolle unter ${d.limit} g`, true)) + glanceNoRest(d.unknown, 'hier nicht geprüft'),
  reorders: (d) => (d.count ? d.items.map((i) => glanceRow(`${dot('', 'sm', i.color_hex || '')} ${esc(i.label)}<div class="line2">${esc(i.reason)}</div>`,
    `<b>${i.need}×</b>`, '#purchase')).join('')
    + (d.count > d.items.length ? glanceNote(`… und ${d.count - d.items.length} weitere`) : '') : glanceNote('Nichts nachzubestellen', true)),
  finished_low: (d) => (d.count ? d.items.map((i) => glanceRow(`${dot('', 'sm', i.color_hex || '')} ${esc(i.label)}`,
    `<b class="warn-txt">frei ${i.free} von ${i.min}</b>`, '#products')).join('') : glanceNote('Alles über dem Mindestbestand', true)),
  maintenance: (d) => (d.count ? d.items.map((t) => glanceRow(`${esc(t.title)}<div class="line2">${esc(t.printer)}</div>`, '', '#maintenance')).join('') :
    glanceNote('Nichts fällig', true)),
  /** Wishes waiting (the number in the menu) and not yet accepted; "Nur ansehen" can do neither and gets no number. */
  wishes: (d) => {
    if (wishViewer()) return '<a class="btn block" href="#wishes">Wünsche ansehen</a>';
    const parts = [d.waiting && wishBadgeAllowed() ? `Neu für dich: ${d.waiting}` : '', d.count ? `${d.count} noch nicht angenommen` : ''];
    const text = parts.filter(Boolean).join(' · ');
    return text ? `<a class="btn block" href="#wishes">${text} · ansehen</a>` : glanceNote('Kein Wunsch wartet auf eine Antwort.');
  },
  appointments: (d) => (d.today.length + d.week.length ? [...d.today.map((p) => glanceRow(`<b>${esc(p.name)}</b>`, '<span class="pill">heute</span>', `#projects`)),
    ...d.week.map((p) => glanceRow(esc(p.name), `<span class="small muted">${fmtDate(p.date)}</span>`, `#projects`))].join('') :
      glanceNote('Heute und diese Woche steht nichts an.')),
  queue: (d) => (d.count ? `<div class="small"><b>${d.count}</b> offen${d.hours ? ` · ${pagesFmtHours(d.hours)} Druckzeit` : ''}</div>${
    d.items.map((q) => glanceRow(esc(q.name),
    q.qty > 1 ? `<span class="small muted">${q.qty}×</span>` : '', '#queue')).join('')}` : glanceNote('Die Warteschlange ist leer.')),
  stock_total: (d) => `<div class="stats-row" data-css="margin-bottom:0"><div class="stat"><b>${d.count}</b><span>${plural(d.count, 'Rolle', 'Rollen')}</span></div><div
    class="stat"><b>${fmtWeight(d.rest_g)}</b>
    <span>Rest</span></div><div class="stat"><b>${fmtEur(d.value)}</b><span>Wert</span></div></div>${glanceNoRest(d.unknown, 'beim Rest nicht mitgerechnet')}`,
  humidity: (d) => (d.items.length ? d.items.map((s) => glanceRow(esc(s.location), s.rh === null ? '<span class="small muted">kein Wert</span>'
    : `<b class="${s.over ? 'bad-txt' : ''}">${fmtNum(s.rh, 0)} %</b>`)).join('') : glanceNote('Kein Feuchte-Sensor eingerichtet.')),
  scale: (d) => (d.items.length ? d.items.map((m) => glanceRow(`${esc(m.label || 'Ohne Rolle')}<div class="line2">${fmtDateTime(m.ts)}</div>`,
    `<b>${fmtNum(m.net ?? m.grams, 1)} g</b>`, m.spool_id ? `#spool?id=${m.spool_id}` : '')).join('') : glanceNote('Noch keine Messung.')),
  last_print: (p) => (p.print ? glanceRow(`<b>${esc(p.print.name)}</b><div class="line2">${fmtDate(p.print.date.slice(0, GLANCE_DATE_CHARS))} · ${fmtNum(p.print.grams,
    0)} g · ${pagesFmtDur(
    p.print.duration_s)}${p.print.unrated ? ' · noch nicht bewertet' : p.print.success ? '' : ' · Fehldruck'}</div>`,
    `<span class="price">${fmtEur(p.print.cost_total)}</span>`, `#prints?id=${p.print.id}`) :
      glanceNote('Noch kein Druck erfasst.')),
  what_costs: () => '<button type="button" class="btn primary block" id="glance-what-costs">Kosten für einen Freund ausrechnen</button>',
  next_print: () => '<div data-np-box></div>', // filled by next-print.js
};
/**
 * Content of a tile; an error on the server only empties this tile.
 * @param {string} id
 * @param {any} data
 * @returns {string} HTML
 */
function glanceTileHtml(id, data) {
  if (!GLANCE_BODY[id]) return '';
  return glanceTile(id, data && data.error ? glanceNote('Gerade nicht verfügbar.') : GLANCE_BODY[id](data || {}));
}
/** Source in „Wartet auf dich“ → the tile that would list the same entries, and how many the tile speaks of. */
const GLANCE_REPEATS = {
  wishes: { source: 'wishes', count: (/** @type {any} */ d) => d.waiting },
  maintenance: { source: 'maintenance', count: (/** @type {any} */ d) => d.count },
  reorders: { source: 'reorders', count: (/** @type {any} */ d) => d.count },
};
/**
 * Tiles without the ones that only repeat „Wartet auf dich“: it shows that tile's entries, all of them.
 * @param {string[]} ids tiles to show
 * @param {Record<string, any>} tiles data per tile
 * @returns {string[]}
 */
function glanceWithoutRepeats(ids, tiles) {
  const items = ids.includes('waiting') ? tiles.waiting?.items || [] : [];
  return ids.filter((id) => {
    const rule = GLANCE_REPEATS[id];
    if (!rule) return true;
    const named = items.filter((/** @type {any} */ i) => i.source === rule.source).length;
    return !named || named < (rule.count(tiles[id]) || 0);
  });
}
/**
 * One row in edit mode: show yes/no, up, down.
 * @param {string} id
 * @param {number} index
 * @param {GlanceData} d
 * @returns {string} HTML
 */
function glanceEditRow(id, index, d) {
  const title = esc(GLANCE_TITLES[id] || id), last = d.layout.order.length - 1;
  return `<li class="item glance-edit-row" data-tile="${id}"><label class="grow"><input type="checkbox" data-glance-show="${id}"${d.layout.hidden.includes(id) ? '' : ' checked'}>
    <span>${title}</span></label>
    <button type="button" class="icon-btn" data-glance-move="${id}" data-dir="-1" aria-label="${title} nach oben"${index === 0 ? ' disabled' : ''}>↑</button>
    <button type="button" class="icon-btn" data-glance-move="${id}" data-dir="1" aria-label="${title} nach unten"${index === last ? ' disabled' : ''}>↓</button></li>`;
}
/**
 * Edit view: all allowed tiles as a list.
 * @param {GlanceData} d
 * @returns {string} HTML
 */
const glanceEditHtml = (d) => `<div class="card card-pad"><p class="small muted" data-css="margin-top:0">Wähle, welche Kacheln du siehst, und schiebe sie mit den Pfeilen
  an ihren Platz.
  Das gilt nur für dein Konto.</p><ul class="glance-edit" aria-label="Kacheln">${d.layout.order.map((id, i) => glanceEditRow(id, i, d)).join('')}</ul>
  <button type="button" class="btn primary block" id="glance-done">Fertig</button></div>`;
/**
 * Save the selection and redraw the page.
 * @param {{ order: string[], hidden: string[] }} layout
 * @param {string} [focus] button that should keep the focus (data-glance-move + direction)
 * @returns {Promise<void>}
 */
async function glanceSave(layout, focus = '') {
  try { await api('PUT', 'glance/layout', layout); } catch (e) { fail(e); }
  await renderGlance();
  if (focus) /** @type {HTMLElement|null} */ (view.querySelector(focus))?.focus();
}
/**
 * Operation in edit mode: checkboxes and arrows.
 * @param {GlanceData} d
 * @returns {void}
 */
function glanceBindEdit(d) {
  $('#glance-done')?.addEventListener('click', () => { glanceEditing = false; void renderGlance(); });
  view.querySelectorAll('[data-glance-show]').forEach((box) => box.addEventListener('change', () => {
    const id = /** @type {HTMLElement} */ (box).dataset.glanceShow || '', on = /** @type {HTMLInputElement} */ (box).checked;
    void glanceSave({ order: d.layout.order, hidden: on ? d.layout.hidden.filter((x) => x !== id) : [...d.layout.hidden, id] }, `[data-glance-show="${id}"]`);
  }));
  view.querySelectorAll('[data-glance-move]').forEach((btn) => btn.addEventListener('click', () => {
    const id = /** @type {HTMLElement} */ (btn).dataset.glanceMove || '', dir = Number(/** @type {HTMLElement} */ (btn).dataset.dir), order = [...d.layout.order];
    const at = order.indexOf(id), to = at + dir;
    if (to < 0 || to >= order.length) return;
    order.splice(at, 1); order.splice(to, 0, id);
    const atEnd = (dir < 0 && to === 0) || (dir > 0 && to === order.length - 1); // the pressed arrow is disabled now: focus the other one
    void glanceSave({ order, hidden: d.layout.hidden }, `[data-glance-move="${id}"][data-dir="${atEnd ? -dir : dir}"]`);
  }));
}
/**
 * Close the gaps under short tiles: each tile, in the chosen order, goes into the column that is shortest so far. The order in the document (keyboard,
 * screen reader) stays. With one column the tiles simply follow each other.
 * @param {HTMLElement} grid
 * @returns {void}
 */
function glancePack(grid) {
  const cols = Number(getComputedStyle(grid).getPropertyValue('--glance-cols')) || 1, ends = Array(cols).fill(0);
  grid.classList.toggle('packed', cols > 1);
  for (const tile of /** @type {NodeListOf<HTMLElement>} */ (grid.querySelectorAll('.glance-tile'))) {
    const col = ends.indexOf(Math.min(...ends)), rows = tile.offsetHeight + GLANCE_GAP_PX;
    tile.style.gridColumn = cols > 1 ? String(col + 1) : '';
    tile.style.gridRow = cols > 1 ? `${ends[col] + 1} / span ${rows}` : '';
    ends[col] += rows;
  }
}
/** Pack the tiles now and again whenever the window, the font or the content changes a size. @param {HTMLElement|null} grid @returns {void} */
function glanceKeepPacked(grid) {
  if (!grid) return;
  // in the next frame: packing changes the height of the grid, which the browser reports as an error while it is still measuring
  const watch = new ResizeObserver(() => { if (grid.isConnected) requestAnimationFrame(() => glancePack(grid)); else watch.disconnect(); });
  for (const el of [grid, ...grid.children]) watch.observe(el);
  glancePack(grid);
}
/** "At a glance" page. @returns {Promise<void>} */
async function renderGlance() {
  routerSetTitle('Startübersicht'); routerSetTopinfo('');
  /** @type {GlanceData} */
  const d = await api('GET', 'glance');
  const shown = glanceWithoutRepeats(d.layout.order.filter((id) => !d.layout.hidden.includes(id) && d.tiles[id] !== undefined), d.tiles);
  const head = `<div class="glance-head"><button type="button" class="btn sm" id="glance-edit" aria-pressed="${glanceEditing}">${iconHtml('gear')} Kacheln anpassen</button></div>`;
  view.innerHTML = glanceEditing ? `<div>${glanceEditHtml(d)}</div>` : `${head}<div class="glance-grid">${shown.map((id) => glanceTileHtml(id,
    d.tiles[id])).join('')
    || '<div class="card card-pad muted">Keine Kachel gewählt. Wähle unter „Kacheln anpassen“, was du sehen willst.</div>'}</div>`;
  $('#glance-edit')?.addEventListener('click', () => { glanceEditing = true; void renderGlance(); });
  $('#glance-what-costs')?.addEventListener('click', () => whatCostsDialog({}));
  nextPrintMount(view.querySelector('[data-np-box]'), { tile: true });
  waitingWire(renderGlance);
  glanceKeepPacked(view.querySelector('.glance-grid'));
  if (glanceEditing) glanceBindEdit(d);
}
ROUTES['glance'] = renderGlance;
