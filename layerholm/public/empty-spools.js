'use strict';
/* Layerholm – empty spools (empty-spools page): stock of empty spools per type (for refilling or returning). */
// Prefix: emptySpool (empty spools) – global names of this file are called emptySpool… or EMPTY_SPOOL_… (tools/global-names.mjs checks this)

/* ================= Empty spool stock ================= */
// Templates: [manufacturer, designation, spool size in g, reusable]
/** @type {Array<[string, string, number, boolean]>} */
const EMPTY_SPOOL_PRESETS = [
  ['Bambu Lab', 'Mehrweg-Spule (Refill)', 1000, true],
  ['Sunlu', 'Mehrweg-Spule', 1000, true],
  ['Polymaker', 'Pappspule', 1000, false],
  ['eSun', 'Kunststoffspule', 1000, false],
];
const EMPTY_SPOOL_SIZES_G = [50, 250, 500, 750, 1000, 2000, 3000, 5000];
const EMPTY_SPOOL_DEFAULT_SIZE_G = 1000;
const EMPTY_SPOOL_LOG_SHOWN = 20;
/** Shown text of the stored reason words of the log (older entries and free text stay as they are). */
const EMPTY_SPOOL_REASON_TEXT = { recorded: 'erfasst', added: 'dazu', used: 'benutzt', corrected: 'korrigiert',
  sold: 'verkauft', disposed: 'entsorgt', sample_wound: 'Probe aufgewickelt', sample_freed: 'Spule einer Probe wieder frei',
  refill_loaded: 'Refill eingelegt', refill_used_up: 'Refill aufgebraucht, Spule wieder frei', refill_removed: 'Refill-Haken entfernt, Spule wieder frei',
  spool_used_up: 'Rolle aufgebraucht',
  spool_returned: 'Rolle zurückgeholt' };
/** Stored reason ("word" or "word: note") as shown text. @param {string|null} reason @returns {string} */
const emptySpoolReasonText = (reason) => String(reason || '').replace(/^\w+(?=$|: )/,
  (word) => (Object.hasOwn(EMPTY_SPOOL_REASON_TEXT, word) ? EMPTY_SPOOL_REASON_TEXT[/** @type {keyof typeof EMPTY_SPOOL_REASON_TEXT} */ (word)] : word));

/**
 * Hints on refills per reusable type: new in stock / on the shopping list (will soon need a spool),
 * currently on a spool, opened without a free spool (then one is missing in stock).
 * @param {WkzEmptySpool} e
 * @returns {string} HTML (empty for single-use)
 */
function emptySpoolRefillHintsHtml(e) {
  if (!e.reusable) return '';
  const needed = e.refills_stock + e.refills_shopping;
  const hints = [];
  if (e.refills_in_use) hints.push(`<div class="small muted">${iconHtml('reuse')} ${e.refills_in_use} Refill${e.refills_in_use === 1 ? '' :
    's'} gerade auf einer Spule (nicht mitgezählt)</div>`);
  if (e.refills_no_reel) hints.push(`<div class="small warn-txt">⚠ ${e.refills_no_reel} angebrochene${e.refills_no_reel === 1
    ? 'r Refill' : ' Refills'} ohne freie Spule, Bestand prüfen</div>`);
  if (needed > e.count) hints.push(emptySpoolTooFewReelsHtml(e));
  else if (needed) hints.push(`<div class="small muted">${needed} Refill(s) brauchen eine Spule, das reicht.</div>`);
  return hints.join('');
}

/**
 * Warning: more refills in stock/on the list than free spools.
 * @param {WkzEmptySpool} e
 * @returns {string} HTML
 */
function emptySpoolTooFewReelsHtml(e) {
  const inStock = e.refills_stock ? `${e.refills_stock} Refill${e.refills_stock === 1 ? '' : 's'} im Lager` : '';
  const plus = e.refills_stock && e.refills_shopping ? ' + ' : '';
  const onList = e.refills_shopping ? `${e.refills_shopping} auf dem Einkaufszettel` : '';
  return `<div class="small warn-txt">⚠ ${inStock}${plus}${onList}, aber nur ${e.count} ${e.count === 1 ? 'Spule' : 'Spulen'} frei</div>`;
}

/**
 * Row of an empty-spool type with −/+ and edit.
 * @param {WkzEmptySpool} e
 * @returns {string} HTML
 */
function emptySpoolRowHtml(e) {
  const weight = e.tare_g ? ` · wiegt leer ${fmtNum(e.tare_g, 0)} g` : '';
  const details = `${fmtWeight(e.size_g)}${weight}${e.location ? ` · ${esc(e.location)}` : ''}${e.auto_count ? ' · zählt automatisch' : ''}${e.notes ? ` · ${esc(e.notes)}` : ''}`;
  return `
      <div class="item"><span class="grow"><b>${esc(e.manufacturer)} ${esc(e.name)}</b>${e.reusable ? ' <span class="pill new">Mehrweg</span>' : ''}
        <div class="line2">${details}</div>${emptySpoolRefillHintsHtml(e)}</span>
        <button type="button" class="icon-btn" data-emv="${e.id}" data-d="-1"${e.count > 0 ? '' : ' disabled'} aria-label="Eine weniger">−</button>
        <b data-css="min-width:2.2em;text-align:center;font-size:1.2rem">${e.count}</b>
        <button type="button" class="icon-btn" data-emv="${e.id}" data-d="1" aria-label="Eine mehr">+</button>
        <button type="button" class="icon-btn" data-eed="${e.id}" aria-label="Bearbeiten">${ICON.edit}</button></div>`;
}

/**
 * Sentence "So far … sold · … disposed of" (empty if nothing has left).
 * @param {WkzEmptySpoolsData} d
 * @returns {string} HTML
 */
function emptySpoolSoldSummaryHtml(d) {
  if (!d.sold || !(d.sold.n || d.disposed)) return '';
  const sold = d.sold.n ? `<b>${d.sold.n}</b> verkauft für <b>${fmtEur(d.sold.eur)}</b>` : '';
  const separator = d.sold.n && d.disposed ? ' · ' : '';
  const disposed = d.disposed ? `<b>${d.disposed}</b> entsorgt` : '';
  return `<p class="small muted" data-css="margin:8px 2px 0">Bisher ${sold}${separator}${disposed}.</p>`;
}

/**
 * The latest movements in the empty-spool stock.
 * @param {WkzEmptyLogEntry[]} log
 * @returns {string} HTML
 */
function emptySpoolLogHtml(log) {
  if (!log.length) return '';
  /** Row in the history. */
  const row = (l) => `<div class="item" data-css="padding:6px 10px"><span class="grow small">${esc(l.manufacturer || '')} ${esc(l.name || '')}<div class="line2">${fmtDate(
    l.date)} · ${esc(emptySpoolReasonText(l.reason))}${l.amount
      ? ` · ${fmtEur(l.amount)}` : ''}</div></span><b class="${l.delta > 0 ? 'good-txt' : 'muted'}">${l.delta > 0
      ? '+' : ''}${l.delta}</b></div>`;
  return `<div class="section-title"><span>Verlauf</span></div><div class="card">${log.slice(0, EMPTY_SPOOL_LOG_SHOWN).map(row).join('')}</div>`;
}

/**
 * Whole "Empty spools" page: explanation, list, buttons, history.
 * @param {WkzEmptySpoolsData} d
 * @returns {string} HTML
 */
function emptySpoolPageHtml(d) {
  const list = d.items.length ? `<div class="card">${d.items.map(emptySpoolRowHtml).join('')}</div>`
    : '<div class="card card-pad"><b>Noch keine Leerspulen erfasst.</b><p class="muted small">Lege je Sorte einen Eintrag an und trage ein, wie viele du hast.</p></div>';
  return `
    <div class="card card-pad" data-css="margin-bottom:10px"><p class="small muted" data-css="margin:0">Hier zählst du leere Spulen: <b>Mehrweg-Spulen</b> für Refills (z. B.
      Bambu Lab) und Spulen, die du aufheben oder zurückschicken willst. Wird eine Rolle aufgebraucht, zählt die passende Sorte (gleicher Hersteller und Größe,
      „automatisch zählen“ an) selbst eine dazu.
      <b>Refills</b> (Häkchen „Refill“ an der Rolle): Wird einer angebrochen, ist eine Mehrweg-Spule belegt (−1); ist er aufgebraucht, ist sie wieder frei (+1).
        Liegen mehr Refills im Lager oder auf dem Einkaufszettel als freie Spulen da, gibt es einen Hinweis.</p></div>
    ${list}
    <div class="btn-row" data-css="margin-top:10px;flex-wrap:wrap"><button type="button" class="btn primary" id="em-add">+ Sorte anlegen</button>
      ${d.total ? '<button type="button" class="btn" data-emout="sold">' + iconHtml('costs') + ' Verkauft</button>' +
        '<button type="button" class="btn" data-emout="disposed">' + iconHtml('trash') + ' Entsorgt</button>' : ''}</div>
    ${emptySpoolSoldSummaryHtml(d)}
    ${emptySpoolLogHtml(d.log)}`;
}

/**
 * Dialog content "sold/disposed of": count per type, proceeds when selling.
 * @param {WkzEmptySpool[]} available varieties in stock
 * @param {boolean} sold sale instead of disposal
 * @returns {string} HTML
 */
function emptySpoolOutflowBodyHtml(available, sold) {
  /** One variety with its count field. @param {WkzEmptySpool} e @returns {string} */
  const row = (e) => `<label class="item" data-css="padding:6px 10px"><span class="grow">${esc(e.manufacturer)} ${esc(e.name)}<div class="line2">${fmtWeight(
    e.size_g)} · ${e.count} da</div></span>
          <input type="number" inputmode="numeric" min="0" max="${e.count}" value="0" name="q_${e.id}" data-css="width:5em"></label>`;
  return `<p class="muted small" data-css="margin-top:0">Anzahl je Sorte.</p>
        <div class="card">${available.map(row).join('')}</div>
        <div class="form-grid" data-css="margin-top:8px">${sold
          ? '<label class="field">Erlös gesamt (€)<input type="text" inputmode="decimal" name="amount" placeholder="0,00"></label>' : ''}
          <label class="field${sold ? '' : ' full'}">Notiz <small class="muted">optional</small><input type="text" name="note" maxlength="60" placeholder="${sold
            ? 'z. B. Kleinanzeigen' : 'z. B. Gelber Sack'}"></label></div>`;
}

/**
 * Sold / disposed of: count per type, total proceeds when selling.
 * @param {WkzEmptySpoolsData} d
 * @param {string} kind "sold" or "disposed"
 * @returns {void}
 */
function emptySpoolOutflowDialog(d, kind) {
  const sold = kind === 'sold';
  const available = d.items.filter((e) => e.count > 0);
  formOpenModal({
    title: sold ? 'Leerspulen verkauft' : 'Leerspulen entsorgt',
    body: emptySpoolOutflowBodyHtml(available, sold),
    submitLabel: sold ? 'Als verkauft buchen' : 'Als entsorgt buchen',
    /**
     * Book the outflow of the entered empty spools (sold or disposed of).
     * @returns {Promise<false|void>} false = window stays open
     */
    async onSubmit(f) {
      const items = available.map((e) => ({ id: e.id, qty: typedNumber(f[`q_${e.id}`]) })).filter((x) => x.qty !== null && x.qty !== 0);
      if (!items.length) { toast('Mindestens eine Sorte mit Anzahl eintragen'); return false; }
      const result = await api('POST', 'emptyspools/outflow', { kind, items, amount: sold ? typedNumber(f.amount) : null, note: f.note });
      const plural = result.count === 1 ? '' : 'n';
      toast(sold ? `${result.count} Leerspule${plural} verkauft für ${fmtEur(result.amount || 0)}` : `${result.count} Leerspule${plural} entsorgt`);
      renderEmptySpools();
    },
  });
}

/**
 * Form of an empty-spool type; when creating, with template chips.
 * @param {WkzEmptySpool} e
 * @returns {string} HTML
 */
function emptySpoolFormHtml(e) {
  const presets = e.id ? '' : `<div class="chips wrap" data-css="margin-bottom:8px">${EMPTY_SPOOL_PRESETS.map((p, i) => `<button type="button" class="chip" data-emp="${i}">${esc(p[
    0])} ${esc(p[1])}</button>`).join('')}</div>`;
  const sizeOptions = EMPTY_SPOOL_SIZES_G.map((g) => `<option value="${g}"${(e.size_g || EMPTY_SPOOL_DEFAULT_SIZE_G) === g ? ' selected' : ''}>${fmtWeight(
    g, 0)}</option>`).join('')
    + formKeptOption(e.size_g, EMPTY_SPOOL_SIZES_G, fmtWeight(e.size_g));
  return `${presets}
      <div class="form-grid">
        <label class="field">Hersteller<input name="manufacturer" value="${esc(e.manufacturer || '')}" list="dl-manufacturer" required></label>
        <label class="field">Bezeichnung<input name="name" value="${esc(e.name || '')}" placeholder="z. B. Mehrweg-Spule"></label>
        <label class="field">Für Rollen mit<select name="size_g">${sizeOptions}</select></label>
        <label class="field">Anzahl jetzt<input type="number" inputmode="numeric" min="0" name="count" value="${e.count ?? 0}"></label>
        <label class="field full">Leere Spule wiegt (g) <small class="muted">leer = Wert des Herstellers</small><input type="text" ${QUANTITY_ATTRS} name="tare_g"
          value="${e.tare_g ? numberText(e.tare_g) : ''}" autocomplete="off"></label>
        <label class="field full">Lagerort<input name="location" value="${esc(e.location || '')}" list="dl-location"></label>
        <label class="check"><input type="checkbox" name="reusable"${e.reusable !== 0 ? ' checked' : ''}> Mehrweg (für Refills)</label>
        <label class="check"><input type="checkbox" name="auto_count"${e.auto_count !== 0 ? ' checked' : ''}> Beim Aufbrauchen automatisch +1</label>
        <label class="field full">Notiz<input name="notes" value="${esc(e.notes || '')}"></label>
      </div>`;
}

/** Store the type: a new one as a whole, a saved one with what was changed. @returns {Promise<boolean>} false = stay in the window */
async function emptySpoolSend(e, f, form) {
  /** Ticks as true/false. @param {Object<string, any>} d @returns {Object<string, any>} */
  const build = (d) => ({ ...d, tare_g: parseNum(d.tare_g) || null, reusable: d.reusable === 'on', auto_count: d.auto_count === 'on' });
  if (!e.id) { await api('POST', 'emptyspools', build(f)); return true; }
  /** The type as the server holds it now. @returns {Promise<any>} */
  const load = () => formChangesRow(api('GET', 'emptyspools').then((r) => r.items), e.id);
  const edit = await formChangesCheck(form, { build, seen: e, load });
  if (edit && Object.keys(edit.body).length) await api('PUT', `emptyspools/${e.id}`, formChangesMerged(build(f), edit));
  return !!edit;
}
/** Create (e = {}) or edit an empty spool variety. @param {WkzEmptySpool} e @returns {void} */
function emptySpoolEdit(e) {
  /** Delete the type after a confirmation. */
  const deleteSort = async () => {
    if (!confirm('Diese Sorte löschen? Das geht nicht rückgängig.')) return false;
    await api('DELETE', `emptyspools/${e.id}`);
    renderEmptySpools();
    return true;
  };
  formOpenModal({
    title: e.id ? `${e.manufacturer} ${e.name}` : 'Leerspulen-Sorte anlegen',
    body: emptySpoolFormHtml(e),
    onDelete: e.id ? deleteSort : null,
    /**
     * Create or change the empty-spool type.
     * @param {Object<string, any>} f Formularwerte
     * @returns {Promise<false|void>}
     */
    async onSubmit(f, form) {
      if (!(await emptySpoolSend(e, f, form))) return false;
      renderEmptySpools();
    },
  });
}

/**
 * Take a template into the "Create empty-spool type" form.
 * @param {number} index Index in EMPTY_SPOOL_PRESETS
 * @returns {void}
 */
function emptySpoolApplyPreset(index) {
  const [manufacturer, name, sizeGrams, reusable] = EMPTY_SPOOL_PRESETS[index];
  const dialog = $('#modal');
  /** @type {HTMLInputElement} */ (dialog.querySelector('[name=manufacturer]')).value = manufacturer;
  /** @type {HTMLInputElement} */ (dialog.querySelector('[name=name]')).value = name;
  /** @type {HTMLSelectElement} */ (dialog.querySelector('[name=size_g]')).value = String(sizeGrams);
  /** @type {HTMLInputElement} */ (dialog.querySelector('[name=reusable]')).checked = reusable;
}

/** Connects −/+, edit, create and sold/disposed of on the empty-spools page. @param {WkzEmptySpoolsData} d @returns {void} */
function emptySpoolWire(d) {
  $$('[data-emout]').forEach((b) => b.addEventListener('click', () => emptySpoolOutflowDialog(d, b.dataset.emout)));
  $$('[data-emv]').forEach((b) => b.addEventListener('click', async () => {
    const delta = Number(b.dataset.d);
    try {
      await api('POST', `emptyspools/${b.dataset.emv}/move`, { delta, reason: delta > 0 ? 'added' : 'used' });
      renderEmptySpools();
    } catch (e) { fail(e); }
  }));
  $$('[data-eed]').forEach((b) => b.addEventListener('click', () => emptySpoolEdit(d.items.find((x) => x.id === Number(b.dataset.eed)))));
  $('#em-add').addEventListener('click', () => {
    emptySpoolEdit({});
    $$('#modal [data-emp]').forEach((b) => b.addEventListener('click', () => emptySpoolApplyPreset(Number(b.dataset.emp))));
  });
}

/** Load and draw page "Empty spools" (route empty-spools). @returns {Promise<void>} */
async function renderEmptySpools() {
  routerSetTitle('Leerspulen');
  let data;
  try { data = await api('GET', 'emptyspools'); } catch (e) {
    view.innerHTML = `<div class="empty">${esc(e.message)}</div>`;
    return;
  }
  routerSetTopinfo(data.total ? `${data.total} Stück` : '');
  view.innerHTML = emptySpoolPageHtml(data);
  emptySpoolWire(data);
}
ROUTES['empty-spools'] = renderEmptySpools;
