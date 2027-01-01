'use strict';
/* Layerholm – the window „Update verfügbar“ (admins only, never on the wall display or the workshop tablet). The server says
   whether it is due for this account (lib/core/update-prompt.js); an open page asks again every quarter of an hour, so it shows
   up without reloading. It never covers another window and never comes while somebody is typing. */
// Prefix: upd – global names in this file are named upd… or UPD_… (checked by tools/global-names.mjs)

const UPD_POLL_MS = 15 * 60000;
/** After the start the other start windows come first („Hinweise“, „Was ist neu?“) */
const UPD_START_DELAY_MS = 4000;
/** So long after the last key nobody counts as typing */
const UPD_QUIET_MS = 60000;
const UPD_RETRY_MS = 20000;
/** Pause after another window has been closed (the next step of an assistant opens right away) */
const UPD_AFTER_CLOSE_MS = 1500;
/** Input types that nobody types into */
const UPD_NO_TYPING = new Set(['button', 'submit', 'reset', 'checkbox', 'radio', 'range', 'file', 'color']);

/**
 * The window data from the server.
 * @typedef {object} UpdData
 * @property {boolean} available
 * @property {boolean} show
 * @property {string} [tag]
 * @property {string} [current]
 * @property {string} [date] YYYY-MM-DD
 * @property {string[]} [notes]
 * @property {string} [url]
 * @property {boolean} [printing]
 * @property {{ kind: string, mode: string, command: string, checksum: boolean, setup_url: string, host: string, helper?: string,
 *   helper_command?: string }} [install]
 * @property {UpdRun|null} [run] last run of the update helper
 * @property {boolean} [run_show] this account has not seen its result yet, or it is still running
 */
/**
 * One run of the update helper.
 * @typedef {object} UpdRun
 * @property {'waiting'|'running'|'ok'|'failed'} state
 * @property {string} step
 * @property {string} code
 * @property {string} reason German words for the code
 * @property {string} tag
 * @property {string} from
 * @property {string} to
 * @property {boolean} rolled_back
 * @property {string} [system] linux | windows
 */

let updStarted = false, updWaiting = false, updTyped = 0;
/** Release of a run whose window has been closed while it was still going */
let updHidden = '';
const UPD_RUN_MS = 2000;
/** Number of the third command field in the window (the offer of the helper) */
const UPD_OFFER_NR = 3;
/** What the helper is doing, per step of its status */
const UPD_STEP_WORDS = {
  check: 'Prüft das neue Release …', download: 'Lädt die neue Version …', verify: 'Prüft die Echtheit der Datei …', unpack: 'Entpackt die Dateien …',
  install: 'Installiert und startet neu. Das dauert ein paar Minuten …',
};

/** A newer release exists: the quiet mark stays until the update is in */
let updAvailable = false;
/** Where the mark leads: Status & Updates, at the search for new versions */
const UPD_PLACE = '#status?t=updates&f=st-updates';
/**
 * Draw the mark „Update da“: in the menu on the left (PC), on the tab „Mehr“ and above the tiles of „Mehr“ (phone, tablet).
 * Only for admins and only while the search for updates is on. Called again whenever the menu or „Mehr“ is built anew.
 * @returns {void}
 */
function updMarkDraw() {
  const on = updAvailable && isAdmin() && feat('update_check');
  /** Put the mark in place or take it away. @param {string} mark its class @param {Element|null} next place @param {InsertPosition} where @param {string} html */
  const put = (mark, next, where, html) => {
    const old = document.querySelector(`.${mark}`);
    if (!on) old?.remove();
    else if (!old) next?.insertAdjacentHTML(where, html);
  };
  put('side-update', document.querySelector('.tabbar .side-brand'), 'afterend',
    `<a class="side-update" href="${UPD_PLACE}">${iconHtml('download')}<span>Update da</span></a>`);
  put('update-mark', document.querySelector('.tabbar a[data-tab="more"]'), 'beforeend', '<i class="update-mark">Update da</i>');
  put('update-line', document.querySelector('#more-menu'), 'afterbegin',
    `<a class="update-line card card-pad" href="${UPD_PLACE}">${iconHtml('download')}<span><b>Update da</b> · Status &amp; Updates</span></a>`);
}
/** @param {boolean} available the server knows a newer release */
function updMark(available) {
  updAvailable = available;
  updMarkDraw();
}
/** Ask the own server only for the mark (the window has its own rules for when it may show). @returns {Promise<void>} */
async function updMarkRefresh() {
  if (!isAdmin() || !feat('update_check')) return updMark(false);
  try { updMark((await api('GET', 'update')).available); } catch { /* offline: the next round asks again */ }
}

/** May this screen show the window at all? @returns {boolean} */
function updScreenAllows() {
  const root = document.documentElement.dataset;
  return !document.hidden && isAdmin() && !root.wall && !root.tablet && !/^#(wall|tablet)\b/.test(location.hash);
}
/** Is somebody typing or filling in something? @returns {boolean} */
function updTyping() {
  const el = /** @type {HTMLInputElement|null} */ (document.activeElement);
  const field = !!el && (el.isContentEditable || el.tagName === 'TEXTAREA' || el.tagName === 'SELECT'
    || (el.tagName === 'INPUT' && !UPD_NO_TYPING.has(el.type)));
  return field || Date.now() - updTyped < UPD_QUIET_MS;
}
/** Look again after a pause. @param {number} ms @returns {void} */
function updRetry(ms) {
  updWaiting = true;
  setTimeout(() => { updWaiting = false; updTick(); }, ms);
}
/** Waits until nothing is in the way. @returns {boolean} true = something is, a new look is planned */
function updBlocked() {
  if (document.querySelector('dialog[open]')) {
    if (!formModal.open) { updRetry(UPD_RETRY_MS); return true; }
    updWaiting = true;
    formAfterClose(() => updRetry(UPD_AFTER_CLOSE_MS));
    return true;
  }
  if (!updTyping()) return false;
  updRetry(UPD_RETRY_MS);
  return true;
}
/** Ask the server and show the window if it is due and nothing is in the way. @returns {Promise<void>} */
async function updTick() {
  if (updWaiting || !updScreenAllows() || updBlocked()) return;
  let data;
  try { data = /** @type {UpdData} */ (await api('GET', 'update')); } catch { return; /* offline: the next round asks again */ }
  updMark(data.available);
  if (updWaiting || !updScreenAllows() || updBlocked()) return;
  if (data.run_show && data.run && data.run.tag !== updHidden) updProgress(data.run, data);
  else if (data.show) updShow(data);
}
/** Start watching (once, after the other start windows). @returns {void} */
function updStart() {
  if (updStarted || !isAdmin()) return;
  updStarted = true;
  /** Remember the last typing. */
  const typed = () => { updTyped = Date.now(); };
  document.addEventListener('input', typed, true);
  document.addEventListener('keydown', typed, true);
  document.addEventListener('visibilitychange', updTick);
  window.addEventListener('hashchange', updTick);
  setInterval(updTick, UPD_POLL_MS);
  setTimeout(updTick, UPD_START_DELAY_MS);
}
/** Open the window on request (More › Status). @returns {Promise<void>} */
async function updOpen() {
  const data = /** @type {UpdData} */ (await api('GET', 'update'));
  updHidden = '';
  if (data.run && data.run_show) updProgress(data.run, data);
  else if (data.available) updShow(data);
  else toast('Du hast die neueste Version.');
}

/** One list item of the release notes: escaped, only **bold** becomes markup. @param {string} item @returns {string} */
const updItemHtml = (item) => `<li data-css="margin:3px 0">${esc(item).replace(/\*\*([^*]+)\*\*/g, '<b>$1</b>')}</li>`;
/** Only addresses on github.com become links. @param {string|undefined} url @returns {string} */
const updLink = (url) => (url && /^https:\/\/github\.com\//.test(url) ? url : '');
/** Warning while a print runs. @param {UpdData} data @returns {string} HTML */
const updPrintingHtml = (data) => (data.printing
  ? '<div class="notice warn" id="upd-printing">Gerade läuft ein Druck. Warte mit dem Update, bis er fertig ist.</div>' : '');

/** Content of „Update verfügbar“. @param {UpdData} data @returns {string} HTML */
function updBodyHtml(data) {
  const notes = data.notes || [], url = updLink(data.url);
  const news = notes.length ? `<div class="section-title"><span>Das ist neu</span></div>
    <ul id="upd-notes" data-css="margin:4px 0 8px;padding-left:20px">${notes.map(updItemHtml).join('')}</ul>` : '';
  return `${updPrintingHtml(data)}<p data-css="margin-top:0">Neu ist <b id="upd-tag">${esc(data.tag || '')}</b>${
    data.date ? ` vom ${esc(fmtDate(data.date))}` : ''}.<br>Du hast ${esc(data.current || '?')}.</p>${news}
    ${url ? `<p class="small"><a id="upd-all" href="${esc(url)}" target="_blank" rel="noopener noreferrer">Alle Änderungen ansehen</a></p>` : ''}
    <button type="button" class="btn sm" id="upd-skip">Diese Version überspringen</button>`;
}

/**
 * The window „Update verfügbar“. Closing it in any way without another choice counts as „Später“.
 * @param {UpdData} data
 * @returns {void}
 */
function updShow(data) {
  let answered = false;
  /** Store „Später“ for this account. */
  const later = () => api('POST', 'update/later').catch(fail);
  const submitLabel = data.install?.mode === 'helper' ? 'Jetzt installieren' : 'So installierst du';
  formOpenModal({ title: 'Update verfügbar', body: updBodyHtml(data), submitLabel, cancelLabel: 'Später',
    /** The window closes, the way to install opens; „Jetzt installieren“ only where the app can do it itself (mode helper). */
    onSubmit() { answered = true; setTimeout(() => updInstallNow(data), 0); } });
  $('#upd-skip').addEventListener('click', lockedClick(async () => {
    answered = true;
    const close = formOwnWindow();
    try {
      await api('POST', 'update/skip', { tag: data.tag });
      close();
      toast('Diese Version meldet sich nicht mehr.');
    } catch (e) { fail(e); }
  }));
  formAfterClose(() => { if (!answered) later(); });
}

/** A command with a button that copies it. @param {string} command @param {number} nr @returns {string} HTML */
const updCommandHtml = (command, nr) => `<pre class="upd-cmd" id="upd-cmd-${nr}">${esc(command)}</pre>
  <button type="button" class="btn sm" data-upd-copy="${nr}">Befehl kopieren</button>`;
/** Link to the release page as a sentence. @param {UpdData} data @param {string} words @returns {string} HTML */
const updPageHtml = (data, words) => (updLink(data.url)
  ? `<a href="${esc(updLink(data.url))}" target="_blank" rel="noopener noreferrer" id="upd-page">${words}</a>` : words);

/** Where the app itself makes a backup */
const UPD_BACKUP_PLACE = '<i>Einstellungen › Datensicherung &amp; Export › Umziehen</i>';
/** First step of the ways without a container. */
const UPD_BACKUP_FIRST = `<p>Sichere zuerst: unter ${UPD_BACKUP_PLACE}.</p>`;
/** Steps for Linux, Proxmox and Raspberry Pi (install.sh). @param {UpdData} data @returns {string} HTML */
function updLinuxHtml(data) {
  const { command, checksum, host } = data.install;
  if (!command) return `<p>Lade <code>layerholm.tar.gz</code> von der ${updPageHtml(data, 'Projektseite')}, entpacke es und starte <code>bash layerholm/install.sh</code>.</p>`;
  const sudo = host === 'lxc' ? '' : 'sudo ';
  return `<p>Sichere zuerst: in Proxmox den Container (<i>Backup › Jetzt sichern</i>), sonst unter ${UPD_BACKUP_PLACE}.</p>
    <p>${host === 'lxc' ? 'Öffne in Proxmox die <i>Konsole</i> des Containers' : 'Melde dich auf dem Rechner an, auf dem Layerholm läuft,'} und füge diesen Befehl ein:</p>
    ${updCommandHtml(command, 1)}
    <p class="small muted">${checksum ? 'Der Befehl prüft die Datei vor dem Einspielen. ' : ''}${sudo ? 'Bist du schon als root angemeldet, lass <code>sudo</code> weg.' : ''}</p>
    <p class="small"><b>Zurück zur vorigen Version:</b> <code>cd ~/layerholm-${esc(data.tag)} &amp;&amp; ${sudo}bash layerholm/install.sh --rollback</code>.
      Der Befehl erklärt zuerst, was passiert, und ändert noch nichts.</p>`;
}
/** Steps for Docker. @returns {string} HTML */
const updDockerHtml = () => `<p>Sichere zuerst den Datenordner und merk dir die laufende Version. Wechsle dann in den Ordner mit der <code>docker-compose.yml</code>:</p>
  ${updCommandHtml('docker tag ghcr.io/layerholm/layerholm:latest layerholm:vorige', 1)}
  <p>Dann das Update:</p>${updCommandHtml('docker compose pull && docker compose up -d', 2)}
  <p class="small">Baust du selbst? Entpacke das neue Paket über den alten Ordner (den Datenordner lässt du) und nimm <code>docker compose up -d --build</code>.</p>
  <p class="small">Den Rückweg findest du in <code>INSTALLATION.md</code> unter „Zurück zur vorigen Fassung“.</p>`;
/** Steps for the Home Assistant add-on. @param {UpdData} data @returns {string} HTML */
const updHaHtml = (data) => `<p>Lass Home Assistant zuerst eine Sicherung anlegen. Dann:</p>
  <ol data-css="padding-left:20px"><li>Öffne <i>Einstellungen › Apps</i> (früher <i>Add-ons</i>) und dort den Store.</li>
  <li>Wähle im Menü <i>⋮</i> den Punkt <i>Nach Updates suchen</i>.</li><li>Öffne <i>Layerholm</i> und tippe auf <i>Aktualisieren</i>.</li></ol>
  <p class="small">Hast du Layerholm aus dem Paket installiert? Dann kopiere vorher den neuen Ordner <code>layerholm</code> nach <code>addons</code>.
  Mehr dazu auf der ${updPageHtml(data, 'Projektseite')}.</p>`;
/** Steps for Windows with the setup. @param {UpdData} data @returns {string} HTML */
function updWindowsHtml(data) {
  const setup = updLink(data.install.setup_url);
  return `${UPD_BACKUP_FIRST}<p>Lade das neue <code>Layerholm-Setup.exe</code> und starte es. Es hält Layerholm an, ersetzt das Programm und startet es wieder.
    Deine Daten bleiben.</p>
    <p>${setup ? `<a class="btn primary" id="upd-setup" href="${esc(setup)}" rel="noopener noreferrer">Setup herunterladen</a>`
      : updPageHtml(data, 'Zum Setup auf der Projektseite')}</p>
    <p class="small"><b>Zurück zur vorigen Version:</b> Startmenü, <i>Layerholm Vorige Fassung wiederherstellen</i>.</p>`;
}
/** Steps for Windows without the setup (start-windows.cmd). @param {UpdData} data @returns {string} HTML */
const updWindowsFolderHtml = (data) => `${UPD_BACKUP_FIRST}<p>Lade das neue Paket von der ${updPageHtml(data, 'Projektseite')}. Schließe das Fenster von Layerholm, kopiere den
  neuen Ordner <code>layerholm</code> über den alten und starte wieder <code>start-windows.cmd</code>. Deine Daten bleiben.</p>`;
/** Steps for Linux without install.sh. @param {UpdData} data @returns {string} HTML */
const updManualHtml = (data) => `${UPD_BACKUP_FIRST}<p>Du hast Layerholm von Hand gestartet. Lade die neue Version von der ${updPageHtml(data, 'Projektseite')} und ersetze den
  Programmordner. Den Datenordner lässt du, wie er ist.</p>`;
/** Steps per kind of installation */
const UPD_STEPS = {
  linux: updLinuxHtml, docker: updDockerHtml, ha: updHaHtml, windows: updWindowsHtml,
  'windows-folder': updWindowsFolderHtml, 'linux-manual': updManualHtml,
};

/** Window with the way to install, chosen by the kind of installation. @param {UpdData} data @returns {void} */
function updInstallManual(data) {
  const steps = (UPD_STEPS[data.install.kind] || UPD_STEPS['linux-manual'])(data);
  /** Nothing to store: the window just closes. */
  const done = () => {};
  formOpenModal({ title: `${data.tag} installieren`, body: updPrintingHtml(data) + steps + updOfferHtml(data), submitLabel: 'Fertig', cancelLabel: '',
    onSubmit: done });
  updCopyWire();
}
/** The buttons „Befehl kopieren“ of the window. @returns {void} */
const updCopyWire = () => $$('#modal [data-upd-copy]').forEach((b) => b.addEventListener('click', () => updCopy($(`#upd-cmd-${b.dataset.updCopy}`).textContent)));
/** How to get „Jetzt installieren“ to do it itself (only where the helper can exist). @param {UpdData} data @returns {string} HTML */
function updOfferHtml(data) {
  const { helper, helper_command: command, host } = data.install;
  if (helper === 'off') {
    return '<p class="small" id="upd-offer">Der Update-Helfer ist schon eingerichtet. Schalte unter <i>Einstellungen › Funktionen</i> '
      + '<i>Updates auf Klick einspielen</i> ein, dann geht es künftig mit einem Klick.</p>';
  }
  if (helper === 'no_helper' && data.install.kind === 'windows') {
    return '<p class="small" id="upd-offer"><b>Künftig mit einem Klick?</b> Kreuze im Setup <i>Update-Helfer einrichten</i> an. '
      + 'Das schaltet <i>Updates auf Klick einspielen</i> in der App gleich mit ein.</p>';
  }
  if (!command) return '';
  return `<div class="section-title"><span>Künftig mit einem Klick?</span></div>
    <p class="small" id="upd-offer">Nimm statt des Befehls oben diesen. Er spielt das Update ein und richtet den Update-Helfer ein. Danach schaltest du unter
    <i>Einstellungen › Funktionen</i> <i>Updates auf Klick einspielen</i> ein.${host === 'lxc' ? '' : ' Bist du schon als root angemeldet, lass <code>sudo</code> weg.'}</p>
    ${updCommandHtml(command, UPD_OFFER_NR)}`;
}

/** Where this way has been checked. */
const UPD_CHECKED_LINUX = 'Geprüft haben wir das in einem Proxmox-Container, noch nicht auf einem Raspberry Pi. Sichere deshalb vorher den Rechner, in Proxmox den Container.';
const UPD_CHECKED_WINDOWS = 'Geprüft haben wir das bisher nur in einer virtuellen Maschine mit Windows. Sichere deshalb vorher deinen Rechner.';
/** „Jetzt installieren“ with the helper: one clear question before anything happens. @param {UpdData} data @returns {void} */
function updInstallHelper(data) {
  formOpenModal({ title: `${data.tag} jetzt installieren?`, submitLabel: 'Update starten', cancelLabel: 'Abbrechen',
    body: `${updPrintingHtml(data)}<p data-css="margin-top:0">Du hast ${esc(data.current || '?')}, neu ist <b>${esc(data.tag || '')}</b>. So läuft es:</p>
      <ol data-css="padding-left:20px"><li>Layerholm sichert die Datenbank.</li><li>Der Update-Helfer lädt die neue Version und prüft, ob sie vom Entwickler stammt.</li>
      <li>Er spielt sie ein. Die App ist dabei ein paar Minuten weg. Schalte den Rechner nicht aus.</li></ol>
      <p class="small">Startet die neue Version nicht, läuft danach wieder die alte. ${data.install.kind === 'windows' ? UPD_CHECKED_WINDOWS : UPD_CHECKED_LINUX}</p>
      <p class="small"><button type="button" class="btn sm" id="upd-manual">Lieber von Hand</button></p>`,
    /** Ask the server to start; a refusal keeps the window open. @returns {Promise<boolean>} */
    async onSubmit() {
      let answer;
      try { answer = /** @type {{ run: UpdRun }} */ (await api('POST', 'update/install', { tag: data.tag })); } catch (e) { fail(e); return false; }
      setTimeout(() => updProgress(answer.run, data), 0);
      return true;
    } });
  $('#upd-manual').addEventListener('click', () => { formModal.close(); setTimeout(() => updInstallManual(data), 0); });
}

/** What the progress window says about a run. @param {UpdRun} run @param {UpdData} data @returns {string} HTML */
function updRunHtml(run, data) {
  if (run.state === 'ok') {
    return `<p id="upd-done"><b>Fertig.</b> Du hast jetzt ${esc(run.to || run.tag)}.</p>
      <button type="button" class="btn primary" id="upd-reload">Seite neu laden</button>`;
  }
  if (run.state === 'failed') return updFailedHtml(run, data);
  const words = run.state === 'waiting' ? 'Der Update-Helfer startet …' : UPD_STEP_WORDS[run.step] || UPD_STEP_WORDS.check;
  return `<p id="upd-step"><b>${esc(words)}</b></p><p class="small muted">Lass diese Seite offen oder komm später wieder. Das Update läuft auch ohne sie weiter.</p>`;
}
/** A failed run: the reason, what happened to the app, and the way by hand. @param {UpdRun} run @param {UpdData} data @returns {string} HTML */
function updFailedHtml(run, data) {
  const left = run.rolled_back ? 'Die alte Version läuft weiter.'
    : run.code === 'install' || run.code === 'interrupted' ? 'Sieh nach, ob alles noch läuft.' : 'Es wurde nichts geändert.';
  return `<div class="notice warn" id="upd-failed"><b>Das Update hat nicht geklappt.</b> ${esc(run.reason)} ${left}</div>
    ${run.system === 'windows' ? updByHandWindowsHtml(data) : updByHandLinuxHtml(data)}`;
}
/** After a failed run on Linux: the way by hand and where the log is. @param {UpdData} data @returns {string} HTML */
function updByHandLinuxHtml(data) {
  const command = data.install?.command;
  return `${command ? `<p>So geht es von Hand. Sichere vorher und gib den Befehl auf dem Rechner ein, auf dem Layerholm läuft:</p>${updCommandHtml(command, 1)}`
    : '<p>So geht es von Hand: Lade das Paket von der Projektseite und starte <code>bash layerholm/install.sh</code>.</p>'}
    <p class="small muted">Mehr steht auf dem Rechner in <code>/var/log/layerholm-update.log</code>.</p>`;
}
/** After a failed run on Windows. @param {UpdData} data @returns {string} HTML */
const updByHandWindowsHtml = (data) => `<p>So geht es von Hand: Lade ${updPageHtml(data, 'das neue Setup von der Projektseite')} und starte es. Deine Daten bleiben.</p>
  <p class="small muted">Mehr steht auf dem Rechner im Programmordner von Layerholm unter <code>update-state\\update.log</code>.</p>`;
/** Has the run come to an end? @param {UpdRun} run @returns {boolean} */
const updRunEnded = (run) => run.state === 'ok' || run.state === 'failed';

/** One height for every state, longer texts scroll inside: the buttons of the window stay where they are while the server reports */
const UPD_RUN_BOX = '<div id="upd-run" aria-live="polite" data-css="height:min(17rem,55vh);overflow-y:auto"></div>';
/**
 * The window that follows a run. It asks the server again and again and keeps going while the app restarts.
 * @param {UpdRun} run
 * @param {UpdData} data
 * @returns {void}
 */
function updProgress(run, data) {
  const view = { open: true, latest: run, shown: '' };
  /** Nothing to store: the window just closes. */
  const done = () => {};
  formOpenModal({ title: 'Update', body: UPD_RUN_BOX, submitLabel: 'Schließen', cancelLabel: '', onSubmit: done });
  const box = $('#upd-run');
  formAfterClose(() => { view.open = false; if (!updRunEnded(view.latest)) updHidden = view.latest.tag; });
  updRunDraw(box, view, updRunHtml(view.latest, data));
  updRunNext(box, view, data);
}
/**
 * Draw the state, only when it changes (screen readers, the copy button).
 * @param {HTMLElement} box
 * @param {{ shown: string }} view
 * @param {string} html
 * @returns {void}
 */
function updRunDraw(box, view, html) {
  if (html === view.shown) return;
  view.shown = html;
  box.innerHTML = html;
  updCopyWire();
  $('#upd-reload')?.addEventListener('click', () => location.reload());
}
/**
 * After the end: remember that it has been seen; before: ask again soon.
 * @param {HTMLElement} box
 * @param {{ open: boolean, latest: UpdRun, shown: string }} view
 * @param {UpdData} data
 * @returns {void}
 */
function updRunNext(box, view, data) {
  if (updRunEnded(view.latest)) api('POST', 'update/seen').catch(fail);
  else setTimeout(() => updRunAsk(box, view, data), UPD_RUN_MS);
}
/**
 * Ask once more; while the app restarts the request fails, then the window says so.
 * @param {HTMLElement} box
 * @param {{ open: boolean, latest: UpdRun, shown: string }} view
 * @param {UpdData} data
 * @returns {Promise<void>}
 */
async function updRunAsk(box, view, data) {
  if (!view.open) return;
  try {
    const answer = /** @type {{ run: UpdRun|null }} */ (await api('GET', 'update/install'));
    if (answer.run) view.latest = answer.run;
  } catch {
    updRunDraw(box, view, '<p id="upd-step"><b>Layerholm startet gerade neu …</b></p><p class="small muted">Die Seite wartet, bis die App wieder da ist.</p>');
    setTimeout(() => updRunAsk(box, view, data), UPD_RUN_MS);
    return;
  }
  if (!view.open) return;
  updRunDraw(box, view, updRunHtml(view.latest, data));
  updRunNext(box, view, data);
}
/** Ways to install by the mode the server names; `helper` installs on a click (lib/core/update-helper.js). */
const UPD_INSTALL_MODES = { manual: updInstallManual, helper: updInstallHelper };
/** Open the way to install that the data names. @param {UpdData} data @returns {void} */
function updInstall(data) { (UPD_INSTALL_MODES[data.install.mode] || updInstallManual)(data); }
/** „Jetzt installieren“: counts as „Später“ and asks the server for the way as it is now. @param {UpdData} data @returns {Promise<void>} */
async function updInstallNow(data) {
  let fresh = data;
  try {
    const answer = /** @type {UpdData} */ (await api('POST', 'update/later'));
    if (answer.available) fresh = answer;
  } catch (e) { fail(e); }
  updInstall(fresh);
}
/** Put a command on the clipboard. @param {string} text @returns {Promise<void>} */
async function updCopy(text) {
  try { await navigator.clipboard.writeText(text); toast('Befehl kopiert'); } catch { toast('Markiere den Befehl und kopiere ihn.'); }
}
