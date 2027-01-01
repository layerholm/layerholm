'use strict';
/* Layerholm – Scale (ESP32 with load cell and NFC reader): Settings › Scale page with key and latest measurements.
   Prefix: scale */
/**
 * Measurement from GET scale/log
 * @typedef {{ id: number, ts: string, grams: number, uid?: string, spool_id?: number|null, booked?: boolean, manufacturer?: string, material?: string, color?: string,
 *   color_hex?: string, note?: string }} ScaleLogEntry
 */

/* ================= Scale ================= */
/** Notice about what the device key additionally allows with the extended scale (level 2) */
const SCALE_LEVEL2_HINT = 'Mit der erweiterten Waage (Stufe 2) darf der Waagen-Schlüssel mehr: Er liest dann höchstens 8 Rollen (Nummer, Kurzname, Farbe, Link) und die '
  + 'Leerspulen-Vorschläge, bucht die eigene Messung der letzten 10 Minuten und wählt eine Leerspule. Kunden, Einstellungen, '
  + 'das übrige Lager und Adressen bleiben für ihn gesperrt.';
/**
 * One row with a checkbox and explanation on the Settings › Scale page.
 * @param {string} id ID of the checkbox
 * @param {string} title Label
 * @param {string} hint Explanation in parentheses
 * @returns {string} HTML
 */
function scaleCheckHtml(id, title, hint) {
  return `<label class="check full"><input type="checkbox" id="${id}"> <span>${esc(title)}<br><small class="muted">${esc(hint)}</small></span></label>`;
}
/**
 * Checkbox “Own key for the chip reader” and the (initially hidden) row with this key.
 * @returns {string} HTML
 */
function scaleReaderHtml() {
  return `${scaleCheckHtml('sc-reader', 'Eigener Schlüssel für den Chip-Leser',
    'der Chip-Leser bekommt einen zweiten Schlüssel und kann nur noch Chips lesen; der Schlüssel der Waage gilt dort nicht mehr')}
      <div class="field full" id="sc-reader-row" hidden>Schlüssel für den Chip-Leser<span class="hexrow">
        <code class="grow" id="sc-reader-key" data-css="padding:10px 0;word-break:break-all"></code>
        <button type="button" class="btn sm" id="sc-reader-new">Neu</button></span></div>`;
}
/**
 * Settings › Scale page: key, instant adoption, latest measurements.
 * @returns {string} HTML
 */
function scaleSettingsHtml() {
  return (`<p class="muted small" data-css="margin-top:0">Die Waage (ESP32 mit Display, Wägezelle und NFC-Leser) schickt Gewicht und Chip an die App. Die App rechnet die `
    + `Leerspule ab und zeigt Rest und Rolle auf dem Display. ${TERMS_UNCHECKED_SCALE_CHIP}</p>`
    + `<p class="small"><a class="linkbtn" href="#scale-kit?g=wifi">WLAN der Waage einrichten</a></p><div class="form-grid">
      <div class="field full">Schlüssel für die Waage
        <small class="muted">(das Passwort, mit dem sich die Waage bei der App meldet. „Neu“ erzeugt einen frischen Schlüssel, den du dann in der Waage neu einträgst)</small>
        <span class="hexrow"><code class="grow" id="sc-key" data-css="padding:10px 0;word-break:break-all">…</code><button type="`
        + `button" class="btn sm" id="sc-renew">Neu</button></span></div>
      ${scaleReaderHtml()}
      ${scaleCheckHtml('sc-auto', 'Rest sofort übernehmen',
        'die App speichert das gewogene Restgewicht sofort; ohne Haken bestätigst du es erst hier')}
      ${scaleCheckHtml('sc-level2', 'Erweiterte Waage (Stufe 2)',
        'Rolle ohne Chip wählen, unbekannten Chip oder Deckel der gewählten Rolle zuordnen, Messung an der Waage buchen, Leerspule wählen, Verbrauch und Druckerstand anzeigen')}
      ${scaleCheckHtml('sc-rest', 'Rest mit Waage wiegen',
        'im AMS-Menü einer Rolle gibt es „Mit Waage wiegen“. Das Ergebnis speichert die App erst nach deiner Bestätigung. '
        + 'Für Rollen ohne Chip braucht die Waage Firmware 2.8')}
      ${scaleCheckHtml('sc-stock', 'Lager-Wiegen', 'nach „Zurück ins Lager“ fragt die App, ob du die Rolle gleich wiegst; die Waage wartet dann auf diese Rolle')}
    </div>
    <p class="muted small" id="sc-level2-hint" hidden>${esc(SCALE_LEVEL2_HINT)}</p>
    <details class="small" data-css="margin-top:8px"><summary>So spricht die Waage mit der App</summary>
      <p class="muted">POST an <code>${esc(location.origin)}/api/scale</code>, Kopfzeile <code>X-Scale-Key</code>, Inhalt z. B. <code>{"grams": 1234.5, "uid": "04A1B2C3D4E5F6`
        + `", "url": "http://…/R/7"}</code>. Antwort: <code>line1</code>/<code>line2</code> für das Display, <code>color</code> der Rolle.</p></details>
    <div class="section-title"><span>Letzte Messungen</span><button type="button" class="linkbtn" id="sc-reload" aria-label="Messungen neu laden">↻</button></div>
    <div class="card" id="sc-log" data-css="margin:0"><div class="empty">Lädt …</div></div>`);
}
/**
 * Button “Adopt”, checkmark or nothing – depending on the state of the measurement.
 * @param {ScaleLogEntry} r
 * @returns {string} HTML
 */
function scaleLogActionHtml(r) {
  if (r.spool_id && !r.booked) return `<button type="button" class="btn sm" data-scbook="${r.id}">Übernehmen</button>`;
  return r.booked ? '<span class="good-txt small">✓</span>' : '';
}
/**
 * One measurement with weight, spool or note, time and chip.
 * @param {ScaleLogEntry} r
 * @returns {string} HTML
 */
function scaleLogItemHtml(r) {
  const what = r.spool_id ? esc([r.manufacturer, r.material, r.color].filter(Boolean).join(' ')) : `<span class="muted">${esc(r.note || '')}</span>`;
  const why = r.spool_id && !r.booked && r.note ? `<div class="line2 warn-txt">Nicht gebucht: ${esc(r.note)}</div>` : '';
  return `<div class="item">${r.spool_id ? spoolDot(r, 'sm') : ''}<span class="grow"><b>${fmtNum(r.grams, 0)} g</b> ${what}
        <div class="line2">${fmtDateTime(r.ts, { withoutYear: true })}${r.uid ? ` · Chip ${esc(r.uid)}` : ''}</div>${why}</span>
        ${scaleLogActionHtml(r)}</div>`;
}
/** Load and show the latest measurements; “Adopt” books the remainder and reloads @param {HTMLElement} box @returns {Promise<void>} */
async function scaleLoadLog(box) {
  try {
    const list = await api('GET', 'scale/log');
    box.innerHTML = settingsListShortHtml('scale', list, scaleLogItemHtml) || '<div class="empty">Noch keine Messung</div>';
      // only the newest ones, the rest on the “Show all” page
    $$('[data-scbook]', box).forEach((b) => b.addEventListener('click', lockedClick(async () => {
      try {
        if (!remainingHeavierOk(list.find((x) => String(x.id) === b.dataset.scbook)?.more)) return;
        const r = await api('POST', `scale/${b.dataset.scbook}/book`);
        toast('Rest übernommen');
        if (r.spool_id) await remainingOfferEmpty(r.spool_id, r.net);
        scaleLoadLog(box);
      } catch (e) { fail(e); }
    })));
  } catch (e) { box.innerHTML = `<div class="empty">${esc(e.message)}</div>`; }
}
/**
 * Shows key and switches of the scale (instant adoption, level 2, stock weighing) as the server reports them.
 * @param {{ key: string, reader_key?: string|null, auto: boolean, level2?: boolean, stock?: boolean, rest?: boolean }} config Response of scale/config
 * @returns {void}
 */
function scaleShowConfig(config) {
  if (!$('#sc-key')) return; // the page was left while the answer was on its way
  $('#sc-key').textContent = config.key;
  inputEl('#sc-reader').checked = !!config.reader_key;
  $('#sc-reader-row').hidden = !config.reader_key;
  $('#sc-reader-key').textContent = config.reader_key || '';
  inputEl('#sc-auto').checked = config.auto;
  inputEl('#sc-level2').checked = !!config.level2;
  inputEl('#sc-stock').checked = !!config.stock;
  inputEl('#sc-rest').checked = config.rest !== false;
  inputEl('#sc-stock').disabled = !config.level2; // stock weighing only exists with level 2
  $('#sc-level2-hint').hidden = !config.level2;
}
/** Attaches the “Scale level 2” and “stock weighing” switches: save the change, redraw. @returns {void} */
function scaleWireLevel2() {
  for (const [id, name] of [['#sc-level2', 'level2'], ['#sc-stock', 'stock'], ['#sc-rest', 'rest'], ['#sc-reader', 'reader']]) {
    $(id).addEventListener('change', async (ev) => {
      try {
        scaleShowConfig(await api('PUT', 'scale/config', { [name]: /** @type {HTMLInputElement} */ (ev.target).checked }));
        toast('Gespeichert');
      } catch (e) { fail(e); }
    });
  }
}
/** Loads key and instant adoption of the scale and attaches “New” and the switch. @returns {void} */
function scaleWireConfig() {
  const show = scaleShowConfig;
  const key = $('#sc-key');
  whenShown(key, api('GET', 'scale/config')).then(show).catch((e) => {
    key.textContent = 'nicht geladen';
    for (const id of ['#sc-auto', '#sc-level2', '#sc-stock', '#sc-rest', '#sc-reader']) inputEl(id).disabled = true;
    buttonEl('#sc-renew').disabled = true;
    fail(e);
  });
  scaleWireLevel2();
  $('#sc-reader-new').addEventListener('click', lockedClick(async () => {
    if (!confirm('Neuen Schlüssel für den Chip-Leser erzeugen? Der Leser braucht dann den neuen.')) return;
    try { show(await api('PUT', 'scale/config', { renew_reader: true })); } catch (e) { fail(e); }
  }));
  $('#sc-renew').addEventListener('click', lockedClick(async () => {
    if (!confirm('Neuen Schlüssel erzeugen? Die Waage braucht dann den neuen.')) return;
    try { show(await api('PUT', 'scale/config', { renew: true })); } catch (e) { fail(e); }
  }));
  $('#sc-auto').addEventListener('change', async (ev) => {
    try {
      show(await api('PUT', 'scale/config', { auto: /** @type {HTMLInputElement} */ (ev.target).checked }));
      toast('Gespeichert');
    } catch (e) { fail(e); }
  });
}
/** Attaches the scale page (settings and measurements). @returns {void} */
function scaleWireSettings() {
  const box = $('#sc-log');
  if (!box) return;
  scaleWireConfig();
  scaleLoadLog(box);
  $('#sc-reload').addEventListener('click', () => scaleLoadLog(box));
}
