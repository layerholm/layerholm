'use strict';
/* Layerholm – prints without grams and prints marked out of the rates (history, dialog of a print, recording).
   The filter „Ohne Gramm“, its buttons on every row, the window that reads the print file once more (server: lib/printing/print-refetch.js)
   and the select „Art“ (test print, deliberately aborted). Depends on basics.js, forms.js, prints.js. */
// Prefix: printGrams – global names in this file are called printGrams… or PRINT_GRAMS_… (tools/global-names.mjs checks this)

/** Value, name in the select, short name on the pill. */
const PRINT_GRAMS_MARKS = [['', 'Normaler Druck', ''], ['test', 'Testdruck', 'Testdruck'], ['aborted', 'Absichtlich abgebrochen', 'Absichtlich abgebrochen']];
/** Percent of a whole plate. */
const PRINT_GRAMS_WHOLE = 100;
/** Name of a print's mark, empty for a normal print. @param {{ mark?: string|null }} p @returns {string} */
const printGramsMarkName = (p) => PRINT_GRAMS_MARKS.find(([value]) => value === (p.mark || ''))?.[2] || '';
/** Pill of a marked print. @param {{ mark?: string|null }} p @returns {string} HTML */
const printGramsMarkPill = (p) => (printGramsMarkName(p) ? `<span class="pill">${printGramsMarkName(p)}</span>` : '');
/** Select „Art“ of a print. @param {string} attr id or name of the select @param {string|null} [value] @returns {string} HTML */
function printGramsMarkHtml(attr, value) {
  const options = PRINT_GRAMS_MARKS.map(([v, label]) => `<option value="${v}"${(value || '') === v ? ' selected' : ''}>${label}</option>`).join('');
  return `<label class="field">Art<select ${attr}>${options}</select><small class="muted">Testdruck und Abbruch zählen in keiner Quote.</small></label>`;
}

/** The chip above the history, only while prints without grams are there. @param {number} count @returns {string} HTML */
const printGramsChipHtml = (count) => (count ? `<div class="chips wrap" data-css="margin-bottom:8px"><button type="button" class="chip${
  printsUi.f === 'nograms' ? ' on' : ''}" data-df="nograms" data-jump="nograms">Ohne Gramm ${count}</button></div>` : '');
/** Words of the button that reads the print file. @param {string} from where the file is */
const printGramsFileLabel = (from) => (from === 'printer' ? 'Datei vom Drucker holen' : 'Gramm aus der Druckdatei');
/** The button for the file, if there is one to get. @param {PrintRow & { file_from?: string|null }} p @returns {string} HTML */
const printGramsFileButton = (p) => (p.file_from ? `<button type="button" class="btn sm" data-gfile="${p.id}" data-leave>${printGramsFileLabel(p.file_from)}</button>` : '');
/** Buttons under a row of the filtered list. @param {PrintRow} p @returns {string} HTML */
function printGramsRowHtml(p) {
  if (printsUi.f !== 'nograms' || viewerOnly() || p.grams > 0) return '';
  return `<div class="btn-row" data-css="padding:0 12px 10px"><button type="button" class="btn sm primary" data-gadd="${p.id}">Filament nachtragen</button>${
    printGramsFileButton(p)}<button type="button" class="btn sm" data-gok="${p.id}">Braucht keins</button></div>`;
}

/** Say that a print needs no filament, with the way back. @param {number} id @returns {Promise<void>} */
async function printGramsNeedless(id) {
  await api('PUT', `prints/${id}`, { no_grams_ok: true });
  actionToast('Gemerkt: ohne Verbrauch', 'Rückgängig', async () => { await api('PUT', `prints/${id}`, { no_grams_ok: false }); await printsRender(); });
  await printsRender();
}
/** Open the dialog of a print at „Filament nachtragen“. @param {Parameters<typeof printsPrintDetail>} args @returns {Promise<void>} */
async function printGramsAdd(...args) {
  await printsPrintDetail(...args);
  const field = $('#modal [name="add_spool"] + .spool-pick'); // the spool picker stands in for the hidden select
  field?.scrollIntoView({ block: 'center' });
  field?.focus();
}
/** What a button of a filtered row does. @param {HTMLElement} b @param {Parameters<typeof printsPickWirer>} args loaded prints, projects, plates */
function printGramsRowAction(b, [loaded, projects, plates]) {
  if (b.dataset.gadd) return printGramsAdd(loaded.get(Number(b.dataset.gadd)), projects, plates);
  if (b.dataset.gfile) return printGramsLook(loaded.get(Number(b.dataset.gfile)));
  return printGramsNeedless(Number(b.dataset.gok));
}
/** Wire the buttons of the filtered rows, each once. @param {ParentNode} root @param {Parameters<typeof printsPickWirer>} args */
function printGramsWireRows(root, ...args) {
  $$('[data-gadd], [data-gfile], [data-gok]', root).forEach((b) => {
    if (b.dataset.wired) return;
    b.dataset.wired = '1';
    b.addEventListener('click', () => withBusy(/** @type {HTMLButtonElement} */ (b), () => printGramsRowAction(b, args)));
  });
}

/** Box of the dialog of a print without grams. @param {PrintRow & { no_grams_ok?: number, file_from?: string|null }} p @returns {string} HTML */
function printGramsBoxHtml(p) {
  if (p.grams > 0 || p.review === 2 || viewerOnly()) return '';
  const said = p.no_grams_ok ? '<span>Bestätigt: ohne Verbrauch gebucht.</span><button type="button" class="btn sm" data-gundo data-leave>Gramm fehlen doch</button>'
    : `<span>Für diesen Druck fehlen die Gramm.</span>${printGramsFileButton(p)}<button type="button" class="btn sm" data-gneedless data-leave>Braucht keins</button>`;
  return `<div class="info-box small" id="pd-grams" data-css="display:flex;flex-wrap:wrap;gap:8px;align-items:center;margin-bottom:8px">${said}</div>`;
}
/** What a button of the box does. @param {HTMLElement} b @param {PrintRow} p */
async function printGramsBoxAction(b, p) {
  if ('gfile' in b.dataset) return printGramsLook(p);
  if ('gneedless' in b.dataset) return printGramsNeedless(p.id);
  await api('PUT', `prints/${p.id}`, { no_grams_ok: false });
  await printsRender();
}
/** Wire the box of the dialog: close it and do what was asked; the button stays locked meanwhile. @param {PrintRow} p */
function printGramsWireBox(p) {
  $$('#pd-grams button').forEach((b) => b.addEventListener('click', lockedClick(async () => { formModal.close(); await printGramsBoxAction(b, p); })));
}

/** „Entfernen“ at a booked roll: the row is crossed out until saving, a second tap keeps it. @returns {void} */
function printGramsWireOut() {
  $$('#modal [data-pi-out]').forEach((b) => b.addEventListener('click', () => {
    const row = /** @type {HTMLElement} */ (b.closest('.pi-row')), gone = row.classList.toggle('pi-gone');
    b.textContent = gone ? 'Doch behalten' : 'Entfernen';
    if (gone) b.insertAdjacentHTML('afterend', '<span class="pi-gone-note">Kommt beim Speichern raus, das Filament geht zurück auf die Rolle.</span>');
    else row.querySelector('.pi-gone-note')?.remove();
    formTouched();
  }));
}
/** What matches the print and what does not. @param {any} r answer of POST prints/:id/file @returns {string} HTML */
function printGramsChecksHtml(r) {
  const rows = r.checks.map((c) => `<tr><td>${c.ok ? '✓' : '⚠'} ${c.label}</td><td>${c.ok ? esc(c.found) : `Datei: ${esc(c.found)}<br><span class="muted">Druck: ${
    esc(c.expected)}</span>`}</td></tr>`).join('');
  const verdict = r.sure ? '<p class="small">Die Datei passt zu diesem Druck.</p>'
    : '<p class="small warn-txt"><b>Nicht sicher.</b> Prüf die Zeilen mit ⚠. Übernimm die Gramm nur, wenn es diese Datei war.</p>';
  return `${verdict}<table class="tbl small" id="pg-checks">${rows}</table>`;
}
/** One filament of the file: the roll and the grams, both can be changed. @param {any} f @param {number} i @param {Spool[]} spools @returns {string} HTML */
function printGramsFilamentHtml(f, i, spools) {
  const dotHtml = `<i data-css="background:${cssCol(f.color || 'var(--muted)')}"></i>`;
  return `<div class="item pi-row"><span class="file-dots">${dotHtml}</span><span class="grow"><span class="small muted">${esc(f.type || 'Filament')}</span>
    <select name="pg_spool${i}" aria-label="Rolle für Filament ${i + 1}"><option value="">– Rolle wählen –</option>${printsPrintDetailSpoolOptions(spools, f.best)}</select>
    <span class="pi-g"><input type="text" inputmode="decimal" name="pg_grams${i}" aria-label="Gramm für Filament ${i + 1}" value="${
      esc(String(f.grams).replace('.', ','))}"> g</span></span></div>`;
}
/** Whole window. @param {any} r @param {Spool[]} spools @returns {string} HTML */
function printGramsWindowHtml(r, spools) {
  const plates = r.plates.length > 1 ? `<label class="field">Platte<select id="pg-plate">${r.plates.map((p) => `<option value="${p.index}"${p.index === r.plate
    ? ' selected' : ''}>Platte ${p.index}${p.name ? ` · ${esc(p.name)}` : ''}</option>`).join('')}</select></label>` : '';
  const share = r.broke_off ? `<p class="small muted">Der Druck ging schief. ${r.percent < PRINT_GRAMS_WHOLE ? `Vorgeschlagen sind ${fmtNum(r.percent, 0)} %, so weit kam er.`
    : 'Wie weit er kam, weiß die App nicht. Trag den echten Verbrauch ein.'}</p>` : '';
  return `<p class="small muted">${esc(r.file)}</p>${printGramsChecksHtml(r)}${plates}${share}
    <div class="card">${r.filaments.map((f, i) => printGramsFilamentHtml(f, i, spools)).join('')}</div>`;
}
/** The rows with a roll and grams; null = one is incomplete (a notice was shown). @param {Object<string, string>} d @param {number} count */
function printGramsRead(d, count) {
  const items = [];
  for (let i = 0; i < count; i++) {
    const grams = typedNumber(d[`pg_grams${i}`]) ?? 0;
    if (typeof grams !== 'number' || grams < 0) { toast('Gramm als Zahl angeben'); return null; }
    if (grams > 0 && !d[`pg_spool${i}`]) { toast('Wähl zu jeder Menge die Rolle'); return null; }
    if (grams > 0) items.push({ spool_id: Number(d[`pg_spool${i}`]), grams });
  }
  if (!items.length) toast('Wähl die Rolle und gib die Gramm an');
  return items.length ? items : null;
}
/** Book the confirmed grams and offer the way back. @param {number} id @param {object[]} items @returns {Promise<void>} */
async function printGramsBook(id, items) {
  const r = await api('POST', `prints/${id}/grams`, { items });
  const back = r.booked.map((c) => (c.id ? { id: c.id, grams: 0 } : { spool_id: c.spool_id, remove: true, added_g: c.grams }));
  actionToast('Filament nachgetragen und abgebucht', 'Rückgängig', async () => {
    await api('PUT', `prints/${id}`, { items: back });
    toast('Zurückgebucht'); await printsRender();
  });
  await printsRender();
}
/** Read the print file of a print and show what it suggests. @param {PrintRow} p @param {number} [plate] plate picked by hand @returns {Promise<void>} */
async function printGramsLook(p, plate) {
  toast('Die App liest die Druckdatei …');
  const [r, spools] = await Promise.all([api('POST', `prints/${p.id}/file`, plate ? { plate } : {}), api('GET', 'spools')]);
  state.spools = spools;
  formOpenModal({ title: `Gramm für „${p.name}“`, submitLabel: r.sure ? 'Gramm buchen' : 'Trotzdem buchen', body: printGramsWindowHtml(r, spools),
    /** Book what the person confirmed; false = stay open. @param {Object<string, string>} d */
    onSubmit: async (d) => {
      const items = printGramsRead(d, r.filaments.length);
      if (items) await printGramsBook(p.id, items);
      return !!items;
    } });
  $('#pg-plate')?.addEventListener('change', (e) => {
    formModal.close();
    printGramsLook(p, Number(/** @type {HTMLSelectElement} */ (e.target).value)).catch(fail);
  });
}
