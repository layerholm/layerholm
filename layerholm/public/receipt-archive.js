'use strict';
// Prefix: receiptArchive – global names in this file start with receiptArchive… or RECEIPT_ARCHIVE_… (tools/global-names.mjs checks this)
/* ================= Receipt archive and retention notice ================= */
// Settings › Backup › Receipt archive: receipts and customer data as files onto a share (feature "receipt_archive").
// The responsibility notice always appears under Backup and (short, collapsible) in the outgoing-invoice ledger.
// Depends on: basics.js (api, esc, toast, fail, $), feature-switches.js (feat), offsite.js.
/**
 * Schedule
 * @typedef {object} ReceiptArchivePlan
 * @property {string} mode per_receipt | daily | weekly | manual
 * @property {string} time „HH:MM“
 * @property {number} day weekday 0 = Sunday
 * @property {number} [keep] customer data only: versions to keep
 */
/**
 * Response of GET receipt-archive
 * @typedef {object} ReceiptArchiveInfo
 * @property {string} destination nas | own
 * @property {string} target own target
 * @property {string} user
 * @property {string} domain
 * @property {boolean} pass_set password stored (never sent along)
 * @property {string} nas_target target of the copy on a network drive
 * @property {string} effective effective target (readable)
 * @property {ReceiptArchivePlan} receipts
 * @property {ReceiptArchivePlan} customers
 * @property {{ receipts: string|null, customers: string|null }} next next scheduled run (ISO)
 * @property {number} archived files that are in the archive
 * @property {string} format xrechnung | zugferd
 * @property {{ receipts?: Object<string, any>, customers?: Object<string, any> }} status last run per part
 * @property {number} [purge_pending] customers whose data still has to be deleted from older versions
 * @property {string[]} [old_targets] earlier targets that still hold customer-data versions
 * @property {boolean} [running] an archive run is in progress ("back up now" or schedule)
 * @property {ReceiptArchiveProgress|null} [progress] progress of the running archive run
 */
/**
 * Progress of the running filing into the receipt archive.
 * @typedef {object} ReceiptArchiveProgress
 * @property {boolean} manual „Jetzt sichern“
 * @property {string} phase receipts | customers
 * @property {number} done processed receipt files
 * @property {number} total receipt files in total (0 = not known yet)
 */
const RECEIPT_ARCHIVE_WEEKDAYS = ['Sonntag', 'Montag', 'Dienstag', 'Mittwoch', 'Donnerstag', 'Freitag', 'Samstag'];
const RECEIPT_ARCHIVE_RECEIPT_MODES = [['per_receipt', 'nach jedem neuen Beleg'], ['daily', 'täglich'], ['weekly', 'wöchentlich'], ['manual', 'nur mit „Jetzt sichern“']];
const RECEIPT_ARCHIVE_CUSTOMERS_MODES = RECEIPT_ARCHIVE_RECEIPT_MODES.filter(([k]) => k !== 'per_receipt');
const RECEIPT_ARCHIVE_LIST_SHOWN = 5; // show this many file names (conflicts) directly
// "Back up now" runs in the background (first run on a share: minutes) – poll the progress that often
const RECEIPT_ARCHIVE_POLL_MS = 3000;
/** Timer of the progress polling – only one, even if the section is redrawn */
let receiptArchivePollTimer = 0;

/**
 * Notice on the responsibility for backup and retention (no legal advice).
 * @param {boolean} [compact] collapsible (outgoing-invoice ledger)
 * @returns {string} HTML
 */
function receiptArchiveHintHtml(compact = false) {
  const text = `Für die Sicherung und die ordnungsgemäße Aufbewahrung deiner Rechnungen und Belege bist <b>du selbst verantwortlich</b>.
    In Deutschland sind Rechnungen und Buchungsbelege in der Regel <b>8 Jahre</b>, Bücher, Aufzeichnungen und Jahresabschlüsse <b>10 Jahre</b> aufzubewahren,
    unverändert und jederzeit lesbar. Was genau für dich gilt, sagt dir deine Steuerberaterin oder dein Steuerberater.
    Layerholm hilft dabei (nächtliche Sicherung, Kopie auf NAS, Belegarchiv), ersetzt das aber nicht. Das ist keine Rechtsberatung.`;
  if (compact) return `<details class="card card-pad small" data-css="margin:10px 0 8px"><summary>ℹ️ Aufbewahrung der Belege: deine
    Verantwortung</summary><p data-css="margin:6px 0 0">${text}${feat('receipt_archive')
      ? '' : byRole(' Tipp: Funktion „Belegarchiv“ (Einstellungen › Funktionen) legt jeden Beleg zusätzlich als Datei auf dem NAS ab.', '')}</p></details>`;
  return `<div class="card card-pad small" data-css="margin-bottom:8px">ℹ️ ${text}</div>`;
}
/** Readable time @param {string|null|undefined} iso @returns {string} */
const receiptArchiveWhen = (iso) => fmtDateTime(iso);
/**
 * Line "last …" for the receipts
 * @param {Object<string, any>} st last run
 * @returns {string} HTML
 */
function receiptArchiveReceiptsStatusHtml(st) {
  if (!st.at) return '<span class="muted">Noch nichts abgelegt.</span>';
  if (st.ok === false && st.total == null) return `<span class="bad-txt">✗ ${receiptArchiveWhen(st.at)}: ${esc(st.error || 'Fehler')}</span>`;
  const head = st.ok === false ? `<span class="bad-txt">✗ ${receiptArchiveWhen(st.at)}: ${esc(st.error || 'Fehler')}</span>` : `<span class="ok-txt">✓ Zuletzt: ${
    receiptArchiveWhen(
    st.at)}</span>`;
  const counts = ` · ${st.written || 0} neu, ${(st.skipped || 0) + (st.adopted || 0)} schon da, ${st.total || 0} insgesamt`;
  const conflicts = st.conflict_count ? `<br><span class="warn-txt">⚠ ${st.conflict_count} Datei(en) liegen mit anderem Inhalt im Archiv und bleiben unverändert. Prüfe sie: ${(
    st.conflicts || []).slice(0, RECEIPT_ARCHIVE_LIST_SHOWN).map(esc).join(', ')}</span>` : '';
  const warnings = st.warning_count ? `<br><span class="muted">${st.warning_count} Hinweis(e): ${esc((st.warnings || [])[0] || '')}</span>` : '';
  return head + counts + conflicts + warnings;
}
/**
 * Line "last …" for the customer data
 * @param {Object<string, any>} st last run
 * @returns {string} HTML
 */
function receiptArchiveCustomersStatusHtml(st) {
  if (!st.at) return '<span class="muted">Noch kein Stand gesichert.</span>';
  if (st.ok === false) return `<span class="bad-txt">✗ ${receiptArchiveWhen(st.at)}: ${esc(st.error || 'Fehler')}</span>`;
  const warn = (st.warnings || []).length ? `<br><span class="warn-txt">⚠ ${esc(st.warnings[0])}</span>` : '';
  return `<span class="ok-txt">✓ Zuletzt: ${receiptArchiveWhen(st.at)}</span> · Ordner ${esc(st.folder || '')}${st.removed
    ? ` · ${st.removed} alte(r) Stand/Stände gelöscht` : ''}${warn}`;
}
/**
 * Privacy notices: pending deletions of anonymized customers, old targets with versions.
 * Important because personal data may still be stored there until the app has removed it.
 * @param {ReceiptArchiveInfo} o
 * @returns {string} HTML (empty if nothing is open)
 */
function receiptArchivePrivacyHtml(o) {
  const pending = o.purge_pending
    ? `<br><span class="warn-txt">⚠ ${plural(o.purge_pending, 'Bei 1 anonymisierten Kunden',
      `Bei ${o.purge_pending} anonymisierten Kunden`)} stehen die Daten noch in älteren Kundendaten-Ständen. Die App
      versucht stündlich, sie zu entfernen, sobald das Ziel erreichbar ist.</span>` : '';
  /** Notice about earlier targets that still hold customer data (empty if none). */
  const old = (o.old_targets || []).length ? `<br><span class="warn-txt">⚠ Auf früheren Zielen liegen noch Kundendaten-Stände: ${o.old_targets.map(esc).join(
    ', ')}. Die App räumt sie auf, solange die Zugangsdaten stimmen. Sonst lösche sie von Hand.</span>` : '';
  return pending || old ? `<p class="small" data-css="margin:0 0 10px">${pending}${old}</p>` : '';
}
/**
 * Selection of frequency, time, weekday (and number of versions)
 * @param {string} prefix field-name prefix (receipts / customers)
 * @param {ReceiptArchivePlan} plan
 * @param {string[][]} modes [value, text]
 * @returns {string} HTML
 */
function receiptArchivePlanHtml(prefix, plan, modes) {
  const opt = (value, label, current) => `<option value="${esc(value)}"${String(value) === String(current) ? ' selected' : ''}>${esc(label)}</option>`;
  const mode = legacyValue('archiveMode', plan.mode);
  const modeOptions = modes.map(([k, l]) => opt(k, l, mode)).join('');
  return `<label class="field">Wann<select name="${prefix}_mode" data-receiptarchive-mode="${prefix}">${modeOptions}</select></label>
    <label class="field" data-receiptarchive-time="${prefix}">Uhrzeit<input type="time" name="${prefix}_time" value="${esc(plan.time)}"></label>
    <label class="field" data-receiptarchive-day="${prefix}">Wochentag<select name="${prefix}_day">${RECEIPT_ARCHIVE_WEEKDAYS.map((d, i) => opt(i, d,
      plan.day)).join('')}</select></label>
    ${plan.keep != null
      ? `<label class="field">Stände behalten <small class="muted">(ältere löscht die App)</small>` +
        `<input type="number" inputmode="numeric" min="1" max="100" name="${prefix}_keep" value="${esc(plan.keep)}"></label>` : ''}`;
}
/**
 * Target: like the NAS copy or an own one (same kinds: share or folder)
 * @param {ReceiptArchiveInfo} o
 * @returns {string} HTML
 */
function receiptArchiveTargetHtml(o) {
  return `<div class="form-grid">
      <label class="field full">Ziel<select name="destination" id="receiptarchive-target">
        <option value="nas"${o.destination === 'nas' ? ' selected' : ''}>wie die NAS-Kopie</option>
        <option value="own"${legacyValue('archiveTarget', o.destination) === 'own' ? ' selected' : ''}>eigenes Ziel</option></select>
        <small class="muted">NAS-Kopie: ${esc(o.nas_target || 'dort noch kein Ziel eingetragen')}</small></label>
    </div>
    <div class="form-grid" id="receiptarchive-own"${legacyValue('archiveTarget', o.destination) === 'own' ? '' : ' hidden'}>
      <label class="field full">Eigenes Ziel <small class="muted">(Freigabe oder Ordner)</small><input name="target" value="${esc(
        o.target)}" placeholder="\\\\nas\\belege oder /mnt/belege" autocomplete="off" spellcheck="false"></label>
      <label class="field">Benutzer <small class="muted">(nur für Freigaben)</small><input name="user" value="${esc(o.user)}" autocomplete="off" spellcheck="false"></label>
      <label class="field">Passwort<input type="password" name="pass" placeholder="${o.pass_set ? 'gespeichert, leer lassen' : ''}" autocomplete="new-password"></label>
      <label class="field">Domäne / Arbeitsgruppe <small class="muted">(meist leer)</small><input name="domain" value="${esc(o.domain)}" autocomplete="off"></label>
    </div>`;
}
/**
 * Next scheduled run as text
 * @param {ReceiptArchivePlan} plan
 * @param {string|null} next ISO
 * @returns {string}
 */
const receiptArchiveNextText = (plan, next) => {
  const mode = legacyValue('archiveMode', plan.mode);
  if (mode === 'per_receipt') return 'gleich nach jedem neuen Beleg';
  return mode === 'manual' ? 'nur mit „Jetzt sichern“' : `nächster Lauf ${receiptArchiveWhen(next)}`;
};
/**
 * Form of the receipt archive; buttons for admins only.
 * @param {ReceiptArchiveInfo} o
 * @param {boolean} admin
 * @returns {string} HTML
 */
function receiptArchiveFormHtml(o, admin) {
  const st = o.status || {};
  const xml = o.format === 'zugferd' ? 'als ZUGFeRD-PDF (E-Rechnung im PDF)' : 'als PDF und zusätzlich als XRechnung (XML)';
  return `<form class="card card-pad" id="receiptarchive-form">
    <p class="muted small" data-css="margin-top:0">Jeder Beleg (Rechnung, Storno, Gutschrift, Mahnung) kommt ${xml} nach <code>${esc(o.effective
      || 'Ziel')}\\Belege\\Jahr</code>. Die App überschreibt <b>nie</b> eine abgelegte Datei. Format wie unter Rechnungsangaben › E-Rechnung.</p>
    ${receiptArchiveTargetHtml(o)}
    <b class="small">Belege</b>
    <div class="form-grid">${receiptArchivePlanHtml('receipts', o.receipts, RECEIPT_ARCHIVE_RECEIPT_MODES)}</div>
    <p class="small" data-css="margin:4px 0 10px">${receiptArchiveReceiptsStatusHtml(st.receipts || {})} · ${esc(receiptArchiveNextText(o.receipts, o.next.receipts))}</p>
    <b class="small">Kundendaten</b> <span class="muted small">Kunden, Aufträge mit Kunde und Rechnungsausgangsbuch als CSV nach
      <code>Kundendaten\\Datum_Uhrzeit</code></span>
    <div class="form-grid">${receiptArchivePlanHtml('customers', o.customers, RECEIPT_ARCHIVE_CUSTOMERS_MODES)}</div>
    <p class="small" data-css="margin:4px 0 10px">${receiptArchiveCustomersStatusHtml(st.customers || {})} · ${esc(receiptArchiveNextText(o.customers, o.next.customers))}</p>
    ${receiptArchivePrivacyHtml(o)}
    ${admin ? receiptArchiveButtonsHtml(o) : ''}
    <p class="muted small" data-css="margin-bottom:0">Kundendaten-Stände: aus Datenschutzgründen bleiben nur so viele wie eingestellt. Ältere löscht die App (nur ihre
      eigenen Ordner). Fehler meldet sie als Benachrichtigung „Belegarchiv“. Das Passwort bleibt auf dem Rechner der App.</p>
  </form>`;
}
/** Progress as text @param {ReceiptArchiveProgress|null|undefined} p @returns {string} */
function receiptArchiveProgressText(p) {
  if (!p) return 'läuft …';
  if (legacyValue('archivePhase', p.phase) === 'customers') return 'läuft … Kundendaten';
  // total 0: the receipts run has not started yet (just started or waiting for a run from the schedule)
  return p.total ? `läuft … ${p.done} von ${p.total} ${plural(p.total, 'Belegdatei', 'Belegdateien')}` : 'läuft … Belege';
}
/**
 * Buttons; while an archive run is in progress, "back up now" is disabled and the progress appears below.
 * @param {ReceiptArchiveInfo} o
 * @returns {string} HTML
 */
function receiptArchiveButtonsHtml(o) {
  return `<div class="btn-row"><button class="btn primary" type="submit">Speichern</button><button class="btn" type="button" id="receiptarchive-test">Verbindung testen</button>
    <button class="btn" type="button" id="receiptarchive-run"${o.running ? ' disabled' : ''}>${o.running ? 'läuft …' : 'Jetzt sichern'}</button>
    ${secretDeleteHtml('archive-pass', 'Passwort löschen', o.pass_set)}</div>
    <p class="small" id="receiptarchive-progress" data-css="margin:6px 0 0"${o.running ? '' : ' hidden'}>${esc(receiptArchiveProgressText(o.progress))}</p>`;
}
/**
 * While an archive run is in progress: poll the status every few seconds and show "running … x of y", then redraw
 * the section. Stops by itself once the page has been left (section no longer in the document).
 * @param {HTMLElement} box
 * @param {boolean} announce show the result as a notice at the end ("back up now" on this page)
 * @returns {void}
 */
function receiptArchivePoll(box, announce) {
  clearTimeout(receiptArchivePollTimer);
  receiptArchivePollTimer = window.setTimeout(async () => {
    if (!box.isConnected) return;
    /** @type {ReceiptArchiveInfo} */
    let o;
    try { o = await api('GET', 'receipt-archive'); } catch {
      receiptArchivePoll(box, announce);
      return; /* briefly unreachable: keep trying */
    }
    if (!box.isConnected) return;
    if (!o.running) {
      if (announce) receiptArchiveAnnounce(o);
      receiptArchiveRender(box, o, false);
      return;
    }
    const line = /** @type {HTMLElement|null} */ ($('#receiptarchive-progress', box));
    if (line) { line.hidden = false; line.textContent = receiptArchiveProgressText(o.progress); }
    receiptArchivePoll(box, announce);
  }, RECEIPT_ARCHIVE_POLL_MS);
}
/** Result of "back up now" as a notice (details are in the status lines) @param {ReceiptArchiveInfo} o @returns {void} */
function receiptArchiveAnnounce(o) {
  const st = o.status || {};
  const bad = [st.receipts, st.customers].some((s) => s && s.ok === false);
  toast(bad ? 'Sicherung beendet mit Fehlern, siehe Belegarchiv' : 'Belege und Kundendaten gesichert');
}
/** Show time/weekday only if the frequency needs them; own target only for "own target" @param {HTMLFormElement} form @returns {void} */
function receiptArchiveToggle(form) {
  $$('[data-receiptarchive-mode]', form).forEach((sel) => {
    const prefix = /** @type {HTMLSelectElement} */ (sel).dataset.receiptarchiveMode, mode = /** @type {HTMLSelectElement} */ (sel).value;
    /** @type {HTMLElement} */ ($(`[data-receiptarchive-time="${prefix}"]`, form)).hidden = mode === 'per_receipt' || mode === 'manual';
    /** @type {HTMLElement} */ ($(`[data-receiptarchive-day="${prefix}"]`, form)).hidden = mode !== 'weekly';
  });
  /** @type {HTMLElement} */ ($('#receiptarchive-own', form)).hidden = inputValue('#receiptarchive-target', form) !== 'own';
}
/** Field values → request for the receipt-archive PUT endpoint @param {Object<string, any>} d values by field name @returns {Object<string, any>} */
function receiptArchiveBody(d) {
  const plan = (p) => ({ mode: d[`${p}_mode`], time: d[`${p}_time`], day: Number(d[`${p}_day`]), ...(d[`${p}_keep`] !== undefined ? { keep: Number(d[`${p}_keep`]) } : {}) });
  return { destination: legacyWireValue('archiveTarget', d.destination), target: d.target, user: d.user, pass: d.pass, domain: d.domain,
    receipts: plan('receipts'), customers: plan('customers') };
}
/** The server's settings under the names of the fields. @param {Object<string, any>} o @returns {Object<string, any>} */
function receiptArchiveValues(o) {
  const plans = ['receipts', 'customers'].flatMap((p) => Object.entries(o[p] || {}).map(([k, v]) => [`${p}_${k}`, v]));
  return { destination: o.destination, target: o.target, user: o.user, domain: o.domain, ...Object.fromEntries(plans) };
}
/** Saves the changed fields of the archive. @param {HTMLFormElement} form @param {Object<string, any>} o settings as drawn @returns {() => Promise<boolean>} */
function receiptArchiveSaver(form, o) {
  const seen = receiptArchiveValues(o);
  return () => formChangesSave(form, { seen, build: (d) => d, load: async () => receiptArchiveValues(await api('GET', 'receipt-archive')),
    send: async (values) => receiptArchiveValues(await api('PUT', 'receipt-archive', receiptArchiveBody(values))) });
}
/**
 * Attach save, connection test and "back up now".
 * @param {HTMLElement} box section with #receiptarchive-form
 * @returns {void}
 */
function receiptArchiveWire(box, o) {
  const form = formEl('#receiptarchive-form', box);
  receiptArchiveToggle(form);
  form.addEventListener('change', () => receiptArchiveToggle(form));
  const save = receiptArchiveSaver(form, o);
  form.addEventListener('submit', lockedSubmit(async (e) => {
    e.preventDefault();
    try { if (await save()) { toast('Gespeichert'); receiptArchiveSettingsSection(box); } } catch (err) { fail(err); }
  }));
  // Test and back up save first so that exactly the displayed settings apply
  const testButton = buttonEl('#receiptarchive-test', box);
  testButton?.addEventListener('click', () => withBusy(testButton, async () => {
    if (!await save()) return;
    toast((await api('POST', 'receipt-archive/test')).message);
  }));
  const runButton = buttonEl('#receiptarchive-run', box);
  runButton?.addEventListener('click', () => withBusy(runButton, async () => {
    if (!await save()) return;
    // responds immediately (202) – the run continues in the background, the progress is polled
    const o = await api('POST', 'receipt-archive/run', { what: 'both' });
    toast('Sicherung gestartet, läuft im Hintergrund');
    receiptArchiveRender(box, o, true);
  }));
}
/**
 * Draw and attach the form; if an archive run is in progress, poll the progress.
 * @param {HTMLElement} box
 * @param {ReceiptArchiveInfo} o
 * @param {boolean} announce show the result as a notice at the end
 * @returns {void}
 */
function receiptArchiveRender(box, o, announce) {
  box.innerHTML = receiptArchiveHintHtml() + receiptArchiveFormHtml(o, true);
  receiptArchiveWire(box, o);
  secretDeleteWire(box, 'archive-pass', async () => { // the stored details, not the unsaved ones of the form; "-" deletes the password
    const now = await api('GET', 'receipt-archive'); // not the values of page load: somebody may have changed them
    await api('PUT', 'receipt-archive', { destination: now.destination, target: now.target, user: now.user, domain: now.domain, receipts: now.receipts,
      customers: now.customers, pass: '-' });
    await receiptArchiveSettingsSection(box);
  });
  if (o.running) receiptArchivePoll(box, announce);
}
/**
 * Section under Backup: notice always; form only with feature "receipt_archive" (server: admin only).
 * @param {HTMLElement} box target container
 * @returns {Promise<void>}
 */
async function receiptArchiveSettingsSection(box) {
  // "Only for me" / "For friends" without invoices: no retention and tax texts (concept 3.4)
  if (featSlim() && !feat('receipt_archive') && !usageHasReceipts()) {
    box.hidden = true;
    const title = $('#receipt-archive-title');
    if (title) title.hidden = true;
    return;
  }
  const hint = receiptArchiveHintHtml();
  if (!isAdmin()) { box.innerHTML = `${hint}<p class="muted small">Das Belegarchiv richtet ein Admin ein.</p>`; return; }
  if (!feat('receipt_archive')) {
    box.innerHTML = `${hint}<p class="muted small">Belege und Kundendaten zusätzlich als Dateien auf dem NAS ablegen: Funktion „Belegarchiv“ unter Einstellungen ›
      Funktionen einschalten.</p>`; return; }
  let o;
  try { o = await api('GET', 'receipt-archive'); } catch (e) {
    box.innerHTML = `${hint}<div class="muted small">${esc(e.message)}</div>`;
    return;
  }
  receiptArchiveRender(box, o, false);
}
