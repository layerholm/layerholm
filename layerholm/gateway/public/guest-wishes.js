'use strict';
// Prefix: guest
// Guest page, wishes (M3): the "what may it be" list with status label and dot for a new message, detail view with status timeline, message history, replies,
// editing (only while open) and withdrawing. Needs the helpers from guest.js (guestEl, guestSend, guestApp, guestInterval). All texts via textContent.
// The background poll (every 30 s) only updates list, status and history and leaves input alone.
const GUEST_STEPS = ['Eingegangen', 'Angenommen', 'Teile gedruckt', 'Fertig', 'Abholbereit'];
const GUEST_STATE_STEP = { received: 0, query: 0, accepted: 1, partial: 2, finished: 3, ready_for_pickup: 4, collected: 5 };
const GUEST_FINISHED = ['collected', 'rejected', 'withdrawn'];
/** Once the print is done, there is nothing left to withdraw (l12d2-13) */
const GUEST_DONE = ['finished', 'ready_for_pickup'];
const GUEST_MESSAGE_MAX = 1000;
/** Note on a wish that the workshop entered for the guest */
const GUEST_WORKSHOP_NOTE = 'Von der Werkstatt für dich eingetragen.';
/** Sentence when the workshop expects an answer (follow-up question before acceptance, question afterwards) */
const GUEST_QUESTION_TEXT = 'Die Werkstatt hat eine Frage an dich. Antworte unten bei den Nachrichten.';
/** Visible rows of the message field */
const GUEST_MESSAGE_ROWS = 3;
/** Feedback after sending: how long the gateway page waits between two polls (seconds), matching GUEST_QUERY_MS in guest.js */
const GUEST_QUERY_SEC = 30;
/** Number of the wish to which a message was just sent (for the feedback after the view reloads) */
let guestSentRef = '';

/** Label with the status in words (never color alone). @param {{ state: string, state_text: string }} w @returns {HTMLElement} */
function guestLabel(w) {
  return guestEl('span', w.state_text, `badge st-${w.state}`);
}

/** List entry: title, status, dot with word on a new message; a tap opens the wish. @param {any} w @returns {HTMLElement} */
function guestListsEntry(w) {
  const b = guestEl('button', '', 'wish');
  b.setAttribute('type', 'button');
  b.append(guestEl('strong', w.title), guestLabel(w));
  if (w.entered_by_workshop) b.append(guestEl('span', 'Von der Werkstatt eingetragen', 'remark'));
  // a question of the workshop waits for an answer: that mark wins over the plain "Neue Nachricht"
  if (w.answer_expected) b.append(guestEl('span', 'Antwort erwartet', 'dot'));
  else if (w.unread > 0) b.append(guestEl('span', 'Neue Nachricht', 'dot'));
  b.addEventListener('click', () => guestDetail(w.ref));
  return b;
}

/** Content of the list: entries or the notice that nothing is there yet. @param {any[]} list @returns {HTMLElement[]} */
function guestListsContent(list) {
  if (!list.length) return [guestEl('p', 'Du hast noch keinen Wunsch gestellt.', 'hint')];
  return list.map(guestListsEntry);
}

/** Fetch the list from the server and show it; on an expired session go to login. @param {HTMLElement} content @param {boolean} background @returns {Promise<void>} */
async function guestListLoad(content, background) {
  const r = await guestSend('/api/wishes', undefined, { background });
  if (r.status === 401) { await guestExpired(); return; }
  if (r.status === 200) { content.replaceChildren(...guestListsContent(r.data.wishes)); return; }
  if (!background) content.replaceChildren(guestEl('p', r.data.error || 'Die Wünsche konnten nicht geladen werden.', 'error'));
}

/** Card with the wish list and the new-wish button; the list refreshes every 30 seconds. @returns {Promise<void>} */
async function guestWishesList() {
  const card = guestEl('section', '', 'card');
  const content = guestEl('div');
  const fresh = guestEl('button', 'Neuer Wunsch', 'main-action');
  fresh.addEventListener('click', () => guestNewStart(null));
  card.append(guestEl('h2', 'Was darf es sein?'), content, fresh);
  guestApp.append(card);
  await guestListLoad(content, false);
  guestInterval(() => guestListLoad(content, true));
}

/** Timeline step that is currently running (parts only if the workshop reported a number). @param {any} w @returns {number} */
function guestCurrentStep(w) {
  return GUEST_STATE_STEP[w.state] ?? 0;
}

/** Word beside a timeline step, as the guest reads it (an open step has none). */
const GUEST_STEP_WORD = { done: ' (erledigt)', now: ' (jetzt)' };

/**
 * Timeline entry with a word ("erledigt", "jetzt"), so the status does not depend on color.
 * @param {string} text
 * @param {string} kind done, now or open
 * @returns {HTMLElement}
 */
function guestStepEntry(text, kind) {
  const li = guestEl('li', '', `step ${kind}`);
  li.append(guestEl('span', text), guestEl('span', GUEST_STEP_WORD[kind] || '', 'step-word'));
  return li;
}

/** Status timeline: "Eingegangen" → "Angenommen" → "Teile gedruckt n von m" → "Fertig" → "Abholbereit". @param {any} w @returns {HTMLElement} */
function guestTimeline(w) {
  const ol = guestEl('ol', '', 'timeline');
  const now = guestCurrentStep(w);
  GUEST_STEPS.forEach((text, i) => {
    if (i === 2 && !w.parts_total) return;
    const caption = i === 2 ? `Teile gedruckt: ${w.parts_done} von ${w.parts_total}` : text;
    ol.append(guestStepEntry(caption, i < now ? 'done' : i === now ? 'now' : 'open'));
  });
  return ol;
}

/** Reason the workshop gives for a rejection (text only, never HTML). @param {string} reason @returns {HTMLElement} */
function guestRejectReason(reason) {
  const box = guestEl('div', '', 'reason');
  box.append(guestEl('strong', 'Grund der Werkstatt'), guestEl('p', reason));
  return box;
}

/** "Stand" section: label, notice per status, timeline (for rejected or withdrawn only the sentence). @param {any} w @returns {HTMLElement} */
function guestStateArea(w) {
  const b = guestEl('div', '', 'state');
  b.append(guestLabel(w));
  if (w.entered_by_workshop) b.append(guestEl('p', GUEST_WORKSHOP_NOTE, 'hint remark'));
  let record = { query: GUEST_QUESTION_TEXT, rejected: 'Die Werkstatt hat diesen Wunsch abgelehnt.',
    withdrawn: 'Du hast diesen Wunsch zurückgezogen.' }[/** @type {'rejected'} */ (w.state)];
  if (!record && w.answer_expected) record = GUEST_QUESTION_TEXT;
  if (w.answered) record = 'Deine Antwort ist bei der Werkstatt. Du musst nichts weiter tun.';
  if (record) b.append(guestEl('p', record, 'hint'));
  if (w.state === 'rejected' && w.reject_reason) b.append(guestRejectReason(w.reject_reason));
  if (!['rejected', 'withdrawn'].includes(w.state)) b.append(guestTimeline(w));
  return b;
}

/** Row "label: value" in the details, if there is a value. @param {HTMLElement} dl @param {string} name @param {string|null|undefined} value @returns {void} */
function guestDetailRow(dl, name, value) {
  if (!value) return;
  dl.append(guestEl('dt', name), guestEl('dd', value));
}

/** Link as a reference, only if it starts with http or https (the server checks the same). @param {string} link @returns {HTMLElement} */
function guestLinkElement(link) {
  if (!/^https?:/i.test(link)) return guestEl('dd', link);
  const dd = guestEl('dd');
  const a = /** @type {HTMLAnchorElement} */ (guestEl('a', link));
  Object.assign(a, { href: link, rel: 'noopener noreferrer', target: '_blank' });
  dd.append(a);
  return dd;
}

/** Date YYYY-MM-DD as DD.MM.YYYY. @param {string} day @returns {string} */
function guestDayText(day) {
  const [j, m, t] = String(day).split('-');
  return `${t}.${m}.${j}`;
}

/** State of one row of the parts list in words. @param {{ qty: number, done_qty: number }} t @returns {string} */
function guestPartState(t) {
  if (t.done_qty >= t.qty) return 'gedruckt';
  return t.done_qty > 0 ? `${t.done_qty} von ${t.qty} gedruckt` : 'offen';
}

/** Parts list from the workshop: per row quantity, material, color and status (all as text). @param {any[]} parts @returns {HTMLElement} */
function guestParts(parts) {
  const ul = guestEl('ul', '', 'parts-list');
  for (const t of parts) ul.append(guestEl('li', `${t.qty}× ${[t.material, t.color].filter(Boolean).join(' ') || 'ohne Angabe'} · ${guestPartState(t)}`));
  const dd = guestEl('dd');
  dd.append(ul);
  return dd;
}

/** Names without repeats (upper and lower case count as one), comma separated. @param {any[]} names @returns {string} */
const guestNames = (names) => [...new Map(names.filter(Boolean).map((n) => [String(n).toLowerCase(), n])).values()].join(', ');

/** Details of the wish as a list (without empty rows). @param {any} w @returns {HTMLElement} */
function guestDetails(w) {
  const dl = guestEl('dl', '', 'details');
  guestDetailRow(dl, 'Gestellt am', guestDayText(w.day));
  const rows = (w.parts || []).length > 1 ? w.parts : []; // a split list: name every material and color of its rows
  guestDetailRow(dl, 'Farben', guestNames([...rows.map((p) => p.color), ...(w.colors || []).map((f) => f.name)]));
  guestDetailRow(dl, 'Material', rows.length ? guestNames(rows.map((p) => p.material)) : w.material);
  guestDetailRow(dl, 'Anzahl', String(w.quantity));
  guestDetailRow(dl, 'Wofür', guestPurposeText(w.purpose));
  guestDetailRow(dl, 'Wunschtermin', w.wanted_by ? guestDayText(w.wanted_by) : '');
  if (Array.isArray(w.parts) && w.parts.length) dl.append(guestEl('dt', 'Teile'), guestParts(w.parts));
  guestDetailRow(dl, 'Beratung', w.advice ? w.advice.rationale : '');
  guestDetailRow(dl, 'Notiz', w.note);
  if (w.file) guestDetailRow(dl, 'Modell', `${w.file.name}: ${w.file.text}`);
  const fotos = guestImagesRow(w.images);
  if (fotos) { const dd = guestEl('dd'); dd.append(fotos); dl.append(guestEl('dt', 'Fotos'), dd); }
  if (w.link) dl.append(guestEl('dt', 'Link'), guestLinkElement(w.link));
  return dl;
}

/** Sender of a message; a change by the workshop names itself so, with the day. @param {any} n @returns {string} */
function guestSender(n) {
  if (n.by === 'guest') return 'Du';
  if (n.kind === 'question') return 'Werkstatt (Frage an dich)';
  return n.kind === 'change' ? `Geändert von der Werkstatt${n.day ? ` am ${guestDayText(n.day)}` : ''}` : 'Werkstatt';
}

/** History; new messages from the workshop carry the word "neu", a change of material/color is highlighted. @param {any[]} messages @returns {HTMLElement} */
function guestHistory(messages) {
  const box = guestEl('div', '', 'history-box');
  const ul = guestEl('ul', '', 'history');
  for (const n of messages) {
    const li = guestEl('li', '', `message from-${n.by}${n.kind === 'change' ? ' change' : ''}`);
    li.append(guestEl('strong', guestSender(n)), guestEl('span', n.unread ? ' (neu)' : '', 'new-word'), guestEl('p', n.text));
    const fotos = guestImagesRow(n.images);
    if (fotos) li.append(fotos);
    ul.append(li);
  }
  box.append(messages.length ? ul : guestEl('p', 'Noch keine Nachrichten.', 'hint'));
  return box;
}

/** Notice below the message field when writing is currently not possible. @param {any} w @returns {string} */
function guestWriteHint(w) {
  if (w.can_write) return '';
  return GUEST_FINISHED.includes(w.state) ? 'Dieser Wunsch ist abgeschlossen.' : 'Du kannst einmal am Tag schreiben. Antwortet die Werkstatt, geht es sofort wieder.';
}

/**
 * Send a message and then reload the wish.
 * @param {string} ref
 * @param {HTMLTextAreaElement} inputEl
 * @param {HTMLElement} error
 * @param {any[]} [images] newly uploaded photos
 * @returns {Promise<void>}
 */
async function guestMessageSend(ref, inputEl, error, images = []) {
  error.textContent = '';
  const body = images.length ? { text: inputEl.value, images: images.map((/** @type {{ id: string }} */ b) => b.id) } : { text: inputEl.value };
  const r = await guestSend(`/api/wishes/${ref}/message`, body);
  if (r.status === 401) { await guestExpired(); return; }
  if (r.status !== 200) { error.textContent = r.data.error || 'Das hat nicht geklappt.'; return; }
  inputEl.value = '';
  guestMessageKeep(ref, '');
  images.length = 0;
  guestSentRef = ref;
  await guestDetail(ref);
}

/** Confirmation below the message field after sending. @returns {HTMLElement} */
function guestSentNote() {
  const ok = guestEl('p', `Nachricht gesendet. Die Werkstatt entscheidet selbst, wann sie antwortet. Die Antwort erscheint hier im Wunsch, `
    + `die Seite prüft alle ${GUEST_QUERY_SEC} Sekunden selbst nach. Eine E-Mail kommt nicht.`, 'message-ok');
  ok.setAttribute('role', 'status');
  return ok;
}

/** Form for a message to the workshop; field and button are locked while writing is not allowed. @param {any} w @returns {HTMLElement} */
function guestMessageForm(w) {
  const f = guestEl('div', '', 'message-form');
  guestClearErrorsOnInput(f);
  // closed: no field, no sending, only the sentence (l12d2-13)
  if (GUEST_FINISHED.includes(w.state)) { f.append(guestEl('p', 'Dieser Wunsch ist abgeschlossen.', 'hint hint-write')); return f; }
  const inputEl = /** @type {HTMLTextAreaElement} */ (guestEl('textarea'));
  Object.assign(inputEl, { id: 'guest-message', maxLength: GUEST_MESSAGE_MAX, rows: GUEST_MESSAGE_ROWS, value: guestMessageKept(w.ref) });
  inputEl.addEventListener('input', () => guestMessageKeep(w.ref, inputEl.value));
  const l = guestEl('label', 'Nachricht an die Werkstatt');
  l.setAttribute('for', 'guest-message');
  const error = guestEl('p', '', 'error');
  error.setAttribute('role', 'alert');
  const buttonEl = guestEl('button', 'Senden');
  const images = [];
  buttonEl.addEventListener('click', () => guestWithLock(buttonEl, () => guestMessageSend(w.ref, inputEl, error, images)));
  inputEl.disabled = !w.can_write;
  if (!w.can_write) buttonEl.setAttribute('disabled', '');
  const imageCard = w.can_write ? guestImageCard({ id: 'guest-message-image', list: images, waiting: guestWaiting, title: 'Fotos zur Nachricht (freiwillig)' }) : null;
  f.append(l, inputEl, ...(imageCard ? [imageCard] : []), guestEl('p', guestWriteHint(w), 'hint hint-write'), buttonEl, error);
  if (guestSentRef === w.ref) f.append(guestSentNote());
  guestSentRef = '';
  return f;
}

/** Withdraw with a confirmation question ("Wirklich?"), then report to the server. @param {any} w @param {HTMLElement} slot @returns {void} */
function guestWithdrawQuestion(w, slot) {
  const yesButton = guestEl('button', 'Ja, zurückziehen', 'danger');
  const nein = guestEl('button', 'Nein', 'secondary');
  const error = guestEl('p', '', 'error');
  error.setAttribute('role', 'alert');
  yesButton.addEventListener('click', () => guestWithLock(yesButton, async () => {
    const r = await guestSend(`/api/wishes/${w.ref}/withdraw`, {});
    if (r.status === 200) { await guestDetail(w.ref); return; }
    error.textContent = r.data.error || 'Das hat nicht geklappt.';
  }));
  nein.addEventListener('click', () => slot.replaceChildren());
  slot.replaceChildren(guestEl('p', 'Diesen Wunsch zurückziehen?'), yesButton, nein, error);
  // on a small screen the question sits below the fold: scroll it into view (l12d3-13)
  slot.scrollIntoView?.({ block: 'center', behavior: 'smooth' });
}

/** Buttons below the wish: Edit (only while open) and Withdraw (while not closed); with neither, no card. @param {any} w @returns {HTMLElement|null} */
function guestActions(w) {
  const a = guestEl('div', '', 'card');
  const slot = guestEl('div');
  if (w.changeable) {
    const change = guestEl('button', 'Wunsch ändern', 'secondary');
    change.addEventListener('click', () => guestNewStart(w));
    a.append(change);
  }
  if (!w.changeable && !GUEST_FINISHED.includes(w.state) && !GUEST_DONE.includes(w.state)) {
    const when = w.can_write ? 'eine Nachricht' : 'morgen eine Nachricht';
    a.append(guestEl('p', `Ändern geht nur, solange die Werkstatt den Wunsch nicht angenommen hat. Soll noch etwas anders sein, schreib ihr ${when}.`, 'hint'));
  }
  if (!GUEST_FINISHED.includes(w.state) && !GUEST_DONE.includes(w.state)) {
    const back = guestEl('button', 'Wunsch zurückziehen', 'secondary');
    back.addEventListener('click', () => guestWithdrawQuestion(w, slot));
    a.append(back);
  }
  if (!a.childElementCount) return null; // nothing to offer (declined, finished, withdrawn): no empty card
  a.append(slot);
  return a;
}

/** Build the detail view of a wish. @param {any} w @returns {void} */
function guestDetailShow(w) {
  const back = guestEl('button', 'Zur Übersicht', 'secondary');
  back.addEventListener('click', () => guestStart());
  const state = guestEl('section', '', 'card');
  state.id = 'guest-state';
  state.append(guestStateArea(w));
  const history = guestEl('section', '', 'card');
  history.id = 'guest-history';
  history.append(guestEl('h2', 'Nachrichten'), guestHistory(w.messages), guestMessageForm(w));
  const details = guestEl('section', '', 'card');
  details.id = 'guest-details';
  details.append(guestEl('h2', 'Mein Wunsch'), guestDetails(w));
  const pickup = guestPickupCard(w);
  const actions = guestActions(w);
  guestApp.replaceChildren(back, guestEl('h1', w.title), state, ...(pickup ? [pickup] : []), details, history, ...(actions ? [actions] : []));
}

/** Refresh status and history in the background without touching the message field. @param {string} ref @returns {Promise<void>} */
async function guestDetailUpdate(ref) {
  const r = await guestSend(`/api/wishes/${ref}`, undefined, { background: true });
  if (r.status === 401) { await guestExpired(); return; }
  const state = document.getElementById('guest-state');
  const history = document.getElementById('guest-history');
  if (r.status !== 200 || !state || !history) return;
  state.replaceChildren(guestStateArea(r.data));
  guestPickupUpdate(r.data);
  document.getElementById('guest-details')?.replaceChildren(guestEl('h2', 'Mein Wunsch'), guestDetails(r.data)); // file status: being checked → checked
  history.querySelector('.history-box')?.replaceWith(guestHistory(r.data.messages));
  const hint = history.querySelector('.hint-write');
  if (hint) hint.textContent = guestWriteHint(r.data);
  if (r.data.unread > 0) await guestSend(`/api/wishes/${ref}/read`, {});
}

/** The form options also decide what a wish offers (photos for a message), so a freshly loaded page needs them too. @returns {Promise<void>} */
async function guestOptLoad() {
  const r = await guestSend('/api/wishes/options');
  if (r.status !== 200) return;
  guestOpt = r.data;
  guestWaiting = (guestImagesOn() && await guestImagesLoose()) || [];
}

/** Open the wish: load, show, mark as read; then refresh every 30 seconds. @param {string} ref @returns {Promise<void>} */
async function guestDetail(ref) {
  guestStops();
  await guestOptLoad();
  const r = await guestSend(`/api/wishes/${ref}`);
  if (r.status === 401) { await guestExpired(); return; }
  if (r.status !== 200) {
    guestApp.replaceChildren(guestEl('h1', 'Wunsch'), guestEl('p', r.data.error || 'Der Wunsch konnte nicht geladen werden.', 'error'));
    const back = guestEl('button', 'Zur Übersicht', 'secondary');
    back.addEventListener('click', () => guestStart());
    guestApp.append(back);
    return;
  }
  guestDetailShow(r.data);
  if (r.data.unread > 0) await guestSend(`/api/wishes/${ref}/read`, {});
  guestInterval(() => guestDetailUpdate(ref));
}
