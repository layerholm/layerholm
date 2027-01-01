'use strict';
/* Layerholm – live graphic "AMS → lines → print head" (SVG, slots, fill levels, drying, HMS messages,
   deviations app ↔ printer) and the buttons in it (set slot on the printer, assign Bambu chip, adopt AMS remainder;
   as click handlers on the whole document, because the live box is redrawn regularly). Also the spool graphic.
   Provides: lvLiveAmsHtml, lvSvgSignature, lvHead0, lvSpoolGfx, LV_… dimensions, lv… helper functions.
   Depends on: basics.js, pages.js, printer.js (printerIsPrintBusy, printerMatFits, printerKTxtOf, printerStatusHtml …); at runtime
   ams.js (amsIsBigSpool, renderAms), gfx.js (gfxAmsType, gfxOn), feature-switches.js.
   Classic script: all top-level names are global (other scripts use them) – do not rename. */
// Prefix: lv (lv = live view of the AMS) – global names of this file are called lv… or LV_… (tools/global-names.mjs checks this)

/* ---- Live graphic AMS → lines → print head ---- */
// Dimensions of the graphic (SVG units): width, height of one AMS row, radius of a spool
const LV_WIDTH = 360, LV_ROW_HEIGHT = 150, LV_SPOOL_RADIUS = 31;
const LV_SLOT_X0 = 60, LV_SLOT_SPACING = 80;   // x of the first spool, gap between spools
const LV_PAIR_OFFSET = 160;                    // second narrow unit (AMS HT, external) in the same row
const LV_BUS_DY = 140;                         // height of the collector line below the top edge of a row
const LV_STUB_DY = 132;                        // bottom edge of the label: from here each slot's connection runs to the collector line
const LV_LABEL_LINE = 11;                      // line spacing of the label below a spool
const LV_COL_GAP = 56;                         // gap between the grid columns (PC): room for the strands in between
const LV_GRID = { cellW: LV_WIDTH, gapX: LV_COL_GAP, gapY: 0 };
// Dimensions of the strands (see gfxAmsPathGeometry): to the right of a column the strand lies 13 units inside the cell, to the left 16 in front of it
const LV_PATH = { cellW: LV_WIDTH, gapX: LV_COL_GAP, right: LV_WIDTH - 13, left: -16, pad: 0, swDy: 18 };
const LV_HEAD_ROOM = 54;                       // switch and top edge of the print head below the rows
// from this window width on (like the PC rules in style.css) the units may stand side by side;
// the height like "max-height: 62vh" there; LV_FIT_EDGE_PX = margins of page and card while the box is not yet laid out
const LV_FIT_MIN_PX = 900, LV_FIT_HEIGHT_SHARE = 0.62, LV_FIT_EDGE_PX = 100;
// Remainder according to the AMS counts as deviating from max(50 g, 10 % of the spool weight)
const LV_REMAIN_DIFF_MIN_G = 50, LV_REMAIN_DIFF_SHARE = 0.1;

/** Is the printer a Bambu printer (without a value Bambu is assumed, as in the settings)? @param {PrinterLive} l @returns {boolean} */
const lvIsBambu = (l) => !l.printer || !l.printer.iface || l.printer.iface === 'bambu';
/**
 * What the printer reports about a slot as one name. A name that begins with the material ("PLA Basic") says it already.
 * @param {string} [type] material, e.g. "PLA"
 * @param {string} [name] product name, e.g. "PLA Basic"
 * @param {string} [separator]
 * @returns {string}
 */
function lvTrayLabel(type, name, separator = ' ') {
  const material = String(type || ''), product = String(name || '');
  const repeated = product.toLowerCase().startsWith(material.toLowerCase()) && !/^[a-z0-9]/i.test(product.slice(material.length));
  return (material && product && repeated ? [product] : [material, product].filter(Boolean)).join(separator);
}
/**
 * Space for the AMS drawing in screen pixels: width of the live box already shown (otherwise of the page), height limited as in
 * style.css. On a narrow screen null – then the units stand one below the other as before.
 * @returns {GfxAmsFit|null}
 */
function lvAmsFit() {
  if (typeof window === 'undefined' || !window.matchMedia || !window.matchMedia(`(min-width: ${LV_FIT_MIN_PX}px)`).matches) return null;
  const box = /** @type {HTMLElement|null} */ (document.querySelector('#ams-live-box .lv-gfx'));
  const w = box && box.clientWidth ? box.clientWidth : view ? view.clientWidth - LV_FIT_EDGE_PX : 0;
  return w > 0 ? { w, h: window.innerHeight * LV_FIT_HEIGHT_SHARE } : null;
}
/** What is still missing before the printer connects, and who enters it. @param {PrinterLive} l @returns {string} HTML */
function lvSetupHintHtml(l) {
  const where = jumpLinkHtml('Einstellungen › Drucker & ' + terms('Mehrfarb-Einheiten'), 'printer', lvIsBambu(l) ? 'code' : 'ip', l.printer ? l.printer.id : null);
  return `<p class="muted small" data-css="margin:6px 0 0">${byRole('Trag', 'Ein Admin trägt')} die Angaben unter ${where} ein.</p>`;
}
/**
 * Live AMS view (graphic with spools, lines and print head) for one printer.
 * @param {PrinterLive} l live state (printer/live)
 * @param {AmsUnitWithSlots[]} units AMS units of the app (for matching with the spools)
 * @param {GfxAmsFit|null} [fit] available space (default: measured); determines how many units stand side by side
 * @returns {string} HTML of the card
 */
function lvLiveAmsHtml(l, units, fit = lvAmsFit()) {
  if (!l || !l.enabled) return '';
  printerRefreshAmsK();
  if (l.status !== 'connected' || !l.ams.length) {
    return `<div class="card card-pad ams-live">${lvHead0(l)}${!l.configured
      ? lvSetupHintHtml(l) : ''}${lvNoSlotsNoteHtml(l, units)}${lvAppSlotsHtml(l, units)}</div>`;
  }
  const live = lvLiveContext(l, units, fit);
  const gfx = lvDrawUnits(live);
  let svg = lvAssembleSvg(live, gfx);
  // graphic view (settings › appearance): AMS 2 Pro / HT drawn with the real spools
  if (gfxOn()) svg = gfxAmsType(live.blocks, gfx.trayData, (b) => (live.twoNoz && b.extruder != null ? ` · → Düse ${gfxSideWord(b.extruder)}` : ''), gfx.nozInfo,
    live.sw, fit);
  return `<div class="card card-pad ams-live">${lvHead0(l)}${lvProgressHtml(l.print)}<div class="lv-gfx" data-sig="${lvSvgSignature(svg)}">${svg}</div>
    ${lvSummaryHtml(gfx.warnN)}
    <p class="small muted" data-css="margin:4px 0 0">Rolle antippen: wechseln, Rest anpassen, herausnehmen oder bearbeiten.</p>${lvHmsHtml(l)}${lvRemainDiffHtml(
      gfx.remainDiffs)}${lvRfidHtml(gfx.rfidNew)}${lvAmsPushHtml(gfx.amsPush, l.printer)}</div>`;
}
/** Sentence below the head while the printer is not reachable and the app knows no slots: why none are shown. @type {(l: PrinterLive, units: any[]) => string} */
const lvNoSlotsNoteHtml = (l, units) => (l.status === 'connected' || units.length ? ''
  : '<p class="muted small" data-css="margin:6px 0 0">Die Fächer erscheinen hier, sobald die App den Drucker erreicht.</p>');
/**
 * No drawing from the printer (not reachable, or it reports no multi-colour unit, e.g. Klipper with one spool): say so and show
 * the app's slots, so that the page does not contradict "1 von 4 Fächern belegt". Tapping a slot works as in the drawing.
 * @param {PrinterLive} l
 * @param {AmsUnitWithSlots[]} units AMS units of the app for this printer
 * @returns {string} HTML (empty without units in the app)
 */
function lvAppSlotsHtml(l, units) {
  if (!units.length) return '';
  const rows = units.flatMap((u) => u.slot_list.map((x) => `<button type="button" class="btn block" data-lu="${u.id}" data-ls="${x.slot}" data-css="margin-top:8px">${
    esc(amsSlotName(u, x.slot))}: ${esc(lvAppSpoolText(x.spool))}</button>`));
  const why = l.status === 'connected' ? 'Der Drucker meldet keine Einheit mit mehreren Fächern.' : 'Die App erreicht den Drucker gerade nicht.';
  return `<p class="muted small" data-css="margin:6px 0 0">${why} In der App steht:</p>${rows.join('')}`;
}
/** Roll of a slot with its rest, or "leer". @param {Spool|null|undefined} s @returns {string} */
function lvAppSpoolText(s) {
  if (!s) return 'leer';
  const rest = stockRemainingInfo(s);
  return [stockSpoolTitle(s), rest ? `${fmtNum(rest.g, 0)} g` : ''].filter(Boolean).join(' · ');
}
/**
 * Identifier of the graphic: if it stays the same, it is not replaced on refresh (animations keep running)
 * @param {string} svg SVG
 * @returns {number} simple checksum
 */
function lvSvgSignature(svg) {
  let sig = 0;
  for (let i = 0; i < svg.length; i++) sig = (sig * 31 + svg.charCodeAt(i)) | 0;
  return sig;
}
/**
 * Progress line above the AMS graphic (state, percent, remaining time, file).
 * @param {LivePrintState|null|undefined} p
 * @returns {string} HTML
 */
function lvProgressHtml(p) {
  if (printerIsPrintBusy(p)) {
    return `<div class="small" data-css="margin:4px 0 8px">${iconHtml('printer')} ${esc(p.state_label)}${p.percent != null ? ` · ${fmtPct(p.percent)}` : ''}
      ${p.remaining_min != null ? ` · noch ${pagesFmtDur(p.remaining_min * 60)}` : ''}${p.file ? ` · <span class="muted">${esc(p.title || p.file)}</span>` : ''}</div>`;
  }
  return p ? `<div class="small muted" data-css="margin:4px 0 8px">Drucker ${esc(p.state_label)}</div>` : '';
}
/**
 * Line below the graphic: everything matches, or the number of slots that deviate from the app.
 * @param {number} warnCount number of deviations
 * @returns {string} HTML
 */
function lvSummaryHtml(warnCount) {
  if (!warnCount) {
    return '<p class="small muted" data-css="margin:6px 0 0">Alles passt zur App. Der Füllstand zeigt das Restgewicht aus der App. '
      + 'Fehlt es dort, siehst du den Schätzwert des AMS.</p>';
  }
  return `<p class="small bad-txt" data-css="margin:6px 0 0">⚠ ${warnCount} ${warnCount === 1
    ? 'Fach weicht' : 'Fächer weichen'} von der App ab. Antippen zeigt, was nicht passt.</p>`;
}

/**
 * Everything the graphic needs to know about units and nozzles: AMS blocks (with app unit, nozzle, position),
 * nozzles, filament switch and the coordinate helpers.
 * @param {PrinterLive} l
 * @param {AmsUnitWithSlots[]} units AMS units of the app
 * @param {GfxAmsFit|null} [fit=null] available space (PC: units side by side in the grid)
 * @returns {LiveContext}
 */
function lvLiveContext(l, units, fit = null) {
  const p = l.print;
  const blocks = lvBlocksWithAppUnits(l, units);
  const allNozzles = printerLvNozzles(l);
  // tool changer (H3C, 9 heads): draw like one head – the currently active one with its spool
  const nozzles = allNozzles.length > 2 ? [{ ...(allNozzles.find((z) => z.active) || allNozzles[0]), id: 0, active: true }] : allNozzles;
  const twoNoz = nozzles.length > 1;
  // loaded spool → nozzle
  /** Nozzle into which slot t of block blk currently feeds filament (or undefined). */
  const loadedBy = (blk, t) => nozzles.find((z) => z.loaded && (blk.ext ? z.loaded.ext && (l.ext.length === 1 || Number(z.loaded.ams) === Number(t.id)) : !z.loaded.ext
    && z.loaded.ams === blk.id && z.loaded.slot === t.slot));
  const sw = twoNoz && lvHasTrackSwitch(l, nozzles, blocks);
  for (const b of blocks) b.extruder = lvExtruderOf(b, nozzles, loadedBy);
  const grid = lvLayoutRows(blocks, fit, twoNoz, sw);
  const geo = lvGeometry(grid, twoNoz, sw);
  return { l, p, blocks, nozzles, twoNoz, sw, loadedBy, geo, fit,
    printing: printerIsPrintRunning(p),
    amsSetOn: feat('ams_slot_edit') && l.printer && l.printer.iface === 'bambu' && !printerIsPrintBusy(p) };
}
/**
 * Nozzle a unit is attached to – always one of the drawn nozzles. If the printer reports a value for which there is no
 * nozzle (feedback 28.11.2026, H2C: all AMS "→ right nozzle", but no line to the head, because the value was neither 0
 * nor 1), it is treated as "not reported": the nozzle in which a spool of the unit is currently loaded, otherwise the first nozzle.
 * @param {LiveAmsBlock} b
 * @param {LiveNozzle[]} nozzles drawn nozzles
 * @param {function(LiveAmsBlock, LiveTray): (LiveNozzle|undefined)} loadedBy
 * @returns {number}
 */
function lvExtruderOf(b, nozzles, loadedBy) {
  // value comes from the live data (JSON); text like "1" counts like the number
  const roh = /** @type {unknown} */ (b.extruder);
  const reported = roh === null || roh === undefined || roh === '' ? NaN : Number(roh);
  if (nozzles.some((z) => z.id === reported)) return reported;
  const z = b.trays.map((t) => loadedBy(b, t)).find(Boolean);
  return z ? z.id : nozzles[0].id;
}
/**
 * Assign the printer's AMS units in order to the app units of the same type (+ external spool, if occupied)
 * @param {PrinterLive} l
 * @param {AmsUnitWithSlots[]} units
 * @returns {LiveAmsBlock[]}
 */
function lvBlocksWithAppUnits(l, units) {
  const appStd = units.filter((u) => termsStandardUnit(u.type)), appHt = units.filter((u) => /HT/i.test(u.type)), app3h = units.filter((u) => /3H|3P/i.test(u.type));
  const appExt = units.find((u) => /extern/i.test(u.type) || /extern/i.test(u.name));
  let iStd = 0, iHt = 0, i3h = 0;
  const blocks = l.ams.map((a) => ({ ...a, appU: a.ht ? appHt[iHt++] : a.big ? app3h[i3h++] : appStd[iStd++] }));
  const ext = l.ext || []; // the app's slot "Spule am Drucker" shows also while it is empty
  if (ext.length && (appExt || ext.some((t) => !t.empty))) blocks.push({ id: 'ext', name: 'Extern', ext: true, trays: l.ext, extruder: null, appU: appExt });
  return blocks;
}
/**
 * Filament switch (Bambu with two nozzles only): setting on the printer, otherwise detected – if a nozzle loads from an AMS
 * that according to the printer is attached to the other nozzle, there must be a switch in between. Without a switch each AMS is fixed to one nozzle.
 * @param {PrinterLive} l
 * @param {LiveNozzle[]} nozzles
 * @param {LiveAmsBlock[]} blocks
 * @returns {boolean}
 */
function lvHasTrackSwitch(l, nozzles, blocks) {
  const setting = ((l.printer && l.printer.track_switch) || '');
  const crossed = nozzles.some((z) => z.loaded && !z.loaded.ext && blocks.some((b) => !b.ext && b.id === z.loaded.ams && b.extruder != null && b.extruder !== z.id));
  // order: fixed setting → what the printer reports (device.fila_switch) → detected from the load path
  if (setting === 'yes') return true;
  if (setting === 'no') return false;
  return l.track_switch === true || (l.track_switch == null && crossed);
}
/**
 * Rows: AMS with 4 slots get one row each, units with 1–2 slots (AMS HT, external) side by side in pairs (with two nozzles and no
 * switch only within one nozzle). On the PC the rows stand side by side in the grid: the units of the left nozzle on the left, those of the
 * right nozzle on the right (gfxAmsBestPlan, column count by available space). Sets b.xOff, b.y0, b.col and b.extra.
 * @param {LiveAmsBlock[]} blocks receive xOff, y0, col and extra
 * @param {GfxAmsFit|null} [fit=null] available space; null = one column
 * @param {boolean} [twoNoz=false] two nozzles (room for the nozzle names below the head)
 * @param {boolean} [sw=true] filament switch present
 * @returns {GfxAmsGridLayout} grid
 */
function lvLayoutRows(blocks, fit = null, twoNoz = false, sw = true) {
  const rows = gfxAmsRows(blocks, twoNoz && !sw);
  const extras = rows.map((row) => (row.some((b) => lvHasKValue(b)) ? LV_LABEL_LINE : 0) + (lvNightOn() ? LV_LABEL_LINE : 0));
  const heights = rows.map((_, i) => LV_ROW_HEIGHT + extras[i]);
  const plan = gfxAmsBestPlan(heights, rows.map((row) => gfxAmsCellNoz(row, twoNoz)), LV_HEAD_ROOM + gfxAmsHeadH(twoNoz), fit, LV_GRID);
  const grid = gfxAmsGridPlaced(heights, plan, LV_GRID);
  rows.forEach((row, i) => row.forEach((b, k) => { b.xOff = (k ? LV_PAIR_OFFSET : 0) + grid.pos[i].x; b.y0 = grid.pos[i].y; b.col = grid.pos[i].c; b.extra = extras[i]; }));
  return { ...grid, split: plan.split };
}
/**
 * Will a unit probably show a K value under a spool (then the label needs one more line)?
 * @param {LiveAmsBlock} b
 * @returns {boolean}
 */
const lvHasKValue = (b) => b.trays.some((t) => t.k > 0) || (typeof printerAmsKValues === 'object' && Object.keys(printerAmsKValues).length > 0);
/**
 * Position of strands, switch and print head: as in the graphic (gfxAmsPathGeometry) with the dimensions of the plain view.
 * @param {GfxAmsGridLayout} grid grid from lvLayoutRows
 * @param {boolean} twoNoz two nozzles
 * @param {boolean} sw with filament switch
 * @returns {GfxPathGeo}
 */
const lvGeometry = (grid, twoNoz, sw) => gfxAmsPathGeometry(grid.h, twoNoz, sw, grid.cols, grid.split || 0, LV_PATH);

/** Draws all units with their slots and collects deviations. @param {LiveContext} live @returns {LiveGfx} */
function lvDrawUnits(live) {
  const gfx = { base: [], hot: [], spools: [], texts: [], remainDiffs: [], rfidNew: [], trayData: [], amsPush: [], warnN: 0, nozInfo: [], exits: [], loads: [] };
  for (const b of live.blocks) lvDrawUnit(live, gfx, b);
  return gfx;
}
/**
 * Remaining drying time as text ("1 h 05" or "40 min"), empty if not given.
 * @param {number|null|undefined} dryMin minutes
 * @returns {string}
 */
function lvDryTimeLeft(dryMin) {
  if (!dryMin) return '';
  return dryMin >= 60 ? `${Math.floor(dryMin / 60)}\u00a0h\u00a0${String(dryMin % 60).padStart(2, '0')}` : `${dryMin}\u00a0min`;
}
/**
 * Draws a unit: title row, drying indicator, collector line and its slots.
 * @param {LiveContext} live
 * @param {LiveGfx} gfx is extended
 * @param {LiveAmsBlock} b
 * @returns {void}
 */
function lvDrawUnit(live, gfx, b) {
  const y0 = b.y0, xo = b.xOff;
  const xs = b.trays.map((_, i) => LV_SLOT_X0 + xo + i * LV_SLOT_SPACING);
  const hum = b.humidity != null ? ` · 💧 ${b.humidity} %` : b.humidity_level != null ? ` · 💧 Stufe ${b.humidity_level}/5` : '';
  const left = lvDryTimeLeft(b.dry_min);
  const narrow = b.trays.length === 1; // half width (AMS HT): drying text next to the spool instead of in the title row
  const title = b.appU ? b.appU.name : b.name;
  gfx.texts.push(`<text x="${4 + xo}" y="${y0 + 14}" class="lv-title">${esc(title)}<tspan class="lv-muted">${b.temp != null ? ` · ${fmtNum(b.temp,
    0)} °C` : ''}${hum}</tspan>${b.drying && !narrow ? `<tspan class="lv-hot"> · trocknet${left ? ` · noch ${left}` : ''}${b.power_w != null ? ` · ${fmtNum(b.power_w,
      0)} W` : ''}</tspan>` : ''}</text>`);
  if (b.drying) {
    // if the AMS is drying, this affects all spools in it: heat waves above each spool
    gfx.spools.push(`<g>${xs.filter((_, i) => !b.trays[i].empty).map((x) => gfxHeat(x - 9, y0 + 17)).join('')}</g>`);
    if (narrow) gfx.texts.push(`<text x="${xs[0] + 42}" y="${y0 + 58}" class="lv-hottxt">trocknet</text>${left ? `<text x="${xs[0] + 42}" y="${y0 +
      72}" class="lv-hottxt">noch ${esc(left)}</text>` : ''}${b.power_w != null ? `<text x="${xs[0] + 42}" y="${y0 + 86}" class="lv-hottxt">${fmtNum(b.power_w,
        0)} W</text>` : ''}`);
  }
  // collector line of this unit to the strand of its column (drawn by lvTrunkPipes)
  gfx.exits.push({ y: y0 + LV_BUS_DY + b.extra, x0: Math.min(...xs), x1: Math.max(...xs), ex: b.extruder, c: b.col });
  b.trays.forEach((t, i) => lvDrawTray(live, gfx, { b, t, i, x: xs[i], title, narrow }));
}
/**
 * Warning if the slot on the printer does not match the app (not for the external spool)
 * @param {LiveAmsBlock} b
 * @param {LiveTray} t
 * @param {Spool|null} s spool according to the app
 * @returns {string} warning text, empty if everything matches
 */
function lvTrayWarning(b, t, s) {
  if (b.ext) return '';
  if (t.empty && s) return `App: ${stockSpoolTitle(s)}, Drucker meldet leer`;
  if (!t.empty && b.appU && !s) return 'In der App nicht eingetragen';
  if (!t.empty && s && !printerMatFits(s.material, t.type)) return `App: ${s.material}, Drucker: ${t.type}`;
  return '';
}
/**
 * Do two hex colors differ clearly (perceived distance from COLOR_PRINT_FITS_DISTANCE – the same limit as when assigning)? Without a valid color: no.
 * @param {string|null|undefined} a
 * @param {string|null|undefined} c
 * @returns {boolean}
 */
function lvHexFar(a, c) {
  const spacing = colorDistanceHex(a, c); // same distance as when assigning on the server (lib/inventory/color-rules.js via /gen/rules.js)
  return spacing !== null && spacing >= COLOR_PRINT_FITS_DISTANCE;
}
/**
 * Does the view show the remainder the printer estimates? Only while the app has none: a new spool counts as full, as in the list and the windows.
 * @param {LiveTray} t
 * @param {Spool|null} s
 * @param {object|null} rest result of stockRemainingInfo()
 * @returns {boolean}
 */
const lvPrinterRest = (t, s, rest) => t.remain != null && !rest;
/**
 * Remainder always as % and grams: the remaining weight of the app; only where the app has none,
 * the estimate of the printer (Bambu RFID, whole percent) → grams from that via the spool weight
 * @param {LiveTray} t
 * @param {Spool|null} s
 * @param {{ g: number, pct: number, cls: string }|null} rest result of stockRemainingInfo()
 * @returns {{ pTxt: string, gTxt: string }}
 */
function lvFillTexts(t, s, rest) {
  if (t.empty) return { pTxt: '', gTxt: '' };
  let pTxt = '–', gTxt = '';
  if (lvPrinterRest(t, s, rest)) {
    pTxt = `${t.remain} %`;
    gTxt = `≈ ${fmtNum(((s && s.weight_g) || DEFAULT_SPOOL_G) * t.remain / 100, 0)} g`;
  } else if (rest) {
    pTxt = `${rest.pct} %`;
    gTxt = `${fmtNum(rest.g, 0)} g`;
  }
  pTxt = [pTxt, printerKTxtOf(t, s), lvNightOn() && s?.color ? textCut(s.color, LV_NAME_CHARS) : ''].filter(Boolean).join(' · ');
  return { pTxt, gTxt };
}
/** Night mode dims every colour towards black and red: the label then names the colour of the roll. @returns {boolean} */
const lvNightOn = () => typeof document === 'object' && document.documentElement?.dataset.style === 'night';
/** So much of a colour name fits under a spool */
const LV_NAME_CHARS = 11;
/** Spools for which someone chose "keep the app value": spool id → deviation at that time in g (per device) */
const LV_KEPT_KEY = 'lvRemainKept';
/**
 * Was this deviation already answered with "keep the app value"? While printing both values fall alike, so the difference stays; only when
 * it moves further apart the notice returns.
 * @param {number} id spool
 * @param {number} diffG printer minus app
 * @param {number} tolerance g
 * @returns {boolean}
 */
function lvDiffKept(id, diffG, tolerance) {
  const kept = (store.get(LV_KEPT_KEY, {}) || {})[id];
  return Number.isFinite(kept) && Math.abs(diffG - kept) <= tolerance;
}
/**
 * Collect the deviations of a slot: remainder according to the AMS, unknown Bambu chip, slot settable on the printer
 * @param {LiveContext} live
 * @param {LiveGfx} gfx is extended
 * @param {LiveTrayDraw} options
 * @param {Spool|null} s
 * @param {{ g: number, pct: number, cls: string }|null} rest
 * @returns {void}
 */
function lvCollectTrayIssues(live, gfx, { b, t, i, title, narrow }, s, rest) {
  const slotSuffix = narrow ? '' : ` · Fach ${t.slot}`;
  // Bambu spool with chip: remainder according to the AMS differs clearly from the app → offer to adopt it
  if (!t.empty && s && t.remain != null && rest) {
    const spoolG = s.weight_g || DEFAULT_SPOOL_G;
    const printerG = Math.round((spoolG * t.remain) / 100);
    const tolerance = Math.max(LV_REMAIN_DIFF_MIN_G, spoolG * LV_REMAIN_DIFF_SHARE);
    if (Math.abs(printerG - rest.g) > tolerance && !lvDiffKept(s.id, printerG - rest.g, tolerance)) gfx.remainDiffs.push({ s, appG: rest.g, prG: printerG,
      pct: t.remain, where: `${title} · ${narrow ? '' : `Fach ${t.slot}`}`.replace(/ · $/, '') });
  }
  if (!t.empty && t.rfid && t.rfid_state === 'unknown') gfx.rfidNew.push({ t, where: `${title}${slotSuffix}` });
  // function "ams_slot_edit": slot without Bambu chip, app spool differs (material or color) → offer to set it on the printer
  const hasBambuChip = t.rfid && !/^0+$/.test(String(t.rfid));
  if (live.amsSetOn && s && !hasBambuChip && (t.empty || !printerMatFits(s.material, t.type) || lvHexFar(t.color, s.color_hex))) {
    gfx.amsPush.push({ s, ams: b.ext ? 'ext' : b.id, slot: b.ext ? i + 1 : t.slot, where: `${title}${narrow ? '' : ` · Fach ${t.slot}`}`, now: t.empty
      ? 'nichts eingestellt' : `${t.type || '?'}` });
  }
}
/**
 * Invisible tap area over a spool: opens the spool in this slot (change, remainder, remove …)
 * as in the list.
 * @param {number} unitId AMS unit of the app
 * @param {number} slot slot
 * @param {number} x center of the spool
 * @param {number} cy center of the spool (vertical)
 * @returns {string} SVG
 */
function lvTrayHitHtml(unitId, slot, x, cy) {
  const R = LV_SPOOL_RADIUS;
  return `<rect x="${x - R - 6}" y="${cy - R - 4}" width="${2 * R + 12}" height="${2 * R + 8}" fill="transparent" class="lv-hit" ` +
    `data-lu="${unitId}" data-ls="${slot}" tabindex="0" role="button" aria-label="Fach ${slot}: Rolle anzeigen oder wechseln"><title>Rolle anzeigen / wechseln</title></rect>`;
}
/**
 * Draws a slot: spool, line, flow path to the nozzle, label and tap area.
 * @param {LiveContext} live
 * @param {LiveGfx} gfx is extended
 * @param {LiveTrayDraw} tray
 * @returns {void}
 */
function lvDrawTray(live, gfx, tray) {
  const { b, t, i, x, narrow } = tray;
  const R = LV_SPOOL_RADIUS, y0 = b.y0, cy = y0 + 60;
  const appSlot = b.appU ? b.appU.slot_list.find((s) => s.slot === (narrow ? 1 : t.slot)) : null;
  const s = appSlot ? appSlot.spool : null;
  const warn = lvTrayWarning(b, t, s);
  if (warn) gfx.warnN++;
  const z = !t.empty ? live.loadedBy(b, t) : null;
  const active = !!(z && z.active && live.printing);
  const rest = s ? stockRemainingInfo(s) : null;
  const pct = lvPrinterRest(t, s, rest) ? t.remain : rest ? rest.pct : null;
  lvCollectTrayIssues(live, gfx, tray, s, rest);
  const col = t.color || (s ? pagesSolidColor(s) : '#888');
  const bus = y0 + LV_BUS_DY + b.extra, stub = y0 + LV_STUB_DY + b.extra;
  gfx.base.push(`<path d="M${x} ${stub} V${bus}" class="lv-pipe"/>`);
  if (z) gfx.loads.push({ x, y0: stub, yOut: bus, ex: z.id, col, run: active, c: b.col });
  const paint = spoolPaint(col, s?.more_colors); // the drawing shows every colour of the roll, lines and nozzle the first
  gfx.spools.push(lvSpoolGfx(x, cy, R, t.empty ? null : paint, pct, active, !!z));
  if (b.appU) gfx.spools.push(lvTrayHitHtml(b.appU.id, narrow ? 1 : t.slot, x, cy));
  const { pTxt, gTxt } = lvFillTexts(t, s, rest);
  gfx.trayData.push({ b, i, t, col, paint, pct, run: active, warn, pTxt, gTxt, zid: z ? z.id : null });
  gfx.texts.push(`<g${warn ? ' class="lv-warn"' : ''}${warn ? ` data-warn="${esc(warn)}"` : ''}><title>${esc(warn || (t.empty ? 'leer' : lvTrayLabel(t.type, t.name)))}</title>
        <text x="${x}" y="${y0 + 104}" text-anchor="middle" class="lv-type">${t.empty ? 'leer' : esc(t.type)}${warn ? ' ⚠' : ''}</text>
        ${gfxAmsLabelLines({ pTxt, gTxt }).map((line, k) => lvLabelLine(x, y0 + 116 + k * LV_LABEL_LINE, line)).join('')}</g>`);
}
/**
 * Strands of the columns down to the switch or head and the colored paths of the loaded spools (as in the graphic: gfxAmsPipes, gfxAmsFlows)
 * @param {LiveContext} live
 * @param {LiveGfx} gfx is extended
 * @returns {void}
 */
function lvTrunkPipes(live, gfx) {
  const { geo, nozzles, sw, twoNoz, blocks } = live;
  /** @type {LiveAmsBlock[][]} */
  const colBlocks = [];
  for (const b of blocks) (colBlocks[b.col || 0] = colBlocks[b.col || 0] || []).push(b);
  /** @type {GfxAmsDraw} */
  const draw = { uid: 'lv', W: LV_WIDTH, parts: [], exits: gfx.exits, loads: gfx.loads, colBlocks };
  const grey = gfxAmsPipes(geo, draw, nozzles.map((z) => ({ id: z.id, col: 'none', on: false })), twoNoz, sw);
  gfx.base.push(...grey.map((d) => `<path d="${d}" class="lv-pipe"/>`));
  gfx.hot.push(...gfxAmsFlows(geo, draw, sw, grey, twoNoz));
}
/**
 * SVG parts of filament switch and print head; remembers the loaded color per nozzle in gfx.nozInfo.
 * @param {LiveContext} live
 * @param {LiveGfx} gfx is extended
 * @returns {string[]} SVG parts
 */
function lvHeadParts(live, gfx) {
  const { geo, nozzles, sw, twoNoz, blocks, loadedBy, printing } = live;
  for (const z of nozzles) {
    const loaded = z.loaded ? blocks.flatMap((b) => b.trays.map((tr) => ({ b, tr }))).find(({ b, tr }) => loadedBy(b, tr) === z) : null;
    gfx.nozInfo.push({ id: z.id, col: loaded ? loaded.tr.color || '#888' : 'none', on: !!(z.active && printing) });
  }
  return gfxAmsHead(geo, gfx.nozInfo, twoNoz, sw);
}
/**
 * One line of the label under a spool
 * @param {number} x center
 * @param {number} y baseline
 * @param {string} line Text
 * @returns {string} SVG
 */
const lvLabelLine = (x, y, line) => `<text x="${x}" y="${y}" text-anchor="middle" class="lv-muted">${esc(line)}</text>`;
// only a light shadow at the bottom so the winding looks round – color stays fully opaque
const LV_DEFS = '<defs><linearGradient id="lv-shade" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#fff" stop-opacity=".08"/><stop offset=".5" stop-color="#fff" ' +
  'stop-opacity="0"/><stop offset="1" stop-color="#000" stop-opacity=".18"/></linearGradient></defs>';
/**
 * Assembles the collected parts into the finished live graphic.
 * @param {LiveContext} live
 * @param {LiveGfx} gfx
 * @returns {string} SVG
 */
function lvAssembleSvg(live, gfx) {
  lvTrunkPipes(live, gfx);
  const head = lvHeadParts(live, gfx);
  const H = live.geo.headTop + (live.twoNoz ? 54 : 40);
  return `<svg class="lv-svg"${gfxAmsGridAttr(live.fit, live.geo.W)} viewBox="0 0 ${live.geo.W} ${H}" role="img"
  aria-label="${termsMulticolorOfModel(live.l.printer && live.l.printer.model)} und Druckkopf">${LV_DEFS}
    ${gfx.base.join('')}${gfx.hot.join('')}${head.join('')}${gfx.spools.join('')}${gfx.texts.join('')}</svg>`;
}
/**
 * Box with the printer's HMS messages (plain text, code, optionally a link to the solution).
 * @param {PrinterLive} l
 * @returns {string} HTML
 */
function lvHmsHtml(l) {
  const list = printerHmsVisible(l, l.hms_info || []);
  if (!list.length) return '';
  return `<div class="info-box small hms-list" data-css="display:block;margin-top:8px">${list.map((h) => `<span class="hms-row">${printerHmsHideHtml(h, l)}⚠ ${h.text ? esc(
    h.text) : 'Meldung ohne Text in Bambus Liste'} <span class="muted">(${esc(h.code)})</span>${printerHmsOwnHtml(h)}${printerHmsHelpLink(h)}</span>`).join('<br>')}</div>`;
}
/**
 * Spools whose remainder according to the AMS deviates clearly from the app, with a button to adopt it.
 * @param {LiveRemainDiff[]} remainDiffs
 * @returns {string} HTML
 */
function lvRemainDiffHtml(remainDiffs) {
  if (!remainDiffs.length) return '';
  return `<div class="small" data-css="margin-top:8px"><b>Rest laut AMS weicht ab</b>
    <div class="muted">Das AMS schätzt den Rest nur.</div>${remainDiffs.map((d) => `<div class="item backup-row" data-css="padding:6px 0">
      <span class="grow">${esc(stockSpoolTitle(d.s))} <span class="muted">· ${esc(d.where)}</span><div class="line2">App ${fmtNum(d.appG, 0)} g · AMS ${d.pct} % ≈ ${fmtNum(d.prG,
        0)} g</div></span>
      ${d.s.remaining_g == null ? '' : `<button type="button" class="btn sm" data-keep-remain="${d.s.id}" data-diff="${d.prG - d.appG}">App-Wert behalten</button>`}
      <button type="button" class="btn sm" data-take-remain="${d.s.id}" data-g="${d.prG}" data-was="${d.s.remaining_g ?? ''}">AMS-Wert übernehmen</button></div>`).join('')}</div>`;
}
/**
 * Bambu chips not yet assigned to a spool, with a button to assign them.
 * @param {{ t: LiveTray, where: string }[]} rfidNew
 * @returns {string} HTML
 */
function lvRfidHtml(rfidNew) {
  if (!rfidNew.length) return '';
  return `<div class="small" data-css="margin-top:8px"><b>${iconHtml('labels')} Bambu-Chip noch keiner Rolle zugeordnet</b>${
    rfidNew.map((d) => `<div class="item" data-css="padding:6px 0">
      ${dot('', 'sm', d.t.color)}<span class="grow">${esc([d.t.type, d.t.name].filter(Boolean).join(' · '))} <span class="muted">· ${esc(
        d.where)}</span><div class="line2">Einmal zuordnen, danach erkennt die App die Rolle in jedem Fach selbst</div></span>
      <button type="button" class="btn sm" data-rfid-link="${esc(d.t.rfid)}">Zuordnen</button></div>`).join('')}</div>`;
}
/**
 * Slots that can be set on the printer to the spool from the app (function "ams_slot_edit").
 * @param {LiveAmsPush[]} amsPush
 * @param {Printer} printer printer of the live view
 * @returns {string} HTML
 */
function lvAmsPushHtml(amsPush, printer) {
  if (!amsPush.length) return '';
  return `<div class="small" data-css="margin-top:8px"><b>${iconHtml('gear')} Fach am Drucker einstellen</b>${amsPush.map((d) => `<div class="item" data-css="padding:6px 0">
      ${spoolDot(d.s, 'sm')}<span class="grow">${esc(stockSpoolTitle(d.s))} <span class="muted">· ${esc(d.where)}</span><div class="line2">Drucker: ${esc(
        d.now)}. Auf die Rolle aus der App einstellen?</div></span>
      <button type="button" class="btn sm" data-ams-set="${printer.id}" data-ams="${d.ams}" data-slot="${d.slot}" data-mat="${esc(d.s.material || '')}" data-col="${esc(
        d.s.color_hex || '')}" data-label="${esc(stockSpoolTitle(d.s))}" data-where="${esc(d.where)}">Einstellen …</button></div>`).join('')}</div>`;
}

/* ---- Buttons in the live view (on the whole document, because the live box is redrawn regularly) ---- */
// nozzle temperature the slot on the printer can take (input limits in the dialog)
const LV_AMS_SET_TEMP_MIN = 150, LV_AMS_SET_TEMP_MAX = 350;
// this is how long the printer takes until the new slot setting shows up in its messages
const LV_AMS_SET_REFRESH_MS = 2500;
/** Triggers the refresh button of the live view (if it is currently visible). @returns {void} */
const lvClickLiveRefresh = () => {
  const refreshButton = $('#live-refresh');
  if (refreshButton) refreshButton.click();
};
// function "ams_slot_edit": send material, color, temperature range of a slot to the Bambu printer (with confirmation)
document.addEventListener('click', (e) => {
  /** @type {HTMLElement} */
  const button = /** @type {HTMLElement} */ (e.target).closest && /** @type {HTMLElement} */ (e.target).closest('[data-ams-set]');
  if (!button) return;
  const d = button.dataset;
  formOpenModal({
    title: 'Fach am Drucker einstellen', submitLabel: 'An den Drucker schicken',
    body: lvAmsSetDialogHtml(d),
    /**
     * Send the chosen values to the printer's slot (only after confirmation).
     * @returns {Promise<false|void>} false = window stays open
     */
    async onSubmit(f) {
      if (f.ok !== 'on') { toast('Bestätigung fehlt'); return false; }
      const r = await api('POST', 'printer/ams-slot', { id: Number(d.amsSet), ams_id: d.ams === 'ext' ? 'ext' : Number(d.ams), slot: Number(d.slot), material: f.material,
        color: f.color,
        temp_min: f.temp_min || null, temp_max: f.temp_max || null, confirm: true });
      toast(`${r.where}: ${r.type} (${r.profile}), ${r.temp.join('–')} °C geschickt. Prüfe am Drucker.`);
      setTimeout(lvClickLiveRefresh, LV_AMS_SET_REFRESH_MS);
    },
  });
});
/**
 * Contents of the dialog „Fach am Drucker einstellen“.
 * @param {DOMStringMap} d data values of the button (where, label, mat, col)
 * @returns {string} HTML
 */
function lvAmsSetDialogHtml(d) {
  const tempRange = `min="${LV_AMS_SET_TEMP_MIN}" max="${LV_AMS_SET_TEMP_MAX}"`;
  return `<p data-css="margin-top:0"><b>${esc(d.where)}</b> → ${dot('', 'sm', d.col)} ${esc(d.label)}</p>
      <div class="form-grid">
        <label class="field">Material<input type="text" name="material" value="${esc(d.mat)}"></label>
        <label class="field">Farbe<input type="color" name="color" value="${esc(/^#[0-9a-f]{6}$/i.test(d.col) ? d.col : '#888888')}"></label>
        <label class="field">Düse min °C <small class="muted">leer = Standard</small><input type="number" name="temp_min" inputmode="numeric" ${tempRange}></label>
        <label class="field">Düse max °C<input type="number" name="temp_max" inputmode="numeric" ${tempRange}></label>
      </div>
      <div class="ki-privacy" data-css="margin:8px 0">⚠ <b>${TERMS_UNCHECKED}</b> Layerholm schickt die Einstellung wie „Filament bearbeiten“ am Display an den Drucker
        (allgemeines Profil, z. B. „Generic PETG“). Bambu beschreibt das nicht offiziell. Prüfe danach am Drucker, ob es stimmt. Fächer mit Bambu-Chip und
        laufende Drucke fasst Layerholm nicht an.</div>
      <label class="check"><input type="checkbox" name="ok"> Verstanden, an den Drucker schicken</label>`;
}
// Assign a Bambu chip to a spool (candidates: Bambu spools without chip, matching material, most similar color first)
document.addEventListener('click', async (e) => {
  /** @type {HTMLElement} */
  const button = /** @type {HTMLElement} */ (e.target).closest && /** @type {HTMLElement} */ (e.target).closest('[data-rfid-link]');
  if (!button) return;
  let chip;
  try { chip = await api('GET', `printer/rfid?uuid=${encodeURIComponent(button.dataset.rfidLink)}`); } catch (err) {
    fail(err);
    return;
  }
  formOpenModal({ title: 'Bambu-Rolle zuordnen', body: lvRfidDialogHtml(chip), submitLabel: 'Schließen', cancelLabel: 'Abbrechen', onSubmit() {} });
  lvWireRfidDialog(chip);
});
/**
 * One spool in the "assign Bambu spool" selection.
 * @param {Spool} s candidate (here = 0: according to the app it sits in this slot)
 * @returns {string} HTML
 */
function lvRfidPickItemHtml(s) {
  const r = stockRemainingInfo(s);
  return `
        <button type="button" class="item pick" data-rfid-pick="${s.id}">${spoolDot(s, 'sm')}
          <span class="grow"><b>${esc(stockSpoolTitle(s))}</b><div class="line2">${esc(stockSpoolNo(s))} ·
            ${amsIsBigSpool(s) ? `<span class="pill">${fmtNum(s.weight_g / 1000, 1)} kg · extern</span> ` :
            ''}${
            pill(
            s.status, SPOOL_STATUS)} ${r ? `${s.status === 'new' && s.remaining_g == null ? 'voll' : fmtNum(r.g, 0) + ' g'}` : ''} · ${s.here === 0
              ? '<b>steckt laut App in diesem Fach</b>' : esc(stockPlaceName(s) || 'ohne Lagerort')}</div></span></button>`;
}
/**
 * Content of the "assign Bambu spool" dialog: create new, matching candidates, other spools without chip.
 * @param {RfidChip} chip
 * @returns {string} HTML
 */
function lvRfidDialogHtml(chip) {
  const others = chip.others || [];
  return `<p class="muted small" data-css="margin-top:0">${dot('', 'sm', chip.color)} <b>${esc(lvTrayLabel(chip.type, chip.name, ' · '))}</b> in ${esc(
    chip.where)}. Wähle die passende Rolle aus dem Lager.</p>
      <button type="button" class="btn block" id="rfid-create" data-css="margin-bottom:8px">＋ Ist neu: als neue Rolle anlegen</button>
      <div class="card pick-list">${chip.candidates.map(lvRfidPickItemHtml).join('')
        || `<div class="empty">Keine Bambu-Rolle ohne Chip mit passendem Material.${others.length
          ? ' Unten stehen alle anderen Rollen ohne Chip.' : ' Lege die Rolle erst an (z. B. über „Ware einbuchen“), dann hier zuordnen.'}</div>`}</div>
      ${others.length ? `<details data-css="margin-top:10px"${chip.candidates.length ? '' : ' open'}><summary class="small">Andere Rollen ohne Chip (${others.length})</summary>
        <div class="card pick-list" data-css="margin-top:6px">${others.map(lvRfidPickItemHtml).join('')}</div></details>` : ''}`;
}
/** Wires up "is new" and the assignment of a spool in the "assign Bambu spool" dialog. @param {RfidChip} chip @returns {void} */
function lvWireRfidDialog(chip) {
  $('#rfid-create').addEventListener('click', lockedClick(async () => {
    const close = formOwnWindow();
    try {
      const r = await api('POST', 'printer/rfid/create', { uuid: chip.uuid });
      toast(`Angelegt: ${r.label} → ${r.where}`);
      renderAms(location.hash.startsWith('#printer'));
      if (close()) spoolAskReel(r.id);
    } catch (err) { fail(err); }
  }));
  $$('#modal [data-rfid-pick]').forEach((pickButton) => pickButton.addEventListener('click', lockedClick(async () => {
    const close = formOwnWindow();
    try {
      const r = await api('POST', 'printer/rfid', { uuid: chip.uuid, spool_id: Number(pickButton.dataset.rfidPick) });
      const own = close();
      toast(`Zugeordnet${r.where ? ` · liegt jetzt in ${r.where}` : ''}${r.lent_back ? ` · von ${r.lent_back} zurück` : ''}`);
      lvClickLiveRefresh();
      if (own) spoolAskReel(Number(pickButton.dataset.rfidPick));
    } catch (err) { fail(err); }
  })));
}
// "Adopt AMS value": set the app's remainder to the value the AMS (Bambu chip) reports
document.addEventListener('click', async (e) => {
  /** @type {HTMLButtonElement} */
  const button = /** @type {HTMLElement} */ (e.target).closest && /** @type {HTMLElement} */ (e.target).closest('[data-take-remain]');
  if (!button) return;
  await withBusy(button, async () => {
    const g = Number(button.dataset.g), row = button.closest('.item');
    const shown = { id: Number(button.dataset.takeRemain), remaining_g: button.dataset.was === '' ? null : Number(button.dataset.was) };
    if (!await spoolStill(shown, (x) => x.remaining_g === g, ['remaining_g'], () => row.remove())) return;
    await api('PUT', `spools/${button.dataset.takeRemain}`, { remaining_g: g });
    toast(`Rest auf ${fmtNum(g, 0)} g gesetzt`);
    row.remove();
  }, '…', { staysBlocked: true });
});

// "Keep app value": the notice for this spool goes away on this device
document.addEventListener('click', (e) => {
  const button = /** @type {HTMLElement} */ (/** @type {HTMLElement} */ (e.target).closest?.('[data-keep-remain]'));
  if (!button) return;
  store.set(LV_KEPT_KEY, { ...store.get(LV_KEPT_KEY, {}), [button.dataset.keepRemain]: Number(button.dataset.diff) });
  toast('Der Rest der App bleibt');
  lvClickLiveRefresh();
});

/**
 * Header of the live card: printer name, connection status, refresh button.
 * @param {PrinterLive|null} l
 * @returns {string} HTML
 */
const lvHead0 = (l) => `<div class="ams-live-head"><b>${l && l.printer && l.printer.name ? esc(l.printer.name) : 'Drucker live'}</b> <span class="small">${printerStatusHtml(
  l)}</span>${l && l.configured === false ? '' // nothing to fetch before the printer is set up
  : '<button type="button" class="icon-btn" id="live-refresh" aria-label="Aktualisieren" title="Aktualisieren">↻</button>'}</div>`;

// Spool seen at an angle from the side: back flange, winding (thickness by fill level) as a cylinder, front flange
// with spokes (foreshortened in perspective). While the spool is printing, the spokes rotate.
const LV_SPOOL_SQUASH = 0.36;      // squash of the circles into ellipses (view from diagonally in front)
const LV_SPOOL_CORE_R = 10;        // radius of the spool core (empty spool)
const LV_SPOOL_SPOKES = 5;
/**
 * A filament spool as SVG: filament in its color with fill level, spokes rotate while printing; without color an empty slot.
 * @param {number} cx
 * @param {number} cy center point
 * @param {number} r outer radius
 * @param {string|null} color filament color (null = empty slot)
 * @param {number|null} pct fill level in %
 * @param {boolean} spin rotate the spokes (printing right now)
 * @param {boolean} loaded spool is loaded
 * @returns {string} SVG part
 */
function lvSpoolGfx(cx, cy, r, color, pct, spin, loaded) {
  const K = LV_SPOOL_SQUASH;
  const bx = cx - 13, fx = cx + 10; // center of rear / front flange (filament visible only between them)
  if (!color) return lvPgEmptySpoolSvg(cx, cy, r, bx, fx);
  const split = spoolSvgPaint(`lv${Math.round(cx)}-${Math.round(cy)}`, color); // several colours: horizontal bands
  color = String(color).slice(0, 7); // without alpha part (e.g. #RRGGBB66 for "transparent") → full color
  const paint = split ? split.attr : `data-css="fill:${cssCol(color)}"`;
  const fill = pct == null ? 1 : Math.max(0, Math.min(100, pct)) / 100;
  const wr = LV_SPOOL_CORE_R + (r - 3 - LV_SPOOL_CORE_R) * fill; // radius of the winding
  const hubR = LV_SPOOL_CORE_R + 3; // spokes only on the hub – the filament stays one full, opaque surface
  return `<g class="lv-spool${loaded ? ' loaded' : ''}">${split?.defs || ''}
    <ellipse cx="${bx}" cy="${cy}" rx="${(r * K).toFixed(1)}" ry="${r}" class="lv-flange back"/>
    <ellipse cx="${bx}" cy="${cy}" rx="${(wr * K).toFixed(1)}" ry="${wr.toFixed(1)}" ${paint}/>
    <rect x="${bx}" y="${(cy - wr).toFixed(1)}" width="${fx - bx}" height="${(2 * wr).toFixed(1)}" ${paint}/>
    <rect x="${bx}" y="${(cy - wr).toFixed(1)}" width="${fx - bx}" height="${(2 * wr).toFixed(1)}" fill="url(#lv-shade)"/>
    <g transform="translate(${fx} ${cy}) scale(${K} 1)">
      <circle r="${r}" class="lv-flange front"/>
      <circle r="${hubR}" class="lv-hub"/>
      <g class="lv-spokes">${lvSpoolSpokesSvg(hubR)}${spin
        ? '<animateTransform attributeName="transform" type="rotate" from="0" to="-360" dur="2.4s" repeatCount="indefinite"/>' : ''}</g>
      <circle r="3.5" class="lv-axle"/>
      <circle r="${r}" class="lv-rim" vector-effect="non-scaling-stroke"/>
    </g>
  </g>`;
}
/**
 * Empty slot: only the outline of the spool and a "+".
 * @param {number} cx
 * @param {number} cy
 * @param {number} r
 * @param {number} bx  center of the rear flange
 * @param {number} fx  center of the front flange
 * @returns {string} SVG
 */
function lvPgEmptySpoolSvg(cx, cy, r, bx, fx) {
  const K = LV_SPOOL_SQUASH;
  return `<ellipse cx="${bx}" cy="${cy}" rx="${r * K}" ry="${r}" class="lv-empty"/><ellipse cx="${fx}" cy="${cy}" rx="${r * K}" ry="${r}" class="lv-empty"/>
      <path d="M${bx} ${cy - r} H${fx} M${bx} ${cy + r} H${fx}" class="lv-empty"/><text x="${cx}" y="${cy + 4}" text-anchor="middle" class="lv-muted">+</text>`;
}
/**
 * Spokes on the hub of the spool graphic.
 * @param {number} hubR radius of the hub
 * @returns {string} SVG
 */
function lvSpoolSpokesSvg(hubR) {
  return Array.from({ length: LV_SPOOL_SPOKES }, (_, i) => {
    const a = (i * 2 * Math.PI) / LV_SPOOL_SPOKES - Math.PI / 2;
    return `<line x1="${(Math.cos(a) * 4.5).toFixed(1)}" y1="${(Math.sin(a) * 4.5).toFixed(1)}" x2="${(Math.cos(a) * (hubR - 1.5)).toFixed(1)}" y2="${(Math.sin(a) * (
      hubR - 1.5)).toFixed(1)}"/>`;
  }).join('');
}
