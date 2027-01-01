'use strict';
/* Layerholm – dunning (feature dunning, server: lib/billing/dunning.js). Reminders page next to the invoices:
   filters (level, status, year, search), overdue invoices with last and next level, earlier reminders;
   in an invoice's document window its reminders and the create-reminder button; creating a reminder (level, fee, deadline, text), then as
   PDF download or by email. Limits (days per level, fees, deadline) are set by the admin at the bottom. */
// Prefix: dunning (reminder) – global names in this file are named dunning… or DUNNING_… (tools/global-names.mjs checks this)

/**
 * Types of the dunning feature (overdue invoices, created reminder).
 * @typedef {{ id: number, no: string, date?: string, customer?: string, email?: string, open: number, fees_open?: number, total_due: number, days_overdue: number,
 *   due_date: string,
 *   last: { title?: string, date: string }|null, next_level: number|null, next_due: boolean, next_title?: string,
 *   next_waited?: number, next_wait_days?: number, customer_kind?: string, fee_rules?: { suggestion: number, max: number, reason: string }[], test?: boolean,
 *   sample?: boolean }} DunItem
 *   overdue invoice (server: invoice dunning-list endpoint; fee_rules = per level suggestion, maximum and reason from lib/billing/dunning-fees.js)
 * @typedef {{ items: DunItem[], levels: { level: number, title: string }[],
 *   config: { waitDays: number[], fees: number[], payDays: number, flat_fee?: number }, texts: Object<number, string> }} DunData
 * @typedef {{ id: number, title: string, level: number, fee: number, open_amount: number, total_due: number, fees_due: number, pay_until: string, date?: string }} DunCreated
 *   created reminder
 */

/**
 * Sent reminder in the list (server: rechnung/mahnungen?…, lib/billing/dunning-list.js).
 * @typedef {{ id: number, invoice_id: number, no: string, level: number, title: string, date: string, pay_until: string, fee: number,
 *   open_amount: number, total_due: number, customer?: string, customer_no?: string, open: number, invoice_label?: string, status: 'open'|'paid'|'done' }} DunSent
 */

const DUNNING_TEXT_HINT = '{frist} wird durch die neue Zahlungsfrist ersetzt.';
const DUNNING_YEARS = 6; // years to choose from (the current one and five before)
const DUNNING_SEARCH_DELAY_MS = 300; // only search once typing has paused briefly
const DUNNING_STATES = [['', 'alle Stände'], ['open', 'offen'], ['paid', 'bezahlt'], ['done', 'erledigt (storniert, gutgeschrieben)']];
const DUNNING_STATE_PILL = { open: 'wet', paid: 'ok', done: '' };
/** Shown name of a dunning state */
const DUNNING_STATE_NAME = { open: 'offen', paid: 'bezahlt', done: 'erledigt' };
// Filters of the page (kept when coming back): level, state, year, search
const dunningUi = { level: '', status: '', year: '', q: '' };

/** Reminders page: filters, overdue invoices (remind now), sent reminders and (admin) settings. @returns {Promise<void>} */
async function renderDunnings(qs) {
  routerSetTitle('Mahnungen'); routerSetTopinfo('');
  // link to one invoice (#dunnings?no=…): search for its number, without other filters
  if (qs?.get('no')) Object.assign(dunningUi, { level: '', status: '', year: '', q: qs.get('no') });
  if (!feat('dunning')) {
    view.innerHTML = '<div class="empty">Das Mahnwesen ist ausgeschaltet.<br>' + `${featSwitchHtml('#settings?g=features&f=f_dunning')}</div>`;
    return;
  }
  const data = await api('GET', 'invoices/reminder-list');
  const dueNow = data.items.filter((x) => x.next_level && x.next_due);
  routerSetTopinfo(dueNow.length ? `${dueNow.length} fällig` : '');
  view.innerHTML = `${dunningFilterHtml(data)}
    <div id="dun-lists"><div class="empty">lädt …</div></div>
    ${isAdmin() ? dunningSettingsHtml(data) : ''}`;
  dunningWireFilter(data);
  dunningWireSettings();
  await dunningDrawLists(data);
}
ROUTES.dunnings = renderDunnings;

/**
 * Filter row: level, status, year, search by invoice number or customer.
 * @param {DunData} data
 * @returns {string} HTML
 */
function dunningFilterHtml(data) {
  const currentYear = new Date().getFullYear();
  const years = ['', ...Array.from({ length: DUNNING_YEARS }, (_, i) => String(currentYear - i))];
  /** Select field with options [value, label]. */
  const select = (id, label, options, current) => `<select id="${id}" aria-label="${label}">${options.map(([k, l]) => `<option value="${
    esc(k)}"${k === current ? ' selected' : ''}>${esc(
    l)}</option>`).join('')}</select>`;
  return `<div class="btn-row" data-css="margin-bottom:8px;flex-wrap:wrap">
      ${select('dun-f-level', 'Mahnstufe', [['', 'alle Stufen'], ...data.levels.map((l) => [String(l.level), l.title])], dunningUi.level)}
      ${select('dun-f-status', 'Stand', DUNNING_STATES, dunningUi.status)}
      ${select('dun-f-year', 'Jahr', years.map((y) => [y, y || 'alle Jahre']), dunningUi.year)}
      <input type="search" class="search" id="dun-f-q" aria-label="Mahnungen suchen" placeholder="Rechnungsnummer oder Kunde" value="${esc(dunningUi.q)}"
        data-css="flex:1;min-width:160px"></div>`;
}
/** Wire up the filters: selection immediately, search after a short typing pause; only the lists are redrawn (focus stays). @param {DunData} data @returns {void} */
function dunningWireFilter(data) {
  ['level', 'status', 'year'].forEach((k) => $(`#dun-f-${k}`).addEventListener('change', (e) => {
    dunningUi[k] = /** @type {HTMLSelectElement} */ (e.target).value;
    dunningDrawLists(data).catch(fail);
  }));
  let timer = 0;
  inputEl('#dun-f-q').addEventListener('input', (e) => {
    dunningUi.q = /** @type {HTMLInputElement} */ (e.target).value;
    clearTimeout(timer);
    timer = setTimeout(() => { dunningDrawLists(data).catch(fail); }, DUNNING_SEARCH_DELAY_MS);
  });
}
/**
 * Overdue invoices after the filters: search (number, customer), level = next level, invoice year; for the status
 * paid/settled there is nothing left to remind.
 * @param {DunItem[]} items
 * @returns {DunItem[]}
 */
function dunningFilterOverdue(items) {
  if (dunningUi.status && dunningUi.status !== 'open') return [];
  const words = dunningUi.q.toLowerCase().split(/\s+/).filter(Boolean);
  return items.filter((x) => (!dunningUi.level || x.next_level === Number(dunningUi.level)) && (!dunningUi.year || String(x.date || '').startsWith(`${dunningUi.year}-`))
    && words.every((w) => `${x.no} ${x.customer || ''}`.toLowerCase().includes(w)));
}
/**
 * Render both lists: overdue invoices (filtered in the browser) and sent reminders (filtered by the server).
 * @param {DunData} data
 * @returns {Promise<void>}
 */
async function dunningDrawLists(data) {
  const box = $('#dun-lists');
  if (!box) return;
  const query = new URLSearchParams({ ...dunningUi, status: dunningUi.status });
  const sent = /** @type {DunSent[]} */ (await api('GET', `invoices/reminders?${query}`));
  const overdue = dunningFilterOverdue(data.items);
  const filtered = Object.values(dunningUi).some(Boolean);
  box.innerHTML = `<div class="section-title"><span>Jetzt mahnen</span></div>
    <p class="muted small" data-css="margin:0 2px 8px">Überfällige Rechnungen. <b>Fällig</b> heißt: Die nächste Stufe ist laut Einstellung dran (Tage
      nach Fälligkeit bzw. nach der letzten Stufe).${overdue.some((x) => x.test) ? ' Testrechnungen stehen sofort hier, damit du das Mahnen ausprobieren kannst.' : ''}</p>
    <div class="card">${overdue.map(dunningRowHtml).join('') || illustrationsEmptyHtml(filtered ? 'Keine Treffer.' : 'Keine überfälligen Rechnungen.')}</div>
    <div class="section-title"><span>Bisherige Mahnungen</span><small class="muted">${sent.length}</small></div>
    <div class="card">${sent.map(dunningSentRowHtml).join('') || `<div class="empty">${filtered ? 'Keine Treffer.' : 'Noch keine Mahnungen.'}</div>`}</div>`;
  $$('[data-dun]', box).forEach((b) => b.addEventListener('click', () => dunningDialog(data, data.items.find((x) => x.id === Number(b.dataset.dun)))));
  // tap a sent reminder → invoice with payments, all reminders (PDF) and related documents
  $$('[data-dunsent]', box).forEach((b) => b.addEventListener('click', () => invoiceReceiptDialog(Number(b.dataset.dunsent), () => renderDunnings())));
}
/**
 * Row of a sent reminder.
 * @param {DunSent} x
 * @returns {string} HTML
 */
function dunningSentRowHtml(x) {
  const state = legacyValue('invoiceState', x.status);
  return `<button type="button" class="item pick" data-dunsent="${x.invoice_id}"><span class="grow"><b>${esc(x.title)}</b> · ${esc(x.no)} · ${esc(x.customer || 'ohne Kunde')}
      <div class="line2">${fmtDate(x.date)} · zahlbar bis ${fmtDate(x.pay_until)}${x.fee ? ` · Gebühr ${fmtEur(x.fee)}` : ''}</div></span>
    <span class="price-box"><span class="price">${fmtEur(x.total_due)}</span>
      <span class="pill ${DUNNING_STATE_PILL[state] || ''}">${esc(DUNNING_STATE_NAME[state] || x.status)}</span></span></button>`;
}

/**
 * In an invoice's document window: its reminders (each as PDF) and – if it is overdue and a level is still open –
 * the create button, which opens the usual reminder dialog (same rules: only after the due date, yellow
 * hint if the level is too early). Without the dunning feature the section stays empty.
 * @param {HTMLElement|null} box
 * @param {number} invoiceId
 * @param {string} invoiceNo invoice number (file name of the PDF)
 * @param {function(): void} after after creating
 * @returns {Promise<void>}
 */
async function dunningInvoiceDraw(box, invoiceId, invoiceNo, after) {
  // Wind-down mode (invoices turned off): an admin can still send reminders for open invoices (the server allows only that)
  const runout = !feat('invoicing') && isAdmin();
  if (!box || !(feat('dunning') || runout)) return;
  let list, data;
  // without data (e.g. network down) the document window stays as it is – reminders can then still be sent via the reminders page
  try { [list, data] = await Promise.all([api('GET', `invoices/reminders/${invoiceId}`), api('GET', 'invoices/reminder-list')]); } catch { return; }
  const item = data.items.find((x) => x.id === invoiceId);
  if (!list.length && !(item && item.next_level)) return;
  box.innerHTML = dunningInvoiceHtml(list, item);
  $$('[data-dunpdf]', box).forEach((b) => b.addEventListener('click', () => {
    const m = list.find((x) => x.id === Number(b.dataset.dunpdf));
    invoiceReceiptDownload(`invoices/reminder/${m.id}/pdf`, `${m.title.replace(/[^\wäöüÄÖÜß-]+/g, '')}_${invoiceNo}-M${m.level}.pdf`);
  }));
  $('#dun-create', box)?.addEventListener('click', () => {
    formModal.close();
    setTimeout(() => dunningDialog(data, item, after), 0);
  });
}
/**
 * Reminders section in the document window.
 * @param {DunCreated[]} list reminders of the invoice (with date)
 * @param {DunItem|undefined} item entry of the reminder list if the invoice is overdue
 * @returns {string} HTML
 */
function dunningInvoiceHtml(list, item) {
  const rows = list.map((m) => `<div class="item" data-css="padding:6px 10px"><span class="grow small">${esc(m.title)} · ${fmtDate(m.date)}${m.fee
    ? ` · Gebühr ${fmtEur(m.fee)}` : ''}</span><button type="button" class="btn sm" data-dunpdf="${m.id}">${iconHtml('download')} PDF</button></div>`).join('');
  const later = item && !item.next_due ? '<small class="muted">laut Einstellung noch nicht dran</small>' : '';
  const button = item && item.next_level ? `<div class="btn-row" data-css="margin-top:6px"><button type="button" class="btn sm${item.next_due
    ? ' primary' : ''}" id="dun-create" data-leave>⚠ ${esc(item.next_title)} erstellen</button>${later}</div>` : '';
  return `<div class="section-title"><span>Mahnungen</span></div>${rows ? `<div class="card">${rows}</div>` : ''}${button}`;
}

/**
 * List entry of an overdue invoice with last and next level.
 * @param {DunItem} x
 * @returns {string} HTML
 */
function dunningRowHtml(x) {
  const last = x.last ? `zuletzt: ${esc(x.last.title || '')} am ${fmtDate(x.last.date)}` : 'noch nicht gemahnt';
  const next = !x.next_level ? '<span class="pill">alle Stufen erstellt</span>'
    : `<span class="pill${x.next_due ? ' warn' : ''}">${x.next_due ? 'fällig: ' : 'später: '}${esc(x.next_title)}</span>`;
  return `<button class="item pick" data-dun="${x.id}"><span class="grow"><b>${esc(x.no)}</b>${x.test
    ? ' <span class="pill warn">Test</span>' : ''}${x.sample ? ' <span class="pill warn">Beispiel</span>' : ''} · ${esc(x.customer || 'ohne Kunde')}
      <div class="line2">${dunningOverdueText(x)} · ${last}</div></span>
    <span class="price-box"><span class="price">${fmtEur(x.total_due)}</span>${dunningFeesNote(x)}${next}</span></button>`;
}

/** How long overdue; a test invoice dunned before its due date only names that date. @param {DunItem} x @returns {string} */
function dunningOverdueText(x) {
  return x.test && x.due_date >= today() ? `fällig am ${fmtDate(x.due_date)}`
    : `${x.days_overdue} ${x.days_overdue === 1 ? 'Tag' : 'Tage'} überfällig (fällig ${fmtDate(x.due_date)})`;
}
/** Note under the total: how much of it are fees of earlier reminders. @param {DunItem} x @returns {string} HTML */
function dunningFeesNote(x) {
  return x.fees_open ? `<small>davon Mahngebühr ${fmtEur(x.fees_open)}</small>` : '';
}
/**
 * Fee range of the level (1-based) for this invoice; without a server value the configured fee.
 * @param {DunData} data
 * @param {DunItem} item
 * @param {number} level level, 1-based
 * @returns {{ suggestion: number, max: number, reason: string }}
 */
const dunningFeeRule = (data, item, level) => (item.fee_rules && item.fee_rules[level - 1])
  || { suggestion: data.config.fees[level - 1] || 0, max: data.config.fees[level - 1] || 0, reason: '' };
/**
 * Suggested fee of the level for the input field, with a decimal comma
 * @param {DunData} data
 * @param {DunItem} item
 * @param {number} level level, 1-based
 * @returns {string}
 */
const dunningFeeText = (data, item, level) => String(dunningFeeRule(data, item, level).suggestion).replace('.', ',');
/**
 * Hint under the fee field: maximum amount and reason (first level free, cap per customer kind).
 * @param {DunData} data
 * @param {DunItem} item
 * @param {number} level level, 1-based
 * @returns {string} Text
 */
const dunningFeeHint = (data, item, level) => {
  const rule = dunningFeeRule(data, item, level);
  if (!rule.reason) return '';
  // the remaining-maximum text only if part of it is already used up (otherwise the same amount would appear twice)
  const alreadyInBase = rule.reason.includes(`höchstens ${String(rule.max).replace('.', ',')} €`);
  return rule.max > 0 && !alreadyInBase ? `${rule.reason} (hier noch höchstens ${fmtEur(rule.max)})` : rule.reason;
};

/**
 * Form of the reminder dialog (level, fee, deadline, text).
 * @param {DunData} data
 * @param {DunItem} item
 * @param {number} level suggested level
 * @returns {string} HTML
 */
function dunningDialogBodyHtml(data, item, level) {
  return `<p class="small" data-css="margin-top:0">${esc(item.customer)} · offen <b>${fmtEur(item.total_due)}</b>${item.fees_open
    ? ` (davon Mahngebühr ${fmtEur(item.fees_open)})` : ''} · ${dunningOverdueText(item)}</p>
      ${dunningEarlyHintHtml(item)}
      <div class="form-grid">
        <label class="field">Stufe<select name="level">${data.levels.map((l) => `<option value="${l.level}"${l.level === level ? ' selected' : ''}>${esc(l.title)}</option>`).join(
          '')}</select></label>
        <label class="field">Mahngebühr (€)<input type="text" inputmode="decimal" name="fee" value="${dunningFeeText(data, item, level)}">
          <small class="muted" id="dun-fee-hint">${esc(dunningFeeHint(data, item, level))}</small></label>
        <label class="field">Neue Frist (Tage)<input type="number" name="pay_days" min="1" max="60" value="${data.config.payDays}"></label>
        <label class="field full">Text <small class="muted">${esc(DUNNING_TEXT_HINT)}</small><textarea name="text" rows="5">${esc(data.texts[level] || '')}</textarea></label>
      </div>`;
}
/**
 * Hint if the configured waiting time for the next level has not elapsed yet. Deliberately only a hint, not a
 * block: sometimes a reminder should go out earlier (e.g. after talking to the customer).
 * @param {DunItem} item
 * @returns {string} HTML (empty if the level is already due)
 */
function dunningEarlyHintHtml(item) {
  if (item.test && item.due_date >= today()) {
    return `<div class="notice warn">⚠ Diese Rechnung ist noch nicht fällig (fällig am ${fmtDate(item.due_date)}). Zum Ausprobieren kannst du trotzdem mahnen.
      Die neue Frist zählt ab der Fälligkeit.</div>`;
  }
  if (!item.next_level || item.next_due || !item.next_wait_days) return '';
  const since = item.last ? `der letzten Mahnung (${esc(item.last.title || 'Mahnung')})` : 'der Fälligkeit';
  return `<div class="notice warn">⚠ Seit ${since} sind erst <b>${item.next_waited ?? 0} von ${item.next_wait_days} ${plural(item.next_wait_days, 'Tag', 'Tagen')}</b> vergangen,
    die du für ${esc(item.next_title || 'diese Stufe')} eingestellt hast. Du kannst trotzdem mahnen.</div>`;
}
/** What creating and preview send. @param {DunItem} item @param {Object<string, any>} f form values @returns {object} */
const dunningBody = (item, f) => ({ level: Number(f.level), fee: f.fee, pay_days: f.pay_days, text: f.text, open_seen: item.open });
/**
 * Create the reminder and then open the window with the result. open_seen: after a payment in between, no letter goes out unseen.
 * @param {DunItem} item
 * @param {Object<string, any>} f form values
 * @param {function(): void} after redraw
 * @returns {Promise<void>}
 */
async function dunningCreate(item, f, after) {
  const body = dunningBody(item, f);
  const created = await formChangesOvertaken(() => api('POST', `invoices/${item.id}/reminder`, body), after);
  if (!created) return;
  toast(`${created.title} erstellt`);
  formNext(() => dunningDoneDialog(created, item)); // open the next window only after this one is closed
  after();
}
/**
 * Create a reminder: level (suggested; all levels sent → the last), fee, deadline, text
 * @param {DunData} data
 * @param {DunItem|undefined} item
 * @param {function(): void} [after] redraw afterwards (default: reminders page; from the document window the invoice book)
 * @returns {void}
 */
function dunningDialog(data, item, after = renderDunnings) {
  if (!item) return;
  const level = item.next_level || data.levels.length;
  formOpenModal({
    title: `Mahnung zu Rechnung ${item.no}`, submitLabel: 'Erstellen',
    body: dunningDialogBodyHtml(data, item, level),
    onSubmit: (f) => dunningCreate(item, f, after),
  });
  // a letter has no page in the app: its preview is the PDF
  invoicePreviewButton((f) => dunningBody(item, f), (body) => invoiceReceiptDownload(`invoices/preview/reminder/${item.id}?pdf=1`, 'Vorschau_Mahnung.pdf', body));
  // level changed → suggest matching fee and text
  const levelSelect = selectionField('#modal [name="level"]');
  levelSelect.addEventListener('change', () => {
    const newLevel = Number(levelSelect.value);
    inputEl('#modal [name="fee"]').value = dunningFeeText(data, item, newLevel);
    const hint = $('#dun-fee-hint');
    if (hint) hint.textContent = dunningFeeHint(data, item, newLevel);
    textareaEl('#modal [name="text"]').value = data.texts[newLevel] || '';
  });
}

/** After creating: download the PDF or send it by email @param {DunCreated} dunning @param {DunItem} item @returns {void} */
function dunningDoneDialog(dunning, item) {
  const fileName = `${dunning.title.replace(/[^\wäöüÄÖÜß-]+/g, '')}_${item.no}-M${dunning.level}.pdf`;
  formOpenModal({
    title: `${dunning.title} zu ${item.no}`, submitLabel: 'Fertig', cancelLabel: 'Schließen', onSubmit() {},
    body: `<p class="small" data-css="margin-top:0">Offener Betrag ${fmtEur(dunning.total_due)}${dunning.fees_due ? ` (davon Mahngebühr ${fmtEur(
      dunning.fees_due)})` : ''}, zahlbar bis ${fmtDate(dunning.pay_until)}.</p>
      <div class="btn-row"><button type="button" class="btn" id="dun-pdf">${iconHtml('download')} PDF</button>${feat('email')
        ? '<button type="button" class="btn primary" id="dun-mail">' + iconHtml('mail') + ' Per E-Mail</button>' : ''}</div>`,
  });
  $('#dun-pdf').addEventListener('click', () => invoiceReceiptDownload(`invoices/reminder/${dunning.id}/pdf`, fileName));
  $('#dun-mail')?.addEventListener('click', () => {
    formModal.close();
    setTimeout(() => dunningMailDialog(dunning, item), 0);
  });
}

/** Send the reminder as a PDF attachment by email to the customer. @param {DunCreated} dunning @param {DunItem} item @returns {void} */
function dunningMailDialog(dunning, item) {
  formOpenModal({
    title: `${dunning.title} per E-Mail`, submitLabel: 'Senden',
    body: `<div class="form-grid"><label class="field full">An<input type="email" name="to" value="${esc(item.email || '')}" required></label>
      <label class="field full">Betreff<input type="text" name="subject" value="${esc(`${dunning.title} zu Rechnung ${item.no}`)}"></label>
      <label class="field full">Text<textarea name="text" rows="5">Guten Tag,\n\nanbei ${dunning.level === 1
        ? 'unsere Zahlungserinnerung' : `unsere ${dunning.title}`} zur Rechnung ${esc(item.no)}.\nOffen sind ${fmtEur(dunning.total_due)}, zahlbar bis ${
        fmtDate(dunning.pay_until)}.\n\nMit freundlichen Grüßen</textarea></label></div>
      <p class="small muted">Die Mahnung hängt als PDF an.</p>`,
    /** Send the reminder; the window says so meanwhile. */
    async onSubmit(f, form) {
      const sent = invoiceMailSending(form);
      await api('POST', 'mail/receipt', { dunning_id: dunning.id, to: f.to, subject: f.subject, text: f.text }).finally(sent);
      toast('Gesendet');
    },
  });
}

/**
 * Settings (admin): days until the level, fees, new deadline
 * @param {DunData} data
 * @returns {string} HTML
 */
function dunningSettingsHtml(data) {
  /** Input field for a list of numbers. */
  const row = (name, values, label) => `<label class="field">${label}<input type="text" name="${name}" value="${values.map((v) => String(v).replace('.', ',')).join(
    ' ; ')}"></label>`;
  return `<details class="card card-pad" data-css="margin-top:12px"><summary><b>Mahnstufen einstellen</b></summary>
    <form id="dun-cfg" class="form-grid" data-css="margin-top:8px">
      ${row('dun_days', data.config.waitDays, `Tage bis zur Stufe (${data.levels.map((l) => l.title).join(' ; ')})`)}
      ${row('dun_fees', data.config.fees, 'Gebühr je Stufe für Privatkunden und Vereine (€, nur tatsächliche Kosten)')}
      <label class="field">Pauschale für Firma und Behörde (€)<input type="text" inputmode="decimal" name="dun_flat_fee"
        value="${String(data.config.flat_fee ?? 40).replace('.', ',')}"><small class="muted">höchstens 40 €, einmal je Rechnung</small></label>
      <label class="field">Neue Zahlungsfrist (Tage)<input type="number" name="dun_pay_days" min="1" max="60" value="${data.config.payDays}"></label>
      <div class="field" data-css="justify-content:end"><button class="btn primary" type="submit">Speichern</button></div>
    </form><p class="small muted">Die Tage zählen bei der Zahlungserinnerung ab Fälligkeit der Rechnung, danach ab der vorigen Stufe. Die erste Stufe ist immer
      gebührenfrei. Privatkunden und Vereine: alle Gebühren einer Rechnung zusammen höchstens 5 €. Firma und Behörde: Pauschale nach § 288 Abs. 5 BGB
      einmal je Rechnung. Welche Art ein Kunde ist, stellst du in der Kundenkarte ein (Vorgabe: privat).
      Verzugszinsen kannst du im Text nennen. Keine Rechtsberatung: im Zweifel selbst prüfen.</p></details>`;
}
/** „7 ; 14 ; 14“ → [7, 14, 14] (comma allowed as decimal separator) @param {string} s @returns {number[]} */
const dunningParseList = (s) => String(s).split(/[;\s]+/).filter(Boolean).map((x) => Number(x.replace(',', '.')));
/** Saves the dunning level settings if the form is shown. @returns {void} */
function dunningWireSettings() {
  const form = formEl('#dun-cfg');
  if (!form) return;
  const seen = { ...state.settings };
  /** The dunning settings of the form. @param {Object<string, any>} d @returns {Object<string, any>} */
  const build = (d) => ({ dun_days: dunningParseList(d.dun_days), dun_fees: dunningParseList(d.dun_fees), dun_pay_days: d.dun_pay_days,
        dun_flat_fee: d.dun_flat_fee });
  form.addEventListener('submit', lockedSubmit(async (e) => {
    e.preventDefault();
    try {
      if (!(await formChangesSettings(form, build, seen))) return;
      toast('Gespeichert'); renderDunnings();
    } catch (err) { fail(err); }
  }));
}
