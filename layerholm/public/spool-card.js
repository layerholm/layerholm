'use strict';
/*
 * Layerholm – spool card (window with all details of a spool), usage of a spool, writing an NFC tag,
 * printing labels and opening a QR lid or assigning it to a spool (spool route).
 */
// Prefix: card (spool card) – global names in this file are called card… or CARD_… (tools/global-names.mjs checks this)

/* ---------- QR lid and spool card ---------- */
/** Paid price, its amount without VAT and the price per kg as the calculations take it. @param {Spool} s @returns {string} HTML */
function cardPriceText(s) {
  if (!s.price) return '';
  const extra = [vatNote(s), s.weight_g ? `${fmtEur((vatUsedPrice(s) / s.weight_g) * 1000)}/kg` : ''].filter(Boolean).join(', ');
  return `${fmtEur(s.price)}${extra ? ` <small class="muted">(${extra})</small>` : ''}`;
}
/**
 * Line „label: value“ in the spool card; empty values are dropped
 * @param {string} k label
 * @param {string|null|undefined} v value as HTML (not escaped)
 * @returns {string} HTML, empty without value
 */
const cardCardKv = (k, v) => (v === null || v === undefined || v === '' ? '' : `<div class="card-kv"><span class="muted">${k}</span><b>${v}</b></div>`);
/** Date of a timestamp (JJJJ-MM-TT…) formatted in German, without time of day. @param {string} v @returns {string} */
const cardDateOnly = (v) => fmtDate(String(v).slice(0, 10));
/**
 * Packaging state of the spool (airtight, vacuum-sealed, unpacked) as a short text.
 * @param {Spool} s
 * @returns {string} empty if there is nothing to say
 */
function cardPackText(s) {
  if (stockIsAirtight(s)) return `luftdicht seit ${cardDateOnly(s.airtight_since)}`;
  if (s.status !== 'new' || !feat('sealed')) return '';
  return s.sealed ? 'eingeschweißt' : s.unpacked_at ? `ausgepackt ${cardDateOnly(s.unpacked_at)}` : '';
}
/**
 * What a sample or refill sits on: nothing, a spool from the empty spools or a core of its own weight.
 * @param {Spool} s
 * @returns {string} empty for other rolls and as long as the question is open
 */
function cardReelText(s) {
  if (!isSampleSize(s.weight_g) && !(s.refill && s.reel_id > 0)) return '';
  const weight = Number(s.tare_g) > 0 ? `${fmtNum(Number(s.tare_g), 0)} g` : '';
  if (s.reel_id > 0) return ['aus dem Leerspulen-Lager', weight].filter(Boolean).join(', ');
  return weight || (spoolReelOpen(s) ? 'noch offen' : 'ohne Spule');
}
/** Color of the spool: the stored code, or the guess from its name, said as such. @param {Spool} s @returns {string} HTML */
function cardColorHtml(s) {
  /** The dot in front of the value. @param {string} hex @returns {string} HTML */
  const swatch = (hex) => `<i class="card-sw" data-css="background:${colorFill(hex, s.more_colors)}"></i> `;
  if (s.color_hex) return swatch(s.color_hex) + esc([s.color_hex, ...moreColors(s.more_colors)].join(' + ').toUpperCase());
  return spoolHexGuessed(s) ? swatch(spoolHex(s)) + SPOOL_HEX_GUESS_TEXT : '';
}
/**
 * everything about the spool at a glance (data, profile, extra fields) – without having to go into submenus
 * @param {Spool} s
 * @returns {string} HTML
 */
function cardFactsHtml(s) {
  const unit = s.ams_unit_id ? (state.amsUnits || []).find((u) => u.id === s.ams_unit_id) : null;
  /** @type {Partial<AppSort>} */
  const so = stockSortInfo(s) || {};
  return [
    cardCardKv('Wo', esc(unit ? `${stockUnitTitle(unit)}${unit.slots > 1 ? ` · Fach ${s.ams_slot}` : ''}` : s.location ? locPath(s.location) : 'ohne Lagerort')),
    cardCardKv('Deckel', s.cap_no ? `Nr. ${esc(s.cap_no)}` : ''),
    cardCardKv('Rollengewicht', s.weight_g ? `${fmtNum(s.weight_g, 0)} g` : ''),
    cardCardKv('Spule', cardReelText(s)),
    cardCardKv('Preis', cardPriceText(s)),
    cardCardKv('Gekauft', [s.purchase_date ? fmtDate(s.purchase_date) : '', s.shop ? esc(s.shop) : ''].filter(Boolean).join(' · ')),
    cardCardKv('Verpackung', cardPackText(s)),
    cardCardKv('Angebrochen', s.opened_at ? cardDateOnly(s.opened_at) : ''),
    cardCardKv('Getrocknet', s.dried_at ? cardDateOnly(s.dried_at) : ''),
    feat('lot') && s.lot ? `<div class="card-kv"><span class="muted">Charge</span><b><button type="button" class="linkbtn" data-card="lot">${esc(
      s.lot)} ›</button></b></div>` : '',
    feat('lent') && s.lent_to ? cardCardKv('Verliehen', [s.lent_to === 'verliehen' ? 'ja' : `an ${esc(s.lent_to)}`,
      s.lent_until ? `zurück bis ${fmtDate(s.lent_until)}` : ''].filter(Boolean).join(' · ')) : '',
    cardCardKv('Farbe', cardColorHtml(s)),
    cardCardKv('Druckwerte', [so.nozzle_temp && `Düse ${esc(so.nozzle_temp)}`, so.bed_temp && `Bett ${esc(so.bed_temp)}`, so.plate && esc(so.plate)].filter(Boolean).join(' · ')),
    cardCardKv('Profil', so.studio_profile ? esc(so.studio_profile) : ''),
    ...[...xfPairs('spool', s.extra), ...xfPairs('sort', so.extra)].map(([l, w]) => cardCardKv(esc(l), esc(w))),
  ].join('');
}
/**
 * Tile for last weighed: time and kind (scale or by hand); empty if the spool has never been weighed.
 * @param {{ at: string, via: string }|null|undefined} w last_weighed from GET spoolusage
 * @returns {string} HTML
 */
function cardWeighedKv(w) {
  return w ? cardCardKv('Zuletzt gewogen', `${fmtDateTime(w.at)} · ${w.via === 'scale' ? 'Waage' : 'von Hand'}`) : '';
}
/**
 * Buttons for sealed/unpacked and airtight/unpacked (depending on state and feature).
 * @param {Spool} s
 * @returns {string} HTML
 */
function cardPackButtonsHtml(s) {
  return `${s.status === 'new' && feat('sealed') ? `<button type="button" class="btn" data-card="${s.sealed ? 'unpack' : 'seal'}">${s.sealed
          ? iconHtml('goods-receipt') + ' Ausgepackt' : iconHtml('lock') + ' Ist eingeschweißt'}</button>` : ''}
        ${stockCanAirtight(s) ? `<button type="button" class="btn" data-card="${s.airtight_since
          ? 'airout' : 'airin'}" title="Vakuumbeutel oder dichte Box mit Trockenmittel">${s.airtight_since ? iconHtml('upload') + ' Ausgepackt' : iconHtml('airtight') +
            ' Luftdicht verpackt'}</button>` : ''}`;
}
/**
 * The other actions of the spool card, the frequent ones first; disabled features are left out.
 * @param {Spool} s
 * @returns {string} HTML
 */
function cardButtonsHtml(s) {
  const inUse = s.status !== 'empty';
  return `<div class="btn-row card-actions">
        <button type="button" class="btn" data-card="edit">${ICON.edit} Bearbeiten</button>
        ${inUse ? `<button type="button" class="btn" data-card="ams">${iconHtml('ams')} ${s.ams_unit_id ? 'Anderes Fach' : terms('In die Mehrfarb-Einheit') +
          ' legen'}</button>` : ''}
        <button type="button" class="btn" data-card="label">${iconHtml('labels')} Etikett</button>
        ${s.cap_no ? '<button type="button" class="btn" data-card="uncap">Deckel abnehmen</button>'
          : inUse ? '<button type="button" class="btn" data-card="cap">Deckel zuordnen</button>' : ''}
        ${spoolReelPossible(s) ? '<button type="button" class="btn" data-card="reel">' + iconHtml('empty-spool') + ' Auf Leerspule?</button>' : ''}
        ${feat('drying_log') ? `<button type="button" class="btn" data-card="drylog">${iconHtml('drop')} Trocknen${s.dried_at ? ` <small class="muted">${fmtDate(
          s.dried_at)}</small>` : ''}</button>` : ''}
        ${feat('dryer') && inUse ? '<button type="button" class="btn" data-card="dryer">' + iconHtml('plug') + ' In den Trockner</button>' : ''}
        ${cardPackButtonsHtml(s)}
        <button type="button" class="btn" data-card="usage">${iconHtml('clock')} Verbrauch</button>
        <button type="button" class="btn" data-card="sort">${iconHtml('clipboard')} Steckbrief & Profil</button>
        <button type="button" class="btn" data-card="nfc">${iconHtml('nfc')} NFC</button>
        ${feat('calibration') ? '<button type="button" class="btn" data-card="calib">' + iconHtml('target') + ' Kalibrierung</button>' : ''}
        ${feat('lent') && inUse ? `<button type="button" class="btn" data-card="${s.lent_to ? 'lendback' : 'lend'}">${iconHtml('lend')} ${s.lent_to
          ? 'Zurückbekommen' : 'Verleihen'}</button>` : ''}
        ${feat('price_history') ? '<button type="button" class="btn" data-card="prices">' + iconHtml('trend') + ' Preise</button>' : ''}
        ${s.status === 'new' && !viewerOnly() ? '<button type="button" class="btn" data-card="empty">Verbraucht</button>' : ''}
        ${viewerOnly() ? '' : '<button type="button" class="btn danger" data-card="delete">Löschen</button>'}
      </div>`;
}
/**
 * The three things done most, always in sight: weigh, subtract the consumption and the next state (used up, opened, taken back).
 * @param {Spool} s
 * @returns {string} HTML
 */
function cardQuickHtml(s) {
  const next = SPOOL_NEXT_ACTION[s.status];
  if (s.status === 'empty') return `<div class="card-quick"><button type="button" class="btn primary" data-card="${next[0]}">${next[1]}</button></div>`;
  const use = stockRemainingInfo(s) ? '<button type="button" class="btn" data-card="deduct">Verbrauch abziehen</button>' : ''; // nothing to subtract from an unknown rest
  return `<div class="card-quick"><button type="button" class="btn primary" data-card="rest">${ICON.scale} Wiegen</button>${use}
    <button type="button" class="btn" data-card="${next[0]}">${next[1]}</button></div>`;
}
/** Window with just the storage location of a spool. @param {Spool} s @returns {void} */
function cardPlaceDialog(s) {
  formOpenModal({
    title: 'Lagerort',
    body: `<label class="field">Lagerort${locPickWrap(`<select name="location">${locationOptions(s.location)}</select>`)}</label>${binsFieldHtml(s)}`,
    onSubmit: (/** @type {any} */ data) => cardSavePlace(s, String(data.location) || null, data.bin),
  });
}
/**
 * Store the location and compartment; asks first if it was changed elsewhere meanwhile.
 * @param {Spool} s
 * @param {string|null} location
 * @param {string} [bin]
 * @returns {Promise<void>}
 */
async function cardSavePlace(s, location, bin) {
  try {
    if (!await spoolStill(s, null, ['location'])) return;
    await api('PUT', `spools/${s.id}`, { location, ...(bin === undefined ? {} : { bin: bin || null }) });
    toast('Lagerort gespeichert');
    await stockRefresh();
  } catch (e) { fail(e); }
}
/** Note after the scale booked clearly more than before, with the two answers. @param {Spool} s @returns {string} HTML */
function cardHeavierHtml(s) {
  const before = s.heavier_from;
  if (before === null || before === undefined || !feat('tidy_hints') || s.status === 'empty') return '';
  const buttons = viewerOnly() ? '' : '<div class="btn-row"><button type="button" class="btn" data-card="heavierUndo">Rückgängig</button>'
    + '<button type="button" class="btn" data-card="heavierOk">Passt so</button></div>';
  return `<div class="info-box" data-css="display:block"><p data-css="margin:0 0 6px">Die Waage hat ${fmtNum(s.remaining_g - before, 0)} g mehr gespeichert als vorher
    (${fmtNum(before, 0)} g). Richtige Rolle?</p>${buttons}</div>`;
}
/** Answer to that note: take the old remainder back, or keep the weighed one. @param {Spool} s @param {object} body @param {string} done toast @returns {Promise<void>} */
async function cardHeavierAnswer(s, body, done) {
  if (!await spoolStill(s, null, ['remaining_g'])) return;
  await api('PUT', `spools/${s.id}`, body);
  toast(done);
  await stockRefresh();
}
/**
 * Head of the card: what the spool is, its state and where it is (the place opens its window).
 * @param {Spool} s
 * @returns {string} HTML
 */
function cardHeadHtml(s) {
  const where = stockPlaceName(s) ? locPath(stockPlaceName(s)) + binsSuffix(s) : 'ohne Lagerort';
  const movable = s.status !== 'empty' && !s.ams_unit_id && !viewerOnly(); // in a unit the slot says where; „Nur ansehen“ reads it
  const place = movable ? `<button type="button" class="linkbtn" data-card="place" title="Lagerort ändern">${iconHtml('pin')} ${esc(where)} ›</button>`
    : `<span class="muted small">${esc(where)}</span>`;
  const lent = pfSpoolLent(s);
  return `<div class="info-box card-head">${spoolDot(s)}
        <span class="grow"><b>${esc(s.manufacturer)} ${esc(s.material)}</b> · ${esc(s.color || 'ohne Farbe')}<br>
          ${spoolPill(s)}${lent ? ` <span class="pill">${iconHtml('lend')} ${esc(lent)}</span>` : ''} ${place}</span></div>`;
}
/** One tile of the four numbers. @param {string} label @param {string} value HTML @param {string} [more] HTML below the value @returns {string} HTML */
const cardTile = (label, value, more = '') => `<div class="stat"><span>${label}</span><b>${value}</b>${more}</div>`;
/** Tile of the remainder: grams, bar, percent and length, and what it is worth. @param {Spool} s @param {string} worth HTML @returns {string} HTML */
function cardRestTile(s, worth) {
  const r = stockRemainingInfo(s), slot = `<span class="card-worth" id="card-worth">${worth}</span>`;
  if (s.status === 'empty') return cardTile('Rest', '0 g');
  if (!r) return cardTile('Rest', 'unbekannt', `<span class="card-sub">noch nicht gewogen</span>${slot}`);
  const full = s.status === 'new' && s.remaining_g == null ? 'voll' : fmtPct(r.pct);
  return cardTile('Rest', `${fmtNum(r.g, 0)} g`, `${stockRemainingBar(r)}<span class="card-sub rest-txt ${r.cls}">${full}${stockMeterTxt(s, r.g)}</span>${slot}`);
}
/**
 * Rest, used, per week and empty in about: the numbers that answer „how long does it last“. Drawn at once, filled in by id.
 * @param {Spool} s
 * @param {Object<string, string>} x HTML of the extras that are there already
 * @returns {string} HTML
 */
function cardKpisHtml(s, x) {
  const slot = (/** @type {string} */ id) => `<span class="card-num" id="${id}">${x[id] ?? '…'}</span>`;
  const forecast = feat('empty_forecast') && s.status !== 'empty' ? cardTile('Je Woche', slot('card-week')) + cardTile('Leer etwa', slot('card-eta')) : '';
  return `<div class="card-kpis">${cardRestTile(s, x['card-worth'] ?? '')}<button type="button" class="stat" data-card="usage" title="Alle Buchungen ansehen">
    <span>Bisher verbraucht</span><b>${slot('card-used')}</b></button>${forecast}</div>`;
}
/** A part of the card that folds away. @param {string} title @param {string} body HTML @param {boolean} open @returns {string} HTML */
const cardSection = (title, body, open) => `<details class="card-sec"${open ? ' open' : ''}><summary>${title}</summary>${body}</details>`;
const CARD_WIDE = '(min-width: 700px)';
/** An empty forecast further away than this is „über 1 Jahr“, a near one is said in words */
const CARD_YEAR_DAYS = 365, CARD_NEAR_DAYS = 13;
/** On a wide screen there is room: facts and actions are open. On the phone the card stays short. @returns {boolean} */
const cardWide = () => typeof matchMedia === 'function' && matchMedia(CARD_WIDE).matches;
/**
 * Facts, notes, calibration and photo of the spool.
 * @param {Spool} s
 * @param {Object<string, string>} x extras
 * @returns {string} HTML
 */
function cardDetailsHtml(s, x) {
  return `<div class="card-facts">${cardFactsHtml(s)}<div id="card-wg">${x['card-wg'] || ''}</div></div>
      <div id="card-calib">${x['card-calib'] || ''}</div>
      <div id="card-photo" data-css="margin:6px 0">${x['card-photo'] || ''}</div>${s.rfid ? '<p class="muted small" data-css="margin:8px 0 0">' + iconHtml('labels') +
        ' Bambu-Chip verknüpft. Die App erkennt die Rolle im AMS selbst.</p>' : ''}`;
}
/**
 * Content of the spool card: head, four numbers, the frequent actions, the history chart and the folded parts.
 * @param {Spool} s
 * @param {Object<string, string>} [extras] HTML of the extras that are there already, by the id of their place
 * @returns {string} HTML
 */
function cardHtml(s, extras = {}) {
  const wide = cardWide();
  return `${cardHeadHtml(s)}
      ${cardHeavierHtml(s)}
      ${cardKpisHtml(s, extras)}
      ${cardQuickHtml(s)}
      ${s.notes ? `<p class="small" data-css="margin:6px 0"><span class="muted">Notiz:</span> <i>${esc(s.notes)}</i></p>` : ''}
      <div id="card-chart" class="card-chart">${extras['card-chart'] ? '' : '<span class="muted small">Verlauf lädt …</span>'}</div>
      ${cardSection('Weitere Aktionen', cardButtonsHtml(s), wide)}
      ${cardSection('Daten zur Rolle', cardDetailsHtml(s, extras), wide)}
      ${cardSection('Zuletzt gedruckt', `<div id="card-usage">${extras['card-usage'] || ''}</div>`, false)}
      ${feat('spool_moves') ? cardSection('Weg der Rolle', `<div id="card-moves">${extras['card-moves'] || ''}</div>`, false) : ''}`;
}
// Extras of the card: calibration values per nozzle, empty prediction, last weighing, latest prints and the photo (all extras only –
// if something is missing, the place stays empty)
/** Calibration values of spool and variety. @param {Spool} s @returns {Promise<string>} HTML */
async function cardCalibHtml(s) {
  if (!feat('calibration')) return '';
  const c = await api('GET', `calib?spool=${s.id}`);
  const l = [...c.spool.map((x) => ({ ...x, w: 'diese Rolle' })), ...c.variety.map((x) => ({ ...x, w: 'Sorte' }))];
  return l.length ? `<div class="section-title"><span>${iconHtml('target')} Kalibrierung</span></div><div class="card card-pad small">${l.map((x) => `<div>Düse <b>${esc(x.nozzle
    || 'alle')}</b> <span class="muted">(${x.w})</span>: ${[x.k != null && `K ${fmtNum(x.k, 3)}`, x.flow != null && `Flow ${fmtNum(x.flow, 3)}`, x.temp != null && `${fmtNum(
      x.temp, 0)} °C`].filter(Boolean).join(' · ') || '–'}</div>`).join('')}</div>` : '';
}
/** Value below „Leer etwa“: a near end in words, a later one as a date, so that it fits a narrow tile. @param {AppForecast} fc @returns {string} */
const cardEtaText = (fc) => (fc.days > CARD_YEAR_DAYS ? 'in über 1 Jahr' : fc.days <= CARD_NEAR_DAYS ? stockFcTxt(fc) : fmtDate(fc.date));
/** What the two forecast tiles say. @param {Spool} s @param {any} d answer of GET spoolusage @returns {Object<string, string>} */
function cardForecastTiles(s, d) {
  const fc = d.forecast, none = '<span class="card-sub">noch zu wenig Daten</span>';
  if (!fc) return { 'card-week': none, 'card-eta': stockRemainingInfo(s)?.g === 0 ? 'jetzt' : none };
  return { 'card-week': `${fmtNum(fc.per_week_g, 0)} g`, 'card-eta': cardEtaText(fc) };
}
const CARD_RECENT_PRINTS = 4;
/** The latest prints with this spool. @param {Spool} s @param {any} d answer of GET spoolusage @returns {string} HTML */
function cardRecentHtml(s, d) {
  const prints = (d.rows || []).filter((x) => x.kind === 'print' && x.spool_id === s.id);
  if (!prints.length) return '';
  const g = prints.reduce((a, x) => a + (x.grams || 0), 0);
  return `<p class="muted small">${prints.length} ${plural(prints.length, 'Druck', 'Drucke')} · ${fmtNum(g, 1)} g</p><div class="card">${prints.slice(0,
    CARD_RECENT_PRINTS).map((x) => `<div class="item"><span class="grow"><b>${esc(x.name)}</b><div class="line2">${fmtDate(x.date)}</div></span><b>${fmtNum(x.grams,
      0)} g</b></div>`).join('')}</div>`;
}
/** How a change of place happened */
const CARD_MOVE_WAYS = { hand: 'von Hand', scan: 'per Scan' };
/** @param {string} way @returns {string} */
const cardMoveWay = (way) => (way === 'ams' ? terms('durch die Mehrfarb-Einheit') : CARD_MOVE_WAYS[way] || '');
/** Where the roll came, newest first (GET spoolusage: moves). @param {any} d @returns {string} HTML */
function cardMovesHtml(d) {
  const moves = d.moves || [];
  if (!moves.length) return '<p class="muted small">Noch kein Wechsel aufgezeichnet.</p>';
  const older = moves.at(-1).older;
  return `<div class="card">${moves.map((m) => `<div class="item"><span class="grow"><b>${esc(m.location ? locPath(m.location) : 'ohne Lagerort')}${
    m.bin ? ` · Fach ${m.bin}` : ''}</b><div class="line2">${fmtDateTime(`${m.at.replace(' ', 'T')}Z`)} · ${esc(cardMoveWay(m.way))}</div></span></div>`).join('')}</div>${
    older ? `<p class="muted small">Davor ${older} ${plural(older, 'älterer Wechsel', 'ältere Wechsel')}, nicht mehr einzeln.</p>` : ''}`;
}
/**
 * Ask for every extra at once.
 * @param {Spool} s
 * @returns {{ usage: Promise<any>, html: Object<string, Promise<string>> }} the log and the HTML by the id of its place, empty when there is nothing to show
 */
function cardAsk(s) {
  const usage = api('GET', `spoolusage/${s.id}`);
  const tiles = usage.then((d) => cardForecastTiles(s, d));
  const asked = { 'card-used': usage.then((d) => `${fmtNum(d.used_g, 0)} g`), 'card-worth': usage.then((d) => (d.rest_value > 0 ? `Restwert ${fmtEur(d.rest_value)}` : '')),
    'card-week': tiles.then((t) => t['card-week']), 'card-eta': tiles.then((t) => t['card-eta']), 'card-wg': usage.then((d) => cardWeighedKv(d.last_weighed)),
    'card-calib': cardCalibHtml(s), 'card-usage': usage.then((d) => cardRecentHtml(s, d)), 'card-photo': sphotoAsk(s),
    'card-moves': usage.then(cardMovesHtml),
    'card-chart': usage.then(() => 'ready') };
  const failed = /** @type {Record<string, string>} */ ({ 'card-used': '–', 'card-week': '–', 'card-eta': '–' }); // without an answer the place stays empty
  return { usage, html: Object.fromEntries(Object.entries(asked).map(([id, p]) => [id, p.catch(() => failed[id] || '')])) };
}
/**
 * The chart is drawn into its place once the log is there.
 * @param {Spool} s
 * @param {Promise<any>} usage
 * @returns {void}
 */
function cardPlaceChart(s, usage) {
  const box = $('#card-chart');
  usage.then((d) => { if (box) histChartMount(box, s, d); }, () => { if (box) box.innerHTML = ''; });
}
/**
 * What was not there in time is filled in where it belongs; the window stays put, so that no button moves.
 * @param {Spool} s
 * @param {Object<string, Promise<string>>} asked
 * @param {Object<string, string>} there what had arrived when the card opened
 * @returns {void}
 */
function cardPlaceLate(s, asked, there) {
  const late = Object.keys(asked).filter((id) => there[id] === undefined && id !== 'card-chart');
  if (!late.length && there['card-chart']) return;
  formPinTop();
  for (const id of late) {
    const box = $(`#${id}`);
    if (box) asked[id].then((html) => {
      box.innerHTML = html;
      if (id === 'card-photo') sphotoWire(s, box);
    });
  }
}

/**
 * Change the spool, show a notice, reload the inventory (errors as a notice)
 * @param {Spool} s
 * @param {Object<string, (string|boolean|null)>} body changed fields
 * @param {string} msg notice after saving
 * @returns {Promise<void>}
 */
async function cardUpdateSpoolFromCard(s, body, msg) {
  try {
    if (!await spoolStill(s, spoolDone(body))) return;
    await api('PUT', `spools/${s.id}`, body);
    toast(msg);
    await stockRefresh();
  } catch (e) { fail(e); }
}
// Buttons of the spool card; what is missing here (weighing, status, editing) is handled by spoolAction
const CARD_ACTIONS = {
  label: (s) => cardPrintLabels([s.id]),
  place: (s) => cardPlaceDialog(s),
  nfc: (s) => cardShowNfc(s),
  sort: (s) => varietyEdit(s),
  usage: (s) => cardShowSpoolUsage(s, false, () => cardShow(s)),
  deduct: (s) => remainingEdit(s, stockRefresh, 'used'),
  drylog: (s) => dryingShowLog(s),
  calib: (s) => calibDialog(s),
  heavierUndo: (s) => cardHeavierAnswer(s, { remaining_g: s.heavier_from }, 'Alter Rest wieder eingetragen'),
  heavierOk: (s) => cardHeavierAnswer(s, { heavier_from: null }, 'Gespeichert'),
  ams: (s) => amsPlaceIn(s),
  /** Change whether the sample is on a spool, then show the card with the new values. @param {any} s spool @returns {Promise<void>} */
  reel: (s) => spoolReelDialog(s, () => cardShow(state.spools.find((x) => x.id === s.id) || s)),
  unpack: (s) => cardUpdateSpoolFromCard(s, { sealed: false, unpacked_at: today() }, 'Ausgepackt. Ab jetzt zählt die Zeit fürs Trocknen'),
  seal: (s) => cardUpdateSpoolFromCard(s, { sealed: true, unpacked_at: null }, 'Als eingeschweißt markiert'),
  lot: (s) => stockToolShowLot(s),
  dryer: (s) => stockToolDryerDialog([s]),
  lend: (s) => stockToolLendDialog(s),
  lendback: (s) => cardUpdateSpoolFromCard(s, { lent_to: null, lent_at: null, lent_until: null }, 'Zurück im Lager'),
  /**
   * Open the variety's price history in the inventory tools.
   * @param {any} s spool
   * @returns {void}
   */
  prices: (s) => {
    store.set('lpPriceKey', `${s.manufacturer}|${s.material}|${s.color || ''}`);
    stockToolTab = 'prices';
    location.hash = '#stock-tools?t=prices';
  },
  airin: (s) => cardUpdateSpoolFromCard(s, { airtight_since: today() }, 'Luftdicht verpackt. Die Zeit fürs Trocknen pausiert'),
  airout: (s) => cardUpdateSpoolFromCard(s, { airtight_since: null }, 'Ausgepackt. Die Zeit fürs Trocknen läuft weiter'),
  /** Assign a lid: same dialog as after opening a spool. @param {any} s spool @returns {void} */
  cap: (s) => { spoolOfferCap(s, false); },
  /** Detach the lid from the spool. @param {any} s spool @returns {Promise<boolean>} */
  uncap: (s) => spoolUncap(s),
};
/** Delete the spool; it asks first, and with „no“ the card stays as it was. @param {Spool} s @returns {Promise<void>} */
async function cardDelete(s) {
  try { if (await formDeleteRecord('spools', s, stockRefresh)) formModal.close(); } catch (e) { fail(e); }
}
/**
 * Executes a button of the spool card; passes unknown ones on to spoolAction.
 * @param {Spool} s
 * @param {string} act data-card of the button
 * @returns {Promise<void>}
 */
async function cardAction(s, act) {
  if (act === 'delete') return cardDelete(s);
  formModal.close();
  const handler = CARD_ACTIONS[act];
  if (handler) { await handler(s); return; }
  // spool may have come from elsewhere (scanned lid) – spoolAction looks it up in state.spools
  if (!state.spools.find((x) => x.id === s.id)) state.spools.push(s);
  await spoolAction(s.id, act, s); // the button stays locked until the booking is done
}
/** Counts the calls of cardShow: only the latest one opens its window */
let cardTurn = 0;
/**
 * Quick view of a spool (e.g. after scanning a lid) with all actions. It waits a moment for the extras, so that it opens with them.
 * @param {Spool} s
 * @returns {Promise<void>}
 */
async function cardShow(s) {
  const turn = ++cardTurn, page = location.hash, before = formModal.firstElementChild;
  const { usage, html: asked } = cardAsk(s), there = /** @type {Record<string, string>} */ ({});
  for (const [id, p] of Object.entries(asked)) p.then((html) => { there[id] = html; });
  await waitShort(Object.values(asked));
  // meanwhile: tapped again, gone to another page or another window opened – then this card is no longer wanted
  if (turn !== cardTurn || location.hash !== page || (formModal.open && formModal.firstElementChild !== before)) return;
  formOpenModal({
    title: s.cap_no ? `Deckel ${s.cap_no}` : 'Rolle',
    body: cardHtml(s, there),
    submitLabel: 'Fertig', cancelLabel: 'Schließen',
    onSubmit() {},
  });
  if (there['card-photo']) sphotoWire(s, $('#card-photo'));
  cardPlaceChart(s, usage);
  cardPlaceLate(s, asked, there);
  $$('#modal [data-card]').forEach((b) => b.addEventListener('click', lockedClick(() => cardAction(s, b.dataset.card))));
}

/**
 * Name of a spool in the usage list: lid, otherwise location (AMS slot, shelf), otherwise purchase date –
 * so spools of the same age can be told apart
 * @param {AppSpoolUsage} d
 * @param {number} id spool ID
 * @returns {string} empty if the spool is missing
 */
function cardSpoolUsageLabel(d, id) {
  const x = d.spools.find((y) => y.id === id); if (!x) return '';
  const l = state.spools.find((y) => y.id === id);
  if (x.cap_no) return `Deckel ${x.cap_no}`;
  if (x.status !== 'empty' && l && l.location) return l.location;
  return x.purchase_date ? `${x.status === 'empty' ? 'Leere Rolle' : 'Rolle'} vom ${fmtDate(x.purchase_date)}` : `Rolle ${x.id}`;
}
/**
 * Short info of a spool in the selection: status, remaining weight, purchase date.
 * @param {Spool} x spool from AppSpoolUsage.spools
 * @returns {string}
 */
function cardSpoolUsageInfo(x) {
  const l = state.spools.find((y) => y.id === x.id);
  if (x.status === 'empty') return 'empty';
  const ri = l && stockRemainingInfo(l);
  const rest = ri ? `${fmtNum(ri.g, 0)} g` : '';
  return [x.status === 'new' ? 'neu' : '', rest, x.purchase_date && (x.cap_no || (l && l.location)) ? `vom ${fmtDate(x.purchase_date)}` : ''].filter(Boolean).join(' · ');
}
/**
 * one row: print (with grams and cost) or correction/empty; with all spools, with the spool's name
 * @param {AppSpoolUsageRow} x
 * @param {AppSpoolUsageCtx} ctx
 * @returns {string} HTML
 */
function cardSpoolUsageRowHtml(x, ctx) {
  const which = !ctx.pick && ctx.multi ? ` · ${esc(cardSpoolUsageLabel(ctx.d, x.spool_id))}` : '';
  if (x.kind === 'print') {
    return `<div class="item"><span class="grow"><b>${esc(x.name)}</b>
      ${x.unrated ? ' <span class="pill opened">noch nicht bewertet</span>' : x.mark ? ` ${printGramsMarkPill(x)}`
        : x.success ? '' : ' <span class="pill bad">fehlgeschlagen</span>'}
        <div class="line2">${fmtDate(x.date)}${x.project ? ` · ${iconHtml('projects')} ${esc(x.project)}` : ''}${which}</div></span>
        <span data-css="text-align:right"><b>${fmtNum(x.grams, 1)} g</b>${x.cost ? `<div class="small muted">${fmtEur(x.cost)}</div>` : ''}</span></div>`;
  }
  return `<div class="item"><span class="grow muted">${x.kind === 'empty' ? 'Als leer markiert' : 'Gewogen / korrigiert'}
        <div class="line2">${fmtDate(x.date)}${which}</div></span>
        <span class="muted">${x.grams > 0 ? '+' : ''}${fmtNum(x.grams, 1)} g</span></div>`;
}
/**
 * Summary and bookings of the selected spool (or of all spools of the variety).
 * @param {AppSpoolUsageCtx} ctx
 * @returns {string} HTML
 */
function cardSpoolUsageListHtml(ctx) {
  const { d, s, pick } = ctx;
  const rows = d.rows.filter((x) => !pick || x.spool_id === pick);
  const prints = rows.filter((x) => x.kind === 'print');
  const g = prints.reduce((a, x) => a + (x.grams || 0), 0);
  const sp = pick && state.spools.find((y) => y.id === pick);
  const summary = prints.length ? `${prints.length} ${prints.length === 1 ? 'Druck' : 'Drucke'} · zusammen <b>${fmtNum(g, 1)} g</b>` : pick
    ? 'Mit dieser Rolle wurde noch nichts gedruckt.' : 'Noch keine Drucke mit dieser Farbe gebucht.';
  return `<p class="muted small" data-css="margin-top:0">${summary}
      ${sp && pick !== s.id ? ` · <button type="button" class="linkbtn" data-open-sp="${pick}">Rolle öffnen</button>` : ''}</p>
      ${rows.length ? `<div class="card">${rows.map((x) => cardSpoolUsageRowHtml(x, ctx)).join('')}</div>` : ''}`;
}
/**
 * Selection buttons for the spools; only if the variety has several spools.
 * @param {AppSpoolUsageCtx} ctx
 * @param {Spool[]} spools sorted
 * @param {boolean} sortWide show all spools of the variety
 * @returns {string} HTML
 */
function cardSpoolUsagePickerHtml(ctx, spools, sortWide) {
  if (!ctx.multi) return '';
  return `<div class="muted small" data-css="margin:0 0 4px">Rolle wählen</div>
      <div class="chips wrap" id="uw-pick"><button type="button" class="chip${ctx.pick ? '' : ' on'}" data-pick="0">Alle ${spools.length} Rollen</button>${spools.map((x) =>
        `<button type="button" class="chip${ctx.pick === x.id ? ' on' : ''}" data-pick="${x.id}">${esc(cardSpoolUsageLabel(ctx.d, x.id))}${x.id === ctx.s.id && !sortWide
          ? ' (diese)' : ''}<small>${esc(cardSpoolUsageInfo(x))}</small></button>`).join('')}</div>`;
}
/** Attaches spool selection and open-spool to the usage window. @param {AppSpoolUsageCtx} ctx @returns {void} */
function cardWireSpoolUsage(ctx) {
  /** Click on a spool opens its card. */
  const wireOpen = () => $$('#modal [data-open-sp]').forEach((b) => b.addEventListener('click', () => {
    const sp = state.spools.find((y) => y.id === Number(b.dataset.openSp));
    formModal.close();
    if (sp) cardShow(sp);
  }));
  wireOpen();
  const pk = $('#uw-pick');
  if (!pk) return;
  pk.addEventListener('click', (e) => {
    /** @type {HTMLElement} */
    const b = /** @type {HTMLElement} */ (e.target).closest('[data-pick]'); if (!b) return;
    ctx.pick = Number(b.dataset.pick);
    $$('[data-pick]', pk).forEach((x) => x.classList.toggle('on', x === b));
    $('#uw-list').innerHTML = cardSpoolUsageListHtml(ctx);
    wireOpen();
  });
}
/**
 * Usage history: which prints took how much from this spool (or from all spools of the variety)?
 * @param {Spool} s
 * @param {boolean} [sortWide]  show all spools of the variety; each single spool can be selected at the top
 * @param {(function(): void)|null} [back]  back button reopens this window
 * @returns {Promise<void>}
 */
async function cardShowSpoolUsage(s, sortWide = false, back = null) {
  let d;
  try { d = await api('GET', `spoolusage/${s.id}?sort=1`); } catch (e) {
    fail(e);
    return;
  }
  // sort spools: in use first, then new, empty ones last; within each by purchase date
  const spools = d.spools.slice().sort((a, b) => (SPOOL_STATUS_ORDER[a.status] ?? 1) - (SPOOL_STATUS_ORDER[b.status] ?? 1) || String(a.purchase_date || '').localeCompare(String(
    b.purchase_date || '')) || a.id - b.id);
  const multi = spools.length > 1;
  const ctx = { d, s, multi, pick: sortWide && multi ? 0 : s.id }; // pick 0 = all spools
  formOpenModal({
    title: `Verbrauch: ${stockSpoolTitle(s)}`,
    body: `${cardSpoolUsagePickerHtml(ctx, spools, sortWide)}
      <div id="uw-list">${cardSpoolUsageListHtml(ctx)}</div>`,
    submitLabel: back ? 'Zurück' : 'Fertig', cancelLabel: 'Schließen', onSubmit() { if (back) setTimeout(back, 0); },
  });
  cardWireSpoolUsage(ctx);
}

/**
 * NFC sticker: link to write (e.g. with the NFC Tools app). On the lid → lid link,
 * which stays valid when the lid moves to a new spool; otherwise link directly to the spool.
 * @param {Spool} s
 * @returns {void}
 */
function cardShowNfc(s) {
  const base = qrBase();
  const link = s.cap_no ? `${base}/R/${s.cap_no}` : `${base}/S/${s.id}`;
  formOpenModal({
    title: 'NFC-Aufkleber beschreiben',
    body: cardAppNfcBodyHtml(s, link),
    submitLabel: 'Fertig', cancelLabel: 'Schließen', onSubmit() {},
  });
  cardAppWireNfc(s, link);
}
/**
 * Instructions and buttons in the write-NFC-sticker window.
 * @param {Spool} s
 * @param {string} link  address that goes onto the sticker
 * @returns {string} HTML
 */
function cardAppNfcBodyHtml(s, link) {
  return `<p data-css="margin-top:0">${s.cap_no
    ? `Für den Aufkleber am <b>Deckel ${esc(s.cap_no)}</b>. Der Link bleibt gültig, auch wenn der Deckel später auf eine andere Rolle kommt. Beschreibe jeden Aufkleber nur
      einmal.` : 'Diese Rolle hat keinen Deckel. ' +
        'Der Link führt direkt zu ihr.'}</p>
      <div class="info-box" data-css="display:flex;gap:8px;align-items:center"><code class="grow" id="nfc-url" data-css="word-break:break-all">${esc(link)}</code>
        <button type="button" class="btn sm" id="nfc-copy">Kopieren</button></div>
      <ol class="small" data-css="padding-left:18px;margin-bottom:0">
        <li>App <b>NFC Tools</b> öffnen (Android/iPhone, kostenlos) → <i>Schreiben</i> → <i>Datensatz hinzufügen</i> → <i>URL/URI</i>.</li>
        <li>Link einfügen, <i>Schreiben</i> antippen, Handy an den Aufkleber halten.</li>
        <li><b>Kein</b> „Schreibschutz/Lock“ wählen: Sonst lässt sich der Aufkleber nie wieder ändern.</li>
      </ol>
      ${nfcAvailable() ? '<button type="button" class="btn primary block" id="nfc-write" data-css="margin-bottom:8px">' + iconHtml('nfc') + ' Direkt beschreiben</button>' : ''}
      <p class="muted small">Danach öffnet das Antippen mit dem Handy diese Rolle. NTAG213/215 reichen; für heiß getrocknete Rollen hitzefeste Tags nehmen.</p>
      ${nfcAvailable() ? `<button type="button" class="btn block" id="nfc-opt">${iconHtml('labels')} Als OpenPrintTag beschreiben (Filamentdaten)</button>
        <button type="button" class="btn block" id="nfc-osp" data-css="margin-top:6px">${iconHtml('labels')} Als OpenSpool beschreiben (Material, Farbe, Temperatur)</button>` :
          ''}`;
}
/** Attach buttons in the NFC window: write directly, OpenPrintTag/OpenSpool, copy link. @param {Spool} s @param {string} link @returns {void} */
function cardAppWireNfc(s, link) {
  if ($('#nfc-write')) $('#nfc-write').addEventListener('click', () => {
    formModal.close();
    nfcWriteDialog(link, s.cap_no ? `am Deckel ${s.cap_no}` : '');
  });
  if ($('#nfc-opt')) $('#nfc-opt').addEventListener('click', () => {
    formModal.close();
    nfcWriteOpenPrintTag(s).catch(fail);
  });
  if ($('#nfc-osp')) $('#nfc-osp').addEventListener('click', () => {
    formModal.close();
    nfcWriteOpenSpool(s).catch(fail);
  });
  $('#nfc-copy').addEventListener('click', async () => {
    try { await navigator.clipboard.writeText(link); toast('Link kopiert'); }
    catch {
      const r = document.createRange();
      r.selectNodeContents($('#nfc-url'));
      getSelection().removeAllRanges();
      getSelection().addRange(r);
      toast(
      'Link markiert, jetzt kopieren'); }
  });
}
/**
 * Print paper labels of spools on the label printer or through the print page
 * @param {number[]} ids spool IDs
 * @returns {void}
 */
function cardPrintLabels(ids) {
  // with a network label printer: first ask where to (label-printers.js); otherwise straight to the print dialog
  if (labelPrinterReady()) { labelPrinterPrintUrls(ids.map((id) => cardLabelImage('spool', id)), () => cardPrintLabelsDialog(ids)); return; }
  cardPrintLabelsDialog(ids);
}
/**
 * Image of one label for the label printer. The layout chosen on the labels page ("Aufbau") counts here too.
 * @param {'spool'|'print'} kind
 * @param {number} id
 * @returns {string} address
 */
function cardLabelImage(kind, id) {
  const layout = store.get('labelLayout', 'standard');
  if (layout === 'standard') return kind === 'spool' ? `/api/labels/label.svg?id=${id}` : `/api/labels/part.svg?id=${id}`;
  const format = encodeURIComponent(store.get('labelFormat', '62x29'));
  return `/api/labels/item.svg?kind=${kind}&id=${id}&format=${format}&layout=${encodeURIComponent(layout)}`;
}
/**
 * Open the print page with the labels: the paper chosen last on this device, to be changed there.
 * @param {'spool'|'print'} kind spools or finished parts
 * @param {number[]} ids
 * @returns {void}
 */
function cardOpenLabelSheet(kind, ids) {
  const format = encodeURIComponent(store.get('labelFormat', '62x29'));
  const layout = encodeURIComponent(store.get('labelLayout', 'standard'));
  if (!window.open(`/api/labels/sheet.html?kind=${kind}&format=${format}&layout=${layout}&ids=${ids.join(',')}`, '_blank')) toast('Pop-up blockiert, im Browser erlauben');
}
/** Print spool labels via the browser's print dialog. @param {number[]} ids spool IDs @returns {void} */
function cardPrintLabelsDialog(ids) { cardOpenLabelSheet('spool', ids); }
/**
 * Open the print dialog in the new window as soon as the images are loaded. Runs from the main window,
 * because the content security policy (CSP) does not allow inline code in the print window.
 * @param {Window} w print window
 * @param {number} [delay=300] wait time in ms after loading
 * @returns {void}
 */
function cardPrintWhenReady(w, delay = 300) {
  // print window is its own document: transfer style settings (data-css) once here, wait for images and style files
  // applyDataCss is set by early.js (window.applyDataCss) – in the new window no data-css settings apply otherwise
  applyDataCss(w.document);
  /** Waits until an image has loaded (or failed); if already done, immediately. */
  const wait = (el, done) => new Promise((r) => {
    if (done) r(); else {
      el.addEventListener('load', r);
      el.addEventListener('error', r);
    }
  });
  const imgs = [...w.document.images].map((i) => wait(i, i.complete));
  const css = /** @type {HTMLStyleElement[]} */ ([...w.document.querySelectorAll('link[rel="stylesheet"]')]).map((l) => wait(l, !!l.sheet));
  Promise.all([...imgs, ...css])
    .then(() => setTimeout(() => { try { w.focus(); w.print(); } catch { /* window closed meanwhile – nothing to print */ } }, delay));
}
/**
 * Label for the finished part (feature part_label)
 * @param {number[]} ids IDs for /api/labels/part.svg
 * @returns {void}
 */
function cardPrintPartLabels(ids) {
  if (labelPrinterReady()) { labelPrinterPrintUrls(ids.map((id) => cardLabelImage('print', id)), () => cardPrintPartLabelsDialog(ids)); return; }
  cardPrintPartLabelsDialog(ids);
}
/** Print part labels via the browser's print dialog. @param {number[]} ids @returns {void} */
function cardPrintPartLabelsDialog(ids) { cardOpenLabelSheet('print', ids); }
/**
 * Spool opened via QR /S/<id> (label without lid)
 * @param {URLSearchParams|null} qs ?id=<spool ID>
 * @returns {Promise<void>}
 */
async function renderSpool(qs) {
  await renderStock();
  const id = Number(qs && qs.get('id'));
  history.replaceState(null, '', '#stock');
  const s = state.spools.find((x) => x.id === id);
  if (s) cardShow(s); else if (id) toast(`Rolle ${id} nicht gefunden`);
}
/**
 * Lid scanned: show spool or (free lid) assign a spool
 * @param {number} no lid number
 * @returns {Promise<void>}
 */
async function cardOpenCap(no) {
  const c = await api('GET', `caps/${no}`);
  if (c.spool) return cardShow(c.spool);
  cardPickSpoolForCap(no, c.last);
}
/**
 * Choice of which spool a free lid goes onto (with search).
 * @param {number} no lid number
 * @param {Spool|null} [last=null] spool the lid was last on
 * @returns {void}
 */
function cardPickSpoolForCap(no, last = null) {
  const cand = state.spools.filter((s) => s.status !== 'empty').sort((a, b) => Number(!!a.cap_no) - Number(!!b.cap_no) || sortAZ(stockSpoolTitle(a), stockSpoolTitle(b)));
  /** Option entry of a spool. */
  const row = (s) => `<button type="button" class="item pick" data-pick="${s.id}" data-q="${
    esc(spoolPickText(s))}">${spoolDot(s, 'sm')}
      <span class="grow"><b>${esc(stockSpoolTitle(s))}</b><div class="line2">${esc([SPOOL_STATUS[s.status], pfSpoolWhere(s)].filter(Boolean).join(' · '))}</div></span></button>`;
  formOpenModal({
    title: `Deckel ${no} zuordnen`,
    body: `<p class="muted small" data-css="margin-top:0">${last ? `Steckte zuletzt auf <b>${esc(stockSpoolTitle(
      last))}</b> (verbraucht). ` : 'Dieser Deckel ist noch keiner Rolle zugeordnet. '}Wähle die Rolle, auf die er kommt.</p>
      <input class="search" type="search" id="cap-q" aria-label="Rolle suchen" placeholder="Suchen: Farbe, Hersteller, Material …" data-css="width:100%;margin-bottom:8px">
      <div class="card" id="cap-list" data-css="max-height:50vh;overflow:auto">${cand.map(row).join('') || '<div class="empty">Keine Rollen im Lager</div>'}</div>`,
    submitLabel: 'Schließen', cancelLabel: 'Abbrechen',
    onSubmit() {},
  });
  scanWirePickSearch('#cap-q', '#cap-list [data-pick]');
  $$('#cap-list [data-pick]').forEach((b) => b.addEventListener('click', lockedClick(() => cardAppAssignCap(no, cand.find((x) => x.id === Number(b.dataset.pick))))));
}
/**
 * Assign a lid to a spool – after confirmation if it already has one or the lid is not heat-resistant.
 * @param {number} no  lid number
 * @param {Spool} s
 * @returns {Promise<void>}
 */
async function cardAppAssignCap(no, s) {
  if (s.cap_no && !confirm(`${stockSpoolTitle(s)} hat schon Deckel ${s.cap_no}. Durch Deckel ${no} ersetzen?`)) return;
  const close = formOwnWindow();
  try {
    if (no < HEAT_CAP_FIRST_NO && stockHotDry(s.material, state.settings.hot_dry_materials) && !spoolConfirmColdCap(s.material, no)) return;
    const r = await api('POST', `caps/${no}/assign`, { spool_id: s.id });
    const own = close();
    toast(`Deckel ${no} → ${stockSpoolTitle(s)}`);
    await stockRefresh();
    if (own) cardShow(r.spool);
  } catch (e) { fail(e); }
}
