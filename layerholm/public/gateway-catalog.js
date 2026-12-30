'use strict';
/* Layerholm – catalogue editor of the guest gateway (feature "guest_gateway_catalog", server: lib/gateway/gateway-catalog.js) under Settings › Print for others (admin only):
   edit questions and answers of the material advice, points per material (0 to 9), exclusions and follow-up answers, try them out, save, reset to the
   default. Every save raises the version; it reaches the gateway with the next poll (at most 20 seconds) and appears in every new request. */
// Prefix: catalog – global names of this file are called catalog… or CATALOG_… (tools/global-names.mjs checks this)

/** @typedef {{ id: string, text: string, short: string, points: Record<string, number>, exclude: string[], query: boolean }} CatalogAnswer */
/** @typedef {{ id: string, text: string, answers: CatalogAnswer[] }} CatalogQuestion */
/** @typedef {{ version: number, questions: CatalogQuestion[] }} CatalogCatalog */

/** Catalogue being edited (copy) and the server's answer (kinds, limits, default) @type {{ catalog: CatalogCatalog|null, data: any }} */
const catalogState = { catalog: null, data: null };
const CATALOG_CONFIRM = 'Rückfrage der Werkstatt nötig (kein Vorschlag)';
const CATALOG_REMOVE_QUESTION = 'Katalog auf die Vorgabe zurücksetzen? Deine Fragen gehen verloren; die Version steigt trotzdem. Das geht nicht rückgängig.';

/** New identifier that does not yet occur in the catalogue. @param {string[]} occupied @param {string} prefix @returns {string} */
function catalogNewId(occupied, prefix) {
  let n = occupied.length + 1;
  while (occupied.includes(`${prefix}${n}`)) n += 1;
  return `${prefix}${n}`;
}

/** A number input for the points of a kind. @param {string} kind @param {CatalogAnswer} a @returns {string} HTML */
function catalogPointHtml(kind, a) {
  const max = catalogState.data.limits.points;
  return `<label class="small">${esc(kind)} <input type="number" min="0" max="${max}" value="${a.points[kind] || 0}" data-catalog-point="${kind}"></label>`;
}

/** A checkbox "exclude kind". @param {string} kind @param {CatalogAnswer} a @returns {string} HTML */
function catalogExcludeHtml(kind, a) {
  const on = a.exclude.includes(kind) ? 'checked' : '';
  return `<label class="small"><input type="checkbox" data-catalog-exclude="${kind}" ${on}> ${esc(kind)}</label>`;
}

/** An answer as a form row. @param {CatalogAnswer} a @param {number} f @param {number} i @returns {string} HTML */
function catalogAnswerHtml(a, f, i) {
  const kinds = /** @type {string[]} */ (catalogState.data.kinds);
  const g = catalogState.data.limits;
  return `<div class="catalog-answer" data-catalog-question="${f}" data-catalog-answer="${i}"><div class="row wrap">
    <input type="text" maxlength="${g.text}" value="${esc(a.text)}" data-catalog-field="text" aria-label="Antworttext">
    <input type="text" maxlength="${g.short}" value="${esc(a.short)}" placeholder="Kurztext für die Begründung" data-catalog-field="short" aria-label="Kurztext">
    <button type="button" class="btn sm" data-catalog-answer-gone>Antwort entfernen</button></div>
    <details class="sub-fold"><summary class="small">Gewichtung und Ausschluss${a.text ? ` zu „${esc(a.text)}“` : ''}</summary>
    <div class="row wrap">Punkte: ${kinds.map((x) => catalogPointHtml(x, a)).join(' ')}</div>
    <div class="row wrap">Ausschließen: ${kinds.map((x) => catalogExcludeHtml(x, a)).join(' ')}</div>
    <label class="small"><input type="checkbox" data-catalog-back ${a.query ? 'checked' : ''}> ${CATALOG_CONFIRM}</label></details></div>`;
}

/** A question with its answers. @param {CatalogQuestion} q @param {number} f @returns {string} HTML */
function catalogQuestionHtml(q, f) {
  const max = catalogState.data.limits.text;
  return `<div class="card catalog-question" data-catalog-question="${f}"><div class="row wrap">
    <input type="text" maxlength="${max}" value="${esc(q.text)}" data-catalog-field="question" aria-label="Fragetext">
    <button type="button" class="btn sm" data-catalog-question-gone>Frage entfernen</button></div>${q.answers.map((a, i) => catalogAnswerHtml(a, f, i)).join('')}
    <button type="button" class="btn sm" data-catalog-answer-new>+ Antwort</button></div>`;
}

/** Selection for the trial: a question with its answers. @param {CatalogQuestion} q @param {number} f @returns {string} HTML */
function catalogSampleHtml(q, f) {
  const options = q.answers.map((a) => `<option value="${esc(a.id)}">${esc(a.text)}</option>`).join('');
  return `<label class="small">${esc(q.text)} <select data-catalog-probe="${f}"><option value="">–</option>${options}</select></label>`;
}

/** Area as HTML. @returns {string} HTML */
function catalogHtml() {
  const k = /** @type {CatalogCatalog} */ (catalogState.catalog);
  const sample = k.questions.map(catalogSampleHtml).join(' ');
  return `<div class="section-title"><span>Katalog der Materialberatung</span></div>
    <p class="small muted">Version ${catalogState.data.catalog.version}${catalogState.data.custom ? '' : ' (Vorgabe)'}. Gäste sehen nur Fragen und Antworten, nie die Punkte.</p>
    ${k.questions.map(catalogQuestionHtml).join('')}
    <div class="row wrap"><button type="button" class="btn sm" data-catalog-question-new>+ Frage</button>
      <button type="button" class="btn sm primary" data-catalog-save>Speichern</button>
      <button type="button" class="btn sm" data-catalog-default>Vorgabe wiederherstellen</button></div>
    <div class="card card-pad"><b class="small">Ausprobieren</b><div class="row wrap">${sample}<button type="button" class="btn sm" data-catalog-try>Vorschlag zeigen</button></div>
    <div class="small" id="catalog-result" aria-live="polite"></div></div>`;
}

/** Take a field change into the working copy. @param {HTMLElement} target @returns {void} */
function catalogField(target) {
  const k = /** @type {CatalogCatalog} */ (catalogState.catalog);
  const fr = target.closest('[data-catalog-question]'), on = target.closest('[data-catalog-answer]');
  const question = fr && k.questions[Number(/** @type {HTMLElement} */ (fr).dataset.catalogQuestion)];
  const a = question && on ? question.answers[Number(/** @type {HTMLElement} */ (on).dataset.catalogAnswer)] : null;
  const value = /** @type {HTMLInputElement} */ (target).value;
  if (target.dataset.catalogField === 'question' && question) question.text = value;
  else if (a && target.dataset.catalogField) a[/** @type {'text'|'short'} */ (target.dataset.catalogField)] = value;
  else if (a && target.dataset.catalogPoint) a.points[target.dataset.catalogPoint] = Math.max(0, Math.min(catalogState.data.limits.points, Math.trunc(Number(value)) || 0));
  else if (a && target.dataset.catalogExclude) a.exclude = catalogExclusion(a, target.dataset.catalogExclude, /** @type {HTMLInputElement} */ (target).checked);
  else if (a && 'catalogBack' in target.dataset) a.query = /** @type {HTMLInputElement} */ (target).checked;
}

/** Exclusion list with or without the kind. @param {CatalogAnswer} a @param {string} kind @param {boolean} on @returns {string[]} */
const catalogExclusion = (a, kind, on) => (on ? [...new Set([...a.exclude, kind])] : a.exclude.filter((x) => x !== kind));

/** Add or remove a question or answer (structure changes: redraw). @param {HTMLElement} target @returns {boolean} true if something was changed */
function catalogSkeleton(target) {
  const k = /** @type {CatalogCatalog} */ (catalogState.catalog);
  const fr = /** @type {HTMLElement|null} */ (target.closest('[data-catalog-question]'));
  const f = fr ? Number(fr.dataset.catalogQuestion) : -1;
  /** Empty response without ID. @returns {Omit<CatalogAnswer, 'id'>} */
  const empty = () => ({ text: '', short: '', points: {}, exclude: [], query: false });
  if ('catalogQuestionNew' in target.dataset) k.questions.push({ id: catalogNewId(k.questions.map((q) => q.id), 'f'), text: '', answers: [0, 1].map((n) => ({ id: `a${n + 1}`,
    ...empty() })) });
  else if ('catalogQuestionGone' in target.dataset) k.questions.splice(f, 1);
  else if ('catalogAnswerNew' in target.dataset) k.questions[f].answers.push({ id: catalogNewId(k.questions[f].answers.map((a) => a.id), 'a'), ...empty() });
  else if ('catalogAnswerGone' in target.dataset) k.questions[f].answers.splice(Number(/** @type {HTMLElement} */ (target.closest(
    '[data-catalog-answer]')).dataset.catalogAnswer), 1);
  else return false;
  return true;
}

/** Collect the answers of the trial and show the suggestion. @param {HTMLElement} box @returns {Promise<void>} */
async function catalogTry(box) {
  const k = /** @type {CatalogCatalog} */ (catalogState.catalog);
  const chosen = $$('[data-catalog-probe]', box).map((s) => [k.questions[Number(s.dataset.catalogProbe)].id, /** @type {HTMLSelectElement} */ (s).value]);
  const answers = Object.fromEntries(chosen.filter(([, v]) => v));
  const e = await api('POST', 'gateway/catalog/preview', { catalog: k, answers });
  $('#catalog-result', box).textContent = e.query ? 'Rückfrage der Werkstatt: kein Vorschlag.' : `${e.suggestion || 'kein Material'}: ${e.rationale}`;
}

/** Save or reset the catalogue and redraw. @param {HTMLElement} box @param {boolean} preset @returns {Promise<void>} */
async function catalogSave(box, preset) {
  if (preset && !confirm(CATALOG_REMOVE_QUESTION)) return;
  const drawn = JSON.stringify(catalogState.data?.catalog);
  if (!preset && JSON.stringify(catalogState.catalog) === drawn) { toast('Nichts geändert'); return; }
  const now = preset ? drawn : await api('GET', 'gateway/catalog').then((x) => JSON.stringify(x.catalog), () => drawn); // unreadable: saving reports it
  if (now !== drawn && !formChangesConfirm(['• Der Materialkatalog'])) return;
  catalogState.data = preset ? await api('DELETE', 'gateway/catalog') : await api('PUT', 'gateway/catalog', { catalog: catalogState.catalog });
  toast('Katalog gespeichert. Der Gast-Zugang bekommt ihn mit der nächsten Abfrage.');
  await catalogArea(box);
}

/** Clicks and inputs of the area. @param {HTMLElement} box @returns {void} */
function catalogWire(box) {
  box.addEventListener('input', (e) => catalogField(/** @type {HTMLElement} */ (e.target)));
  box.addEventListener('click', (e) => {
    const target = /** @type {HTMLElement} */ (e.target).closest('button');
    if (!target) return;
    if (catalogSkeleton(target)) { box.innerHTML = catalogHtml(); return; }
    const preset = 'catalogDefault' in target.dataset;
    if (preset || 'catalogSave' in target.dataset) withBusy(target, () => catalogSave(box, preset), null); // a double tap saves once
    else if ('catalogTry' in target.dataset) catalogTry(box).catch(fail);
  });
}

/**
 * Load and draw the area (only with feature "guest_gateway_catalog", admin only).
 * @param {HTMLElement|null} box container
 * @returns {Promise<void>}
 */
async function catalogArea(box) {
  if (!box || !feat('guest_gateway_catalog') || !isAdmin()) return;
  let data;
  try { data = await api('GET', 'gateway/catalog'); } catch { return; /* without rights or feature: the area stays empty */ }
  catalogState.data = data;
  catalogState.catalog = JSON.parse(JSON.stringify(data.catalog));
  box.innerHTML = catalogHtml();
  if (!box.dataset.catalogReady) { box.dataset.catalogReady = '1'; catalogWire(box); }
}
