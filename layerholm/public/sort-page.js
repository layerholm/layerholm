'use strict';
/* Layerholm – variety page (/T/<nr>, e.g. from the NFC chip on a colour swatch): details, spools and calibration values of one variety. */
// Prefix: varietyPage – global names in this file are called varietyPage… or VARIETY_PAGE_… (tools/global-names.mjs checks this)

/* ================= Variety page (/T/<nr>, e.g. from the NFC chip on the color sample) ================= */
/** Remaining weight, otherwise nominal weight. @param {Spool} spool @returns {number} */
const varietyPageSpoolRemainingGrams = (spool) => (spool.remaining_g != null ? spool.remaining_g : spool.weight_g || 0);

/**
 * Header of the variety page: color, name, stock.
 * @param {WbVariety} variety
 * @returns {string} HTML
 */
function varietyPageHeaderHtml(variety) {
  const available = variety.spools.filter(stockIsStock); // samples are no stock
  const totalGrams = available.reduce((sum, x) => sum + varietyPageSpoolRemainingGrams(x), 0);
  const stock = available.length ? `${available.length} ${available.length === 1 ? 'Rolle' : 'Rollen'} da, zusammen ca. ${fmtNum(totalGrams,
    0)} g` : '<b class="bad-txt">keine Rolle mehr da</b>';
  const more = variety.spools.find((x) => x.more_colors)?.more_colors;
  return `<div class="card card-pad" data-css="display:flex;gap:12px;align-items:center;margin-bottom:10px">
      <i data-css="width:46px;height:46px;border-radius:50%;background:${colorFill(variety.color_hex || '#888', more)};border:2px solid var(--dot-ring);flex:0 0 auto"></i>
      <span class="grow"><b data-css="font-size:1.1rem">${esc(variety.label)}</b><div class="small muted">Sorte T${variety.id} · ${stock}</div></span></div>`;
}

/**
 * One row per spool of the variety; empty ones faded.
 * @param {Spool} spool
 * @returns {string} HTML
 */
function varietyPageSpoolHtml(spool) {
  const isEmpty = spool.status === 'empty';
  const place = stockPlaceName(spool);
  const details = `${isEmpty ? 'leer' : `${fmtNum(varietyPageSpoolRemainingGrams(spool), 0)} g`}${place ? ` · ${esc(place)}` : ''}${spool.ams_unit_id
    ? ' · ' + terms('in einer Mehrfarb-Einheit') : ''}${spool.opened_at ? ` · offen seit ${fmtDate(spool.opened_at)}` : ''}`;
  return `<div class="item" data-sortspool="${spool.id}" ${PRESSABLE} data-css="cursor:pointer${isEmpty ? ';opacity:.55' : ''}"><span class="grow"><b>${spool.cap_no
    ? `Deckel ${esc(spool.cap_no)}` : `Rolle ${spool.id}`}</b><div class="line2">${details}</div></span></div>`;
}

/**
 * Calibration values of the variety (empty if none).
 * @param {WbCalibEntry[]} calib
 * @returns {string} HTML
 */
function varietyPageCalibHtml(calib) {
  if (!calib.length) return '';
  /** Row with calibration values. */
  const row = (c) => `<div class="item"><span class="grow"><b>${c.nozzle ? `Düse ${esc(c.nozzle)}` : 'alle Düsen'}</b><div class="line2">${calibLine(c)}${c.note ? ` · ${esc(
    c.note)}` : ''}</div></span></div>`;
  return `<div class="section-title"><span>Kalibrierwerte</span></div><div class="card">${calib.map(row).join('')}</div>`;
}

/**
 * Whole variety page.
 * @param {WbVariety} variety
 * @returns {string} HTML
 */
function varietyPagePageHtml(variety) {
  const shopButton = variety.on_list ? '<span class="pill">steht auf dem Einkaufszettel</span>' :
    '<button type="button" class="btn primary" id="variety-shop">' + iconHtml('purchase') + ' Nachkaufen</button>';
  return `${varietyPageHeaderHtml(variety)}
    <div class="btn-row" data-css="margin-bottom:10px">${shopButton}<button type="button" class="btn" id="variety-nfc">${iconHtml('nfc')} Chip beschreiben</button>` +
      `<button type="button" class="btn" id="variety-copy">${iconHtml('link')} Link kopieren</button></div>
    <div class="section-title"><span>Rollen</span><span>${variety.spools.length}</span></div>
    <div class="card">${variety.spools.length ? variety.spools.map(varietyPageSpoolHtml).join('') : '<div class="empty small">Noch nie im Lager gewesen.</div>'}</div>
    ${varietyPageCalibHtml(variety.calib)}
    <p class="small muted" data-css="margin:10px 2px 0">Link für Chip oder QR-Code: <code>${esc(variety.url)}</code></p>`;
}

/** Bind spools, repurchase, NFC and copy link. @param {WbVariety} variety @param {URLSearchParams} qs @returns {void} */
function varietyPageWire(variety, qs) {
  $$('[data-sortspool]').forEach((e) => e.addEventListener('click', async () => {
    try { cardShow(await api('GET', `spools/${e.dataset.sortspool}`)); } catch (er) { fail(er); }
  }));
  $('#variety-shop')?.addEventListener('click', lockedClick(async () => {
    try {
      await api('POST', `sort-card/${variety.id}/shop`);
      toast('Auf dem Einkaufszettel');
      purchaseUpdateShopBadge();
      renderVariety(qs);
    } catch (e) { fail(e); }
  }));
  $('#variety-nfc').addEventListener('click', () => { nfcWriteDialog(variety.url, `Farbmuster ${variety.label}`); });
  // Without clipboard (e.g. no HTTPS) at least show the link
  $('#variety-copy').addEventListener('click', async () => {
    try {
      await navigator.clipboard.writeText(variety.url);
      toast('Kopiert');
    } catch { toast(variety.url); }
  });
}

/** Variety page /T/<nr>; ?id=… is the variety. @param {URLSearchParams} qs @returns {Promise<void>} */
async function renderVariety(qs) {
  routerSetTitle('Sorte');
  const id = Number(qs && qs.get('id'));
  if (!id) { view.innerHTML = '<div class="empty">Keine Sorte gewählt.<br><a href="#stock">Zum Lager</a></div>'; return; }
  const variety = await calibLoadPage(() => api('GET', `sort-card/${id}`));
  if (!variety) return;
  routerSetTitle(variety.label || 'Sorte');
  view.innerHTML = varietyPagePageHtml(variety);
  varietyPageWire(variety, qs);
}
ROUTES.variety = renderVariety;
