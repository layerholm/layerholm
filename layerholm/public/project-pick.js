'use strict';
/* Layerholm – every list that offers projects: A to Z, and from SETTINGS_LIST_SEARCH_FROM projects on a search field under it. The native select
   stays (screen readers, phones); a tap on a hit sets it and tells the page like a tap in the list.
   Depends on: basics.js (sortAZ, esc), search-words.js (searchNorm), settings-list.js (SETTINGS_LIST_SEARCH_FROM), spool-picker.js (spoolPickSet).
   Classic script: all top-level names are global. */
// Prefix: projectPick – global names of this file start with projectPick… or PROJECT_PICK_… (tools/global-names.mjs checks this)

const PROJECT_PICK_MAX = 8;
/** Entries of a list that are no project: „kein“/„Alle“, „ohne Projekt“, „+ Neues Projekt …“. */
const PROJECT_PICK_FIXED = new Set(['', 'none', '__new']);

/** „ae“ for „ä“, as the server searches. @param {string} text lowercase @returns {string} */
const projectPickAe = (text) => text.replace(/ä/g, 'ae').replace(/ö/g, 'oe').replace(/ü/g, 'ue');

/** Does the name hold every word, in any order? „Müller“ is found by „müll“, „muell“ and „mull“. @param {string} name @param {string} query @returns {boolean} */
function projectPickMatches(name, query) {
  const plain = name.normalize('NFC').toLowerCase(), hay = `${searchNorm(plain)} ${searchNorm(projectPickAe(plain))}`;
  return query.normalize('NFC').toLowerCase().split(/\s+/).filter(Boolean).every((w) => hay.includes(searchNorm(w)) || hay.includes(searchNorm(projectPickAe(w))));
}

/** Projects A to Z. @template T @param {T[]} list @param {(x: T) => string} [name] @returns {T[]} a new list */
const projectPickSorted = (list, name = (x) => /** @type {any} */ (x).name) => [...list].sort((a, b) => sortAZ(name(a), name(b)));

/** All hits, none for an empty search. @template {{ name: string }} T @param {T[]} list @param {string} query @returns {T[]} */
const projectPickHits = (list, query) => (query.trim() ? list.filter((x) => projectPickMatches(x.name, query)) : []);

/** The first PROJECT_PICK_MAX hits as lines, and how many more there are. @param {{ value: string, name: string }[]} hits @returns {string} HTML */
function projectPickHitsHtml(hits) {
  const more = hits.length - PROJECT_PICK_MAX;
  const rest = more > 0 ? `<div class="empty small">${counted(more, 'weiteres Projekt passt', 'weitere Projekte passen')}. Tipp mehr vom Namen.</div>` : '';
  return hits.slice(0, PROJECT_PICK_MAX).map((h) => projectPickRowHtml(h.value, h.name)).join('') + rest;
}

/** The name in an option, without the folder sign. @param {HTMLOptionElement} option @returns {string} */
const projectPickName = (option) => (option.textContent || '').replace(/^\u{1F4C1}\s*/u, '').trim();

/** The projects of a list with value and name. @param {HTMLSelectElement} select @returns {{ value: string, name: string }[]} */
const projectPickOf = (select) => [...select.options].filter((o) => !PROJECT_PICK_FIXED.has(o.value)).map((o) => ({ value: o.value, name: projectPickName(o) }));

/** „kein“/„Alle“ first, then the projects A to Z, then the other fixed entries. The choice stays. @param {HTMLSelectElement} select @returns {void} */
function projectPickSort(select) {
  const chosen = select.value, all = [...select.options];
  const projects = projectPickSorted(all.filter((o) => !PROJECT_PICK_FIXED.has(o.value)), projectPickName);
  select.append(...all.filter((o) => !o.value), ...projects, ...all.filter((o) => o.value && PROJECT_PICK_FIXED.has(o.value)));
  select.value = chosen;
}

/** One line to tap. @param {string} value @param {string} text @returns {string} HTML */
const projectPickRowHtml = (value, text) => `<button type="button" class="item pick" data-projectpick="${esc(value)}"><span class="grow">${esc(text)}</span></button>`;

/** What stands under the search field. @param {HTMLSelectElement} select @param {string} query @returns {string} HTML, '' for an empty search */
function projectPickListHtml(select, query) {
  const typed = query.trim();
  if (!typed) return '';
  const hits = projectPickHits(projectPickOf(select), typed);
  if (hits.length) return projectPickHitsHtml(hits);
  const add = [...select.options].some((o) => o.value === '__new') ? projectPickRowHtml('__new', `+ Neues Projekt „${typed}“`) : '';
  return `<div class="empty small">Kein Projekt passt zu „${esc(typed)}“.</div>${add}`;
}

/** Enter takes the first hit and never sends the form, arrows walk through the lines, Escape closes only the lines. @param {KeyboardEvent} ev @returns {void} */
function projectPickKey(ev) {
  const box = /** @type {HTMLElement} */ (ev.currentTarget), at = /** @type {HTMLElement} */ (ev.target);
  const input = /** @type {HTMLInputElement} */ ($('input', box)), rows = /** @type {HTMLElement[]} */ ([input, ...$$('[data-projectpick]', box)]);
  if (ev.key === 'Enter' && at === input) {
    ev.preventDefault();
    if (rows[1] && rows[1].dataset.projectpick !== '__new') rows[1].click(); // a new project only on purpose
  } else if (ev.key === 'ArrowDown' || ev.key === 'ArrowUp') {
    ev.preventDefault();
    rows[Math.max(0, Math.min(rows.length - 1, rows.indexOf(at) + (ev.key === 'ArrowDown' ? 1 : -1)))].focus();
  } else if (ev.key === 'Escape' && input.value) {
    ev.preventDefault(); // the window behind stays open
    ev.stopPropagation();
    input.value = '';
    input.dispatchEvent(new Event('input'));
    input.focus();
  }
}

/** Take the tapped line. @param {HTMLSelectElement} select @param {HTMLInputElement} input @param {string} value @param {string} [newField] @returns {void} */
function projectPickChoose(select, input, value, newField) {
  const typed = input.value.trim();
  input.value = '';
  input.dispatchEvent(new Event('input'));
  spoolPickSet(select, value);
  const name = value === '__new' && newField ? /** @type {HTMLInputElement|null} */ ($(newField)) : null;
  if (name) name.value = typed;
  (name || select).focus();
}

/** The search field with its hits under a long list. @param {HTMLSelectElement} select @param {string} [newField] field for a new name @returns {void} */
function projectPickSearch(select, newField) {
  const box = document.createElement('div');
  box.className = 'project-pick';
  box.innerHTML = `<input type="search" aria-label="Projekt suchen" placeholder="Projekt suchen …" autocomplete="off" maxlength="60">
    <div class="card" aria-live="polite" hidden></div>`;
  select.after(box);
  const input = /** @type {HTMLInputElement} */ ($('input', box)), list = /** @type {HTMLElement} */ ($('.card', box));
  input.addEventListener('input', () => {
    list.innerHTML = select.disabled ? '' : projectPickListHtml(select, input.value);
    list.hidden = !list.innerHTML;
  });
  // the search is no entry of the form: the page around it hears nothing of it
  for (const type of ['input', 'change']) box.addEventListener(type, (ev) => ev.stopPropagation());
  box.addEventListener('keydown', projectPickKey);
  list.addEventListener('click', (ev) => {
    const row = /** @type {HTMLElement|null} */ (/** @type {Element} */ (ev.target).closest('[data-projectpick]'));
    if (!row) return;
    ev.preventDefault();
    projectPickChoose(select, input, row.dataset.projectpick || '', newField);
  });
}

/** Sort a list, give a long one its search, hand it back. @param {HTMLSelectElement|null} select @param {string} [newField] selector @returns {HTMLSelectElement|null} */
function projectPickWire(select, newField) {
  if (!select) return select;
  projectPickSort(select);
  if (projectPickOf(select).length < SETTINGS_LIST_SEARCH_FROM) return select;
  const add = [...select.options].find((o) => o.value === '__new');
  if (add) select.options[0].after(add); // reachable without scrolling past all projects
  if (!select.getAttribute('aria-label')) select.setAttribute('aria-label', 'Projekt'); // the label now holds the hits too
  projectPickSearch(select, newField);
  return select;
}

/** A long list of ticks: a search field above it hides what does not match. The ticks stay. @param {HTMLElement[]} rows one per project @returns {void} */
function projectPickFilter(rows) {
  if (rows.length < SETTINGS_LIST_SEARCH_FROM) return;
  const box = document.createElement('div');
  box.className = 'project-pick full';
  box.innerHTML = '<input type="search" aria-label="Projekt suchen" placeholder="Projekt suchen …" autocomplete="off" maxlength="60">';
  rows[0].before(box);
  const input = /** @type {HTMLInputElement} */ ($('input', box));
  input.addEventListener('input', () => rows.forEach((row) => { row.hidden = !projectPickMatches(row.textContent || '', input.value); }));
  box.addEventListener('keydown', projectPickKey);
}
