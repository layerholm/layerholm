'use strict';
/*
 * Layerholm – one spool in the storage list: draw the row (remaining weight, packaging, hints), change status (open,
 * used up, dried) and assign a QR cap.
 */
// Prefix: spool – global names in this file start with spool… or SPOOL_… (tools/global-names.mjs checks this)

/** Remaining-weight line of a spool (new spool without a measurement = "full") @param {Spool} s @param {AppRestInfo} r @returns {string} */
function spoolRemainingText(s, r) {
  return s.status === 'new' && s.remaining_g == null ? `voll${stockMeterTxt(s, r.g)}` : `${fmtNum(r.g, 0)} g · ${r.pct} %${stockMeterTxt(s, r.g)}`;
}
/**
 * Remaining-weight line as a button; opened without a measurement: link to enter one.
 * @param {Spool} s
 * @param {AppRestInfo|null} r
 * @returns {string} HTML
 */
function spoolRowRemainingHtml(s, r) {
  if (r) return `<button class="rest-line" data-act="rest" data-id="${s.id}">${stockRemainingBar(r)}<span class="rest-txt ${r.cls}">${spoolRemainingText(s, r)}</span></button>`;
  return s.status === 'opened' ? `<button class="linkbtn" data-act="rest" data-id="${s.id}">+ Restgewicht eintragen</button>` : '';
}
/**
 * small badges after the price: refill, shrink-wrapped/airtight, lent
 * @param {Spool} s
 * @returns {string} HTML
 */
function spoolRowPackHtml(s) {
  const refill = s.refill ? ' <span class="pill" title="Refill ohne eigene Spule">' + iconHtml('reuse') + ' Refill</span>' : '';
  const pack = stockIsSealed(s) ? ' <span class="pill new" title="Noch eingeschweißt" role="img" aria-label="Noch eingeschweißt">' + iconHtml('lock') + '</span>'
    : stockIsAirtight(s) ? ` <span class="pill new" title="Luftdicht verpackt seit ${fmtDate(String(s.airtight_since).slice(0,
      10))}. Die Zeit fürs Trocknen pausiert">${iconHtml('airtight')} luftdicht</span>` : '';
  const lent = pfSpoolLent(s) ? ` <span class="pill" title="${esc(pfSpoolLent(s))}">${iconHtml('lend')} ${esc(s.lent_to)}</span>` : '';
  return refill + pack + lent + spoolWeighHtml(s) + spoolReelBadgeHtml(s);
}
/* ---------- Samples and refills: no spool of their own, but they can be on one from the empty spools ---------- */
/** Can this roll be put on a spool from the empty spools (sample or refill, stock of empty spools switched on)? @param {Spool} s @returns {boolean} */
const spoolReelPossible = (s) => feat('empty_spools') && !viewerOnly() && s.status !== 'empty' && (isSampleSize(s.weight_g) || !!s.refill);
/**
 * Sample still to be asked about at its first use (opened or in the AMS, no answer and no own empty weight)? A refill gets its spool from the server.
 * @param {Spool} s
 * @returns {boolean}
 */
const spoolReelOpen = (s) => spoolReelPossible(s) && isSampleSize(s.weight_g) && s.reel_id == null && !(Number(s.tare_g) > 0) && (s.status === 'opened' || !!s.ams_unit_id);
/** "On a spool?" badge: the question stays here after ways without the dialog (scale, printer, chip, bulk change). @param {Spool} s @returns {string} HTML */
function spoolReelBadgeHtml(s) {
  return spoolReelOpen(s) ? ` <button class="pill bad" data-act="reel" data-id="${s.id}" title="Liegt die Probe auf einer Leerspule?">${
    iconHtml('empty-spool')} Auf Spule?</button>` : '';
}
/**
 * Ask whether the sample is on a spool, if that is still open. Waits for a window that is in use.
 * @param {number} id roll
 * @param {() => void} [then] called afterwards, also if there was nothing to ask
 * @returns {Promise<void>}
 */
async function spoolAskReel(id, then) {
  /** Try again once the window in use is closed. @returns {void} */
  const later = () => { formAfterClose(() => setTimeout(() => spoolAskReel(id, then), 0)); };
  if (formModal.open) { later(); return; }
  try {
    const s = await api('GET', `spools/${id}`);
    if (formModal.open) { later(); return; }
    if (spoolReelOpen(s)) await spoolReelDialog(s, then); else then?.();
  } catch (e) { fail(e); }
}
/** Is there a spool to choose, or one the roll is already on? @param {Spool} s @param {AppEmptySpool[]} spools @returns {boolean} */
const spoolReelChoice = (s, spools) => spools.length > 0 || s.reel_id > 0;
/**
 * Content of "on an empty spool?": the spools in stock and the empty weight, or the note that there is none.
 * @param {Spool} s
 * @param {AppEmptySpool[]} spools varieties that can be chosen
 * @returns {string} HTML
 */
function spoolReelHtml(s, spools) {
  const choice = spoolReelChoice(s, spools) ? `<label class="field">Welche Leerspule?<select name="reel">${spools.map((e) => `<option value="${e.id}"${e.id === s.reel_id
    ? ' selected' : ''}>${e.count} da · ${esc(e.manufacturer)} · ${esc(e.name)}</option>`).join('')}${formKeptOption(s.reel_id || '', spools.map((e) => e.id),
      'gelöschte Leerspule')}</select></label>
      <label class="field" data-css="margin-top:10px">Leere Spule wiegt (g)<input type="text" ${QUANTITY_ATTRS} name="tare" autocomplete="off"></label>
      <button type="button" class="btn block" id="reel-no" data-css="margin-top:10px">Nein, ohne Spule</button>`
    : '<p>Im <a href="#empty-spools">Leerspulen-Lager</a> liegt gerade keine Spule.</p>';
  return `<div class="info-box">${spoolDot(s)}<span class="grow"><b>${esc(stockSpoolTitle(s))}</b></span></div>
    <p class="muted small">${isSampleSize(s.weight_g) ? 'Eine Probe kommt ohne Spule. Hast du sie auf eine leere Spule gewickelt,'
    : 'Ein Refill kommt ohne Spule. Wähl die Spule, auf der er liegt, dann'} rechnet die App deren Gewicht beim Wiegen ab.
      Ist das Filament verbraucht, kommt die Spule zurück ins Lager.</p>${choice}`;
}
/** What lies on the spool, for titles and messages. @param {Spool} s @returns {string} */
const spoolReelNoun = (s) => (isSampleSize(s.weight_g) ? 'die Probe' : 'der Refill');
/** Save the answer and redraw the page behind the window. @param {Spool} s @param {number} reel 0 = no spool @param {number|null} tare @returns {Promise<void>} */
async function spoolReelSave(s, reel, tare) {
  await api('PUT', `spools/${s.id}`, { reel_id: reel, tare_g: tare });
  toast(reel ? 'Leerspule eingetragen' : 'Ohne Spule eingetragen');
  if (location.hash.startsWith('#stock')) await stockRefresh(); else if (location.hash.startsWith('#ams')) await renderAms();
}
/**
 * The window "is the sample on an empty spool?" (also to change the answer later).
 * @param {Spool} s
 * @param {() => void} [then] called when the window closes
 * @returns {Promise<void>}
 */
async function spoolReelDialog(s, then) {
  const [{ items }] = await Promise.all([api('GET', 'emptyspools'), loadSuggest()]);
  const spools = items.filter((e) => e.count > 0 || e.id === s.reel_id);
  formOpenModal({ title: `Liegt ${spoolReelNoun(s)} auf einer Leerspule?`, body: spoolReelHtml(s, spools),
    submitLabel: spoolReelChoice(s, spools) ? 'Ja, auf diese Spule' : 'Nein, ohne Spule', cancelLabel: 'Später',
    /** Put the sample on the chosen spool. @param {Record<string, string>} d form values @returns {Promise<false|void>} */
    async onSubmit(d) {
      if (!spoolReelChoice(s, spools)) return spoolReelSave(s, 0, null);
      if (!(parseNum(d.tare) > 0)) { toast('Gewicht der leeren Spule eintragen'); return false; }
      return spoolReelSave(s, Number(d.reel), Math.round(parseNum(d.tare)));
    } });
  if (then) formAfterClose(() => setTimeout(then, 0));
  if (spoolReelChoice(s, spools)) spoolReelWire(s, spools);
}
/** Fill in the empty weight of the chosen spool and wire "no spool". @param {Spool} s @param {AppEmptySpool[]} spools @returns {void} */
function spoolReelWire(s, spools) {
  const select = /** @type {HTMLSelectElement} */ ($('#modal select[name=reel]'));
  /** Empty weight: the one of this roll for its spool, otherwise what the app knows about the variety. @returns {void} */
  const fill = () => {
    const e = spools.find((x) => x.id === Number(select.value)); // missing: the deleted spool the roll is still on
    const known = Number(select.value) === s.reel_id && s.tare_g ? Number(s.tare_g) : e && (e.tare_g || tareOf({ manufacturer: e.manufacturer, weight_g: e.size_g })?.g);
    inputEl('#modal input[name=tare]').value = known ? numberText(known) : '';
  };
  select.addEventListener('change', fill);
  fill();
  $('#reel-no').addEventListener('click', lockedClick(async () => {
    const close = formOwnWindow();
    try { await spoolReelSave(s, 0, null); close(); } catch (e) { fail(e); }
  }));
}
/**
 * "Please weigh" badge: a print could not deduct everything because the spool was already empty according to the app (button opens the remaining weight).
 * @param {Spool} s
 * @returns {string} HTML
 */
function spoolWeighHtml(s) {
  if (!(Number(s.weigh_g) > 0) || s.status === 'empty') return '';
  return ` <button class="pill bad" data-act="rest" data-id="${s.id}" title="Laut App leer, der Drucker zog aber weiter: ${fmtNum(s.weigh_g, 0)} g ` +
    `nicht abgebucht. Rolle wiegen und den Rest eintragen.">${iconHtml('balance')} wiegen</button>`;
}
/**
 * List price, drying button and empty prediction
 * @param {Spool} s
 * @returns {string} HTML
 */
function spoolRowHintsHtml(s) {
  const listP = s.price && s.list_price > s.price + PRICE_EPSILON ? ` <s class="muted small" title="Listenpreis ohne Rabatt">${fmtEur(s.list_price)}</s>` : '';
  const wet = stockNeedsDrying(s) ? ` <button class="pill wet" data-act="dry" data-id="${s.id}" title="Als heute getrocknet markieren">${iconHtml('drop')} trocknen</button>` : '';
  const fc = s.status !== 'empty' && state.forecast ? state.forecast[s.id] : null;
  const soon = fc && fc.days <= FORECAST_SOON_DAYS ? ` <span class="pill opened" title="Aus dem Verbrauch der letzten Wochen (${fmtNum(fc.per_week_g,
    0)} g/Woche)">${iconHtml('waiting')} leer ${stockFcTxt(fc)}</span>` : '';
  return listP + wet + soon;
}
/** Where the spool is and what else tells it apart; the place stands first. @param {Spool} s @returns {string} HTML */
function spoolRowInfoHtml(s) {
  const place = stockPlaceName(s);
  const info = [fmtDate(s.purchase_date), s.shop, s.weight_g && s.weight_g !== DEFAULT_SPOOL_G ? fmtWeight(s.weight_g, 2) : '', s.cap_no ? `Deckel ${s.cap_no}` : '',
    xfText('spool', s.extra)].filter(Boolean).join(' · ');
  return `${place ? `<b class="spool-place">${esc(place + binsSuffix(s))}</b> · ` : ''}${esc(info)}${s.notes ? ` · <i>${esc(s.notes)}</i>` : ''}`;
}
/**
 * One spool as a row in the storage list.
 * @param {Spool} s
 * @param {boolean} [named] with color, material and maker (a line-up without groups)
 * @returns {string} HTML
 */
function spoolRowHtml(s, named = false) {
  const next = SPOOL_NEXT_ACTION[s.status];
  const scale = s.status !== 'empty'
    ? `<button class="icon-btn" data-act="rest" data-id="${s.id}" aria-label="Restgewicht anpassen" title="Restgewicht anpassen">${iconCaption(ICON.scale, 'Rest')}</button>` : '';
  return `
    <div class="item${stockSel.has(s.id) ? ' sel' : ''}">
      ${stockSelMode ? `<input type="checkbox" class="sel-chk" data-sel="${s.id}"${stockSel.has(s.id) ? ' checked' : ''} aria-label="Rolle auswählen">` : ''}
      <span class="grow spool-open" data-act="card" data-id="${s.id}" role="button" tabindex="0" title="Alles zu dieser Rolle">
        ${named ? `<div class="spool-name">${dot(s.color, 'sm', spoolHex(s) || '', s.more_colors)} <b>${esc(s.color || 'ohne Farbe')}</b> <span class="muted">${esc(
          [s.material, s.manufacturer].filter(Boolean).join(' · '))}</span></div>` : ''}
        ${spoolRowRemainingHtml(s, stockRemainingInfo(s))}
        <div class="line2">${spoolRowInfoHtml(s)}</div>
        <div class="line1">${spoolPill(s)} <span class="price">${fmtItemPrice(s.price)}</span>${spoolRowPackHtml(s)}${spoolRowHintsHtml(s)}</div>
      </span>
      <span class="spool-buttons"><button class="btn sm" data-act="${next[0]}" data-id="${s.id}">${next[1]}</button>
      ${scale}
      <button class="icon-btn" data-act="card" data-id="${s.id}" aria-label="Rollenkarte öffnen (Wiegen, Bearbeiten, Deckel …)" title="Rollenkarte">${ICON.more}</button></span>
    </div>`;
}

/** What another device can change on a spool that a one-tap button must not write over. */
const SPOOL_WATCH = ['status', 'remaining_g', 'location', 'ams_unit_id', 'ams_slot', 'sealed', 'airtight_since', 'dried_at', 'lent_to', 'cap_no'];
/** Caption and value of a changed field for the question; the slot shows as the location. */
const SPOOL_SHOWN = {
  status: ['Status', (v) => SPOOL_STATUS[v]], remaining_g: ['Rest', (v) => (v === null || v === undefined ? 'volle Rolle' : `${fmtNum(v, 0)} g`)],
  location: ['Lagerort', (v) => v || 'ohne Lagerort'], sealed: ['Folie', (v) => (v ? 'steckt noch drin' : 'ist runter')],
  airtight_since: ['Luftdicht', (v) => (v ? `seit ${fmtDate(v)}` : 'nein')], dried_at: ['Getrocknet', (v) => (v ? fmtDate(v) : 'nie')],
  lent_to: ['Verliehen an', (v) => v || 'niemanden'], cap_no: ['Deckel', (v) => v || 'nicht mehr drauf'],
};
/** One line per changed field. @param {any} seen @param {any} now @param {string[]} fields @returns {string[]} */
function spoolChangedLines(seen, now, fields) {
  const keys = formChangesDiffers(seen, now, fields).map((k) => (k.startsWith('ams_') ? 'location' : k));
  return [...new Set(keys)].map((k) => `• ${SPOOL_SHOWN[k][0]}: jetzt ${SPOOL_SHOWN[k][1](now[k])}`);
}
/** Is what the body asks for already so? The first field decides. @param {Object<string, any>} body @returns {(x: any) => boolean} */
function spoolDone(body) {
  const [k, v] = Object.entries(body)[0];
  return (x) => (k === 'status' || k === 'dried_at' ? x[k] === v : Boolean(x[k]) === Boolean(v));
}
/**
 * Before a one-tap button writes: is the spool still as the page shows it?
 * @param {any} s spool as shown
 * @param {((x: any) => boolean)|null} done
 * @param {string[]} [fields]
 * @param {() => any} [redraw] shows the state of now when nothing is written
 * @returns {Promise<any>} the spool as it is now, null = write nothing
 */
function spoolStill(s, done, fields = SPOOL_WATCH, redraw = stockRefresh) {
  return formChangesTap(s, { load: () => api('GET', `spools/${s.id}`), lines: (seen, now) => spoolChangedLines(seen, now, fields), done: done || undefined, redraw });
}
/**
 * The same before several spools are written at once: one question for all of them.
 * @param {Spool[]} list as shown
 * @returns {Promise<boolean>} true = write
 */
async function spoolsStill(list) {
  const shown = { id: 0, list };
  /** The same spools as the server has them now (a deleted one counts as used up). */
  const load = async () => { const all = await api('GET', 'spools'); return { id: 0, list: list.map((s) => all.find((x) => x.id === s.id) || { ...s, status: 'empty' }) }; };
  /** Changed fields of all spools, each with its spool. */
  const lines = (seen, now) => now.list.flatMap((x, i) => spoolChangedLines(seen.list[i], x, SPOOL_WATCH).map((line) => `${line} (${stockSpoolTitle(x)})`));
  return !!await formChangesTap(shown, { load, lines, redraw: stockRefresh });
}

const SPOOL_STATUS_UNDO_TEXT = { empty: 'Als verbraucht markiert', opened: 'Angebrochen' };
/** Freshly opened: with a cap (or already in the AMS) offer the AMS right away, otherwise a cap first @param {Spool} s @returns {Promise<void>} */
async function spoolAfterOpened(s) {
  if ((await api('GET', `spools/${s.id}`)).status !== 'opened') return; // "Rückgängig" in the meantime
  if (!s.cap_no && !s.ams_unit_id && await spoolOfferCap(s)) return;
  if (!s.ams_unit_id) amsPlaceIn(s, { title: 'Angebrochen. Gleich ' + terms('in die Mehrfarb-Einheit') + ' legen?', cancel: 'Bleibt im Lager', offered: true });
}
/** Mark a spool as dried today after confirmation (with "undo"). @param {Spool} s @returns {Promise<void>} */
async function spoolMarkDried(s) {
  if (!confirm(`${stockSpoolTitle(s)} als heute getrocknet markieren?`)) return;
  if (!await spoolStill(s, spoolDone({ dried_at: today() }))) return;
  const saved = await undoable('PUT', `spools/${s.id}`, { dried_at: today() });
  undoChange('Als getrocknet markiert', saved.undo);
  return stockRefresh();
}
/**
 * "Zurückholen": state and remainder as before "used up". Without a stored remainder the app asks and does not guess.
 * @param {Spool} s used-up spool
 * @returns {Promise<void>}
 */
async function spoolTakeBack(s) {
  const [status, rest] = String(s.missing_prev || '').split('|');
  if (status !== 'new' && !(status === 'opened' && rest)) return remainingEdit({ ...s, status: 'opened', remaining_g: null, takeBack: true });
  const saved = await undoable('PUT', `spools/${s.id}`, { status, remaining_g: rest ? Number(rest) : null, _if_status: 'empty' });
  undoChange('Zurück im Lager', saved.undo);
  await stockRefresh();
}
/**
 * Change status (open, used up, take back) and ask the matching follow-up questions
 * @param {Spool} shown the spool as the page shows it
 * @param {'new'|'opened'|'empty'} status
 * @returns {Promise<void>}
 */
async function spoolChangeStatus(shown, status) {
  if (status === 'new' && shown.status === 'empty') return spoolTakeBack(shown); // the server checks "still used up" itself
  const s = await spoolStill(shown, spoolDone({ status }));
  if (!s) return;
  if (s.status === 'empty' && status !== 'empty') return spoolTakeBack(s);
  const saved = await undoable('PUT', `spools/${s.id}`, { status, ...(status === 'empty' && feat('empty_spools') ? { _empty_ask: true } : {}) });
  undoChange(SPOOL_STATUS_UNDO_TEXT[status] || 'Zurück im Lager', saved.undo);
  await stockRefresh();
  if (status === 'empty') await remainingAskReorder(s);
  if (status === 'opened') await spoolAskReel(s.id, () => spoolAfterOpened(s));
}
/**
 * Action on a spool from the list or the spool card.
 * @param {number} id
 * @param {string} act  card, edit, rest, reel or dry – otherwise a new status (new, opened, empty)
 * @param {Spool} [shown] the spool as the window shows it (the card), otherwise as the list has it
 * @returns {Promise<void>}
 */
async function spoolAction(id, act, shown) {
  const s = shown || state.spools.find((x) => x.id === id);
  if (!s) return;
  try {
    if (act === 'card') return cardShow(s);
    if (act === 'edit') return formEditRecord('spools', s, stockRefresh);
    if (act === 'rest') return remainingEdit(s);
    if (act === 'reel') return await spoolReelDialog(s);
    if (act === 'dry') return await spoolMarkDried(s);
    await spoolChangeStatus(s, /** @type {'new'|'opened'|'empty'} remaining actions are a new status */ (act));
  } catch (e) { fail(e); }
}

/**
 * Normal (PETG) caps warp during hot drying: ask first. true = assign anyway
 * @param {string} material Material
 * @param {number} no lid number
 * @returns {boolean}
 */
const spoolConfirmColdCap = (material, no) => confirm(
  `${material} wird heiß getrocknet. Deckel ${no} ist ein normaler (PETG-)Deckel und kann sich verziehen. Hitzefeste Deckel haben Nummern ab 901. Trotzdem zuordnen?`);
// the title is read when the window opens: the name of the unit is only known once the printers are loaded
const SPOOL_AMS_AFTER_CAP = { offered: true, cancel: 'Bleibt im Lager',
  /** @returns {string} */
  get title() { return 'Gleich ' + terms('in die Mehrfarb-Einheit') + ' legen?'; } };
/**
 * Content of "attach cap?": scan, type the number, hint on heat-resistant caps, into the AMS without a cap.
 * @param {Spool} s
 * @param {boolean} auto the app asks by itself (then with "don't ask again")
 * @returns {string} HTML
 */
function spoolOfferCapHtml(s, auto) {
  return `<div class="info-box">${spoolDot(s)}<span class="grow"><b>${esc(stockSpoolTitle(
    s))}</b><br><span class="muted small">${s.status === 'opened' ? 'ist angebrochen' : 'hat noch keinen Deckel'}</span></span></div>
      <p class="muted small">Ein Deckel ist ein gedruckter Stöpsel mit QR-Code für die Mitte der Rolle. Steck einen freien hinein und scanne ihn,
        dann findet die App genau diese Rolle wieder.</p>
      ${stockHotDry(s.material, state.settings.hot_dry_materials) ? `<div class="info-box small" data-css="display:block">${iconHtml('flame')} <b>${esc(
        s.material)}</b> wird heiß getrocknet. Nimm einen <b>hitzefesten Deckel (Nummer ab 901)</b>, normale PETG-Deckel verziehen sich.</div>` : ''}
      <button type="button" class="btn primary block" id="oc-scan">${iconHtml('camera')} Deckel scannen</button>
      <label class="field" data-css="margin-top:10px">oder Deckelnummer eintippen<input type="number" inputmode="numeric" name="no" min="1" placeholder="z. B. 12"></label>
      ${s.ams_unit_id ? '' : '<button type="button" class="btn block" id="oc-ams" data-leave data-css="margin-top:10px">' + iconHtml('ams') + ' Ohne Deckel '
        + terms('in die Mehrfarb-Einheit') + ' legen</button>'}
      ${auto ? '<button type="button" class="linkbtn" id="oc-never">Nicht mehr fragen</button>' : ''}`;
}
/**
 * Photograph the cap, read the number from the QR code (lid link) and assign it to the spool
 * @param {Spool} s
 * @param {(no: number) => void} [to] called after assigning; without a callback the window closes
 * @returns {Promise<void>}
 */
async function spoolScanCapForSpool(s, to) {
  const close = formOwnWindow();
  const f = await scanPickPhoto();
  if (!f) return;
  try {
    const txt = await scanReadQrFromFile(f);
    const link = parseQrLink(txt);
    const no = link?.kind === 'R' && /^\d+$/.test(link.value) ? link.value : null;
    if (!no) { toast(txt ? 'Das ist kein Deckel-Code' : 'Kein QR-Code erkannt. Näher heran, gut beleuchten'); return; }
    if (await spoolAssignCapTo(Number(no), s) === false) return;
    if (to) to(Number(no)); else close();
  } catch (e) { fail(e); }
}
/**
 * Detach the cap from the spool and refresh the storage.
 * @param {Spool} s spool with cap
 * @returns {Promise<boolean>} true = removed
 */
async function spoolUncap(s) {
  try {
    const now = await spoolStill(s, spoolDone({ cap_no: null }), ['cap_no']);
    if (!now) return false;
    await api('POST', `caps/${now.cap_no}/assign`, { spool_id: null });
    toast(`Deckel ${now.cap_no} ist frei`);
    await stockRefresh();
    return true;
  } catch (e) { fail(e); return false; }
}
/**
 * "QR cap" row in the edit window of an existing spool: number or "none", scan, type the number, remove.
 * @param {Spool} s
 * @returns {string} HTML
 */
function spoolCapRowHtml(s) {
  return `<div class="field full" id="cr-row"><span>QR-Deckel (mit NFC-Aufkleber)</span>
      <div class="btn-row" data-css="align-items:center"><b id="cr-cur" data-css="flex:1 0 auto">${s.cap_no ? `Deckel ${esc(s.cap_no)}` : 'keiner'}</b>
        <button type="button" class="btn sm" id="cr-scan" data-css="flex:0 0 auto;white-space:nowrap">${iconHtml('camera')} Scannen</button>
        <input type="number" inputmode="numeric" id="cr-no" placeholder="Nr." aria-label="Deckelnummer" data-css="width:5.5em;flex:0 0 auto">
        <button type="button" class="btn sm" id="cr-set">Zuordnen</button>
        <button type="button" class="btn sm" id="cr-off"${s.cap_no ? '' : ' hidden'}>Abnehmen</button></div></div>`;
}
/** Bring the "QR cap" row up to the spool's state. @param {Spool} s @returns {void} */
function spoolCapRowShow(s) {
  inputEl('#cr-cur').textContent = s.cap_no ? `Deckel ${s.cap_no}` : 'keiner';
  inputEl('#cr-off').hidden = !s.cap_no;
  inputEl('#cr-no').value = '';
}
/** Wire up the buttons of the "QR cap" row; follow-up questions come from spoolAssignCapTo. @param {Spool} s @returns {void} */
function spoolCapRowWire(s) {
  /** @param {number|null} no new number @returns {void} */
  const capSet = (no) => { s.cap_no = no; spoolCapRowShow(s); };
  /** Assign the typed number (with the follow-up questions of spoolAssignCapTo). @returns {Promise<void>} */
  const assign = async () => {
    const no = Number(inputEl('#cr-no').value);
    if (!(Number.isInteger(no) && no > 0)) { toast('Deckel scannen oder Nummer eintippen'); return; }
    try { if (await spoolAssignCapTo(no, s) !== false) capSet(no); } catch (e) { fail(e); }
  };
  $('#cr-scan').addEventListener('click', () => spoolScanCapForSpool(s, capSet));
  $('#cr-set').addEventListener('click', lockedClick(assign));
  // Enter in the number field assigns, but does not save the whole spool
  $('#cr-no').addEventListener('keydown', (ev) => { if (ev.key === 'Enter') { ev.preventDefault(); buttonEl('#cr-set').click(); } });
  $('#cr-off').addEventListener('click', lockedClick(async () => { if (s.cap_no && await spoolUncap(s)) capSet(null); }));
}
/**
 * Should the app ask about a lid by itself? Only where lids are really used (at least one made or stuck on) and nobody said "don't ask again" on this device.
 * @returns {Promise<boolean>}
 */
async function spoolCapsAsked() {
  if (!feat('qr') || store.get('capAskOff', false)) return false;
  const info = await api('GET', 'caps/info').catch(() => null); // view only or offline: no question
  return !!info && (info.caps.length > 0 || info.used > 0); // generated, or stuck on a roll
}
/**
 * Spool freshly opened and still without a cap: attach a free cap right away and assign it
 * @param {Spool|null|undefined} s
 * @param {boolean} [auto] the app asks by itself; false = someone tapped "Deckel zuordnen"
 * @returns {Promise<boolean>} true = the window is open
 */
async function spoolOfferCap(s, auto = true) {
  if (!s || s.cap_no || (auto && !await spoolCapsAsked())) return false;
  formOpenModal({
    title: 'Deckel aufstecken?',
    body: spoolOfferCapHtml(s, auto),
    submitLabel: 'Zuordnen', cancelLabel: 'Später',
    /**
     * Assign the scanned or typed cap to the spool, then sort it into the AMS if applicable.
     * @param {Object<string, any>} d form values (no)
     * @returns {Promise<any>} false = window stays open
     */
    async onSubmit(d) {
      const no = parseInt(d.no, 10);
      if (!(no > 0)) { toast('Deckel scannen oder Nummer eintippen'); return false; }
      const r = await spoolAssignCapTo(no, s);
      if (r !== false && !s.ams_unit_id) setTimeout(() => amsPlaceIn(s, SPOOL_AMS_AFTER_CAP), 300);
      return r;
    },
  });
  spoolOfferCapWire(s);
  return true;
}
/** Buttons in the "attach cap?" window. @param {Spool} s @returns {void} */
function spoolOfferCapWire(s) {
  $('#oc-ams')?.addEventListener('click', () => {
    formModal.close();
    amsPlaceIn(s);
  });
  $('#oc-scan').addEventListener('click', () => spoolScanCapForSpool(s));
  $('#oc-never')?.addEventListener('click', () => {
    store.set('capAskOff', true);
    formModal.close();
    toast('Die App fragt auf diesem Gerät nicht mehr nach Deckeln. Über die Rollenkarte ordnest du weiterhin Deckel zu.');
  });
}
/**
 * Assign a cap to a spool (with follow-up questions for a cap that is not generated, in use, or not heat-resistant).
 * @param {number} no  cap number
 * @param {Spool} s
 * @returns {Promise<false|void>} false = cancelled
 */
async function spoolAssignCapTo(no, s) {
  const c = await api('GET', `caps/${no}`);
  if (!c.printed && !confirm(`Deckel ${no} wurde noch nicht erzeugt. Trotzdem zuordnen?`)) return false;
  if (c.spool && c.spool.id !== s.id && !confirm(`Deckel ${no} steckt laut App auf ${stockSpoolTitle(c.spool)}. Auf diese Rolle umstecken?`)) return false;
  if (!c.heat && stockHotDry(s.material, c.hot_dry_materials) && !spoolConfirmColdCap(s.material, no)) return false;
  await api('POST', `caps/${no}/assign`, { spool_id: s.id });
  toast(`Deckel ${no} → ${stockSpoolTitle(s)}`);
  // redraw only the storage list if it is currently visible (not from AMS or inventory)
  if (/^#?(lager|deckel|fach|rolle)?(\?|$)/.test(location.hash)) await stockRefresh();
}
