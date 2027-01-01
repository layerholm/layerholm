'use strict';
/*
 * Layerholm – record the remaining weight of a spool (scale, subtract empty spool, quick buttons) and what happens after "used up":
 * show stock, offer shopping list and empty spools.
 */
// Prefix: remaining – global names in this file start with remaining… or REMAINING_… (tools/global-names.mjs checks this)

/* ---------- Remaining weight ---------- */
const REMAINING_TARE_TOLERANCE_G = 5;  // scale and empty-spool value may differ by this much
const REMAINING_OVERFULL_FACTOR = 1.1; // more than 110 % of a full spool is probably a typo
/**
 * "Verbrauch abziehen" of the dialog; not when a spool is taken back, there is nothing to subtract from.
 * @param {Spool} s
 * @param {number|null} current
 * @returns {string} HTML
 */
const remainingUsedFieldHtml = (s, current) => (s.takeBack ? '' : `<label class="field">Verbrauch abziehen (g)<input type="text" ${QUANTITY_ATTRS} name="used"
    autocomplete="off" placeholder="z. B. 120"${current === null ? ' disabled' : ''}></label>`);
/** Note at the end of the dialog. @param {Spool} s @param {number} full grams of a full spool @returns {string} HTML */
const remainingNoteHtml = (s, full) => {
  const size = `Volle Rolle: ${fmtNum(full, 0)} g Filament. „Rest“ ist ohne Spule.`;
  const text = s.takeBack ? `Die App kennt den Rest dieser Rolle nicht mehr. Trag ein, wie viel noch drauf ist. Ohne Angabe kommt die Rolle
    ohne Restgewicht zurück. ${size}` : `${size} Alle Felder leer = Messwert löschen.`;
  return `<p class="full muted small" data-css="margin:0">${text}</p>`;
};
/**
 * Content of the remaining weight dialog: scale with spool, empty spool if any, consumption, new remainder and quick buttons.
 * @param {Spool} s
 * @param {AppRestCtx} options
 * @returns {string} HTML
 */
function remainingEditHtml(s, { r, tare, current, full }) {
  const tareInfo = tare ? `minus Leerspule ${fmtNum(tare.g, 0)} g${tare.src === 'Rolle' ? ' (eigener Wert dieser Rolle)' : ` (${esc(tare.src)})`}` : `Leerspule von ${esc(
    s.manufacturer)} noch unbekannt →`;
  return `
      <div class="info-box">${spoolDot(s)}
        <span class="grow"><b>${esc(s.manufacturer)} ${esc(s.material)}</b> · ${esc(s.color || 'ohne Farbe')}${s.location
            ? `<br><span class="muted small">${iconHtml('pin')} ${esc(stockPlaceName(s))}</span>` : ''}
          ${r ? `${stockRemainingBar(r)}<span class="rest-txt ${r.cls}">${fmtNum(r.g, 0)} g · ${fmtPct(r.pct)}</span>` : '<br><span class="muted small">Noch kein Messwert</span>'}
        </span></div>
      <div class="form-grid">
        <label class="field${tare ? ' full' : ''}">Mit Spule gewogen (g)<input type="text" ${QUANTITY_ATTRS} name="gross" autocomplete="off" placeholder="${tare
          ? `Waage-Anzeige, z. B. ${fmtNum((current ?? full) + tare.g, 0)}` : 'Waage-Anzeige'}">
          <small class="muted" data-gross-info>${tareInfo}</small></label>
        ${tare ? '' : `<label class="field">Leere Spule wiegt (g)<input type="text" ${QUANTITY_ATTRS} name="tare" autocomplete="off" placeholder="z. B. 250">
          <small class="muted">Wiege einmal eine leere ${esc(s.manufacturer)}-Spule. Die App merkt sich den Wert für alle ${esc(s.manufacturer)}-Rollen</small></label>`}
        ${remainingUsedFieldHtml(s, current)}
        <label class="field${s.takeBack ? ' full' : ''}">${s.takeBack ? 'oder Rest (g)' : 'oder neuer Rest (g)'}
          <input type="text" ${QUANTITY_ATTRS} name="rest" autocomplete="off" placeholder="${current ?? ''}"></label>
        ${current !== null ? `<div class="full chips" data-css="padding:0">${REMAINING_QUICK_STEPS.map((n) =>
          `<button type="button" class="chip" data-sub="${n}">− ${n} g</button>`).join('')}</div>` : ''}
        ${remainingNoteHtml(s, full)}
      </div>`;
}
/**
 * Empty-spool weight given here for the first time → remember it for the manufacturer
 * @param {Spool} s
 * @param {string} tareText Entered empty-spool weight
 * @param {AppRestCtx} ctx Receives the new value in ctx.tare
 * @returns {Promise<void>}
 */
async function remainingLearnTare(s, tareText, ctx) {
  ctx.tare = { g: Math.round(parseNum(tareText)), src: s.manufacturer };
  ctx.newTare = true;
  await api('PUT', 'spool_tare', { items: [{ manufacturer: s.manufacturer, weight_g: s.weight_g || DEFAULT_SPOOL_G, grams: ctx.tare.g }] });
  state.tare = await api('GET', 'spool_tare');
}
/**
 * Asks back when more is entered than fits on the spool (usually a typo, 5000 instead of 500).
 * @param {number} g entered remainder
 * @param {number} full grams of a full spool
 * @returns {boolean} true = fits or confirmed
 */
const remainingFits = (g, full) => g <= full * REMAINING_OVERFULL_FACTOR
  || confirm(`Auf die Rolle passen ${fmtNum(full, 0)} g, du trägst ${fmtNum(g, 0)} g ein. Stimmt das?`);
/**
 * The same question for the edit window: only for a new roll or when remainder or spool weight were changed. "Richtige Rolle?" belongs to
 * weighing: here the user opened this very roll, and a clash with another device asks its own question.
 * @param {Object<string, any>} rec previous record
 * @param {boolean} isNew new record
 * @param {Object<string, any>} data form values
 * @returns {boolean} false = cancelled, the window stays open
 */
function remainingFitsForm(rec, isNew, data) {
  if (String(data.remaining_g ?? '').trim() === '') return true;
  const g = parseNum(data.remaining_g), full = parseNum(data.weight_g) || DEFAULT_SPOOL_G;
  const unchanged = !isNew && g === Number(rec.remaining_g) && full === (Number(rec.weight_g) || DEFAULT_SPOOL_G);
  return unchanged || remainingFits(g, full);
}
/**
 * Remainder from "weighed with spool"; undefined = cancelled
 * @param {number} gross Scale reading with spool (g)
 * @param {AppRestCtx} options tare must be set
 * @returns {number|undefined}
 */
function remainingFromGross(gross, { tare, full }) {
  const g = Math.max(0, Math.round(gross - tare.g));
  if (gross < tare.g - REMAINING_TARE_TOLERANCE_G && !confirm(`${fmtNum(gross, 0)} g ist weniger als die leere Spule (${fmtNum(tare.g,
    0)} g). Trotzdem als leer speichern?`)) return undefined;
  return remainingFits(g, full) ? g : undefined;
}
/**
 * Question before a remainder that is much above the last known one is saved.
 * @param {number} more grams above it, 0 = nothing to ask
 * @returns {boolean} true = save
 */
const remainingHeavierOk = (more) => !more || !feat('tidy_hints') || confirm(`Das sind ${fmtNum(more, 0)} g mehr als vorher. Richtige Rolle?`);
/**
 * The question for the weighing window: not for a refill and not right after a new empty-spool weight.
 * @param {Spool} s
 * @param {number|null} g new remainder
 * @param {AppRestCtx} ctx
 * @returns {boolean} true = save
 */
const remainingPlausible = (s, g, ctx) => g === null || Boolean(s.takeBack || s.refill || ctx.newTare) || remainingHeavierOk(weighHeavierBy(s.remaining_g, g, ctx.full));
/**
 * New remaining weight from the form (scale, consumption or directly entered remainder).
 * @param {Spool} s
 * @param {Object<string, string>} d Form values
 * @param {AppRestCtx} ctx
 * @returns {Promise<number|null|undefined>} Grams; null = delete the measured value; undefined = cancel, dialog stays open
 */
async function remainingGramsFromForm(s, d, ctx) {
  if ([d.used, d.gross, d.rest, d.tare].some((v) => typeof typedNumber(v) === 'string')) { toast('Gewicht als Zahl angeben'); return undefined; }
  const used = parseNum(d.used);
  const gross = parseNum(d.gross);
  if (!ctx.tare && parseNum(d.tare) > 0) await remainingLearnTare(s, d.tare, ctx);
  else if (!ctx.tare && gross > 0) { toast('Erst das Gewicht der leeren Spule eintragen'); return undefined; }
  if (ctx.tare && gross > 0) return remainingFromGross(gross, ctx);
  if (used > 0 && ctx.current !== null) return Math.max(0, Math.round(ctx.current - used));
  if (String(d.rest || '').trim() === '') return null;
  const rest = Math.max(0, Math.round(parseNum(d.rest)));
  return remainingFits(rest, ctx.full) ? rest : undefined;
}
/**
 * Confirmation after saving the remaining weight.
 * @param {number|null} g New remainder (null = deleted)
 * @param {string|undefined} status New status
 * @returns {string}
 */
const remainingSavedText = (g, status) => (g === null ? 'Messwert gelöscht' : status === 'empty' ? 'Als verbraucht markiert' : `Rest: ${fmtNum(g, 0)} g${status === 'opened'
  ? ' · angebrochen' : ''}`);
/**
 * A measured value (or emptying all fields) replaces whatever was booked while the window was open: ask first.
 * @param {Object<string, string>} d Form values
 * @param {number|null} shown remainder the window was opened with
 * @param {{ g: number }|null|undefined} now remainder of now
 * @returns {boolean} false = keep the window open
 */
function remainingMeasuredStands(d, shown, now) {
  const measured = parseNum(d.gross) > 0 || !(parseNum(d.used) > 0);
  if (!measured || shown === null || !now || now.g === shown) return true;
  return confirm(`Der Rest hat sich inzwischen anderswo geändert, er steht jetzt bei ${fmtNum(now.g, 0)} g. Deinen Wert trotzdem speichern?`);
}
/**
 * Read the spool again before saving: a consumption is taken off the remainder of now, not off the one the window was opened with.
 * @param {Spool} s takes over what the server holds now
 * @param {Object<string, string>} d Form values
 * @param {AppRestCtx} ctx its remainder follows
 * @returns {Promise<boolean>} false = save nothing, the window stays open
 */
async function remainingFresh(s, d, ctx) {
  const now = await formChangesTapRead(s, () => api('GET', `spools/${s.id}`));
  if (!now) { toast('Diese Rolle gibt es nicht mehr.'); return false; }
  const usedUp = now.status === 'empty' && s.status !== 'empty';
  const r = stockRemainingInfo(now);
  if (parseNum(d.used) > 0 && !(parseNum(d.gross) > 0) && ctx.current !== null && !r) {
    toast(usedUp ? 'Die Rolle ist inzwischen als verbraucht gebucht.' : 'Der Rest ist inzwischen unbekannt. Trag ihn direkt ein.');
    return false;
  }
  if (usedUp && !confirm('Die Rolle ist inzwischen als verbraucht gebucht. Mit deinem Restgewicht zurück ins Lager?')) return false;
  if (!usedUp && !remainingMeasuredStands(d, ctx.current, r)) return false;
  if (ctx.current !== null) ctx.current = r ? r.g : null;
  Object.assign(s, now);
  return true;
}
/**
 * Save the remaining weight, adjust the status if needed and ask follow-up questions (rebuy, lid); false = dialog stays open.
 * @param {Spool} s
 * @param {Object<string, string>} d Form values
 * @param {AppRestCtx} ctx
 * @param {function(): (void|Promise<void>)} after redraw afterwards
 * @returns {Promise<false|void>}
 */
async function remainingSave(s, d, ctx, after) {
  if (!s.takeBack && !await remainingFresh(s, d, ctx)) return false;
  const g = await remainingGramsFromForm(s, d, ctx);
  if (g === undefined || !remainingPlausible(s, g, ctx)) return false;
  const body = { remaining_g: g, ...(s.takeBack ? { status: 'opened' } : {}) };
  if (g === 0) {
    if (!confirm('Restgewicht 0 g. Rolle als verbraucht markieren?')) return false;
    body.status = 'empty';
  }
  const saved = await undoable('PUT', `spools/${s.id}`, s.takeBack ? { ...body, _if_status: 'empty' } : body); // the server decides: still new?
  const opened = s.status === 'new' && saved.status === 'opened';
  if (body.status === 'empty' && !s.takeBack) undoChange(remainingSavedText(g, 'empty'), saved.undo);
  else toast(s.takeBack && g === null ? 'Zurück im Lager' : remainingSavedText(g, opened ? 'opened' : body.status));
  await after();
  if (body.status === 'empty') setTimeout(() => remainingAskReorder(s), 50);
  if (opened) setTimeout(() => spoolOfferCap(s), 50);
}
const REMAINING_NEXT_QUESTION_MS = 50; // the next question only after this one has closed
/**
 * After the scale has stored a remainder of about 0 g: the same question as on the booking ways.
 * @param {number} spoolId
 * @param {number} g stored remainder
 * @returns {Promise<void>}
 */
async function remainingOfferEmpty(spoolId, g) {
  if (g > REMAINING_TARE_TOLERANCE_G) return;
  const s = (await api('GET', 'spools')).find((x) => x.id === spoolId);
  if (!s || s.status === 'empty' || !confirm(`Restgewicht ${fmtNum(g, 0)} g. Rolle als verbraucht markieren?`)) return;
  const saved = await undoable('PUT', `spools/${spoolId}`, { status: 'empty' });
  undoChange('Als verbraucht markiert', saved.undo);
  setTimeout(() => remainingAskReorder(s), REMAINING_NEXT_QUESTION_MS);
}
/**
 * Note below "weighed with spool": calculate the result right away
 * @param {Spool} s
 * @param {number} grossG Scale reading (g)
 * @param {number} tareG Empty spool (g)
 * @param {AppTare|null} tare
 * @returns {string}
 */
function remainingGrossInfoText(s, grossG, tareG, tare) {
  if (!tare && !(tareG > 0)) return grossG > 0 ? 'Gewicht der leeren Spule eintragen →' : `Leerspule von ${s.manufacturer} noch unbekannt →`;
  if (grossG > 0) return `= ${fmtNum(Math.max(0, grossG - tareG), 0)} g Filament (minus Leerspule ${fmtNum(tareG, 0)} g)`;
  return `minus Leerspule ${fmtNum(tareG, 0)} g${tare && tare.src === 'Rolle' ? ' (eigener Wert dieser Rolle)' : tare ? ` (${tare.src})` : ''}`;
}
/**
 * Input field in the remaining weight dialog.
 * @param {string} name used, rest, gross or tare
 * @returns {HTMLInputElement}
 */
const remainingFormField = (name) => inputEl(`#modal input[name=${name}]`);
/** Quick buttons "− n g" add to the "consumption" field and clear the other fields. @returns {void} */
function remainingWireQuickSteps() {
  $$('#modal [data-sub]').forEach((b) => b.addEventListener('click', () => {
    const f = remainingFormField('used');
    f.value = numberText(parseNum(f.value) + Number(b.dataset.sub));
    remainingFormField('rest').value = '';
    remainingFormField('gross').value = '';
  }));
}
/**
 * Wire up the fields in the remaining weight dialog: quick buttons, mutual clearing, result display, focus.
 * @param {Spool} s
 * @param {AppRestCtx} ctx
 * @returns {void}
 */
function remainingWireEdit(s, ctx, first) {
  const field = remainingFormField;
  remainingWireQuickSteps();
  /** @type {HTMLInputElement[]} */ ($$('#modal input[name=used], #modal input[name=rest]')).forEach((i) => i.addEventListener('input', () => { if (i.value) field(
    'gross').value = ''; }));
  // Gross field: show the result right away, clear the other fields
  const totalInput = field('gross'), tareInput = field('tare');
  /** Show the result from the gross weight and clear the other fields. */
  const showTotal = () => {
    const v = parseNum(totalInput.value);
    const t = ctx.tare ? ctx.tare.g : parseNum(tareInput && tareInput.value);
    $('#modal [data-gross-info]').textContent = remainingGrossInfoText(s, v, t, ctx.tare);
    if (v > 0) {
      field('rest').value = '';
      const u = field('used');
      if (u) u.value = '';
    }
  };
  totalInput.addEventListener('input', showTotal);
  if (tareInput) tareInput.addEventListener('input', showTotal);
  const usedInput = field('used');
  const usable = usedInput && !usedInput.disabled, wanted = first === 'used' && usable ? usedInput : ctx.tare ? totalInput : null;
  const focusTarget = wanted || (usable ? usedInput : field('rest'));
  setTimeout(() => focusTarget.focus(), FOCUS_DELAY_MS);
}
/**
 * Adjust the remaining weight quickly: weigh (with spool), subtract consumption or enter a new value.
 * @param {Spool} s
 * @param {function(): (void|Promise<void>)} [after]  after saving (default: reload stock)
 * @param {'used'} [first] the field to start in (the card button „Verbrauch abziehen“)
 * @returns {void}
 */
function remainingEdit(s, after = stockRefresh, first) {
  const r = stockRemainingInfo(s);
  const ctx = { r, tare: tareOf(s), current: r ? r.g : null, full: s.weight_g || DEFAULT_SPOOL_G };
  formOpenModal({
    title: s.takeBack ? 'Zurückholen' : 'Restgewicht',
    body: remainingEditHtml(s, ctx),
    submitLabel: s.takeBack ? 'Zurückholen' : 'Speichern',
    onSubmit: (d) => remainingSave(s, d, ctx, after),
  });
  remainingWireEdit(s, ctx, first);
}

/* ---------- After "used up": show stock, offer shopping list and empty spools ---------- */
/** Find the entry of this variety on the shopping list. @param {Spool} s @returns {Promise<AppShopItem|null|undefined>} */
async function remainingReorderShoppingEntry(s) {
  try {
    return (await api('GET', 'shopping')).find((x) => x.kind === 'spool' && (x.manufacturer || '') === s.manufacturer && (x.material || '') === s.material && (x.color || '') === (
      s.color || ''));
  } catch { return null; /* without the list lookup: then just without the "already on it" note */ }
}
/**
 * Empty spools to book (refills have no own spool – the server frees the reusable spool by itself)
 * @param {Spool} s
 * @returns {Promise<{ empties: AppEmptySpool[]|null, booked: boolean }>}
 */
async function remainingReorderEmptySpools(s) {
  if (!feat('empty_spools') || s.refill || isSampleSize(s.weight_g)) return { empties: null, booked: false };
  try {
    const r = await api('GET', `emptyspools?spool=${s.id}`);
    return { empties: r.items, booked: !!r.booked };
  } catch { return { empties: null, booked: false }; /* empty spools not reachable: just omit the box */ }
}
/**
 * Box "book empty spool to the empty spools?" with matching empty spool varieties first.
 * @param {Spool} s
 * @param {AppEmptySpool[]|null} empties
 * @param {boolean} booked Already booked
 * @returns {string} HTML
 */
function remainingReorderEmptyBoxHtml(s, empties, booked) {
  if (s.reel_id > 0) return '<div class="small muted" data-css="margin-top:10px">' + iconHtml('empty-spool') + ' Die Spule ist zurück im Leerspulen-Lager.</div>';
  if (booked) return '<div class="small muted" data-css="margin-top:10px">' + iconHtml('empty-spool') + ' Die leere Spule ist schon bei den Leerspulen gebucht.</div>';
  if (!empties) return '';
  const size = s.weight_g || DEFAULT_SPOOL_G;
  const fitting = empties.filter((e) => fdbLooseKey(e.manufacturer) === fdbLooseKey(s.manufacturer) && e.size_g === size);
  return `<div class="card card-pad small" data-css="margin-top:10px" id="es-box"><b>${iconHtml('empty-spool')} Leere Spule zu den Leerspulen buchen?</b>
      <div class="btn-row" data-css="margin-top:6px;flex-wrap:wrap"><select
        id="es-sort" aria-label="Leerspule">${fitting.map((e) => `<option value="${e.id}">${e.count} da · ${esc(e.manufacturer)} · ${
        esc(e.name)}</option>`).join('')}
        <option value="">neu: ${esc(s.manufacturer)} · Leerspule ${fmtWeight(size)}</option>
        ${empties.filter((e) => !fitting.includes(e)).map((e) => `<option value="${e.id}">${esc(e.manufacturer)} · ${esc(e.name)} (${fmtWeight(
          e.size_g)})</option>`).join('')}</select>
        <button type="button" class="btn sm" id="es-book">Ja, buchen</button><button type="button" class="btn sm" id="es-no">Nein, weggeworfen</button></div></div>`;
}
/**
 * Box "weigh empty spool?" so the app learns the empty weight of this spool type (only with feature "learn_empty_weight").
 * @param {Spool} s The spool just used up
 * @returns {string} HTML, empty without the feature
 */
function remainingReorderTareLearnHtml(s) {
  if (!feat('learn_empty_weight') || isSampleSize(s.weight_g)) return '';
  const t = tareOf(s);
  return `<div class="card card-pad small" data-css="margin-top:10px"><b>${
    iconHtml('balance')} Leere Spule wiegen?</b> <span class="muted">Dann kennt die App das Leergewicht für ${esc(
    s.manufacturer)} ${fmtWeight(s.weight_g || DEFAULT_SPOOL_G)}${t ? ` (bisher ${fmtNum(t.g)} g, ${esc(t.src)})` : ''}.</span>
        <div class="btn-row" data-css="margin-top:6px"><input type="text" inputmode="numeric" id="tare-learn" aria-label="Gewicht der leeren Spule in Gramm" placeholder="Gramm"
        data-css="width:7em">` +
          `<button type="button" class="btn sm" id="tare-learn-save">Merken</button></div></div>`;
}
/**
 * Sentence about the remaining stock of the variety.
 * @param {number} left Number of spools of this variety in stock
 * @returns {string} HTML
 */
const remainingReorderStockText = (left) => (left === 0 ? 'Davon ist <b>keine Rolle mehr</b> im Lager.' : left === 1
  ? 'Davon ist nur noch <b>1 Rolle</b> im Lager.' : `Davon sind noch <b>${left} Rollen</b> im Lager.`);
/**
 * Content of the "spool used up" dialog: stock, quantity/price for the shopping list, empty spool boxes.
 * @param {Spool} s
 * @param {number} left Spools of this variety in stock
 * @param {AppShopItem|null|undefined} onList Existing entry on the shopping list
 * @param {string} emptyBox HTML of the empty spool box
 * @returns {string} HTML
 */
function remainingReorderHtml(s, left, onList, emptyBox) {
  return `
      <div class="info-box">${spoolDot(s)}
        <span class="grow"><b>${esc(s.manufacturer)} ${esc(s.material)}</b><br>${esc(s.color || 'ohne Farbe')}</span>
        <span class="count ${stockTrafficLightClass(left, null)}">${left}</span></div>
      <p data-css="margin:0 0 12px">${remainingReorderStockText(left)}
      ${onList ? `<br><span class="muted small">Steht schon auf dem Einkaufszettel (${onList.qty}×).</span>` : ''}</p>
      <div class="form-grid">
        <label class="field">Anzahl<input type="number" inputmode="numeric" name="qty" value="1" min="1"></label>
        <label class="field">Preis (€) <small class="muted">optional</small><input type="text" inputmode="decimal" name="price" placeholder="0,00"></label>
        ${feat('purchase_vat') ? vatFieldHtml({}) : ''}
      </div>
      ${remainingReorderTareLearnHtml(s)}
      ${emptyBox}`;
}
/** Buttons in the "spool used up" dialog: book/discard empty spool and remember the empty weight. @param {Spool} s @returns {void} */
function remainingWireReorder(s) {
  $('#es-book')?.addEventListener('click', lockedClick(async () => {
    try {
      const r = await api('POST', 'emptyspools/from-spool', { spool_id: s.id, empty_id: inputValue('#es-sort') || null });
      $('#es-box').innerHTML = `✓ Leerspule gebucht. Jetzt ${r.count} × ${esc(r.manufacturer)} · ${esc(r.name)}`;
    } catch (e) { fail(e); }
  }));
  $('#es-no')?.addEventListener('click', () => { $('#es-box').innerHTML = '<span class="muted">Nicht gebucht.</span>'; });
  const remember = buttonEl('#tare-learn-save');
  remember?.addEventListener('click', async () => {
    const g = Math.round(parseNum(inputValue('#tare-learn')));
    if (!(g > TARE_MIN_G && g < TARE_MAX_G)) { toast('Gewicht der leeren Spule in Gramm eintragen (z. B. 235)'); return; }
    await withBusy(remember, async () => {
      await api('PUT', 'spool_tare', { items: [{ manufacturer: s.manufacturer, weight_g: s.weight_g || DEFAULT_SPOOL_G, grams: g }] });
      try { state.tare = await api('GET', 'spool_tare'); } catch { /* it is saved – the list loads next time */ }
      remember.textContent = '✓ gemerkt';
    }, '…', { staysBlocked: true });
  });
}
/**
 * After "used up": show the variety's remaining stock, offer the shopping list, book or weigh the empty spool.
 * @param {Spool} s  The spool just used up
 * @returns {Promise<void>}
 */
async function remainingAskReorder(s) {
  for (const x of state.spools) if (x.id === s.id) x.status = 'empty'; // the list may be older than the answer to "used up?"
  const same = (x) => x.manufacturer === s.manufacturer && x.material === s.material && (x.color || '') === (s.color || '');
  const left = state.spools.filter((x) => stockIsStock(x) && same(x)).length;
  const onList = await remainingReorderShoppingEntry(s);
  const { empties, booked } = await remainingReorderEmptySpools(s);
  formOpenModal({
    title: 'Rolle verbraucht',
    body: remainingReorderHtml(s, left, onList, remainingReorderEmptyBoxHtml(s, empties, booked)),
    submitLabel: onList ? 'Noch einmal hinzufügen' : 'Auf Einkaufszettel',
    cancelLabel: 'Nein danke',
    /**
     * Put a spool of the same variety on the shopping list.
     * @param {Object<string, any>} d Form values (qty, price)
     * @returns {Promise<void>}
     */
    async onSubmit(d) {
      await api('POST', 'shopping', { kind: 'spool', manufacturer: s.manufacturer, material: s.material, color: s.color, qty: d.qty, price: d.price || null,
        ...('vat_mode' in d && { vat_mode: d.vat_mode, vat_pct: d.vat_pct }) });
      toast('Auf den Einkaufszettel gesetzt');
      purchaseUpdateShopBadge();
    },
  });
  remainingWireReorder(s);
}
