'use strict';
/* Layerholm – operator view (feature "operator_view", server: lib/printing/operator-view.js): one printer, large, for the person standing
   in front of it. It lives in the workshop tablet (#tablet?p=N). A start goes through the send dialog of the queue.
   Provides: operatorShow, operatorScan, operatorLinkHtml, operatorOn.
   Depends on: basics.js (api, esc, $, $$, toast, fail), queue.js (queueCanSend, queueSendDialog), scan.js (scanPickPhoto,
   scanReadCodeFromFile, scanSortForCode). */
// Prefix: operator – global names in this file are called operator… or OPERATOR_… (tools/global-names.mjs checks this)

const OPERATOR_SECONDS = 60;
const OPERATOR_STATES = { free: 'Drucker ist frei', printing: 'Drucker druckt', paused: 'Drucker ist pausiert' };
/** The view on screen: printer, box, data */
let operatorNow = /** @type {{ pid: number, box: HTMLElement, data: any }|null} */ (null);

/** Is the view usable? It lives in the workshop tablet and works on the queue. @returns {boolean} */
const operatorOn = () => feat('operator_view') && feat('queue') && feat('tablet');
/**
 * Button on the printer page and on the tile of the tablet.
 * @param {{ id: number }|undefined} printer
 * @param {string} [space] distance to the row above
 * @returns {string} HTML (empty with the function off)
 */
const operatorLinkHtml = (printer, space = '10px') => (printer && operatorOn()
  ? `<div class="btn-row" data-css="margin-top:${space}"><a class="btn op-btn" href="#tablet?p=${printer.id}">Bediener-Ansicht</a></div>` : '');
/** Name, material and colour of a roll. @param {Record<string, any>} r @returns {string} */
const operatorRollName = (r) => r.label || [r.type, r.color_name].filter(Boolean).join(' ') || 'passende Rolle';
/** What to do for one filament. @param {Record<string, any>} r @returns {string} text */
function operatorRollText(r) {
  if (r.loaded) return `${r.place || 'Eingelegt'}: ${operatorRollName(r)}${r.rest_g === null ? '' : ` (Rest ca. ${fmtNum(r.rest_g, 0)} g, braucht ${fmtNum(r.need_g, 0)} g)`}`;
  const from = r.shelf ? ` aus ${r.shelf}` : '', to = r.place ? ` in ${r.place}` : ' ein';
  return `Lege ${operatorRollName(r)}${from}${to}.${r.take_out ? ` Nimm vorher ${r.take_out} heraus.` : ''}`;
}
/** What to do about the nozzle. @param {Record<string, any>} n @returns {string} */
function operatorNozzleText(n) {
  if (!n?.need) return 'Düse: die Datei nennt keine';
  /** Diameter the German way. @param {number} d @returns {string} */
  const mm = (d) => `${String(d).replace('.', ',')} mm`;
  return n.ok ? `Düse ${mm(n.need)} passt` : `Düse auf ${mm(n.need)} wechseln (verbaut ${n.have.map(mm).join(' / ')})`;
}
/** The build plate. @param {Record<string, any>} plate @returns {string} */
const operatorPlateText = (plate) => plate.question || [plate.type ? `Platte laut Datei: ${plate.type}` : 'Richtige Platte auflegen', plate.entered].filter(Boolean).join('. ');
/**
 * Step 1: take the finished part off; already ticked off elsewhere ("Wartet auf dich") only the bed is left to check.
 * @param {Record<string, any>|null} done
 * @returns {{ key: string, text: string, clear?: string }} clear = the point of "Wartet auf dich" this tick settles
 */
function operatorPartStep(done) {
  if (!done || (done.cleared && !operatorTicked().includes('part'))) return { key: 'part', text: 'Prüfen, dass das Druckbett leer und sauber ist' };
  return { key: 'part', text: `„${done.name}“ abnehmen und das Druckbett säubern`, ...(done.key ? { clear: done.key } : {}) };
}
/**
 * The steps in the order a person does them.
 * @param {Record<string, any>} data
 * @returns {{ key: string, text: string, roll?: number }[]}
 */
function operatorSteps(data) {
  const n = data.next;
  return [operatorPartStep(data.done),
    { key: 'plate', text: operatorPlateText(n.plate) },
    ...n.spools.map((/** @type {any} */ r, /** @type {number} */ i) => ({ key: `roll${i}`, text: operatorRollText(r), roll: i })),
    { key: 'nozzle', text: operatorNozzleText(n.nozzle) }];
}
/** Where the ticks of this printer, entry and finished print are kept. @returns {string} */
const operatorKey = () => `op:${operatorNow?.pid}:${operatorNow?.data.next?.id}:${operatorNow?.data.done?.job ?? ''}`;
/** Ticked steps. @returns {string[]} */
function operatorTicked() {
  try { return JSON.parse(sessionStorage.getItem(operatorKey()) || '[]'); } catch { return []; /* private window: ticks live until the redraw */ }
}
/** Keep a tick. @param {string} key @param {boolean} on @returns {void} */
function operatorTick(key, on) {
  const list = operatorTicked().filter((k) => k !== key);
  try { sessionStorage.setItem(operatorKey(), JSON.stringify(on ? [...list, key] : list)); } catch { /* private window */ }
}
/** One step to tick, a roll step with its scan button. @param {{ key: string, text: string, roll?: number, clear?: string }} s @param {string[]} ticked @returns {string} HTML */
function operatorStepHtml(s, ticked) {
  const check = s.roll === undefined || !feat('qr') ? '' : `<button type="button" class="btn op-btn" data-op-check="${s.roll}">QR prüfen</button>`;
  return `<li class="op-step"><label><input type="checkbox" data-op-tick="${s.key}"${
    s.clear ? ` data-op-clear="${esc(s.clear)}"` : ''}${ticked.includes(s.key) ? ' checked' : ''}> <span>${esc(s.text)}</span></label>${check}
    ${s.roll === undefined ? '' : `<div class="op-result" data-op-result="${s.roll}" role="status"></div>`}</li>`;
}
/** The next print with its steps and the start button. @param {Record<string, any>} data @returns {string} HTML */
function operatorNextHtml(data) {
  const n = data.next;
  if (!n) return `<div class="card card-pad">Als Nächstes ist nichts geplant.</div>`;
  const ticked = operatorTicked(), can = !viewerOnly() && data.state === 'free' && !data.block && queueCanSend(n.printer, n.file);
  return `<div class="card card-pad"><div class="muted">Als Nächstes</div><div class="op-title">${queueNameHtml(n.name)}</div>
    <div class="muted">${n.duration_s ? pagesFmtDur(n.duration_s) : ''}</div>${pieceLineHtml(n)}
    ${snoteFumeHtml(n.fumes, `next:${data.printer.id}:${n.id}`)}${n.warnings.map((/** @type {string} */ w) => `<div class="notice warn">⚠ ${esc(w)}</div>`).join('')}
    <ol class="op-steps">${operatorSteps(data).map((s) => operatorStepHtml(s, ticked)).join('')}</ol>
    ${can ? '<button type="button" class="btn primary op-btn op-wide" data-op-start>Starten …</button>' : ''}
    <p class="small muted">${data.state === 'free' || !n.sendable ? '' : 'Starten geht, sobald der Drucker frei ist. '}Nicht an echten Druckern geprüft.</p></div>`;
}
/** State of the printer in words. @param {Record<string, any>} data @returns {string} */
const operatorStateText = (data) => (data.state === 'offline' ? `Drucker ist ${printerLinkWord({ ready: data.printer.ready })}` : OPERATOR_STATES[data.state]);
/** Head of the page: printer, state, what runs. @param {Record<string, any>} data @returns {string} HTML */
function operatorHeadHtml(data) {
  const c = data.current;
  const running = c ? `<div class="card card-pad"><div class="muted">Läuft gerade</div><div class="op-title">${esc(c.name)}</div>
    <div>${c.percent === null ? '' : `${c.percent} %`}${c.remaining_min ? ` · noch ${pagesFmtDur(c.remaining_min * OPERATOR_SECONDS)}` : ''}</div>${
    snoteFumeHtml(c.fumes, `run:${data.printer.id}:${c.name}`)}</div>` : '';
  return `<div class="btn-row"><a class="btn op-btn" href="#tablet?t=printer">Alle Drucker</a>
    <a class="btn op-btn" href="#printer?t=live&p=${data.printer.id}">Zur Druckerseite</a></div>
    <h2 class="op-name">${esc(data.printer.name)}</h2><p class="op-state">${operatorStateText(data)}${data.block ? ` · ${esc(data.block)}` : ''}</p>${running}`;
}
/** Fetch and draw, only when something changed (ticks and results stay). @returns {Promise<void>} */
async function operatorDraw() {
  const now = operatorNow;
  if (!now) return;
  let data;
  try { data = await api('GET', `queue/operator?printer_id=${now.pid}`); } catch (e) {
    if (!now.data) now.box.innerHTML = `<div class="empty">${esc(e.message)}</div>`;
    return;
  }
  const seen = JSON.stringify(data);
  if (operatorNow !== now || now.box.dataset.opData === seen) return;
  now.data = data;
  now.box.dataset.opData = seen;
  now.box.innerHTML = `<div class="op-view">${operatorHeadHtml(data)}${operatorNextHtml(data)}</div>`;
  operatorWire(now.box, data);
}
/** Draw anew after a start. @param {HTMLElement} box @returns {void} */
function operatorAgain(box) {
  delete box.dataset.opData;
  void operatorDraw();
}
/** Wire ticks, scan buttons and start. @param {HTMLElement} box @param {Record<string, any>} data @returns {void} */
function operatorWire(box, data) {
  $$('[data-op-tick]', box).forEach((c) => c.addEventListener('change', () => {
    const on = /** @type {HTMLInputElement} */ (c).checked;
    operatorTick(c.dataset.opTick || '', on);
    if (c.dataset.opClear) void operatorPlateCleared(c.dataset.opClear, on);
  }));
  $$('[data-op-check]', box).forEach((b) => b.addEventListener('click', lockedClick(() => operatorPhoto(Number(b.dataset.opCheck)))));
  $('[data-op-start]', box)?.addEventListener('click', lockedClick(() => queueSendDialog(data.next, data.next.printer, { job: undefined, after: () => operatorAgain(box) })));
}
/** The tick "take it off" also settles the point in "Wartet auf dich", taking it back brings the point back. @param {string} key @param {boolean} on */
async function operatorPlateCleared(key, on) {
  if (!feat('waiting_list') || viewerOnly()) return;
  try { await api(on ? 'POST' : 'DELETE', 'waiting/cleared', { key }); } catch (e) { fail(e); }
  void waitingUpdateBadge();
}
/** Scan a roll with the camera for one step. @param {number} step @returns {Promise<void>} */
async function operatorPhoto(step) {
  const file = await scanPickPhoto();
  if (!file) return;
  try {
    const found = await scanReadCodeFromFile(file);
    if (!found) { toast('Kein Code erkannt. Näher heran, gerade halten, gut beleuchten'); return; }
    await operatorScan(found.value, step);
  } catch (e) { fail(e); }
}
/** The roll or sort a code stands for. @param {string} code @returns {Promise<Record<string, any>|null>} null = no roll */
async function operatorScanned(code) {
  const link = parseQrLink(code);
  if (link) return link.kind === 'S' ? (await api('GET', 'spools')).find((/** @type {any} */ s) => s.id === Number(link.value)) || null : null;
  const sort = await scanSortForCode(code);
  return sort ? { ...sort } : null;
}
/** Same manufacturer, material and colour. @param {Record<string, any>} a scanned @param {Record<string, any>} r expected @returns {boolean} */
const operatorSameSort = (a, r) => [['manufacturer', 'manufacturer'], ['material', 'material'], ['color', 'color_name']]
  .every(([x, y]) => String(a[x] || '').trim().toLowerCase() === String(r[y] || '').trim().toLowerCase());
/**
 * The verdict on a scanned roll for a step.
 * @param {Record<string, any>} scanned
 * @param {Record<string, any>} r expected roll
 * @returns {{ ok: boolean, text: string }}
 */
function operatorVerdict(scanned, r) {
  if (scanned.id && scanned.id === r.spool_id) return { ok: true, text: '✓ Richtige Rolle' };
  if (r.spool_id && operatorSameSort(scanned, r)) return { ok: true, text: '✓ Richtige Sorte, andere Rolle als vorgeschlagen' };
  const place = r.place ? ` · Platz: ${r.place}` : '';
  return { ok: false, text: `✗ Falsche Rolle. Erwartet: ${operatorRollName(r)}${place}` };
}
/** Show the verdict; a wrong roll can be kept on purpose. @param {number} i step @param {{ ok: boolean, text: string }} v @returns {void} */
function operatorShowVerdict(i, v) {
  const box = operatorNow && $(`[data-op-result="${i}"]`, operatorNow.box);
  if (!box) return;
  box.innerHTML = `<div class="notice ${v.ok ? 'ok' : 'warn'}">${esc(v.text)}</div>${
    v.ok ? '' : '<button type="button" class="btn op-btn" data-op-anyway>Trotzdem weiter mit dieser Rolle</button>'}`;
  /** Tick the step. */
  const tick = () => {
    const c = /** @type {HTMLInputElement|null} */ ($(`[data-op-tick="roll${i}"]`, operatorNow?.box));
    if (c) { c.checked = true; operatorTick(`roll${i}`, true); }
  };
  if (v.ok) tick();
  $('[data-op-anyway]', box)?.addEventListener('click', () => { tick(); box.innerHTML = '<div class="notice warn">Bewusst mit anderer Rolle weiter.</div>'; });
  box.scrollIntoView({ block: 'nearest' });
}
/**
 * A scanned code on the operator view (camera or USB scanner). Without a step it goes to the filament it fits, else to the first one.
 * @param {string} code
 * @param {number} [step]
 * @returns {Promise<boolean>} false = not for this view (no view on screen, or a printer code)
 */
async function operatorScan(code, step) {
  const spools = operatorNow?.box.isConnected && location.hash.startsWith('#tablet?p=') ? operatorNow.data?.next?.spools : null;
  if (!spools?.length || parseQrLink(code)?.kind === 'G') return false;
  const scanned = await operatorScanned(code);
  if (!scanned) { toast('Das ist kein Code einer Rolle'); return true; }
  const fits = spools.findIndex((/** @type {any} */ r) => operatorVerdict(scanned, r).ok);
  const i = step ?? Math.max(0, fits);
  operatorShowVerdict(i, operatorVerdict(scanned, spools[i]));
  return true;
}
/** Redraw for the tablet timer, not while a window is open. @returns {void} */
function operatorTimerDraw() {
  if (!formModal.open) void operatorDraw();
}
/**
 * Draw the operator view into the tablet.
 * @param {HTMLElement} box
 * @param {number} pid
 * @returns {Promise<() => void>} the redraw for the tablet timer
 */
async function operatorShow(box, pid) {
  operatorNow = { pid, box, data: null };
  delete box.dataset.opData;
  await operatorDraw();
  return operatorTimerDraw;
}
