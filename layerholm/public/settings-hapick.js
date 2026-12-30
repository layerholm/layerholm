'use strict';
/* Layerholm – Settings › Power: the dialog "choose from Home Assistant": outlets with a power sensor, below them switches
   that can only be switched (no measurement), with a search field.
   Also the hint and question at a Tasmota device with several relays.
   Provides: settingsPickHaOutlets, settingsHa… helpers, settingsAppendStrips, settingsEvRelayHintHtml, settingsEvWireRelayOk.
   Depends on: basics.js ($, $$, esc, api, fmtNum, toast, fail), forms.js (formOpenModal); form-changes.js (formChangesCheck, formChangesDiff, formChangesConfirm).
   Classic script: all top-level names are global (other scripts use them) – do not rename. */
// Prefix: settings – global names in this file start with settings… (tools/global-names.mjs checks this)

/**
 * One row in the selection dialog "choose from Home Assistant".
 * @param {{ name: string, power: string, energy: string|null, switch: string|null, watts: number|null, source: string }} outlet
 * @param {number} index
 * @param {Set<string>} known sources already entered
 * @returns {string} HTML
 */
function settingsHaOutletRowHtml(outlet, index, known) {
  const already = known.has(outlet.source);
  const parts = [`${iconHtml('bolt')} ${esc(outlet.power)}`, outlet.energy ? `${iconHtml('trend')} ${esc(outlet.energy)}` : '', outlet.switch ? `${iconHtml('plug')} ${esc(
    outlet.switch)}` : '<span class="muted">ohne Schalter, nur messen</span>'].filter(Boolean);
  return `<label class="check" data-css="align-items:flex-start;margin:6px 0"><input type="checkbox" name="ha_${index}" value="${esc(outlet.source)}"${already
    ? ' checked disabled' : ''}>
    <span><b>${esc(outlet.name)}</b>${outlet.watts != null ? ` · ${fmtNum(outlet.watts, 0)} W` : ''}${already
      ? ' <span class="pill">schon eingetragen</span>' : ''}<br><small>${parts.join(' · ')}</small></span></label>`;
}

/**
 * Entities that already belong to an entered source with a power sensor.
 * @param {Set<string>} known sources entered in the form
 * @returns {Set<string>}
 */
function settingsHaMeasuredSwitches(known) {
  return new Set([...known].filter((line) => /^ha:.*sensor\./i.test(line))
    .flatMap((line) => line.replace(/^ha:/i, '').toLowerCase().split('|').map((part) => part.trim())));
}

/**
 * Section "switch only": collapsible with a search field, because there can be dozens of switches.
 * @param {{ name: string, entity: string, source: string, on: boolean|null }[]} plain
 * @param {Set<string>} known sources entered in the form
 * @param {boolean} open unfolded from the start (nothing with measurement to choose)
 * @returns {string} HTML
 */
function settingsHaPlainHtml(plain, known, open) {
  const lower = new Set([...known].map((line) => line.toLowerCase()));
  const taken = settingsHaMeasuredSwitches(known);
  const list = plain.filter((entry) => !taken.has(entry.entity));
  if (!list.length) return '';
  const rows = list.map((entry, i) => {
    const already = lower.has(entry.source);
    const status = entry.on === null ? 'nicht erreichbar' : entry.on ? 'gerade an' : 'gerade aus';
    return `<label class="check ha-plain-row" data-css="align-items:flex-start;margin:6px 0"><input type="checkbox" name="hs_${i}" value="${esc(entry.source)}"${already
      ? ' checked disabled' : ''}>
      <span data-css="min-width:0;overflow-wrap:anywhere"><b>${esc(entry.name)}</b> · ${status}${already ? ' <span class="pill">schon eingetragen</span>' : ''}<br>
      <small>${esc(entry.entity)}</small></span></label>`;
  }).join('');
  return `<details data-css="margin-top:10px" id="ha-plain"${open ? ' open' : ''}><summary><b>Nur schalten, ohne Messung</b> (${list.length})</summary>
      <p class="small muted" data-css="margin:6px 0">Die App kann diese Steckdosen nur ein- und ausschalten. Strom je Druck rechnet sie mit der Watt-Angabe des Druckers.</p>
      <label class="field">Suchen<input type="search" id="ha-plain-search" autocomplete="off" spellcheck="false"></label>
      <div id="ha-plain-list">${rows}</div>
    </details>`;
}

/** Filter the switch list while typing; Enter must not submit the dialog. @returns {void} */
function settingsHaWirePlainSearch() {
  const input = /** @type {HTMLInputElement|null} */ ($('#ha-plain-search'));
  if (!input) return;
  input.addEventListener('keydown', (ev) => { if (ev.key === 'Enter') ev.preventDefault(); });
  input.addEventListener('input', () => {
    const words = input.value.trim().toLowerCase();
    $$('.ha-plain-row').forEach((row) => { row.hidden = !row.textContent.toLowerCase().includes(words); });
  });
}

/**
 * Body of the selection dialog.
 * @param {{ outlets: any[], plain: any[], auto: boolean }} found answer of power/ha-outlets
 * @param {Set<string>} known sources entered in the form
 * @returns {string} HTML
 */
function settingsHaPickerBody(found, known) {
  const intro = found.outlets.length
    ? 'Je Steckdose ihr Leistungssensor. Energie (' + iconHtml('trend') + ') und Schalter (' + iconHtml('plug') +
      ') hat die App über den Namen zugeordnet, prüf das. Ohne Schalter misst Layerholm nur.'
    : 'Home Assistant kennt keinen Sensor mit Leistung in W. Du kannst Schalter wählen, die nur schalten.';
  return `<p class="small muted" data-css="margin-top:0">${found.auto ? 'Verbunden über das Home-Assistant-Add-on. ' : ''}${intro}</p>
      ${found.outlets.map((outlet, i) => settingsHaOutletRowHtml(outlet, i, known)).join('')}
      ${settingsHaPlainHtml(found.plain, known, !found.outlets.length)}`;
}

/**
 * Dialog: tick outlets from Home Assistant and adopt them into the list. The credentials in the form are saved beforehand
 * (as with "Save") – otherwise the query would still use the old ones and the address/key just typed would not count.
 * @param {HTMLFormElement} pwForm outlets form
 * @returns {Promise<void>}
 */
async function settingsPickHaOutlets(pwForm) {
  let found;
  try {
    await settingsEvSavePowerAccess(pwForm); // settings-events.js
    found = await api('GET', 'power/ha-outlets');
  } catch (e) { fail(e); return; }
  if (!found.outlets.length && !found.plain.length) { toast('Home Assistant kennt weder Sensoren mit Leistung in W noch Schalter'); return; }
  const known = new Set(pwForm.strips.value.split(/[\n,]+/).map((line) => line.trim()).filter(Boolean));
  formOpenModal({
    title: 'Steckdosen aus Home Assistant',
    body: settingsHaPickerBody(found, known),
    submitLabel: 'Übernehmen',
    /** Put the ticked sources into the outlet field. */
    onSubmit(values) { settingsAppendStrips(pwForm, Object.values(values)); },
  });
  settingsHaWirePlainSearch();
}

/** Append the chosen sources to the outlet field (no duplicates). @param {HTMLFormElement} pwForm @param {string[]} sources @returns {void} */
function settingsAppendStrips(pwForm, sources) {
  const lines = pwForm.strips.value.split(/[\n,]+/).map((line) => line.trim()).filter(Boolean);
  const added = sources.filter((source) => !lines.includes(source));
  pwForm.strips.value = [...lines, ...added].join('\n');
  toast(added.length ? `${added.length} Steckdose(n) übernommen, zum Abschluss „Speichern“` : 'Nichts Neues gewählt');
}
/**
 * Strip list and outlet assignment: the list goes only as typed here or as the server holds it, the assignment only for changed outlets.
 * @param {HTMLFormElement} pwForm outlet form
 * @param {Object<string, string>} map changed outlets
 * @returns {Promise<any>} answer of the server; null = the user keeps the form
 */
async function settingsEvSavePowerConfig(pwForm, map) {
  const list = formChangesDiff(pwForm, (d) => ({ strips: d.strips.trim() }));
  const now = await api('GET', 'power/config');
  const drawn = /** @type {any} */ ($('#pw-outlets')).pwMap || {};
  const listElsewhere = 'strips' in list && now.strips.join('\n') !== formChangesStartData(pwForm).strips.trim() && now.strips.join('\n') !== list.strips;
  const mapElsewhere = Object.keys(map).some((k) => (now.map?.[k] || '') !== (drawn[k] || '') && (now.map?.[k] || '') !== map[k]);
  const lines = [...(listElsewhere ? ['• Die Liste der Steckdosenleisten'] : []), ...(mapElsewhere ? ['• Die Zuordnung der Steckdosen'] : [])];
  if (lines.length && !formChangesConfirm(lines)) return null;
  return api('PUT', 'power/config', { strips: list.strips ?? now.strips.join('\n'), map });
}
/** Access fields of the outlet form. @param {Object<string, any>} d @returns {Object<string, any>} */
const settingsEvAccessBody = (d) => ({ fritz_host: d.fritz_host.trim(), fritz_user: d.fritz_user.trim(), ha_url: d.ha_url.trim(), fritz_pass: d.fritz_pass,
  ha_token: d.ha_token.trim() });
/**
 * Credentials first (querying the outlets needs them); only changed ones, empty password fields = keep. The form keeps its starting point: the strip list is not saved here
 * @param {HTMLFormElement} pwForm outlet form
 * @returns {Promise<boolean>} false = the user keeps the form
 */
async function settingsEvSavePowerAccess(pwForm) {
  const seen = /** @type {any} */ (pwForm).pwSeen;
  const edit = await formChangesCheck(pwForm, { build: settingsEvAccessBody, seen, load: () => api('GET', 'settings') });
  if (!edit) return false;
  if (Object.keys(edit.body).length) {
    state.settings = await api('PUT', 'settings', edit.body);
    Object.assign(seen || {}, state.settings);
  }
  pwForm.fritz_pass.value = ''; pwForm.ha_token.value = '';
  pwForm.fritz_pass.placeholder = state.settings.fritz_pass_set ? 'gespeichert, leer lassen' : '';
  pwForm.ha_token.placeholder = state.settings.ha_token_set ? 'gespeichert, leer lassen' : 'eyJhbGciOi…';
  secretDeleteShow(pwForm, 'fritz-pass', state.settings.fritz_pass_set);
  secretDeleteShow(pwForm, 'ha-token', state.settings.ha_token_set);
  return true;
}
/**
 * A Tasmota device with several relays: say that relay 1 counts without another choice, and ask once if something already hangs there.
 * @param {PowerConfig} r
 * @param {string} ip source
 * @param {{ ch: number, role?: string }[]} outlets
 * @returns {string} HTML
 */
function settingsEvRelayHintHtml(r, ip, outlets) {
  const first = outlets.find((o) => o.ch === 0)?.role;
  const ask = first && first !== 'other' && !(r.relays_ok || []).includes(ip);
  return `<div class="item small" data-css="flex-wrap:wrap"><span data-css="flex:1 1 16em">${outlets.length} Relais. Geschaltet wird nur das gewählte, sonst Relais 1.${ask
    ? ' <b>Hängt das Gerät wirklich an Relais 1?</b>' : ''}</span>${ask
    ? `<button type="button" class="btn small" data-relay-ok="${esc(ip)}">Ja, Relais 1</button>` : ''}</div>`;
}
/** The button that answers the question about relay 1. @param {Element} box @param {[string, string][]} roles @returns {void} */
function settingsEvWireRelayOk(box, roles) {
  $$('[data-relay-ok]', box).forEach((b) => b.addEventListener('click', lockedClick(async () => {
    try { settingsEvDrawOutlets(await api('PUT', 'power/config', { relay_ok: b.dataset.relayOk }), roles); } catch (e) { fail(e); }
  })));
}
