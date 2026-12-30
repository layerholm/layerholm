// Prefix: mail – global names of this file are called mail… or MAIL_… (tools/global-names.mjs checks this)
/* ================= Order mail -> goods receipt ================= */
// The server recognises known shops immediately (shop parser), everything else is read by the local AI in the background.
// The result is only a suggestion: it prefills the goods receipt, booking happens only there.
let mailPoll = null;
const MAIL_JOB_STATUS = { queued: 'wartet', running: 'KI liest …', done: 'fertig', error: 'Fehler' };
const MAIL_TYPE = { order_confirmation: 'Bestellung', shipping_confirmation: 'Versandmail', payment_receipt: 'Zahlungsbeleg', other: 'keine Bestellung' };
/** Type of a mail in the English words, also for an answer that still carries an old word. @param {string|undefined|null} type @returns {string} */
const mailTypeOf = (type) => legacyValue('mailType', type || '');
const MAIL_POLL_MS = 3000; // how often the page polls while the AI is still reading
const MAIL_TICK_MS = 1000; // seconds display "running for …"
const MAIL_MAX_FILE_BYTES = 20e6;
const MAIL_MIN_TEXT_LENGTH = 30; // shorter text is certainly not a whole mail
// shorter order numbers are not unique enough to recognise an order in the inflow
const MAIL_ORDER_NO_MIN_LENGTH = 4;
const MAIL_BACK_LINK = '<a class="btn" href="#order-mail">← Alle Mails</a>';

/**
 * Analysis of a mail (server: ki/jobs)
 * @typedef {object} MailJob
 * @property {number} id
 * @property {'queued'|'running'|'done'|'error'} status
 * @property {string} [name]
 * @property {string} [source] 'llm' or 'parser:<shop>'
 * @property {string} [started_at]
 * @property {string} [finished_at]
 * @property {number} [ahead] mails ahead of this one in the queue
 * @property {MailOrder[]} [orders]
 * @property {number|null} [purchase_id]
 * @property {number} [step] with "Take over all": the sequence number of the order
 * @property {string} [mail] Mailtext
 * @property {string} [error] error message when status is 'error'
 */
/**
 * One order from the mail
 * @typedef {object} MailOrder
 * @property {string} mail_type see MAIL_TYPE
 * @property {{date?:string,shop?:string,shipping?:number,notes?:string,order_no?:string}} header
 * @property {AppReceiptLine[]} items
 * @property {string[]} warnings
 * @property {{date:string,shop?:string,how?:string}|null} [booked] already booked receipt
 * @property {string} [order_number] order number according to the mail
 * @property {string} [shop_raw] shop name as it appears in the mail
 * @property {number|null} [total] total according to the mail
 * @property {string} [currency]
 * @property {number|null} [diff] mail amount without shipping minus the sum of the lines
 * @property {number} [sum_items] sum of the items
 */
/**
 * Entry of the list ki/jobs (summary, orders = count)
 * @typedef {object} MailJobRow
 * @property {number} id
 * @property {'queued'|'running'|'done'|'error'} status
 * @property {string} [name]
 * @property {string} [source]
 * @property {string} [started_at]
 * @property {string} created_at
 * @property {number} [ahead]
 * @property {string} [mail_type]
 * @property {string} [shop]
 * @property {number|null} [total]
 * @property {number} [orders] number of orders
 * @property {string} [error]
 * @property {number|null} [purchase_id]
 */
/**
 * Mail to evaluate (text or file)
 * @typedef {{ text?: string, name?: string, file_b64?: string }} MailPayload
 */
/**
 * Defaults per AI provider (api_defaults)
 * @typedef {Object<string, {url: string, model: string}>} MailKiDefaults
 */
/**
 * Response of ki/test
 * @typedef {object} MailKiTest
 * @property {string} provider
 * @property {string} [python]
 * @property {boolean} reachable
 * @property {string} [url]
 * @property {string} [error]
 * @property {boolean} [model_found]
 * @property {string} [model]
 * @property {string[]} [models]
 */

/**
 * Readable origin of the evaluation: "AI" or "shop recognition (…)".
 * @param {string|undefined} s 'llm' or 'parser:<shop>'
 * @returns {string}
 */
const mailSrcLabel = (s) => (!s ? '' : s === 'llm' ? 'KI' : `Shop-Erkennung (${s.replace('parser:', '')})`);
/** Readable duration: under 10 s with a decimal, from one minute „m:ss min“. @param {number|null} sec @returns {string} */
function mailFmtSecs(sec) {
  if (sec == null || !Number.isFinite(sec)) return '';
  if (sec < 10) return `${fmtNum(sec, 1)} s`;
  const minutes = Math.floor(sec / 60), seconds = Math.round(sec % 60);
  return minutes ? `${minutes}:${String(seconds).padStart(2, '0')} min` : `${seconds} s`;
}
/**
 * Seconds since a point in time (null without one).
 * @param {string|undefined} iso ISO time
 * @returns {number|null}
 */
const mailSecsSince = (iso) => (iso ? (Date.now() - Date.parse(iso)) / 1000 : null);
/** Duration of the evaluation in seconds (null while not finished). @param {MailJob} j @returns {number|null} */
const mailJobDur = (j) => (j.started_at && j.finished_at ? (Date.parse(j.finished_at) - Date.parse(j.started_at)) / 1000 : null);
/** End the running polling of the server. @returns {void} */
const mailStopPoll = () => {
  clearTimeout(mailPoll);
  mailPoll = null;
};
/** Whether the order-mail page is still open. @returns {boolean} */
const mailOnPage = () => location.hash.startsWith('#order-mail');

/** File as Base64 (without the "data:…," prefix). @param {File} file @returns {Promise<string>} */
const mailFileToB64 = async (file) => (await fileAsDataUrl(file)).replace(/^data:[^,]*,/, '');

/** Order-mail page: paste/upload and list – with ?id=… the result of one mail. @param {URLSearchParams} qs @returns {Promise<void>} */
async function renderOrderMail(qs) {
  mailStopPoll();
  const id = qs && Number(qs.get('id'));
  if (id) return mailRenderJob(id);
  routerSetTitle('Bestellmail');
  routerSetTopinfo('');
  view.innerHTML = mailUploadHtml();
  $('#m-file').addEventListener('change', async (ev) => {
    const files = [.../** @type {HTMLInputElement} */ (ev.target).files];
    /** @type {HTMLInputElement} */ (ev.target).value = '';
    mailTakeFiles(files);
  });
  mailWireDropZone();
  mailInstallPageDropGuard();
  $('#m-go').addEventListener('click', () => {
    const text = inputValue('#m-text').trim();
    if (text.length < MAIL_MIN_TEXT_LENGTH) { toast('Mailtext einfügen oder Datei wählen'); return; }
    mailSubmitPayloads([{ text }]);
  });
  if (qs && legacyParam(qs, 'shared') && mailTakeSharedText()) return;
  mailDrawJobs();
}

/**
 * Input field, drop zone and space for the list.
 * @returns {string} HTML
 */
function mailUploadHtml() {
  return `
    <div class="card card-pad">
      <p class="muted small" data-css="margin-top:0">` +
        `Öffne die Mail, kopiere den ganzen Inhalt und füge ihn hier ein. ` +
        `Mails bekannter Shops (Bambu, SUNLU, Amazon, Shopify-Shops, PayPal) liest die App sofort, andere liest die KI ` +
          `(1–3 Minuten).</p>
      <textarea id="m-text" rows="8" placeholder="Mailinhalt hier einfügen" data-css="width:100%;font:inherit;padding:8px;border-radius:8px;border:1px solid ` +
        `var(--line);background:var(--surface);color:var(--text)"></textarea>
      <button class="btn primary block" id="m-go" data-css="margin-top:8px">Auswerten</button>
      <label class="dropzone" id="m-drop">
        <span class="dz-i">${iconHtml('download')}</span>
        <b>Mails hierher ziehen</b>
        <span class="muted small">direkt aus Outlook, auch mehrere auf einmal. Oder tippen zum Auswählen (.msg, .eml, .txt)</span>
        <span class="small" id="m-drop-status"></span>
        <input type="file" id="m-file" accept=".eml,.msg,.txt,message/rfc822,text/plain,application/vnd.ms-outlook" multiple hidden>
      </label>
    </div>
    <div class="section-title"><span>Zuletzt ausgewertet</span></div>
    <div id="m-jobs"><div class="empty">Lädt …</div></div>`;
}

/** Set progress text below the drop zone. @param {string} text @returns {void} */
function mailSetDropStatus(text) {
  const el = $('#m-drop-status');
  if (el) el.textContent = text;
}

/**
 * Send mails to the server one after another. A single mail then opens its result right away,
 * with several the list stays (with progress).
 * @param {Array<{text?:string,name?:string,file_b64?:string}>} payloads
 * @returns {Promise<void>}
 */
async function mailSubmitPayloads(payloads) {
  const button = buttonEl('#m-go');
  const several = payloads.length > 1;
  const state = { lastJob: /** @type {{ id: number }|null} */ (null), okCount: 0 };
  await withBusy(button, async () => {
    for (const [i, payload] of payloads.entries()) {
      if (several) mailSetDropStatus(`lese ${i + 1} von ${payloads.length} …`);
      try {
        state.lastJob = await api('POST', 'ai/jobs', payload);
        state.okCount++;
      } catch (e) { fail(e); } // one mail fails – still read the rest
      if (several) mailDrawJobs();
    }
  }, 'wird gelesen …');
  mailSetDropStatus(several ? `${state.okCount} von ${payloads.length} Mails eingelesen` : '');
  if (payloads.length === 1 && state.lastJob) { location.hash = `#order-mail?id=${state.lastJob.id}`; return; }
  mailDrawJobs();
}

/** Check dragged or chosen files (size, mail format) and read them. @param {File[]} files @returns {Promise<void>} */
async function mailTakeFiles(files) {
  if (!files.length) return;
  const payloads = [], rejected = [];
  for (const file of files) {
    if (file.size > MAIL_MAX_FILE_BYTES) { rejected.push(`${file.name}: zu groß`); continue; }
    if (!/\.(msg|eml|txt)$/i.test(file.name) && !/^(text\/|message\/)/.test(file.type)) { rejected.push(`${file.name}: keine Mail-Datei`); continue; }
    try { payloads.push({ name: file.name, file_b64: await mailFileToB64(file) }); } catch (e) { rejected.push(`${file.name}: ${e.message}`); }
  }
  if (payloads.length) mailSubmitPayloads(payloads);
  formShowRejected(rejected);
}

/** Drag & drop (Outlook delivers .msg files when dragging, other programs sometimes only text) @returns {void} */
function mailWireDropZone() {
  const zone = $('#m-drop');
  // dragenter/dragleave also fire for every child element – only at 0 is the pointer really outside
  let enterDepth = 0;
  zone.addEventListener('dragenter', (ev) => { ev.preventDefault(); enterDepth++; zone.classList.add('over'); });
  zone.addEventListener('dragover', (ev) => {
    ev.preventDefault();
    ev.dataTransfer.dropEffect = 'copy';
  });
  zone.addEventListener('dragleave', () => { if (--enterDepth <= 0) {
    enterDepth = 0;
    zone.classList.remove('over');
  } });
  zone.addEventListener('drop', (ev) => {
    ev.preventDefault();
    enterDepth = 0;
    zone.classList.remove('over');
    const files = [...(ev.dataTransfer.files || [])];
    if (files.length) { mailTakeFiles(files); return; }
    const text = ev.dataTransfer.getData('text/plain');
    if (text && text.trim().length >= MAIL_MIN_TEXT_LENGTH) mailSubmitPayloads([{ text }]);
    else toast('Keine Mail erkannt. Ziehe sie als Datei oder füge den Inhalt ein');
  });
}

/** dropped beside it: the browser should not open the file but it lands in the drop zone (once per session) @returns {void} */
function mailInstallPageDropGuard() {
  if (window.__mailDropGuard) return;
  window.__mailDropGuard = true;
  window.addEventListener('dragover', (ev) => { if (mailOnPage() && ev.dataTransfer && [...ev.dataTransfer.types].includes('Files')) ev.preventDefault(); });
  window.addEventListener('drop', (ev) => {
    if (!mailOnPage() || ev.defaultPrevented || !ev.dataTransfer || !ev.dataTransfer.files.length) return;
    ev.preventDefault();
    const zone = $('#m-drop');
    if (zone) zone.dispatchEvent(new DragEvent('drop', { dataTransfer: ev.dataTransfer, bubbles: false, cancelable: true }));
  });
}

/**
 * Shared from the phone (Android: Share › Layerholm): take over the text and evaluate it right away.
 * @returns {boolean} true if the evaluation was started
 */
function mailTakeSharedText() {
  let shared = '';
  // without sessionStorage (private mode) there is simply no shared text
  try { shared = sessionStorage.getItem('sharedMail') || ''; sessionStorage.removeItem('sharedMail'); } catch { /* without */ }
  history.replaceState(null, '', '#order-mail');
  if (shared.length >= MAIL_MIN_TEXT_LENGTH) {
    textareaEl('#m-text').value = shared; toast('Geteilte Mail übernommen');
    mailSubmitPayloads([{ text: shared }]);
    return true;
  }
  if (shared) { textareaEl('#m-text').value = shared; toast('Der geteilte Text ist zu kurz. Teile die ganze Mail oder füge sie ein'); }
  return false;
}

/** Draw the list of evaluated mails; keeps polling while one is still running. @returns {Promise<void>} */
async function mailDrawJobs() {
  mailStopPoll();
  const box = $('#m-jobs');
  if (!box) return;
  let jobs;
  try { jobs = await api('GET', 'ai/jobs'); } catch (e) {
    box.innerHTML = `<div class="empty">${esc(e.message)}</div>`;
    return;
  }
  if (!mailOnPage() || !$('#m-jobs')) return; // meanwhile navigated away
  if (!jobs.length) { box.innerHTML = '<div class="empty">Noch keine Mail ausgewertet.</div>'; return; }
  box.innerHTML = `<div class="card">${jobs.map(mailJobRowHtml).join('')}</div>`;
  mailWireJobDelete(box, jobs);
  if (jobs.some((j) => j.status === 'queued' || j.status === 'running')) mailPoll = setTimeout(() => { if (mailOnPage()) mailDrawJobs(); }, MAIL_POLL_MS);
}

/**
 * Badge before the name: state and waiting time – finished evaluations need none
 * @param {MailJobRow} j
 * @returns {string} HTML
 */
function mailJobStatusPill(j) {
  if (j.status === 'done') return '';
  const extra = j.status === 'running' ? ` ${mailFmtSecs(mailSecsSince(j.started_at))}` : j.ahead ? ` (${j.ahead} vor dir)` : '';
  return `<span class="pill ${j.status === 'error' ? 'empty' : 'opened'}">${MAIL_JOB_STATUS[j.status]}${extra}</span> `;
}
/** Second line of a list entry: kind, shop, total – or error or date. @param {MailJobRow} j @returns {string} */
function mailJobInfo(j) {
  if (j.status === 'done') {
    const orders = j.orders > 1 ? `${j.orders} Bestellungen` : '';
    const total = j.total != null ? fmtEur(j.total) : '';
    return [MAIL_TYPE[mailTypeOf(j.mail_type)] || '', j.shop, total, orders, mailSrcLabel(j.source)].filter(Boolean).join(' · ');
  }
  if (j.status === 'error') return j.error;
  // waits for the next attempt after "AI busy": show the time instead of just the date
  if (j.status === 'queued' && j.error) return j.error;
  return fmtDate(j.created_at.slice(0, 10));
}
/**
 * List entry of an evaluated mail with delete button.
 * @param {MailJobRow} j
 * @returns {string} HTML
 */
function mailJobRowHtml(j) {
  return `
      <div class="item">
        <a class="grow tap-row" href="#order-mail?id=${j.id}">
          <span class="grow"><div class="line1">${mailJobStatusPill(j)}<b>${esc(j.name || 'Mail')}</b></div>
          <div class="line2">${esc(mailJobInfo(j) || '')}${j.purchase_id ? ' · <span class="ok-txt">✓ übernommen</span>' : ''}</div></span>
          <span class="chev-r" aria-hidden="true">›</span>
        </a>
        <button class="icon-btn" data-jdel="${j.id}" aria-label="Löschen" title="Aus der Liste löschen">${ICON.trash}</button>
      </div>`;
}
/** Wire up the delete buttons of the list (a running evaluation only after a confirmation). @param {HTMLElement} box @param {MailJobRow[]} jobs @returns {void} */
function mailWireJobDelete(box, jobs) {
  $$('[data-jdel]', box).forEach((b) => b.addEventListener('click', lockedClick(async () => {
    const job = jobs.find((x) => x.id === Number(b.dataset.jdel));
    if ((job.status === 'running' || job.status === 'queued') && !confirm('Auswertung abbrechen?')) return;
    try {
      await api('DELETE', `ai/jobs/${job.id}`);
      mailDrawJobs();
    } catch (e) { fail(e); }
  })));
}

/** Icon and short text of an item. @param {AppReceiptLine} it @returns {{ icon: string, text: string }} */
function mailItemSummary(it) {
  if (it.kind === 'spool') return { icon: 'stock', text: [it.manufacturer, it.material, it.color].filter(Boolean).join(' ') || 'Filament' };
  if (it.kind === 'hotend') return { icon: 'nozzle', text: [it.name, it.size ? `${fmtNum(parseNum(it.size), 2)} mm` : '', it.nozzle_type, it.flow].filter(Boolean).join(' · ') };
  return { icon: 'goods-receipt', text: `${it.description}${it.category ? ` · ${it.category}` : ''}` };
}

/**
 * Result of a mail: waiting, error, nothing recognised or the orders.
 * @param {number} id ID of the analysis
 * @returns {Promise<void>}
 */
async function mailRenderJob(id) {
  mailStopPoll();
  routerSetTitle('Bestellmail');
  let job;
  try { job = await api('GET', `ai/jobs/${id}`); } catch (e) {
    if (mailOnPage()) view.innerHTML = `<div class="empty">${esc(e.message)}<br><a href="#order-mail">Zurück</a></div>`;
    return;
  }
  if (!mailOnPage()) return;
  routerSetTopinfo(job.status === 'done' ? mailSrcLabel(job.source) : MAIL_JOB_STATUS[job.status]);
  if (job.status === 'queued' || job.status === 'running') { mailRenderJobWaiting(job, id); return; }
  if (job.status === 'error') { mailRenderJobError(job, id); return; }
  const head = `<div class="muted small" data-css="margin:0 2px 8px">${esc(job.name || '')} · ${mailSrcLabel(job.source)}${mailJobDur(job) != null ? ` · ausgewertet in ${
    mailFmtSecs(mailJobDur(
    job))}` : ''}</div>`;
  if (!job.orders.length) { mailRenderJobEmpty(job, id, head); return; }
  await mailRenderJobOrders(job, id, head);
}

/**
 * Collapsible mail text.
 * @param {MailJob} job
 * @returns {string} HTML
 */
function mailTextBoxHtml(job) {
  return `<details class="card card-pad" data-css="margin-top:12px"><summary class="small muted">Mailtext anzeigen</summary>` +
    `<pre data-css="white-space:pre-wrap;font-size:.78rem;margin:8px 0 0">${esc(job.mail || '')}</pre></details>`;
}
/**
 * Restart the evaluation and redraw the page.
 * @param {{ force_llm?: boolean }} [body] z. B. { force_llm }
 * @param {MailJob} job
 * @param {number} id identifier for the redraw
 * @returns {Promise<void>}
 */
async function mailRetryJob(job, id, body) {
  try {
    await api('POST', `ai/jobs/${job.id}/retry`, body);
    mailRenderJob(id);
  } catch (e) { fail(e); }
}

/** AI is still reading or waiting: seconds display and check again every few seconds @param {MailJob} job @param {number} id @returns {void} */
function mailRenderJobWaiting(job, id) {
  /** Show waiting time or position in the queue. */
  const tick = () => {
    const el = $('#m-elapsed');
    if (!el) return;
    if (job.status === 'running') el.textContent = `läuft seit ${mailFmtSecs(mailSecsSince(job.started_at))}`;
    else el.textContent = job.ahead ? `${job.ahead} Mail${job.ahead === 1 ? '' : 's'} vor dir in der Warteschlange` : 'startet gleich';
  };
  view.innerHTML = `
      <div class="card card-pad" data-css="text-align:center">
        <div data-css="font-size:2rem">${iconHtml('robot')}</div>
        <b>${job.status === 'running' ? 'Die KI liest die Mail …' : 'Wartet auf die KI …'}</b>
        <div class="muted small" id="m-elapsed" data-css="margin-top:4px"></div>
        <p class="muted small">Das dauert meist 1 bis 3 Minuten. Du kannst die Seite verlassen. Das Ergebnis erscheint unter <a href="#order-mail">Bestellmail</a>.</p>
        <div class="btn-row" data-css="justify-content:center">${MAIL_BACK_LINK}<button class="btn" id="m-cancel">Abbrechen</button></div>
      </div>
      <div class="muted small" data-css="margin:8px 2px">${esc(job.name || '')}</div>${mailTextBoxHtml(job)}`;
  tick();
  const ticker = setInterval(() => { if (!$('#m-elapsed')) clearInterval(ticker); else tick(); }, MAIL_TICK_MS);
  $('#m-cancel').addEventListener('click', lockedClick(async () => {
    if (!confirm('Auswertung abbrechen?')) return;
    try { await api('DELETE', `ai/jobs/${job.id}`); location.hash = '#order-mail'; } catch (e) { fail(e); }
  }));
  mailPoll = setTimeout(() => { if (location.hash === `#order-mail?id=${id}`) mailRenderJob(id); }, MAIL_POLL_MS);
}

/** "Evaluation failed" view with a button to try again. @param {MailJob} job @param {number} id @returns {void} */
function mailRenderJobError(job, id) {
  view.innerHTML = `
      <div class="notice warn" data-css="cursor:default">Auswertung fehlgeschlagen</div>
      <div class="card card-pad"><div class="small">${esc(job.error || '')}</div>
        <p class="muted small">${byRole('Prüfe', 'Ein Admin prüft')} unter <a href="#settings?g=ki">Einstellungen › KI</a> die Verbindung.</p>
        <div class="btn-row">${MAIL_BACK_LINK}<button class="btn primary" id="m-retry">Noch einmal versuchen</button></div></div>${mailTextBoxHtml(job)}`;
  $('#m-retry').addEventListener('click', lockedClick(() => mailRetryJob(job, id)));
}

/**
 * "Nothing recognised" view with a button for the AI to read again.
 * @param {MailJob} job
 * @param {number} id
 * @param {string} head HTML of the header
 * @returns {void}
 */
function mailRenderJobEmpty(job, id, head) {
  view.innerHTML = `${head}<div class="card card-pad"><b>Nichts erkannt.</b><p class="muted small">Die Mail enthält keine Bestellung.</p>
      <div class="btn-row">${MAIL_BACK_LINK}<button class="btn" id="m-retry">Noch einmal mit KI</button></div></div>${mailTextBoxHtml(job)}`;
  $('#m-retry').addEventListener('click', lockedClick(() => mailRetryJob(job, id)));
}

/**
 * An order (or another mail with items): only those can be adopted.
 * @param {MailOrder} o
 * @returns {boolean|number} truthy (for other mails the number of items)
 */
const mailIsOrder = (o) => mailTypeOf(o.mail_type) === 'order_confirmation' || (mailTypeOf(o.mail_type) === 'other' && o.items.length);

/**
 * Is the order already in the inflow? First via the order number, without a number via
 * "from this mail, same shop and same date".
 * @param {AppIncoming[]} incoming
 * @param {MailJob} job
 * @param {MailOrder} order
 * @returns {object|null} entry from the inflow
 */
function mailFindIncoming(incoming, job, order) {
  const orderNo = String(order.order_number || '').trim();
  if (orderNo.length >= MAIL_ORDER_NO_MIN_LENGTH) {
    const byNumber = incoming.find((x) => x.order_no === orderNo);
    if (byNumber) return byNumber;
  }
  /** Does this goods-receipt draft belong to this mail? */
  const sameDraft = (x) => x.draft && x.draft.ki && x.draft.ki.job_id === job.id
    && (x.draft.shop || '') === (order.header.shop || '') && (x.draft.date || '') === (order.header.date || today());
  return incoming.find(sameDraft) || null;
}

/**
 * Orders of a mail as cards with Take over / Inflow buttons.
 * @param {MailJob} job
 * @param {number} id
 * @param {string} head HTML of the header
 * @returns {Promise<void>}
 */
async function mailRenderJobOrders(job, id, head) {
  let incoming = [];
  // without an inflow list only the hint "is in the inflow" is missing
  try { incoming = await api('GET', 'incoming'); } catch { /* never mind */ }
  const findIncoming = (o) => mailFindIncoming(incoming, job, o);
  // several orders in one mail: all one after another into the goods receipt (after booking comes the next)
  const takeable = job.orders.map((o, i) => ({ o, i })).filter(({ o }) => mailIsOrder(o) && !o.booked && !findIncoming(o));
  const takeAll = takeable.length > 1
    ? `<div class="btn-row" data-css="margin-bottom:10px"><button class="btn primary grow" id="m-takeall">Alle ${takeable.length} übernehmen</button>` +
      `<button class="btn grow" id="m-inflow-all">${iconHtml('truck')} Alle nach Unterwegs</button></div>
    <p class="muted small" data-css="margin:-4px 2px 10px">` +
      `Übernehmen: Die erste kommt zu „Ware einbuchen“, nach dem Buchen lädt die App die nächste. Unterwegs: Alle warten, bis die Ware da ist.</p>` : '';
  const retryButton = job.source !== 'llm' ? '<button class="btn" id="m-retry">Mit KI neu lesen</button>' : '<button class="btn" id="m-retry">Noch einmal auswerten</button>';
  view.innerHTML = `${head}${takeAll}${job.orders.map((o, idx) => mailOrderCardHtml(job, o, idx, findIncoming(o))).join('')}
    ${job.purchase_id ? '<div class="ok-txt small" data-css="margin:10px 2px">✓ Zu dieser Mail gibt es schon einen gebuchten Eingang.</div>' : ''}
    <div class="btn-row" data-css="margin-top:12px">${MAIL_BACK_LINK}${retryButton}</div>${mailTextBoxHtml(job)}`;
  mailWireOrders(job, id, takeable, findIncoming);
}

/**
 * Hint above the lines: shipping mail, payment receipt, already booked or in the inflow
 * @param {MailOrder} o
 * @param {AppIncoming|null} incomingHit
 * @returns {string} HTML
 */
function mailOrderStatusHtml(o, incomingHit) {
  let status = '';
  if (mailTypeOf(o.mail_type) === 'shipping_confirmation') {
    status = `<div class="notice info stack" data-css="cursor:default">Versandmail: Die App bucht sie nicht.<span>${o.booked ? `Bestellung gebucht am ${fmtDate(
      o.booked.date)}` : 'Bestellung noch nicht gebucht'}</span></div>`;
  } else if (mailTypeOf(o.mail_type) === 'payment_receipt') {
    status = `<div class="notice info stack" data-css="cursor:default">Zahlungsbeleg: Die App bucht ihn nicht.<span>${o.booked ? `passt zu Eingang vom ${fmtDate(
      o.booked.date)}${o.booked.shop ? ` (${esc(o.booked.shop)})` : ''}` : 'kein passender Eingang gefunden'}</span></div>`;
  } else if (o.booked) {
    status = `<div class="notice warn stack" data-css="cursor:default">Schon gebucht!<span>Eingang vom ${fmtDate(o.booked.date)}${o.booked.shop ? ` · ${esc(
      o.booked.shop)}` : ''} (über ${esc(o.booked.how)})</span></div>`;
  } else if (incomingHit) {
    status = `<a class="notice info stack" href="#inflow">${iconHtml('truck')} Ist unterwegs<span>seit ${fmtDate(String(incomingHit.created_at).slice(0,
      10))}. Dort buchst du, sobald die Ware da ist</span></a>`;
  }
  if (mailTypeOf(o.mail_type) === 'shipping_confirmation'
    && incomingHit) status += `<a class="notice info stack" href="#inflow">${
      iconHtml('truck')} Die Bestellung ist unterwegs<span>Ist sie angekommen? Dort „Ware einbuchen“.</span></a>`;
  return status;
}
/**
 * Row of a line with AI hints and price.
 * @param {AppReceiptLine} it
 * @returns {string} HTML
 */
function mailOrderItemHtml(it) {
  const summary = mailItemSummary(it);
  const hints = (it.ki && it.ki.hints) || [];
  return `<div class="item"><span>${iconHtml(summary.icon)}</span><span class="grow"><div class="line1">${Number(it.qty) > 1 ? `${it.qty}× ` : ''}${esc(summary.text)}</div>
        ${it.ki && it.ki.mail && it.ki.mail !== summary.text ? `<div class="line2 small muted">Mail: ${esc(it.ki.mail)}</div>` : ''}
        ${hints.length ? `<div class="line2 small warn-txt">${hints.map(esc).join(' · ')}</div>` : ''}</span>
        <span class="price">${it.price !== '' ? fmtEur(parseMoney(it.price)) : '–'}</span></div>`;
}
/**
 * Sum of the lines against the mail amount – the difference (discount, credit) can be distributed in the goods receipt
 * @param {MailOrder} o
 * @returns {string} HTML
 */
function mailOrderDiffHtml(o) {
  if (!mailIsOrder(o) || o.diff == null) return '';
  return `<div class="muted small" data-css="margin:6px 2px">Positionen ${fmtEur(o.sum_items)} · laut Mail ohne Versand ${fmtEur(o.sum_items + o.diff)} → Differenz ${fmtEur(
    o.diff)}${o.diff < 0 ? ' (Rabatt/Guthaben)' : ''}. Unter „Ware einbuchen“ verteilst du sie auf die Positionen.</div>`;
}
/**
 * "Book receipt" and "to the inflow" buttons (only for orders).
 * @param {MailOrder} o
 * @param {number} idx
 * @param {AppIncoming|null} incomingHit
 * @returns {string} HTML
 */
function mailOrderButtonsHtml(o, idx, incomingHit) {
  if (!mailIsOrder(o)) return '';
  const handled = o.booked || incomingHit;
  return `<div class="btn-row" data-css="margin-top:8px">
        <button class="btn ${handled ? '' : 'primary'} grow" data-take="${idx}">${o.booked ? 'Trotzdem einbuchen' : iconHtml('goods-receipt') + ' Ist da: Ware einbuchen'}</button>
        ${handled ? '' : `<button class="btn grow" data-incoming="${idx}">${iconHtml('truck')} Noch unterwegs</button>`}</div>`;
}
/**
 * Card of an order: header data, hints, lines, buttons.
 * @param {MailJob} job
 * @param {MailOrder} o
 * @param {number} idx
 * @param {AppIncoming|null} incomingHit
 * @returns {string} HTML
 */
function mailOrderCardHtml(job, o, idx, incomingHit) {
  const total = o.total != null ? `Summe ${o.currency !== 'EUR' ? `${fmtNum(o.total, 2)} ${o.currency === 'XXX' ? '(fremde Währung)' : o.currency}` : fmtEur(o.total)}` : '';
  const facts = [o.header.date ? fmtDate(o.header.date) : '', o.shop_raw, o.order_number ? `Nr. ${o.order_number}` : '', total].filter(Boolean);
  const warnings = o.warnings.length ? `<div class="card card-pad ki-warn">${o.warnings.map((w) => `<div>⚠ ${esc(w)}</div>`).join('')}</div>` : '';
  const items = o.items.length ? `<div class="card">${o.items.map(mailOrderItemHtml).join('')}</div>` : '';
  return `
      <div class="section-title"><span>${esc(MAIL_TYPE[mailTypeOf(o.mail_type)] || o.mail_type || '')}${job.orders.length > 1 ? ` ${idx +
        1} von ${job.orders.length}` : ''}</span><span>${o.items.length} Pos.</span></div>
      <div class="muted small" data-css="margin:0 2px 6px">${facts.map(esc).join(' · ')}</div>
      ${mailOrderStatusHtml(o, incomingHit)}${warnings}${items}${mailOrderDiffHtml(o)}
      ${mailOrderButtonsHtml(o, idx, incomingHit)}`;
}

/**
 * Wire up the buttons of the order cards.
 * @param {MailJob} job
 * @param {number} id
 * @param {Array<{ o: MailOrder, i: number }>} takeable orders that can be taken over
 * @param {function(MailOrder): (AppIncoming|null)} findIncoming
 * @returns {void}
 */
function mailWireOrders(job, id, takeable, findIncoming) {
  $$('[data-take]', view).forEach((b) => b.addEventListener('click', () => {
    const order = job.orders[Number(b.dataset.take)];
    const incomingHit = findIncoming(order);
    // is already in the inflow: take the inflow version (possibly already edited)
    if (!order.booked && incomingHit) { inflowIncomingToGoodsReceipt(incomingHit); return; }
    if (order.booked && !confirm(`Diese Bestellung ist schon gebucht (Eingang vom ${fmtDate(order.booked.date)}). Trotzdem übernehmen?`)) return;
    mailTakeOverOrder(job, order);
  }));
  $$('[data-incoming]', view).forEach((b) => b.addEventListener('click', lockedClick(() => mailOrderToInflow(job, [job.orders[Number(b.dataset.incoming)]]))));
  $('#m-inflow-all')?.addEventListener('click', lockedClick(() => mailOrderToInflow(job, takeable.map((x) => x.o))));
  $('#m-takeall')?.addEventListener('click', () => {
    const [first, ...rest] = takeable.map((x) => x.o);
    mailTakeOverOrder({ ...job, step: 1 }, first, rest);
  });
  $('#m-retry').addEventListener('click', lockedClick(() => {
    if (job.source !== 'llm' && !confirm('Die Shop-Erkennung hat die Mail schon gelesen. Trotzdem von der KI lesen lassen (1–3 Minuten)?')) return undefined;
    return mailRetryJob(job, id, { force_llm: job.source !== 'llm' });
  }));
}

/**
 * Order from the mail as a draft for the goods receipt (or the inflow).
 * @param {MailJob} job
 * @param {MailOrder} o
 * @param {MailOrder[]} [rest] further orders of the same mail – are loaded one after another automatically after booking
 * @returns {AppReceiptDraft}
 */
function mailOrderDraft(job, o, rest = []) {
  const clean = (it) => /** @type {AppReceiptLine} */ (Object.fromEntries(Object.entries(it).map(([k, v]) => [k, v === null || v === undefined ? '' : v])));
  const step = job.step || 1;
  return {
    date: o.header.date || today(), shop: o.header.shop || '', shipping: o.header.shipping || '', distribute_shipping: false,
    notes: o.header.notes || '', order_no: o.header.order_no || '',
    items: o.items.map(clean),
    ki: { job_id: job.id, name: job.name, source: job.source, shop_raw: o.shop_raw, warnings: o.warnings, total: o.total, currency: o.currency, next: rest, step, steps: step +
      rest.length },
  };
}
/** Put orders into the inflow – booking happens only when the goods have arrived @param {MailJob} job @param {MailOrder[]} orders @returns {Promise<void>} */
async function mailOrderToInflow(job, orders) {
  let savedCount = 0;
  for (const o of orders) {
    try {
      await api('POST', 'incoming', { draft: mailOrderDraft(job, o) });
      savedCount++;
    } catch (e) { fail(e); }
  }
  if (!savedCount) return;
  toast(`${savedCount === 1 ? 'Bestellung liegt' : `${savedCount} Bestellungen liegen`} unter „Unterwegs“`);
  location.hash = '#inflow';
}
/**
 * Take an order over into the goods receipt (replaces the draft there, with a confirmation first).
 * @param {boolean} [silent] without confirmation (next order for "Take over all")
 * @param {MailJob} job
 * @param {MailOrder} o
 * @param {MailOrder[]} [rest=[]]
 * @returns {void}
 */
function mailTakeOverOrder(job, o, rest = [], silent = false) {
  const hasInput = goodsReceiptDraft.items.some((i) => i.material || i.manufacturer && i.kind !== 'hotend' || i.description || i.name || i.price);
  if (!silent && hasInput && !confirm('Unter „Ware einbuchen“ steht schon etwas. Ersetzen?')) return;
  goodsReceiptDraft = mailOrderDraft(job, o, rest);
  if (!goodsReceiptDraft.items.length) goodsReceiptDraft.items = [goodsReceiptNewSpoolLine()];
  goodsReceiptSaveDraft();
  const stepText = goodsReceiptDraft.ki.steps > 1 ? `Bestellung ${goodsReceiptDraft.ki.step} von ${goodsReceiptDraft.ki.steps}: ` : '';
  toast(`${stepText}${o.items.length} ${plural(o.items.length, 'Position', 'Positionen')} übernommen, prüfen und buchen`);
  location.hash = '#goods-receipt';
}

/* ---------- Settings: AI ---------- */
const MAIL_AI_PROVIDERS = [['off', 'Keine KI'], ['ollama', 'Eigener KI-Server (Ollama, im Heimnetz)'], ['anthropic', 'Claude (Anthropic-API)'], ['openai',
  'OpenAI-kompatibel (OpenAI, Mistral, Groq, OpenRouter, LM Studio …)']];
const MAIL_AI_KEY_SAVED_HINT = 'gespeichert, leer lassen';
const MAIL_AI_KEY_EMPTY_HINT = 'sk-…';
// only for Ollama: these fields are not sent to cloud providers (otherwise empty values overwrite the stored ones)
const MAIL_AI_OLLAMA_FIELDS = ['ai_url', 'ai_model', 'ai_threads', 'ai_timeout', 'ai_vision_model'];

/** Load the AI section in the settings and wire it up. @param {HTMLElement} box @returns {Promise<void>} */
async function mailAiSettingsSection(box) {
  let settings;
  try { settings = await whenShown(box, api('GET', 'ai/settings')); } catch (e) {
    box.innerHTML = `<div class="empty">${esc(e.message)}</div>`;
    return;
  }
  const defaults = settings.api_defaults || {};
  box.innerHTML = mailAiSettingsFormHtml(settings);
  const form = formEl('#ki-form');
  mailWireAiProvider(form, defaults);
  mailWireAiSave(form, settings);
  mailWireAiTest();
  secretDeleteWire(box, 'ai-key', async () => {
    await api('PUT', 'ai/settings', { ki_api_key_clear: true });
    await mailAiSettingsSection(box);
  });
}

/**
 * Fields for an own AI server (Ollama).
 * @param {Object<string, (string|number|boolean)>} st  settings
 * @returns {string} HTML
 */
function mailAiOllamaFieldsHtml(st) {
  // no default address: without an entered address the local AI is off – this should be visible here, not only at the error
  const urlHint = st.ai_url ? '' : ' <small class="muted">(noch keine Adresse: ohne sie ist die KI aus)</small>';
  return `<div class="form-grid" data-kp="ollama">
        <label class="field full">Adresse des KI-Servers (Ollama)${urlHint}<input type="text" name="ai_url" value="${esc(st.ai_url || '')}"
          placeholder="z. B. http://ki-rechner:11434" autocomplete="off"></label>
        <label class="field full">Modell<input type="text" name="ai_model" value="${esc(st.ai_model)}" autocomplete="off"></label>
        <label class="field full">Bildmodell <small class="muted">(für Etikett-Fotos, z. B. qwen2.5vl:3b oder gemma3:4b; leer = Modell oben)</small>` +
          `<input type="text" name="ai_vision_model" value="${esc(st.ai_vision_model || '')}" autocomplete="off" spellcheck="false"></label>
        <label class="field">CPU-Threads <small class="muted">0 = automatisch</small><input type="text" inputmode="numeric" name="ai_threads" value="${esc(st.ai_threads)}"></label>
        <label class="field">Zeitlimit (Sekunden) <small class="muted">empfohlen 1500; liegt ein Proxy (Zwischenserver) davor, wähle weniger als dessen Abbruchzeit</small>
          <input type="text" inputmode="numeric" name="ai_timeout" value="${esc(st.ai_timeout)}"></label>
      </div>`;
}
// What goes to a cloud provider – stated right next to the API fields so it is read before switching on
const MAIL_AI_PRIVACY_HTML = `<div class="full ki-privacy">
          <b>⚠ Datenschutz: Diese Daten verlassen dein Heimnetz</b>
          <p>Mit einem Cloud-Anbieter gehen Texte und Bilder an dessen Server (meist in den USA). Was genau:</p>
          <ul>
            <li><b>Bestellmails</b> (nur unbekannte Shops): der Mailtext. Vorher entfernt die App Namen in Anrede und Empfänger, Anschrift, E-Mail-Adressen (nur die
              Shop-Domain bleibt), Telefonnummern und IBAN.</li>
            <li><b>Kaufbelege</b> (nur wenn die Regeln nichts finden): der gelesene Text, geschwärzt wie bei Bestellmails; Fotos ohne Text gehen nicht
              hinaus. Im Kaufbeleg unter „Automatisch auslesen“ kannst du „ungeschwärzt“ wählen. Dann geht der ganze Beleg samt Foto hinaus.</li>
            <li><b>Etikett-Foto</b>: das Foto vom Spulen-Etikett. Achte darauf, dass nichts anderes mit drauf ist.</li>
            <li><b>Preisprüfung</b>: nur der Text der öffentlichen Shop-Seite.</li>
            <li><b>Fragen an den Telegram-Bot</b>: deine Frage samt Bestand, Lagerorten, Druckern, Einkaufszettel (mit Preisen) und Ausgaben des Monats.</li>
          </ul>
          <p><b>Nie dabei:</b> Kunden, Rechnungen, Passwörter, Zugangscodes der Drucker; Bankdaten nur bei ungeschwärzten Kaufbelegen.</p>
          <p>Die Schwärzung arbeitet mit Mustern und erkennt nicht jede ungewöhnliche Schreibweise. Wer sichergehen will, nimmt
            <b>Ollama</b> (oder LM Studio über „OpenAI-kompatibel“ mit einer Adresse im Heimnetz). Dann bleibt alles im Haus.</p>
        </div>`;
/**
 * Fields for a cloud provider (API address, model, key) including the privacy notice.
 * @param {Object<string, (string|number|boolean)>} st  settings
 * @returns {string} HTML
 */
function mailAiApiFieldsHtml(st) {
  return `<div class="form-grid" data-kp="api">
        <label class="field full">API-Adresse<input type="text" name="ai_api_url" value="${esc(st.ai_api_url || '')}" autocomplete="off" spellcheck="false"></label>
        <label class="field full">Modell<input type="text" name="ai_api_model" value="${esc(st.ai_api_model || '')}" autocomplete="off" spellcheck="false"></label>
        <label class="field full">API-Schlüssel<input type="password" name="ai_api_key" autocomplete="new-password" placeholder="${st.ki_api_key_set
          ? MAIL_AI_KEY_SAVED_HINT : MAIL_AI_KEY_EMPTY_HINT}"></label>
        <p class="full muted small" data-css="margin:0">Ein normales Claude- oder ChatGPT-Abo reicht dafür nicht. Du brauchst einen
          <b>API-Schlüssel</b> vom Anbieter (z. B. console.anthropic.com bzw. platform.openai.com), abgerechnet nach Nutzung. Für ein paar Bestellmails im Monat
          fallen Cent-Beträge an. Der Schlüssel bleibt auf dem Rechner der App.</p>
        ${MAIL_AI_PRIVACY_HTML}
      </div>`;
}
/**
 * Form of the AI settings (provider, Ollama and API fields).
 * @param {Object<string, (string|number|boolean)>} st settings
 * @returns {string} HTML
 */
function mailAiSettingsFormHtml(st) {
  const aiProviderNow = legacyValue('aiProvider', st.ai_provider);
  return `
    <form id="ki-form" class="card card-pad">
      <div class="form-grid">
        <label class="field full">KI-Anbieter<select name="ai_provider">${MAIL_AI_PROVIDERS.map(([v, t]) => `<option value="${v}"${aiProviderNow === v ? ' selected' : ''}>${esc(
          t)}</option>`).join('')}</select></label>
      </div>
      ${mailAiOllamaFieldsHtml(st)}
      ${mailAiApiFieldsHtml(st)}
      <div class="btn-row" data-css="margin-top:10px"><button class="btn primary" type="submit">Speichern</button><button class="btn" type="button" id="ki-test">` +
        `Verbindung testen</button>${secretDeleteHtml('ai-key', 'API-Schlüssel löschen', st.ki_api_key_set)}</div>
      <div id="ki-test-out" class="small" data-css="margin-top:8px"></div>
      <p class="muted small" data-css="margin-bottom:0">` +
        `Bekannte Shops (Bambu Lab, Sunlu, Amazon, Polymaker, Filament Unger u. a.) werden ohne KI erkannt. Nur unbekannte Mail-Layouts brauchen die KI; ohne KI trägst du ` +
          `sie von Hand ein. Dieselbe KI beantwortet Fragen an den Telegram-Bot und liest bei der Preisprüfung Preise, die ein Shop nicht maschinenlesbar angibt.</p>
    </form>`;
}

/** Show/hide fields per provider; provider defaults as placeholders @param {HTMLFormElement} form @param {MailKiDefaults} defaults @returns {void} */
function mailWireAiProvider(form, defaults) {
  /** Show only the fields of the chosen AI provider. */
  const showProvider = () => {
    const provider = form.ai_provider.value;
    $('[data-kp="ollama"]', form).hidden = provider !== 'ollama';
    $('[data-kp="api"]', form).hidden = provider !== 'anthropic' && provider !== 'openai';
    const preset = defaults[provider];
    if (preset) { form.ai_api_url.placeholder = preset.url; form.ai_api_model.placeholder = preset.model; }
  };
  form.ai_provider.addEventListener('change', () => {
    // when the provider is switched, enter the new one's defaults (own values stay if they belong to no provider)
    const preset = defaults[form.ai_provider.value];
    const isPresetValue = (value, key) => !value || Object.values(defaults).some((x) => x[key] === value);
    if (preset) {
      if (isPresetValue(form.ai_api_url.value, 'url')) form.ai_api_url.value = preset.url;
      if (isPresetValue(form.ai_api_model.value, 'model')) form.ai_api_model.value = preset.model;
    }
    showProvider();
  });
  showProvider();
}

/**
 * Saving the AI settings (Ollama fields only for Ollama).
 * @param {HTMLFormElement} form
 * @param {Object<string, (string|number|boolean)>} settings loaded settings
 * @returns {void}
 */
function mailWireAiSave(form, settings) {
  const seen = { ...settings, ai_provider: legacyValue('aiProvider', settings.ai_provider) };
  /** Fields of the form; those of the own server only go along for it. */
  const build = (d) => (d.ai_provider === 'ollama' ? d : Object.fromEntries(Object.entries(d).filter(([k]) => !MAIL_AI_OLLAMA_FIELDS.includes(k))));
  /** The server's settings, with the provider as the select knows it. */
  const load = async () => { const now = await api('GET', 'ai/settings'); return { ...now, ai_provider: legacyValue('aiProvider', now.ai_provider) }; };
  form.addEventListener('submit', lockedSubmit(async (ev) => {
    ev.preventDefault();
    const data = build(formData(form));
    try {
      /** Send the changed values. */
      if (!await formChangesSave(form, { seen, build, load, send: async (body) => { await api('PUT', 'ai/settings', body); return body; } })) return;
      form.ai_api_key.value = '';
      form.ai_api_key.placeholder = data.ai_api_key || settings.ki_api_key_set ? MAIL_AI_KEY_SAVED_HINT : MAIL_AI_KEY_EMPTY_HINT;
      secretDeleteShow(form, 'ai-key', data.ai_api_key || settings.ki_api_key_set);
      toast('KI-Einstellungen gespeichert');
    } catch (e) { fail(e); }
  }));
}

/**
 * Result of "Test connection" as ✓/✗ lines.
 * @param {MailKiTest} t
 * @returns {string} HTML
 */
function mailAiTestResultHtml(t) {
  if (legacyValue('aiProvider', t.provider) === 'off') return '<div class="muted">KI ist ausgeschaltet. Bekannte Shops erkennt die App trotzdem.</div>';
  const line = (ok, txt) => `<div class="${ok ? 'ok-txt' : 'bad-txt'}">${ok ? '✓' : '✗'} ${txt}</div>`;
  return line(!!t.python, t.python ? `${esc(t.python)} vorhanden`
    : 'Python fehlt. Linux: Führe install.sh noch einmal aus. Windows: Installiere Python von python.org „für alle Benutzer“.')
    + line(t.reachable, t.reachable ? `KI erreichbar (${esc(t.url)})` : `KI nicht erreichbar: ${esc(t.error || '')}`)
    + (t.reachable ? line(t.model_found, t.model_found ? `Modell ${esc(t.model)} vorhanden` : `Modell ${esc(t.model)} fehlt, vorhanden: ${esc(t.models.join(', ')
      || 'keine')}`) : '');
}
/** Wire up button „Verbindung testen“. @returns {void} */
function mailWireAiTest() {
  const test = buttonEl('#ki-test');
  test.addEventListener('click', async () => {
    const out = $('#ki-test-out');
    out.innerHTML = '<span class="muted">prüfe …</span>';
    await withBusy(test, async () => {
      try { out.innerHTML = mailAiTestResultHtml(await api('GET', 'ai/test')); } catch (e) { out.innerHTML = `<div class="bad-txt">${esc(e.message)}</div>`; } // in the section
    });
  });
}

Object.assign(ROUTES, { 'order-mail': renderOrderMail });
