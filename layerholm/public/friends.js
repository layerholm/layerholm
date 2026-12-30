'use strict';
/* Layerholm – project for friends and acquaintances: section in the project dialog as long as "I sell" is not chosen
   (instead of the sales section from sales.js): person, progress open → printed → handed over (picked up/shipped, feature
   "progress", stored in projects.stage/handover), status link (guest link feature), "What does it cost?" and
   cost contribution. No price, no "paid", no documents. */
// Prefix: friend – global names of this file are called friend… or FRIEND_… (tools/global-names.mjs checks this)

/** Progress → board status and handover */
const FRIEND_PROGRESS = [['open', 'Offen'], ['printed', 'Gedruckt'], ['collected', 'Übergeben (abgeholt)'], ['shipped', 'Übergeben (verschickt)']];
/** Hint below the stand link */
const FRIEND_STATE_LINK_HINT = 'Der Stand-Link zeigt nur Name und Fortschritt. Er funktioniert im Heimnetz, von unterwegs nur, wenn die App von außen '
  + 'erreichbar ist (Hilfe: „HTTPS“). Solange das Projekt abgeschlossen ist, öffnet der Link nicht mehr.';
/** Board statuses that count as "open" */
const FRIEND_OPEN_STATES = ['request', 'quote', 'printing'];

/**
 * Progress of a project from status and handover.
 * @param {{ stage?: string|null, handover?: string|null }} p
 * @returns {string} key from FRIEND_PROGRESS
 */
function friendProgressOf(p) {
  if (p.stage === 'finished') return 'printed';
  if (p.stage === 'delivered') return p.handover === 'shipped' ? 'shipped' : 'collected';
  return 'open';
}
/**
 * Fields to save from the chosen progress.
 * @param {string} progress key from FRIEND_PROGRESS
 * @param {string|null|undefined} soFar previous state of the board
 * @returns {{ stage: string, handover: string|null }}
 */
function friendProgressFields(progress, soFar) {
  if (progress === 'printed') return { stage: 'finished', handover: null };
  if (progress === 'collected' || progress === 'shipped') return { stage: 'delivered', handover: progress };
  return { stage: FRIEND_OPEN_STATES.includes(String(soFar)) ? String(soFar) : 'request', handover: null };
}
/**
 * "For friends" section in the project dialog.
 * @param {{ id?: number, stage?: string|null, handover?: string|null, person?: string|null, public_token?: string|null, name?: string }} p
 * @returns {string} HTML (empty if none of it is on)
 */
function friendProjectHtml(p) {
  const show = feat('progress') || feat('guest_link') || feat('what_costs') || overheadAllowed() || feat('per_person');
  if (!p.id || viewerOnly() || !show) return '';
  const choice = friendProgressOf(p);
  return `<div class="section-title"><span>${iconHtml('lend')} Für Freunde</span></div><div class="card card-pad"><div class="form-grid">
      <label class="field">Für wen?<input type="text" name="person" value="${esc(p.person || '')}" placeholder="Name"></label>
      ${feat('progress') ? `<label class="field">Fortschritt<select name="progress">${FRIEND_PROGRESS.map(([k, l]) => `<option value="${k}"${k === choice
        ? ' selected' : ''}>${l}</option>`).join('')}</select></label>` : ''}</div>
    <div class="btn-row" data-css="margin-top:8px;flex-wrap:wrap">${salesGuestLinkButtonsHtml(/** @type {any} */ (p))}${
      whatCostsButtonHtml('id="pj-what-costs" data-leave')}${overheadAllowed()
      ? '<button type="button" class="btn sm" id="pj-overhead" data-leave>' + iconHtml('contribution') + ' Unkostenbeitrag erhalten</button>' : ''}</div>
    ${feat('guest_link') ? `<p class="muted small">${esc(FRIEND_STATE_LINK_HINT)}</p>` : ''}
    </div>`;
}
/** Wire up the buttons of the section. @param {{ id?: number, person?: string|null, name?: string, public_token?: string|null }} p @returns {void} */
function friendWireProject(p) {
  salesWireGuestLink(/** @type {any} */ (p));
  $('#pj-what-costs')?.addEventListener('click', () => { formModal.close(); setTimeout(() => whatCostsDialog({ name: p.name, project_id: p.id }), 0); });
  $('#pj-overhead')?.addEventListener('click', () => {
    const person = inputValue('#modal [name="person"]') || p.person || '';
    formModal.close();
    setTimeout(() => overheadDialog({ project_id: p.id, person, name: p.name }), 0);
  });
}
/**
 * Save fields from the dialog (person, progress) if the section is there.
 * @param {{ stage?: string|null }} p previous project
 * @param {Object<string, string>} d Formularwerte
 * @returns {Record<string, any>}
 */
function friendStorageFields(p, d) {
  /** @type {Record<string, any>} */
  const out = {};
  if ('person' in d) out.person = String(d.person || '').trim() || null;
  if ('progress' in d) Object.assign(out, friendProgressFields(d.progress, p.stage));
  return out;
}
