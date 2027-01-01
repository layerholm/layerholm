'use strict';
/* Layerholm – "color palette" page: all colors per material/manufacturer, edit hex values, export as CSV/PNG.
   Provides: renderColors, colorUi, color… sub-functions.
   Depends on: basics.js, feature-switches.js (at runtime).
   Classic script: all top-level names are global (other scripts use them) – do not rename. */
// Prefix: color – global names in this file are called color… or COLOR_… (tools/global-names.mjs checks this)

/* ================= Color palette ================= */
const colorUi = { onlyMissing: false, q: '', col: '' };
/** this many most similar colors the color search shows (as in stock: STOCK_TOOL_COLOR_HITS) */
const COLOR_HIT = 15;
/**
 * one color = manufacturer + material + color name
 * @typedef {object} PaletteColor
 * @property {string} material
 * @property {string} manufacturer
 * @property {string} color
 * @property {string} hex
 * @property {string} [more] further colors
 * @property {number} count spools of this color
 * @property {number} sid one spool (for color swatch)
 * @property {string} key
 */
/** Color palette: all colors in stock per material, maintain hex values, export, print color swatches. @returns {Promise<void>} */
async function renderColors() {
  routerSetTitle('Sorten & Farben'); // as the menu calls the page; the tabs below name its parts
  const everything = await api('GET', 'spools');
  const colors = colorCollectColors(everything.filter((s) => s.status !== 'empty'));
  const missing = colors.filter((c) => !c.hex).length;
  routerSetTopinfo(counted(colors.length, 'Farbe', 'Farben'));
  view.innerHTML = colorPageHtml(colors.length, missing);
  /** Redraw color list and selection bar. */
  const redraw = () => {
    colorDraw(colors, everything);
    colorPickBar(colors, everything);
  };
  $('#f-swatch')?.addEventListener('click', () => {
    colorUi.pick = colorUi.pick ? null : new Set();
    redraw();
  });
  $$('[data-fm]', view).forEach((b) => b.addEventListener('click', () => {
    colorUi.onlyMissing = b.dataset.fm === '1';
    $$('[data-fm]', view).forEach((x) => x.classList.toggle('on', x === b));
    colorDraw(colors, everything);
  }));
  colorWireExports(colors);
  colorWireSearch(colors, everything);
  redraw();
}
/**
 * Skeleton of the color palette: filters, exports, place for selection and list.
 * @param {number} colorCount
 * @param {number} missing  colors without hex value
 * @returns {string} HTML
 */
function colorPageHtml(colorCount, missing) {
  return `
    <div class="chips" id="f-chips">
      <button class="chip on" data-fm="0">Alle<small>${colorCount}</small></button>
      <button class="chip" data-fm="1">Ohne Farbcode<small>${missing}</small></button>
      <span id="fp-color"></span>
    </div>
    <input class="search" type="search" id="fp-q" placeholder="Farbe, Hersteller, Material, #Code" value="${esc(colorUi.q)}" autocomplete="off"
      aria-label="Farbpalette durchsuchen (Farbname, Hersteller, Material oder Farbcode)" data-css="margin:6px 0">
    <div class="muted small" id="fp-match"></div>
    <div class="btn-row" data-css="margin:6px 0 4px">
      <button class="btn sm" id="x-png">${iconHtml('download')} Bild (PNG)</button>
      <button class="btn sm" id="x-csv">${iconHtml('download')} CSV</button>
      <button class="btn sm" id="x-json">${iconHtml('download')} JSON</button>
      ${feat('labels') ? '<button class="btn sm" id="f-swatch">' + iconHtml('colors') + ' Farbmuster drucken</button>' : ''}
    </div>
    <div id="fp-colhits"></div>
    <div id="f-pick"></div>
    <div id="f-body"></div>`;
}
const COLOR_KEY_SEP = '\u0001'; // separator in the key (does not occur in names)
/**
 * Collect colors from the spools: per material manufacturer and color with the matching spools.
 * @param {Spool[]} spools spools without used-up ones
 * @returns {PaletteColor[]} sorted by material and color name
 */
function colorCollectColors(spools) {
  const byMat = new Map();
  for (const s of spools) {
    if (!byMat.has(s.material)) byMat.set(s.material, new Map());
    const k = `${s.manufacturer}${COLOR_KEY_SEP}${s.color || ''}`;
    const m = byMat.get(s.material);
    if (!m.has(k)) m.set(k, []);
    m.get(k).push(s);
  }
  const colors = [];
  for (const [mat, groups] of [...byMat.entries()].sort((a, b) => sortAZ(a[0], b[0]))) {
    for (const g of [...groups.values()].sort((a, b) => sortAZ(a[0].color, b[0].color))) {
      const s = g.find((x) => normHex(x.color_hex)) || g[0];
      colors.push({ material: mat, manufacturer: s.manufacturer, color: s.color || '', hex: normHex(s.color_hex), more: g.find((x) => x.more_colors)?.more_colors,
        count: g.length,
        sid: s.id,
        key: `${s.manufacturer}${COLOR_KEY_SEP}${mat}${COLOR_KEY_SEP}${s.color || ''}` });
    }
  }
  return colors;
}
const COLOR_HEX_WITH_ALPHA_LENGTH = 9; // #RRGGBBAA = transparent
/**
 * Color field of the palette (in swatch mode with selection marker).
 * @param {PaletteColor} c
 * @returns {string} HTML
 */
function colorSwatchHtml(c) {
  const guessed = !c.hex && !!spoolHex({ color: c.color }); // the dot shows the color the name says: no question mark then
  const note = guessed ? 'Code fehlt, nach Name' : 'Farbcode fehlt';
  return `
          <button class="swatch${c.hex ? '' : ' nohex'}${colorUi.pick && colorUi.pick.has(c.key) ? ' picked' : ''}" data-k="${esc(c.key)}" data-m="${esc(
            c.manufacturer)}" data-mat="${esc(c.material)}" data-c="${esc(c.color)}" title="${esc([c.manufacturer, c.material, c.color].join(' '))}">
            <span class="sw${c.hex.length === COLOR_HEX_WITH_ALPHA_LENGTH ? ' clear' : ''}" data-css="--c:${cssCol(c.hex || colorCss(c.color))}${
            c.more ? `;background:${colorFill(c.hex || colorCss(c.color), c.more)}` : ''}">${c.hex || guessed ? '' : '?'}</span>
            <span class="sw-l">${esc(c.color || 'ohne Farbe')}</span>
            <span class="sw-m muted">${esc(c.manufacturer)}</span>
            <span class="sw-h ${c.hex ? 'muted' : 'warn-txt'}">${c.hex ? esc(c.hex.toUpperCase()) : note}</span></button>`;
}
/**
 * Draws the palette per material (filter "without hex") and wires up the color fields.
 * @param {PaletteColor[]} colors
 * @param {Spool[]} everything all spools, including used-up ones
 * @returns {void}
 */
function colorDraw(colors, everything) {
  const shown = colorShown(colors);
  colorHitText(colors.length, shown.length);
  const mats = [...new Set(shown.map((c) => c.material))];
  $('#f-body').innerHTML = mats.map((mat) => {
    const items = shown.filter((c) => c.material === mat);
    return `<div class="section-title"><span>${esc(mat)}</span><span>${items.length} ${items.length === 1 ? 'Farbe' : 'Farben'}</span></div>
        <div class="palette">${items.map(colorSwatchHtml).join('')}</div>`;
  }).join('') || illustrationsEmptyHtml(!colors.length ? 'Keine Rollen im Lager.'
    : colorUi.q.trim() ? 'Keine Farbe passt zur Suche.' : 'Alle Farben haben einen Hex-Wert.');
  $$('.swatch', view).forEach((b) => b.addEventListener('click', () => {
    // swatch mode: tap = select
    if (colorUi.pick) {
      const k = b.dataset.k;
      if (colorUi.pick.has(k)) colorUi.pick.delete(k); else colorUi.pick.add(k);
      b.classList.toggle('picked', colorUi.pick.has(k)); colorPickBar(colors, everything);
      return;
    }
    colorEditColor(colors.find((c) => c.manufacturer === b.dataset.m && c.material === b.dataset.mat && c.color === b.dataset.c), everything);
  }));
}
/**
 * Color swatch tiles (3MF): select colors → one file, one tile per color (optionally with NFC recess)
 * @param {PaletteColor[]} colors
 * @param {Spool[]} everything all spools, including used-up ones
 * @returns {void}
 */
function colorPickBar(colors, everything) {
  const box = $('#f-pick'); if (!box) return;
  if (!colorUi.pick) { box.innerHTML = ''; return; }
  box.innerHTML = `<div class="card card-pad" data-css="margin:8px 0;display:flex;gap:8px;flex-wrap:wrap;align-items:center">
      <span class="grow small"><b>Farbmuster:</b> Farben antippen (${colorUi.pick.size} gewählt). Je Farbe ein Plättchen 50 × 26 mm mit vier Stufen 0,4–1,6 mm.</span>
      <label class="check small"><input type="checkbox" id="f-nfc"${colorUi.nfc ? ' checked' : ''}> mit NFC-Mulde</label>
      <button type="button" class="btn sm" id="f-pall">Alle</button>
      <button type="button" class="btn sm primary" id="f-p3mf"${colorUi.pick.size ? '' : ' disabled'}>3MF erzeugen</button>
      <button type="button" class="btn sm" id="f-pend">Fertig</button></div>`;
  const redraw = () => { colorDraw(colors, everything); colorPickBar(colors, everything); };
  $('#f-nfc').addEventListener('change', (e) => { colorUi.nfc = /** @type {HTMLInputElement} */ (e.target).checked; });
  $('#f-pall').addEventListener('click', () => {
    colorExportList(colors).forEach((c) => colorUi.pick.add(c.key)); // "all" = color hits or all displayed ones
    redraw();
  });
  $('#f-pend').addEventListener('click', () => {
    colorUi.pick = null;
    redraw();
  });
  $('#f-p3mf').addEventListener('click', () => {
    const ids = colors.filter((c) => colorUi.pick.has(c.key)).map((c) => c.sid);
    location.href = `/api/labels/sample.3mf?ids=${encodeURIComponent(ids.join(','))}${colorUi.nfc ? '&nfc=1' : ''}`;
    if (colorUi.nfc) toast('Auf jedem Plättchen steht die Sorten-Nummer (T…). Chip beschreiben: Sortenseite › Chip beschreiben');
  });
}
/**
 * Edit a color: set the hex value for all spools of this color, rename the color.
 * @param {PaletteColor} c
 * @param {Spool[]} everything all spools, including used-up ones
 * @returns {void}
 */
function colorEditColor(c, everything) {
  formOpenModal({
    title: `${c.manufacturer} ${c.material} · ${c.color || 'ohne Farbe'}`,
    body: `<div class="form-grid">
        <label class="field full">Farbname<input type="text" name="new_color" value="${esc(c.color)}" autocomplete="off"></label>
        <div class="field full">Farbe wählen oder Hex eintippen
          <span class="hexrow"><input type="color" data-hexpick value="${pickerValue(c.hex, c.color)}" aria-label="Farbe wählen" data-css="height:44px">
          <input type="text" name="hex" data-hextext aria-label="Farbcode" value="${esc(c.hex)}" placeholder="#RRGGBB" maxlength="9" autocomplete="off" autocapitalize="off"
        spellcheck="false"></span>
          <label class="check small" data-css="margin-top:6px"><input type="checkbox" data-hexclear${isClearHex(c.hex) ? ' checked' : ''}> klar / durchsichtig</label></div>
        <p class="full muted small" data-css="margin:0">Gilt für alle Rollen dieser Farbe (auch verbrauchte).</p>
        <a class="full small" href="#stock" id="c-show">Rollen im Lager zeigen ›</a>
      </div>`,
    onSubmit: (d) => colorSaveColor(c, d, everything),
  });
  $('#c-show').addEventListener('click', () => {
    Object.assign(stockUi, { q: c.color, mats: [c.material], states: [], locs: [], only: '' });
    store.set('stockUi', stockUi); formModal.close();
  });
}
/**
 * Saves the hex value and, if given, the new color name for all spools of this color.
 * @param {PaletteColor} c
 * @param {Object<string, string>} d form values (hex, new_color)
 * @param {Spool[]} everything all spools, including used-up ones
 * @returns {Promise<false|void>} false = renaming cancelled, dialog stays open
 */
async function colorSaveColor(c, d, everything) {
  const typed = String(d.hex || '').trim();
  if (typed && !HEX_RE.test(typed)) throw new Error('Hex-Wert nicht erkannt (z. B. #1E90FF, durchsichtig #FFFFFF66)');
  const hex = typed ? normHex(typed) : '';
  const same = everything.filter((s) => s.manufacturer === c.manufacturer && s.material === c.material && (s.color || '') === c.color);
  const newColor = String(d.new_color || '').trim();
  const rename = newColor && newColor !== c.color;
  if (rename && !confirm(`„${c.color || 'ohne Farbe'}“ überall in „${newColor}“ umbenennen? (${same.length} ${same.length === 1
    ? 'Rolle' : 'Rollen'}, auch verbrauchte, dazu gemerkte Codes und Einkaufszettel)`)) return false;
  for (const s of same) await api('PUT', `spools/${s.id}`, { color_hex: hex });
  if (rename) {
    await api('POST', 'sorts/rename', { manufacturer: c.manufacturer, material: c.material, color: c.color, new_color: newColor });
    await loadSuggest();
    toast(`Umbenannt in „${newColor}“`);
  } else toast('Gespeichert');
  renderColors();
}
/**
 * Rows for the CSV/JSON export of the palette.
 * @param {PaletteColor[]} colors
 * @returns {{ manufacturer: string, material: string, color: string, hex: string }[]}
 */
const colorExportRows = (colors) => colors.map((c) => ({ manufacturer: c.manufacturer, material: c.material, color: c.color, hex: c.hex ? c.hex.toUpperCase() : '' }));
// BOM at the front so Excel reads the CSV as UTF-8 (umlauts)
const COLOR_CSV_BOM = String.fromCharCode(0xfeff);
/** Wires up the export buttons PNG, CSV and JSON. @param {PaletteColor[]} colors @returns {void} */
function colorWireExports(colors) {
  const download = saveBlob; // basics.js
  /** File name: with a search, add a "selection" suffix so it is not confused with the whole palette */
  const name = (extension) => paletteFileName(colorFiltered(), today(), extension);
  $('#x-csv').addEventListener('click', () => {
    const quote = (v) => `"${String(v).replace(/"/g, '""')}"`;
    const rows = colorExportRows(colorExportList(colors)).map((r) => [r.manufacturer, r.material, r.color, r.hex].map(quote).join(';'));
    download(name('csv'), new Blob([COLOR_CSV_BOM + ['Hersteller;Sorte;Farbe;Hex', ...rows].join('\r\n')], { type: 'text/csv;charset=utf-8' }));
  });
  $('#x-json').addEventListener('click', () => download(name('json'), new Blob([JSON.stringify(colorExportRows(colorExportList(colors)), null, 2)], { type: 'application/json' })));
  $('#x-png').addEventListener('click', () => colorExportPng(colorExportList(colors), download, colorSelectionText(), name('png')));
}
// Image of the palette: columns, tile size, margin, header per material, title height (pixels)
const COLOR_PNG_COLS = 4, COLOR_PNG_CELL_W = 270, COLOR_PNG_CELL_H = 108, COLOR_PNG_PAD = 24, COLOR_PNG_MAT_HEAD = 44, COLOR_PNG_TITLE_H = 70;
/**
 * Draws the palette on a canvas and downloads it as PNG.
 * @param {PaletteColor[]} colors
 * @param {function(string, Blob): void} download Download (saveBlob)
 * @param {string} [selection] description of the search (empty = whole palette)
 * @param {string} [fileName]
 * @returns {void}
 */
function colorExportPng(colors, download, selection = '', fileName = `farbpalette-${today()}.png`) {
  const mats = [...new Set(colors.map((c) => c.material))];
  const width = COLOR_PNG_PAD * 2 + COLOR_PNG_COLS * COLOR_PNG_CELL_W;
  let height = COLOR_PNG_TITLE_H + COLOR_PNG_PAD;
  for (const m of mats) height += COLOR_PNG_MAT_HEAD + Math.ceil(colors.filter((c) => c.material === m).length / COLOR_PNG_COLS) * COLOR_PNG_CELL_H;
  const cv = document.createElement('canvas'); cv.width = width; cv.height = height + COLOR_PNG_PAD;
  const g = cv.getContext('2d');
  g.fillStyle = '#ffffff'; g.fillRect(0, 0, cv.width, cv.height);
  g.fillStyle = '#111'; g.font = 'bold 30px sans-serif'; g.textBaseline = 'alphabetic';
  g.fillText('Farbpalette', COLOR_PNG_PAD, 44);
  g.fillStyle = '#666';
  g.font = '16px sans-serif';
  g.fillText(`${counted(colors.length, 'Farbe', 'Farben')} · ${fmtDate(today())}${selection ? ` · ${selection}` : ''}`, COLOR_PNG_PAD, 66, width - 2 * COLOR_PNG_PAD);
  let y = COLOR_PNG_TITLE_H + COLOR_PNG_PAD;
  for (const m of mats) {
    g.fillStyle = '#111';
    g.font = 'bold 22px sans-serif';
    g.fillText(m, COLOR_PNG_PAD, y + 26);
    y += COLOR_PNG_MAT_HEAD;
    const items = colors.filter((c) => c.material === m);
    items.forEach((c, i) => colorPngSwatch(g, c, COLOR_PNG_PAD + (i % COLOR_PNG_COLS) * COLOR_PNG_CELL_W, y + Math.floor(i / COLOR_PNG_COLS) * COLOR_PNG_CELL_H));
    y += Math.ceil(items.length / COLOR_PNG_COLS) * COLOR_PNG_CELL_H;
  }
  cv.toBlob((b) => download(fileName, b), 'image/png');
}
/**
 * one tile: color circle (dashed with "?" without hex), color name, manufacturer, hex
 * @param {CanvasRenderingContext2D} g
 * @param {PaletteColor} c
 * @param {number} x left edge (px)
 * @param {number} y top edge (px)
 * @returns {void}
 */
function colorPngSwatch(g, c, x, y) {
  g.fillStyle = c.hex ? c.hex : '#e5e7eb';
  g.beginPath();
  g.arc(x + 40, y + 46, 34, 0, Math.PI * 2);
  g.fill();
  g.lineWidth = 2; g.strokeStyle = '#9ca3af'; if (!c.hex) g.setLineDash([5, 4]); g.stroke(); g.setLineDash([]);
  if (!c.hex) {
    g.fillStyle = '#9ca3af';
    g.font = 'bold 28px sans-serif';
    g.textAlign = 'center';
    g.fillText('?', x + 40, y + 56);
    g.textAlign = 'left';
  }
  const textWidth = COLOR_PNG_CELL_W - 96;
  g.fillStyle = '#111';
  g.font = 'bold 18px sans-serif';
  g.fillText(c.color || 'ohne Farbe', x + 86, y + 36, textWidth);
  g.fillStyle = '#555';
  g.font = '15px sans-serif';
  g.fillText(c.manufacturer, x + 86, y + 58, textWidth);
  g.fillStyle = c.hex ? '#111' : '#9ca3af';
  g.font = '15px monospace';
  g.fillText(c.hex ? c.hex.toUpperCase() : 'kein Hex', x + 86, y + 80);
}

// ---------- Search: text field filters the palette; color picker as in stock ("most similar colors" box) ----------
/** Is a search active (text or color)? "Without hex" does not count – that is a tab of its own. @returns {boolean} */
const colorFiltered = () => !!(colorUi.q.trim() || colorUi.col);
/**
 * Displayed palette: "without hex" tab and search text (color name, manufacturer, material, code). The color picker does not filter the
 * palette – as in stock it shows the most similar colors in a box of its own (colorHit).
 * @param {PaletteColor[]} colors
 * @returns {PaletteColor[]}
 */
function colorShown(colors) {
  const q = colorUi.q.trim().toLowerCase();
  return colors.filter((c) => (!colorUi.onlyMissing || !c.hex) && (!q || [c.color, c.manufacturer, c.material, c.hex].join(' ').toLowerCase().includes(q)));
}
/**
 * The COLOR_HIT most similar colors (with color code) to the chosen color, best first – empty without a color choice.
 * @param {PaletteColor[]} colors
 * @returns {Array<{ c: PaletteColor, d: number }>}
 */
function colorHit(colors) {
  const target = colorUi.col ? colorRgb(colorUi.col) : null;
  if (!target) return [];
  return colors.filter((c) => colorRgb(spoolHex({ color_hex: c.hex, color: c.color })))
    .map((c) => ({ c, d: colorDistancePerceived(target, colorRgb(spoolHex({ color_hex: c.hex, color: c.color }))) }))
    .sort((a, b) => a.d - b.d).slice(0, COLOR_HIT);
}
/**
 * What image, CSV, JSON and color swatches "all" take: with a color choice the hits in the box, otherwise the displayed palette.
 * @param {PaletteColor[]} colors
 * @returns {PaletteColor[]}
 */
const colorExportList = (colors) => (colorUi.col ? colorHit(colors).map((t) => t.c) : colorShown(colors));
/** Description of the selection for the image (search term plus most similar color, e.g. "red" · #D32F2F). @returns {string} */
function colorSelectionText() {
  return [colorUi.q.trim() && !colorUi.col ? `Suche „${colorUi.q.trim()}“` : '', colorUi.col ? `ähnlichste zu ${colorUi.col.toUpperCase()}` : ''].filter(Boolean).join(' · ');
}
/**
 * Line below the search field (only for text search without a color choice): how many colors are shown – the exports take exactly these.
 * @param {number} all
 * @param {number} shown
 * @returns {void}
 */
function colorHitText(all, shown) {
  const box = $('#fp-match');
  if (box) box.textContent = colorUi.q.trim() && !colorUi.col ? `${shown} von ${all} ${plural(all, 'Farbe', 'Farben')}. Bild, CSV und JSON enthalten nur diese.` : '';
}
/**
 * Connect search field and color button; the palette redraws on every input (fields stay, focus stays).
 * @param {PaletteColor[]} colors
 * @param {Spool[]} everything
 * @returns {void}
 */
function colorWireSearch(colors, everything) {
  $('#fp-q')?.addEventListener('input', (e) => { colorUi.q = /** @type {HTMLInputElement} */ (e.target).value; colorDraw(colors, everything); });
  colorButton(colors, everything);
  colorHitBox(colors, everything);
}
/** Animation frame in which the hit box is redrawn after the color picker (0 = none planned) */
let colorRaf = 0;
/**
 * Color button as in stock (feature "color_search"): dragging shows the hits live, "color ✕" clears.
 * @param {PaletteColor[]} colors
 * @param {Spool[]} everything
 * @returns {void}
 */
function colorButton(colors, everything) {
  const box = $('#fp-color');
  if (!box || !feat('color_search')) return;
  box.innerHTML = colorButtonHtml();
  const picker = /** @type {HTMLInputElement} */ ($('#fp-col', box));
  const fresh = () => { colorButton(colors, everything); colorHitBox(colors, everything); colorDraw(colors, everything); };
  picker.addEventListener('input', () => {
    colorUi.col = picker.value;
    if (!colorRaf) colorRaf = requestAnimationFrame(() => { colorRaf = 0; colorHitBox(colors, everything); });
  });
  picker.addEventListener('change', () => { colorUi.col = picker.value; fresh(); });
  $('#fp-col-off', box)?.addEventListener('click', () => { colorUi.col = ''; fresh(); });
}
/**
 * Button as in stock: "🎨 color" with color picker; when active "🎨 color ✕" (clears) and the color picker beside it.
 * @returns {string} HTML
 */
function colorButtonHtml() {
  const picker = `<input type="color" id="fp-col" value="${esc(colorUi.col || '#d32f2f')}" aria-label="Farbe wählen"
    class="col-pick${colorUi.col ? '' : ' col-idle'}">`;
  if (colorUi.col) return `<span data-css="display:inline-flex;gap:2px;align-items:center"><button type="button" class="btn sm primary" id="fp-col-off"
    title="Farbfilter löschen">${iconHtml('colors')} Farbe ✕</button>${picker}</span>`;
  return `<label class="btn sm" title="Farben nach Farbe suchen (Farbcode)">${iconHtml('colors')} Farbe${picker}</label>`;
}
/**
 * Box "most similar colors to …" above the palette (as in stock); tapping opens the color for editing.
 * @param {PaletteColor[]} colors
 * @param {Spool[]} everything
 * @returns {void}
 */
function colorHitBox(colors, everything) {
  const box = $('#fp-colhits');
  if (!box) return;
  const hit = colorHit(colors);
  if (!colorUi.col) { box.innerHTML = ''; return; }
  box.innerHTML = `<div class="section-title"><span>${iconHtml('colors')} Ähnlichste Farben zu ${dot('', 'sm', colorUi.col)} ${esc(colorUi.col)}</span>
    <button type="button" class="linkbtn" id="fp-col-remove">✕ Farbe aus</button></div>
    <div class="card">${hit.map(colorHitHtml).join('') || '<div class="empty">Keine Farbe mit Farbcode.</div>'}</div>
    <p class="muted small" data-css="margin:4px 0 0">Bild, CSV und JSON enthalten ${plural(hit.length, 'diese 1 Farbe', `diese ${hit.length} Farben`)}.</p>`;
  $$('[data-fpk]', box).forEach((b) => b.addEventListener('click', () => colorEditColor(colors.find((c) => c.key === b.getAttribute('data-fpk')), everything)));
  $('#fp-col-remove', box).addEventListener('click', () => {
    colorUi.col = '';
    colorButton(colors, everything); colorHitBox(colors, everything); colorDraw(colors, everything);
  });
}
/**
 * Hit row as in stock: color, manufacturer · material · code, right "almost identical / similar / distant".
 * @param {{ c: PaletteColor, d: number }} hits
 * @returns {string} HTML
 */
function colorHitHtml({ c, d }) {
  const closeness = d < COLOR_SAME_DISTANCE ? 'fast gleich' : d < COLOR_SIMILAR_DISTANCE ? 'ähnlich' : 'entfernt';
  return `<button class="item pick" data-fpk="${esc(c.key)}">${dot(c.color, '', c.hex, c.more)}<span class="grow"><b>${esc(c.color || 'ohne Farbe')}</b>
      <div class="line2">${esc(c.manufacturer)} · ${esc(c.material)} · ${esc(c.hex.toUpperCase())}</div></span><span class="muted small">${closeness}</span></button>`;
}
