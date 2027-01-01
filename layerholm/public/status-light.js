// Prefix: slight
/* Layerholm – status light (WLED): card under Settings › Printers. Save the address of the lamp and send a test colour.
   The function is off by default (Settings › Functions). */

/**
 * HTML of the card.
 * @param {{ host: string, shown: string, error: string, ports: number[] }} cfg
 * @returns {string}
 */
function slightHtml(cfg) {
  const shown = { error: 'rot (Fehler)', printing: 'blau (druckt)', done: 'grün (fertig)', off: 'aus', test: 'weiß (Test)' }[cfg.shown] || 'noch nichts gesendet';
  return `<form class="card card-pad" id="slight-form" data-css="margin-bottom:12px">
    <h3>${iconHtml('bulb')} Statuslicht (WLED)</h3>
    <p class="muted small">⚠ Die App sendet Farben an eine Lampe in deinem Heimnetz: rot bei Fehler oder Pause, blau beim Druck, grün wenn ein Druck fertig ist.
      Sie spricht nur Adressen im Heimnetz an. Jeder Wechsel steht im Protokoll. ${TERMS_UNCHECKED}</p>
    <label class="field">Adresse der Lampe <small class="muted">z. B. 192.168.1.50 (Port ${cfg.ports.join(' oder ')})</small>
      <input type="text" name="host" value="${esc(cfg.host)}" maxlength="100" autocomplete="off"></label>
    <p class="muted small" id="slight-state">Zuletzt gezeigt: ${shown}${cfg.error ? `. Fehler: ${esc(cfg.error)}` : ''}</p>
    <div class="btn-row"><button type="submit" class="btn primary">Speichern</button><button type="button" class="btn" id="slight-test">Lampe testen</button></div>
  </form>`;
}

/** Load the card and wire it (only with the function on). @returns {Promise<void>} */
async function slightWire() {
  const slot = $('#slight-card');
  if (!slot) return;
  const cfg = await whenShown(slot, api('GET', 'statuslight/config'));
  slot.innerHTML = slightHtml(cfg);
  $('#slight-form').addEventListener('submit', lockedSubmit(slightSave));
  buttonEl('#slight-test').addEventListener('click', (e) => tresRun(/** @type {HTMLButtonElement} */ (e.currentTarget), slightTest));
}

/**
 * Save address.
 * @param {Event} ev
 * @returns {Promise<void>}
 */
async function slightSave(ev) {
  ev.preventDefault();
  const input = /** @type {HTMLInputElement} */ ($('#slight-form [name=host]')), host = input.value.trim();
  try {
    /** The value as the server holds it now. */
    const load = async () => (await api('GET', 'statuslight/config')).host || '';
    if (!await formChangesOne('Adresse der Lampe', { typed: host, seen: input.defaultValue, load })) return;
    await api('PUT', 'statuslight/config', { host });
    input.defaultValue = host;
    toast(host ? 'Adresse der Lampe gespeichert' : 'Adresse der Lampe entfernt');
  } catch (e) { toast(e.message); }
}

/** Send test color. @returns {Promise<string>} the result */
async function slightTest() {
  await api('POST', 'statuslight/test', {});
  return 'Die Lampe leuchtet kurz weiß';
}
