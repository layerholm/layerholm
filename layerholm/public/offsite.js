// Prefix: offsite – global names of this file are called offsite… or OFFSITE_… (tools/global-names.mjs checks this)
/* ================= Settings › backup › copy to network drive / NAS ================= */
// Also store the nightly backup outside the container – on/off, target, access, number of copies.
/**
 * Result of the last copy attempt
 * @typedef {object} OffsiteStatus
 * @property {string} [at] time (ISO text); missing = never copied
 * @property {boolean} [ok] attempt succeeded
 * @property {string} [error] error message when ok = false
 * @property {string} [file] name of the stored file
 * @property {number} [removed] number of removed older copies
 */
/**
 * Response of GET offsite
 * @typedef {object} OffsiteInfo
 * @property {boolean} enabled copy every night
 * @property {string} target share or folder
 * @property {string} user user for the share
 * @property {boolean} pass_set password is stored (is never sent back)
 * @property {string} domain domain / workgroup
 * @property {number} keep number of copies to keep
 * @property {OffsiteStatus} [status] last attempt
 */
/**
 * Line “last copied …” or the error of the last attempt
 * @param {OffsiteStatus} status
 * @returns {string} HTML
 */
function offsiteStatusHtml(status) {
  if (!status.at) return '<span class="muted">Noch keine Kopie.</span>';
  const when = fmtDateTime(status.at);
  if (!status.ok) return `<span class="bad-txt">✗ Letzter Versuch ${when}: ${esc(status.error || 'Fehler')}</span>`;
  return `<span class="ok-txt">✓ Zuletzt kopiert: ${when}</span> · ${esc(status.file || '')}${status.removed ? ` · ${status.removed} ältere entfernt` : ''}`;
}
/**
 * Form for target, access and number of copies; buttons only for admins.
 * @param {OffsiteInfo} o
 * @param {boolean} admin admin may save, test, copy
 * @returns {string} HTML
 */
function offsiteFormHtml(o, admin) {
  return `<form class="card card-pad" id="off-form">
    <p class="muted small" data-css="margin-top:0">Die nächtlichen Sicherungen liegen auf dem Rechner der App. Fällt er aus, sind sie mit weg. Die App kopiert hier jede
      nächtliche Sicherung zusätzlich auf ein NAS oder eine Windows-Freigabe.</p>
    <label class="check" data-css="margin-bottom:8px"><input type="checkbox" name="enabled"${o.enabled ? ' checked' : ''}> Jede Nacht eine Kopie ablegen</label>
    <div class="form-grid">
      <label class="field full">Ziel <small class="muted">(Freigabe oder Ordner)</small><input name="target" value="${esc(
        o.target)}" placeholder="\\\\nas\\backup oder /mnt/backup" autocomplete="off" spellcheck="false"></label>
      <label class="field">Benutzer <small class="muted">(nur für Freigaben)</small><input name="user" value="${esc(o.user)}" autocomplete="off" spellcheck="false"></label>
      <label class="field">Passwort<input type="password" name="pass" placeholder="${o.pass_set ? 'gespeichert, leer lassen' : ''}" autocomplete="new-password"></label>
      <label class="field">Domäne / Arbeitsgruppe <small class="muted">(meist leer)</small><input name="domain" value="${esc(o.domain)}" autocomplete="off"></label>
    </div>
    <p class="small" data-css="margin:8px 0">${offsiteStatusHtml(o.status || {})}</p>
    ${admin ? `<div class="btn-row"><button class="btn primary" type="submit">Speichern</button><button class="btn" type="button" id="off-test">Verbindung testen</button>` +
      `<button class="btn" type="button" id="off-run">Jetzt kopieren</button>${secretDeleteHtml('offsite-pass', 'Passwort löschen', o.pass_set)}</div>` : ''}
    <p class="muted small" data-css="margin-bottom:0">Freigabe z. B. <code>\\\\NAS\\Backups\\Layerholm</code>. In einer Freigabe legt die App fehlende Ordner an, einen
      Ordner auf dem Rechner musst du selbst anlegen. Die App kopiert die nächtliche Sicherung (Datenbank mit allen Einträgen, Kaufbelege) und, ohne Komplettsicherung, das
      neueste Medienpaket (Fotos, Clips; dort bleiben die zwei neuesten). Bibliothek und Druckarchiv fehlen darin, dafür gibt es unten die Komplettsicherung. Die
      Aufbewahrung unten bestimmt, wie viele nächtliche Kopien bleiben. Das Passwort bleibt auf dem Rechner der App.</p>
  </form>`;
}
/** Saves the changed fields of the NAS copy. @param {HTMLFormElement} form @param {Object<string, any>} o values as drawn @returns {() => Promise<boolean>} */
function offsiteSaver(form, o) {
  const seen = { ...o };
  return () => formChangesSave(form, { seen, build: (d) => ({ ...d, enabled: d.enabled === 'on' }), load: () => api('GET', 'offsite'),
    send: (values) => api('PUT', 'offsite', values) });
}
/**
 * Attaches save, connection test and “copy now” to the form.
 * @param {HTMLElement} box section with #off-form
 * @returns {void}
 */
function offsiteWire(box, o) {
  const form = formEl('#off-form', box);
  const save = offsiteSaver(form, o);
  form.addEventListener('submit', lockedSubmit(async (e) => {
    e.preventDefault();
    try { if (await save()) { toast('Gespeichert'); offsiteSettingsSection(box); } } catch (err) { fail(err); }
  }));
  // testing and copying save first, so that exactly the shown details apply
  const testButton = buttonEl('#off-test', box);
  testButton?.addEventListener('click', () => tresRun(testButton, async () => await save() && (await api('POST', 'offsite/test')).message));
  const runButton = buttonEl('#off-run', box);
  runButton?.addEventListener('click', () => tresRun(runButton, async () => {
    if (!await save()) return;
    await api('POST', 'offsite/run');
    toast('Kopie abgelegt');
    offsiteSettingsSection(box);
    if (typeof settingsEvReloadBackupList === 'function') settingsEvReloadBackupList().catch(fail); // without a backup from today the server creates one first
  }));
}
/**
 * Loads GET offsite and draws the section; on error the message appears in the section.
 * @param {HTMLElement} box target container
 * @returns {Promise<void>}
 */
async function offsiteSettingsSection(box) {
  let o;
  try { o = await api('GET', 'offsite'); } catch (e) {
    box.innerHTML = `<div class="muted small">${esc(e.message)}</div>`;
    return;
  }
  const admin = isAdmin();
  box.innerHTML = offsiteFormHtml(o, admin);
  offsiteWire(box, o);
  secretDeleteWire(box, 'offsite-pass', async () => { // the stored details, not the unsaved ones of the form; "-" deletes the password
    const now = await api('GET', 'offsite'); // not the values of page load: somebody may have changed them
    await api('PUT', 'offsite', { enabled: now.enabled, target: now.target, user: now.user, domain: now.domain, keep: now.keep, pass: '-' });
    await offsiteSettingsSection(box);
  });
}
