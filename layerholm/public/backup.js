'use strict';
// Prefix: backup – global names in this file start with backup… or BACKUP_… (tools/global-names.mjs checks this)
/* ================= Settings › Data backup: overview, retention, full backup, restore from the NAS ================= */
// Server: lib/backup/backup.js (GET/PUT backup, POST backup/full …) and lib/backup/migration.js (move/nas/… – also in
// setup screen without an account, see auth-ui.js).
/**
 * Types of the backup (retention levels, schedule, NAS target, access).
 * @typedef {{ daily: number, weekly: number, monthly: number, yearly: number }} BackupLevels
 * @typedef {{ enabled: boolean, mode: string, time: string, day: number, mday: number }} BackupPlan
 * @typedef {{ night: number, earlier: number, media: number, before: number }} PlainKinds count per kind (night, earlier in the day, media, state before)
 * @typedef {{ count: number, bytes: number, oldest: string|null, kept: number, kinds?: PlainKinds }} PlainPackages unencrypted packages in the backups folder
 * @typedef {{ name: string, kind: string, size: number, date: string|null }} BackupNasEntry backup on the NAS
 * @typedef {{ target: string, user?: string, pass?: string, domain?: string, stored?: boolean, local?: boolean }} BackupAccess
 *   local: the backups in the own backup folder (setup page after a damaged database, BT9c-08)
 */
/**
 * response of GET backup-plan
 * @typedef {object} BackupOverview
 * @property {{ name: string, size: number, mtime: string, is_package: boolean }|null} local latest nightly backup
 * @property {number} local_count
 * @property {{ file: string, date: string, size: number, state: string }|null} media last media package (photos, clips)
 * @property {boolean} complete_covers a running complete backup holds photos and clips
 * @property {boolean} complete_on the complete backup is on and not failing for weeks
 * @property {string} photo_note sentence that says where photos and clips are
 * @property {{ enabled: boolean, status: Object<string, any> }} nas
 * @property {Object<string, any>} complete settings, status, progress, levels
 * @property {Object<string, any>|null} check last backup check
 * @property {{ bytes: number, night: number, media?: number, complete: number, at: string }|null} space space used on the NAS
 * @property {string[]} warnings
 * @property {string} [receipt_archive_plain] location of the unencrypted receipt archive, only if encryption and the receipt archive are on
 * @property {{ state: 'active'|'off'|'open'|'broken', problem?: string, kid: string|null, since: string|null, min_length: number, has_code: boolean,
 *   warning: string }} encryption encrypt backup packages
 * @property {PlainPackages} [plain_packages] unencrypted packages in the backups folder, only with encryption active
 */
const BACKUP_POLL_MS = 1500;
/** Levels: key, name, unit */
const BACKUP_LEVELS = [['daily', 'Täglich', 'Tage'], ['weekly', 'Wöchentlich', 'Wochen'], ['monthly', 'Monatlich', 'Monate'], ['yearly', 'Jährlich', 'Jahre']];
const BACKUP_MODES = [['daily', 'täglich'], ['weekly', 'wöchentlich'], ['monthly', 'monatlich']];
/** Display name per kind of NAS backup (lib/backup/migration.js listNas) @type {Object<string, string>} */
const BACKUP_KINDS = { night: 'Nächtlich', complete: 'Komplett', media: 'Medienpaket (Fotos, Clips)' };
/**
 * Label of a kind of backup (new or old word; unknown = nightly).
 * @param {string} kind night | media | complete (or the old word)
 * @returns {string}
 */
function backupKindText(kind) { return BACKUP_KINDS[kind] || BACKUP_KINDS.night; }
/** @type {Intl.DateTimeFormatOptions} */
const BACKUP_TIME = { day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' };

/** Point in time as date with time; without a value "–". @param {string|null|undefined} iso @returns {string} */
const backupWhen = (iso) => (iso ? new Date(iso).toLocaleString('de-DE', BACKUP_TIME) : '–');
/**
 * Date from a backup name as DD.MM.YYYY (with time if present); without a value "?".
 * @param {string|null} date „JJJJ-MM-TT“ or „JJJJ-MM-TT HHMM“
 * @returns {string}
 */
const backupDate = (date) => (date ? `${date.slice(8, 10)}.${date.slice(5, 7)}.${date.slice(0, 4)}${date.length > 10 ? ` ${date.slice(11, 13)}:${date.slice(13,
  15)}` : ''}` : '?');

/* ---------- Overview ---------- */
/**
 * One row "what is backed up where".
 * @param {string} label
 * @param {string} state ok | warn | bad | off
 * @param {string} text HTML
 * @returns {string}
 */
function backupRow(label, state, text) {
  /** @type {Object<string, string>} */
  const marks = { ok: '<span class="ok-txt">✓</span>', warn: '<span class="bad-txt">!</span>', bad: '<span class="bad-txt">✗</span>', off: '<span class="muted">–</span>' };
  const mark = marks[state] || '';
  return `<div class="item"><span class="grow"><b>${mark} ${esc(label)}</b><div class="line2">${text}</div></span></div>`;
}
/**
 * State of the package encryption for the overview (on, deliberately off, key unusable, no password yet).
 * @param {BackupOverview['encryption']} v encryption from the overview
 * @returns {[string, string]} state, text
 */
function backupCryptoState(v) {
  if (v.state === 'active') return ['ok', `an (Schlüssel ${esc(v.kid)}): Nacht-, Medien-, Komplett- und Umzugspakete`];
  if (v.state === 'off') return ['off', 'bewusst aus: Pakete liegen im Klartext'];
  if (v.state === 'broken') return ['bad', 'Schlüssel unbrauchbar: Layerholm schreibt KEINE Sicherungen (unten neu einrichten oder bewusst ausschalten)'];
  return ['warn', 'noch kein Passwort: Pakete liegen im Klartext (unten einrichten)'];
}
/**
 * State of the full backup for the overview (running, off, error, last backed up, none yet).
 * @param {Object<string, any>} k full backup from the overview
 * @returns {[string, string]} state, text
 */
function backupCompleteState(k) {
  const st = k.status || {}, pr = k.progress;
  if (k.running && pr) return ['ok', `läuft … ${pr.total ? Math.round((100 * pr.done) / pr.total) : 0} % (${fmtBytes(pr.done)}${pr.total ? ` von ${fmtBytes(
    pr.total)}` : ''})`];
  if (!k.complete.enabled) return ['off', 'aus: Die App sichert Bibliothek, Archiv, Warteschlange und Zeitraffer nicht außerhalb'];
  if (st.ok === false) return ['bad', `Fehler ${backupWhen(st.at)}: ${esc(st.error || '')}`];
  const postponed = st.postponed_at ? ' · zuletzt verschoben, weil ein Druck lief' : '';
  return st.ok_at ? ['ok', `zuletzt ${backupWhen(st.ok_at)} · ${esc(st.file || '')} · ${fmtBytes(st.size || 0)}${postponed}`] : ['warn', `noch keine${postponed}`];
}
/**
 * State and text of the media package row: green only for a current package with content.
 * @param {BackupOverview} o
 * @returns {[string, string]}
 */
function backupMediaState(o) {
  const m = o.media;
  if (!m && o.complete_covers) return ['off', 'nicht nötig: Fotos und Clips stecken in der Komplettsicherung'];
  if (!m) return ['warn', o.complete_on ? 'noch keins. Die Komplettsicherung ist noch nicht gelungen' : 'noch keins, entsteht mit der nächsten Nachtsicherung'];
  const what = `${backupDate(m.date)} · ${fmtBytes(m.size)} · ${esc(m.file)}`;
  if (m.state === 'replaced') return ['off', `veraltet (${backupDate(m.date)}): Fotos und Clips stecken in der Komplettsicherung`];
  if (m.state === 'empty') return ['warn', `${what} · enthält keine Fotos und Clips`];
  if (m.state === 'old') return ['warn', `${what} · nicht mehr aktuell`];
  return ['ok', `${what} · kommt auch aufs NAS`];
}
/** Row of the NAS copy while it is off: the way to its form */
const BACKUP_NAS_OFF = 'aus · <a href="#settings?g=backup&f=offsite-settings">Einrichten</a>';
/**
 * Overview "what is backed up where".
 * @param {BackupOverview} o
 * @returns {string} HTML
 */
function backupOverviewHtml(o) {
  const l = o.local, n = o.nas.status || {}, chk = o.check, pl = o.space;
  const rows = [
    backupRow('Nächtlich auf diesem Rechner', l ? 'ok' : 'warn', l ? `zuletzt ${backupWhen(l.mtime)} · ${fmtBytes(l.size)} · ${l.is_package
      ? 'Paket (Datenbank, Belege)' : 'nur Datenbank'} · ${o.local_count} vorhanden` : 'noch keine'),
    backupRow('Medienpaket (Fotos, Clips)', ...backupMediaState(o)),
    backupRow('Nächtliche Kopie auf dem NAS', !o.nas.enabled ? 'off' : n.ok === false ? 'bad' : n.at ? 'ok' : 'warn', !o.nas.enabled ? BACKUP_NAS_OFF : n.ok === false
      ? `Fehler ${backupWhen(n.at)}: ${esc(n.error || '')}` : n.at ? `zuletzt ${backupWhen(n.at)} · ${esc(n.file || '')}` : 'noch keine'),
    backupRow('Komplettsicherung auf dem NAS', ...backupCompleteState(o.complete)),
    backupRow('Prüfung der Sicherung', !chk || !chk.at ? 'off' : chk.ok ? 'ok' : 'bad', !chk || !chk.at ? 'noch nicht geprüft' : `${backupWhen(chk.at)} · ${esc(chk.file
      || '')}${chk.ok ? ' in Ordnung' : `: ${esc((chk.problems || []).join('; '))}`}${chk.hint ? ` (${esc(chk.hint)})` : ''}`),
    backupRow('Verschlüsselung der Pakete', ...backupCryptoState(o.encryption)),
    backupRow('Belegt auf dem NAS', pl ? 'ok' : 'off', `${pl ? `${fmtBytes(pl.bytes)} (nächtlich ${fmtBytes(pl.night)}${pl.media ? `, Medienpakete ${
      fmtBytes(pl.media)}` : ''}, komplett ${fmtBytes(pl.complete)}) · ermittelt ${backupWhen(pl.at)}` : 'noch nicht ermittelt'} ` +
      '<button type="button" class="btn sm" id="backup-place">Neu ermitteln</button>'),
  ];
  const bad = /fehl|defekt|kaputt|Fehler|unbrauchbar/;
  const warn = o.warnings.map((w) => `<p class="small ${bad.test(w) ? 'bad-txt' : 'warn-txt'}" data-css="margin:6px 0 0">⚠ ${esc(w)}</p>`).join('');
  return `<div class="card">${rows.join('')}</div>${warn ? `<div class="card card-pad">
    <p class="small muted" data-css="margin:0">Hinweise zur Sicherung (rot nur bei einem Fehler, orange = noch einzurichten):</p>${warn}</div>` : ''}`;
}

/* ---------- Form: full backup and retention ---------- */
/**
 * Four fields for the levels of one kind.
 * @param {string} kind local | nas | complete
 * @param {BackupLevels} s
 * @returns {string} HTML
 */
function backupLevelsHtml(kind, s) {
  return BACKUP_LEVELS.map(([key, label, unit]) =>
    `<label class="field">${label} <small class="muted">(${unit})</small><input type="number" inputmode="numeric" min="0" name="${kind}.${key}" value="${esc(s[
      key])}"></label>`).join('');
}
/**
 * Fields for the schedule of a backup.
 * @param {BackupPlan} p
 * @returns {string} HTML of the schedule fields
 */
function backupPlanHtml(p) {
  const opt = (/** @type {string} */ v, /** @type {string} */ t, /** @type {boolean} */ sel) => `<option value="${v}"${sel ? ' selected' : ''}>${t}</option>`;
  return `<label class="field">Intervall<select name="mode">${BACKUP_MODES.map(([v, t]) => opt(v, t, p.mode === v)).join('')}</select></label>
      <label class="field">Uhrzeit<input type="time" name="time" value="${esc(p.time)}"></label>
      <label class="field" data-backup-mode="weekly">Wochentag<select name="day">${RECEIPT_ARCHIVE_WEEKDAYS.map((t, i) => opt(String(i), t, p.day === i)).join('')}</select></label>
      <label class="field" data-backup-mode="monthly">Tag im Monat<input type="number" inputmode="numeric" min="1" max="28" name="mday" value="${esc(p.mday)}"></label>`;
}
// Explanation of the media package (lib/backup/backup.js mediaDue/buildMedia) in the full-backup form
const BACKUP_MEDIA_HINT = `Fotos, Clips und alle Kaufbelege sind in der Komplettsicherung. Ohne Komplettsicherung
  (oder wenn sie länger als 14 Tage scheitert) entsteht einmal pro Woche ein eigenes <b>Medienpaket</b> <code>layerholm-media-…tar</code>
  mit Fotos, Clips und allen Belegen, ohne Datenbank. Davon bleiben hier und auf dem NAS nur die zwei neuesten (jedes enthält alles).
  Zum Wiederherstellen erst die nächtliche Sicherung einspielen. Fotos und Clips holst du aus der Komplettsicherung, ohne sie aus dem Medienpaket.
  Das Medienpaket legt nur Fotos, Clips und fehlende Belege zurück.`;
/**
 * Switch "night packages only with new or changed purchase receipts" including explanation.
 * @param {Object<string, any>} k full backup from the overview
 * @returns {string} HTML
 */
function backupReceiptsHtml(k) {
  const status = k.receipts_full ? ` (letzter Stand: ${backupWhen(k.receipts_full.at)})` : ' (noch keins, bis dahin enthält jedes Nachtpaket alle Belege)';
  return `<label class="check" data-css="margin-bottom:4px"><input type="checkbox" name="receipts_only_new"${k.receipts_only_new ? ' checked' : ''}>
      Nachtpakete nur mit neuen oder geänderten Kaufbelegen</label>
    <p class="muted small" data-css="margin:0 0 8px">Spart Platz: alle Belege stecken im Medienpaket bzw. in der Komplettsicherung${status}.
      Aus = jedes Nachtpaket enthält wieder alle Belege.</p>`;
}
/**
 * Form for full backup + retention.
 * @param {Object<string, any>} k full backup from the overview
 * @returns {string} HTML
 */
function backupFormHtml(k) {
  const est = k.estimate;
  return `<form class="card card-pad" id="backup-form">
    <p class="muted small" data-css="margin-top:0">Die nächtliche Sicherung enthält Datenbank, Kaufbelege und eigene Grafiken. Die <b>Komplettsicherung</b>` +
      ` legt Modell-Bibliothek, Druckarchiv, Warteschlange, Fotos, Clips und Zeitraffer dazu, in einem Paket, das du wie ein Umzugspaket einspielst. ` +
        `Die Dateien im Druckordner fehlen in beiden. ` +
        `Ziel ist das NAS der Kopie oben, Unterordner <code>Komplett</code>. Während eines Drucks verschiebt die App sie.</p>
    ${k.target_set ? '' : '<p class="small bad-txt">Trag zuerst oben bei „Kopie auf Netzlaufwerk / NAS“ ein Ziel ein.</p>'}
    <label class="check" data-css="margin-bottom:8px"><input type="checkbox" name="enabled"${k.complete.enabled ? ' checked' : ''}> Komplettsicherung aufs NAS</label>
    ${backupReceiptsHtml(k)}
    <p class="muted small" data-css="margin:0 0 6px">${BACKUP_MEDIA_HINT}</p>
    <div class="form-grid">${backupPlanHtml(k.complete)}</div>
    <p class="small" id="backup-est">${est ? backupEstimateText(est) : ''}</p>
    <div class="section-title" data-css="margin-top:6px"><span>Aufbewahrung nach Stufen</span></div>
    <p class="muted small" data-css="margin:0 0 6px">` +
      `Je Zeitraum bleibt die letzte Sicherung. Die Stufen bauen aufeinander auf: 7 Tage + 4 Wochen reichen gut 5 Wochen zurück, die Monate schließen daran an; 0 = Stufe ` +
        `aus. Die App löscht nur eigene Sicherungen.</p>
    <p class="small" data-css="margin:6px 0 2px"><b>Nächtlich auf diesem Rechner</b></p><div class="form-grid">${backupLevelsHtml('local', k.levels.local)}</div>
    <p class="small" data-css="margin:6px 0 2px"><b>Nächtliche Kopie auf dem NAS</b></p><div class="form-grid">${backupLevelsHtml('nas', k.levels.nas)}</div>
    <p class="small" data-css="margin:6px 0 2px"><b>Komplettsicherung</b></p><div class="form-grid">${backupLevelsHtml('complete', k.levels.complete)}</div>
    <div class="btn-row" data-css="margin-top:10px;flex-wrap:wrap"><button class="btn primary" type="submit">Speichern</button>` +
      `<button class="btn" type="button" id="backup-est-btn">Größe schätzen</button><button class="btn" type="button" id="backup-run"${k.running ? ' disabled' : ''}>${k.running
        ? 'läuft …' : 'Komplettsicherung jetzt'}</button></div>
  </form>`;
}
/**
 * Estimated size of a full backup, with a warning if it becomes very large.
 * @param {{ bytes: number, files: number, warn: boolean }} est
 * @returns {string} HTML
 */
function backupEstimateText(est) {
  const text = `Geschätzte Größe einer Komplettsicherung: ${fmtBytes(est.bytes)} (${est.files.toLocaleString('de-DE')} ${plural(est.files, 'Datei', 'Dateien')}).`;
  return est.warn
    ? `<span class="bad-txt">⚠ ${text} Das ist sehr groß: Das Schreiben dauert lange und braucht viel Platz auf dem NAS (je aufbewahrter ` +
      `Kopie).</span>` : `<span class="muted">${text}</span>`;
}
/** Show weekday/day of month only if the interval needs it. @param {HTMLFormElement} form @returns {void} */
function backupShowPlanFields(form) {
  const mode = /** @type {HTMLSelectElement} */ (form.elements.namedItem('mode')).value;
  $$('[data-backup-mode]', form).forEach((el) => { el.hidden = el.dataset.backupMode !== mode; });
}
/** Field values → request of the plan. @param {Object<string, any>} d values by field name @returns {Object<string, any>} */
function backupBody(d) {
  /** @type {Object<string, Object<string, string>>} */
  const levels = { local: {}, nas: {}, complete: {} };
  for (const [k, v] of Object.entries(d)) {
    const [kind, level] = k.split('.');
    if (level && levels[kind]) levels[kind][level] = String(v);
  }
  return { complete: { enabled: !!d.enabled, mode: d.mode, time: d.time, day: Number(d.day), mday: Number(d.mday) }, receipts_only_new: !!d.receipts_only_new, levels };
}
/** Form data with the two ticks as true/false. @param {Object<string, any>} d @returns {Object<string, any>} */
const backupFields = (d) => ({ ...d, enabled: d.enabled === 'on', receipts_only_new: d.receipts_only_new === 'on' });
/** The server's plan under the names of the fields. @param {Object<string, any>} p plan, levels and tick @returns {Object<string, any>} */
function backupValues(p) {
  const levels = Object.entries(p.levels || {}).flatMap(([kind, set]) => Object.entries(set).map(([k, v]) => [`${kind}.${k}`, v]));
  return { ...p.complete, receipts_only_new: p.receipts_only_new, ...Object.fromEntries(levels) };
}
/** Saves the changed fields of the plan. @param {HTMLFormElement} form @param {Object<string, any>} p plan as drawn @returns {() => Promise<boolean>} */
function backupSaver(form, p) {
  const seen = backupValues(p);
  return () => formChangesSave(form, { seen, build: backupFields, load: async () => backupValues((await api('GET', 'backup-plan')).complete),
    send: async (values) => backupValues((await api('PUT', 'backup-plan', backupBody(values))).complete) });
}

/* ---------- Encrypt backup packages (lib/auth/backup-key.js) ---------- */
/**
 * Asks for a password (input field instead of prompt(), which shows the characters).
 * @param {string} text question
 * @param {string} [fieldName] label of the field (default „Passwort“)
 * @returns {Promise<string|null>} input, null = cancelled
 */
function backupPasswordQuestion(text, fieldName = 'Passwort') {
  return new Promise((resolve) => {
    const dlg = document.createElement('dialog');
    dlg.className = 'card card-pad';
    dlg.innerHTML = `<form method="dialog"><p class="small">${esc(text)}</p><label class="field">${esc(fieldName)}<input type="password" name="pw" autocomplete="off"></label>
      <div class="btn-row"><button class="btn primary" value="ok">OK</button><button class="btn" value="x" formnovalidate>Abbrechen</button></div></form>`;
    document.body.appendChild(dlg);
    dlg.addEventListener('close', () => {
      const value = dlg.returnValue === 'ok' ? /** @type {HTMLInputElement} */ (dlg.querySelector('input')).value : null;
      dlg.remove();
      resolve(value);
    });
    dlg.showModal();
  });
}
/** Second, explicit question before an unencrypted package replaces the data although encryption is on (a2bd2-1). @returns {boolean} */
const backupPlainConfirmed = () => confirm('⚠ ACHTUNG: Diese Sicherung ist NICHT verschlüsselt, obwohl die Verschlüsselung der Sicherungen eingeschaltet ist.\n\n'
  + 'Sie kann aus der Zeit vor dem Einschalten stammen, oder jemand hat sie in den Sicherungsordner bzw. aufs NAS gelegt und den Inhalt verändert '
  + '(Kunden, Drucker, Projekte).\n\nNur zurückspielen, wenn du sicher bist, dass sie von dir stammt. Trotzdem zurückspielen?');
/** Page for printing: show only the code dialog (rules in style.css, @media print). @returns {void} */
function backupCodePrint() {
  document.body.classList.add('backup-code-print');
  window.addEventListener('afterprint', () => document.body.classList.remove('backup-code-print'), { once: true });
  window.print();
}
/**
 * Shows the recovery code exactly once (print, write down). It is stored nowhere. The window can be closed only
 * after the confirmation "noted/printed".
 * @param {string} code code from the server's response
 * @returns {Promise<void>}
 */
function backupCodeShow(code) {
  return new Promise((resolve) => {
    const dlg = document.createElement('dialog');
    dlg.className = 'card card-pad backup-code-dlg';
    dlg.innerHTML = `<form method="dialog"><h3 data-css="margin-top:0">Wiederherstellungscode</h3>
      <p class="small">Der Code öffnet deine verschlüsselten Sicherungen wie das Passwort, falls du es vergisst, auch auf einem neuen Rechner.
        Drucke ihn aus oder schreibe ihn auf und lege ihn getrennt von Layerholm ab. Die App zeigt ihn <b>nur jetzt</b> an und speichert ihn nirgends.</p>
      <p class="backup-code">${esc(code)}</p>
      <div class="btn-row backup-code-off"><button type="button" class="btn" id="backup-code-print">${iconHtml('printer')} Drucken</button></div>
      <p class="small bad-txt backup-code-off">⚠ Passwort und Wiederherstellungscode weg = Sicherung weg.</p>
      <label class="check backup-code-off"><input type="checkbox" name="notiert" required> Ich habe den Code notiert oder ausgedruckt.</label>
      <div class="btn-row backup-code-off"><button class="btn primary" value="ok">Weiter</button></div></form>`;
    document.body.appendChild(dlg);
    formHoldOpen(dlg); // the code is shown once: only the button after the confirmation closes
    $('#backup-code-print', dlg).addEventListener('click', backupCodePrint);
    dlg.addEventListener('close', () => { dlg.remove(); resolve(); });
    dlg.showModal();
  });
}
/**
 * Row below the encryption: this many unencrypted packages still lie in the backups folder, with the button to delete them.
 * @param {PlainPackages|undefined} p numbers from the overview
 * @returns {string} HTML
 */
function backupPlainPackagesHtml(p) {
  if (!p) return '';
  const nas = 'Auf dem NAS-Ziel können eigene Kopien liegen. Die App löscht dort nichts über das Netz, lösche sie dort selbst.';
  const rest = 'Stand vor einem Update für den Rückweg, Stände vor dem Zurückspielen oder Zurücksetzen aus den letzten 7 Tagen, das Medienpaket, bis ein verschlüsseltes da ist';
  const kept = p.kept ? ` ${p.kept === 1 ? 'Eine weitere Datei bleibt' : `${p.kept} weitere Dateien bleiben`} vorerst liegen: ${rest}.` : '';
  if (!p.count) return `<p class="small" id="backup-cr-plaintext">✓ Im Ordner <code>backups</code> liegen keine unverschlüsselten Pakete.${kept} ${nas}</p>`;
  const many = p.count === 1 ? 'ein unverschlüsseltes Paket' : `${p.count} unverschlüsselte Pakete`;
  const oldest = p.oldest ? `, das älteste vom ${fmtDate(new Date(p.oldest).toLocaleDateString('sv-SE'))}` : '';
  return `<div id="backup-cr-plaintext"><p class="small bad-txt" data-css="margin-top:0">⚠ Im Ordner <code>backups</code> liegt noch ${many} (${fmtBytes(p.bytes)}${oldest}).
    Wer den Ordner liest, sieht darin alles im Klartext.${kept} ${nas}</p>
    <div class="btn-row"><button type="button" class="btn danger" id="backup-cr-plaintext-remove">Unverschlüsselte Pakete löschen</button></div></div>`;
}
/**
 * Card "encrypt backup packages" when encryption is running.
 * @param {BackupOverview['encryption']} v
 * @param {string} [plainTarget] location of the receipt archive if it is on (it is not encrypted)
 * @param {PlainPackages} [packages] unencrypted packages in the backups folder
 * @returns {string} HTML
 */
function backupCryptoActiveHtml(v, plainTarget, packages) {
  const when = backupWhen(v.since);
  return `<div class="card card-pad" id="backup-crypto"><p class="small" data-css="margin-top:0">${iconHtml('lock')} Nacht-, Medien-, Komplett- und Umzugspakete
      (auch die Kopie in der Home-Assistant-Sicherung) werden verschlüsselt (AES-256, Schlüssel ${esc(v.kid)}, seit ${when}).
      Passwort und Wiederherstellungscode stehen nirgends in Layerholm. Zum Zurückspielen und für den Umzug brauchst du eins von beiden.
      Ältere verschlüsselte Pakete bleiben mit dem Passwort und dem Code lesbar, die beim Schreiben galten.</p>
      ${backupPlainPackagesHtml(packages)}
      ${plainTarget ? `<p class="small" id="backup-cr-receipts">
      Das Belegarchiv (Belege, Rechnungen, Kunden-CSV) ist nicht verschlüsselt und liegt lesbar unter ${esc(plainTarget)}.</p>` : ''}
      <p class="small bad-txt">⚠ ${esc(v.warning)}</p>
      <div class="btn-row" data-css="flex-wrap:wrap">
        <button type="button" class="btn" id="backup-cr-check">Passwort prüfen</button>
        <button type="button" class="btn" id="backup-cr-change">Passwort ändern</button>
        <button type="button" class="btn" id="backup-cr-forgot">Passwort vergessen?</button>
        <button type="button" class="btn" id="backup-cr-code">${v.has_code ? 'Neuen Code erzeugen' : 'Code erzeugen'}</button>
        <button type="button" class="btn" id="backup-cr-off">Ausschalten</button></div></div>`;
}
/**
 * Card "encrypt backup packages" with the form to switch it on.
 * @param {BackupOverview['encryption']} v
 * @returns {string} HTML
 */
function backupCryptoFormHtml(v) {
  const situation = v.state === 'off'
    ? 'Die Verschlüsselung ist bewusst aus: Pakete liegen im Klartext (Datenbank mit Konten, Zugangsdaten, Belegen).'
    : v.state === 'broken' ? `⚠ ${esc(v.problem || '')}`
      : 'Noch kein Passwort: Die Pakete liegen im Klartext, auch auf dem NAS. Empfohlen: verschlüsseln.';
  /** Password field. @param {string} name @param {string} text @returns {string} */
  const fieldName = (name, text) => `<label class="field">${text}
    <input type="password" name="${name}" autocomplete="new-password" minlength="${v.min_length}" required></label>`;
  return `<form class="card card-pad" id="backup-crypto" autocomplete="off"><p class="small" data-css="margin-top:0">${situation}
    Du legst einmal ein Passwort fest; danach brauchst du es nur noch zum Zurückspielen und für den Umzug. Die Nachtsicherung läuft ohne.
    Danach bekommst du einen Wiederherstellungscode zum Ausdrucken.</p>
    <p class="small" id="backup-crypt-stays"><b>Was schon da ist, ändert sich nicht:</b> Pakete und <code>before-…</code>-Dateien (früher <code>vorher-…</code>)
      von vor dem Einschalten bleiben unverschlüsselt liegen,
    im Ordner <code>backups</code> des Datenordners und auf dem NAS-Ziel. Nach dem Einschalten zeigt dir die App hier, wie viele es sind, und löscht sie im Ordner
    <code>backups</code> auf Klick. Auf dem NAS löschst du selbst. Das Belegarchiv bleibt immer unverschlüsselt.</p>
    <p class="small bad-txt">⚠ ${esc(v.warning)}</p>
    <div class="form-grid">${fieldName('pw1', `Passwort (mindestens ${v.min_length} Zeichen)`)}${fieldName('pw2', 'Passwort wiederholen')}</div>
    <label class="check"><input type="checkbox" name="understood" required> Ich habe verstanden: Passwort und Wiederherstellungscode weg = Sicherung weg.</label>
    <div class="btn-row" data-css="margin-top:8px"><button class="btn primary" type="submit">Verschlüsselung einschalten</button>${v.state === 'broken'
      ? '<button class="btn" type="button" id="backup-cr-defective-off">Verschlüsselung bewusst ausschalten</button>' : ''}</div></form>`;
}
/**
 * Section "encrypt backup packages".
 * @param {BackupOverview['encryption']} v
 * @param {string} [plainTarget] location of the receipt archive if it is on (it is not encrypted)
 * @param {PlainPackages} [packages] unencrypted packages in the backups folder
 * @returns {string} HTML
 */
function backupCryptoHtml(v, plainTarget, packages) {
  const head = '<div class="section-title"><span>Sicherungspakete verschlüsseln</span></div>';
  return head + (v.state === 'active' ? backupCryptoActiveHtml(v, plainTarget, packages) : backupCryptoFormHtml(v));
}
/**
 * Hint at the very top of the data backup as long as the packages are not encrypted (run 10, l10-07: it was only deep in the collapsed section).
 * @param {string} condition 'active' | 'off' | else (no password yet)
 * @returns {void}
 */
function backupPlainTextHint(condition) {
  const target = $('#backup-unencrypted');
  if (!target) return;
  if (condition === 'broken') {
    target.innerHTML = '<div class="notice warn small" role="alert">⚠ <b>Layerholm schreibt keine Sicherungen.</b> Die Verschlüsselung ist eingeschaltet, aber ihr Schlüssel '
      + 'fehlt oder ist beschädigt. <a href="#settings?g=backup&amp;f=backup-crypto">Schlüssel neu einrichten oder bewusst ausschalten</a></div>';
    return;
  }
  target.innerHTML = condition === 'active' ? '' : `<div class="notice warn small" role="status">⚠ <b>Deine Sicherungen sind nicht verschlüsselt.</b> ${condition === 'off'
    ? 'Du hast die Verschlüsselung bewusst ausgeschaltet.' : 'Du hast noch kein Passwort festgelegt.'} Wer an eine Sicherung kommt (z. B. auf dem NAS), kann alles lesen.
    <a href="#settings?g=backup&amp;f=backup-crypto">Jetzt verschlüsseln</a></div>`;
}
/**
 * Wire up the switch-on form: two identical passwords, confirmation "password and code gone = backup gone".
 * @param {HTMLFormElement} f
 * @param {(path: string, body: object, ok: string) => Promise<void>} send
 * @returns {void}
 */
function backupWireCryptoForm(f, send) {
  /** Value of a form field. @param {string} n @returns {string} */
  const value = (/** @type {string} */ n) => /** @type {HTMLInputElement} */ (f.elements.namedItem(n)).value;
  f.addEventListener('submit', lockedSubmit(async (e) => {
    e.preventDefault();
    if (value('pw1') !== value('pw2')) { toast('Die beiden Passwörter sind nicht gleich'); return; }
    // no additional confirmation: the "I have understood" checkbox is the confirmation, the code follows right away with its own warning (l10-12)
    await send('encryption-setup', { password: value('pw1'), confirmed: true }, 'Verschlüsselung eingeschaltet');
  }));
  $('#backup-cr-defective-off', f)?.addEventListener('click', lockedClick(async () => {
    if (confirm('Verschlüsselung bewusst ausschalten? Neue Sicherungen liegen dann im Klartext. Vorhandene verschlüsselte Pakete bleiben mit ihrem Passwort lesbar.')) {
      await send('encryption-off', { confirmed: true }, 'Verschlüsselung ausgeschaltet');
    }
  }));
}
/**
 * Buttons for the recovery code: set a new password with the code, generate a new code.
 * @param {HTMLElement} box
 * @param {(path: string, body: object, ok: string) => Promise<void>} send
 * @returns {void}
 */
function backupWireCryptoCode(box, send) {
  $('#backup-cr-forgot', box)?.addEventListener('click', lockedClick(async () => {
    const code = await backupPasswordQuestion('Wiederherstellungscode eingeben:', 'Code');
    const fresh = code ? await backupPasswordQuestion('Neues Passwort (mindestens 10 Zeichen). '
      + 'Schon geschriebene Pakete brauchen weiter das bisherige Passwort oder den bisherigen Code:') : null;
    if (!fresh) return;
    if (fresh !== await backupPasswordQuestion('Neues Passwort noch einmal:')) { toast('Die beiden Passwörter sind nicht gleich'); return; }
    const question = 'Das neue Passwort gilt ab jetzt. Du bekommst gleich einen neuen Code; der bisherige gilt nur noch für schon geschriebene Pakete. Weiter?';
    if (confirm(question)) await send('encryption-code-set', { code, new_password: fresh, confirmed: true }, 'Neues Passwort gesetzt');
  }));
  $('#backup-cr-code', box)?.addEventListener('click', lockedClick(async () => {
    const pw = await backupPasswordQuestion('Passwort eingeben. Die App erzeugt dann einen neuen Wiederherstellungscode.'
      + ' Der bisherige gilt nur noch für schon geschriebene Pakete.');
    if (pw) await send('encryption-code-new', { password: pw }, 'Neuer Code erzeugt');
  }));
}
/**
 * Wire up the buttons of the running encryption: check password, change, switch off.
 * @param {HTMLElement} box
 * @param {(path: string, body: object, ok: string) => Promise<void>} send
 * @returns {void}
 */
function backupWireCryptoButtons(box, send) {
  backupWireCryptoCode(box, send);
  $('#backup-cr-check', box)?.addEventListener('click', lockedClick(async () => {
    const pw = await backupPasswordQuestion('Passwort (oder Code) eingeben. Die App prüft, ob es zu den Sicherungen passt.');
    if (pw) await send('encryption-check', { password: pw }, '✓ Das Passwort stimmt');
  }));
  $('#backup-cr-change', box)?.addEventListener('click', lockedClick(async () => {
    const alt = await backupPasswordQuestion('Bisheriges Passwort:');
    const fresh = alt ? await backupPasswordQuestion('Neues Passwort (mindestens 10 Zeichen). Schon geschriebene Pakete brauchen weiter das bisherige:') : null;
    if (!fresh) return;
    if (fresh !== await backupPasswordQuestion('Neues Passwort noch einmal:')) { toast('Die beiden Passwörter sind nicht gleich'); return; }
    const question = 'Passwort und Wiederherstellungscode weg = Sicherung weg. Das neue Passwort gilt für alle Pakete ab jetzt. Ändern?';
    if (confirm(question)) await send('encryption-change', { old_password: alt, new_password: fresh, confirmed: true }, 'Passwort geändert');
  }));
  $('#backup-cr-off', box)?.addEventListener('click', lockedClick(async () => {
    const question = 'Verschlüsselung ausschalten? Neue Sicherungen liegen dann im Klartext. Schon vorhandene verschlüsselte Pakete bleiben mit ihrem Passwort lesbar.';
    if (!confirm(question)) return;
    const pw = await backupPasswordQuestion('Zur Sicherheit: aktuelles Passwort (oder Wiederherstellungscode) der Sicherung eingeben.');
    if (pw) await send('encryption-off', { password: pw, confirmed: true }, 'Verschlüsselung ausgeschaltet');
  }));
}
/**
 * Confirmation before deleting: names the count and kind of all files that go (also the states before restoring or resetting).
 * @param {PlainPackages|undefined} p fresh numbers; if missing, the question names the kinds without a number
 * @returns {string}
 */
function backupPlainQuestion(p) {
  const k = p?.kinds;
  /**
   * One kind with a number; without a number only the name, with 0 nothing.
   * @param {number|undefined} n count
   * @param {string} one name in singular
   * @param {string} many name in plural
   * @returns {string}
   */
  function part(n, one, many) { return n === undefined ? one : n ? `${n} ${n === 1 ? one : many}` : ''; }
  const list = [
    part(k && k.night + k.earlier, 'Tagessicherung', 'Tagessicherungen'), part(k?.media, 'Medienpaket', 'Medienpakete'),
    part(k?.before, 'Stand vorher', 'Stände vorher'),
  ].filter(Boolean).join(', ');
  const these = p && (p.count === 1 ? 'Diese 1 unverschlüsselte Datei' : `Diese ${p.count} unverschlüsselten Dateien`);
  const head = p ? `${these} im Ordner backups löschen?` : 'Alle unverschlüsselten Dateien im Ordner backups löschen?';
  return `${head}\n\n${list}\n\nDas lässt sich nicht rückgängig machen. Stände vor dem Zurückspielen oder Zurücksetzen, die jünger als 7 Tage sind, `
    + 'verschlüsselte Pakete, das Belegarchiv und Kopien auf dem NAS bleiben.';
}
/**
 * Wire up the button "delete unencrypted packages" (with confirmation).
 * @param {HTMLElement} box
 * @param {(path: string, body: object, ok: string) => Promise<void>} send
 * @returns {void}
 */
function backupWirePlainDelete(box, send) {
  $('#backup-cr-plaintext-remove', box)?.addEventListener('click', lockedClick(async () => {
    /** @type {PlainPackages|undefined} */
    let now;
    try { now = await api('GET', 'backup-plan/plain-packages'); } catch { /* the question then names the files in general */ }
    if (confirm(backupPlainQuestion(now))) await send('plain-packages', { confirmed: true }, 'Unverschlüsselte Pakete gelöscht');
  }));
}
/** Wire up the encryption card. @param {HTMLElement} box @returns {void} */
function backupWireCrypto(box) {
  const card = $('#backup-crypto', box);
  if (!card) return;
  /** @param {string} path @param {object} body @param {string} ok @returns {Promise<void>} */
  const send = async (path, body, ok) => {
    try {
      const answer = await api('POST', `backup-plan/${path}`, body);
      if (answer && answer.code) await backupCodeShow(answer.code); // new code: show once, it is never stored
      toast(ok); await backupSettingsSection(box);
    } catch (e) { fail(e); }
  };
  if (card.tagName === 'FORM') backupWireCryptoForm(/** @type {HTMLFormElement} */ (card), send);
  else { backupWireCryptoButtons(box, send); backupWirePlainDelete(box, send); }
}

/* ---------- Load section and wire it up ---------- */
/**
 * Loads GET backup and draws overview, full backup, retention and restore.
 * @param {HTMLElement} box target container
 * @param {boolean} [lief=false] true = a full backup was still running at the last reload
 * @returns {Promise<void>}
 */
async function backupSettingsSection(box, lief = false) {
  /** @type {BackupOverview} */
  let o;
  try { o = await api('GET', 'backup-plan'); } catch (e) {
    box.innerHTML = `<div class="muted small">${esc(e.message)}</div>`;
    return;
  }
  const nas = o.nas.enabled || o.complete.target_set;
  box.innerHTML = `${backupOverviewHtml(o)}${backupCryptoHtml(o.encryption, o.receipt_archive_plain, o.plain_packages)}${backupFormHtml(o.complete)}${backupRestoreCardHtml(nas)}`;
  backupWire(box, o.complete);
  backupPlainTextHint(o.encryption.state);
  // while a full backup runs, reload the progress as long as the section is visible
  if (o.complete.running) setTimeout(() => { if (box.isConnected) backupSettingsSection(box, true); }, BACKUP_POLL_MS);
  // just finished: also reload the list of backups above (settings-events.js)
  else if (lief && typeof settingsEvReloadBackupList === 'function') settingsEvReloadBackupList().catch(fail);
}
/** Wire up buttons and form. @param {HTMLElement} box @returns {void} */
function backupWire(box, plan) {
  const form = formEl('#backup-form', box);
  backupShowPlanFields(form);
  /** @type {HTMLSelectElement} */ (form.elements.namedItem('mode')).addEventListener('change', () => backupShowPlanFields(form));
  const save = backupSaver(form, plan);
  form.addEventListener('submit', lockedSubmit(async (e) => {
    e.preventDefault();
    try {
      if (!await save()) return;
      toast('Gespeichert');
      backupSettingsSection(box);
    } catch (err) { fail(err); }
  }));
  const est = buttonEl('#backup-est-btn', box);
  est.addEventListener('click', () => withBusy(est, async () => { $('#backup-est', box).innerHTML = backupEstimateText(await api('GET', 'backup-plan/estimate')); }));
  const run = buttonEl('#backup-run', box);
  run.addEventListener('click', () => backupRunNow(box, save));
  const space = buttonEl('#backup-place', box);
  space.addEventListener('click', () => withBusy(space, async () => {
    await api('POST', 'backup-plan/space');
    backupSettingsSection(box);
  }));
  backupWireRestore(box);
  backupWireCrypto(box);
}
/**
 * "Full backup now": save, estimate size, ask if very large, start in the background.
 * @param {HTMLElement} box
 * @param {() => Promise<boolean>} save saves the plan first
 * @returns {Promise<void>}
 */
async function backupRunNow(box, save) {
  const button = buttonEl('#backup-run', box);
  await withBusy(button, async () => {
    if (!await save()) return;
    const est = await api('GET', 'backup-plan/estimate');
    if (est.warn && !confirm(`Die Komplettsicherung wird etwa ${fmtBytes(
      est.bytes)} groß. Das dauert lange und braucht entsprechend Platz auf dem NAS. Trotzdem jetzt starten?`)) return;
    await api('POST', 'backup-plan/full');
    toast('Komplettsicherung läuft im Hintergrund');
    backupSettingsSection(box);
  });
}

/* ---------- Restore from a NAS backup (settings and setup) ---------- */
/**
 * Card "restore from a NAS backup" (only for admins and with a NAS entered).
 * @param {boolean} possible NAS is configured
 * @returns {string} HTML
 */
function backupRestoreCardHtml(possible) {
  if (!possible || !isAdmin()) return '';
  return `<div class="card card-pad"><p class="muted small" data-css="margin-top:0"><b>Aus einer Sicherung auf dem NAS
    wiederherstellen</b>: nächtliche Kopie oder Komplettsicherung. Ein Medienpaket legt danach nur Fotos und Clips zurück. Die App sichert den jetzigen Stand vorher
    („Stand vorher“).</p>
    <button type="button" class="btn" id="backup-nas-list">Sicherungen auf dem NAS anzeigen</button><div id="backup-nas-out" class="small" data-css="margin-top:8px"></div></div>`;
}
/**
 * Request to /api/… without the offline/login logic of api() (the setup screen has no session yet).
 * @param {string} method
 * @param {string} url
 * @param {object} [body]
 * @returns {Promise<any>}
 */
async function backupFetch(method, url, body) {
  const extra = typeof authSetupHeaders === 'function' ? authSetupHeaders() : {}; // set-up code before the first account
  const res = await fetch(`/api/${url}`, { method, headers: { ...(body ? { 'Content-Type': 'application/json' } : {}), ...extra }, body: body ? JSON.stringify(body) : undefined });
  const data = await res.json().catch(() => ({})); // empty response: error text then from the status code
  if (!res.ok) throw new Error(data.error || `Fehler ${res.status}`);
  return data;
}
/**
 * List of NAS backups with a "load" button per row.
 * @param {BackupNasEntry[]} list
 * @returns {string} HTML
 */
function backupNasListHtml(list) {
  if (!list.length) return '<span class="muted">Keine Sicherungen von Layerholm in diesem Ordner gefunden.</span>';
  return `<div class="card">${list.map((b, i) => `<div class="item"><span class="grow"><b>${backupKindText(b.kind)} · ${backupDate(b.date)}</b>
    <div class="line2">${esc(b.name)} · ${fmtBytes(b.size)}</div></span><button type="button" class="btn sm" data-backup-nas="${i}">Einspielen</button></div>`).join(
      '')}</div>`;
}
/**
 * Have a backup loaded and report progress until the end.
 * @param {BackupAccess & { save?: boolean }} access
 * @param {BackupNasEntry} item
 * @param {(text: string) => void} onStep
 * @param {string} [password] password of an encrypted backup
 * @param {boolean} [plain] an unencrypted backup is confirmed although encryption is on
 * @returns {Promise<{ tables: number, files: number, users: number, receipts_missing?: number, gateway_files_ignored?: boolean, test_notice?: string }>}
 */
async function backupNasRestore(access, item, onStep, password = '', plain = false) {
  const { token } = await backupFetch('POST', 'migration/nas/restore',
    { ...access, name: item.name, kind: item.kind, password, ...(plain ? { plaintext_confirmed: true } : {}) });
  for (;;) {
    await new Promise((resolve) => setTimeout(resolve, BACKUP_POLL_MS));
    const st = await backupFetch('GET', `migration/nas/state?token=${encodeURIComponent(token)}`);
    const phase = st.phase;
    if (phase === 'done') return st.result;
    if (phase === 'error') throw new Error(st.error || 'Fehler beim Einspielen');
    onStep(phase === 'loading' ? `Wird vom NAS geholt … ${st.total ? Math.round((100 * st.done) / st.total) : 0} % (${fmtBytes(st.done)} von ${fmtBytes(
      st.total)})` : 'Wird eingespielt …');
  }
}
/**
 * Like backupNasRestore; an unencrypted backup with encryption on is loaded again after the explicit question.
 * @param {BackupAccess & { save?: boolean }} access
 * @param {BackupNasEntry} item
 * @param {(text: string) => void} onStep
 * @param {string} password
 * @returns {Promise<any>} null = the question was answered with no
 */
async function backupNasRestoreAsked(access, item, onStep, password) {
  try { return await backupNasRestore(access, item, onStep, password); } catch (e) {
    if (!/NICHT verschlüsselt/.test(e.message)) throw e;
    return backupPlainConfirmed() ? backupNasRestore(access, item, onStep, password, true) : null;
  }
}
/**
 * Fetch the list, show it and wire up „Einspielen“.
 * @param {HTMLElement} out output
 * @param {BackupAccess & { save?: boolean }} access
 * @param {(result: { tables: number, files: number, users: number, gateway_files_ignored?: boolean }) => void} done after success
 * @returns {Promise<void>}
 */
async function backupNasShow(out, access, done) {
  out.textContent = 'Sucht …';
  try {
    /** @type {BackupNasEntry[]} */
    const list = await backupFetch('POST', 'migration/nas/list', access);
    out.innerHTML = backupNasListHtml(list);
    // locked while its questions and the restore run: a double tap restores once
    $$('[data-backup-nas]', out).forEach((b) => b.addEventListener('click', lockedClick(() => backupNasPick(out, access, list[Number(b.dataset.backupNas)], done))));
  } catch (e) { out.innerHTML = `<span class="bad-txt">${esc(e.message)}</span>`; }
}
/**
 * After confirmation, load a backup.
 * @param {HTMLElement} out
 * @param {BackupAccess & { save?: boolean }} access
 * @param {BackupNasEntry} item
 * @param {(result: { tables: number, files: number, users: number, gateway_files_ignored?: boolean }) => void} done
 * @returns {Promise<void>}
 */
async function backupNasPick(out, access, item, done) {
  const what = item.kind === 'media'
    ? 'Das Medienpaket legt nur Fotos und Clips zurück (gleichnamige ersetzt es). Daten und Konten bleiben, wie sie sind.'
    : 'Der Stand der Sicherung ersetzt Datenbank und Dateien. Konten, Passwörter, Zugangsschlüssel und Rechnungen bleiben wie '
      + 'jetzt. Danach meldest du dich neu an.';
  if (!confirm(`${BACKUP_KINDS[item.kind] || 'Sicherung'} vom ${backupDate(item.date)} (${fmtBytes(item.size)}) einspielen?\n\n${what}`)) return;
  const password = await backupPasswordQuestion('Ist die Sicherung verschlüsselt, hier das Passwort oder den Wiederherstellungscode eingeben. '
    + 'Sonst das Feld leer lassen und OK drücken.');
  if (password === null) return;
  try {
    const result = await backupNasRestoreAsked(access, item, (text) => { out.textContent = text; }, password);
    if (!result) { out.textContent = ''; return; }
    const notes = backupRestoreNotes(result);
    if (notes) alert(`Eingespielt. ${notes}`);
    done(result);
  } catch (e) { out.innerHTML = `<span class="bad-txt">${esc(e.message)}</span>`; }
}
/**
 * What the person has to know after restoring: missing receipts, gateway keys left out, notice about test data, what the package did not contain.
 * @param {{ receipts_missing?: number, gateway_files_ignored?: boolean, test_notice?: string, package_note?: string }} result answer of the server
 * @returns {string} sentences, '' if there is nothing to say
 */
function backupRestoreNotes(result) {
  const receipts = result.receipts_missing ? `Achtung: ${result.receipts_missing} Kaufbeleg(e) der Datenbank haben keine Datei. `
    + 'Spiele danach die Komplettsicherung oder das Medienpaket mit den Belegen ein, falls es eines davon gibt.' : '';
  const keys = result.gateway_files_ignored ? 'Schlüssel des Gast-Zugangs aus einem unverschlüsselten Paket übernimmt Layerholm nicht.' : '';
  return [receipts, keys, result.test_notice, result.package_note].filter(Boolean).join(' ');
}
/** Settings: list with the saved access of the NAS copy @param {HTMLElement} box */
function backupWireRestore(box) {
  const button = $('#backup-nas-list', box);
  button?.addEventListener('click', () => backupNasShow($('#backup-nas-out', box), { target: '', stored: true }, () => {
    toast('Sicherung eingespielt');
    location.reload();
  }));
}
