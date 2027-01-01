'use strict';
/* Layerholm – quick search and keyboard shortcuts (feature “quick_search”). Ctrl+K (Mac: Cmd+K) or “/” open the existing search as a window:
   pages, buttons and switches (help.js, help-targets.js), spools, projects and printers. “?” lists every shortcut. A barcode scanner types like
   a keyboard, so a single key only counts when nothing was typed right before it and nothing follows right after it. */
// Prefix: quick – global names in this file are named quick… or QUICK_… (checked by tools/global-names.mjs)

/** Two keys closer together than this come from a scanner (or a burst), not from a shortcut */
const QUICK_SCAN_GAP_MS = 50;
/** So long a single key waits for a follower before it counts */
const QUICK_SCAN_WAIT_MS = 100;
/** So long after “g” the second key of the pair may come */
const QUICK_CHORD_MS = 1500;
const QUICK_DELAY_MS = 150;
const QUICK_MAX_HITS = 5;
/** “g” and then this key: the page. A page that is switched off or not allowed has no shortcut. */
const QUICK_PAGES = [
  ['l', 'stock', 'stock', 'Lager'], ['d', 'printer', 'printer', 'Drucker'], ['a', 'ams', 'ams', 'AMS/CFS'],
  ['e', 'purchase', 'purchase', 'Einkauf'], ['p', 'projects', 'projects', 'Projekte'],
];
const QUICK_MODIFIERS = new Set(['Shift', 'Control', 'Alt', 'Meta', 'AltGraph', 'CapsLock', 'Dead']);

/** Time of the last key, and the single key or pair that is waiting */
const quickKeys = { last: 0, timer: 0, chord: 0 };

/** The key that opens the search, as this computer names it. @returns {string} */
const quickComboName = () => (/Mac|iPhone|iPad/.test(navigator.platform) ? '⌘K' : 'Strg+K');
/** The small hint in a search field; style.css shows it on the PC only. @returns {string} HTML */
const quickHintHtml = () => (feat('quick_search') ? `<kbd class="quick-hint">${quickComboName()}</kbd>` : '');
/** Are shortcuts wanted here? Not before sign-in, not on the wall display, the workshop tablet or the window next to the slicer. */
function quickAllowed() {
  const root = document.documentElement.dataset;
  return !!me && feat('quick_search') && !document.querySelector('#auth-screen') && !root.wall && !root.tablet && !root.companion
    && !/^#(wall|tablet|companion)\b/.test(location.hash);
}
/** Is the key meant for a field? @param {EventTarget|null} at */
const quickInField = (at) => at instanceof Element && !!at.closest('input, textarea, select, [contenteditable=""], [contenteditable="true"], [role="textbox"]');
/** The pages of the shortcuts that are there for this account. */
const quickPages = () => QUICK_PAGES.filter(([, route]) => !routeOff(route))
  .map(([key, route, icon, title]) => ({ key, go: `#${route}`, icon, title: route === 'ams' ? termsTab() : title }));

/** What a single key does; null = no shortcut. @param {string} key @param {boolean} chord “g” came right before @returns {(() => void)|null} */
function quickAction(key, chord) {
  if (chord) {
    const page = quickPages().find((p) => p.key === key.toLowerCase());
    return page ? () => { location.hash = page.go; } : null;
  }
  if (key === '/') return () => quickOpen();
  if (key === '?') return () => quickHelpOpen();
  return key === 'g' ? () => { quickKeys.chord = Date.now(); } : null;
}
/** Ctrl+K or Cmd+K. @param {KeyboardEvent} ev */
function quickCombo(ev) {
  if (!(ev.ctrlKey || ev.metaKey) || ev.altKey || ev.shiftKey || ev.key.toLowerCase() !== 'k' || !quickAllowed()) return;
  if (document.querySelector('dialog[open]')) return;
  ev.preventDefault();
  quickOpen();
}
/** Every key: the search combination, otherwise a single key that waits until it is clear that nobody is scanning. @param {KeyboardEvent} ev */
function quickOnKey(ev) {
  if (QUICK_MODIFIERS.has(ev.key)) return;
  const now = performance.now(), burst = now - quickKeys.last < QUICK_SCAN_GAP_MS;
  quickKeys.last = now;
  clearTimeout(quickKeys.timer); // a follower: what was waiting was part of a longer input
  const chord = Date.now() - quickKeys.chord < QUICK_CHORD_MS;
  quickKeys.chord = 0;
  if (ev.ctrlKey || ev.metaKey || ev.altKey) return quickCombo(ev);
  if (burst || ev.repeat || ev.isComposing || ev.defaultPrevented || quickInField(ev.target)) return;
  if (!quickAllowed() || document.querySelector('dialog[open]')) return;
  const action = quickAction(ev.key, chord);
  if (!action) return;
  ev.preventDefault();
  quickKeys.timer = setTimeout(action, QUICK_SCAN_WAIT_MS);
}
document.addEventListener('keydown', quickOnKey);

/**
 * One hit of the list.
 * @typedef {{ go: string, icon: string, title: string, sub?: string, key?: string }} QuickHit
 * @typedef {[string, QuickHit[]]} QuickGroup heading and hits
 */

/** Pages of the search of the help that this account may open. @param {HelpResult|null} found @returns {QuickHit[]} */
const quickPageHits = (found) => (found?.pages || []).filter((p) => !routeOff(p.go.slice(1).split('?')[0])).slice(0, QUICK_MAX_HITS);
/** Printers by name. @param {string} query @returns {QuickHit[]} */
function quickPrinterHits(query) {
  if (routeOff('printer')) return [];
  return printersShown(state.printers).filter((p) => searchMatches(p.name, query)).slice(0, QUICK_MAX_HITS)
    .map((p) => ({ go: `#printer?p=${p.id}`, icon: 'printer', title: p.name }));
}
/** Spools, found as in the stock list. @param {Spool[]} spools @param {string} query @returns {QuickHit[]} */
function quickSpoolHits(spools, query) {
  const found = spools.filter((s) => stockStatusMatch(s, 'present') && listSearchMatch(s, query.toLowerCase()));
  const hits = found.slice(0, QUICK_MAX_HITS)
    .map((s) => ({ go: `#spool?id=${s.id}`, icon: 'stock', title: stockSpoolTitle(s) || `Rolle ${s.id}`, sub: pfSpoolWhere(s) }));
  if (found.length > hits.length) hits.push({ go: '#stock', icon: 'search', title: `Alle ${found.length} ${plural(found.length, 'Rolle', 'Rollen')} im Lager zeigen`, sub: '' });
  return hits;
}
/** Projects by name, searched by the server. @param {string} query @returns {Promise<QuickHit[]>} */
async function quickProjectHits(query) {
  if (routeOff('projects')) return [];
  const page = await api('GET', `projectsummary?limit=${QUICK_MAX_HITS}&q=${encodeURIComponent(query)}`);
  return page.items.map((p) => ({ go: `#projects?id=${p.id}`, icon: 'projects', title: p.name }));
}
/**
 * All groups for a search. An empty search offers the pages with their shortcuts.
 * @param {string} query
 * @param {Promise<Spool[]>} spools the stock, asked once per window
 * @returns {Promise<QuickGroup[]>}
 */
async function quickGroups(query, spools) {
  if (!query) return [['Seiten', quickPages().map((p) => ({ ...p, key: `g ${p.key}` }))]];
  const found = helpSearch(query);
  // a server that does not answer leaves out the projects, not the whole list
  const [stock, projects] = await Promise.all([spools, quickProjectHits(query).catch(() => [/* no answer: without projects */])]);
  return [
    ['Seiten', quickPageHits(found)],
    ['Rollen', quickSpoolHits(stock, query)],
    ['Projekte', projects],
    ['Drucker', quickPrinterHits(query)],
    ['Knöpfe und Einstellungen', found ? helpTargetRank(found.words).slice(0, QUICK_MAX_HITS) : []],
    ['Hilfe', [{ go: `#help?q=${encodeURIComponent(query)}`, icon: 'help', title: `In der Hilfe nach „${query}“ suchen` }]],
  ];
}
/** The list as HTML. @param {QuickGroup[]} groups @returns {string} */
function quickListHtml(groups) {
  let nr = 0;
  /** One option. @param {QuickHit} hit */
  const option = (hit) => `<a class="item pick" role="option" tabindex="-1" id="quick-o-${nr++}" href="${esc(hit.go)}" aria-selected="false">
    <span class="quick-i" aria-hidden="true">${iconHtml(hit.icon)}</span><span class="grow"><b>${esc(hit.title)}</b>${
    hit.sub ? `<span class="muted small quick-sub">${esc(hit.sub)}</span>` : ''}</span>${hit.key ? `<kbd>${hit.key}</kbd>` : ''}</a>`;
  return groups.filter(([, hits]) => hits.length).map(([title, hits]) =>
    `<div role="group" aria-label="${title}"><div class="quick-head" aria-hidden="true">${title}</div>${hits.map(option).join('')}</div>`).join('');
}
/** Mark one hit (arrow keys), wrapping around at both ends. @param {Element} dlg @param {number} nr */
function quickSelect(dlg, nr) {
  const options = $$('[role="option"]', dlg), at = options.length ? (nr + options.length) % options.length : -1;
  options.forEach((o, i) => o.setAttribute('aria-selected', String(i === at)));
  const input = $('#quick-q', dlg);
  if (at < 0) return input.removeAttribute('aria-activedescendant');
  input.setAttribute('aria-activedescendant', options[at].id);
  options[at].scrollIntoView({ block: 'nearest' });
}
/** Number of the marked hit. @param {Element} dlg @returns {number} */
const quickSelected = (dlg) => $$('[role="option"]', dlg).findIndex((o) => o.getAttribute('aria-selected') === 'true');
/** Go to a hit: close the window, a spool search also sets the search of the stock list. @param {HTMLDialogElement} dlg @param {Element} hit */
function quickGo(dlg, hit) {
  const go = hit.getAttribute('href') || '';
  if (go === '#stock' && inputEl('#quick-q', dlg).value) {
    stockUi.q = inputEl('#quick-q', dlg).value;
    store.set('stockUi', stockUi);
  }
  dlg.close();
  if (location.hash === go) void route(); else location.hash = go;
}
/** Keys inside the window. @param {HTMLDialogElement} dlg @param {KeyboardEvent} ev @param {() => Promise<void>} ready the list for what stands there */
async function quickWindowKey(dlg, ev, ready) {
  const step = { ArrowDown: 1, ArrowUp: -1 }[ev.key];
  if (step) { ev.preventDefault(); return quickSelect(dlg, quickSelected(dlg) + step); }
  if (ev.key === 'Escape') { ev.preventDefault(); ev.stopPropagation(); return dlg.close(); }
  if (ev.key !== 'Enter') return;
  ev.preventDefault();
  await ready();
  const hit = $$('[role="option"]', dlg)[quickSelected(dlg)];
  if (hit && dlg.open) quickGo(dlg, hit);
}
/** The line „Suchen“ at the top of the menu on the PC; called again whenever the menu is built. @returns {void} */
function quickMenuDraw() {
  const old = document.querySelector('.side-search');
  if (!me || !feat('quick_search')) return old?.remove();
  if (old) return;
  document.querySelector('.tabbar .side-brand')?.insertAdjacentHTML('afterend',
    `<button type="button" class="side-search" aria-haspopup="dialog">${iconHtml('search')}<span>Suchen</span><kbd>${quickComboName()}</kbd></button>`);
  document.querySelector('.side-search')?.addEventListener('click', () => quickOpen());
}
/** Open the search. @returns {void} */
function quickOpen() {
  const dlg = spoolPickDialog('quick-dlg', 'Suchen', `<input type="search" id="quick-q" role="combobox" aria-expanded="true" aria-controls="quick-list"
    aria-label="Seite, Rolle, Projekt, Drucker oder Einstellung suchen" placeholder="Seite, Rolle, Projekt, Drucker …" autocomplete="off">
    <div id="quick-list" role="listbox" aria-label="Treffer"></div><p class="muted small quick-foot">↑ ↓ wählen · Enter öffnet · Esc schließt · ? zeigt alle Kürzel</p>`);
  quickWire(dlg);
}
/** Make the search of the window work. @param {HTMLDialogElement} dlg */
function quickWire(dlg) {
  const input = inputEl('#quick-q', dlg);
  // without the stock (offline) the other groups still show
  const spools = routeOff('stock') ? Promise.resolve([]) : api('GET', 'spools').catch(() => [/* offline: the other groups still show */]);
  let timer = 0, asked = 0, drawn = Promise.resolve();
  /** Draw the hits for the text of the field; an older answer is dropped. */
  const draw = async () => {
    clearTimeout(timer);
    timer = 0;
    const nr = ++asked, groups = await quickGroups(input.value.trim(), spools);
    if (nr !== asked) return;
    $('#quick-list', dlg).innerHTML = quickListHtml(groups);
    quickSelect(dlg, 0);
  };
  /** The list that belongs to the text: a waiting search runs at once. */
  const ready = () => (timer ? (drawn = draw()) : drawn);
  input.addEventListener('input', () => { clearTimeout(timer); timer = setTimeout(() => { drawn = draw(); }, QUICK_DELAY_MS); });
  input.addEventListener('keydown', (ev) => { void quickWindowKey(dlg, ev, ready); });
  $('#quick-list', dlg).addEventListener('click', (ev) => {
    const hit = /** @type {Element} */ (ev.target).closest('[role="option"]');
    if (hit) { ev.preventDefault(); quickGo(dlg, hit); }
  });
  drawn = draw();
  input.focus();
}
/** The overview of all shortcuts. @returns {void} */
function quickHelpOpen() {
  const rows = [[`${quickComboName()} oder /`, 'Suchen'], ...quickPages().map((p) => [`g dann ${p.key}`, p.title]),
    ['?', 'Diese Übersicht'], ['Esc', 'Fenster schließen']];
  spoolPickDialog('quick-keys', 'Tastenkürzel', `<table class="quick-keys"><tbody>${rows.map(([key, what]) =>
    `<tr><th scope="row"><kbd>${key}</kbd></th><td>${esc(what)}</td></tr>`).join('')}</tbody></table>
    <p class="muted small">In Eingabefeldern schreiben die Tasten wie immer.</p>`);
}
