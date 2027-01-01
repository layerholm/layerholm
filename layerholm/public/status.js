/* ---------- Status: all services and drives at a glance (More › App › Status) ---------- */
// Prefix: status – global names in this file are named status… or STATUS_… (checked by tools/global-names.mjs)
const STATUS_ICON = { ok: '✓', warn: '!', error: '✕', off: '–', info: 'i' };
const STATUS_TXT = { ok: 'läuft', warn: 'prüfen', error: 'Fehler', off: 'aus', info: 'Hinweis aus dem Betrieb' };
/** Color class per state: “info” (work during operation) uses the neutral gray of “off” and never counts toward the overall state */
const STATUS_CLASS = { ok: 'ok', warn: 'warn', error: 'error', off: 'off', info: 'off' };
const STATUS_COLOR_WARN = '#f08c00';
const STATUS_COLOR_ERROR = '#e03131';
/** @type {Intl.DateTimeFormatOptions} */
const STATUS_TIME_FORMAT = { hour: '2-digit', minute: '2-digit', second: '2-digit' };
const STATUS_MS_PER_MIN = 60_000;
const STATUS_MIN_PER_H = 60;
const STATUS_MIN_PER_DAY = 1440;
/** Up to this many hours the age reads "vor 3 Std.", beyond it "vor 2 Tagen" */
const STATUS_HOURS_AS_TIME = 48;
const STATUS_AV_BUTTON_TEXT = 'Signaturen aktualisieren';

/**
 * Types of the status page, the log and the change list.
 * @typedef {{ state: 'ok'|'warn'|'error'|'off', free: number, total: number, path: string, used_by: string[] }} StatusDrive
 * @typedef {{ group: string, name: string, text: string, state: 'ok'|'warn'|'error'|'off'|'info', action?: string, hash?: string }} StatusItem
 * @typedef {{ at: string, platform: { label: string }, items: StatusItem[], drives: StatusDrive[], updates: StatusUpdates, legacy_use?: StatusLegacyUse }} StatusReport
 * @typedef {{ errors: number, warnings: number, notes: number }} StatusCounts errors and warnings determine the overall state, notes (info) do not
 * @typedef {{ id: number, ts: string, level: string, area?: string, user?: string, text: string }} LogEntry Entry from GET log
 * @typedef {{ items: LogEntry[], counts_24h?: Object<string,number> }} LogPage Response of GET log (count per level for the last 24 h)
 * @typedef {{ title: string, md: string, operators_only?: boolean }} ChangelogEntry Version from GET changelog (title and Markdown)
 */

/** Without user management (isAdmin missing) everyone counts as admin @returns {boolean} */
const statusViewerIsAdmin = () => isAdmin();

/** Counts errors and notes (drives that are not “ok” count as a note). @param {StatusReport} report @returns {StatusCounts} */
function statusCounts(report) {
  const errors = report.items.filter((i) => i.state === 'error').length;
  const warnings = report.items.filter((i) => i.state === 'warn').length + report.drives.filter((d) => d.state !== 'ok').length;
  const notes = report.items.filter((i) => i.state === 'info').length;
  return { errors, warnings, notes };
}

/** Short text for the header line. @param {StatusCounts} options @returns {string} */
function statusTopinfoText({ errors, warnings }) {
  if (errors) return `${errors} Fehler`;
  if (warnings) return `${warnings} zum Prüfen`;
  return 'alles in Ordnung';
}

/** Overall state for the large icon. @param {StatusCounts} options @returns {'ok'|'warn'|'error'} */
function statusOverallState({ errors, warnings }) {
  if (errors) return 'error';
  if (warnings) return 'warn';
  return 'ok';
}

/** Heading of the header card. @param {StatusCounts} options @returns {string} */
function statusHeadline({ errors, warnings }) {
  if (errors) return `${errors} ${errors === 1 ? 'Dienst hat' : 'Dienste haben'} einen Fehler`;
  if (warnings) return `Läuft, ${warnings} ${warnings === 1 ? 'Punkt' : 'Punkte'} zum Prüfen`;
  return 'Alles läuft';
}

/**
 * Header card with overall state, check time and the buttons “Log” / “Check again”
 * @param {StatusReport} report
 * @param {StatusCounts} counts
 * @returns {string} HTML
 */
function statusOverviewHtml(report, counts) {
  const overall = statusOverallState(counts);
  const checkedAt = new Date(report.at).toLocaleTimeString('de-DE', STATUS_TIME_FORMAT);
  return `<div class="card card-pad st-head">
      <span class="st-ic st-${overall}" data-css="flex-basis:40px;height:40px;font-size:1.2rem">${STATUS_ICON[overall]}</span>
      <span class="grow"><b>${statusHeadline(counts)}</b>
        <div class="small muted">Geprüft ${checkedAt} · ${esc(report.platform.label)}${statusNotesText(counts.notes)}</div></span>
      <span class="st-head-btns">${statusViewerIsAdmin() ? '<a class="btn sm" href="#log">' + iconHtml('file') + ' Protokoll</a>' : ''}
      <button type="button" class="btn sm" id="st-again">↻ Neu prüfen</button></span>
    </div>`;
}

/** Addition to the header card for notes from operation. @param {number} notes @returns {string} */
const statusNotesText = (notes) => (notes ? ` · ${notes} ${notes === 1 ? 'Hinweis' : 'Hinweise'} aus dem Betrieb` : '');

/** Used share of the drive in percent (rounded). @param {StatusDrive} drive @returns {number} */
const statusDriveUsedPct = (drive) => Math.round(((drive.total - drive.free) / drive.total) * 100);

/**
 * Bar color per state.
 * @param {'ok'|'warn'|'error'|'off'} state
 * @returns {string} CSS color
 */
function statusDriveColor(state) {
  if (state === 'ok') return 'var(--accent)';
  if (state === 'warn') return STATUS_COLOR_WARN;
  return STATUS_COLOR_ERROR;
}

/**
 * One drive: free space, usage bar, who uses it.
 * @param {StatusDrive} drive
 * @returns {string} HTML
 */
function statusDriveRowHtml(drive) {
  const usedPct = statusDriveUsedPct(drive);
  return `<div class="st-row"><span class="st-ic st-${STATUS_CLASS[drive.state]}">${STATUS_ICON[drive.state]}</span><span class="grow" data-css="min-width:0">
        <b>${fmtBytes(drive.free)} frei</b> <span class="muted small">von ${fmtBytes(drive.total)} (${usedPct} % belegt)</span>
        <div class="st-bar"><i data-css="width:${usedPct}%;background:${cssCol(statusDriveColor(drive.state))}"></i></div>
        <div class="small muted">${esc(drive.used_by.join(' · '))}${drive.path ? `: <code data-css="overflow-wrap:anywhere">${esc(drive.path)}</code>` : ''}</div></span></div>`;
}

/**
 * Section „Speicherplatz“ with all drives.
 * @param {StatusDrive[]} drives
 * @returns {string} HTML
 */
function statusDrivesHtml(drives) {
  return `<div class="section-title"><span>Speicherplatz</span><span>${drives.length} ${drives.length === 1 ? 'Laufwerk' : 'Laufwerke'}</span></div>
    <div class="card">${drives.map(statusDriveRowHtml).join('')}</div>`;
}

/**
 * Buttons of a row: “Open” link, for camera errors “Reset” in front of it (admin only), for virus signatures their button.
 * @param {StatusItem} item
 * @param {string|undefined} cameraId printer ID for a camera row
 * @returns {string[]} HTML per button
 */
function statusItemButtons(item, cameraId) {
  const needsAttention = item.state === 'error' || item.state === 'warn' || item.state === 'info';
  const admin = statusViewerIsAdmin();
  return [
    cameraId && admin ? `<button type="button" class="btn sm" data-st-camera="${cameraId}">Zurücksetzen</button>` : '',
    item.action === 'virus_scan' && admin ? `<button type="button" class="btn sm" data-st-av>${STATUS_AV_BUTTON_TEXT}</button>` : '',
    item.hash && needsAttention ? `<a class="btn sm" href="${esc(item.hash)}">Öffnen</a>` : '',
  ].filter(Boolean);
}

/**
 * A service with state; optionally buttons (virus signatures, reset camera, link to the setting). The buttons of a camera row
 * sit below the long text so that it is not squeezed into a narrow column on a phone.
 * @param {StatusItem} item
 * @returns {string} HTML
 */
function statusItemRowHtml(item) {
  const cameraId = (/^camera:(\d+)$/.exec((item.action || '')) || [])[1];
  const buttons = statusItemButtons(item, cameraId);
  const below = cameraId ? `<div class="btn-row" data-css="margin-top:8px">${buttons.join('')}</div>` : '';
  return `<div class="st-row"><span class="st-ic st-${STATUS_CLASS[item.state]}" title="${STATUS_TXT[item.state]}">${STATUS_ICON[item.state]}</span>
        <span class="grow" data-css="min-width:0"><b>${esc(item.name)}</b><div class="small muted" data-css="word-break:break-word">${esc(item.text)}</div>${below}</span>
        ${cameraId ? '' : buttons.join('')}</div>`;
}

/**
 * Services by group (order as delivered by the server)
 * @param {StatusItem[]} items
 * @returns {string} HTML
 */
function statusGroupsHtml(items) {
  const groups = [...new Set(items.map((i) => i.group))];
  return groups.map((group) => `<div class="section-title"><span>${esc(group)}</span></div>
      <div class="card">${items.filter((i) => i.group === group).map(statusItemRowHtml).join('')}</div>`).join('');
}

/** @typedef {{ old: string, new: string, count: number, first_at?: string, last_at?: string }} StatusLegacyHit */
/**
 * Server counters for old API paths and old env variables since process start (field legacy_use, lib/core/legacy-use.js).
 * @typedef {{ since: string, api_paths: StatusLegacyHit[], env: StatusLegacyHit[], scripts?: StatusLegacyHit[], stored?: StatusLegacyHit[],
 *   read?: StatusLegacyHit[] }} StatusLegacyUse
 */

/**
 * Row “Old words read” (counter of kind read), empty without hits.
 * @param {StatusLegacyHit[]|undefined} hits
 * @returns {string} HTML
 */
function statusLegacyReadHtml(hits) {
  if (!Array.isArray(hits) || !hits.length) return '';
  const list = hits.map((h) => `${esc(h.old)} (${Number(h.count) || 0}×)`).join(', ');
  return `<div data-css="margin-top:4px">Alte Wörter gelesen (Adressen, Telegram-Tasten, gespeicherte Daten): ${list}.</div>`;
}

/**
 * Section “Old names”: which old API paths and old environment variables have been used since the start. If the field is missing
 * (older server), nothing appears. This allows measuring later whether the old names can be dropped.
 * @param {StatusLegacyUse|undefined} use
 * @returns {string} HTML
 */
function statusLegacyHtml(use) {
  if (!use || !Array.isArray(use.api_paths)) return '';
  const env = Array.isArray(use.env) ? use.env : [];
  const since = use.since ? new Date(use.since).toLocaleString('de-DE', { dateStyle: 'short', timeStyle: 'short' }) : '';
  const total = use.api_paths.reduce((n, h) => n + (Number(h.count) || 0), 0);
  /** One line per old name. @param {StatusLegacyHit} h @returns {string} */
  const row = (h) => `<code>${esc(h.old)}</code> → <code>${esc(h.new)}</code>`;
  const MAX_ROWS = 5;
  const top = use.api_paths.slice(0, MAX_ROWS).map((h) => `${row(h)} (${Number(h.count) || 0}×)`).join(', ');
  const more = use.api_paths.length > MAX_ROWS ? ' …' : '';
  const paths = total ? `Alte Adressen der App wurden ${total}-mal aufgerufen: ${top}${more}` : 'Niemand hat eine alte Adresse der App aufgerufen';
  const names = env.length
    ? `Alte Umgebungsvariablen (Einstellungen außerhalb der App, zum Beispiel in der Dienstdatei) sind gesetzt: ${env.map(row).join(', ')}`
    : 'Keine alte Umgebungsvariable (Einstellung außerhalb der App) gesetzt';
  const scripts = Array.isArray(use.scripts) && use.scripts.length
    ? `<div data-css="margin-top:4px">Alte Namen von Skripten, Schaltern, Diensten und Dateien beim Einrichten benutzt: ${
      use.scripts.map((h) => `${row(h)} (${Number(h.count) || 0}×)`).join(', ')}.</div>` : '';
  return `<div class="section-title"><span>Alte Namen</span></div>
    <div class="card card-pad small" id="st-legacy"><div>${paths}.</div><div data-css="margin-top:4px">${names}.</div>${scripts}${statusLegacyReadHtml(use.read)}
      <div class="muted" data-css="margin-top:4px">Gezählt seit dem letzten Start${since ? ` (${esc(since)})` : ''}.
        Alte Namen laufen weiter, du musst nichts tun.</div></div>`;
}

/** @typedef {{ text: string, available?: boolean|null, an?: boolean, url?: string, setup_url?: string,
 *   self?: { state: string, command: string, system?: string }|null }} StatusUpdates State of the update check from the server */

/** What „Updates“ says about installing on a click (admins only; only where the helper can exist). */
const STATUS_SELF_WORDS = {
  ready: 'Neue Versionen spielst du im Fenster „Update verfügbar“ mit <i>Jetzt installieren</i> ein.',
  off: 'Der Update-Helfer ist eingerichtet, das Einspielen auf Klick ist aber ausgeschaltet (<i>Einstellungen › Funktionen</i>).',
  no_key: 'Der Update-Helfer hat keinen Schlüssel und spielt nichts ein. Nimm den Befehl aus dem Fenster „Update verfügbar“.',
  no_helper: 'Für das Einspielen auf Klick fehlt noch der Update-Helfer. Führe einmal diesen Befehl auf dem Rechner aus, auf dem Layerholm läuft. '
    + 'Er spielt dabei auch die neueste Version ein. Sichere vorher, in Proxmox den Container.',
};
/** The same on Windows, where the setup sets up the helper. */
const STATUS_SELF_WINDOWS = {
  no_key: 'Der Update-Helfer hat keinen Schlüssel und spielt nichts ein. Führe das neueste Setup von Hand aus.',
  no_helper: 'Für das Einspielen auf Klick fehlt noch der Update-Helfer. Lade das neueste Setup von der Projektseite, starte es und kreuze '
    + '<i>Update-Helfer einrichten</i> an. Deine Daten und Einstellungen bleiben.',
};
/** @param {StatusUpdates['self']} self @returns {string} HTML */
function statusSelfHtml(self) {
  const words = (self?.system === 'windows' && STATUS_SELF_WINDOWS[self.state]) || STATUS_SELF_WORDS[self?.state || ''];
  if (!self || !isAdmin() || !words) return '';
  const command = self.command ? `<pre class="upd-cmd" id="st-update-command">${esc(self.command)}</pre>
    <button type="button" class="btn sm" id="st-update-copy">Befehl kopieren</button>` : '';
  return `<div id="st-update-self" data-css="margin-top:8px">${words}${command}</div>`;
}

/**
 * Links to a new version: release page and – only on Windows, if there is a setup – the download. Nothing is run
 * automatically: you start the downloaded setup yourself (it stops the service, replaces the program, data stays).
 * @param {StatusUpdates} updates
 * @returns {string} HTML (empty without a new version or for foreign addresses)
 */
function statusUpdateLinksHtml(updates) {
  if (!updates.available) return '';
  /** Only addresses on github.com. @param {string|undefined} u @returns {boolean} */
  const ok = (u) => !!u && /^https:\/\/github\.com\//.test(u);
  const show = isAdmin() ? '<button type="button" class="btn sm primary" id="st-update-show">Update ansehen</button>' : '';
  const setup = ok(updates.setup_url) ? `<a class="btn sm" href="${esc(updates.setup_url)}" rel="noopener" id="st-update-setup">${
    iconHtml('download')} Setup herunterladen</a>` : '';
  const pageNo = ok(updates.url) ? `<a class="btn sm" href="${esc(updates.url)}" target="_blank" rel="noopener" id="st-update-page">Neuerungen ansehen</a>` : '';
  return show + setup + pageNo;
}

/**
 * Section “Updates” with button “What's new?”; for a new version links (only addresses from the project page, nothing else).
 * @param {StatusUpdates} updates
 * @returns {string} HTML
 */
function statusUpdatesHtml(updates) {
  const on = !!updates.an;
  const check = isAdmin() && on ? '<button type="button" class="btn sm" id="st-update-check">Jetzt prüfen</button>' : '';
  const toggle = isAdmin() ? `<button type="button" class="btn sm" id="st-update-toggle">${on ? 'Suche ausschalten' : 'Nach neuen Versionen suchen'}</button>` : '';
  return `<div class="section-title"><span>Updates</span></div>
    <div class="card card-pad small" id="st-updates"><span class="muted">${esc(
      updates.text)} Die laufende Version steht weiter
        unten bei „Layerholm“.</span><div class="btn-row" data-css="margin-top:8px">
        <button type="button" class="btn sm" id="st-news">Was ist neu?</button>${statusUpdateLinksHtml(updates)}${check}${toggle}</div>${statusSelfHtml(updates.self)}</div>`;
}

/** „Jetzt prüfen“: ask GitHub at once and show the result on the page. @param {MouseEvent} ev @returns {Promise<void>} */
async function statusUpdateCheckNow(ev) {
  const button = /** @type {HTMLButtonElement} */ (ev.currentTarget);
  await withBusy(button, async () => {
    const answer = await api('POST', 'update/check');
    if (!answer.checked) toast('GitHub lässt gerade keine Abfrage zu. Versuche es später noch einmal.');
    await Promise.all([statusReload(), updMarkRefresh()]);
  }, 'Prüft …', { staysBlocked: true });
}

/**
 * Switches the search for new versions on or off (feature “update_check”, on by default).
 * @param {boolean} on
 * @returns {Promise<void>}
 */
async function statusUpdateSwitch(on) {
  state.settings = await api('PUT', 'settings', { ui: { features: { update_check: on } } });
  await updMarkRefresh();
}

/** Update virus signatures (admin only) and show the result. @param {MouseEvent} ev @returns {Promise<void>} */
async function statusRefreshVirusSignatures(ev) {
  const button = /** @type {HTMLButtonElement} */ (ev.currentTarget);
  await withBusy(button, async () => {
    const result = await api('POST', 'status/virus-scan');
    formOpenModal({ title: result.ok ? 'Virenscanner' : 'Virenscanner: Problem', body: `<p>${esc(result.text)}</p>`, submitLabel: 'OK', cancelLabel: 'Schließen', onSubmit() {} });
    await statusReload();
  }, 'Lädt … (kann einige Minuten dauern)', { staysBlocked: true });
}

/** Clear a printer's camera errors (admin only) and reload the page. @param {MouseEvent} ev @returns {Promise<void>} */
async function statusResetCamera(ev) {
  const button = /** @type {HTMLButtonElement} */ (ev.currentTarget);
  await withBusy(button, async () => {
    await api('POST', 'status/camera', { id: Number(button.dataset.stCamera) });
    await statusReload();
  }, 'Setzt zurück …', { staysBlocked: true });
}

/** Connect the buttons of the status page. @returns {void} */
function statusWire() {
  $('#st-again').addEventListener('click', (ev) => withBusy(/** @type {HTMLButtonElement} */ (ev.currentTarget), statusReload, 'Prüft …', { staysBlocked: true }));
  $('#st-news').addEventListener('click', () => statusShowWhatsNew(true));
  $('#st-update-check')?.addEventListener('click', statusUpdateCheckNow);
  $('#st-update-show')?.addEventListener('click', () => updOpen().catch(fail));
  $('#st-update-copy')?.addEventListener('click', () => updCopy($('#st-update-command').textContent));
  $('#st-update-toggle')?.addEventListener('click', lockedClick(async (ev) => {
    const on = /Suche ausschalten/.test(/** @type {HTMLElement} */ (ev.currentTarget).textContent);
    try { await statusUpdateSwitch(!on); await statusReload(); } catch (e) { fail(e); }
  }));
  $('[data-st-av]')?.addEventListener('click', statusRefreshVirusSignatures);
  $$('[data-st-camera]').forEach((b) => b.addEventListener('click', statusResetCamera));
}

/**
 * Bring the row with the first error (otherwise the first note) into view and briefly highlight it. The groups of the status page
 * are never collapsed, so nothing needs to be expanded.
 * @returns {void}
 */
function statusJumpToFirstProblem() {
  const icon = document.querySelector('.st-row .st-ic.st-error') || document.querySelector('.st-row .st-ic.st-warn');
  const row = icon && icon.closest('.st-row');
  if (row) jumpShow(/** @type {HTMLElement} */ (row));
}

/**
 * Make the header line's short text clickable (mouse and keyboard) when there are errors or notes.
 * @param {StatusCounts} counts
 * @returns {void}
 */
function statusTopinfoLink({ errors, warnings }) {
  if (!errors && !warnings) return;
  const el = $('#topinfo');
  el.setAttribute('role', 'button'); el.setAttribute('tabindex', '0'); el.title = 'Zur ersten Meldung springen';
  el.classList.add('topinfo-link');
  el.onclick = statusJumpToFirstProblem;
}

/**
 * Response of GET gateway/status (the same as on the guests page).
 * @typedef {{ enabled: boolean, configured: boolean, connected: boolean, last_sync?: number|null, last_error?: string,
 *   version_mismatch?: boolean, gateway_files?: boolean|null }} StatusGatewayState
 */

/**
 * Time distance since a point in time in words („vor 5 Min.“).
 * @param {number} ms Point in time in milliseconds
 * @param {number} [now] Comparison time (for tests)
 * @returns {string}
 */
function statusAgoText(ms, now = Date.now()) {
  const min = Math.max(0, Math.floor((now - ms) / STATUS_MS_PER_MIN));
  if (min < 1) return 'gerade eben';
  if (min < STATUS_MIN_PER_H) return `vor ${min} Min.`;
  return min < STATUS_MIN_PER_H * STATUS_HOURS_AS_TIME ? `vor ${Math.round(min / STATUS_MIN_PER_H)} Std.` : `vor ${Math.round(min / STATUS_MIN_PER_DAY)} Tagen`;
}

/**
 * Row “guest gateway” for the “Services” group from the state that the guests page also uses (l12d3-3).
 * @param {(StatusGatewayState & { failed?: boolean })|null} s null = not for this reader (no row); failed = the state could not be loaded
 * @param {number} [now] Comparison time (for tests)
 * @returns {StatusItem|null}
 */
function statusGatewayItem(s, now = Date.now()) {
  if (!s) return null;
  const base = { group: 'Dienste', name: 'Gast-Zugang', hash: '#guests' };
  if (s.failed) return { ...base, state: 'warn', text: 'Der Stand konnte nicht geladen werden.' };
  if (!s.enabled) return { ...base, state: 'off', text: 'aus (Funktion „Gast-Zugang“ ist ausgeschaltet)' };
  if (!s.configured) return { ...base, state: 'warn', text: 'an, aber noch mit keinem Gast-Zugang verbunden. Wie du ihn einschaltest, steht auf der Seite Gäste' };
  if (!s.connected) {
    const reason = s.version_mismatch ? 'App und Gast-Zugang haben verschiedene Fassungen' : s.last_error || 'keine Antwort';
    return { ...base, state: 'warn', text: `an, aber nicht verbunden: ${reason}` };
  }
  const lastSync = s.last_sync ? `letzter Abgleich ${statusAgoText(s.last_sync, now)}` : 'noch kein Abgleich';
  const files = typeof s.gateway_files === 'boolean' ? ` · Dateien von Gästen: ${s.gateway_files ? 'an' : 'aus'}` : '';
  return { ...base, state: 'ok', text: `an, verbunden · ${lastSync}${files}` };
}

/** Load the state of the guest gateway (admin only); null without permission. @returns {Promise<any>} state, or { failed: true } */
async function statusGatewayLoad() {
  if (!statusViewerIsAdmin()) return null;
  try { return await api('GET', 'gateway/status'); } catch { return { failed: true }; /* a missing row would look like all is well */ }
}

/** “Status” page: all services and drives. @param {URLSearchParams} [qs] t=updates: scroll to the update card @returns {Promise<void>} */
async function renderStatus(qs) {
  routerSetTitle('Status & Updates');
  view.innerHTML = '<div class="empty">Prüfe alle Dienste …</div>';
  let report, gateway;
  try { [report, gateway] = [await api('GET', 'status'), await statusGatewayLoad()]; } catch (e) {
    view.innerHTML = `<div class="empty">${esc(e.message)}</div>`;
    return;
  }
  statusDraw(report, gateway);
  // the search leads to „Jetzt prüfen“ (help-targets.js)
  if (qs?.get('t') === 'updates' && !qs.has('f') && $('#st-updates')) jumpShow($('#st-updates'));
}

/**
 * Check again after an action on the page. The page stays as it is until the new state is there, and the place where somebody reads stays too.
 * @returns {Promise<void>}
 */
async function statusReload() {
  const [report, gateway] = [await api('GET', 'status'), await statusGatewayLoad()];
  // meanwhile on another page: nothing to redraw
  if (!$('#st-again')) return;
  const y = window.scrollY;
  statusDraw(report, gateway);
  window.scrollTo(0, y);
}

/** Draw the page from the answer of the server. @param {any} report @param {StatusGatewayState|null} gateway @returns {void} */
function statusDraw(report, gateway) {
  const gatewayRow = statusGatewayItem(gateway);
  if (gatewayRow) { const i = report.items.findLastIndex((x) => x.group === 'Dienste'); report.items.splice(i < 0 ? report.items.length : i + 1, 0, gatewayRow); }
  const counts = statusCounts(report);
  routerSetTopinfo(statusTopinfoText(counts));
  statusTopinfoLink(counts);
  view.innerHTML = `\n    \n    ${statusOverviewHtml(report, counts)}
    ${statusUpdatesHtml(report.updates)}
    ${statusDrivesHtml(report.drives)}
    ${statusGroupsHtml(report.items)}
    ${statusLegacyHtml(report.legacy_use)}
    <p class="small muted" data-css="margin:10px 2px 0">✓ läuft · ! prüfen · ✕ Fehler · – nicht eingerichtet oder abgeschaltet (kein Problem)
      · i Hinweis aus dem Betrieb (kein Problem).</p>`;
  statusWire();
}
ROUTES.status = renderStatus;

/* ---------- Log: errors, notes and who changed what (admin only) ---------- */
const STATUS_LOG_LV = { error: ['✕', 'Fehler', 'st-error'], warn: ['!', 'Warnung', 'st-warn'], info: ['i', 'Hinweis', 'st-off'], change: ['✎', 'Änderung', 'st-ok'] };
const statusLogUi = { level: '', q: '' };
// The server delivers this many entries per request; if fewer arrive, there are no older ones
const STATUS_LOG_PAGE_SIZE = 200;
const STATUS_LOG_SEARCH_DELAY_MS = 400;

/**
 * Load one page of the log with the current filters.
 * @param {number} [beforeId] only entries older than this ID (for loading more)
 * @returns {Promise<LogPage>}
 */
function statusLogLoad(beforeId = 0) {
  return api('GET', `log?level=${statusLogUi.level}&q=${encodeURIComponent(statusLogUi.q)}${beforeId ? `&before=${beforeId}` : ''}`);
}

/**
 * One log row with level, time, area and user.
 * @param {LogEntry} entry
 * @returns {string} HTML
 */
function statusLogRowHtml(entry) {
  const [icon, label, cssClass] = STATUS_LOG_LV[entry.level] || STATUS_LOG_LV.info;
  const time = new Date(entry.ts);
  const when = `${time.toLocaleDateString('de-DE', { day: '2-digit', month: '2-digit' })} ${time.toLocaleTimeString('de-DE')}`;
  return `<div class="st-row st-log"><span class="st-ic ${cssClass}" title="${label}" data-css="flex-basis:22px;height:22px;font-size:.75rem">${icon}</span>
      <span class="grow" data-css="min-width:0"><span class="small muted">${when}${entry.area ? ` · <b>${esc(entry.area)}</b>` : ''}${entry.user ? ` · ${iconHtml('customers')} ${
        esc(
        entry.user)}` : ''}</span>
      <div class="small" data-css="word-break:break-word">${esc(entry.text)}</div></span></div>`;
}

/**
 * Filter chips by level; errors & warnings with count of the last 24 h.
 * @param {Object<string,number>} counts
 * @returns {string} HTML
 */
function statusLogFilterChipsHtml(counts) {
  const problems = counts.error || counts.warn ? ` <small>${(counts.error || 0) + (counts.warn || 0)}</small>` : '';
  const filters = [['', 'Alle'], ['error,warn', `Fehler & Warnungen${problems}`], ['change', 'Änderungen'], ['info', 'Hinweise']];
  return filters.map(([level, label]) => `<button type="button" class="chip${statusLogUi.level === level ? ' on' : ''}" data-lgl="${level}">${label}</button>`).join('');
}

/**
 * Content of the page „Protokoll“.
 * @param {LogPage} page
 * @param {Object<string,number>} counts
 * @returns {string} HTML
 */
function statusLogPageHtml(page, counts) {
  return `
    <div class="chips wrap" data-css="margin-bottom:8px">${statusLogFilterChipsHtml(counts)}</div>
    <div class="row" data-css="gap:8px;margin-bottom:8px"><input type="search" id="lg-q" aria-label="Protokoll durchsuchen" placeholder="Suchen (Text, Bereich, Benutzer)"
        value="${esc(
      statusLogUi.q)}" data-css="flex:1 1 270px"><a class="btn sm" href="/api/log/download">${iconHtml('download')} Als Text</a></div>
    <div class="card" id="lg-list">${page.items.length ? page.items.map(statusLogRowHtml).join('') : statusLogEmptyHtml()}</div>
    ${page.items.length >= STATUS_LOG_PAGE_SIZE ? '<div class="btn-row" data-css="margin-top:8px"><button type="button" class="btn sm" id="lg-more">Ältere laden</button></div>' :
      ''}
    <p class="small muted" data-css="margin:10px 2px 0">Programmmeldungen und Änderungen durch Benutzer (nur Art und Ziel, keine Inhalte und keine Passwörter).
      Einträge bleiben 90 Tage.</p>`;
}

/** Empty log: nothing there, or nothing that matches level and search. @returns {string} HTML */
const statusLogEmptyHtml = () => (statusLogUi.level || statusLogUi.q ? pagesNoMatchHtml('Kein Eintrag passt zum Filter.') : '<div class="empty">Keine Einträge.</div>');
/** The search redraws the page – afterwards one should be able to just keep typing in the search field @returns {void} */
function statusLogWireSearch() {
  const searchInput = inputEl('#lg-q');
  if (statusLogUi.focus) {
    statusLogUi.focus = false;
    searchInput.focus();
    searchInput.setSelectionRange(searchInput.value.length, searchInput.value.length);
  }
  let typingTimer;
  searchInput.addEventListener('input', (e) => {
    clearTimeout(typingTimer);
    typingTimer = setTimeout(() => {
      statusLogUi.q = /** @type {HTMLInputElement} */ (e.target).value.trim();
      statusLogUi.focus = true;
      renderLog();
    },
      STATUS_LOG_SEARCH_DELAY_MS);
  });
}

/** Append older entries; the button disappears when there are no more. @param {MouseEvent} ev @param {LogPage} page @returns {Promise<void>} */
async function statusLogLoadOlder(ev, page) {
  const last = page.items[page.items.length - 1];
  if (!last) return;
  try {
    const more = await statusLogLoad(last.id);
    page.items.push(...more.items);
    $('#lg-list').insertAdjacentHTML('beforeend', more.items.map(statusLogRowHtml).join(''));
    if (more.items.length < STATUS_LOG_PAGE_SIZE) /** @type {HTMLElement} */ (ev.target).remove();
  } catch (e) { fail(e); }
}

/** Page „Protokoll“ (admin only). @returns {Promise<void>} */
async function renderLog() {
  routerSetTitle('Protokoll');
  let page;
  try { page = await statusLogLoad(); } catch (e) {
    view.innerHTML = `<div class="empty">${esc(e.message)}</div>`;
    return;
  }
  const counts = page.counts_24h || {};
  routerSetTopinfo(counts.error ? `${counts.error} Fehler (24 h)` : '');
  view.innerHTML = statusLogPageHtml(page, counts);
  $$('[data-lgl]').forEach((b) => b.addEventListener('click', () => {
    statusLogUi.level = statusLogUi.level === b.dataset.lgl ? '' : b.dataset.lgl;
    renderLog();
  }));
  statusLogWireSearch();
  $('#lg-list [data-resetfilter]')?.addEventListener('click', () => {
    Object.assign(statusLogUi, { level: '', q: '' });
    renderLog();
  });
  $('#lg-more')?.addEventListener('click', (ev) => statusLogLoadOlder(ev, page));
}
ROUTES.log = renderLog;

/* ---------- „Was ist neu?“ (CHANGELOG.md) ---------- */
const STATUS_MD_LIST_ITEM = /^\s*- /;
// After an update show at most this many missed versions at once
const STATUS_WHATS_NEW_MAX_ENTRIES = 3;
const STATUS_WHATS_NEW_REOPEN_DELAY_MS = 50;

/**
 * Bold, italic, code and links within a line (text is escaped beforehand). Only https links become links, any other target
 * shows its text. Code and the link tags are set aside first, so that a star or underscore in them stays as written.
 * @param {string} text
 * @returns {string} HTML
 */
function statusMdInline(text) {
  const kept = [];
  /** Set a piece aside, a marker stands for it. @param {string} html @returns {string} */
  const keep = (html) => `\u0001${kept.push(html) - 1}\u0001`;
  return esc(text)
    .replace(/`(.+?)`/g, (_, code) => keep(`<code>${code}</code>`))
    .replace(/\[([^\]]+)\]\(([^)\s]+)\)/g, (_, label, url) => (url.startsWith('https://')
      ? keep(`<a href="${url}" target="_blank" rel="noopener">`) + label + keep('</a>') : label))
    .replace(/\*\*(.+?)\*\*/g, '<b>$1</b>').replace(/\*(.+?)\*/g, '<i>$1</i>')
    .replace(/\u0001(\d+)\u0001/g, (_, i) => kept[i]);
}

/**
 * Line outside a list: ###-heading or paragraph.
 * @param {string} line
 * @returns {string} HTML
 */
function statusMdBlockLineHtml(line) {
  if (/^### /.test(line)) return `<div class="section-title" data-css="margin:10px 0 2px"><span>${statusMdInline(line.slice(4))}</span></div>`;
  if (line.trim()) return `<p class="small" data-css="margin:4px 0">${statusMdInline(line)}</p>`;
  return '';
}

/**
 * Small Markdown: ### heading, - list, **bold**, *italic*, `code`, [link](https://…)
 * @param {string} md
 * @returns {string} HTML
 */
function statusMdLite(md) {
  let html = '';
  let inList = false;
  let inDev = false;
  for (const line of String(md).split(/\r?\n/)) {
    // the “For developers” section is of minor interest to operators: collapsed, so that the “What you need to do” and “All clear” sections stay close together
    if (/^### Für Entwickler/.test(line)) {
      html += `${inList ? '</ul>' : ''}<details class="wn-dev"><summary>Für Entwickler (kannst du überspringen)</summary>`;
      inList = false; inDev = true;
      continue;
    }
    const isListItem = STATUS_MD_LIST_ITEM.test(line);
    if (isListItem && !inList) html += '<ul data-css="margin:4px 0 8px;padding-left:20px">';
    if (!isListItem && inList) html += '</ul>';
    inList = isListItem;
    html += isListItem ? `<li data-css="margin:3px 0">${statusMdInline(line.replace(STATUS_MD_LIST_ITEM, ''))}</li>` : statusMdBlockLineHtml(line);
  }
  return html + (inList ? '</ul>' : '') + (inDev ? '</details>' : '');
}

/** Remembers the version shown last. @param {string} title @returns {void} */
function statusMarkChangelogSeen(title) {
  try { store.set('seenChangelog', title); } catch { /* never mind: the notice then simply appears once more */ }
}

/**
 * Versions one below the other, separated by lines.
 * @param {ChangelogEntry[]} entries
 * @returns {string} HTML
 */
function statusWhatsNewBodyHtml(entries) {
  return entries.map((e) => `<h3 data-css="margin:6px 0 2px">${esc(e.title)}</h3>${
    statusMdLite(e.md)}`).join('<hr data-css="border:0;border-top:1px solid var(--line);margin:12px 0">');
}

/**
 * “What's new?” dialog with the entries from CHANGELOG.md.
 * @param {boolean} [all] all entries instead of only the newest
 * @param {ChangelogEntry[]|null} [only] show exactly these entries
 * @returns {Promise<void>}
 */
async function statusShowWhatsNew(all = false, only = null) {
  let changelog;
  try { changelog = await api('GET', 'changelog'); } catch (e) {
    fail(e);
    return;
  }
  if (!changelog.entries.length) { toast('Kein Changelog vorhanden'); return; }
  const newestTitle = changelog.entries[0].title;
  const entries = all ? changelog.entries : only || changelog.entries.slice(0, 1);
  formOpenModal({ title: all ? 'Was ist neu: alle Änderungen' : 'Was ist neu?', submitLabel: 'Alles klar', cancelLabel: all ? 'Schließen' : 'Alle Änderungen',
    body: statusWhatsNewBodyHtml(entries),
    onSubmit() { statusMarkChangelogSeen(newestTitle); } });
  statusMarkChangelogSeen(newestTitle);
  if (all) return;
  // The cancel button here is labeled “All changes” and opens the full list
  $$('#modal [data-close]').forEach((b) => {
    if (/Alle/.test(b.textContent)) b.addEventListener('click', () => setTimeout(() => statusShowWhatsNew(true), STATUS_WHATS_NEW_REOPEN_DELAY_MS));
  });
}

/** Show once after an update; not on a fresh installation @returns {Promise<void>} */
async function statusMaybeWhatsNew() {
  let changelog;
  try { changelog = await api('GET', 'changelog'); } catch { return; /* without a changelog no notice – not an error for the user */ }
  if (!changelog.entries || !changelog.entries.length) return;
  const seen = store.get('seenChangelog', null);
  const newestTitle = changelog.entries[0].title;
  if (seen === newestTitle) return;
  const sinceInstall = changelog.new_since_install ?? null;
  const news = changelog.entries.slice(0, sinceInstall ?? changelog.entries.length).filter((e) => !e.operators_only);
  if (!news.length) { statusMarkChangelogSeen(newestTitle); return; }
  if (seen === null && sinceInstall !== null) return statusShowWhatsNew(false, news.slice(0, 1));
  if (seen === null) {
    // Never seen: with existing spools it is an update, otherwise (or right after setup) a fresh installation
    const hasData = Array.isArray(state.spools) && state.spools.length > 0;
    if (!hasData || store.get('freshSetup', false)) { store.set('seenChangelog', newestTitle); return; }
    return statusShowWhatsNew(false, news.slice(0, 1));
  }
  const seenIndex = changelog.entries.findIndex((e) => e.title === seen);
  const unseen = seenIndex < 0 ? news.slice(0, 1) : news.filter((e) => changelog.entries.indexOf(e) < seenIndex).slice(0, STATUS_WHATS_NEW_MAX_ENTRIES);
  if (!unseen.length) { statusMarkChangelogSeen(newestTitle); return; }
  statusShowWhatsNew(false, unseen);
}
