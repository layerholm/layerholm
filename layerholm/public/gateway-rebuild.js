'use strict';
/* Layerholm – deletion periods, pending deletions, deletion log and "rebuild gateway" of the guest gateway (feature "guest_gateway",
   server: lib/gateway/gateway-rebuild.js, lib/gateway/gateway-deletion-flow.js, lib/gateway/gateway-settings.js) on the guests page, tab „Fristen und Löschungen“
   (admin only). A deletion the gateway has not yet confirmed
   is shown in red: the guest account is locked, the deletion pending. */
// Prefix: rebuild – global names of this file are called rebuild… or REBUILD_… (tools/global-names.mjs checks this)

/**
 * Response of GET gateway/status (only the fields of this area).
 * @typedef {{ deletions_open?: Array<{ user_id: number, name: string|null, kind: string, since: string, attempts: number, last_error: string|null, app_part: boolean }>
 * }} RebuildStatus
 */
/**
 * Entry of the deletion log (GET gateway/deletion-log).
 * @typedef {{ id: number, time: string, kind: string, account_no: number, gateway: Record<string, number>|null, app: Record<string, number>|null, listed: boolean, notice:
 * string|null }} RebuildLog
 */
/**
 * State of the rebuild (GET gateway/rebuild, report also the response of POST).
 * @typedef {{ running: boolean, reserved: { reason?: string, at?: string }|null, auto: boolean, report: Record<string, any>|null }} RebuildState
 */

/** Switch of the setting: empty or missing counts as on (as in the app). @param {unknown} value @returns {boolean} */
const rebuildOn = (value) => String(value ?? 1) !== '0';
/**
 * State of a checkbox as 1 or 0.
 * @param {string} sel selector
 * @param {HTMLElement} box
 * @returns {number}
 */
const rebuildCheck = (sel, box) => (/** @type {HTMLInputElement|null} */ ($(sel, box))?.checked ? 1 : 0);
/** Time in milliseconds after which the area refreshes itself while a deletion is pending (like the refresh interval in gateway-guests.js) */
const REBUILD_REFRESH_MS = 10000;
/** Timer of the refresh (at most one runs) */
let rebuildTimer = 0;
/** Rows of the deletion log in the display */
const REBUILD_ROWS = 20;
/** Defaults of the periods (as in lib/gateway/gateway-settings.js), in case the settings do not supply them yet */
const REBUILD_DELETE_DAYS = 30, REBUILD_IP_DAYS = 7;
/** Every case in which the app rebuilds the gateway by itself (lib/gateway/gateway-rebuild.js: restore of the app, new or older gateway database) */
const REBUILD_WHEN = 'nach dem Zurückspielen einer Sicherung (auch beim Umzug) und wenn der Gast-Zugang neu aufgesetzt wurde oder seine Daten auf einem älteren Stand sind';
/** Confirmation before the rebuild */
const REBUILD_QUESTION = 'Gast-Zugang neu aufbauen?\n\nDie App stellt Konten, offene Einladungen und Wünsche im Gast-Zugang wieder her '
  + 'und sendet danach Funktionen, Katalog und Löschfristen. '
  + 'Gelöschte Gäste kommen nicht zurück. Die App ergänzt den Gast-Zugang nur und überschreibt nichts Neueres.';
/** Names of the counters in the deletion log: [singular, plural]; unknown keys appear as a readable word, never raw */
const REBUILD_COUNTER = { accounts: ['Konto', 'Konten'], invitations: ['Einladung', 'Einladungen'], sessions: ['Sitzung', 'Sitzungen'], wishes: ['Wunsch', 'Wünsche'],
  messages: ['Nachricht', 'Nachrichten'], files: ['Datei', 'Dateien'], photos: ['Foto', 'Fotos'], guest_images: ['Foto der Gäste', 'Fotos der Gäste'], links: ['Link', 'Links'],
  login_log: ['Anmeldeprotokoll-Eintrag', 'Anmeldeprotokoll-Einträge'], account: ['App-Konto', 'App-Konten'],
  wishes_deleted: ['Wunsch gelöscht', 'Wünsche gelöscht'], wishes_anonymized: ['Wunsch anonymisiert', 'Wünsche anonymisiert'],
  already_gone: ['schon vorher weg', 'schon vorher weg'], orphaned: ['verwaistes Konto', 'verwaiste Konten'] };
/** Names of the kinds in the deletion log */
const REBUILD_KINDS = { admin: 'Admin', admin_account: 'Admin (Konto)', self: 'Gast selbst', expired: 'Frist abgelaufen', guest: 'Gast',
  list: 'Löschliste', orphaned: 'Verwaist (Neuaufbau)', app_guests: 'Alte App-Gäste (Update)', old_wishes: 'Alte Wünsche (Update)', self_waiting: 'Gast selbst (wartet)',
  restored: 'Nach dem Zurückspielen erneut gelöscht', ...Object.fromEntries(LEGACY_DELETION_KINDS) };

/**
 * Counters of a part as text ("2 wishes · 1 account"); zeros dropped, plural correct, never a raw key.
 * @param {Record<string, number>|null} z
 * @returns {string}
 */
function rebuildCounterText(z) {
  if (!z) return 'nicht beteiligt';
  const t = Object.entries(z).filter(([, n]) => Number(n) > 0).map(([k, n]) => {
    const [invitation, more] = REBUILD_COUNTER[/** @type {keyof typeof REBUILD_COUNTER} */ (legacyValue('rebuildCounter', k))] || [k.replaceAll('_', ' '), k.replaceAll('_', ' ')];
    return `${n} ${Number(n) === 1 ? invitation : more}`;
  });
  return t.length ? t.join(' · ') : 'nichts vorhanden';
}
/**
 * Red display of the pending deletions.
 * @param {RebuildStatus} s
 * @returns {string} HTML
 */
function rebuildOpenHtml(s) {
  const o = s.deletions_open || [];
  if (!o.length) return '';
  const rows = o.map((z) => `<div class="line2">⚠ Konto ${esc(z.user_id)}${z.name ? ` (${esc(z.name)})` : ''}: seit ${esc(fmtDateTime(z.since))}, ${
    esc(z.attempts)} ${plural(z.attempts, 'Versuch', 'Versuche')}${z.last_error ? ` (${esc(z.last_error)})` : ''}</div>`).join('');
  return `<div class="notice small" role="alert"
    data-css="margin-top:8px;border-color:var(--danger);color:var(--danger);background:var(--danger-soft)"><b>Gesperrt, Löschung ausstehend (${o.length})</b>
    <div class="muted">Der Gast-Zugang hat die Löschung noch nicht bestätigt. Die App versucht es bei jedem Abholen erneut;
      das Konto bleibt bis dahin gesperrt.</div>${rows}</div>`;
}
/** Kind of a log entry in words. @param {string} kind @returns {string} */
const rebuildKind = (kind) => REBUILD_KINDS[/** @type {keyof typeof REBUILD_KINDS} */ (kind)] || kind.replaceAll('_', ' ');
/** Display texts of a log entry (the same for table and card). @param {RebuildLog} z @returns {string[]} time, kind, account, gateway, app, deletion list */
const rebuildCells = (z) => [
  fmtDateTime(z.time), rebuildKind(z.kind), `Nr. ${z.account_no}`, rebuildCounterText(z.gateway), rebuildCounterText(z.app), z.listed ? 'eingetragen' : 'nicht eingetragen',
];
/** Column headers of the log */
const REBUILD_HEADS = ['Zeit', 'Art', 'Konto', 'Gast-Zugang', 'App', 'Löschliste'];
/**
 * Deletion log: on a PC as a table, on a phone as cards (the table would cut off columns there); never with names.
 * @param {RebuildLog[]} e
 * @returns {string} HTML
 */
function rebuildLogHtml(e) {
  if (!e.length) return '<p class="small muted" data-css="margin:6px 0 0">Noch keine Löschung protokolliert.</p>';
  const cells = e.slice(0, REBUILD_ROWS).map(rebuildCells);
  const rows = cells.map((z) => `<tr>${z.map((t) => `<td>${esc(t)}</td>`).join('')}</tr>`).join('');
  const cards = cells.map(([time, kind, ...rest]) => `<div class="rebuild-card"><b>${esc(time)}</b> · ${esc(kind)}<dl>${rest.map((t, i) => `<dt>${REBUILD_HEADS[i + 2]}</dt>
    <dd>${esc(t)}</dd>`).join('')}</dl></div>`).join('');
  const all = e.length > REBUILD_ROWS ? settingsListButtonHtml('deletion-log', e.length) : ''; // the tab cuts the list, the page shows all (ui2-5)
  return `<div class="rebuild-table" data-css="margin-top:6px;overflow-x:auto"><table class="small rebuild-log">
    <thead><tr>${REBUILD_HEADS.map((k) => `<th>${k}</th>`).join('')}</tr></thead>
    <tbody>${rows}</tbody></table></div><div class="rebuild-cards">${cards}</div>${all}`;
}
/**
 * One entry of the deletion log as a row of the list page.
 * @param {RebuildLog} z
 * @returns {string} HTML
 */
function rebuildListsRow(z) {
  const [time, kind, account, gateway, app, list] = rebuildCells(z);
  return `<div class="item"><span class="grow"><b>${esc(time)}</b> · ${esc(kind)} · ${esc(account)}<div class="line2">Gast-Zugang: ${esc(gateway)}</div>
    <div class="line2">App: ${esc(app)}</div><div class="line2">Löschliste: ${esc(list)}</div></span></div>`;
}
/**
 * Search text of an entry.
 * @param {RebuildLog} z
 * @returns {string}
 */
function rebuildListsText(z) {
  return rebuildCells(z).join(' ');
}
/** The whole deletion log as a list page (settings list page, source: deletion log): sortable and searchable, way back to the periods tab. @type {ElistSource} */
const REBUILD_LIST = {
  title: 'Löschprotokoll des Gast-Zugangs', group: 'guests',
  back: '#guests?t=deadlines', empty: 'Hier steht, was die App im Gast-Zugang gelöscht hat.',
  /** All entries (the display in the tab shows only the newest). @returns {Promise<RebuildLog[]>} */
  load: async () => ((await api('GET', 'gateway/deletion-log?all=1')).entries || []),
  row: rebuildListsRow,
  searchHint: 'Art, Konto-Nr., Zeit …',
  text: rebuildListsText,
  sortings: [...settingsListTimeSortings((z) => z.time), settingsListNumberSorting('nr', 'Konto-Nr. (hohe zuerst)', (z) => z.account_no),
    settingsListTextSorting('kind', 'Art A–Z', (z) => rebuildKind(z.kind))],
  /** The entries have no buttons. @returns {void} */
  wire: () => {},
};
Object.assign(SETTINGS_LIST_SOURCES, { 'deletion-log': REBUILD_LIST });
/** Why a rebuild runs, in words: the app stores two reasons as codes. @param {string} reason @returns {string} */
const rebuildReason = (reason) => ({ restored: 'Sicherung zurückgespielt', reserved: 'von selbst' })[reason] || reason;
/**
 * Lines about accounts the rebuild deleted in the gateway (only what happened).
 * @param {Record<string, any>} k counters of the accounts
 * @returns {string} HTML
 */
function rebuildDeletedHtml(k) {
  /** One line about deleted accounts, nothing for none. */
  const line = (/** @type {number} */ n, /** @type {string} */ text) => (n > 0 ? `<div class="line2">${esc(n)} ${plural(n, 'Konto', 'Konten')} ${text}</div>` : '');
  return line(Number(k.deleted_in_gateway), 'im Gast-Zugang gelöscht, weil die App den Gast schon gelöscht hatte')
    + line(Number(k.orphans_deleted), 'im Gast-Zugang gelöscht, weil es in der App keinen Gast dazu gibt');
}
/**
 * Report of the last rebuild.
 * @param {Record<string, any>|null} b
 * @returns {string} HTML
 */
function rebuildReportHtml(b) {
  if (!b) return '';
  const k = b.accounts || {}, e = b.invitations || {}, w = b.wishes || {};
  const abw = (b.deviations || []).map((a) => `<div class="line2">⚠ ${esc(a)}</div>`).join('');
  return `<div class="notice small" data-css="margin-top:8px"><b>Letzter Neuaufbau vom ${esc(fmtDateTime(b.time))}</b> (${esc(rebuildReason(b.reason))})
    <div class="line2">${esc(k.created)} ${plural(k.created,
        'Konto', 'Konten')} angelegt, ${esc(k.existing)} schon vorhanden, ${esc(k.skipped_deleted)} wegen der Löschliste übersprungen</div>
    <div class="line2">${esc(e.restored)} ${plural(e.restored, 'Einladung', 'Einladungen')} zurück, ${esc(e.without_link)} ohne Link (neu einladen)</div>
    <div class="line2">${esc(w.sent_back)} ${plural(w.sent_back, 'Wunsch', 'Wünsche')} samt ${esc(w.messages)} ${plural(w.messages,
        'Nachricht', 'Nachrichten')} zurückgeschickt${w.too_old ? `, ${esc(w.too_old)} zu alt` : ''}</div>${rebuildDeletedHtml(k)}${abw}</div>`;
}
/**
 * The two switches of the area: remember deletion and rebuild by itself.
 * @param {Record<string, any>} st settings
 * @returns {string} HTML
 */
function rebuildSwitchHtml(st) {
  return `<label class="field" data-jump="gateway_delete_queue"><span><input type="checkbox" id="rebuild-queue"${rebuildOn(st.gateway_delete_queue) ? ' checked' : ''}>
    Löschung merken, wenn der Gast-Zugang nicht antwortet</span><small class="muted">Aus: Ist der Gast-Zugang nicht erreichbar,
      bleibt alles unverändert und du siehst den Fehler</small></label>
  <label class="field" data-jump="gateway_rebuild_auto"><span><input type="checkbox" id="rebuild-auto"${rebuildOn(st.gateway_rebuild_auto) ? ' checked' : ''}>
    Gast-Zugang von selbst neu aufbauen</span><small class="muted">An: ${REBUILD_WHEN}. Aus: Der Neuaufbau läuft nur auf Knopfdruck</small></label>`;
}
/**
 * Area: deletion periods, pending deletions, log, rebuild.
 * @param {RebuildStatus} s
 * @param {RebuildLog[]} prot
 * @param {RebuildState} n
 * @returns {string} HTML
 */
function rebuildAreaHtml(s, prot, n) {
  const st = state.settings || {};
  const reserved = n.reserved ? `<span class="pill new">vorgemerkt${n.reserved.reason ? `: ${esc(rebuildReason(n.reserved.reason))}` : ''}</span>` : '';
  return `<div class="section-title" data-css="margin-top:12px"><span>Gast-Zugang: Löschfristen und Neuaufbau</span></div>
    <div class="form-grid">
      <label class="field" data-jump="gateway_delete_days">Gast-Zugang löscht abgeschlossene Wünsche und abgelaufene Konten nach … Tagen
        <input id="rebuild-delete-days" inputmode="numeric" value="${esc(st.gateway_delete_days ?? REBUILD_DELETE_DAYS)}">
        <small class="muted">gezählt ab der letzten Änderung am Wunsch und ab dem Ablauf des Kontos; offene Wünsche und dauerhafte Konten löscht der Gast-Zugang nie</small></label>
      <label class="field" data-jump="gateway_ip_days">Gast-Zugang hält Internetadressen … Tage<input id="rebuild-ip-days" inputmode="numeric"
        value="${esc(st.gateway_ip_days ?? REBUILD_IP_DAYS)}">
        <small class="muted">Anmeldeprotokoll des Gast-Zugangs; danach löscht der Gast-Zugang die Adressen</small></label></div>
    ${rebuildSwitchHtml(st)}
    <button type="button" class="btn sm" id="rebuild-save">Fristen speichern</button>
    <p class="small muted" data-css="margin:6px 0 0">Die App meldet die Fristen des Gast-Zugangs beim nächsten Abholen (Werkstattname,
      Datenschutz-Kontakt und „Gast löscht selbst“ gehen mit).</p>
    ${rebuildOpenHtml(s)}
    <div class="section-title" data-css="margin-top:12px"><span>Löschprotokoll</span></div>
    <p class="small muted" data-css="margin:0">Zeit und Anzahlen je Teil (Gast-Zugang, App, Löschliste), nie Namen. Ein Jahr lang.</p>${rebuildLogHtml(prot)}
    <div class="section-title" data-css="margin-top:12px"><span>Gast-Zugang neu aufbauen</span> ${reserved}</div>
    <p class="small" data-css="margin:0 0 8px">Beim Neuaufbau stellt die App Konten, offene Einladungen und Wünsche im Gast-Zugang wieder her
      (alle Gäste, deren Konto die App kennt). Modell-Dateien, Fotos und die Antworten der Materialberatung kommen dabei
      nicht zurück. In der App bleiben die Dateien und Fotos. ${n.auto ? `Er läuft von selbst ${REBUILD_WHEN}.` : 'Er läuft jetzt nur auf Knopfdruck.'}</p>
    <button type="button" class="btn primary" id="rebuild-rebuild"${n.running ? ' disabled' : ''}>Gast-Zugang neu aufbauen</button>${rebuildReportHtml(n.report)}`;
}
/**
 * Connect the buttons.
 * @param {HTMLElement} box
 * @returns {void}
 */
function rebuildWire(box) {
  const save = $('#rebuild-save', box);
  save?.addEventListener('click', () => withBusy(/** @type {HTMLButtonElement} */ (save), async () => {
    const body = formChangesOnly({ gateway_delete_days: inputValue('#rebuild-delete-days', box), gateway_ip_days: inputValue('#rebuild-ip-days', box),
      gateway_delete_queue: rebuildCheck('#rebuild-queue', box), gateway_rebuild_auto: rebuildCheck('#rebuild-auto', box) },
    { gateway_delete_days: $('#rebuild-delete-days', box), gateway_ip_days: $('#rebuild-ip-days', box), gateway_delete_queue: $('#rebuild-queue', box),
      gateway_rebuild_auto: $('#rebuild-auto', box) });
    if (Object.keys(body).length) state.settings = await api('PUT', 'settings', body);
    formChangesRemember(box);
    toast(Object.keys(body).length ? 'Gespeichert' : 'Nichts geändert');
  }, 'speichert …').catch(fail));
  const fresh = $('#rebuild-rebuild', box);
  fresh?.addEventListener('click', () => {
    if (!confirm(REBUILD_QUESTION)) return;
    withBusy(/** @type {HTMLButtonElement} */ (fresh), async () => { await api('POST', 'gateway/rebuild', { confirmed: true }); }, 'läuft …')
      .then(() => rebuildArea(box)).catch((e) => { fail(e); rebuildArea(box); });
  });
}
/**
 * Load, draw and wire up the area (only with feature "guest_gateway", admin only).
 * @param {HTMLElement|null} box container
 * @returns {Promise<void>}
 */
async function rebuildArea(box) {
  if (!box || !feat('guest_gateway') || !isAdmin()) return;
  let s, prot, n;
  try { [s, prot, n] = await Promise.all([api('GET', 'gateway/status'), api('GET', 'gateway/deletion-log'), api('GET',
    'gateway/rebuild')]); } catch { return; /* without permission or feature: area stays empty */ }
  box.innerHTML = rebuildAreaHtml(s, prot.entries || [], n);
  rebuildWire(box);
  rebuildScheduleRefresh(box, s);
}
/**
 * While a deletion is pending, the area redraws itself after a short time as long as it is still on the page (like the guest list).
 * Whoever is typing in a field of the area is not overwritten: then it is redrawn later.
 * @param {HTMLElement} box
 * @param {RebuildStatus} s
 * @returns {void}
 */
function rebuildScheduleRefresh(box, s) {
  clearTimeout(rebuildTimer);
  if (!(s.deletions_open || []).length) return;
  rebuildTimer = window.setTimeout(() => {
    if (!document.body.contains(box)) return;
    if (box.contains(document.activeElement) && document.activeElement !== document.body) { rebuildScheduleRefresh(box, s); return; }
    rebuildArea(box).catch(() => {}); // network briefly gone: again on the next visit
  }, REBUILD_REFRESH_MS);
}
