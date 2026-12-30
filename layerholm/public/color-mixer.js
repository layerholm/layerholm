// Prefix: cmix
/* Layerholm – colour mixer: pick a wanted colour, the app suggests mixes from your spools.
   The result is an approximation and the dialog says so. Nothing is booked. */

/** Color dot. @param {string} hex @returns {string} */
function cmixDot(hex) {
  return `<span data-css="background:${esc(hex)};display:inline-block;width:14px;height:14px;border-radius:50%;vertical-align:middle;border:1px solid var(--dot-ring)"></span>`;
}

/**
 * HTML of one mix.
 * @param {{ color: string, quality: string, distance: number, parts: { name: string, hex: string, share: number, grams: number }[] }} r
 * @returns {string}
 */
function cmixResultHtml(r) {
  const parts = r.parts.map((p) => `<li>${cmixDot(p.hex)}
    ${p.share} % (${p.grams} g) ${esc(p.name)}</li>`).join('');
  return `<div class="card" data-css="margin-bottom:8px"><div data-css="display:flex;gap:10px;align-items:center">
    <span data-css="background:${esc(r.color)};width:36px;height:36px;border-radius:8px;flex:none;border:1px solid var(--line)"></span>
    <strong>${esc(r.quality)}</strong></div><ul data-css="margin:6px 0 0;padding-left:18px">${parts}</ul></div>`;
}

/**
 * Server answer as HTML.
 * @param {{ note: string, results: any[] }} data
 * @returns {string}
 */
function cmixBodyHtml(data) {
  if (!data.results.length) return '<p class="muted">Mit deinen Rollen und dieser Menge klappt keine Mischung. Probiere weniger Gramm.</p>';
  return `${data.results.map(cmixResultHtml).join('')}<p class="muted small">${esc(data.note)}</p>`;
}

/** Read the input and fetch suggestions. @returns {Promise<void>} */
async function cmixRun() {
  const color = /** @type {HTMLInputElement} */ ($('#cmix-color')).value.replace('#', '');
  const grams = parseNum(inputValue('#cmix-grams'));
  const out = $('#cmix-out');
  try {
    out.innerHTML = cmixBodyHtml(await api('GET', `mixer/recipe?color=${encodeURIComponent(color)}&grams=${grams}`));
  } catch (e) { out.innerHTML = `<p class="muted">${esc(e.message)}</p>`; }
}

/** Open the colour mixer dialog. @returns {void} */
function cmixOpen() {
  formOpenModal({ title: 'Farbmischer', cancelLabel: 'Schließen', submitLabel: 'Fertig', onSubmit: () => formModal.close(), body: `
    <p class="muted small">Wähle eine Wunschfarbe. Die App sucht in deinen Rollen nach einer Mischung aus bis zu drei Farben.</p>
    <div class="row" data-css="display:flex;gap:10px;align-items:end;flex-wrap:wrap">
      <label class="field">Wunschfarbe<input type="color" id="cmix-color" value="#ff8800"></label>
      <label class="field">Menge in g<input type="text" ${QUANTITY_ATTRS} id="cmix-grams" value="100" autocomplete="off"></label>
      <button type="button" class="btn primary" id="cmix-go">Vorschläge suchen</button>
    </div><div id="cmix-out" data-css="margin-top:12px"></div>` });
  $('#cmix-go').addEventListener('click', cmixRun);
}
