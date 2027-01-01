'use strict';
/* Layerholm – "Build plates" page: stock with usage, editing, templates (Bambu plates and sizes).
   Provides: renderPlates, plateEdit, plateActivePrinterCount, PLATE_TEMPLATES, PLATE_BAMBU_SIZES.
   Depends on: basics.js; at runtime printer.js (PRINTER_PLATE_DEFAULT_COLOR).
   Classic script: all top-level names are global (other scripts use them) – do not rename. */
// Prefix: plate – global names in this file start with plate… or PLATE_… (tools/global-names.mjs checks this)

/* ================= Build plates ================= */
/** Number of printers in operation (decides whether choosing a printer is mandatory). @returns {number} */
const plateActivePrinterCount = () => printersShown(state.printers).length; // printer/list returns only active printers
/** Build plates: stock with usage (prints, hours, failed prints) and editing. @returns {Promise<void>} */
async function renderPlates() {
  routerSetTitle('Druckplatten');
  routerSetTopinfo('');
  const [plates, usage] = await Promise.all([api('GET', 'plates'), api('GET', 'usagestats')]);
  view.innerHTML = `
    <button class="btn primary block" id="pl-add" data-css="margin-bottom:12px">+ Platte anlegen</button>
    <div class="card">${plates.map((p) => plateRowHtml(p, usage.plates[p.id])).join('')}</div>`;
  $('#pl-add').addEventListener('click', () => {
    plateEdit({ purchase_date: today() });
    plateWireTemplate();
  });
  $$('[data-pl]', view).forEach((b) => b.addEventListener('click', () => plateEdit(plates.find((x) => x.id === Number(b.dataset.pl)))));
}
/**
 * List row of a build plate with printer, purchase data and usage.
 * @param {BuildPlate} p
 * @param {BuildPlateUsage|undefined} u undefined = not used yet
 * @returns {string} HTML
 */
function plateRowHtml(p, u) {
  const printers = printersShown(state.printers, p.printer_id);
  const printerName = plateShareRowText(p) || (printers.length > 1 ? (p.printer_id ? (printers.find((x) => x.id === p.printer_id) || {}).name || '' : 'ohne Drucker') : '');
  return `
      <button class="item pick" data-pl="${p.id}">
        <i class="plate-dot" data-css="background:${cssCol(p.color || PRINTER_PLATE_DEFAULT_COLOR)}"></i>
        <span class="grow"><b>${esc(p.name)}</b> ${p.is_default ? '<span class="pill new">im Drucker</span>' : ''} ${p.retired ? '<span class="pill">ausgemustert</span>' : ''}
          <div class="line2">${esc([printerName, p.size, p.type, p.shop, p.purchase_date ? `seit ${fmtDate(p.purchase_date)}` : '', p.notes].filter(Boolean).join(' · '))}</div>
          <div class="line2 small">${u ? usageText(u) : 'noch nicht benutzt'}</div></span>
        <span class="price">${fmtItemPrice(p.price)}</span>
      </button>`;
}
/** Store the plate: a new one as a whole, a saved one with what was changed. @returns {Promise<boolean>} false = stay in the window */
async function plateSend(p, d, form) {
  /** Ticks as true/false. @param {Object<string, any>} x @returns {Object<string, any>} */
  const build = (x) => ({ ...plateShareRead(x), is_default: x.is_default === 'on', retired: x.retired === 'on' });
  if (!p.id) { await api('POST', 'plates', build(d)); return true; }
  const edit = await formChangesCheck(form, { build, seen: p, load: () => api('GET', `plates/${p.id}`) });
  if (edit && Object.keys(edit.body).length) return plateShareAsking((yes) => api('PUT', `plates/${p.id}`, { ...edit.body, ...yes }));
  return !!edit;
}
/** Retiring takes the plate out of its printer: say so and offer to put it back. @param {Partial<BuildPlate>} p as it was @param {Object<string, any>} d form values */
function plateSaved(p, d) {
  if (d.retired !== 'on' || p.retired || !p.is_default || !feat('undo')) { toast('Gespeichert'); return; }
  actionToast(`„${p.name}“ ist ausgemustert und liegt in keinem Drucker mehr.`, 'Rückgängig', async () => {
    await api('PUT', `plates/${p.id}`, { retired: false });
    await plateShareUndo(/** @type {BuildPlate} */ (p), undefined, renderPlates); // puts it back into its printer
  });
}
/**
 * Dialog to create or edit a build plate.
 * @param {Partial<BuildPlate>} p without id = new
 * @returns {void}
 */
function plateEdit(p) {
  const isNew = !p.id;
  formOpenModal({
    title: isNew ? 'Neue Druckplatte' : p.name,
    body: plateFormHtml(p, isNew),
    /**
     * Create or change a build plate.
     * @param {Object<string, any>} d Formularwerte
     * @returns {Promise<false|void>}
     */
    async onSubmit(d, form) {
      if (!(await plateSend(p, d, form))) return false;
      plateSaved(p, d); renderPlates();
    },
    onDelete: isNew ? null : async () => {
      if (!confirm('Platte löschen? Besser „ausgemustert“ anhaken, dann bleibt die Statistik erhalten. Gelöschte Platten liegen 30 Tage im Papierkorb.')) return false;
      await api('DELETE', `plates/${p.id}`);
      toast('Gelöscht');
      renderPlates();
      return true;
    },
  });
  plateShareWire();
}
/**
 * Form fields of the plate dialog, with template selection for new plates.
 * @param {Partial<BuildPlate>} p
 * @param {boolean} isNew new plate (shows the templates)
 * @returns {string} HTML
 */
function plateFormHtml(p, isNew) {
  const multiPrinter = plateActivePrinterCount() > 1;
  return `<div class="form-grid">
        ${isNew ? `<label class="field full">Vorlage <small class="muted">optional, füllt Name, Typ, Shop und Farbe
          aus</small><select id="pl-tpl"><option value="">selbst eintragen</option>
          ${PLATE_TEMPLATES.map((g) => `<optgroup label="${esc(g.maker)}">${g.plates.map((t, i) => `<option value="${esc(g.maker)}|${i}">${esc(t.name)}</option>`).join(
            '')}</optgroup>`).join('')}</select></label>
        <label class="field full" id="pl-size-wrap" hidden>Größe / passt für<select id="pl-size"></select></label>` : ''}
        ${formFieldHtml({ k: 'name', l: 'Name', req: true, full: true }, p.name)}
        ${formFieldHtml({ k: 'type', l: 'Typ', full: true }, p.type)}
        ${formFieldHtml({ k: 'size', l: 'Größe', hint: 'z. B. 257 × 257 mm' }, p.size)}
        ${formFieldHtml({ k: 'price', l: 'Preis (€)', type: 'money' }, p.price)}
        ${formFieldHtml({ k: 'purchase_date', l: 'Gekauft am', type: 'date' }, p.purchase_date)}
        ${formFieldHtml({ k: 'shop', l: 'Shop', list: 'shop' }, p.shop)}
        ${formFieldHtml({ k: 'printer_id', l: 'Gehört zu Drucker', type: 'printer', req: multiPrinter,
          hint: multiPrinter ? 'Pflicht bei mehreren Druckern' : 'für Kosten je Drucker' }, p.printer_id)}
        ${plateShareFormHtml(p)}
        <div class="field">Farbe <small class="muted">(Drucker-Ansicht)</small>${formInputHtml({ k: 'color', type: 'colorhex' }, p.color)}</div>
        ${formFieldHtml({ k: 'is_default', l: 'liegt gerade im Drucker (wird beim Druck erfassen vorbelegt; je Drucker eine)', type: 'checkbox', full: true }, p.is_default)}
        ${formFieldHtml({ k: 'retired', l: 'ausgemustert', type: 'checkbox', full: true }, p.retired)}
        ${formFieldHtml({ k: 'notes', l: 'Notiz', type: 'textarea', full: true }, p.notes)}
      </div>`;
}

// Templates for new build plates (facts only: name, surface, sizes per manufacturer/shop, as of 11/2026).
// sizes: [dimension, fits for]; color = color of the plate in the printer drawing (approximate).
// Sizes per the Bambu Lab wiki page on build plates (as of 25.11.2026). The 256 plates come in two generations:
// the 2nd has a new QR code, which only P2S/X2D read for plate detection. P3C and H3C have their own variants
// (other plates fit, but detection must then partly be turned off by hand).
const PLATE_BAMBU_SIZES = [
  ['256 × 256 mm', 'A1 / P1 / X1 (1. Generation)'], ['256 × 256 mm', 'P2S / X2D (2. Generation, mit Plattenerkennung)'],
  ['256 × 256 mm', 'P3C (eigene Ausführung)'], ['180 × 180 mm', 'A1 mini'], ['350 × 320 mm', 'H2D / H2S'],
  ['330 × 320 mm', 'H2C / A2L'], ['330 × 320 mm', 'H3C (eigene Ausführung, H2C-Platten nicht empfohlen)'],
];
const PLATE_TEMPLATES = [
  { maker: 'Bambu Lab', shop: 'Bambu Store', plates: [
    { name: 'Bambu Textured PEI Plate', type: 'PEI, strukturiert (doppelseitig; PC/PA/ABS/ASA ggf. mit Klebestift)', color: '#b8923a', sizes: PLATE_BAMBU_SIZES },
    { name: 'Bambu Smooth PEI Plate', type: 'PEI, glatt (doppelseitig)', color: '#c9b46b', sizes: PLATE_BAMBU_SIZES },
    { name: 'Bambu Dual-Texture PEI Plate', type: 'PEI, eine Seite strukturiert, eine glatt', color: '#b89a52', sizes: PLATE_BAMBU_SIZES },
    { name: 'Bambu Cool Plate SuperTack', type: 'Cool Plate, Haftbeschichtung (PLA ohne Kleber)', color: '#2b2e33', sizes: PLATE_BAMBU_SIZES },
    { name: 'Bambu Engineering Plate', type: 'Engineering Plate (ABS, PA, PC)', color: '#46494f', sizes: PLATE_BAMBU_SIZES },
    { name: 'Bambu Cool Plate (ältere Platte)', type: 'Cool Plate (PLA, mit Kleber)', color: '#3a3d42', sizes: PLATE_BAMBU_SIZES },
    { name: 'Bambu High Temperature Plate (ältere Platte)', type: 'High Temperature Plate', color: '#6b6e73', sizes: PLATE_BAMBU_SIZES },
  ] },
  { maker: 'BIQU', shop: 'BIQU / Princore', plates: [
    { name: 'BIQU Panda CryoGrip Pro Glacier', type: 'Kaltbett-Beschichtung, fein strukturiert (doppelseitig)', color: '#9ec9e8',
      sizes: [['184 × 184 mm', 'A1 mini'], ['258 × 258 mm', 'X1 / P1 / A1'], ['335 × 326 mm', 'H2C / A2L'], ['355 × 326 mm', 'H2D / H2S']] },
    { name: 'BIQU Panda CryoGrip Pro Frostbite', type: 'Kaltbett-Beschichtung (doppelseitig)', color: '#5d8fb3',
      sizes: [['184 × 184 mm', 'A1 mini'], ['258 × 258 mm', 'X1 / P1 / A1'], ['335 × 326 mm', 'H2C / A2L'], ['355 × 326 mm', 'H2D / H2S']] },
  ] },
  { maker: 'Princore', shop: 'Princore', plates: [
    { name: 'Prinplate Extreme 1 mm', type: 'Federstahl mit Transferklebefolie (Nylon/PA-CF, technische Filamente)', color: '#26282b',
      sizes: [['258 × 258 mm', 'Bambu X1 / X2D / P-Serie / A1'], ['184 × 184 mm', 'Bambu A1 mini'], ['355 × 326 mm', 'Bambu H2D / H2S'], ['335 × 326 mm', 'Bambu H2C / A2L / H3C'],
        ['237 × 254 mm', 'Prusa MK3 / MK4 / Core One'], ['305 × 321 mm', 'Prusa Core One L'], ['365 × 365 mm', 'Prusa XL'], ['235 × 235 mm',
          'Creality Ender 3 / 5 / K1, Sovol SV06, Neptune 2'],
        ['315 × 310 mm', 'Creality K1 Max'], ['370 × 370 mm', 'Creality K2 Plus'], ['310 × 310 mm', 'QIDI Plus 4, Sapphire Plus, Artillery Sidewinder'], ['280 × 280 mm',
          'QIDI Q2, Ender 7'],
        ['305 × 305 mm', 'Voron 2.4 (300)'], ['355 × 355 mm', 'Voron 2.4 (350)'], ['120 × 120 mm', 'Voron 0'], ['258 × 256 mm', 'Anycubic Kobra 3'], ['230 × 230 mm',
          'Anycubic Kobra 2, Artillery Genius'],
        ['293 × 276 mm', 'Snapmaker U1'], ['266 × 293 mm', 'Flashforge Creator 5 Pro']] },
    { name: 'Juupine Geco PLA-Druckplatte', type: 'PLA-Haftbeschichtung', color: '#3b3f45', sizes: [['258 × 258 mm', 'Bambu X1 / P1 / A1'], ['355 × 326 mm', 'Bambu H2D / H2S']] },
  ] },
];
/** Template chosen → offer size list, fill fields (only empty fields or those that came from the template) @returns {void} */
function plateWireTemplate() {
  const sel = selectionField('#pl-tpl'); if (!sel) return;
  const sizeSel = selectionField('#pl-size'), wrap = $('#pl-size-wrap');
  /** Set a field in the form and trigger "change". */
  const setF = (n, v) => { const el = inputEl(`#modal [name="${n}"]`); if (el && v != null) { el.value = v; el.dispatchEvent(new Event('input', {
    bubbles: true })); } };
  let tpl = null, grp = null;
  /** Fill the form from the chosen template. */
  const fill = () => {
    if (!tpl) return;
    const [size, fits] = tpl.sizes[Number(sizeSel.value) || 0] || [];
    setF('name', tpl.name);
    setF('type', tpl.type); setF('shop', grp.shop); setF('color', tpl.color);
    setF('size', size || '');
    setF('notes', fits ? `passt für ${fits}` : '');
  };
  sel.addEventListener('change', () => {
    const [maker, i] = sel.value.split('|');
    grp = PLATE_TEMPLATES.find((g) => g.maker === maker) || null; tpl = grp ? grp.plates[Number(i)] : null;
    wrap.hidden = !tpl;
    sizeSel.innerHTML = tpl ? tpl.sizes.map(([s, f], k) => `<option value="${k}">${esc(s)} · ${esc(f)}</option>`).join('') : '';
    fill();
  });
  sizeSel.addEventListener('change', fill);
}
