/* Layerholm – offer by link (feature offer_accept) in the project window, and the working steps of the calculation (feature work_steps).
   Server: lib/billing/offer-release.js, lib/billing/work-steps.js. */
// Prefix: offer… (tools/global-names.mjs checks this)

/** Is the offer box part of this project window? @param {{ id?: number }} p @returns {boolean} */
const offerShownFor = (p) => !!p.id && feat('offer_accept') && feat('invoicing') && !featSlim() && !viewerOnly() && !areaOff('customers') && !areaOff('prices');

/** Characters of an ISO date without the time */
const OFFER_DATE_CHARS = 10;

/** One line about the accepted or declined version. @param {any} o release @returns {string} */
const offerAnswerText = (o) => `Fassung ${o.version} über ${fmtEur(o.total)} am ${fmtDate(o.answered_at.slice(0, OFFER_DATE_CHARS))} ${
  o.state === 'declined' ? 'wurde abgelehnt' : 'wurde angenommen'}${o.answer_name ? ` von ${esc(o.answer_name)}` : ''}.`;

/** What the box says about the newest release. @param {any} o release, null = none @returns {string} HTML */
function offerStatusHtml(o) {
  if (!o) return '<div class="small muted">Noch nicht für den Kunden freigegeben.</div>';
  if (o.state === 'withdrawn') return '<div class="small muted">Die Freigabe ist zurückgezogen. Der Kunde sieht kein Angebot.</div>';
  const answered = o.state === 'accepted' || o.state === 'declined';
  const head = answered ? `<b>${offerAnswerText(o)}</b>` : `Fassung ${o.version} über ${fmtEur(o.total)} ist freigegeben, gültig bis ${fmtDate(o.valid_until)}.`;
  const note = o.changed ? '<div class="notice warn small">Preis oder Positionen sind seit der Freigabe geändert. Der Kunde kann nichts annehmen, bis du neu freigibst.' +
    `${answered ? ' Die Antwort gilt für die alte Fassung.' : ''}</div>` : o.expired ? '<div class="notice warn small">Abgelaufen. Gib es neu frei.</div>' : '';
  const earlier = o.earlier && !answered ? `<div class="small muted">Früher: ${offerAnswerText({ ...o.earlier, state: 'accepted' })}</div>` : '';
  return `<div class="small">${head}</div>${o.answer_message ? `<div class="small muted">„${esc(o.answer_message)}“</div>` : ''}${note}${earlier}`;
}

/** Buttons of the box. @param {any} o release, null = none @returns {string} HTML */
function offerButtonsHtml(o) {
  const label = o && o.state !== 'withdrawn' ? 'Neu freigeben' : 'Angebot für den Kunden freigeben';
  return `<button type="button" class="btn sm" id="pj-offer-release" data-leave>${iconHtml('link')} ${label}</button>${
    o?.state === 'open' ? '<button type="button" class="btn sm" id="pj-offer-withdraw">Freigabe zurückziehen</button>' : ''}${
    o?.unread ? '<button type="button" class="btn sm" id="pj-offer-seen">Gelesen</button>' : ''}`;
}

/** Draw the box from the server's answer and wire its buttons. @param {any} p project @param {any} view GET sales/offer/<id> @returns {void} */
function offerDraw(p, view) {
  const box = $('#pj-offer');
  if (!box) return;
  box.innerHTML = `<div class="section-title"><span>Angebot per Link</span></div>${offerStatusHtml(view.offer)}
    <div class="btn-row" data-css="margin-top:6px;flex-wrap:wrap">${offerButtonsHtml(view.offer)}</div>
    <div class="small muted" data-css="margin-top:4px">Der Kunde sieht es über den Stand-Link. Er funktioniert im Heimnetz, von unterwegs nur, wenn die App von außen
    erreichbar ist (Hilfe: „HTTPS“).</div>`;
  if (view.token && !p.public_token) { p.public_token = view.token; salesShowGuestLink(p); }
  offerWire(p, view);
}

/**
 * Send one of the three actions and redraw.
 * @param {any} p
 * @param {'POST'|'PUT'|'DELETE'} method
 * @param {string} done toast
 * @returns {Promise<void>}
 */
async function offerSend(p, method, done) {
  try {
    offerDraw(p, await api(method, `sales/offer/${p.id}`, method === 'POST' || method === 'PUT' ? {} : undefined));
    toast(done);
  } catch (e) { fail(e); }
}

/** Wire the buttons of the box. @param {any} p @param {any} view @returns {void} */
function offerWire(p, view) {
  $('#pj-offer-release')?.addEventListener('click', lockedClick(async () => {
    const answered = view.offer?.state === 'accepted' ? ' Die frühere Annahme gilt nur für die alte Fassung.' : '';
    if (!confirm(`Angebot freigeben? Wer den Stand-Link hat, sieht Positionen und Summe und kann annehmen oder ablehnen.${answered}`)) return;
    await offerSend(p, 'POST', 'Angebot freigegeben');
  }));
  $('#pj-offer-withdraw')?.addEventListener('click', lockedClick(async () => {
    if (confirm('Freigabe zurückziehen? Der Kunde sieht dann kein Angebot mehr.')) await offerSend(p, 'DELETE', 'Freigabe zurückgezogen');
  }));
  $('#pj-offer-seen')?.addEventListener('click', lockedClick(() => offerSend(p, 'PUT', 'Als gelesen gemerkt')));
}

/** Load the box of the open project window. @param {any} p @returns {Promise<void>} */
async function offerLoad(p) {
  if (!$('#pj-offer')) return;
  try { offerDraw(p, await api('GET', `sales/offer/${p.id}`)); } catch (e) {
    const box = $('#pj-offer'); if (box) box.innerHTML = `<div class="small bad-txt">${esc(e.message)}</div>`;
  }
}

// ---------- Working steps ----------
const OFFER_MINUTES_PER_HOUR = 60;

/** One row. @param {{ name?: string, minutes?: number|string, qty?: number|string }} s @returns {string} HTML */
const offerWorkRowHtml = (s) => `<div class="work-step" data-css="display:flex;gap:6px;margin-bottom:6px;align-items:center;flex-wrap:wrap">
  <input type="text" data-work="name" value="${esc(s.name || '')}" placeholder="Schritt, z. B. Lackieren" aria-label="Arbeitsschritt" data-css="flex:1 1 14em;min-width:0">
  <input type="text" inputmode="decimal" data-work="minutes" value="${esc(String(s.minutes ?? '').replace('.', ','))}" placeholder="Min" aria-label="Minuten"
    data-css="width:4.5em">
  <span class="muted">×</span><input type="text" inputmode="numeric" data-work="qty" value="${esc(String(s.qty ?? 1))}" aria-label="Anzahl" data-css="width:3.5em">
  <button type="button" class="btn sm" data-workgone aria-label="Schritt entfernen">✕</button></div>`;

/** The rows that carry something, as typed. @param {Element} box @returns {{ name: string, minutes: string, qty: string }[]} */
const offerWorkRows = (box) => [...box.querySelectorAll('.work-step')].map((row) => {
  /** @param {string} k @returns {string} */
  const value = (k) => /** @type {HTMLInputElement} */ (row.querySelector(`[data-work="${k}"]`)).value.trim();
  return { name: value('name'), minutes: value('minutes'), qty: value('qty') };
}).filter((s) => s.name || s.minutes);

/** What a save would send; its text also tells whether something changed. @param {Element} box @returns {{ steps: object[], shown: boolean }} */
const offerWorkBody = (box) => ({ steps: offerWorkRows(box), shown: !!(/** @type {HTMLInputElement|null} */ (box.querySelector('#pj-work-shown'))?.checked) });

/**
 * The total goes into „Eigene Arbeit (h)“, which the calculation reads; the field itself is hidden while there are steps.
 * @param {Element} box
 * @param {HTMLFormElement} form
 * @returns {void}
 */
function offerWorkTotal(box, form) {
  const field = /** @type {HTMLInputElement} */ (form.elements.namedItem('quote_labor_h')), rows = offerWorkRows(box);
  if (!field) return;
  const minutes = rows.reduce((sum, s) => sum + (readNumberText(s.minutes, false) || 0) * (readNumberText(s.qty || '1', false) || 0), 0);
  const had = !!field.closest('label').hidden;
  field.closest('label').hidden = rows.length > 0;
  if (rows.length || had) field.value = rows.length ? String(minutes / OFFER_MINUTES_PER_HOUR).replace('.', ',') : '';
  box.querySelector('#pj-work-sum').textContent = rows.length ? `Eigene Arbeit zusammen: ${fmtNum(minutes, 1)} Min` : '';
  field.dispatchEvent(new Event('input', { bubbles: true }));
}

/** Markup of the block. @param {any[]} steps @returns {string} HTML */
const offerWorkBlockHtml = (steps) => `<div class="section-title"><span>Arbeitsschritte</span><button type="button" class="linkbtn" id="pj-work-add">+ Schritt</button></div>
  <div id="pj-work-rows">${steps.map(offerWorkRowHtml).join('')}</div><div class="small muted" id="pj-work-sum"></div>
  ${featSlim() ? '' : `<label class="check"><input type="checkbox" id="pj-work-shown"${steps.some((s) => s.shown) ? ' checked' : ''}>
  Schritte auf Angebot und Rechnung nennen</label>`}`;

/**
 * Show the working steps in the calculation of a saved project.
 * @param {any} p project
 * @param {HTMLFormElement} form
 * @returns {Promise<void>}
 */
async function offerWorkDraw(p, form) {
  const box = /** @type {HTMLElement|null} */ ($('#pj-work'));
  if (!box || !feat('work_steps')) return;
  let steps;
  try { steps = (await api('GET', `sales/steps/${p.id}`)).steps; } catch (e) { box.innerHTML = `<div class="small bad-txt">${esc(e.message)}</div>`; return; }
  box.innerHTML = offerWorkBlockHtml(steps);
  if (p.invoice_no) box.querySelectorAll('input, button').forEach((el) => el.setAttribute('disabled', ''));
  box.dataset.stored = JSON.stringify(offerWorkBody(box));
  box.dataset.seen = JSON.stringify(steps);
  box.addEventListener('input', () => offerWorkTotal(box, form));
  box.addEventListener('click', (ev) => {
    const target = /** @type {HTMLElement} */ (ev.target), gone = target.closest('[data-workgone]');
    if (gone) gone.closest('.work-step').remove();
    else if (target.id === 'pj-work-add') box.querySelector('#pj-work-rows').insertAdjacentHTML('beforeend', offerWorkRowHtml({}));
    else return;
    form.dataset.dirty ||= 'field';
    offerWorkTotal(box, form);
  });
  if (steps.length) offerWorkTotal(box, form);
}

/**
 * With steps in the window „Eigene Arbeit“ is their total: the server writes it together with them, the project does not send it.
 * @param {Object<string, any>} body of the project
 * @returns {Object<string, any>}
 */
function offerWorkLabor(body) {
  const box = $('#pj-work');
  if (box && offerWorkRows(box).length) delete body.quote_labor_h;
  return body;
}

/** Stored steps as the question names them. @param {any[]} steps @returns {string} */
const offerWorkShown = (steps) => (steps.length
  ? `„${formChangesShort(steps.map((s) => `${s.name} ${s.qty > 1 ? `${s.qty} × ` : ''}${String(s.minutes).replace('.', ',')} Min`).join(', '))}“`
    + (steps.some((s) => s.shown) ? ', auf dem Angebot genannt' : '')
  : 'keine Schritte');

/**
 * Before the project is saved: were the steps changed here, and has another window changed them meanwhile? Then ask.
 * @param {any} p project
 * @returns {Promise<(() => Promise<void>)|false>} stores the steps; false = stay in the window, nothing is stored
 */
async function offerWorkSave(p) {
  const box = /** @type {HTMLElement|null} */ ($('#pj-work'));
  /** Nothing to store. @returns {Promise<void>} */
  const unchanged = async () => {};
  if (!box || !box.dataset.stored || p.invoice_no) return unchanged;
  const body = offerWorkBody(box), text = JSON.stringify(body);
  if (text === box.dataset.stored) return unchanged;
  let now = JSON.parse(box.dataset.seen);
  try { now = (await api('GET', `sales/steps/${p.id}`)).steps; } catch { /* unreadable: saving itself reports it */ }
  if (JSON.stringify(now) !== box.dataset.seen && !formChangesConfirm([`• Arbeitsschritte: dort jetzt ${offerWorkShown(now)}`])) return false;
  return async () => {
    const { steps } = await api('PUT', `sales/steps/${p.id}`, { ...body, seen: now });
    Object.assign(box.dataset, { stored: text, seen: JSON.stringify(steps) });
  };
}
