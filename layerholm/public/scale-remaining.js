'use strict';
/*
 * Layerholm – weigh with scale in the AMS menu (remaining weight): choose a scale, place the spool, view the result; booking happens only after saving as remainder.
 * Unverified on a real scale. Part of scale.js.
 * Prefix: scale
 */
/** how often the window asks the app for the weighing status (ms) */
const SCALE_REMAINING_INTERVAL_MS = 1500;
/** App's time limit for a stable weight (seconds) */
const SCALE_REMAINING_DEADLINE_S = 120;
/** Seconds per minute */
const SCALE_SEC = 60;

/**
 * Status of weigh-with-scale: only if the scale feature is on, the switch is on and a scale is set up, otherwise null (no button).
 * @returns {Promise<{ enabled: boolean, scales: { name: string }[] }|null>}
 */
async function scaleRemainingInfo() {
  if (!feat('scale')) return null;
  try {
    const r = await api('GET', 'scale/rest');
    return r.enabled && r.scales.length ? r : null;
  } catch { return null; /* scale part unreachable: the button is simply missing */ }
}
/**
 * Button in the AMS menu, only if weighing with a scale is possible.
 * @param {object|null} info response of scaleRemainingInfo
 * @returns {string} HTML
 */
const scaleRemainingButtonHtml = (info) => (info ? '<button type="button" class="btn block" data-m="weigh">' + iconHtml('balance') + ' Mit Waage wiegen</button>' : '');

/**
 * Content of the weigh-with-scale window.
 * @param {Spool} s spool
 * @param {string} scale name of the scale
 * @returns {string} HTML
 */
function scaleRemainingHtml(s, scale) {
  return `${illustrationsHtml('weigh')}<div class="info-box">${spoolDot(s)}<span class="grow"><b>${esc(stockSpoolTitle(s))}</b><br>
      <span class="muted small">Waage: ${esc(scale)}</span></span></div>
    <div id="sr-status" aria-live="polite" data-css="margin-top:10px;display:flow-root"></div>`;
}
/**
 * Display when a result is available: weight, empty spool, remainder, possibly a note about another spool (lid).
 * @param {any} e result from the app
 * @param {string} message message if it cannot be booked
 * @returns {string} HTML
 */
function scaleRemainingResultHtml(e, message) {
  const hint = e.hint ? `<div class="info-box" role="alert"><b>${esc(e.hint)}</b></div>` : '';
  const rest = e.net === null ? '' : `<br>Rest: <b>${fmtNum(e.net, 0)} g</b> · ${fmtPct(e.pct)}`;
  const emptyLine = e.tare ? `<br>minus Leerspule: ${fmtNum(e.tare, 0)} g` : '';
  return `${hint}<p data-css="margin:8px 0">Gewogen${e.tare === 0 ? '' : ' mit Spule'}: ${fmtNum(e.grams, 0)} g${emptyLine}${rest}</p>
    <p class="small" data-css="margin:0">Wird gebucht auf: <b>${esc(e.target_label)}</b></p>
    ${message ? `<p class="bad-txt" data-css="margin:8px 0 0">${esc(message)}</p>`
      : '<p class="muted small" data-css="margin:8px 0 0">Eine neue Messung ersetzt dieses Ergebnis. Gespeichert wird erst mit dem Knopf unten.</p>'}`;
}
/**
 * While the app waits: what to do. The countdown is only a deadline; a scale with older firmware needs "choose roll" for a roll without chip.
 * @param {number} restS seconds left
 * @returns {string} HTML
 */
function scaleRemainingWaitHtml(restS) {
  const min = Math.floor(restS / SCALE_SEC), sec = String(restS % SCALE_SEC).padStart(2, '0');
  return `<p><b>Lege die Rolle auf die Waage.</b> Das Ergebnis erscheint hier von selbst.</p>
    <p class="muted small" data-css="margin:0 0 8px">Dafür hast du noch ${min}:${sec}. Du musst die Zeit nicht abwarten.</p>
    <p class="muted small" data-css="margin:0 0 8px">Rolle ohne Chip und es passiert nichts? Dann hat deine Waage wohl eine Firmware (ihr Programm) vor Version 2.8.
      Tippe an der Waage auf „Rolle wählen“ und wähle dieselbe Rolle. Dafür muss „Erweiterte Waage (Stufe 2)“ ${
        byRole('unter Einstellungen › Waage an sein', 'an sein, das stellt ein Admin ein')}.
      Mit dieser älteren Firmware nimmst du auch eine Rolle mit Chip, die schon auflag, kurz ab und legst sie neu auf.</p>
    <p class="muted small" data-css="margin:0">Liegt ein Deckel einer anderen Rolle auf der Waage, zählt der Deckel.</p>`;
}
/**
 * Text for the state of the job in the app.
 * @param {any} a job from scale/rest (null = finished)
 * @returns {string} HTML
 */
function scaleRemainingStateHtml(a) {
  if (!a) return '<p>Das Wiegen wurde beendet. Nichts gespeichert.</p>';
  if (a.state === 'expired') return `<p class="bad-txt"><b>${esc(a.message)}</b></p>`;
  if (a.state === 'ready') return scaleRemainingResultHtml(a.result, a.message);
  return scaleRemainingWaitHtml(a.rest_s);
}
/**
 * Shows the status in the window and enables save-as-remainder only for a result that can be booked.
 * @param {{ nr: number|null, more?: number }} state state of the window (nr = result the button saves)
 * @param {any} a job
 * @returns {void}
 */
function scaleRemainingShow(state, a) {
  const box = $('#sr-status');
  if (!box) return;
  box.style.minHeight = `${box.offsetHeight}px`; // a shorter result must not pull the buttons of the window up under the finger
  box.innerHTML = scaleRemainingStateHtml(a);
  state.nr = a && a.state === 'ready' && a.result.bookable ? a.result.nr : null;
  state.more = state.nr === null ? 0 : a.result.more;
  const buttonEl = /** @type {HTMLButtonElement|null} */ ($('#modal button[type=submit]'));
  if (buttonEl) buttonEl.disabled = state.nr === null;
}
/**
 * Fetches the app's status once and shows it.
 * @param {{ done: boolean, nr: number|null, more?: number }} state
 * @returns {Promise<boolean>} true if polling should continue (the job is still running)
 */
async function scaleRemainingFetch(state) {
  try {
    const a = (await api('GET', 'scale/rest')).job;
    if (state.done) return false;
    scaleRemainingShow(state, a);
    return !!a && a.state !== 'expired';
  } catch (e) { scaleRemainingShow(state, null); toast(e.message); return false; }
}
/**
 * Polls the app periodically for the status until the window is closed or the job ends (expired, finished).
 * @param {{ done: boolean, nr: number|null, more?: number }} state
 * @returns {Promise<void>}
 */
async function scaleRemainingPoll(state) {
  while (!state.done && await scaleRemainingFetch(state)) await new Promise((next) => setTimeout(next, SCALE_REMAINING_INTERVAL_MS));
}
/**
 * Saves the displayed result as the spool's remainder (only after clicking the button).
 * @param {{ done: boolean, nr: number|null, more?: number, saved?: boolean }} state
 * @param {function(): (void|Promise<void>)} after redraw afterwards
 * @returns {Promise<false|void>}
 */
async function scaleRemainingSave(state, after) {
  if (state.nr === null || !remainingHeavierOk(state.more)) return false;
  const r = await api('POST', 'scale/rest/confirm', { nr: state.nr });
  state.saved = true;
  state.done = true;
  toast(`Rest gespeichert: ${fmtNum(r.net, 0)} g`);
  await remainingOfferEmpty(r.spool_id, r.net);
  await after();
}
/**
 * Window closed: stop polling and, if nothing was saved, end the job in the app.
 * @param {{ done: boolean, saved?: boolean }} state
 * @returns {void}
 */
function scaleRemainingEnd(state) {
  state.done = true;
  if (state.saved) return;
  api('POST', 'scale/rest/cancel', {}).catch(() => {}); // the job expires after 2 minutes anyway
  toast('Wiegen beendet, nichts gespeichert');
}
/**
 * Starts the job in the app and opens the window that waits for the scale.
 * @param {Spool} s spool
 * @param {string} scale name of the chosen scale
 * @param {function(): (void|Promise<void>)} after redraw afterwards
 * @returns {Promise<void>}
 */
async function scaleRemainingWait(s, scale, after) {
  try { await api('POST', 'scale/rest', { spool_id: s.id, scale }); } catch (e) { fail(e); return; }
  const state = { done: false, nr: null };
  formOpenModal({ title: 'Mit Waage wiegen', body: scaleRemainingHtml(s, scale), submitLabel: 'Als Rest speichern', cancelLabel: 'Abbrechen',
    onSubmit: () => scaleRemainingSave(state, after) });
  scaleRemainingShow(state, { state: 'waiting', rest_s: SCALE_REMAINING_DEADLINE_S });
  formAfterClose(() => scaleRemainingEnd(state));
  scaleRemainingPoll(state);
}
/**
 * With several scales: choose a scale, then wait.
 * @param {Spool} s spool
 * @param {{ name: string }[]} scales
 * @param {function(): (void|Promise<void>)} after
 * @returns {void}
 */
function scaleRemainingScaleChoose(s, scales, after) {
  formOpenModal({
    title: 'Welche Waage?',
    body: `<label class="field">Waage<select name="scale">${scales.map((w) => `<option value="${esc(w.name)}">${esc(w.name)}</option>`).join('')}</select></label>`,
    submitLabel: 'Weiter',
    /** Continue: the waiting window opens only once this one is closed. @param {Object<string, any>} d form values @returns {void} */
    onSubmit(d) { setTimeout(() => scaleRemainingWait(s, d.scale, after), FOCUS_DELAY_MS); },
  });
}
/**
 * Weigh-with-scale from the AMS menu: the app uses a single scale directly, with several it asks.
 * @param {Spool} s spool
 * @param {function(): (void|Promise<void>)} after redraw afterwards
 * @returns {Promise<void>}
 */
async function scaleRemainingStart(s, after) {
  try {
    const info = await api('GET', 'scale/rest');
    if (!info.enabled || !info.scales.length) { toast('Keine Waage eingerichtet'); return; }
    if (info.scales.length === 1) scaleRemainingWait(s, info.scales[0].name, after);
    else scaleRemainingScaleChoose(s, info.scales, after);
  } catch (e) { fail(e); }
}
