'use strict';
/* Layerholm – calendar (feature "calendar", needs "board"): delivery dates as day, week or
   month view. Days with too much work are marked (more orders than allowed or more print hours than the
   printers can manage – limits in the header, server: lib/billing/sales.js calendar and day check). On a PC an order can be
   dropped onto another day by dragging; when setting a date (project window) a note appears if the day
   is already full – ignore it or take the suggested free day. */
// Prefix: calendar – global names of this file are called calendar… or CALENDAR_… (tools/global-names.mjs checks this)

const CALENDAR_STAGE = { request: 'Anfrage', quote: 'Angebot', printing: 'In Druck', finished: 'Fertig', delivered: 'Abgeholt' };
const CALENDAR_WD = ['Mo', 'Di', 'Mi', 'Do', 'Fr', 'Sa', 'So'];
const CALENDAR_MONTH_CELLS = 42; // 6 weeks – that way every month including clipped weeks fits the grid
const CALENDAR_WEEK_DAYS = 7;
const CALENDAR_MAX_CHIPS_PER_DAY = 4; // const CALENDAR_MAX_CHIPS_PER_DAY = 4; // in month view, the rest as a "+ n more" chip
const CALENDAR_CONFIRM_MAX_ITEMS = 8;
const CALENDAR_VIEWS = [['day', 'Tag'], ['week', 'Woche'], ['month', 'Monat']];
const calendarUi = { view: null, day: null }; // view: day | week | month; day: reference day (YYYY-MM-DD)
/**
 * Noon instead of midnight: this way the daylight-saving switch does not shift the date
 * @param {string} s YYYY-MM-DD
 * @returns {Date}
 */
const calendarDate = (s) => new Date(`${s}T12:00:00`);
/**
 * Day shifted by n days.
 * @param {string} s YYYY-MM-DD
 * @param {number} n days, also negative
 * @returns {string} YYYY-MM-DD
 */
const calendarAdd = (s, n) => {
  const d = calendarDate(s);
  d.setDate(d.getDate() + n);
  return localIsoDate(d);
};
/**
 * Monday of the week the day falls in.
 * @param {string} s YYYY-MM-DD
 * @returns {string} YYYY-MM-DD
 */
const calendarMonday = (s) => {
  const d = calendarDate(s);
  d.setDate(d.getDate() - ((d.getDay() + 6) % 7));
  return localIsoDate(d);
};

/**
 * Order with delivery date (server: verkauf/kalender)
 * @typedef {object} CalendarItem
 * @property {number} id
 * @property {string} date YYYY-MM-DD
 * @property {string} name
 * @property {string} [customer]
 * @property {string} stage
 * @property {number} [hours] open print hours
 * @property {number} [price]
 * @property {boolean} [done]
 */
/**
 * Calendar data: entries and load per day.
 * @typedef {object} CalendarData
 * @property {CalendarItem[]} items
 * @property {Object<string,{count:number,hours?:number,full?:boolean}>} days load per day
 * @property {{max:number,hours:number,printers:number,per_printer:number}} limits
 */
/**
 * Check of a day (server: calendar day check)
 * @typedef {object} CalendarDayCheck
 * @property {string} date YYYY-MM-DD
 * @property {number} count orders on that day, including this one
 * @property {number} [hours] print hours, including this one
 * @property {boolean} too_much
 * @property {string} [next_free] next day with room
 * @property {CalendarItem[]} items
 * @property {{max:number,hours:number}} limits
 */

/** Page „Kalender“ in the remembered view. @returns {Promise<void>} */
async function renderCalendar() {
  routerSetTitle('Kalender'); routerSetTopinfo('');
  if (!feat('board') || !feat('calendar')) {
    view.innerHTML = `<div class="empty">Der Kalender ist ausgeschaltet (braucht die ${esc(featTitle('board'))}).<br>` +
      `${featSwitchHtml('#settings?g=features&amp;f=f_calendar')}</div>`; return; }
  calendarUi.view = calendarUi.view || legacyValue('calendarView', store.get('calendarView', 'month'));
  calendarUi.day = calendarUi.day || localIsoDate(new Date());
  const { from, to } = calendarRange();
  const data = await api('GET', `sales/calendar?from=${from}&to=${to}`);
  /** @type {Object<string, CalendarItem[]>} entries per day (YYYY-MM-DD) */
  const byDay = {};
  for (const it of data.items) (byDay[it.date] = byDay[it.date] || []).push(it);
  const { title, body } = calendarUi.view === 'month' ? calendarMonthView(data, byDay, from) : calendarUi.view === 'week' ? calendarWeekView(data, byDay, from,
    to) : calendarDayView(data, byDay);
  view.innerHTML = `${calendarBarHtml(title)}
    ${body}
    ${calendarFootHtml(data)}`;
  calendarWireNav();
  calendarWireItems();
  calendarWireDrop(data);
  $('#calendar-lim')?.addEventListener('click', () => calendarLimitsDialog(data));
}
ROUTES['calendar'] = renderCalendar;

/** Period of the view; the month starts on the Monday of its first week @returns {{ from: string, to: string }} */
function calendarRange() {
  if (calendarUi.view === 'day') return { from: calendarUi.day, to: calendarUi.day };
  if (calendarUi.view === 'week') { const from = calendarMonday(calendarUi.day); return { from, to: calendarAdd(from, CALENDAR_WEEK_DAYS - 1) }; }
  const d = calendarDate(calendarUi.day);
  const from = calendarMonday(localIsoDate(new Date(d.getFullYear(), d.getMonth(), 1)));
  return { from, to: calendarAdd(from, CALENDAR_MONTH_CELLS - 1) };
}

/**
 * Order as a draggable card in the day, details in the tooltip.
 * @param {CalendarItem} it
 * @returns {string} HTML
 */
function calendarChipHtml(it) {
  const tip = `${it.name}${it.customer ? ` (${it.customer})` : ''} · ${CALENDAR_STAGE[it.stage] || ''}${it.hours ? ` · ${pagesFmtHours(it.hours)} Druck` : ''}`;
  return `<div class="calendar-it st-${it.stage}${it.done ? ' done' : ''}" data-kp="${it.id}" draggable="true" tabindex="0" role="button" title="${esc(tip)}">` +
    `${esc(it.name)}</div>`;
}
/**
 * Load in the day header: count and print hours, ⚠ if the day is full
 * @param {CalendarData} data
 * @param {string} day YYYY-MM-DD
 * @returns {string} HTML
 */
function calendarLoadHtml(data, day) {
  const load = data.days[day];
  if (!load) return '';
  return `<span class="calendar-load${load.full ? ' full' : ''}" title="${load.count} ${plural(load.count,
      'Projekt', 'Projekte')}${load.hours ? `, ${pagesFmtHours(load.hours)} Druck` : ''}${load.full
    ? '. Viel für einen Tag' : ''}">${load.full ? '⚠ ' : ''}${load.count}${
    load.hours ? ` · ${load.hours < 1 ? pagesFmtHours(load.hours) : `${fmtNum(load.hours, 0)} h`}` : ''}</span>`;
}
/**
 * Extra classes of a day cell (today, full).
 * @param {CalendarData} data
 * @param {string} day YYYY-MM-DD
 * @returns {string}
 */
const calendarDayClasses = (data, day) => `${day === localIsoDate(new Date()) ? ' today' : ''}${data.days[day] && data.days[day].full ? ' full' : ''}`;

/**
 * On a narrow screen a day of the month has no room for names: a bar with the number of orders, a tap shows the day.
 * @param {string} day YYYY-MM-DD
 * @param {number} count orders of the day
 * @param {boolean} [full] more than the limits of a day
 * @returns {string} HTML
 */
function calendarCountHtml(day, count, full) {
  if (!count) return '';
  const label = `${count} ${plural(count, 'Projekt', 'Projekte')} am ${fmtDate(day)}${full ? '. Viel für einen Tag' : ''}`;
  return `<button type="button" class="calendar-count" data-goday="${day}" aria-label="${label}">${full ? '⚠ ' : ''}${count}</button>`;
}
/**
 * Month grid over 6 weeks starting on Monday.
 * @param {CalendarData} data
 * @param {Object<string, CalendarItem[]>} byDay orders per day
 * @param {string} from first day of the grid
 * @returns {{ title: string, body: string }}
 */
function calendarMonthView(data, byDay, from) {
  const month = calendarDate(calendarUi.day).getMonth();
  const cells = Array.from({ length: CALENDAR_MONTH_CELLS }, (_, i) => calendarAdd(from, i));
  /** Cell of one day. */
  const cellHtml = (d) => {
    const list = byDay[d] || [];
    const more = list.length > CALENDAR_MAX_CHIPS_PER_DAY ? `<button type="button" class="calendar-more" data-goday="${d}">+ ${
      list.length - CALENDAR_MAX_CHIPS_PER_DAY} weitere</button>` : '';
    return `<div class="calendar-day${calendarDate(d).getMonth() !== month ? ' other' : ''}${calendarDayClasses(data, d)}" data-kd="${d}">
        <div class="calendar-dh"><button type="button" class="calendar-num" data-goday="${d}">${calendarDate(d).getDate()}</button>${calendarLoadHtml(data, d)}</div>
        ${list.slice(0, CALENDAR_MAX_CHIPS_PER_DAY).map(calendarChipHtml).join('')}${more}${calendarCountHtml(d, list.length, data.days[d]?.full)}</div>`;
  };
  return {
    title: calendarDate(calendarUi.day).toLocaleDateString('de-DE', { month: 'long', year: 'numeric' }),
    body: `<div class="calendar-grid calendar-month">${CALENDAR_WD.map((w) => `<div class="calendar-wd">${w}</div>`).join('')}
      ${cells.map(cellHtml).join('')}</div>`,
  };
}
/**
 * Week view Monday to Sunday.
 * @param {CalendarData} data
 * @param {Object<string, CalendarItem[]>} byDay orders per day
 * @param {string} from Monday
 * @param {string} to Sunday
 * @returns {{ title: string, body: string }}
 */
function calendarWeekView(data, byDay, from, to) {
  const cells = Array.from({ length: CALENDAR_WEEK_DAYS }, (_, i) => calendarAdd(from, i));
  /** Cell of one day; an empty one is a single line on a phone (style.css) and still takes a dragged project. */
  const cellHtml = (d, i) => `<div class="calendar-day${calendarDayClasses(data, d)}${byDay[d] ? '' : ' free'}" data-kd="${d}">
        <div class="calendar-dh"><button type="button" class="calendar-num" data-goday="${d}">${CALENDAR_WD[i]} ${calendarDate(d).getDate()}.${
          d === localIsoDate(new Date()) ? '<span class="calendar-now"> · Heute</span>' : ''}</button>${calendarLoadHtml(data, d)}</div>
        ${(byDay[d] || []).map(calendarChipHtml).join('') || '<div class="muted small calendar-none">–</div>'}</div>`;
  return { title: `Woche ${fmtDate(from)} – ${fmtDate(to)}`, body: `<div class="calendar-grid calendar-week">${cells.map(cellHtml).join('')}</div>` };
}
/**
 * Day view as a list with a warning if the day is full.
 * @param {CalendarData} data
 * @param {Object<string, CalendarItem[]>} byDay orders per day
 * @returns {{ title: string, body: string }}
 */
function calendarDayView(data, byDay) {
  const list = byDay[calendarUi.day] || [];
  const load = data.days[calendarUi.day];
  const warning = load && load.full ? `<div class="notice warn">⚠ Viel für einen Tag: ${load.count} ${plural(load.count,
      'Projekt', 'Projekte')}${load.hours ? ` und ca. ${pagesFmtHours(
    load.hours)} Druck` : ''} (Grenze ${data.limits.max} ${plural(data.limits.max, 'Projekt', 'Projekte')} bzw. ${fmtNum(data.limits.hours, 0)} h).</div>` : '';
  /** Entry of one order. */
  const row = (it) => `<button class="item pick" data-kp="${it.id}"><span class="grow"><b>${esc(it.name)}</b><div class="line2">${esc([it.customer, CALENDAR_STAGE[it.stage],
    it.hours
    ? `${pagesFmtHours(it.hours)} Druck offen` : ''].filter(Boolean).join(' · '))}</div></span>${it.price ? `<span class="price">${fmtEur(it.price)}</span>` : ''}</button>`;
  return {
    title: calendarDate(calendarUi.day).toLocaleDateString('de-DE', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' }),
    body: `${warning}
      <div class="card">${list.map(row).join('') || '<div class="empty">Keine Projekte an diesem Tag.</div>'}</div>`,
  };
}
/**
 * Header with view selection, paging and title.
 * @param {string} title title of the period
 * @returns {string} HTML
 */
function calendarBarHtml(title) {
  return `<div class="board-bar">
      <div class="seg" role="group" aria-label="Ansicht">${CALENDAR_VIEWS.map(([v, l]) => `<button type="button" data-kv="${v}" class="${calendarUi.view === v
        ? 'on' : ''}">${l}</button>`).join('')}</div>
      <span class="board-steps"><button type="button" class="btn" data-kn="-1" aria-label="zurück">‹</button><button type="button" class="btn" data-kn="0">Heute</button>` +
        `<button type="button" class="btn" data-kn="1" aria-label="weiter">›</button></span>
      <b class="calendar-title">${esc(title)}</b></div>`;
}
/**
 * Limits per day (admin: change) and usage hint
 * @param {CalendarData} data
 * @returns {string} HTML
 */
function calendarFootHtml(data) {
  const isAdminUser = isAdmin();
  const limits = data.limits;
  const chips = deviceMode() === 'pc' ? 'Projekt auf einen anderen Tag ziehen, um den Termin zu verschieben.' : 'Projekt antippen zum Öffnen.';
  const hint = calendarUi.view === 'month'
    ? `<span class="calendar-hint-chips">${chips}</span><span class="calendar-hint-count">Tippe auf einen Balken, dann siehst du die Projekte des Tages.</span>` : chips;
  return `<p class="muted small" data-css="margin:8px 2px">Grenze je Tag: ${limits.max} ${plural(limits.max,
      'Projekt', 'Projekte')} oder ${fmtNum(limits.hours, 0)} h Druck (${limits.printers} Drucker × ${fmtNum(
    limits.per_printer, 0)} h).
      ${hint}${isAdminUser ? '<br><button type="button" class="linkbtn" id="calendar-lim">Grenze ändern</button>' : ''}</p>`;
}

/**
 * Shift the reference day by n steps of the view; n = 0 → today.
 * @param {number} n steps, also negative
 * @returns {void}
 */
function calendarStep(n) {
  if (!n) { calendarUi.day = localIsoDate(new Date()); return; }
  if (calendarUi.view === 'day') { calendarUi.day = calendarAdd(calendarUi.day, n); return; }
  if (calendarUi.view === 'week') { calendarUi.day = calendarAdd(calendarUi.day, CALENDAR_WEEK_DAYS * n); return; }
  const d = calendarDate(calendarUi.day);
  calendarUi.day = localIsoDate(new Date(d.getFullYear(), d.getMonth() + n, 1));
}
/** Attaches view selection, paging and jump to a day. @returns {void} */
function calendarWireNav() {
  $$('[data-kv]', view).forEach((b) => b.addEventListener('click', () => {
    calendarUi.view = b.dataset.kv;
    store.set('calendarView', calendarUi.view);
    renderCalendar();
  }));
  $$('[data-kn]', view).forEach((b) => b.addEventListener('click', () => {
    calendarStep(Number(b.dataset.kn));
    renderCalendar();
  }));
  $$('[data-goday]', view).forEach((b) => b.addEventListener('click', () => {
    calendarUi.day = b.dataset.goday;
    calendarUi.view = 'day';
    renderCalendar();
  }));
}
/** Make orders open on click and draggable. @returns {void} */
function calendarWireItems() {
  $$('[data-kp]', view).forEach((el) => {
    el.addEventListener('click', () => salesOpenProject(Number(el.dataset.kp), renderCalendar));
    el.addEventListener('dragstart', (e) => {
      e.dataTransfer.setData('text/plain', el.dataset.kp);
      el.classList.add('dragging');
    });
    el.addEventListener('dragend', () => el.classList.remove('dragging'));
  });
}
/** Drag onto a day: move the date @param {CalendarData} data @returns {void} */
function calendarWireDrop(data) {
  $$('[data-kd]', view).forEach((cell) => {
    cell.addEventListener('dragover', (e) => {
      e.preventDefault();
      cell.classList.add('drop');
    });
    cell.addEventListener('dragleave', (e) => { if (!cell.contains(/** @type {Node} */ (e.relatedTarget))) cell.classList.remove('drop'); });
    cell.addEventListener('drop', async (e) => {
      e.preventDefault(); cell.classList.remove('drop');
      const id = Number(e.dataTransfer.getData('text/plain'));
      const item = data.items.find((x) => x.id === id);
      if (!item || item.date === cell.dataset.kd) return;
      await calendarMoveTo(item, cell.dataset.kd);
    });
  });
}
/**
 * Reschedule a delivery date – first check whether the day would then be too full (confirmation).
 * @param {CalendarItem} item
 * @param {string} day new day YYYY-MM-DD
 * @returns {Promise<void>}
 */
async function calendarMoveTo(item, day) {
  try {
    /** The changed delivery date for the question. */
    const lines = (/** @type {any} */ seen, /** @type {any} */ now) => (seen.date === now.date ? [] : [`• Liefertermin: jetzt ${now.date ? fmtDate(now.date) : 'ohne Datum'}`]);
    /** The date the server holds now. */
    const load = async () => { const p = await api('GET', `projects/${item.id}`); return p && { date: p.due_date || null }; };
    if (!await formChangesTap({ date: item.date || null }, { load, lines, redraw: () => renderCalendar() })) return;
    const check = await api('GET', `sales/calendar/day?date=${day}&project=${item.id}`);
    if (check.too_much && !(await calendarConfirmFull(check, item.name))) return;
    await api('PUT', `projects/${item.id}`, { due_date: day });
    toast(`„${item.name}“ → ${fmtDate(day)}`); renderCalendar();
  } catch (err) { fail(err); }
}
/** Dialog for the limits of a full day (orders, print hours per printer). @param {CalendarData} data @returns {void} */
function calendarLimitsDialog(data) {
  // the question compares with the server's values at opening time; the fields may show a default instead
  const stored = api('GET', 'settings').catch(() => ({ ...state.settings }));
  formOpenModal({
    title: 'Grenzen für einen vollen Tag', submitLabel: 'Speichern',
    body: `<div class="form-grid"><label class="field">Projekte je Tag (höchstens)<input type="number" min="1" max="50" name="cal_max_orders" value="${data.limits.max}"></label>
      <label class="field">Druckstunden je Drucker und Tag<input type="text" inputmode="numeric" name="cal_hours" value="${String(data.limits.per_printer).replace('.',
        ',')}"></label></div>
      <p class="small muted">Druckstunden zählen aus der Warteschlange der Projekte (noch offene Dateien). Die Grenzen sind nur ein Hinweis, du kannst Termine immer setzen.</p>`,
    /**
     * Save the limits for orders and print hours per day.
     * @param {Object<string, any>} _f form values
     * @param {HTMLFormElement} form
     * @returns {Promise<false|void>}
     */
    async onSubmit(_f, form) {
      /** The limits as the server takes them. */
      const build = (/** @type {Object<string, any>} */ x) => ({ cal_max_orders: x.cal_max_orders, cal_hours: String(x.cal_hours).replace(',', '.') });
      const edit = await formChangesCheck(form, { build, seen: await stored, load: () => api('GET', 'settings') });
      if (!edit) return false;
      if (Object.keys(edit.body).length) state.settings = await api('PUT', 'settings', edit.body);
      toast('Gespeichert'); renderCalendar();
    },
  });
}

/**
 * Text of the confirmation with the day's orders and the next free day.
 * @param {CalendarDayCheck} check
 * @param {string} name name of the moved order
 * @returns {string} HTML
 */
function calendarConfirmBodyHtml(check, name) {
  const items = check.items.length ? `<div class="card">${check.items.slice(0, CALENDAR_CONFIRM_MAX_ITEMS).map((i) => `<div class="item"><span class="grow">${esc(
    i.name)}<div class="line2">${esc([i.customer, CALENDAR_STAGE[i.stage]].filter(Boolean).join(' · '))}</div></span></div>`).join('')}</div>` : '';
  return `<p data-css="margin-top:0">Am <b>${fmtDate(check.date)}</b> ${plural(check.count, 'stünde', 'stünden')} mit „${esc(name)}“ <b>${check.count} ${plural(check.count,
      'Projekt', 'Projekte')}</b>${check.hours ? ` mit ca. <b>${pagesFmtHours(
    check.hours)}</b> Druck` : ''} an, mehr als die Grenze (${check.limits.max} ${plural(check.limits.max, 'Projekt', 'Projekte')} bzw. ${fmtNum(check.limits.hours, 0)} h).</p>
        ${items}
        ${check.next_free ? `<p class="small">Nächster Tag mit Platz: <b>${fmtDate(check.next_free)}</b></p>` : ''}`;
}
/**
 * Confirmation when a day would become too full: proceed anyway or cancel.
 * @returns {Promise<boolean>} true = move anyway
 * @param {CalendarDayCheck} chk
 * @param {string} name name of the moved order
 */
function calendarConfirmFull(chk, name) {
  return new Promise((resolve) => {
    // open only after the running event (otherwise the drop closes the window again right away)
    setTimeout(() => {
      formOpenModal({
        title: 'Viel an diesem Tag', submitLabel: 'Trotzdem', cancelLabel: 'Abbrechen',
        body: calendarConfirmBodyHtml(chk, name),
        async onSubmit() { resolve(true); },
      });
      // closing without "proceed anyway" = cancel; resolve(false) after resolve(true) has no effect
      formAfterClose(() => setTimeout(() => resolve(false), 0));
    }, 0);
  });
}

/**
 * Hint text on the load of the chosen delivery day.
 * @param {CalendarDayCheck} check
 * @param {string} day YYYY-MM-DD
 * @returns {string} HTML
 */
function calendarDueHintHtml(check, day) {
  const others = check.count - 1; // without this order
  if (check.too_much) {
    return `<div class="notice warn" data-css="margin:0">⚠ Am ${fmtDate(day)} stehen schon <b>${others} ${others === 1 ? 'Projekt' : 'Projekte'}</b>${check.hours
      ? ` (mit diesem ca. ${pagesFmtHours(check.hours)} Druck)` : ''} an. Viel für einen Tag.
        ${check.next_free ? `<button type="button" class="btn sm" id="due-next" data-css="margin-left:6px">${fmtDate(
          check.next_free)} nehmen</button>` : ''} <span class="muted">Oder so lassen.</span></div>`;
  }
  if (others > 0) return `<span class="muted">Am ${fmtDate(day)} ${others === 1 ? 'steht schon 1 Projekt' : `stehen schon ${others} Projekte`} an, passt noch.</span>`;
  return '';
}
/**
 * Hint in the project window as soon as a delivery date is chosen (text only – the window stays open).
 * @param {HTMLInputElement} input date field
 * @param {HTMLElement|null} box place for the hint
 * @param {number|null} projectId null for a new project
 * @returns {Promise<void>}
 */
async function calendarDueDayHint(input, box, projectId) {
  if (!box) return;
  const day = input.value;
  if (!day || !feat('board')) { box.innerHTML = ''; return; }
  let check;
  // without an answer simply no hint – the date can still be set
  try { check = await api('GET', `sales/calendar/day?date=${day}${projectId ? `&project=${projectId}` : ''}`); } catch {
    box.innerHTML = '';
    return;
  }
  if (input.value !== day) return; // inbetween another day was chosen
  box.innerHTML = calendarDueHintHtml(check, day);
  $('#due-next', box)?.addEventListener('click', () => {
    input.value = check.next_free;
    calendarDueDayHint(input, box, projectId);
  });
}
