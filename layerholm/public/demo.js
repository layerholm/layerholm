// Prefix: demo – global names of this file are called demo… or DEMO_… (tools/global-names.mjs checks this)
/* ================= Sample data & reset (settings › backup, setup wizard) ================= */
// Sample data: invented spools, prints, projects, customers, costs – for trying out. The app remembers what belongs to it
// and later removes exactly that again (own entries stay). “Reset everything”: all data gone, accounts stay.
/**
 * Types for sample data and the metrics access.
 * @typedef {{ active: boolean, at?: string, rows: number, own_invoices?: number, encryption?: boolean,
 *   own: { spools: number, prints: number, projects: number, customers: number, wishes?: number } }} DemoStatus response of GET demo
 * @typedef {{ set: boolean }} DemoMetricsToken response of GET metrics/token
 */
// Wait briefly before reloading so that the message can still be read
const DEMO_SEED_RELOAD_MS = 900;
const DEMO_REMOVE_RELOAD_MS = 700;
const DEMO_RESET_RELOAD_MS = 1200;
/**
 * Loads the sample data. If you already have your own entries, the app asks first.
 * @returns {Promise<any>} answer of the server, null if you cancel
 */
async function demoSeedAsk() {
  try { return await api('POST', 'demo/seed', {}); } catch (e) {
    if (e.reason !== 'own_entries') throw e;
    if (!confirm(`${e.message}.\n\nViele tragen „Beispiel“ im Namen oder in der Notiz. Mit „Beispieldaten entfernen“ löschst du sie wieder, deine Einträge bleiben.`)) return null;
    return api('POST', 'demo/seed', { mixed: true });
  }
}
/**
 * Plays in the sample data and then reloads the app.
 * @param {HTMLButtonElement} btn triggering button, stays locked until the reload
 * @returns {Promise<void>}
 */
async function demoSeed(btn) {
  toast('Beispieldaten werden eingespielt …');
  await withBusy(btn, /** @returns {Promise<false|void>} */ async () => {
    const r = await demoSeedAsk();
    if (!r) return false;
    toast(`Beispieldaten geladen: ${r.printers} Drucker, ${r.spools} ${plural(r.spools, 'Rolle', 'Rollen')}, `
      + `${r.prints} ${plural(r.prints, 'Druck', 'Drucke')}, ${r.projects} ${plural(r.projects, 'Projekt', 'Projekte')}`);
    // from the setup wizard (profile chosen) back to the settings, otherwise to the stock
    let pick = null;
    try { pick = sessionStorage.getItem('pfPick'); } catch { /* without session storage simply go to the stock */ }
    if (formModal.open) formModal.close();
    setTimeout(() => {
      location.hash = pick ? '#settings?g=printer' : '#stock'; // chosen printer: the printers group is open right away
      location.reload();
    }, DEMO_SEED_RELOAD_MS);
  }, null, { staysBlocked: true });
}

// Metrics for Prometheus/Grafana (feature “prometheus”): create/delete a key, example for prometheus.yml
/**
 * Section “Prometheus” with address and buttons for the key.
 * @param {DemoMetricsToken} s
 * @param {string} url address of the metrics
 * @returns {string} HTML
 */
function demoMetricsSectionHtml(s, url) {
  return `<div class="card card-pad">
    <p class="small" data-css="margin-top:0">Prometheus, ein Programm für Messwerte, holt Lager-, Druck- und Druckerwerte (Rollen je Zustand, Filament je Material,
      Drucke, Druckzeit, Kosten,
      Drucker verbunden/druckt, Fortschritt, Temperaturen) unter <code>${esc(url)}</code>: nur lesen, nur aus dem Heimnetz, nur mit Schlüssel.</p>
    <p class="small">${s.set ? 'Ein Schlüssel ist gesetzt.' : 'Noch kein Schlüssel. Ohne Schlüssel liefert die App keine Werte.'}</p>
    <div class="btn-row"><button type="button" class="btn sm" id="mt-new">${s.set ? iconHtml('reuse') + ' Neuen Schlüssel erzeugen' : iconHtml('key') +
      ' Schlüssel erzeugen'}</button>${s.set
      ? '<button type="button" class="btn sm" id="mt-del">Schlüssel löschen</button>' : ''}</div>
    <div id="mt-out"></div></div>`;
}
/**
 * Indentation in the <pre> belongs to the YAML example – do not reformat
 * @param {string} token new key
 * @returns {string} HTML
 */
function demoMetricsTokenHtml(token) {
  return `<div class="ki-privacy" data-css="margin-top:8px"><b>Dein Schlüssel ist nur jetzt sichtbar:</b>
        <p><code data-css="word-break:break-all">${esc(token)}</code></p>
        <p class="small">Beispiel für <code>prometheus.yml</code>:</p>
        <pre class="small" data-css="white-space:pre-wrap;margin:4px 0 0">scrape_configs:
  - job_name: layerholm
    scrape_interval: 60s
    scheme: ${esc(location.protocol.replace(':', ''))}
    static_configs:
      - targets: ['${esc(location.host)}']
    authorization:
      credentials: '${esc(token)}'</pre></div>`;
}
/**
 * Attaches create and delete of the key.
 * @param {HTMLElement} box section
 * @param {DemoMetricsToken} s
 * @returns {void}
 */
function demoMetricsWire(box, s) {
  $('#mt-new', box).addEventListener('click', lockedClick(async () => {
    if (s.set && !confirm('Neuen Schlüssel erzeugen? Der alte gilt dann nicht mehr, Prometheus braucht den neuen.')) return;
    try {
      const r = await api('POST', 'metrics/token', {});
      $('#mt-out', box).innerHTML = demoMetricsTokenHtml(r.token);
      s.set = true;
    } catch (e) { fail(e); }
  }));
  $('#mt-del', box)?.addEventListener('click', lockedClick(async () => {
    if (!confirm('Schlüssel löschen? Prometheus bekommt dann keine Werte mehr. Das geht nicht rückgängig.')) return;
    try {
      await api('DELETE', 'metrics/token');
      demoMetricsSettingsSection(box);
    } catch (e) { fail(e); }
  }));
}
/**
 * Load and show the “Prometheus” section.
 * @param {HTMLElement} box section
 * @returns {Promise<void>}
 */
async function demoMetricsSettingsSection(box) {
  let s;
  try { s = await api('GET', 'metrics/token'); } catch (e) {
    box.innerHTML = `<div class="muted small">${esc(e.message)}</div>`;
    return;
  }
  box.innerHTML = demoMetricsSectionHtml(s, `${location.origin}/metrics`);
  demoMetricsWire(box, s);
}

// ---------- Sample data and reset ----------
/**
 * Notice for installed sample data with a button to remove it.
 * @param {DemoStatus} s
 * @returns {string} HTML
 */
function demoActiveHtml(s) {
  const when = fmtDateTime(s.at);
  return `<p data-css="margin-top:0">${iconHtml('flask')} <b>Beispieldaten sind eingespielt</b>${when ? ` (${esc(when)} Uhr)` : ''}: ${s.rows} ${plural(s.rows, 'Eintrag',
    'Einträge')}.</p>
      <p class="muted small">„Beispieldaten entfernen“ löscht diese Einträge und stellt die Einstellungen zurück, die dabei gesetzt wurden (sofern du sie nicht selbst
        geändert hast). <b>Deine eigenen Einträge bleiben.</b></p>
      <div class="btn-row"><button type="button" class="btn primary" id="demo-rm">${iconHtml('broom')} Beispieldaten entfernen</button></div>`;
}
/**
 * Offer to install sample data (with a warning for own entries).
 * @param {DemoStatus} s
 * @returns {string} HTML
 */
function demoInactiveHtml(s) {
  const ownAny = s.own.spools + s.own.prints + s.own.projects + s.own.customers + (s.own.wishes || 0) > 0;
  return `<p data-css="margin-top:0">Zum Ausprobieren legt die App <b>erfundene</b> Daten an, passend zu deiner Nutzungsart:
    drei Beispieldrucker, Rollen, Drucke, Projekte und Warteschlange, je nachdem auch Wünsche, Kunden und Rechnungen.
    Die Beispieldrucker starten nichts, die App verschickt keine Nachrichten. Mit einem Klick entfernst du alles wieder. Deine eigenen Einträge bleiben.</p>
      ${ownAny ? '<p class="small warn-txt"><b>Du hast schon eigene Einträge.</b> Die Beispiele mischen sich dazwischen, die App fragt vorher nach. ' +
        'Viele Beispiele erkennst du am Wort „Beispiel“ im Namen oder in der Notiz.</p>' : ''}
      <div class="btn-row"><button type="button" class="btn" id="demo-seed">${iconHtml('flask')} Beispieldaten laden</button></div>`;
}
/**
 * Section sample data and “reset everything”.
 * @param {DemoStatus} s
 * @returns {string} HTML
 */
function demoSectionHtml(s) {
  return `<div class="card card-pad">
    ${s.active ? demoActiveHtml(s) : demoInactiveHtml(s)}
    <hr data-css="margin:14px 0;border:0;border-top:1px solid var(--line)">
    <p data-css="margin:0"><b>Alles zurücksetzen</b></p>
    <p class="muted small">Löscht alle Rollen, Drucke, Projekte, Kunden, Rechnungen, Ausgaben, Einkaufszettel … und stellt den Zustand einer Neuinstallation her.
      <b>Bleibt:</b> die Benutzerkonten, die Drucker (samt Zugang), die Modell-Bibliothek und, wenn du willst, die Einstellungen.
      <b>Weg sind auch:</b> API-Schlüssel, Webhooks und verbundene Assistenten. Der
      <b>Werkszustand</b> (optional) löscht auch Konten und Drucker. Vorher legt die App automatisch eine Sicherung an („Stand vorher“ oben in der Liste),
      mit der du die Daten zurückholst. Schlüssel, Webhooks und Assistenten richtest du danach neu ein.</p>
    <div class="btn-row"><button type="button" class="btn danger" id="demo-reset">${iconHtml('alert')} Alles zurücksetzen …</button></div>
  </div>`;
}
/** Confirmation before removing the sample data. @param {DemoStatus} s @returns {void} */
function demoRemoveDialog(s) {
  formOpenModal({
    title: 'Beispieldaten entfernen', submitLabel: 'Entfernen',
    body: `<p data-css="margin-top:0">${plural(s.rows, '1 Beispiel-Eintrag wird', `Alle ${s.rows} Beispiel-Einträge werden`)} gelöscht. Deine eigenen Einträge bleiben.</p>
      <ul class="small"><li><b>Rechnungen</b> zu Beispielprojekten (Nummer BEISPIEL-…) löscht die App mit. Deine Rechnungsnummern bleiben unberührt.</li>
      <li>Hast du Eigenes mit einem Beispiel verknüpft, bleibt es. Nur die Verknüpfung fällt weg.</li>
      <li>Eigene Drucke mit einer <b>Beispielrolle</b> behalten nur den Anteil eigener Rollen.</li></ul>`,
    /** Delete the sample data on the server and then reload the app. @returns {Promise<void>} */
    async onSubmit() {
      const r = await api('POST', 'demo/remove', {});
      toast(`Beispieldaten entfernt (${r.removed} ${plural(r.removed, 'Eintrag', 'Einträge')})`);
      setTimeout(() => location.reload(), DEMO_REMOVE_RELOAD_MS);
    },
  });
}
/**
 * Form “reset everything” with password and confirmations.
 * @param {DemoStatus} s
 * @returns {string} HTML
 */
function demoResetBodyHtml(s) {
  return `<p data-css="margin-top:0">Die App löscht alle Daten, auch API-Schlüssel, Webhooks und ` +
        `verbundene Assistenten. Konten, Drucker und Modell-Bibliothek bleiben. Vorher legt sie eine Sicherung an. Schlüssel, Webhooks und Assistenten ` +
        `richtest du auch nach dem Zurückspielen neu ein.</p>
      <div class="ki-privacy" data-css="margin:8px 0"><span><b>Auf eigene Verantwortung.</b> Prüfe vorher, ob du alles gesichert hast, was du noch brauchst, vor allem <b>` +
        `Rechnungen</b>` +
          `: Die musst du in der Regel 8 Jahre aufbewahren (Finanzamt). Die automatische Sicherung liegt danach unter „Stand vorher“. Lade sie herunter und bewahre sie ` +
            `auf.</span></div>
      <label class="check"><input type="checkbox" name="keep_settings" checked> Einstellungen behalten (Firma, Strompreis, Funktionen, Benachrichtigungen …)</label>
      ${s.own_invoices
        ? `<label class="check"><input type="checkbox" name="delete_invoices"> Auch die <b>${s.own_invoices} eigene(n) Rechnung(en)</b>` +
          ` löschen (ich habe sie anderweitig aufbewahrt)</label>` : ''}
      <label class="check"><input type="checkbox" name="delete_accounts"> <span><b>Werkszustand:</b> auch alle Benutzerkonten, Drucker und Einstellungen löschen</span></label>
      ${s.encryption
        ? `<label class="check"><input type="checkbox" name="encryption_off"> <span><b>Verschlüsselung der Sicherungen ausschalten</b>: nur nötig, wenn die ` +
          `Einstellungen nicht behalten werden. Danach entstehen alle Sicherungen <b>unverschlüsselt</b> (Kundendaten und Passwort-Prüfwerte im Klartext).</span></label>` : ''}
      <div class="ki-privacy" id="reset-acc-warn" hidden data-css="margin:8px 0"><span>⚠ Danach ist <b>niemand mehr angemeldet</b>` +
        `, auch du nicht. Die App startet mit der Einrichtung wie frisch installiert, das erste neue Konto wird Admin. Die App schaltet den Zugriff von außen aus.
        <label class="field full" data-css="margin-top:6px"><span>Zur Bestätigung <b>KONTEN LÖSCHEN</b> eintippen</span>` +
          `<input type="text" name="confirm_accounts" autocomplete="off" spellcheck="false"></label></span></div>
      <label class="field full" data-css="margin-top:8px">Dein Admin-Passwort<input type="password" name="password" autocomplete="current-password" required></label>
      <label class="field full"><span>Zur Bestätigung <b>ZURÜCKSETZEN</b> eintippen</span><input type="text" name="confirm" autocomplete="off" spellcheck="false" required>` +
        `</label>`;
}
/**
 * Resets the data (or to factory state) and reloads.
 * @param {{ password: string, confirm: string, confirm_accounts?: string }} d form values
 * @param {HTMLFormElement} form
 * @returns {Promise<void>}
 */
async function demoSubmitReset(d, form) {
  const factory = form.delete_accounts.checked;
  const r = await api('POST', 'demo/reset', { password: d.password, confirm: d.confirm, keep_settings: !factory && form.keep_settings.checked,
    encryption_off: !!(form.encryption_off && form.encryption_off.checked),
    delete_invoices: !!(form.delete_invoices && form.delete_invoices.checked), delete_accounts: factory, confirm_accounts: d.confirm_accounts || '' });
  toast(factory ? 'Werkszustand hergestellt, die Einrichtung startet neu' : `Zurückgesetzt. Sicherung vorher: ${r.backup}`);
  setTimeout(() => {
    location.hash = factory ? '' : '#settings';
    location.reload();
  }, DEMO_RESET_RELOAD_MS);
}
/** Factory state ticked: show warning and second confirmation, “keep settings” is then not possible @returns {void} */
function demoWireFactoryToggle() {
  const factoryBox = inputEl('#modal input[name="delete_accounts"]');
  factoryBox?.addEventListener('change', () => {
    $('#reset-acc-warn').hidden = !factoryBox.checked;
    const keep = inputEl('#modal input[name="keep_settings"]');
    keep.disabled = factoryBox.checked;
    if (factoryBox.checked) keep.checked = false;
    inputEl('#modal input[name="confirm_accounts"]').required = factoryBox.checked;
  });
}
/** “Reset everything” dialog. @param {DemoStatus} s @returns {void} */
function demoResetDialog(s) {
  formOpenModal({ title: 'Alles zurücksetzen', submitLabel: 'Endgültig zurücksetzen', body: demoResetBodyHtml(s), onSubmit: demoSubmitReset });
  demoWireFactoryToggle();
}
/**
 * Load and show the sample-data/reset section.
 * @param {HTMLElement} box section
 * @returns {Promise<void>}
 */
async function demoSettingsSection(box) {
  let s;
  try { s = await api('GET', 'demo'); } catch (e) {
    box.innerHTML = `<div class="muted small">${esc(e.message)}</div>`;
    return;
  }
  box.innerHTML = demoSectionHtml(s);
  $('#demo-seed', box)?.addEventListener('click', (e) => demoSeed(/** @type {HTMLButtonElement} */ (e.target)));
  $('#demo-rm', box)?.addEventListener('click', () => demoRemoveDialog(s));
  $('#demo-reset', box).addEventListener('click', () => demoResetDialog(s));
}
