// Project status for friends and customers (status link /a/<token>). Own file because of the security policy (CSP).
// Own page without the scripts from index.html (order.html) – hence its own small helpers. The names carry the prefix "auf" so that they
// never collide with the app's names if the file is ever loaded together with it.

/**
 * Response of GET /api/public/order/<token>
 * @typedef {object} OrderQueueEntry
 * @property {string} name
 * @property {string} from  sender (workshop)
 * @property {string} stage  current stage (key)
 * @property {Array<[string, string]>} stages  [key, label] in order
 * @property {string|null} [due_date]  ISO date
 * @property {{ ready: number, total: number }|null} [progress]  printed parts
 * @property {string} updated  ISO date of the latest state
 * @property {string|null} [note]  note (follow-up question or answer on a print wish)
 * @property {string} [error]
 * @property {any} [offer] released offer (feature offer_accept, lib/billing/offer-release.js)
 * @property {string} [token] key of the link, added by the page itself
 */

/** Escape text for HTML – like esc in basics.js, also ' (this page does not load the app helpers). @param {*} s @returns {string} */
const orderEsc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
/** ISO date as TT.MM.JJJJ. @param {string} isoDate @returns {string} */
const orderFmtDate = (isoDate) => isoDate.split('-').reverse().join('.');

/**
 * Status as a list: completed stages with a check mark, the current one with a dot and the word "jetzt"; the last stage is complete once reached.
 * @param {OrderQueueEntry} order
 * @returns {string} HTML of the list entries
 */
function orderStagesHtml(order) {
  const currentIndex = order.stages.findIndex(([key]) => key === order.stage);
  const finished = currentIndex === order.stages.length - 1;
  /** One stage. @param {string} label @param {number} i @returns {string} */
  const entry = (label, i) => {
    if (i < currentIndex || (finished && i === currentIndex)) return `<li class="done"><i>✓</i>${label}</li>`;
    return i === currentIndex ? `<li class="now"><i>●</i><span>${label} (jetzt)</span></li>` : `<li><i></i>${label}</li>`;
  };
  return order.stages.map(([, label], i) => entry(orderEsc(label), i)).join('');
}
/**
 * Whole page for an order.
 * @param {OrderQueueEntry} order
 * @returns {string} HTML
 */
function orderPageHtml(order) {
  const hasProgress = order.progress && order.progress.total;
  return `<div class="muted">${orderEsc(order.from)}</div><h1>${orderEsc(order.name)}</h1>
      ${order.due_date ? `<div class="muted">Termin: ${orderFmtDate(order.due_date)}</div>` : ''}
     ${hasProgress ? `<div class="prog">${order.progress.ready} von ${order.progress.total} ${
      order.progress.total === 1 ? 'Teil' : 'Teilen'} gedruckt<div class="bar"><b></b></div></div>` : ''}
      ${order.note ? `<p class="note">${orderEsc(order.note)}</p>` : ''}
      <ol>${orderStagesHtml(order)}</ol>
      ${order.offer ? orderOfferHtml(order.offer) : ''}
      <div class="muted as-of">Stand ${orderFmtDate(order.updated)}</div>`;
}
/** Amount as 1.234,50 €. @param {number} v @returns {string} */
const orderMoney = (v) => new Intl.NumberFormat('de-DE', { style: 'currency', currency: 'EUR' }).format(v);
/** Characters of an ISO date without the time */
const ORDER_DATE_CHARS = 10;
/** "Fassung 1 über 10,00 € am 01.02.2027". @param {any} a @returns {string} */
const orderVersionText = (a) => `Fassung ${a.version} über ${orderMoney(a.total)} am ${orderFmtDate(a.answered_at.slice(0, ORDER_DATE_CHARS))}`;
/** The tax line under the total. @param {any} o offer @returns {string} */
const orderTaxText = (o) => (o.vat ? `inkl. ${String(o.vat).replace('.', ',')} % MwSt. (${orderMoney(o.total - o.net)})`
  : o.small ? 'Ohne Umsatzsteuer (Kleinunternehmer)' : 'Ohne Umsatzsteuer');
/** Positions, total and validity. @param {any} o offer @returns {string} HTML */
function orderOfferTableHtml(o) {
  if (!o.lines || !o.lines.length) return '';
  const rows = o.lines.map((l) => `<tr><td>${l.qty > 1 ? `${l.qty} × ` : ''}${orderEsc(l.text)}${l.sub ? `<div class="muted">${orderEsc(l.sub)}</div>` : ''}</td>
    <td class="amount">${orderMoney(l.total)}</td></tr>`).join('');
  return `<table class="offer">${rows}<tr class="sum"><td>Gesamt</td><td class="amount">${orderMoney(o.total)}</td></tr></table>
    <div class="muted">${orderTaxText(o)} · Fassung ${o.version}, gültig bis ${orderFmtDate(o.valid_until)}</div>`;
}
/** Where the offer stands. @param {any} o offer @returns {string} HTML */
function orderOfferStateHtml(o) {
  /** A marked paragraph. @param {string} t @returns {string} */
  const note = (t) => `<p class="note">${t}</p>`;
  if (o.state === 'accepted' || o.state === 'declined') {
    const done = note(`${o.state === 'accepted' ? 'Angenommen' : 'Abgelehnt'}: ${orderVersionText(o)}.`);
    return o.changed ? done + note('Die Werkstatt hat das Angebot danach geändert. Die Antwort gilt für die alte Fassung, die neue ist noch nicht freigegeben.') : done;
  }
  const earlier = o.earlier ? note(`${orderVersionText(o.earlier)} wurde angenommen. Das gilt nicht für diese Fassung.`) : '';
  if (o.changed) return earlier + note('Die Werkstatt überarbeitet das Angebot. Annehmen geht wieder, sobald sie es neu freigibt.');
  if (o.expired) return earlier + note('Das Angebot ist abgelaufen. Frag die Werkstatt nach einem neuen.');
  return `${earlier}<div id="answer"><button type="button" data-answer="yes">Angebot annehmen</button>
    <button type="button" class="second" data-answer="no">Ablehnen</button></div>`;
}
/** The whole offer part; a changed open offer shows no positions. @param {any} o offer @returns {string} HTML */
const orderOfferHtml = (o) => `<h2>Angebot</h2>${o.state === 'open' && o.changed ? '' : orderOfferTableHtml(o)}${orderOfferStateHtml(o)}`;
/** The question before the answer is sent: amount and what follows. @param {any} o offer @param {boolean} accept @returns {string} HTML */
function orderAskHtml(o, accept) {
  const lead = accept ? `Du nimmst das Angebot über <b>${orderMoney(o.total)}</b> an (Fassung ${o.version}). Die Werkstatt erfährt Zeit, Betrag und deinen Namen
    und meldet sich. Über diese Seite wird nichts bezahlt.` : `Du lehnst das Angebot über <b>${orderMoney(o.total)}</b> ab. Die Werkstatt erfährt es.`;
  return `<p>${lead}</p><label>Dein Name${accept ? '' : ' (freiwillig)'}<input type="text" id="answer-name" maxlength="80" autocomplete="name"></label>
    <label>Nachricht an die Werkstatt (freiwillig)<textarea id="answer-message" maxlength="500"></textarea></label><p class="err" id="answer-error" role="alert"></p>
    <button type="button" data-send>${accept ? `Für ${orderMoney(o.total)} zahlungspflichtig annehmen` : 'Angebot ablehnen'}</button>
    <button type="button" class="second" data-back>Zurück</button>`;
}
/** Send the answer; the page then shows what the server stored. @param {HTMLElement} box @param {any} order @param {boolean} accept @returns {Promise<void>} */
async function orderSendAnswer(box, order, accept) {
  /** Text of a field of the question. @param {string} id @returns {string} */
  const field = (id) => /** @type {HTMLInputElement} */ (document.getElementById(id)).value.trim();
  const button = /** @type {HTMLButtonElement} */ (box.querySelector('[data-send]')), error = document.getElementById('answer-error');
  if (accept && !field('answer-name')) { error.textContent = 'Trag deinen Namen ein.'; return; }
  button.disabled = true;
  try {
    const response = await fetch(`/api/public/order/${encodeURIComponent(order.token)}/answer`, { method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ version: order.offer.version, accept, name: field('answer-name'), message: field('answer-message') }) });
    const next = await response.json();
    if (!response.ok) throw new Error(next.error || 'Das hat nicht geklappt');
    orderShowOrder(box, { ...next, token: order.token });
  } catch (e) { error.textContent = e.message; button.disabled = false; }
}
/** Buttons of the offer. @param {HTMLElement} box @param {any} order @returns {void} */
function orderWireOffer(box, order) {
  const area = box.querySelector('#answer');
  if (!area) return;
  area.addEventListener('click', (ev) => {
    const target = /** @type {HTMLElement} */ (ev.target);
    if (target.dataset.answer) {
      area.innerHTML = orderAskHtml(order.offer, target.dataset.answer === 'yes');
      area.setAttribute('data-choice', target.dataset.answer);
    } else if (target.dataset.back !== undefined) orderShowOrder(box, order);
    else if (target.dataset.send !== undefined) orderSendAnswer(box, order, area.getAttribute('data-choice') === 'yes');
  });
}
/** Fetch the order for the token; throws with the server's message if the link is no longer valid. @param {string} token @returns {Promise<OrderQueueEntry>} */
async function orderLoadOrder(token) {
  const response = await fetch(`/api/public/order/${encodeURIComponent(token)}`);
  const order = await response.json();
  if (!response.ok) throw new Error(order.error || 'Link ungültig');
  return order;
}
/** Show the order and set the progress bar. @param {HTMLElement} box @param {OrderQueueEntry} order @returns {void} */
function orderShowOrder(box, order) {
  box.innerHTML = orderPageHtml(order);
  // width via script instead of an inline style (CSP does not allow style attributes in the HTML)
  const bar = /** @type {HTMLElement} */ (box.querySelector('.bar b'));
  const percent = order.progress && order.progress.total ? Math.round((order.progress.ready / order.progress.total) * 100) : 0;
  if (bar) bar.style.width = `${percent}%`;
  document.title = `${order.name} · Projektstand`;
  if (order.offer) document.getElementById('foot').textContent = 'Dieser Link zeigt den Stand und das Angebot dieses Projekts';
  orderWireOffer(box, order);
}
/** Start the page: /a/<token> → load and show the order, otherwise the error message. @returns {Promise<void>} */
async function orderStart() {
  const box = document.getElementById('box');
  const token = location.pathname.split('/').filter(Boolean)[1];
  try {
    orderShowOrder(box, { ...await orderLoadOrder(token), token });
  } catch (e) { box.innerHTML = `<p>${orderEsc(e.message)}</p>`; } // link invalid or server gone: message instead of an empty page
}
orderStart();
