'use strict';
/*
 * Layerholm – the guided tour: a few short steps on the real pages. It leads and marks (jump-page.js) and nothing else: it changes no data
 * and presses no button. After a fresh setup it is offered once, later it starts from the help page.
 * Provides: tourStart, tourOffer, tourAsk.
 * Depends on – all only at runtime: jump-page.js (jumpGo), settings-jump.js (jumpShow, jumpRelease, jumpUnmark, jumpTarget), feature-switches.js
 * (feat, routeOff, viewerOnly), basics.js (state, store, toast, isAdmin, $), companion.js (companionStandalone).
 */
// Prefix: tour – global names in this file are called tour… or TOUR_… (tools/global-names.mjs checks this)

/** Stored on the device that set the app up: true = the question is still to come, a day = „Später“ was tapped then, ask once more after it. */
const TOUR_OFFER = 'tourOffer';
/** Screens that only show: no question there. */
const TOUR_NO_ASK = new Set(['wall', 'tablet', 'companion']);
/** How often the bubble looks where the marked place is (pages load parts later and get scrolled). */
const TOUR_PLACE_MS = 150;
const TOUR_GAP_PX = 14, TOUR_EDGE_PX = 8;

/**
 * One step. mark = another element to mark than the one the address names; empty = sentence added while there is no roll.
 * @typedef {{ title: string, text: string, address: string, mark?: () => HTMLElement|null, empty?: string }} TourStep
 */
/** The running tour; null = none. @type {{ steps: TourStep[], at: number, page: string, from: string, box: HTMLElement, timer: any }|null} */
let tourRun = null;
/** The question is on screen (it stays until it is answered or the app is loaded again). */
let tourAsking = false;
/** The question on screen is the second one: it does not come back any more. */
let tourAskedTwice = false;

/** Page name of an address. @param {string} address e.g. „#printer?t=live“ @returns {string} */
const tourPage = (address) => (address || '#stock').slice(1).split('?')[0];

/** The stock: adding a roll, or for „Nur ansehen“ finding one. @returns {TourStep} */
function tourStockStep() {
  if (viewerOnly()) {
    return { title: 'Lager', address: '#stock?f=page', mark: () => $('#f-q'), text: 'Im Lager stehen alle Rollen mit Rest und Lagerort.',
      empty: 'Noch ist das Lager leer.' };
  }
  const sample = isAdmin() ? ' Zum Ausprobieren lädst du Beispieldaten: Einstellungen › Datensicherung & Export › Beispieldaten.' : '';
  return { title: 'Lager und neue Rolle', address: '#stock?f=add-single', text: 'Im Lager stehen deine Rollen. Mit „+\u00a0Einzelne Rolle“ legst du eine neue an.',
    empty: `Noch ist dein Lager leer.${sample}` };
}

/** The first way to a price this account has: calculator, costing, projects. @returns {TourStep|null} */
function tourPriceStep() {
  const page = ['calculator', 'calculation', 'projects'].find((name) => !routeOff(name));
  if (!page) return null;
  if (page === 'projects') return { title: 'Projekte', address: '#projects?f=page', text: 'In Projekten sammelst du Drucke und siehst, was sie zusammen kosten.' };
  const projects = routeOff('projects') ? '' : ' Für ein ganzes Vorhaben legst du ein Projekt an.';
  /** The calculator starts with a file, the costing with a project. @returns {HTMLElement|null} */
  const mark = () => $('#pf-upload') || $('#calc-add');
  return { title: 'Preis ausrechnen', address: `#${page}?f=page`, mark, text: `Hier rechnest du aus, was ein Druck kostet.${projects}` };
}

/** Help, and the bug button where it is in the header. @returns {TourStep} */
function tourHelpStep() {
  const search = 'Auf der Seite Hilfe suchst du in häufigen Fragen und in der Anleitung. Dort startest du auch diese Tour neu.';
  const step = { title: 'Hilfe', address: '#help?f=help-q', text: search };
  if (!feat('report_issue') || viewerOnly()) return step;
  return { ...step, title: 'Hilfe und Käfer-Knopf', mark: () => $('#bug-btn'), text: `${search} Mit dem Käfer-Knopf oben meldest du einen Fehler.` };
}

/** The last step stands in the stock, where the work goes on; „Fertig“ leads back. Admins learn where the features are. @returns {TourStep} */
function tourEndStep() {
  const functions = isAdmin() ? ' Unter Einstellungen › Funktionen schaltest du ein, was du brauchst. Den Rest blendest du aus.' : '';
  const address = viewerOnly() ? '#stock?f=page' : '#stock?f=add-single';
  return { title: 'Jetzt bist du dran', address, text: `Mit „Fertig“ bist du wieder dort, wo du die Tour gestartet hast.${functions}` };
}

/** The steps for this account and the features that are on. @returns {TourStep[]} */
function tourSteps() {
  const steps = [
    tourStockStep(),
    { title: 'Drucker', address: '#printer?t=live&f=page', text: 'Hier siehst du, was deine Drucker tun und welche Rollen in den Fächern liegen.' },
    viewerOnly() ? null : { title: 'Druck erfassen', address: '#printer?t=record&f=page', mark: () => $('#pf-manual'),
      text: 'Nach einem Druck trägst du hier ein, was er verbraucht hat. Die App zieht das von der Rolle ab.' },
    tourPriceStep(),
    { title: 'Mehr und Suche', address: '#more?f=more-q', text: 'Unter „Mehr“ findest du alle Seiten. Oben suchst du nach Funktionen, Fragen und Anleitungen.' },
    tourHelpStep(),
    tourEndStep(),
  ];
  return /** @type {TourStep[]} */ (steps.filter((step) => step && !routeOff(tourPage(step.address))));
}

/** The bubble, empty. @returns {HTMLElement} */
function tourBox() {
  const box = document.createElement('div');
  box.className = 'card card-pad tour-bubble';
  Object.entries({ role: 'dialog', 'aria-modal': 'false', 'aria-labelledby': 'tour-title', 'aria-describedby': 'tour-count tour-text' })
    .forEach(([name, value]) => box.setAttribute(name, value));
  box.addEventListener('click', tourClick);
  document.body.appendChild(box);
  return box;
}

/** The address on screen, without the parts that mark a place or ask a question once. @returns {string} */
function tourAddressNow() {
  const [page, query] = (location.hash || '#stock').split('?'), params = new URLSearchParams(query || '');
  ['f', 'ask'].forEach((key) => params.delete(key));
  return params.size ? `${page}?${params}` : page;
}

/** Start at the first step. @returns {void} */
function tourStart() {
  tourEnd();
  tourAsking = false;
  store.del(TOUR_OFFER);
  tourAsk();
  const from = tourAddressNow(); // before the first step leaves the page
  document.documentElement.dataset.touring = '1'; // the mark stays as long as the step (settings-jump.js)
  tourRun = { steps: tourSteps(), at: 0, page: '', from, box: tourBox(), timer: setInterval(tourPlace, TOUR_PLACE_MS) };
  void tourShow(0);
}

/** Fill the bubble with the step; „Weiter“ gets the keyboard. @returns {void} */
function tourDraw() {
  const { steps, at, box } = tourRun, step = steps[at];
  box.innerHTML = `<div class="small muted" id="tour-count">Schritt ${at + 1} von ${steps.length}</div><b id="tour-title">${step.title}</b>
    <div id="tour-text"><p>${step.text}</p><p class="small muted" id="tour-empty" hidden></p></div>
    <div class="btn-row"><button type="button" class="btn sm" data-tour="end">Beenden</button>
    <button type="button" class="btn sm" data-tour="back"${at ? '' : ' disabled'}>Zurück</button>
    <button type="button" class="btn sm primary" data-tour="next">${at === steps.length - 1 ? 'Fertig' : 'Weiter'}</button></div>`;
  tourFocus();
}

/** Keyboard and screen reader to the bubble. @returns {void} */
function tourFocus() { /** @type {HTMLElement} */ (tourRun.box.querySelector('[data-tour="next"]')).focus({ preventScroll: true }); }

/**
 * Show a step: the words at once, then the page and the mark.
 * @param {number} at index of the step
 * @returns {Promise<void>}
 */
async function tourShow(at) {
  const run = tourRun, step = run.steps[at];
  run.at = at;
  run.page = tourPage(step.address);
  delete run.box.dataset.arrived;
  tourDraw();
  await jumpGo(step.address);
  if (run !== tourRun || run.at !== at) return; // ended or gone on meanwhile
  const own = step.mark?.();
  if (own) jumpShow(own);
  const empty = /** @type {HTMLElement} */ (run.box.querySelector('#tour-empty'));
  empty.textContent = step.empty || '';
  empty.hidden = !step.empty || Boolean(state.spools?.length);
  tourPlace();
  tourFocus();
  run.box.dataset.arrived = String(at + 1); // the page is there and marked
}

/** The three buttons of the bubble. @param {MouseEvent} e @returns {void} */
function tourClick(e) {
  const act = /** @type {HTMLElement} */ (e.target).closest('[data-tour]')?.getAttribute('data-tour');
  if (act === 'end') tourStop(true);
  else if (act === 'back') void tourShow(tourRun.at - 1);
  else if (act === 'next' && tourRun.at < tourRun.steps.length - 1) void tourShow(tourRun.at + 1);
  else if (act === 'next') tourLeave();
}

/** Take bubble and mark away. @returns {void} */
function tourEnd() {
  if (!tourRun) return;
  clearInterval(tourRun.timer);
  tourRun.box.remove();
  tourRun = null;
  delete document.documentElement.dataset.touring;
  jumpRelease();
  jumpUnmark();
  globalThis.dispatchEvent?.(new Event('screenfree')); // a question of a printer may have waited (ams.js)
}

/** End the tour and go back to where it started. @returns {void} */
function tourLeave() {
  const { from } = tourRun;
  tourEnd();
  if (location.hash !== from) location.hash = from;
}

/** Ended before the last step: say where it is. @param {boolean} back false = the person has chosen another page @returns {void} */
function tourStop(back) {
  if (back) tourLeave(); else tourEnd();
  toast('Tour beendet. Du findest sie unter Hilfe.');
}

/** Where the bubble may stand: above a bar at the bottom, right of a bar at the side. @returns {{ left: number, floor: number }} */
function tourRoom() {
  const bar = $('.tabbar').getBoundingClientRect();
  if (bar.top > innerHeight / 2) return { left: 0, floor: bar.top };
  return { left: bar.right < innerWidth / 2 ? bar.right : 0, floor: innerHeight };
}

/** Put the bubble below the marked place, else above it, else at the edge with more room; always inside the window. @returns {void} */
function tourPlace() {
  const mark = document.querySelector('.jump-target');
  if (!tourRun || !mark) return;
  const at = mark.getBoundingClientRect(), box = tourRun.box, room = tourRoom();
  const below = room.floor - at.bottom - TOUR_GAP_PX, above = at.top - TOUR_GAP_PX, height = box.offsetHeight, width = box.offsetWidth;
  let top = below >= above ? room.floor - height : 0;
  if (above >= height) top = at.top - TOUR_GAP_PX - height;
  if (below >= height) top = at.bottom + TOUR_GAP_PX;
  const left = Math.max(room.left + TOUR_EDGE_PX, Math.min(at.left + at.width / 2 - width / 2, innerWidth - width - TOUR_EDGE_PX));
  box.style.top = `${Math.max(TOUR_EDGE_PX, Math.min(top, room.floor - height - TOUR_EDGE_PX))}px`;
  box.style.bottom = 'auto';
  box.style.left = `${left}px`;
}

/** The setup is over: ask once, but only on a device that set the app up just now. @returns {void} */
function tourOffer() {
  if (store.get('freshSetup', false)) store.set(TOUR_OFFER, true);
}

/** Is the question to come now? After „Später“ not on the same day. @returns {boolean} */
function tourDue() {
  const offer = store.get(TOUR_OFFER, false);
  return offer === true || (typeof offer === 'string' && offer < today());
}

/** Show, keep or hide the question; called after every page. It never comes while the setup wizard runs. @returns {void} */
function tourAsk() {
  const box = $('#tour-ask');
  if (!box) return;
  const quiet = TOUR_NO_ASK.has(tourPage(location.hash)) || companionStandalone();
  const due = !tourAsking && !quiet && isAdmin() && tourDue() && sessionStorage.getItem('setupWizard') !== '1';
  if (due) tourAskDraw(box);
  box.hidden = !tourAsking || quiet;
}

/** Put the question into its box; from now on it counts as asked. @param {HTMLElement} box @returns {void} */
function tourAskDraw(box) {
  tourAsking = true;
  tourAskedTwice = store.get(TOUR_OFFER, false) !== true;
  store.del(TOUR_OFFER);
  box.innerHTML = `<div class="card card-pad" role="status"><b>Soll ich dir die App kurz zeigen?</b><div class="btn-row" data-css="margin-top:8px">
    <button type="button" class="btn primary sm" data-ask="yes">Ja</button><button type="button" class="btn sm" data-ask="later">Später</button>
    <button type="button" class="btn sm" data-ask="no">Nein</button></div></div>`;
  $$('[data-ask]', box).forEach((b) => b.addEventListener('click', () => tourAnswer(b.dataset.ask)));
}

/** Yes and no: the question does not come back. Later: once more, on another day. @param {string} answer @returns {void} */
function tourAnswer(answer) {
  tourAsking = false;
  tourAsk();
  if (answer === 'yes') tourStart();
  if (answer !== 'later') return;
  if (!tourAskedTwice) store.set(TOUR_OFFER, today());
  toast('Du startest die Tour später unter Hilfe.');
}

/** Esc ends the tour; an open window takes Esc for itself. @param {KeyboardEvent} e @returns {void} */
function tourKey(e) {
  if (tourRun && e.key === 'Escape' && !$('dialog[open]')) tourStop(true);
}
/** Somebody went to another page on their own: the tour is over, nothing hangs in the air. @returns {void} */
function tourWentAway() {
  if (tourRun && tourPage(location.hash) !== tourRun.page) tourStop(false);
}
document.addEventListener('keydown', tourKey);
window.addEventListener('hashchange', tourWentAway);
