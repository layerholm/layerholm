'use strict';
/* Layerholm – timeline per printer (feature "printer_timeline", server: lib/printing/timeline.js), shown in the queue.
   Read only: no start, no dragging. A tap on an entry opens its card in the queue below.
   The bars are a picture of the list under them: keyboard and screen reader use the list.
   Depends on: basics.js (api, esc, $), pages.js (pagesFmtDur), queue.js (queueRender).
   Classic script: all top-level names are global – do not rename. */
// Prefix: timeline – global names in this file are called timeline… or TIMELINE_… (tools/global-names.mjs checks this)

/** How often an open timeline asks again */
const TIMELINE_REFRESH_MS = 15000;
const TIMELINE_MS_PER_HOUR = 3600000;
/** Width of one hour; a plan that is wider than the card scrolls inside it */
const TIMELINE_PX_PER_HOUR = 16;
/** The axis always shows at least this many hours */
const TIMELINE_MIN_HOURS = 6;
/** Up to this span the axis has a mark every 3 hours, above it every 6 */
const TIMELINE_FINE_HOURS = 48;
/** How long an opened card stays marked */
const TIMELINE_MARK_MS = 2000;
/** Hours between two marks of the axis: short span and long span */
const TIMELINE_STEP_FINE = 3, TIMELINE_STEP_COARSE = 6;
const TIMELINE_S_PER_MINUTE = 60;
/** Positions are percentages with this many decimals */
const TIMELINE_DECIMALS = 3;
const TIMELINE_PERCENT = 100;

/** Time, with weekday and date from another day on. @param {string} iso @returns {string} */
function timelineTime(iso) {
  const date = new Date(iso);
  const time = date.toLocaleTimeString('de-DE', { hour: '2-digit', minute: '2-digit' });
  if (date.toDateString() === new Date().toDateString()) return time;
  return `${date.toLocaleDateString('de-DE', { weekday: 'short', day: '2-digit', month: '2-digit' })}, ${time}`;
}

/**
 * Start and end of the axis: from the current full hour to the last planned end.
 * @param {Record<string, any>[]} lanes
 * @param {number} now
 * @returns {{ from: number, to: number }} ms
 */
function timelineScale(lanes, now) {
  const from = new Date(now).setMinutes(0, 0, 0);
  const ends = lanes.flatMap((l) => [l.running?.end, ...l.items.map((i) => i.end)]).filter(Boolean).map((e) => Date.parse(e));
  const last = Math.max(from + TIMELINE_MIN_HOURS * TIMELINE_MS_PER_HOUR, ...ends);
  return { from, to: from + Math.ceil((last - from) / TIMELINE_MS_PER_HOUR) * TIMELINE_MS_PER_HOUR };
}

/** Place of a point in time on the axis in percent. @param {{from: number, to: number}} scale @param {number} ms @returns {number} */
const timelinePercent = (scale, ms) => Number((((ms - scale.from) * TIMELINE_PERCENT) / (scale.to - scale.from)).toFixed(TIMELINE_DECIMALS));

/**
 * Marks of the axis: full hours of this device's clock, midnight with the date (also across a clock change).
 * @param {{from: number, to: number}} scale
 * @returns {string} HTML
 */
function timelineAxisHtml(scale) {
  const step = scale.to - scale.from > TIMELINE_FINE_HOURS * TIMELINE_MS_PER_HOUR ? TIMELINE_STEP_COARSE : TIMELINE_STEP_FINE;
  const marks = [];
  for (let at = scale.from; at < scale.to; at += TIMELINE_MS_PER_HOUR) {
    const date = new Date(at), hour = date.getHours();
    if (hour % step) continue;
    const day = hour === 0;
    const text = day ? date.toLocaleDateString('de-DE', { weekday: 'short', day: '2-digit', month: '2-digit' })
      : date.toLocaleTimeString('de-DE', { hour: '2-digit', minute: '2-digit' });
    marks.push(`<span class="tl-tick${day ? ' tl-day' : ''}" data-css="left:${timelinePercent(scale, at)}%">${text}</span>`);
  }
  return `<div class="tl-axis">${marks.join('')}</div>`;
}

/**
 * One bar.
 * @param {{from: number, to: number}} scale
 * @param {{ start: number, end: number, css: string, mark: string, name: string, id: number|null }} bar
 * @returns {string} HTML
 */
function timelineBarHtml(scale, bar) {
  const left = timelinePercent(scale, bar.start), width = Math.max(0, timelinePercent(scale, bar.end) - left);
  const open = bar.id == null ? '' : ` data-tl-open="${bar.id}"`;
  // the number is shown whole or not at all, the name of a planned one only in a wide bar (style.css)
  return `<span class="tl-seg ${bar.css}"${open} title="${esc(`${bar.mark} ${bar.name}`)}" data-css="left:${left}%;width:${width}%"><span class="tl-mark">${
    bar.mark}</span><span class="tl-label">${esc(bar.name)}</span></span>`;
}

/**
 * Marks of the dates of the entries on this printer, as far as they are on the axis.
 * @param {{from: number, to: number}} scale
 * @param {Record<string, any>[]} items
 * @returns {string} HTML
 */
function timelineDueMarksHtml(scale, items) {
  const dates = new Map(items.filter((i) => i.due).map((i) => [i.due.at, i.due.state]));
  return [...dates].filter(([at]) => Date.parse(at) >= scale.from && Date.parse(at) <= scale.to)
    .map(([at, state]) => `<span class="tl-due${state === 'late' ? ' late' : ''}" data-css="left:${timelinePercent(scale, Date.parse(at))}%">◆</span>`).join('');
}

/**
 * The track of one printer.
 * @param {{from: number, to: number}} scale
 * @param {Record<string, any>} lane
 * @param {number} now
 * @returns {string} HTML
 */
function timelineTrackHtml(scale, lane, now) {
  const run = lane.running?.end
    ? timelineBarHtml(scale, { start: now, end: Date.parse(lane.running.end), css: 'run', mark: '▶', name: lane.running.name, id: lane.running.entry_id }) : '';
  const planned = lane.items.map((i, n) => timelineBarHtml(scale, { start: Date.parse(i.start), end: Date.parse(i.end), id: i.entry_id,
    css: `plan${i.due?.state === 'late' ? ' late' : ''}`, mark: String(n + 1), name: i.name })).join('');
  return `<div class="tl-name">${esc(lane.name)}</div><div class="tl-track">${run}${planned}${timelineDueMarksHtml(scale, lane.items)}<span class="tl-now"
    data-css="left:${timelinePercent(scale, now)}%"></span></div>`;
}

/**
 * The bars of all printers on one axis, in their own scroll area.
 * @param {Record<string, any>[]} lanes
 * @param {number} now
 * @returns {string} HTML
 */
function timelineChartHtml(lanes, now) {
  const scale = timelineScale(lanes, now);
  const width = Math.round(((scale.to - scale.from) / TIMELINE_MS_PER_HOUR) * TIMELINE_PX_PER_HOUR);
  return `<div class="tl-scroll" tabindex="0" role="region" data-tl-key="scroll" aria-label="Balken der Zeitleiste, mit den Pfeiltasten seitlich rollen.
    Alle Angaben stehen auch in der Liste darunter."><div aria-hidden="true" class="tl-plot" data-css="width:max(100%, calc(${width}px + 3.5rem))">
    ${timelineAxisHtml(scale)}${lanes.map((l) => timelineTrackHtml(scale, l, now)).join('')}</div></div>
    <p class="small muted tl-legend">▶ läuft · gestrichelt: vorgeschlagen · ◆ Termin · rot: Termin passt nicht</p>`;
}

/** When the printer is free, in words. @param {Record<string, any>} lane @returns {string} */
function timelineFreeText(lane) {
  if (lane.offline) return printerLinkWord(lane.offline);
  if (lane.block) return 'nimmt nichts an';
  if (!lane.free_at) return 'frei: Ende unbekannt';
  if (!lane.running && !lane.items.length) return 'jetzt frei';
  const word = lane.items.length ? 'laut Plan frei ab' : 'frei ab';
  return `${word} ${timelineTime(lane.free_at)}${lane.running?.paused ? ' (frühestens, Druck pausiert)' : ''}`;
}

/** Last known state of a printer the app cannot reach. @param {Record<string, any>} off @returns {string} */
function timelineOfflineText(off) {
  const why = off.silent && off.ready !== false ? 'Der Drucker sendet keine Daten. Prüfe die Seriennummer.' : `Der Drucker ist ${printerLinkWord(off)}.`;
  if (!off.seen) return `${why} Die App hat noch keinen Stand von ihm.`;
  if (!off.printing) return `${why} Letzter Stand ${off.seen}: Er druckte nicht.`;
  const percent = off.percent == null ? '' : `, ${off.percent} %`;
  const rest = off.remaining_min == null ? '' : `, damals noch ${pagesFmtDur(off.remaining_min * TIMELINE_S_PER_MINUTE)}`;
  return `${why} Letzter Stand ${off.seen}: Er druckte ${off.file ? `„${off.file}“` : 'eine Datei'}${percent}${rest}.`;
}

/** Warnings and notes of one printer. @param {Record<string, any>} lane @returns {string} HTML */
function timelineNotesHtml(lane) {
  const run = lane.running;
  const notes = [run?.paused ? 'Der Druck ist pausiert. Das Ende verschiebt sich.' : '',
    run && !run.end ? 'Der Drucker nennt keine Restzeit. Der Plan rechnet ab jetzt.' : '',
    lane.maintenance_due ? `Wartung fällig: ${lane.maintenance_due}. Der Plan verschiebt sich dafür nicht.` : ''];
  return notes.filter(Boolean).map((t) => `<p class="small warn-txt tl-note">⚠ ${esc(t)}</p>`).join('');
}

/**
 * A printer that is away or blocked is named below the folded list, never only inside it. Printers with the same words share a line.
 * @param {Record<string, any>[]} lanes
 * @returns {string} HTML
 */
function timelineAlarmHtml(lanes) {
  const names = new Map();
  for (const l of lanes) {
    for (const text of [l.offline ? timelineOfflineText(l.offline) : '', l.block].filter(Boolean)) names.set(text, [...(names.get(text) || []), l.name]);
  }
  return [...names].map(([text, list]) => `<p class="small warn-txt tl-note">⚠ ${esc(list.join(', '))}: ${esc(text)}</p>`).join('');
}

/** The date of an entry in words. @param {Record<string, any>|null} due @returns {string} */
function timelineDueText(due) {
  if (!due) return '';
  const date = `${due.word} ${due.date.split('-').reverse().join('.')}`;
  if (due.state === 'late') return `⚠ ${date}: Der Termin passt nicht mehr`;
  return due.state === 'open' ? `⚠ ${date}: noch nicht alles eingeplant` : date;
}

/** A tappable line of the list. @param {number|null} id @param {string} key @param {string[]} parts title and details @returns {string} HTML */
function timelineLineHtml(id, key, [title, ...details]) {
  const text = `<b>${esc(title)}</b><span class="small muted">${esc(details.filter(Boolean).join(' · '))}</span>`;
  return id == null ? `<li><div class="tl-line">${text}</div></li>`
    : `<li><button type="button" class="tl-line" data-tl-open="${id}" data-tl-key="${key}">${text}</button></li>`;
}

/** The running print of a printer. @param {Record<string, any>} lane @returns {string} HTML */
function timelineRunningHtml(lane) {
  const run = lane.running;
  if (!run) return '';
  const state = run.paused ? 'Druck pausiert' : 'läuft';
  return timelineLineHtml(run.entry_id, `${lane.id}-run`, [`▶\u00a0${run.name}`, run.percent == null ? state : `${state}, ${run.percent} %`,
    run.end ? `Ende ${timelineTime(run.end)}` : 'Ende unbekannt']);
}

/** One planned copy. @param {Record<string, any>} item @param {number} n place on this printer @param {number} pid @returns {string} HTML */
function timelineItemHtml(item, n, pid) {
  return timelineLineHtml(item.entry_id, `${pid}-${n}`, [`${n + 1}.\u00a0${item.name}`, `${timelineTime(item.start)} bis ${timelineTime(item.end)}`,
    'von der App vorgeschlagen', item.change ? 'Filament wechseln' : '', item.quiet_run ? 'läuft in die Ruhezeit' : item.quiet_shift ? 'nach der Ruhezeit' : '',
    timelineDueText(item.due)]);
}

/** List of one printer. @param {Record<string, any>} lane @returns {string} HTML */
function timelineLaneHtml(lane) {
  const lines = timelineRunningHtml(lane) + lane.items.map((i, n) => timelineItemHtml(i, n, lane.id)).join('');
  return `<section class="tl-lane"><h3>${esc(lane.name)} <span class="small muted">${esc(timelineFreeText(lane))}</span></h3>
    ${timelineNotesHtml(lane)}${lines ? `<ul>${lines}</ul>` : '<p class="small muted tl-note">Nichts geplant.</p>'}</section>`;
}

/** The same plan as text, folded: the bars show it. @param {Record<string, any>[]} lanes @param {Record<string, any>[]} unplanned @returns {string} HTML */
function timelineListHtml(lanes, unplanned) {
  const list = lanes.map(timelineLaneHtml).join('') + timelineUnplannedHtml(unplanned);
  const prints = lanes.reduce((n, l) => n + l.items.length + (l.running ? 1 : 0), 0);
  const count = prints ? `: ${prints} ${plural(prints, 'Druck', 'Drucke')} auf ${lanes.length} ${plural(lanes.length, 'Drucker', 'Druckern')}` : '';
  const notes = list.split('tl-note">⚠').length - 1;
  const hints = notes ? ` · ⚠ ${notes} ${plural(notes, 'Hinweis', 'Hinweise')}` : '';
  return foldBarHtml('timeline', `Plan als Liste${count}${hints}`, list);
}

/** Entries the plan leaves out. @param {Record<string, any>[]} list @returns {string} HTML */
function timelineUnplannedHtml(list) {
  if (!list.length) return '';
  const lines = list.map((u) => timelineLineHtml(u.entry_id, `open-${u.entry_id}`, [u.name, u.count > 1 ? `${u.count} Stück` : '', u.reason,
    timelineDueText(u.due)])).join('');
  return `<section class="tl-lane"><h3>Nicht eingeplant</h3><ul>${lines}</ul></section>`;
}

/** A date that does not work stands on the card of its entry, not only in the folded list. @param {Element} root @param {Record<string, any>} data @returns {void} */
function timelineDueCards(root, data) {
  const items = [...(data.printers || []).flatMap((/** @type {Record<string, any>} */ l) => l.items), ...(data.unplanned || [])];
  const bad = new Map(items.filter((i) => i.due && i.due.state !== 'ok').map((i) => [String(i.entry_id), timelineDueText(i.due)]));
  root.querySelectorAll('[data-qdue]').forEach((el) => {
    const text = data.enabled ? bad.get(el.getAttribute('data-qdue') || '') : '';
    el.innerHTML = text ? `<div class="small warn-txt">${esc(text)}</div>` : '';
  });
}

/** The card folded to its heading: no printer can be planned, so the queue with its upload button stays on top. @param {string} more @returns {string} HTML */
const timelineFoldedHtml = (more) => `<details class="card card-pad tl-card tl-folded"><summary><b>Zeitleiste je Drucker</b>
  <span class="small muted">kein Drucker planbar</span></summary><p class="small muted">Noch kein Drucker verbunden. Die Zeitleiste zeigt nur Drucker,
  mit denen die App verbunden ist.</p>${more}</details>`;

/**
 * The whole card.
 * @param {Record<string, any>} data answer of GET queue/timeline
 * @returns {string} HTML ('' = feature off)
 */
function timelineHtml(data) {
  if (!data.enabled) return '';
  const now = Date.now();
  if (!data.printers.length) return timelineFoldedHtml(timelineUnplannedHtml(data.unplanned));
  const body = timelineChartHtml(data.printers, now) + timelineListHtml(data.printers, data.unplanned) + timelineAlarmHtml(data.printers);
  return `<div class="card card-pad tl-card"><h2>Zeitleiste je Drucker</h2>${body}</div>`;
}

/** Show the card of an entry below; a new entry has none yet, then the queue is drawn again. @param {Element} root @param {string} id @returns {void} */
function timelineOpen(root, id) {
  const card = /** @type {HTMLElement|null} */ (root.querySelector(`[data-qitem="${Number(id)}"]`));
  if (!card) { void queueRender(); return; }
  queueUnfold(card);
  card.scrollIntoView({ block: 'center' });
  card.focus({ preventScroll: true });
  card.classList.add('tl-hit');
  setTimeout(() => card.classList.remove('tl-hit'), TIMELINE_MARK_MS);
}

/**
 * Replace the content and keep the scroll position and the keyboard focus.
 * @param {HTMLElement & { tlHtml?: string }} box
 * @param {string} html
 * @returns {void}
 */
function timelineFill(box, html) {
  if (box.tlHtml === html) return;
  const left = box.querySelector('.tl-scroll')?.scrollLeft || 0;
  const key = box.contains(document.activeElement) ? document.activeElement?.getAttribute('data-tl-key') : null;
  const open = box.querySelector('details')?.open;
  box.tlHtml = html;
  box.innerHTML = html;
  const fold = box.querySelector('details');
  if (fold && open) fold.open = true;
  const scroll = box.querySelector('.tl-scroll');
  if (scroll) scroll.scrollLeft = left;
  if (key) /** @type {HTMLElement|null} */ (box.querySelector(`[data-tl-key="${key}"]`))?.focus({ preventScroll: true });
}

/**
 * Ask for the timeline and draw it; a failed refresh keeps the last picture and says so.
 * @param {HTMLElement} box
 * @param {Element} root the queue
 * @returns {Promise<void>}
 */
async function timelineDraw(box, root) {
  try {
    const data = await api('GET', 'queue/timeline');
    timelineFill(box, timelineHtml(data));
    timelineDueCards(root, data);
    box.querySelector('.tl-stale')?.remove();
  } catch {
    if (!box.querySelector('.tl-stale')) box.insertAdjacentHTML('afterbegin', '<p class="small warn-txt tl-stale">⚠ Zeitleiste gerade nicht erreichbar.</p>');
  }
}

/**
 * Put the timeline into a box of the queue and keep it current.
 * @param {HTMLElement|null} box
 * @param {Element} root the queue around it, with the cards of the entries
 * @returns {void}
 */
function timelineMount(box, root) {
  if (!box || !feat('printer_timeline') || !feat('queue')) return;
  box.addEventListener('click', (e) => {
    const hit = /** @type {Element} */ (e.target).closest('[data-tl-open]');
    if (hit) timelineOpen(root, hit.getAttribute('data-tl-open') || '');
  });
  void timelineDraw(box, root);
  const timer = setInterval(() => {
    if (!box.isConnected) clearInterval(timer);
    else if (!document.hidden && !formModal.open) void timelineDraw(box, root);
  }, TIMELINE_REFRESH_MS);
}
